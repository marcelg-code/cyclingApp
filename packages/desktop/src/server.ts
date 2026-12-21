import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { APP_NAME, APP_VERSION, HOST, origin as originOf } from "./config";
import { SecretStore, type Protector } from "./secrets";
import {
  STRAVA_SCOPE, StravaClient, StravaError, isValidClientId, isValidClientSecret,
  type StravaSecrets, type StravaTokens,
} from "./strava";
import type { StaticSource } from "./static";

/** Content-Security-Policy: Der Browser darf nur mit diesem lokalen Dienst sprechen (connect-src 'self'). */
export const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
  "font-src 'self' data:", "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Permissions-Policy": "bluetooth=(self), camera=(), microphone=(), geolocation=(), payment=(), usb=()",
};

export interface StravaSettings { autoUpload: boolean; includeHr: boolean; hideFromHome: boolean }
export interface Settings { strava: StravaSettings }
export const DEFAULT_SETTINGS: Settings = { strava: { autoUpload: true, includeHr: false, hideFromHome: false } };

export interface ServerOptions {
  port: number;
  dataDir: string;
  staticSource: StaticSource;
  protector: Protector;
  strava?: StravaClient;
  /** fuer Tests: fester Token */
  sessionToken?: string;
  log?: (msg: string) => void;
}

const MAX_BODY = 16 * 1024 * 1024;
const STATE_TTL_MS = 10 * 60 * 1000;

class HttpError extends Error { constructor(readonly status: number, message: string) { super(message); } }

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const ct = req.headers["content-type"] ?? "";
  if (!ct.toLowerCase().startsWith("application/json")) throw new HttpError(415, "JSON erwartet");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) throw new HttpError(413, "Anfrage zu gross");
    chunks.push(c as Buffer);
  }
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error();
    return v as Record<string, unknown>;
  } catch { throw new HttpError(400, "Ungueltiges JSON"); }
}

export interface RunningServer { server: Server; port: number; token: string; origin: string; close(): Promise<void> }

export async function startServer(o: ServerOptions): Promise<RunningServer> {
  const token = o.sessionToken ?? randomBytes(32).toString("base64url");
  const log = o.log ?? (() => {});
  const strava = o.strava ?? new StravaClient();
  const secrets = new SecretStore<StravaSecrets>(join(o.dataDir, "strava.secrets.json"), o.protector);
  const settingsFile = join(o.dataDir, "settings.json");
  const pendingStates = new Map<string, number>();
  let uploadChain: Promise<unknown> = Promise.resolve();
  let port = o.port;
  const own = () => originOf(port);
  const allowedHosts = () => new Set([`${HOST}:${port}`, `localhost:${port}`]);

  async function loadSettings(): Promise<Settings> {
    try {
      const s = JSON.parse(await readFile(settingsFile, "utf8")) as Partial<Settings>;
      return { strava: { ...DEFAULT_SETTINGS.strava, ...(s.strava ?? {}) } };
    } catch { return structuredClone(DEFAULT_SETTINGS); }
  }
  async function saveSettings(s: Settings) {
    await mkdir(o.dataDir, { recursive: true });
    const tmp = `${settingsFile}.tmp`;
    await writeFile(tmp, JSON.stringify(s, null, 2));
    await rename(tmp, settingsFile);
  }

  /** Gueltiges Access-Token holen, bei Bedarf erneuern und neu (verschluesselt) speichern. */
  async function freshTokens(): Promise<StravaTokens> {
    const s = await secrets.get();
    if (!s?.credentials || !s.tokens) throw new HttpError(409, "Strava ist nicht verbunden");
    if (!strava.needsRefresh(s.tokens)) return s.tokens;
    const t = await strava.refresh(s.credentials, s.tokens);
    await secrets.set({ ...s, tokens: t });
    return t;
  }

  async function status() {
    const s = await secrets.get();
    const settings = await loadSettings();
    const scopes = (s?.tokens?.scope ?? "").split(/[ ,]/).filter(Boolean);
    return {
      app: { name: APP_NAME, version: APP_VERSION },
      strava: {
        configured: !!s?.credentials,
        clientId: s?.credentials?.clientId ?? null, // ID ist nicht geheim; Secret wird nie zurueckgegeben
        connected: !!s?.tokens,
        athlete: s?.tokens?.athlete?.firstname ?? null,
        scopeOk: scopes.includes(STRAVA_SCOPE),
        redirectUri: `${own()}/strava/callback`,
        settings: settings.strava,
      },
    };
  }

  function send(res: ServerResponse, status: number, body: unknown, extra: Record<string, string> = {}) {
    const data = typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body);
    res.writeHead(status, {
      ...SECURITY_HEADERS,
      "Cache-Control": "no-store",
      "Content-Type": typeof body === "string" || Buffer.isBuffer(body) ? "text/plain; charset=utf-8" : "application/json; charset=utf-8",
      ...extra,
    });
    res.end(data);
  }
  const redirect = (res: ServerResponse, to: string) => { res.writeHead(303, { ...SECURITY_HEADERS, Location: to, "Cache-Control": "no-store" }); res.end(); };

  /** Schutz der API vor fremden Webseiten (CSRF), DNS-Rebinding und Zugriffen anderer Programme ohne Token. */
  function checkApiRequest(req: IncomingMessage) {
    const sent = req.headers["x-rideapp-session"];
    if (typeof sent !== "string" || !safeEqual(sent, token)) throw new HttpError(401, "Nicht autorisiert");
    const orig = req.headers.origin;
    if (orig !== undefined && orig !== own()) throw new HttpError(403, "Fremde Herkunft");
    const site = req.headers["sec-fetch-site"];
    if (site !== undefined && site !== "same-origin") throw new HttpError(403, "Fremde Herkunft");
  }

  async function handleApi(req: IncomingMessage, res: ServerResponse, path: string) {
    checkApiRequest(req);
    const m = req.method ?? "GET";

    if (m === "GET" && path === "/api/status") return send(res, 200, await status());

    if (m === "PUT" && path === "/api/strava/credentials") {
      const b = await readJson(req);
      const clientId = String(b.clientId ?? "").trim(), clientSecret = String(b.clientSecret ?? "").trim();
      if (!isValidClientId(clientId)) throw new HttpError(400, "Client-ID muss eine Zahl sein");
      if (!isValidClientSecret(clientSecret)) throw new HttpError(400, "Client-Secret muss 40 Hex-Zeichen haben");
      await secrets.update((cur) => ({
        credentials: { clientId, clientSecret },
        // Andere App -> alte Tokens sind wertlos
        tokens: cur?.credentials?.clientId === clientId ? cur.tokens : undefined,
      }));
      log("Strava-Zugangsdaten gespeichert (verschluesselt).");
      return send(res, 200, await status());
    }

    if (m === "DELETE" && path === "/api/strava/credentials") {
      const s = await secrets.get();
      let revoked = true;
      if (s?.credentials && s.tokens) await strava.revoke(s.credentials, s.tokens).catch(() => { revoked = false; });
      await secrets.clear();
      log("Strava-Daten lokal geloescht.");
      return send(res, 200, { ...(await status()), revoked });
    }

    if (m === "PUT" && path === "/api/strava/settings") {
      const b = await readJson(req);
      const cur = await loadSettings();
      for (const k of ["autoUpload", "includeHr", "hideFromHome"] as const) {
        if (k in b) {
          if (typeof b[k] !== "boolean") throw new HttpError(400, `${k} muss true/false sein`);
          cur.strava[k] = b[k] as boolean;
        }
      }
      await saveSettings(cur);
      return send(res, 200, await status());
    }

    if (m === "POST" && path === "/api/strava/authorize") {
      const s = await secrets.get();
      if (!s?.credentials) throw new HttpError(409, "Zuerst Client-ID und Secret hinterlegen");
      const now = Date.now();
      for (const [k, exp] of pendingStates) if (exp < now) pendingStates.delete(k);
      const state = randomBytes(24).toString("base64url");
      pendingStates.set(state, now + STATE_TTL_MS);
      return send(res, 200, { url: strava.authorizeUrl(s.credentials.clientId, `${own()}/strava/callback`, state) });
    }

    if (m === "POST" && path === "/api/strava/disconnect") {
      const s = await secrets.get();
      let revoked = false;
      if (s?.credentials && s.tokens) {
        try { await strava.revoke(s.credentials, s.tokens); revoked = true; } catch (e) { log(`Widerruf fehlgeschlagen: ${(e as Error).message}`); }
      }
      if (s) await secrets.set({ credentials: s.credentials });
      return send(res, 200, { ...(await status()), revoked });
    }

    if (m === "POST" && path === "/api/strava/upload") {
      const b = await readJson(req);
      const externalId = String(b.externalId ?? "");
      const name = String(b.name ?? "").slice(0, 200);
      const description = b.description === undefined ? undefined : String(b.description).slice(0, 2000);
      const file = b.tcx;
      if (!/^[A-Za-z0-9-]{8,64}$/.test(externalId)) throw new HttpError(400, "Ungueltige externalId");
      if (typeof file !== "string" || !file.startsWith("<?xml") || !file.includes("<TrainingCenterDatabase")) throw new HttpError(400, "TCX erwartet");
      if (typeof b.trainer !== "boolean") throw new HttpError(400, "trainer muss true/false sein");
      // Uploads nacheinander abarbeiten (Rate-Limits von Strava schonen)
      const job = uploadChain.then(async () => {
        const t = await freshTokens();
        const r = await strava.upload(t, { file, dataType: "tcx", name, description, trainer: b.trainer as boolean, externalId });
        const settings = await loadSettings();
        if (r.activityId && settings.strava.hideFromHome) await strava.hideFromHome(t, r.activityId).catch(() => {});
        return r;
      });
      uploadChain = job.catch(() => {});
      const r = await job;
      log(r.activityId ? `Upload ok (Aktivitaet ${r.activityId}).` : `Upload: ${r.error ?? r.status}`);
      return send(res, 200, r);
    }

    throw new HttpError(404, "Unbekannter Endpunkt");
  }

  async function handleCallback(req: IncomingMessage, res: ServerResponse, url: URL) {
    const state = url.searchParams.get("state") ?? "";
    const exp = pendingStates.get(state);
    pendingStates.delete(state); // Einmalwert
    if (!exp || exp < Date.now()) return redirect(res, "/?strava=state");
    if (url.searchParams.get("error")) return redirect(res, "/?strava=denied");
    const code = url.searchParams.get("code") ?? "";
    const scope = url.searchParams.get("scope") ?? "";
    if (!/^[A-Za-z0-9]{8,128}$/.test(code)) return redirect(res, "/?strava=error");
    if (!scope.split(/[ ,]/).includes(STRAVA_SCOPE)) return redirect(res, "/?strava=scope");
    const s = await secrets.get();
    if (!s?.credentials) return redirect(res, "/?strava=error");
    try {
      const tokens = await strava.exchangeCode(s.credentials, code, scope);
      await secrets.set({ ...s, tokens });
      log("Strava verbunden.");
      return redirect(res, "/?strava=connected");
    } catch (e) {
      log(`Token-Tausch fehlgeschlagen: ${(e as Error).message}`);
      return redirect(res, "/?strava=error");
    }
  }

  async function handleStatic(req: IncomingMessage, res: ServerResponse, path: string) {
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "Methode nicht erlaubt");
    const rel = path === "/" ? "index.html" : decodeURIComponent(path).replace(/^\/+/, "");
    if (rel.includes("..") || rel.includes("\\") || rel.includes("\0")) return send(res, 400, "Ungueltiger Pfad");
    const file = await o.staticSource.get(rel);
    if (!file) return send(res, 404, "Nicht gefunden");
    let body = file.body;
    const headers: Record<string, string> = { ...SECURITY_HEADERS, "Content-Type": file.type };
    if (rel === "index.html") {
      const meta = `<meta name="rideapp-session" content="${token}">`;
      body = Buffer.from(body.toString("utf8").replace("</head>", `    ${meta}\n  </head>`), "utf8");
      headers["Content-Security-Policy"] = CSP;
      headers["Cache-Control"] = "no-store";
    } else {
      headers["Cache-Control"] = rel.startsWith("assets/") ? "public, max-age=31536000, immutable" : "no-cache";
    }
    res.writeHead(200, headers);
    res.end(req.method === "HEAD" ? undefined : body);
  }

  const server = createServer(async (req, res) => {
    try {
      // DNS-Rebinding-Schutz: nur unser eigener Host
      const host = req.headers.host ?? "";
      if (!allowedHosts().has(host)) return send(res, 421, "Falscher Host");
      const url = new URL(req.url ?? "/", own());
      if (host.startsWith("localhost") && req.method === "GET") return redirect(res, `${own()}${url.pathname}${url.search}`);
      if (url.pathname === "/api/ping") return send(res, 200, { app: APP_NAME }); // fuer den Starter: laeuft schon?
      if (url.pathname.startsWith("/api/")) return await handleApi(req, res, url.pathname);
      if (url.pathname === "/strava/callback" && req.method === "GET") return await handleCallback(req, res, url);
      return await handleStatic(req, res, url.pathname);
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      if (e instanceof StravaError) return send(res, e.status === 401 ? 409 : 502, { error: e.message, retryable: e.retryable });
      log(`Interner Fehler: ${(e as Error).message}`);
      return send(res, 500, { error: "Interner Fehler" });
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(o.port, HOST, () => { server.off("error", reject); resolve(); });
  });
  port = (server.address() as { port: number }).port;
  return {
    server, port, token, origin: own(),
    close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }),
  };
}
