import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { APP_NAME, APP_VERSION, DEFAULT_WAHOO_BRIDGE, HOST, origin as originOf } from "./config";
import { SecretStore, type Protector } from "./secrets";
import {
  STRAVA_SCOPE, StravaClient, StravaError, isValidClientId, isValidClientSecret,
  type StravaSecrets, type StravaTokens,
} from "./strava";
import type { StaticSource } from "./static";
import { BackupError, BackupStore, ID_RE, validateRideEntry } from "./backupStore";
import { MAX_ROUTE_FIT_BYTES, WahooClient, WahooError, canWriteRoutes, isValidWahooClientId, pkcePair, type WahooSecrets, type WahooTokens } from "./wahoo";
import { MapServiceError, ROUTE_PROFILES, RoutePlanner, TileProxy, validLatLon, type RouteProfile } from "./mapServices";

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
export interface WahooSettings {
  autoImport: boolean; lastImport: number;
  /** Routen an Wahoo senden (zusaetzlicher Scope routes_write) */ routes: boolean;
  /** HTTPS-Bruecke als Redirect-URI (leer = direkt http://127.0.0.1:<port>/wahoo/callback) */ bridge: string;
}
export interface BackupSettings { auto: boolean }
export interface Settings { strava: StravaSettings; wahoo: WahooSettings; backup: BackupSettings }
export const DEFAULT_SETTINGS: Settings = { strava: { autoUpload: true, includeHr: false, hideFromHome: false }, wahoo: { autoImport: true, lastImport: 0, routes: false, bridge: DEFAULT_WAHOO_BRIDGE }, backup: { auto: true } };

export interface ServerOptions {
  port: number;
  dataDir: string;
  staticSource: StaticSource;
  protector: Protector;
  strava?: StravaClient;
  wahoo?: WahooClient;
  /** Ordner der automatischen Sicherung (Standard: <dataDir>/backups) */
  backupDir?: string;
  /** fuer Tests: Karten-/Routing-Dienste mit Mock-Servern */
  tiles?: TileProxy;
  planner?: RoutePlanner;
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
  const wahoo = o.wahoo ?? new WahooClient();
  const wahooSecrets = new SecretStore<WahooSecrets>(join(o.dataDir, "wahoo.secrets.json"), o.protector);
  const wahooStates = new Map<string, { exp: number; verifier: string; redirectUri: string }>();
  const wahooRedirect = (s: Settings) => s.wahoo.bridge || `${own()}/wahoo/callback`;
  const tiles = o.tiles ?? new TileProxy(join(o.dataDir, "tiles"));
  const planner = o.planner ?? new RoutePlanner();
  const backups = new BackupStore(o.backupDir ?? join(o.dataDir, "backups"), o.protector);
  let uploadChain: Promise<unknown> = Promise.resolve();
  let port = o.port;
  const own = () => originOf(port);
  const allowedHosts = () => new Set([`${HOST}:${port}`, `localhost:${port}`]);

  async function loadSettings(): Promise<Settings> {
    try {
      const s = JSON.parse(await readFile(settingsFile, "utf8")) as Partial<Settings>;
      return { strava: { ...DEFAULT_SETTINGS.strava, ...(s.strava ?? {}) }, wahoo: { ...DEFAULT_SETTINGS.wahoo, ...(s.wahoo ?? {}) }, backup: { ...DEFAULT_SETTINGS.backup, ...(s.backup ?? {}) } };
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

  /** Wahoo-Token holen, kurz vor Ablauf erneuern und verschluesselt speichern. */
  async function wahooTokens(): Promise<WahooTokens> {
    const s = await wahooSecrets.get();
    if (!s?.clientId || !s.tokens) throw new HttpError(409, "Wahoo ist nicht verbunden");
    if (!wahoo.needsRefresh(s.tokens)) return s.tokens;
    const t = await wahoo.refresh(s.clientId, s.tokens);
    await wahooSecrets.set({ ...s, tokens: t });
    return t;
  }

  async function status() {
    const s = await secrets.get();
    const w = await wahooSecrets.get();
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
      wahoo: {
        configured: !!w?.clientId,
        clientId: w?.clientId ?? null,
        connected: !!w?.tokens,
        redirectUri: wahooRedirect(settings),
        localRedirectUri: `${own()}/wahoo/callback`,
        defaultBridge: DEFAULT_WAHOO_BRIDGE,
        settings: settings.wahoo,
        routesAllowed: canWriteRoutes(w?.tokens),
      },
      backup: { dir: backups.dir, settings: settings.backup },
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

  async function handleApi(req: IncomingMessage, res: ServerResponse, path: string, url: URL) {
    // Kartenkacheln laden <img>-Elemente – ohne eigenen Header, daher Token als Parameter (nur fuer diese Route)
    const tile = /^\/api\/map\/tile\/(\d{1,2})\/(\d{1,6})\/(\d{1,6})$/.exec(path);
    if (tile && req.method === "GET") {
      const s = url.searchParams.get("s") ?? "";
      if (!safeEqual(s, token)) throw new HttpError(401, "Nicht autorisiert");
      const site = req.headers["sec-fetch-site"];
      if (site !== undefined && site !== "same-origin") throw new HttpError(403, "Fremde Herkunft");
      const png = await tiles.get(Number(tile[1]), Number(tile[2]), Number(tile[3]));
      res.writeHead(200, { ...SECURITY_HEADERS, "Content-Type": "image/png", "Cache-Control": "private, max-age=86400" });
      return void res.end(png);
    }
    checkApiRequest(req);
    const m = req.method ?? "GET";

    // ---------- Wahoo ----------
    if (path.startsWith("/api/wahoo/")) return handleWahoo(req, res, m, path, url);
    if (path === "/api/backup" || path.startsWith("/api/backup/")) return handleBackup(req, res, m, path);

    if (m === "POST" && path === "/api/map/route") {
      const b = await readJson(req);
      const pts = b.points, profile = (b.profile ?? "fastbike") as RouteProfile;
      if (!Array.isArray(pts) || !pts.every(validLatLon)) throw new HttpError(400, "Ungueltige Punkte");
      if (!ROUTE_PROFILES.includes(profile)) throw new HttpError(400, "Unbekanntes Profil");
      const gpx = await planner.plan(pts as [number, number][], profile);
      log(`Route berechnet (${pts.length} Punkte, ${Math.round(gpx.length / 1024)} KB).`);
      return send(res, 200, { gpx });
    }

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

  async function handleWahoo(req: IncomingMessage, res: ServerResponse, m: string, path: string, url: URL) {
    if (m === "PUT" && path === "/api/wahoo/client") {
      const b = await readJson(req);
      const clientId = String(b.clientId ?? "").trim();
      if (!isValidWahooClientId(clientId)) throw new HttpError(400, "Ungueltige Client-ID");
      await wahooSecrets.update((cur) => ({ clientId, tokens: cur?.clientId === clientId ? cur.tokens : undefined }));
      log("Wahoo-Client-ID gespeichert.");
      return send(res, 200, await status());
    }
    if (m === "DELETE" && path === "/api/wahoo/client") {
      const s = await wahooSecrets.get();
      let revoked = true;
      if (s?.tokens) await wahoo.revoke(s.tokens).catch(() => { revoked = false; });
      await wahooSecrets.clear();
      return send(res, 200, { ...(await status()), revoked });
    }
    if (m === "PUT" && path === "/api/wahoo/settings") {
      const b = await readJson(req);
      const cur = await loadSettings();
      if ("autoImport" in b) { if (typeof b.autoImport !== "boolean") throw new HttpError(400, "autoImport muss true/false sein"); cur.wahoo.autoImport = b.autoImport; }
      if ("bridge" in b) {
        const v = String(b.bridge ?? "").trim();
        if (v) {
          let u: URL;
          try { u = new URL(v); } catch { throw new HttpError(400, "Ungueltige Bruecken-URL"); }
          if (u.protocol !== "https:" || u.search || u.hash || u.username || v.length > 200) throw new HttpError(400, "Bruecken-URL muss eine einfache https-Adresse sein");
        }
        cur.wahoo.bridge = v;
      }
      if ("routes" in b) { if (typeof b.routes !== "boolean") throw new HttpError(400, "routes muss true/false sein"); cur.wahoo.routes = b.routes; }
      if ("lastImport" in b) { if (typeof b.lastImport !== "number" || !Number.isFinite(b.lastImport) || b.lastImport < 0) throw new HttpError(400, "lastImport ungueltig"); cur.wahoo.lastImport = b.lastImport; }
      await saveSettings(cur);
      return send(res, 200, await status());
    }
    if (m === "POST" && path === "/api/wahoo/authorize") {
      const s = await wahooSecrets.get();
      if (!s?.clientId) throw new HttpError(409, "Zuerst die Wahoo-Client-ID hinterlegen");
      const now = Date.now();
      for (const [k, v] of wahooStates) if (v.exp < now) wahooStates.delete(k);
      // Port im state: die HTTPS-Bruecke weiss so, wohin sie zurueckleiten soll (state bleibt zufaellig und einmalig)
      const state = `${port}.${randomBytes(24).toString("base64url")}`;
      const { verifier, challenge } = pkcePair();
      const settings = await loadSettings();
      const redirectUri = wahooRedirect(settings);
      wahooStates.set(state, { exp: now + STATE_TTL_MS, verifier, redirectUri });
      return send(res, 200, { url: wahoo.authorizeUrl(s.clientId, redirectUri, state, challenge, settings.wahoo.routes) });
    }
    if (m === "POST" && path === "/api/wahoo/disconnect") {
      const s = await wahooSecrets.get();
      let revoked = false;
      if (s?.tokens) { try { await wahoo.revoke(s.tokens); revoked = true; } catch (e) { log(`Wahoo-Widerruf fehlgeschlagen: ${(e as Error).message}`); } }
      if (s) await wahooSecrets.set({ clientId: s.clientId });
      return send(res, 200, { ...(await status()), revoked });
    }
    if (m === "GET" && path === "/api/wahoo/workouts") {
      const page = Number(url.searchParams.get("page") ?? "1");
      if (!Number.isInteger(page) || page < 1 || page > 1000) throw new HttpError(400, "Ungueltige Seite");
      return send(res, 200, await wahoo.listWorkouts(await wahooTokens(), page, 30));
    }
    if (m === "POST" && path === "/api/wahoo/routes") {
      const b = await readJson(req);
      const settings = await loadSettings();
      if (!settings.wahoo.routes) throw new HttpError(409, "Routen senden ist in den Wahoo-Einstellungen ausgeschaltet");
      const t = await wahooTokens();
      if (!canWriteRoutes(t)) throw new HttpError(409, "Wahoo erneut verbinden und das Senden von Routen erlauben");
      const name = String(b.name ?? "").trim().slice(0, 80), externalId = String(b.externalId ?? "");
      const fitB64 = typeof b.fitBase64 === "string" ? b.fitBase64 : "";
      const nums = ["distance", "ascent", "descent", "startLat", "startLng"] as const;
      if (!name || !/^[A-Za-z0-9-]{8,64}$/.test(externalId) || !/^[A-Za-z0-9+/]+={0,2}$/.test(fitB64)) throw new HttpError(400, "Ungueltige Route");
      for (const k of nums) if (typeof b[k] !== "number" || !Number.isFinite(b[k] as number)) throw new HttpError(400, `${k} ungueltig`);
      if (!validLatLon([b.startLat, b.startLng])) throw new HttpError(400, "Startpunkt ungueltig");
      const fit = Buffer.from(fitB64, "base64");
      if (fit.length > MAX_ROUTE_FIT_BYTES || fit.length < 14 || fit.toString("latin1", 8, 12) !== ".FIT") throw new HttpError(400, "Keine gueltige FIT-Datei");
      const r = await wahoo.uploadRoute(t, {
        fit, name, externalId, distance: b.distance as number, ascent: b.ascent as number, descent: b.descent as number,
        startLat: b.startLat as number, startLng: b.startLng as number,
      });
      log(`Route an Wahoo gesendet (${Math.round(fit.length / 1024)} KB).`);
      return send(res, 200, r);
    }
    const fit = /^\/api\/wahoo\/workouts\/(\d{1,15})\/fit$/.exec(path);
    if (m === "GET" && fit) {
      const bytes = await wahoo.downloadFit(await wahooTokens(), Number(fit[1]));
      log(`Wahoo-Workout ${fit[1]} geladen (${Math.round(bytes.length / 1024)} KB).`);
      return send(res, 200, { fitBase64: Buffer.from(bytes).toString("base64") });
    }
    throw new HttpError(404, "Unbekannter Endpunkt");
  }

  async function handleBackup(req: IncomingMessage, res: ServerResponse, m: string, path: string) {
    if (m === "GET" && path === "/api/backup") return send(res, 200, { dir: backups.dir, users: await backups.users() });
    if (m === "PUT" && path === "/api/backup/settings") {
      const b = await readJson(req);
      const cur = await loadSettings();
      if ("auto" in b) { if (typeof b.auto !== "boolean") throw new HttpError(400, "auto muss true/false sein"); cur.backup.auto = b.auto; }
      await saveSettings(cur);
      return send(res, 200, await status());
    }
    const seg = path.split("/").slice(3); // [userId, ...]
    const userId = seg[0] ?? "";
    if (!ID_RE.test(userId)) throw new HttpError(400, "Ungueltige Nutzer-ID");
    if (seg.length === 1 && m === "GET") {
      const i = await backups.index(userId);
      return send(res, 200, { userId, profileName: i.profileName, lastRun: i.lastRun, rides: Object.values(i.rides).sort((a, b) => b.startedAt - a.startedAt) });
    }
    if (seg.length === 2 && seg[1] === "done" && m === "POST") {
      const i = await backups.markRun(userId);
      return send(res, 200, { lastRun: i.lastRun, rides: Object.keys(i.rides).length });
    }
    if (seg.length === 2 && seg[1] === "profile") {
      if (m === "GET") {
        const p = await backups.getProfile(userId);
        if (!p) throw new HttpError(404, "Kein Profil gesichert");
        return send(res, 200, { profile: p });
      }
      if (m === "PUT") {
        const b = await readJson(req);
        const p = b.profile;
        if (!p || typeof p !== "object" || Array.isArray(p) || (p as { id?: unknown }).id !== userId || typeof (p as { weightKg?: unknown }).weightKg !== "number") throw new HttpError(400, "Ungueltiges Profil");
        await backups.putProfile(userId, p as Record<string, unknown>);
        return send(res, 200, { ok: true });
      }
    }
    if (seg.length === 3 && seg[1] === "rides") {
      const rideId = seg[2]!;
      if (!ID_RE.test(rideId)) throw new HttpError(400, "Ungueltige Fahrt-ID");
      if (m === "GET") {
        const e = await backups.getRide(userId, rideId);
        if (!e) throw new HttpError(404, "Fahrt nicht in der Sicherung");
        return send(res, 200, e);
      }
      if (m === "PUT") {
        const entry = validateRideEntry(userId, rideId, await readJson(req));
        return send(res, 200, await backups.putRide(userId, entry));
      }
    }
    throw new HttpError(404, "Unbekannter Endpunkt");
  }

  async function handleWahooCallback(res: ServerResponse, url: URL) {
    const state = url.searchParams.get("state") ?? "";
    const pending = wahooStates.get(state);
    wahooStates.delete(state);
    if (!pending || pending.exp < Date.now()) return redirect(res, "/?wahoo=state");
    if (url.searchParams.get("error")) return redirect(res, "/?wahoo=denied");
    const code = url.searchParams.get("code") ?? "";
    if (!/^[A-Za-z0-9._~-]{8,256}$/.test(code)) return redirect(res, "/?wahoo=error");
    const s = await wahooSecrets.get();
    if (!s?.clientId) return redirect(res, "/?wahoo=error");
    try {
      const tokens = await wahoo.exchangeCode(s.clientId, code, pending.redirectUri, pending.verifier);
      await wahooSecrets.set({ ...s, tokens });
      log("Wahoo verbunden.");
      return redirect(res, "/?wahoo=connected");
    } catch (e) {
      log(`Wahoo-Token-Tausch fehlgeschlagen: ${(e as Error).message}`);
      return redirect(res, "/?wahoo=error");
    }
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
      if (url.pathname.startsWith("/api/")) return await handleApi(req, res, url.pathname, url);
      if (url.pathname === "/wahoo/callback" && req.method === "GET") return await handleWahooCallback(res, url);
      if (url.pathname === "/strava/callback" && req.method === "GET") return await handleCallback(req, res, url);
      return await handleStatic(req, res, url.pathname);
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      if (e instanceof BackupError) return send(res, 400, { error: e.message });
      if (e instanceof MapServiceError) return send(res, e.status, { error: e.message });
      if (e instanceof StravaError) return send(res, e.status === 401 ? 409 : 502, { error: e.message, retryable: e.retryable });
      if (e instanceof WahooError) return send(res, e.status === 401 ? 409 : 502, { error: e.message });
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
