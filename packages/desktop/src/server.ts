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
import { CHECK_WORD, CIRCLE_ID, CommunityClient, CommunityError, DEFAULT_COMMUNITY_PREFS, INVITE_CODE, JOIN_MESSAGE_MAX, REQUEST_ID, type JoinRequestSecret, MAX_DETAILS_PER_REQUEST, OWNER_CLAIM, PUBLIC_ID, filterActivity, filterCurves, filterDetail, filterLive, filterStats, filterWorkouts, normalizeCommunityUrl, ownerCircleBody, ownerInviteBody, type CommunityPrefs, type CommunitySecrets, type OwnerSecret } from "./community";
import { MapServiceError, ROUTE_PROFILES, RoutePlanner, SURFACE_KEYS, TileProxy, validLatLon, type RouteProfile } from "./mapServices";
import { SurfaceService, SurroundingsService, WeatherService } from "./outdoorServices";
import { daysBetween, IntervalsClient, IntervalsError, isIsoDate, MAX_PLANNED_DAYS, isValidActivityId, isValidIntervalsKey, type IntervalsSecrets } from "./intervals";
import { MoveBuffer, MoveError, type MoveCounts } from "./move";
import { UpdateError, UpdateService } from "./update";
import { ZwiftFolderError, findZwiftFolder, listZwiftFiles, readZwiftFile, validateCustomFolder, zwiftCandidates } from "./zwiftFolder";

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
/** Zwift-Ordner auf diesem PC (leer = Standardorte suchen) */
export interface ZwiftSettings { folder: string }
/** Automatisch nach neuen Versionen sehen (nur Abfrage, installiert wird nie ohne Klick) */
export interface UpdateSettings { auto: boolean }
export interface Settings { update: UpdateSettings; strava: StravaSettings; wahoo: WahooSettings; backup: BackupSettings; community: CommunityPrefs; zwift: ZwiftSettings }
export const DEFAULT_SETTINGS: Settings = { update: { auto: true }, strava: { autoUpload: true, includeHr: false, hideFromHome: false }, wahoo: { autoImport: true, lastImport: 0, routes: false, bridge: DEFAULT_WAHOO_BRIDGE }, backup: { auto: true }, community: { ...DEFAULT_COMMUNITY_PREFS }, zwift: { folder: "" } };

export interface ServerOptions {
  port: number;
  dataDir: string;
  staticSource: StaticSource;
  protector: Protector;
  strava?: StravaClient;
  wahoo?: WahooClient;
  /** Ordner der automatischen Sicherung (Standard: <dataDir>/backups) */
  backupDir?: string;
  /** fuer Tests: Community-Client */
  community?: CommunityClient;
  /** fuer Tests: Karten-/Routing-Dienste mit Mock-Servern */
  tiles?: TileProxy;
  planner?: RoutePlanner;
  /** fuer Tests: Wetter (Open-Meteo) und Untergrund (Overpass) mit Mock-Servern */
  weather?: WeatherService;
  surface?: SurfaceService;
  surroundings?: SurroundingsService;
  /** fuer Tests: intervals.icu-Client und Zwift-Standardorte */
  intervals?: IntervalsClient;
  zwiftDirs?: string[];
  /** Fenster oeffnen und Umzug ins eigene Browser-Profil (nur beim Start ueber main.ts) */
  window?: { openNew(): void; open(): void; moved(counts: MoveCounts): void };
  /** Selbst-Update (Standard: nur nachsehen, nicht installieren) */
  updates?: UpdateService;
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
  const community = o.community ?? new CommunityClient();
  const communitySecrets = new SecretStore<CommunitySecrets>(join(o.dataDir, "community.secrets.json"), o.protector);
  /** Verwalter-Schluessel: getrennt vom Mitglieds-Zugang verschluesselt, nur fuer Verwaltungsaktionen */
  const ownerSecret = new SecretStore<OwnerSecret>(join(o.dataDir, "community.owner.json"), o.protector);
  const requestSecret = new SecretStore<JoinRequestSecret>(join(o.dataDir, "community.request.json"), o.protector);
  const tiles = o.tiles ?? new TileProxy(join(o.dataDir, "tiles"));
  const planner = o.planner ?? new RoutePlanner();
  const weather = o.weather ?? new WeatherService();
  const surface = o.surface ?? new SurfaceService();
  const surroundings = o.surroundings ?? new SurroundingsService();
  const backups = new BackupStore(o.backupDir ?? join(o.dataDir, "backups"), o.protector);
  const intervals = o.intervals ?? new IntervalsClient();
  const intervalsSecrets = new SecretStore<IntervalsSecrets & { name?: string }>(join(o.dataDir, "intervals.secrets.json"), o.protector);
  const zwiftDir = async (st?: Settings) => findZwiftFolder((st ?? await loadSettings()).zwift.folder, o.zwiftDirs ?? await zwiftCandidates());
  let uploadChain: Promise<unknown> = Promise.resolve();
  const move = new MoveBuffer();
  const updates = o.updates ?? new UpdateService({ current: APP_VERSION, exe: null });
  let port = o.port;
  const own = () => originOf(port);
  const allowedHosts = () => new Set([`${HOST}:${port}`, `localhost:${port}`]);

  async function loadSettings(): Promise<Settings> {
    try {
      const s = JSON.parse(await readFile(settingsFile, "utf8")) as Partial<Settings>;
      return { update: { auto: s.update?.auto !== false }, strava: { ...DEFAULT_SETTINGS.strava, ...(s.strava ?? {}) }, wahoo: { ...DEFAULT_SETTINGS.wahoo, ...(s.wahoo ?? {}) }, backup: { ...DEFAULT_SETTINGS.backup, ...(s.backup ?? {}) }, community: { ...DEFAULT_SETTINGS.community, ...(s.community ?? {}) }, zwift: { ...DEFAULT_SETTINGS.zwift, ...(s.zwift ?? {}) } };
    } catch { return structuredClone(DEFAULT_SETTINGS); }
  }
  async function saveSettings(s: Settings) {
    await mkdir(o.dataDir, { recursive: true });
    const tmp = `${settingsFile}.tmp`;
    await writeFile(tmp, JSON.stringify(s, null, 2));
    await rename(tmp, settingsFile);
  }

  /**
   * Erneuerung nur einmal gleichzeitig: Strava und Wahoo tauschen das Refresh-Token bei jeder Erneuerung aus –
   * zwei parallele Erneuerungen mit demselben Token wuerden sich gegenseitig ungueltig machen.
   */
  const singleFlight = <T,>(fn: () => Promise<T>) => {
    let running: Promise<T> | null = null;
    return () => (running ??= fn().finally(() => { running = null; }));
  };

  /** Gueltiges Access-Token holen, bei Bedarf erneuern und neu (verschluesselt) speichern. */
  const freshTokens = singleFlight(async (): Promise<StravaTokens> => {
    const s = await secrets.get();
    if (!s?.credentials || !s.tokens) throw new HttpError(409, "Strava ist nicht verbunden");
    if (!strava.needsRefresh(s.tokens)) return s.tokens;
    const t = await strava.refresh(s.credentials, s.tokens);
    await secrets.set({ ...s, tokens: t });
    return t;
  });

  /** Wahoo-Token holen, kurz vor Ablauf erneuern und verschluesselt speichern. */
  const wahooTokens = singleFlight(async (): Promise<WahooTokens> => {
    const s = await wahooSecrets.get();
    if (!s?.clientId || !s.tokens) throw new HttpError(409, "Wahoo ist nicht verbunden");
    if (!wahoo.needsRefresh(s.tokens)) return s.tokens;
    const t = await wahoo.refresh(s.clientId, s.tokens);
    await wahooSecrets.set({ ...s, tokens: t });
    return t;
  });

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
      community: await communityStatus(settings),
      // Schluessel nie zurueckgeben – nur ob verbunden und der Anzeigename
      intervals: await (async () => { const i = await intervalsSecrets.get(); return { connected: !!i?.apiKey, athlete: i?.name ?? null }; })(),
      zwift: { folder: await zwiftDir(settings), custom: settings.zwift.folder },
    };
  }

  /** Community-Status fuer die Seite: Community-ID ja (nur fuer das Mitglied selbst), Token nie. */
  async function communityStatus(settings?: Settings) {
    const c = await communitySecrets.get();
    const st = settings ?? await loadSettings();
    const q = c ? null : await requestSecret.get();
    return { joined: !!c, url: c?.url ?? null, communityId: c?.communityId ?? null, settings: st.community, owner: !!c && (await ownerSecret.exists()),
      // offene Beitrittsanfrage: nur Pruefwort und Zeiten an die Seite, nie ID oder Schluessel
      request: q ? { url: q.url, check: q.check, displayName: q.displayName, createdAt: q.createdAt, expiresAt: q.expiresAt } : null };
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
    if (path.startsWith("/api/community/")) return handleCommunity(req, res, m, path, url);
    if (path.startsWith("/api/intervals/")) return handleIntervals(req, res, m, path, url);
    if (path === "/api/update" || path.startsWith("/api/update/")) return handleUpdate(req, res, m, path, url);
    if (path === "/api/move" || path.startsWith("/api/move/") || path === "/api/window/open") return handleMove(req, res, m, path, url);
    if (path.startsWith("/api/zwift/")) return handleZwiftFolder(req, res, m, path, url);

    if (m === "POST" && path === "/api/map/route") {
      const b = await readJson(req);
      const pts = b.points, profile = (b.profile ?? "fastbike") as RouteProfile;
      if (!Array.isArray(pts) || !pts.every(validLatLon)) throw new HttpError(400, "Ungueltige Punkte");
      if (!ROUTE_PROFILES.includes(profile)) throw new HttpError(400, "Unbekanntes Profil");
      if (b.surfaces !== undefined && (!Array.isArray(b.surfaces) || b.surfaces.length === 0 || b.surfaces.length > SURFACE_KEYS.length || !b.surfaces.every((x) => (SURFACE_KEYS as readonly unknown[]).includes(x)))) throw new HttpError(400, "Ungueltige Untergruende");
      const gpx = await planner.plan(pts as [number, number][], profile, b.surfaces as string[] | undefined);
      log(`Route berechnet (${pts.length} Punkte, ${Math.round(gpx.length / 1024)} KB).`);
      return send(res, 200, { gpx });
    }

    // Outdoor: Wetter fuer Ort + Tag (Ort wird im Dienst auf ~1 km gerundet); keine Koordinaten ins Log
    if (m === "POST" && path === "/api/outdoor/weather") {
      const b = await readJson(req);
      if (typeof b.lat !== "number" || typeof b.lon !== "number" || !validLatLon([b.lat, b.lon])) throw new HttpError(400, "Ungueltiger Ort");
      const r = await weather.get(b.lat, b.lon, b.start as string, b.end as string);
      log(`Wetter geladen (${r.source}, ${r.hours.length} h).`);
      return send(res, 200, r);
    }
    // Outdoor: Wege entlang der (von der App gekuerzten, vereinfachten) Linie fuer die Untergrund-Auswertung
    if (m === "POST" && path === "/api/outdoor/surface") {
      const b = await readJson(req);
      const ways = await surface.ways(b.line);
      log(`Untergrund geladen (${Array.isArray(b.line) ? b.line.length : 0} Punkte, ${ways.length} Wege).`);
      return send(res, 200, { ways });
    }

    // Outdoor: Umgebung fuer die virtuelle Welt (Gebaeude, Wahrzeichen, Flaechen) entlang der gekuerzten Linie; keine Koordinaten ins Log
    if (m === "POST" && path === "/api/outdoor/surroundings") {
      const b = await readJson(req);
      const features = await surroundings.features(b.line);
      log(`Umgebung geladen (${Array.isArray(b.line) ? b.line.length : 0} Punkte, ${features.length} Objekte).`);
      return send(res, 200, { features });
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

  /** Umzug ins eigene Browser-Profil: altes Fenster liefert Teile, neues holt sie ab. Nur RAM, nichts auf der Platte, nichts ins Log. */
  async function handleMove(req: IncomingMessage, res: ServerResponse, m: string, path: string, url: URL) {
    if (!o.window) throw new HttpError(404, "Unbekannter Endpunkt");
    try {
      if (m === "GET" && path === "/api/move") return send(res, 200, move.info());
      if (m === "GET" && path === "/api/move/part") {
        const n = url.searchParams.get("n") ?? "";
        if (!/^\d{1,5}$/.test(n)) throw new HttpError(400, "Ungueltiger Teil");
        return send(res, 200, { data: move.part(Number(n)) });
      }
      if (m === "POST" && path === "/api/window/open") { await readJson(req); o.window.open(); return send(res, 200, { ok: true }); }
      if (m === "POST" && path === "/api/move/start") { await readJson(req); move.start(); return send(res, 200, move.info()); }
      if (m === "POST" && path === "/api/move/part") { const b = await readJson(req); move.add(b.n, b.data); return send(res, 200, { ok: true }); }
      if (m === "POST" && path === "/api/move/ready") {
        const b = await readJson(req);
        move.ready(b.parts, b.counts);
        o.window.openNew();
        log("Umzug: Daten uebergeben, neues Fenster geoeffnet.");
        return send(res, 200, move.info());
      }
      if (m === "POST" && path === "/api/move/done") {
        const b = await readJson(req);
        o.window.moved(move.finish(b.counts));
        log("Umzug abgeschlossen – RideApp nutzt jetzt sein eigenes Browser-Profil.");
        return send(res, 200, move.info());
      }
    } catch (e) { if (e instanceof MoveError) throw new HttpError(409, e.message); throw e; }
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

  /** intervals.icu: Schluessel hinterlegen (geprueft, verschluesselt), Indoor-Fahrten auflisten, FIT laden. */
  async function handleIntervals(req: IncomingMessage, res: ServerResponse, m: string, path: string, url: URL) {
    if (m === "PUT" && path === "/api/intervals/key") {
      const b = await readJson(req);
      const apiKey = String(b.apiKey ?? "").trim();
      if (!isValidIntervalsKey(apiKey)) throw new HttpError(400, "Ungültiger API-Schlüssel");
      const { name } = await intervals.check(apiKey); // erst pruefen, dann speichern
      await intervalsSecrets.set({ apiKey, name });
      log("intervals.icu verbunden.");
      return send(res, 200, await status());
    }
    if (m === "DELETE" && path === "/api/intervals/key") {
      await intervalsSecrets.clear();
      log("intervals.icu getrennt.");
      return send(res, 200, await status());
    }
    const key = (await intervalsSecrets.get())?.apiKey;
    if (!key) throw new HttpError(409, "intervals.icu ist nicht verbunden");
    if (m === "GET" && path === "/api/intervals/activities") {
      const oldest = url.searchParams.get("oldest") ?? "", newest = url.searchParams.get("newest") ?? "";
      if (!isIsoDate(oldest) || !isIsoDate(newest) || oldest > newest) throw new HttpError(400, "Ungültiger Zeitraum");
      return send(res, 200, { activities: await intervals.listIndoor(key, oldest, newest) });
    }
    if (m === "GET" && path === "/api/intervals/planned") {
      const oldest = url.searchParams.get("oldest") ?? "", newest = url.searchParams.get("newest") ?? "";
      if (!isIsoDate(oldest) || !isIsoDate(newest) || oldest > newest || daysBetween(oldest, newest) > MAX_PLANNED_DAYS) throw new HttpError(400, "Ungültiger Zeitraum");
      return send(res, 200, { planned: await intervals.listPlanned(key, oldest, newest) });
    }
    const fit = /^\/api\/intervals\/activities\/([^/]{1,40})\/fit$/.exec(path);
    if (m === "GET" && fit) {
      if (!isValidActivityId(fit[1]!)) throw new HttpError(400, "Ungültige Aktivitäts-ID");
      const bytes = await intervals.downloadFit(key, fit[1]!);
      return send(res, 200, { fitBase64: Buffer.from(bytes).toString("base64") });
    }
    throw new HttpError(404, "Unbekannter Endpunkt");
  }

  /** Zwift-Ordner: Ort einstellen, .fit-Dateien auflisten und einzeln lesen (nur aus diesem Ordner). */
  async function handleZwiftFolder(req: IncomingMessage, res: ServerResponse, m: string, path: string, url: URL) {
    if (m === "PUT" && path === "/api/zwift/settings") {
      const b = await readJson(req);
      const cur = await loadSettings();
      cur.zwift.folder = validateCustomFolder(String(b.folder ?? ""));
      await saveSettings(cur);
      return send(res, 200, await status());
    }
    const dir = await zwiftDir();
    if (!dir) throw new HttpError(404, "Zwift-Ordner nicht gefunden");
    if (m === "GET" && path === "/api/zwift/files") return send(res, 200, { folder: dir, files: await listZwiftFiles(dir) });
    if (m === "GET" && path === "/api/zwift/file") {
      const bytes = await readZwiftFile(dir, url.searchParams.get("name") ?? "");
      return send(res, 200, { fitBase64: Buffer.from(bytes).toString("base64") });
    }
    throw new HttpError(404, "Unbekannter Endpunkt");
  }

  async function handleBackup(req: IncomingMessage, res: ServerResponse, m: string, path: string) {
    if (m === "GET" && path === "/api/backup") { const users = await backups.users(); return send(res, 200, { dir: backups.dir, users, ...(backups.notice ? { notice: backups.notice } : {}) }); }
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
      return send(res, 200, { userId, profileName: i.profileName, lastRun: i.lastRun, rides: Object.values(i.rides).sort((a, b) => b.startedAt - a.startedAt), ...(backups.notice ? { notice: backups.notice } : {}) });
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

  async function handleCommunity(req: IncomingMessage, res: ServerResponse, m: string, path: string, url: URL) {
    if (m === "GET" && path === "/api/community/status") return send(res, 200, await communityStatus());
    const str = (v: unknown, max: number, field: string) => {
      const s = typeof v === "string" ? v.trim() : "";
      if (!s || s.length > max) throw new HttpError(400, `${field} ungueltig`);
      return s;
    };
    const avatarOf = (v: unknown) => (v && typeof v === "object" ? v : undefined);
    if (m === "POST" && (path === "/api/community/join" || path === "/api/community/recover")) {
      if (await communitySecrets.get()) throw new HttpError(409, "Bereits Mitglied – erst austreten");
      const b = await readJson(req);
      const base = normalizeCommunityUrl(str(b.url, 200, "Adresse"));
      const r = path.endsWith("/join")
        ? await community.call<{ communityId: string; publicId: string; token: string; recoveryCode: string }>(base, "/v1/join", { method: "POST", body: { invite: str(b.invite, 40, "Einladungscode"), displayName: str(b.displayName, 40, "Name"), avatar: avatarOf(b.avatar) } })
        : await community.call<{ communityId: string; publicId: string; token: string; recoveryCode: string }>(base, "/v1/recover", { method: "POST", body: { communityId: str(b.communityId, 20, "Community-ID"), recoveryCode: str(b.recoveryCode, 40, "Wiederherstellungscode") } });
      if (typeof r.token !== "string" || !/^RA-[0-9A-Z-]{12}$/.test(String(r.communityId))) throw new CommunityError("Unerwartete Antwort vom Community-Server");
      await communitySecrets.set({ url: base, communityId: r.communityId, publicId: String(r.publicId), token: r.token });
      // offene Anfrage hat sich erledigt (doch mit Code beigetreten): beim Server zurueckziehen, lokal vergessen
      const pend = await requestSecret.get();
      if (pend) { try { await community.call(pend.url, `/v1/join-requests/${pend.id}`, { method: "DELETE", requestSecret: pend.secret }); } catch { /* egal */ } await requestSecret.clear(); }
      log("Community beigetreten (Zugang verschluesselt gespeichert).");
      // Wiederherstellungscode einmalig an die Seite (zum Aufschreiben) – das Token bleibt im Dienst
      return send(res, 200, { ...(await communityStatus()), recoveryCode: r.recoveryCode });
    }
    // ---- Beitritt ohne Code: Anfrage an den Verwalter; der Zugang wird abgeholt, sobald er freischaltet ----
    if (path === "/api/community/request") {
      if (m === "POST") {
        if (await communitySecrets.get()) throw new HttpError(409, "Bereits Mitglied");
        if (await requestSecret.get()) throw new HttpError(409, "Es läuft schon eine Anfrage – erst zurückziehen");
        const b = await readJson(req);
        const base = normalizeCommunityUrl(str(b.url, 200, "Adresse"));
        const displayName = str(b.displayName, 40, "Name");
        let message: string | undefined;
        if (b.message !== undefined && b.message !== "") {
          if (typeof b.message !== "string") throw new HttpError(400, "Nachricht ungueltig");
          message = b.message.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
          if (message.length > JOIN_MESSAGE_MAX) throw new HttpError(400, `Nachricht höchstens ${JOIN_MESSAGE_MAX} Zeichen`);
          if (!message) message = undefined;
        }
        const r = await community.call<{ id?: unknown; secret?: unknown; check?: unknown; expiresAt?: unknown }>(base, "/v1/join-requests", { method: "POST", body: { displayName, avatar: avatarOf(b.avatar), ...(message ? { message } : {}) } });
        if (typeof r.id !== "string" || !REQUEST_ID.test(r.id) || typeof r.secret !== "string" || !/^[A-Za-z0-9_-]{40,60}$/.test(r.secret) || typeof r.check !== "string" || !CHECK_WORD.test(r.check))
          throw new CommunityError("Unerwartete Antwort vom Community-Server");
        const now = Date.now();
        await requestSecret.set({ url: base, id: r.id, secret: r.secret, check: r.check, displayName, createdAt: now, expiresAt: typeof r.expiresAt === "number" ? r.expiresAt : now + 7 * 86_400_000 });
        log("Beitrittsanfrage gestellt (Schluessel verschluesselt gespeichert).");
        return send(res, 200, await communityStatus());
      }
      const q = await requestSecret.get();
      if (m === "DELETE") {
        if (q) { try { await community.call(q.url, `/v1/join-requests/${q.id}`, { method: "DELETE", requestSecret: q.secret }); } catch { /* schon weg – lokal trotzdem vergessen */ } }
        await requestSecret.clear();
        return send(res, 200, await communityStatus());
      }
      if (m === "GET") {
        if (!q) return send(res, 200, { status: "none" });
        let r: Record<string, unknown>;
        try { r = await community.call<Record<string, unknown>>(q.url, `/v1/join-requests/${q.id}`, { requestSecret: q.secret }); }
        catch (e) {
          if (e instanceof CommunityError && e.status === 404) { await requestSecret.clear(); return send(res, 200, { status: "expired" }); }
          throw e;
        }
        if (r.status === "pending") return send(res, 200, { status: "pending", check: q.check, expiresAt: q.expiresAt });
        if (r.status === "rejected") { await requestSecret.clear(); log("Beitrittsanfrage abgelehnt."); return send(res, 200, { status: "rejected" }); }
        if (r.status !== "approved" || typeof r.token !== "string" || !/^RA-[0-9A-Z-]{12}$/.test(String(r.communityId)) || typeof r.recoveryCode !== "string")
          throw new CommunityError("Unerwartete Antwort vom Community-Server");
        await communitySecrets.set({ url: q.url, communityId: String(r.communityId), publicId: String(r.publicId), token: r.token });
        await requestSecret.clear();
        log("Community beigetreten (Anfrage freigeschaltet, Zugang verschluesselt gespeichert).");
        return send(res, 200, { status: "approved", ...(await communityStatus()), recoveryCode: r.recoveryCode });
      }
    }

    const c = await communitySecrets.get();
    if (!c) throw new HttpError(409, "Noch kein Community-Mitglied");
    const api = <T>(p: string, init: { method?: string; body?: unknown } = {}) => community.call<T>(c.url, p, { ...init, token: c.token });
    const settings = await loadSettings();

    if (m === "POST" && path === "/api/community/leave") {
      let deleted = false;
      try { await api("/v1/me", { method: "DELETE" }); deleted = true; } catch (e) { log(`Austritt beim Server fehlgeschlagen: ${(e as Error).message}`); }
      await communitySecrets.clear();
      await ownerSecret.clear();
      settings.community = { ...DEFAULT_COMMUNITY_PREFS };
      await saveSettings(settings);
      return send(res, 200, { ...(await communityStatus()), deleted });
    }
    if (m === "POST" && path === "/api/community/recovery") return send(res, 200, await api<{ recoveryCode: string }>("/v1/me/recovery", { method: "POST", body: {} }));

    // ---- Verwaltung (nur Verwalter): Einladungen, Kreise, Mitglieder ----
    if (m === "POST" && path === "/api/community/owner/claim") {
      const b = await readJson(req);
      const code = typeof b.code === "string" ? b.code.trim().toUpperCase() : "";
      if (!OWNER_CLAIM.test(code)) throw new HttpError(400, "Verwalter-Code: 5 × 5 Zeichen");
      const r = await api<{ ownerKey?: unknown }>("/v1/owner/claim", { method: "POST", body: { code } });
      if (typeof r.ownerKey !== "string" || !/^[A-Za-z0-9_-]{40,60}$/.test(r.ownerKey)) throw new CommunityError("Unerwartete Antwort vom Community-Server");
      await ownerSecret.set({ key: r.ownerKey });
      log("Verwaltung übernommen (Schlüssel verschlüsselt gespeichert).");
      return send(res, 200, await communityStatus());
    }
    if (path.startsWith("/api/community/owner/")) {
      const os = await ownerSecret.get();
      if (!os) throw new HttpError(403, "Nur für den Verwalter");
      const owner = <T>(p: string, init: { method?: string; body?: unknown } = {}) => community.call<T>(c.url, p, { ...init, token: c.token, ownerKey: os.key });
      const sub = path.slice("/api/community/owner".length);
      if (m === "GET" && sub === "/overview") return send(res, 200, await owner("/v1/owner/overview"));
      if (m === "POST" && sub === "/circles") return send(res, 201, await owner("/v1/owner/circles", { method: "POST", body: ownerCircleBody(await readJson(req), false) }));
      const ci = /^\/circles\/([^/]+)$/.exec(sub);
      if (ci) {
        if (!CIRCLE_ID.test(ci[1]!)) throw new HttpError(400, "Kreis ungültig");
        if (m === "PATCH") return send(res, 200, await owner(`/v1/owner/circles/${ci[1]}`, { method: "PATCH", body: ownerCircleBody(await readJson(req), true) }));
        if (m === "DELETE") {
          const b = await readJson(req);
          return send(res, 200, await owner(`/v1/owner/circles/${ci[1]}`, { method: "DELETE", body: { confirm: str(b.confirm, 30, "Bestätigung") } }));
        }
      }
      if (m === "POST" && sub === "/invites") return send(res, 201, await owner("/v1/owner/invites", { method: "POST", body: ownerInviteBody(await readJson(req)) }));
      const iv = /^\/invites\/([^/]+)$/.exec(sub);
      if (iv && m === "DELETE") {
        if (!INVITE_CODE.test(iv[1]!)) throw new HttpError(400, "Einladung ungültig");
        return send(res, 200, await owner(`/v1/owner/invites/${iv[1]}`, { method: "DELETE" }));
      }
      const mb = /^\/members\/([^/]+)$/.exec(sub);
      if (mb) {
        if (!PUBLIC_ID.test(mb[1]!)) throw new HttpError(400, "Mitglied ungültig");
        if (m === "PATCH") {
          const b = await readJson(req);
          if (typeof b.circleId !== "string" || !CIRCLE_ID.test(b.circleId)) throw new HttpError(400, "Kreis ungültig");
          return send(res, 200, await owner(`/v1/owner/members/${mb[1]}`, { method: "PATCH", body: { circleId: b.circleId } }));
        }
        if (m === "DELETE") return send(res, 200, await owner(`/v1/owner/members/${mb[1]}`, { method: "DELETE" }));
      }
      // Beitrittsanfragen: freischalten (mit Kreis), ablehnen, Anfragen an/aus
      const rq = /^\/requests\/([^/]+)\/(approve|reject)$/.exec(sub);
      if (rq && m === "POST") {
        if (!REQUEST_ID.test(rq[1]!)) throw new HttpError(400, "Anfrage ungültig");
        if (rq[2] === "reject") return send(res, 200, await owner(`/v1/owner/requests/${rq[1]}/reject`, { method: "POST", body: {} }));
        const b = await readJson(req);
        if (typeof b.circleId !== "string" || !CIRCLE_ID.test(b.circleId)) throw new HttpError(400, "Kreis ungültig");
        return send(res, 200, await owner(`/v1/owner/requests/${rq[1]}/approve`, { method: "POST", body: { circleId: b.circleId } }));
      }
      if (m === "PATCH" && sub === "/settings") {
        const b = await readJson(req);
        if (typeof b.requestsOpen !== "boolean") throw new HttpError(400, "requestsOpen muss true/false sein");
        return send(res, 200, await owner("/v1/owner/settings", { method: "PATCH", body: { requestsOpen: b.requestsOpen } }));
      }
      // Schluessel lokal vergessen (z. B. nach Verwalterwechsel)
      if (m === "POST" && sub === "/forget") { await ownerSecret.clear(); return send(res, 200, await communityStatus()); }
      throw new HttpError(404, "Unbekannter Endpunkt");
    }
    if (m === "PUT" && path === "/api/community/profile") {
      const b = await readJson(req);
      const body: Record<string, unknown> = {};
      if (b.displayName !== undefined) body.displayName = str(b.displayName, 40, "Name");
      if (b.avatar !== undefined) body.avatar = avatarOf(b.avatar);
      if (b.level !== undefined) { if (typeof b.level !== "number" || !Number.isFinite(b.level)) throw new HttpError(400, "Level ungueltig"); body.level = Math.max(1, Math.min(999, Math.round(b.level))); }
      return send(res, 200, await api("/v1/me", { method: "PUT", body }));
    }
    if (m === "PUT" && path === "/api/community/settings") {
      const b = await readJson(req);
      for (const k of Object.keys(DEFAULT_COMMUNITY_PREFS) as (keyof CommunityPrefs)[]) {
        if (k in b) { if (typeof b[k] !== "boolean") throw new HttpError(400, `${k} muss true/false sein`); settings.community[k] = b[k] as boolean; }
      }
      // Live-Teilen ausgeschaltet: sofort vom Server nehmen (nicht erst nach 60 s)
      if (b.shareLive === false) await api("/v1/live", { method: "DELETE" }).catch(() => {});
      // Verlaeufe ausgeschaltet (oder Details aus): alle Verlaeufe vom Server loeschen; aeltere Server kennen sie nicht (404)
      const noCurves = (e: unknown) => { if (!(e instanceof CommunityError && e.status === 404)) throw e; };
      if (b.shareCurves === false || b.shareDetails === false) { settings.community.shareCurves = false; await api("/v1/curves", { method: "DELETE" }).catch(noCurves); }
      // nur der HF-Verlauf aus: Verlaeufe loeschen, die App laedt sie ohne HF neu hoch
      else if (b.shareCurvesHr === false && settings.community.shareCurves) await api("/v1/curves", { method: "DELETE" }).catch(noCurves);
      // Fahrt-Details ausgeschaltet: alle vom Server loeschen (Fehler melden – sonst glaubt man sie geloescht)
      if (b.shareDetails === false) {
        await api("/v1/details", { method: "DELETE" });
        // Statistik: aeltere Server (vor v0.6.1) kennen sie nicht (404) – dort liegt auch keine
        await api("/v1/stats", { method: "DELETE" }).catch((e) => { if (!(e instanceof CommunityError && e.status === 404)) throw e; });
      }
      await saveSettings(settings);
      return send(res, 200, await communityStatus(settings));
    }
    if (m === "GET" && path === "/api/community/me") return send(res, 200, await api("/v1/me"));
    // ---- Am Handy/im Browser ansehen: einmaliger Kopplungscode (10 min) und Geraete verwalten ----
    // Der Code ist zum Abtippen gedacht (wie der Wiederherstellungscode); das Token des Dienstes bleibt hier.
    if (m === "POST" && path === "/api/community/web/pair") {
      const r = await api<{ code: unknown; expiresAt: unknown; ttlSec: unknown }>("/v1/web/pair", { method: "POST", body: {} });
      if (typeof r.code !== "string" || !/^[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(r.code) || typeof r.expiresAt !== "number") throw new CommunityError("Unerwartete Antwort vom Community-Server");
      return send(res, 200, { code: r.code, expiresAt: r.expiresAt, ttlSec: Number(r.ttlSec) || 600, url: `${c.url}/` });
    }
    if (m === "GET" && path === "/api/community/web/sessions") return send(res, 200, await api("/v1/web/sessions"));
    const wsess = /^\/api\/community\/web\/sessions(?:\/([A-Za-z0-9_-]{12}))?$/.exec(path);
    if (wsess && m === "DELETE") return send(res, 200, await api(`/v1/web/sessions${wsess[1] ? `/${wsess[1]}` : ""}`, { method: "DELETE" }));
    // ---- Gemeinsam fahren ----
    if (path === "/api/community/live") {
      if (m === "PUT") {
        if (!settings.community.shareLive) throw new HttpError(409, "Live-Teilen ist ausgeschaltet");
        return send(res, 200, await api("/v1/live", { method: "PUT", body: filterLive(await readJson(req), settings.community) }));
      }
      if (m === "DELETE") return send(res, 200, await api("/v1/live", { method: "DELETE" }));
      // Wer nicht teilt, fragt gar nicht erst (spart Verkehr; der Server liefert ohnehin nur Teilenden etwas)
      if (m === "GET") return send(res, 200, settings.community.shareLive ? await api("/v1/live?peek=1") : { sharing: false, riders: [], waves: [] });
    }
    const wave = /^\/api\/community\/live\/wave\/([A-Za-z0-9_-]{6,30})$/.exec(path);
    if (wave && m === "POST") {
      if (!settings.community.shareLive) throw new HttpError(409, "Live-Teilen ist ausgeschaltet");
      return send(res, 200, await api(`/v1/live/wave/${wave[1]}`, { method: "POST" }));
    }
    if (m === "GET" && path === "/api/community/feed") {
      const scope = url.searchParams.get("scope") === "following" ? "following" : "all";
      const before = Number(url.searchParams.get("before") ?? "");
      return send(res, 200, await api(`/v1/feed?scope=${scope}&limit=40${Number.isFinite(before) && before > 0 ? `&before=${Math.round(before)}` : ""}`));
    }
    if (m === "GET" && path === "/api/community/members") return send(res, 200, await api("/v1/members"));
    if (m === "GET" && path === "/api/community/dashboard") return send(res, 200, await api("/v1/dashboard"));
    const fol = /^\/api\/community\/follow\/([A-Za-z0-9_-]{6,30})$/.exec(path);
    if (fol && (m === "PUT" || m === "DELETE")) return send(res, 200, await api(`/v1/follow/${fol[1]}`, { method: m }));
    const act = /^\/api\/community\/activities\/([A-Za-z0-9-]{8,64})$/.exec(path);
    if (act && m === "DELETE") return send(res, 200, await api(`/v1/activities/${act[1]}`, { method: "DELETE" }));
    if (act && m === "PUT") {
      if (!settings.community.shareRides) throw new HttpError(409, "Fahrten teilen ist ausgeschaltet");
      const b = await readJson(req);
      if (b.kind === "import" && !settings.community.shareImported) throw new HttpError(409, "Importierte Fahrten teilen ist ausgeschaltet");
      return send(res, 200, await api(`/v1/activities/${act[1]}`, { method: "PUT", body: filterActivity(b, settings.community) }));
    }
    // ---- Geteilte eigene Trainings (nur Verbundene sehen sie; Teilen je Training per Haken in der App) ----
    if (path === "/api/community/workouts") {
      if (m === "GET") return send(res, 200, await api("/v1/workouts"));
      if (m === "PUT") return send(res, 200, await api("/v1/workouts", { method: "PUT", body: filterWorkouts(await readJson(req)) }));
      if (m === "DELETE") return send(res, 200, await api("/v1/workouts", { method: "DELETE" }));
    }
    // ---- Persoenliche Statistik fuer die Web-Ansicht (nur fuer das Mitglied selbst) ----
    if (path === "/api/community/stats" && m === "PUT") {
      if (!settings.community.shareDetails) throw new HttpError(409, "Fahrt-Details am Handy sind ausgeschaltet");
      return send(res, 200, await api("/v1/stats", { method: "PUT", body: filterStats(await readJson(req), settings.community) }));
    }
    // ---- Fahrt-Details fuer die Web-Ansicht (privat; geteilte auch fuer Verbundene) ----
    if (path === "/api/community/details" && m === "PUT") {
      if (!settings.community.shareDetails) throw new HttpError(409, "Fahrt-Details am Handy sind ausgeschaltet");
      const b = await readJson(req);
      if (!Array.isArray(b.items) || b.items.length > MAX_DETAILS_PER_REQUEST) throw new HttpError(400, `items: Liste mit hoechstens ${MAX_DETAILS_PER_REQUEST} Fahrten`);
      return send(res, 200, await api("/v1/details", { method: "PUT", body: { items: b.items.map((x) => filterDetail(x, settings.community)) } }));
    }
    if (path === "/api/community/details" && m === "GET") return send(res, 200, await api("/v1/details"));
    // ---- Verlaeufe (Leistung/Kadenz/Tempo/Hoehe, HF nur mit eigener Freigabe) ----
    const crv = /^\/api\/community\/curves\/([A-Za-z0-9-]{8,64})$/.exec(path);
    if (crv && m === "PUT") {
      if (!settings.community.shareDetails || !settings.community.shareCurves) throw new HttpError(409, "Verläufe am Handy sind ausgeschaltet");
      const b = await readJson(req);
      if (b.clientId !== crv[1]) throw new HttpError(400, "clientId passt nicht");
      return send(res, 200, await api(`/v1/curves/${crv[1]}`, { method: "PUT", body: filterCurves(b, settings.community) }));
    }
    if (crv && m === "DELETE") return send(res, 200, await api(`/v1/curves/${crv[1]}`, { method: "DELETE" }));
    if (path === "/api/community/curves" && m === "GET") return send(res, 200, await api("/v1/curves"));
    const det = /^\/api\/community\/details\/([A-Za-z0-9-]{8,64})$/.exec(path);
    if (det && m === "DELETE") return send(res, 200, await api(`/v1/details/${det[1]}`, { method: "DELETE" }));
    const ach = /^\/api\/community\/achievements\/([A-Za-z0-9:._-]{1,100})$/.exec(path);
    if (ach && m === "PUT") {
      if (!settings.community.shareAchievements) throw new HttpError(409, "Erfolge teilen ist ausgeschaltet");
      const b = await readJson(req);
      const body = { at: b.at, kind: b.kind, icon: b.icon, title: b.title, ...(b.detail !== undefined ? { detail: b.detail } : {}) };
      return send(res, 200, await api(`/v1/achievements/${ach[1]}`, { method: "PUT", body }));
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

  // ---------- Selbst-Update ----------
  async function handleUpdate(req: IncomingMessage, res: ServerResponse, m: string, path: string, url: URL) {
    const auto = (await loadSettings()).update.auto;
    if (m === "GET" && path === "/api/update") {
      const force = url.searchParams.get("check") === "1";
      // Automatisch nur mit Schalter; ohne Netz bleibt es still (kein Fehler beim Start)
      if (force) await updates.check(true);
      else if (auto) await updates.check().catch(() => {});
      return send(res, 200, updates.status(auto));
    }
    if (m === "PUT" && path === "/api/update/settings") {
      const b = await readJson(req);
      if (typeof b.auto !== "boolean") throw new HttpError(400, "auto ungueltig");
      const s = await loadSettings();
      await saveSettings({ ...s, update: { auto: b.auto } });
      return send(res, 200, updates.status(b.auto));
    }
    if (m === "POST" && path === "/api/update/install") {
      const b = await readJson(req);
      updates.install(b.version);
      return send(res, 202, updates.status(auto));
    }
    throw new HttpError(404, "Unbekannte Route");
  }

  async function handleStatic(req: IncomingMessage, res: ServerResponse, path: string) {
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "Methode nicht erlaubt");
    let rel: string;
    try { rel = path === "/" ? "index.html" : decodeURIComponent(path).replace(/^\/+/, ""); }
    catch { return send(res, 400, "Ungueltiger Pfad"); } // kaputte %-Kodierung: kein 500, kein Fehler-Log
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
      if (url.pathname === "/api/ping") return send(res, 200, { app: APP_NAME, version: APP_VERSION }); // fuer den Starter: laeuft schon? Nach dem Update: welche Version?
      if (url.pathname.startsWith("/api/")) return await handleApi(req, res, url.pathname, url);
      if (url.pathname === "/wahoo/callback" && req.method === "GET") return await handleWahooCallback(res, url);
      if (url.pathname === "/strava/callback" && req.method === "GET") return await handleCallback(req, res, url);
      return await handleStatic(req, res, url.pathname);
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      if (e instanceof UpdateError) return send(res, e.status, { error: e.message });
      if (e instanceof BackupError) return send(res, 400, { error: e.message });
      if (e instanceof MapServiceError) return send(res, e.status, { error: e.message });
      if (e instanceof CommunityError) return send(res, e.status, { error: e.message });
      if (e instanceof StravaError) return send(res, e.status === 401 ? 409 : 502, { error: e.message, retryable: e.retryable });
      if (e instanceof WahooError) return send(res, e.status === 401 ? 409 : 502, { error: e.message });
      if (e instanceof IntervalsError) return send(res, e.status === 401 || e.status === 403 ? 409 : 502, { error: e.message });
      if (e instanceof ZwiftFolderError) return send(res, e.status, { error: e.message });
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
