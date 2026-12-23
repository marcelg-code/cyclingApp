import { createHash } from "node:crypto";
import { USER_AGENT, MapServiceError, validLatLon } from "./mapServices";

/**
 * Outdoor-Daten – nur im lokalen Dienst, nur zu fest erlaubten Hosts (HTTPS, keine Umleitungen, Zeit- und Groessenlimits):
 *  - Wetter: Open-Meteo (offene Daten, ohne Konto/Schluessel). Gesendet: Ort auf 0,01° gerundet (~1 km) und Datum.
 *  - Untergrund: OpenStreetMap ueber die Overpass-API. Gesendet: vereinfachte Streckenlinie OHNE die ersten/letzten 500 m
 *    (schneidet die App ab, `surfaceQueryLine`) – Start/Ziel und damit z. B. der Wohnort bleiben privat.
 * Keine Konten, keine Namen, keine Zeiten der Fahrt, keine Gesundheitsdaten.
 */
export const FORECAST_BASE = "https://api.open-meteo.com/v1/forecast";
export const ARCHIVE_BASE = "https://archive-api.open-meteo.com/v1/archive";
export const OVERPASS_BASE = "https://overpass-api.de/api/interpreter";
export const MAX_LINE_POINTS = 3000;
const MAX_WEATHER_BYTES = 256 * 1024;
const MAX_OVERPASS_BYTES = 40 * 1024 * 1024;
const MAX_WAYS = 40_000;
const MAX_WAY_POINTS = 5000;
/** Vorhersage: bis 15 Tage voraus und 30 Tage zurueck; aelter → Archiv (ERA5). */
const FORECAST_AHEAD_DAYS = 15;
const FORECAST_BACK_DAYS = 30;
const DAY = 86_400_000;

type Fetch = typeof fetch;

function assertHost(url: string, allowed: string, testMode: boolean) {
  const u = new URL(url), a = new URL(allowed);
  if (testMode && u.hostname === "127.0.0.1") return;
  if (u.protocol !== "https:" || u.host !== a.host) throw new MapServiceError(`Host nicht erlaubt: ${u.hostname}`, 500);
}

async function readLimited(res: Response, max: number): Promise<string> {
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > max) throw new MapServiceError("Antwort zu groß");
  const text = await res.text();
  if (text.length > max) throw new MapServiceError("Antwort zu groß");
  return text;
}

export interface WeatherHourDto { t: number; tempC: number; rh: number; hpa: number; windMs: number; windFromDeg: number }

export const validDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

/** Stundenwetter fuer einen Ort und 1–2 Tage. */
export class WeatherService {
  private cache = new Map<string, { at: number; v: { source: "forecast" | "archive"; hours: WeatherHourDto[] } }>();
  constructor(private fetchImpl: Fetch = fetch, private bases = { forecast: FORECAST_BASE, archive: ARCHIVE_BASE }, private testMode = false, private now = () => Date.now()) {}

  async get(lat: number, lon: number, start: string, end: string): Promise<{ source: "forecast" | "archive"; hours: WeatherHourDto[] }> {
    if (!validLatLon([lat, lon])) throw new MapServiceError("Ungültiger Ort", 400);
    if (!validDay(start) || !validDay(end)) throw new MapServiceError("Ungültiges Datum", 400);
    const s = Date.parse(`${start}T00:00:00Z`), e = Date.parse(`${end}T00:00:00Z`);
    if (e < s || e - s > DAY) throw new MapServiceError("Höchstens zwei Tage", 400);
    if (s < Date.UTC(1950, 0, 1)) throw new MapServiceError("Wetterdaten erst ab 1950", 400);
    const today = Math.floor(this.now() / DAY) * DAY;
    if (e > today + FORECAST_AHEAD_DAYS * DAY) throw new MapServiceError(`Vorhersage nur bis ${FORECAST_AHEAD_DAYS} Tage im Voraus`, 422);
    const source = s >= today - FORECAST_BACK_DAYS * DAY ? "forecast" : "archive";
    const la = (Math.round(lat * 100) / 100).toFixed(2), lo = (Math.round(lon * 100) / 100).toFixed(2);
    const key = `${source}:${la}:${lo}:${start}:${end}`;
    const hit = this.cache.get(key);
    if (hit && this.now() - hit.at < (source === "forecast" ? 30 * 60_000 : 24 * 3600_000)) return hit.v;
    const q = new URLSearchParams({
      latitude: la, longitude: lo, start_date: start, end_date: end,
      hourly: "temperature_2m,relative_humidity_2m,pressure_msl,wind_speed_10m,wind_direction_10m",
      wind_speed_unit: "ms", timeformat: "unixtime", timezone: "GMT",
    });
    const url = `${source === "forecast" ? this.bases.forecast : this.bases.archive}?${q}`;
    assertHost(url, source === "forecast" ? FORECAST_BASE : ARCHIVE_BASE, this.testMode);
    let res: Response;
    try { res = await this.fetchImpl(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(20_000) }); }
    catch { throw new MapServiceError("Wetterdienst nicht erreichbar – Internetverbindung prüfen"); }
    const text = await readLimited(res, MAX_WEATHER_BYTES);
    if (!res.ok) throw new MapServiceError(res.status === 429 ? "Wetterdienst ausgelastet – später nochmal" : `Wetterdienst: HTTP ${res.status}`, res.status === 429 ? 503 : 502);
    let j: { hourly?: Record<string, unknown> };
    try { j = JSON.parse(text); } catch { throw new MapServiceError("Wetterdienst: unerwartetes Format"); }
    const h = j.hourly ?? {};
    const arr = (k: string) => (Array.isArray(h[k]) ? (h[k] as unknown[]) : []);
    const time = arr("time"), T = arr("temperature_2m"), RH = arr("relative_humidity_2m"), P = arr("pressure_msl"), W = arr("wind_speed_10m"), D = arr("wind_direction_10m");
    const num = (v: unknown, lo2: number, hi: number) => (typeof v === "number" && Number.isFinite(v) && v >= lo2 && v <= hi ? v : null);
    const hours: WeatherHourDto[] = [];
    for (let i = 0; i < Math.min(time.length, 72); i++) {
      const t = num(time[i], 0, 1e11), tempC = num(T[i], -80, 60), rh = num(RH[i], 0, 100), hpa = num(P[i], 850, 1100), windMs = num(W[i], 0, 80), dir = num(D[i], 0, 360);
      if (t === null || tempC === null || windMs === null || dir === null) continue;
      hours.push({ t: t * 1000, tempC, rh: rh ?? 60, hpa: hpa ?? 1013.25, windMs, windFromDeg: dir });
    }
    if (!hours.length) throw new MapServiceError("Keine Wetterdaten für diesen Tag", 422);
    const v = { source, hours } as const;
    if (this.cache.size > 50) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(key, { at: this.now(), v });
    return v;
  }
}

export interface OsmWayDto { tags: { surface?: string; highway?: string; tracktype?: string }; geometry: [number, number][] }

const TAG_VALUE = /^[a-z0-9_:;.\- ]{1,40}$/;
const r6 = (v: number) => Math.round(v * 1e6) / 1e6;

/** Wege entlang einer Linie (OSM/Overpass) – nur die Tags fuer den Untergrund. */
export class SurfaceService {
  private busy: Promise<unknown> = Promise.resolve();
  private cache = new Map<string, OsmWayDto[]>();
  constructor(private fetchImpl: Fetch = fetch, private base = OVERPASS_BASE, private testMode = false, private retryDelayMs = 2000) {}

  async ways(line: unknown): Promise<OsmWayDto[]> {
    if (!Array.isArray(line) || line.length < 2 || line.length > MAX_LINE_POINTS || !line.every(validLatLon)) {
      throw new MapServiceError(`2 bis ${MAX_LINE_POINTS} gültige Punkte nötig`, 400);
    }
    const pts = (line as [number, number][]).map(([a, b]) => [Math.round(a * 1e5) / 1e5, Math.round(b * 1e5) / 1e5] as const);
    const key = createHash("sha256").update(JSON.stringify(pts)).digest("hex");
    const hit = this.cache.get(key);
    if (hit) return hit;
    const parts: string[] = [];
    for (let i = 0; i < pts.length - 1; i += 400) {
      const chunk = pts.slice(i, Math.min(pts.length, i + 401));
      parts.push(`way(around:25,${chunk.map(([a, b]) => `${a},${b}`).join(",")})[highway];`);
    }
    const query = `[out:json][timeout:90][maxsize:268435456];(${parts.join("")});out tags geom;`;
    // eine Anfrage nach der anderen (Ruecksicht auf den oeffentlichen Server)
    const run = this.busy.then(() => this.fetchWays(query), () => this.fetchWays(query));
    this.busy = run.catch(() => {});
    const ways = await run;
    if (this.cache.size > 20) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(key, ways);
    return ways;
  }

  private async fetchWays(query: string): Promise<OsmWayDto[]> {
    assertHost(this.base, OVERPASS_BASE, this.testMode);
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await this.fetchImpl(this.base, {
          method: "POST", body: new URLSearchParams({ data: query }).toString(),
          headers: { "User-Agent": USER_AGENT, "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
          redirect: "error", signal: AbortSignal.timeout(120_000),
        });
      } catch { throw new MapServiceError("Untergrund-Dienst (OpenStreetMap) nicht erreichbar – Internetverbindung prüfen"); }
      if ((res.status === 429 || res.status === 504) && attempt === 0) { await res.body?.cancel().catch(() => {}); await new Promise((r) => setTimeout(r, this.retryDelayMs)); continue; }
      const text = await readLimited(res, MAX_OVERPASS_BYTES);
      if (!res.ok) throw new MapServiceError(res.status === 429 || res.status === 504 ? "Untergrund-Dienst ausgelastet – später nochmal" : `Untergrund-Dienst: HTTP ${res.status}`, res.status === 429 || res.status === 504 ? 503 : 502);
      let j: { elements?: unknown };
      try { j = JSON.parse(text); } catch { throw new MapServiceError("Untergrund-Dienst: unerwartetes Format"); }
      const els = Array.isArray(j.elements) ? j.elements : [];
      const out: OsmWayDto[] = [];
      for (const e of els) {
        if (out.length >= MAX_WAYS) break;
        if (!e || typeof e !== "object" || (e as { type?: unknown }).type !== "way") continue;
        const tags = ((e as { tags?: unknown }).tags ?? {}) as Record<string, unknown>;
        const geom = (e as { geometry?: unknown }).geometry;
        if (!Array.isArray(geom)) continue;
        const t: OsmWayDto["tags"] = {};
        for (const k of ["surface", "highway", "tracktype"] as const) {
          const v = tags[k];
          if (typeof v === "string" && TAG_VALUE.test(v)) t[k] = v;
        }
        const g: [number, number][] = [];
        for (const p of geom.slice(0, MAX_WAY_POINTS)) {
          const la = (p as { lat?: unknown })?.lat, lo = (p as { lon?: unknown })?.lon;
          if (validLatLon([la, lo])) g.push([r6(la as number), r6(lo as number)]);
        }
        if (g.length >= 2) out.push({ tags: t, geometry: g });
      }
      return out;
    }
  }
}
