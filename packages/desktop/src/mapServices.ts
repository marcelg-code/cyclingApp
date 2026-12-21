import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { dirname, join } from "node:path";
import { APP_NAME, APP_VERSION } from "./config";

/**
 * Karte und Tourenplanung – nur im lokalen Dienst, nur zu fest erlaubten Hosts (HTTPS, keine Umleitungen):
 *  - Kartenkacheln von OpenStreetMap (lokal zwischengespeichert, Nutzungsregeln: https://operations.osmfoundation.org/policies/tiles/)
 *  - Routenberechnung mit BRouter (Rennrad-Profil „fastbike“: Strasse bevorzugt, kein Schotter)
 * Gesendet werden nur Kachelnummern bzw. die Pin-Koordinaten – keine Konten, keine persoenlichen Daten.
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
  constructor(private fetchImpl: Fetch = fetch, private base = BROUTER_BASE, private testMode = false, private retryDelayMs = 1500) {}

  async plan(points: [number, number][], profile: RouteProfile = "fastbike"): Promise<string> {
    if (!ROUTE_PROFILES.includes(profile)) throw new MapServiceError("Unbekanntes Profil", 400);
    if (points.length < 2 || points.length > MAX_WAYPOINTS || !points.every(validLatLon)) throw new MapServiceError(`2 bis ${MAX_WAYPOINTS} gültige Punkte nötig`, 400);
    const lonlats = points.map(([lat, lon]) => `${lon.toFixed(6)},${lat.toFixed(6)}`).join("|");
    const url = `${this.base}?lonlats=${encodeURIComponent(lonlats)}&profile=${profile}&alternativeidx=0&format=gpx`;
    assertHost(url, BROUTER_BASE, this.testMode);
    return this.limiter.run(async () => {
      for (let attempt = 0; ; attempt++) {
        let res: Response;
        try { res = await this.fetchImpl(url, { headers: { "User-Agent": USER_AGENT }, redirect: "error", signal: AbortSignal.timeout(60_000) }); }
        catch { throw new MapServiceError("Routenplaner nicht erreichbar – Internetverbindung prüfen"); }
        const text = await res.text();
        if (text.length > MAX_GPX_BYTES) throw new MapServiceError("Route zu groß");
        if (res.ok && /^\s*<\?xml/.test(text) && /<gpx[\s>]/.test(text)) return text;
        // BRouter meldet Ueberlast/Fehler als Text (HTTP 400/500)
        const busy = /watchdog|busy|timeout/i.test(text) || res.status >= 500;
        if (busy && attempt === 0) { await new Promise((r) => setTimeout(r, this.retryDelayMs)); continue; }
        if (/not mapped|position not mapped|no track found|operation killed/i.test(text)) {
          throw new MapServiceError(busy ? "Routenplaner ist gerade ausgelastet – bitte gleich nochmal versuchen" : "Keine Route gefunden – Punkte näher an eine Straße setzen", 422);
        }
        throw new MapServiceError(busy ? "Routenplaner ist gerade ausgelastet – bitte gleich nochmal versuchen" : `Routenplaner: ${text.slice(0, 120)}`, busy ? 503 : 502);
      }
    });
  }
}
