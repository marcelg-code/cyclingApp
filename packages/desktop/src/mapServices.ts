import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { dirname, join } from "node:path";
import { APP_NAME, APP_VERSION } from "./config";

/**
 * Karte und Tourenplanung – nur im lokalen Dienst, nur zu fest erlaubten Hosts (HTTPS, keine Umleitungen):
 *  - Kartenkacheln von OpenStreetMap (lokal zwischengespeichert, Nutzungsregeln: https://operations.osmfoundation.org/policies/tiles/)
 *  - Routenberechnung mit BRouter (Rennrad-Profil „fastbike“: Strasse bevorzugt, kein Schotter)
 * Gesendet werden nur Kachelnummern bzw. die Pin-Koordinaten – keine Konten, keine persoenlichen Daten.
 * Erlaubte Untergruende: aus dem Profil des Servers (profiles2/<profil>.brf) wird ein eigenes Profil gebaut, in dem nicht
 * erlaubte Untergruende nicht befahrbar sind, und bei BRouter hochgeladen (enthaelt nur die Auswahl, keine Koordinaten).
 */
export const TILE_BASE = "https://tile.openstreetmap.org";
export const BROUTER_BASE = "https://brouter.de/brouter";
export const USER_AGENT = `${APP_NAME}/${APP_VERSION} (local desktop cycling app)`;
export const ROUTE_PROFILES = ["fastbike", "trekking"] as const;
export type RouteProfile = (typeof ROUTE_PROFILES)[number];
export const MAX_WAYPOINTS = 30;
export const MAX_TILE_BYTES = 1024 * 1024;
export const MAX_GPX_BYTES = 10 * 1024 * 1024;
export const TILE_MAX_AGE_MS = 30 * 24 * 3600 * 1000;
export const MAX_ZOOM = 18;

/** Untergrund-Klassen (wie core/surface.ts) und ihre OSM-Werte im Routing-Profil */
export const SURFACE_KEYS = ["asphalt", "paving", "cobbles", "gravel", "unpaved"] as const;
export type SurfaceKey = (typeof SURFACE_KEYS)[number];
const SURFACE_VALUES: Record<SurfaceKey, string[]> = {
  asphalt: ["asphalt", "paved", "concrete"],
  paving: ["paving_stones", "wood", "metal"],
  cobbles: ["sett", "cobblestone"],
  gravel: ["compacted", "fine_gravel", "gravel", "pebblestone", "unpaved", "rock", "stone", "clay"],
  unpaved: ["dirt", "earth", "ground", "grass", "grass_paver", "mud", "sand"],
};
const MAX_PROFILE_BYTES = 256 * 1024;
const MAX_LOOKUPS_BYTES = 1024 * 1024;
const PROFILE_TTL_MS = 6 * 3600 * 1000;

/** OSM-Werte einer Lookup-Tabelle (nur Hauptnamen, z. B. surface;… asphalt) */
export function lookupValues(lookups: string, tag: string): Set<string> {
  const out = new Set<string>();
  const re = new RegExp(`^${tag};\\d+\\s+(\\S+)`, "gm");
  for (const m of lookups.matchAll(re)) out.add(m[1]!);
  return out;
}

/**
 * Baut aus einem BRouter-Profil ein Profil mit erlaubten Untergruenden: der urspruengliche Kostenfaktor bleibt,
 * nicht erlaubte Wege werden unbefahrbar (10000). Wege ohne surface-Tag: nach highway/tracktype wie in core/surface.ts.
 * Nur Werte, die der Server kennt (`known`), damit das Profil nicht an unbekannten Lookup-Werten scheitert.
 */
export function buildSurfaceProfile(base: string, allowed: readonly SurfaceKey[], known: Set<string>): string {
  const lines = base.split(/\r?\n/);
  const idx = lines.findIndex((l) => /^assign\s+costfactor\s*(#.*)?$/.test(l));
  const node = lines.findIndex((l) => l.startsWith("---context:node"));
  if (idx < 0 || node < 0 || node < idx || lines.filter((l) => /^assign\s+costfactor\b/.test(l)).length !== 1) throw new MapServiceError("Routenprofil: unerwartetes Format");
  const ok = (k: SurfaceKey) => (allowed.includes(k) ? 1 : 0);
  const vals = (k: SurfaceKey) => SURFACE_VALUES[k].filter((v) => known.has(v));
  const sw = (k: SurfaceKey) => (vals(k).length ? `  switch surface=${vals(k).join("|")} ${ok(k)}` : null);
  const tracktypes = ["grade3", "grade4", "grade5"].filter((v) => known.has(v));
  const block = [
    "# RideApp: erlaubte Untergruende (1 = erlaubt, 0 = nicht befahrbar)",
    "assign rideapp_surface_ok",
    ...SURFACE_KEYS.map(sw).filter((l): l is string => l !== null),
    `  switch highway=track switch tracktype=grade1 ${ok("asphalt")} ${tracktypes.length ? `switch tracktype=${tracktypes.join("|")} ${ok("unpaved")} ` : ""}${ok("gravel")}`,
    `  switch highway=path|bridleway ${ok("unpaved")}`,
    `  switch highway=footway|pedestrian|steps ${ok("paving")}`,
    `  ${ok("asphalt")}`,
    "",
    "assign costfactor",
    "  switch rideapp_surface_ok costfactor_base 10000",
    "",
  ];
  const out = [...lines];
  out[idx] = "assign costfactor_base";
  out.splice(node, 0, ...block);
  return out.join("\n");
}

export class MapServiceError extends Error { constructor(m: string, readonly status = 502) { super(m); } }

type Fetch = typeof fetch;

function assertHost(url: string, allowed: string, testMode: boolean) {
  const u = new URL(url), a = new URL(allowed);
  if (testMode && u.hostname === "127.0.0.1") return;
  if (u.protocol !== "https:" || u.host !== a.host) throw new MapServiceError(`Host nicht erlaubt: ${u.hostname}`, 500);
}

/** Einfache Begrenzung paralleler Anfragen (Ruecksicht auf die Server). */
class Limiter {
  private active = 0;
  private queue: (() => void)[] = [];
  constructor(private max: number) {}
  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) await new Promise<void>((r) => this.queue.push(r));
    this.active++;
    try { return await fn(); } finally { this.active--; this.queue.shift()?.(); }
  }
}

export const validTile = (z: number, x: number, y: number) =>
  Number.isInteger(z) && Number.isInteger(x) && Number.isInteger(y) && z >= 0 && z <= MAX_ZOOM && x >= 0 && y >= 0 && x < 2 ** z && y < 2 ** z;

/** OSM-Kacheln mit Plattencache (30 Tage). */
export class TileProxy {
  private limiter = new Limiter(2);
  private inflight = new Map<string, Promise<Buffer>>();
  constructor(private cacheDir: string, private fetchImpl: Fetch = fetch, private base = TILE_BASE, private testMode = false) {}

  async get(z: number, x: number, y: number): Promise<Buffer> {
    if (!validTile(z, x, y)) throw new MapServiceError("Ungültige Kachel", 400);
    const file = join(this.cacheDir, String(z), String(x), `${y}.png`);
    try {
      const s = await stat(file);
      if (Date.now() - s.mtimeMs < TILE_MAX_AGE_MS) return await readFile(file);
    } catch { /* nicht im Cache */ }
    const key = `${z}/${x}/${y}`;
    const running = this.inflight.get(key);
    if (running) return running;
    const p = this.limiter.run(() => this.fetchTile(z, x, y)).then(async (buf) => {
      await mkdir(dirname(file), { recursive: true });
      const tmp = `${file}.${randomBytes(3).toString("hex")}.tmp`;
      await writeFile(tmp, buf);
      await rename(tmp, file).catch(() => {});
      return buf;
    }).finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  private async fetchTile(z: number, x: number, y: number): Promise<Buffer> {
    const url = `${this.base}/${z}/${x}/${y}.png`;
    assertHost(url, TILE_BASE, this.testMode);
    let res: Response;
    try { res = await this.fetchImpl(url, { headers: { "User-Agent": USER_AGENT }, redirect: "error", signal: AbortSignal.timeout(15_000) }); }
    catch { throw new MapServiceError("Karte nicht erreichbar – Internetverbindung prüfen"); }
    if (!res.ok) throw new MapServiceError(`Karte: HTTP ${res.status}`);
    if (!(res.headers.get("content-type") ?? "").startsWith("image/png")) throw new MapServiceError("Karte: unerwartetes Format");
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_TILE_BYTES) throw new MapServiceError("Karte: Kachel zu groß");
    return buf;
  }
}

export const validLatLon = (p: unknown): p is [number, number] =>
  Array.isArray(p) && p.length === 2 && typeof p[0] === "number" && typeof p[1] === "number"
  && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 85 && Math.abs(p[1]) <= 180;

/** Rennrad-Routing mit BRouter. Liefert GPX (mit Hoehe). Bei Ueberlast einmal neu versuchen. */
export class RoutePlanner {
  private limiter = new Limiter(1);
  private lookups: Promise<Set<string>> | null = null;
  private custom = new Map<string, { id: string; at: number }>();
  constructor(private fetchImpl: Fetch = fetch, private base = BROUTER_BASE, private testMode = false, private retryDelayMs = 1500) {}

  private async getText(url: string, max: number, init: RequestInit = {}): Promise<{ res: Response; text: string }> {
    assertHost(url, BROUTER_BASE, this.testMode);
    let res: Response;
    try { res = await this.fetchImpl(url, { ...init, headers: { "User-Agent": USER_AGENT, ...(init.headers ?? {}) }, redirect: "error", signal: AbortSignal.timeout(30_000) }); }
    catch { throw new MapServiceError("Routenplaner nicht erreichbar – Internetverbindung prüfen"); }
    const text = await res.text();
    if (text.length > max) throw new MapServiceError("Routenplaner: Antwort zu groß");
    return { res, text };
  }

  /** Eigenes Profil mit erlaubten Untergruenden (zwischengespeichert, 6 h). */
  private async customProfile(profile: RouteProfile, allowed: SurfaceKey[], fresh = false): Promise<string> {
    const key = `${profile}:${allowed.join(",")}`;
    const hit = this.custom.get(key);
    if (hit && !fresh && Date.now() - hit.at < PROFILE_TTL_MS) return hit.id;
    if (!this.lookups) {
      this.lookups = this.getText(`${this.base}/profiles2/lookups.dat`, MAX_LOOKUPS_BYTES).then(({ res, text }) => {
        if (!res.ok) throw new MapServiceError(`Routenplaner: HTTP ${res.status}`);
        const s = lookupValues(text, "surface");
        for (const t of lookupValues(text, "tracktype")) s.add(t);
        if (!s.has("asphalt")) throw new MapServiceError("Routenplaner: unerwartete Lookup-Tabelle");
        return s;
      });
      this.lookups.catch(() => { this.lookups = null; });
    }
    const known = await this.lookups;
    const { res, text: base } = await this.getText(`${this.base}/profiles2/${profile}.brf`, MAX_PROFILE_BYTES);
    if (!res.ok) throw new MapServiceError(`Routenplaner: HTTP ${res.status}`);
    const brf = buildSurfaceProfile(base, allowed, known);
    const up = await this.getText(`${this.base}/profile`, 64 * 1024, { method: "POST", body: brf, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    let j: { profileid?: unknown; error?: unknown };
    try { j = JSON.parse(up.text); } catch { throw new MapServiceError("Routenplaner: unerwartete Antwort beim Profil"); }
    if (typeof j.error === "string" && j.error) throw new MapServiceError("Routenplaner: Untergrund-Profil wurde abgelehnt");
    if (typeof j.profileid !== "string" || !/^custom_\d{1,24}$/.test(j.profileid)) throw new MapServiceError("Routenplaner: unerwartete Antwort beim Profil");
    this.custom.set(key, { id: j.profileid, at: Date.now() });
    return j.profileid;
  }

  async plan(points: [number, number][], profile: RouteProfile = "fastbike", surfaces?: readonly string[]): Promise<string> {
    if (!ROUTE_PROFILES.includes(profile)) throw new MapServiceError("Unbekanntes Profil", 400);
    if (points.length < 2 || points.length > MAX_WAYPOINTS || !points.every(validLatLon)) throw new MapServiceError(`2 bis ${MAX_WAYPOINTS} gültige Punkte nötig`, 400);
    if (surfaces !== undefined && (!Array.isArray(surfaces) || surfaces.length === 0 || !surfaces.every((s) => (SURFACE_KEYS as readonly string[]).includes(s)))) {
      throw new MapServiceError("Ungültige Untergründe", 400);
    }
    const allowed = surfaces ? SURFACE_KEYS.filter((k) => surfaces.includes(k)) : [];
    const restricted = allowed.length > 0 && allowed.length < SURFACE_KEYS.length;
    const lonlats = points.map(([lat, lon]) => `${lon.toFixed(6)},${lat.toFixed(6)}`).join("|");
    const urlFor = (p: string) => `${this.base}?lonlats=${encodeURIComponent(lonlats)}&profile=${p}&alternativeidx=0&format=gpx`;
    assertHost(urlFor(profile), BROUTER_BASE, this.testMode);
    return this.limiter.run(async () => {
      let url = urlFor(restricted ? await this.customProfile(profile, allowed) : profile);
      let reuploaded = false;
      for (let attempt = 0; ; attempt++) {
        let res: Response;
        try { res = await this.fetchImpl(url, { headers: { "User-Agent": USER_AGENT }, redirect: "error", signal: AbortSignal.timeout(60_000) }); }
        catch { throw new MapServiceError("Routenplaner nicht erreichbar – Internetverbindung prüfen"); }
        const text = await res.text();
        if (text.length > MAX_GPX_BYTES) throw new MapServiceError("Route zu groß");
        if (res.ok && /^\s*<\?xml/.test(text) && /<gpx[\s>]/.test(text)) return text;
        // BRouter meldet Ueberlast/Fehler als Text (HTTP 400/500)
        const busy = /watchdog|busy|timeout/i.test(text) || res.status >= 500;
        if (busy && attempt < (restricted ? 2 : 1)) { await new Promise((r) => setTimeout(r, this.retryDelayMs)); continue; }
        // eigenes Profil abgelaufen (Server raeumt auf) → einmal neu hochladen
        if (restricted && !reuploaded && /profile|custom_/i.test(text) && !/not mapped|no track found/i.test(text)) {
          reuploaded = true; url = urlFor(await this.customProfile(profile, allowed, true)); continue;
        }
        if (/not mapped|position not mapped|no track found|operation killed/i.test(text)) {
          throw new MapServiceError(busy ? "Routenplaner ist gerade ausgelastet – bitte gleich nochmal versuchen"
            : restricted ? "Keine Route nur mit den gewählten Untergründen – weitere Untergründe erlauben oder Punkte verschieben" : "Keine Route gefunden – Punkte näher an eine Straße setzen", 422);
        }
        throw new MapServiceError(busy ? "Routenplaner ist gerade ausgelastet – bitte gleich nochmal versuchen" : `Routenplaner: ${text.slice(0, 120)}`, busy ? 503 : 502);
      }
    });
  }
}
