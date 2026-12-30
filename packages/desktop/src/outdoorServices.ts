import { createHash } from "node:crypto";
import { USER_AGENT, MapServiceError, validLatLon } from "./mapServices";

/**
 * Outdoor-Daten – nur im lokalen Dienst, nur zu fest erlaubten Hosts (HTTPS, keine Umleitungen, Zeit- und Groessenlimits):
 *  - Wetter: Open-Meteo (offene Daten, ohne Konto/Schluessel). Gesendet: Ort auf 0,01° gerundet (~1 km) und Datum.
 *  - Untergrund: OpenStreetMap ueber die Overpass-API. Gesendet: vereinfachte Streckenlinie OHNE die ersten/letzten 500 m
 *    (schneidet die App ab, `surfaceQueryLine`) – Start/Ziel und damit z. B. der Wohnort bleiben privat.
 *  - Umgebung (Gebaeude, Wahrzeichen, Flaechen, Gewaesser, Baeume fuer die virtuelle Welt): ebenfalls Overpass, gleiche
 *    gekuerzte Linie (`surroundingsQueryLine`). Zurueck an die Seite gehen nur erlaubte Tags (kein Adress-/Personenbezug).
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

/** Eine Overpass-Abfrage (POST), einmal Wiederholung bei „ausgelastet“; liefert die Elemente der Antwort. */
async function overpassElements(fetchImpl: Fetch, base: string, testMode: boolean, retryDelayMs: number, query: string, label: string, timeoutMs = 120_000): Promise<unknown[]> {
  assertHost(base, OVERPASS_BASE, testMode);
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetchImpl(base, {
        method: "POST", body: new URLSearchParams({ data: query }).toString(),
        headers: { "User-Agent": USER_AGENT, "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        redirect: "error", signal: AbortSignal.timeout(timeoutMs),
      });
    } catch { throw new MapServiceError(`${label} (OpenStreetMap) nicht erreichbar – Internetverbindung prüfen`); }
    if ((res.status === 429 || res.status === 504) && attempt === 0) { await res.body?.cancel().catch(() => {}); await new Promise((r) => setTimeout(r, retryDelayMs)); continue; }
    const text = await readLimited(res, MAX_OVERPASS_BYTES);
    if (!res.ok) throw new MapServiceError(res.status === 429 || res.status === 504 ? `${label} ausgelastet – später nochmal` : `${label}: HTTP ${res.status}`, res.status === 429 || res.status === 504 ? 503 : 502);
    let j: { elements?: unknown };
    try { j = JSON.parse(text); } catch { throw new MapServiceError(`${label}: unerwartetes Format`); }
    return Array.isArray(j.elements) ? j.elements : [];
  }
}

/** Linie pruefen und auf ~1 m runden (gemeinsam fuer Untergrund und Umgebung) */
function queryLine(line: unknown): (readonly [number, number])[] {
  if (!Array.isArray(line) || line.length < 2 || line.length > MAX_LINE_POINTS || !line.every(validLatLon)) {
    throw new MapServiceError(`2 bis ${MAX_LINE_POINTS} gültige Punkte nötig`, 400);
  }
  return (line as [number, number][]).map(([a, b]) => [Math.round(a * 1e5) / 1e5, Math.round(b * 1e5) / 1e5] as const);
}

/** Wege entlang einer Linie (OSM/Overpass) – nur die Tags fuer den Untergrund. */
export class SurfaceService {
  private busy: Promise<unknown> = Promise.resolve();
  private cache = new Map<string, OsmWayDto[]>();
  constructor(private fetchImpl: Fetch = fetch, private base = OVERPASS_BASE, private testMode = false, private retryDelayMs = 2000) {}

  async ways(line: unknown): Promise<OsmWayDto[]> {
    const pts = queryLine(line);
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
    const els = await overpassElements(this.fetchImpl, this.base, this.testMode, this.retryDelayMs, query, "Untergrund-Dienst");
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

// ---------------------------------------------------------------- Umgebung fuer die virtuelle Welt

/** OSM-Objekt fuer die Seite: nur erlaubte Tags, Koordinaten geprueft und gerundet (~10 cm). */
export interface OsmFeatureDto { id: number; type: "node" | "way" | "relation"; tags: Record<string, string>; pt?: [number, number]; geom?: [number, number][]; rings?: [number, number][][] }

/** Tags, die die Welt braucht – alles andere (Adressen, Telefon, Betreiber …) bleibt beim Dienst. */
export const SURROUND_TAG_KEYS = [
  "building", "building:levels", "height", "roof:shape", "roof:levels", "building:colour", "roof:colour", "amenity", "religion", "historic", "memorial",
  "tourism", "artwork_type", "man_made", "tower:type", "power", "generator:source", "landuse", "natural", "leisure", "waterway", "water", "tunnel",
  "layer", "location", "leaf_type", "name", "place",
] as const;
const MAX_FEATURES = 80_000;
const MAX_FEATURE_POINTS = 20_000;
const MAX_TOTAL_POINTS = 3_000_000;
const NUM_VALUE = /^-?[0-9]{1,4}([.,][0-9]{1,2})?( ?m)?$/;
const COLOUR_VALUE = /^(#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6}|[a-zA-Z _-]{3,20})$/;
const LANDMARK_VALUES = "castle|fort|palace|manor|castle_wall|city_gate|ruins|tower|monument|memorial|wayside_cross|wayside_shrine|church|chapel|fountain|artwork|attraction|viewpoint|water_tower|windmill|lighthouse|chimney|obelisk|maypole|mast|cross|place_of_worship";

/** Tag-Wert pruefen: Name (Unicode, ohne Steuer-/Richtungszeichen, max. 60), Zahlen, Farben, sonst kurze Kleinbuchstaben-Werte */
/** Orte fuer Ortsschilder/Anzeige „wo bin ich“ (keine Einzelhoefe, keine Flurnamen) */
const PLACE_VALUES = new Set(["city", "town", "village", "hamlet", "suburb", "quarter", "borough"]);

export function cleanTag(k: string, v: unknown): string | null {
  if (typeof v !== "string") return null;
  if (k === "name") {
    const n = v.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim().slice(0, 60);
    return n || null;
  }
  if (k === "height" || k === "building:levels" || k === "roof:levels" || k === "layer") return NUM_VALUE.test(v.trim()) ? v.trim() : null;
  if (k === "building:colour" || k === "roof:colour") return COLOUR_VALUE.test(v.trim()) ? v.trim() : null;
  if (k === "place") return PLACE_VALUES.has(v) ? v : null;
  return TAG_VALUE.test(v) ? v : null;
}

/**
 * Gebaeude, Wahrzeichen, Flaechen, Gewaesser und Baeume entlang einer Linie (OSM/Overpass) fuer die virtuelle Welt.
 * Abfrage: Gebaeude bis 60 m, Wahrzeichen bis 300 m, Windraeder/Funktuerme bis 650 m, Flaechen/Gewaesser/Baeume bis 45 m,
 * Ortspunkte (`place`) bis 2,5 km bzw. Staedte bis 6 km (Ortsschilder)
 * und Flaechen, die die ganze Linie enthalten (is_in am ersten Punkt – z. B. ein grosser Wald).
 */
export class SurroundingsService {
  private busy: Promise<unknown> = Promise.resolve();
  private cache = new Map<string, OsmFeatureDto[]>();
  constructor(private fetchImpl: Fetch = fetch, private base = OVERPASS_BASE, private testMode = false, private retryDelayMs = 2000) {}

  /** Abfrage-Text (fuer Tests sichtbar) */
  static query(pts: readonly (readonly [number, number])[]): string {
    const parts: string[] = [];
    for (let i = 0; i < pts.length - 1; i += 400) {
      const c = pts.slice(i, Math.min(pts.length, i + 401)).map(([a, b]) => `${a},${b}`).join(",");
      parts.push(
        `wr(around:60,${c})["building"];`,
        `nwr(around:300,${c})[~"^(historic|tourism|man_made|amenity)$"~"^(${LANDMARK_VALUES})$"];`,
        `nwr(around:650,${c})["generator:source"="wind"];`,
        `nwr(around:650,${c})["tower:type"="communication"];`,
        `nwr(around:45,${c})[~"^(landuse|natural|leisure|waterway|water)$"~"."];`,
        `node(around:6000,${c})["place"~"^(city|town)$"]["name"];`,
        `node(around:2500,${c})["place"~"^(village|hamlet|suburb|quarter|borough)$"]["name"];`,
      );
    }
    const [a, b] = pts[0]!;
    return `[out:json][timeout:180][maxsize:536870912];is_in(${a},${b})->.inside;(${parts.join("")}wr(pivot.inside)[~"^(landuse|natural|leisure|water)$"~"."];)->.all;`
      + "node.all;out qt;way.all;out tags geom qt;rel.all;out geom qt;";
  }

  async features(line: unknown): Promise<OsmFeatureDto[]> {
    const pts = queryLine(line);
    const key = createHash("sha256").update(JSON.stringify(pts)).digest("hex");
    const hit = this.cache.get(key);
    if (hit) return hit;
    const query = SurroundingsService.query(pts);
    // eine Anfrage nach der anderen (Ruecksicht auf den oeffentlichen Server)
    const run = this.busy.then(() => this.fetch(query), () => this.fetch(query));
    this.busy = run.catch(() => {});
    const out = await run;
    if (this.cache.size > 5) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(key, out);
    return out;
  }

  private async fetch(query: string): Promise<OsmFeatureDto[]> {
    const els = await overpassElements(this.fetchImpl, this.base, this.testMode, this.retryDelayMs, query, "Umgebungs-Dienst", 200_000);
    const out: OsmFeatureDto[] = [];
    const seen = new Set<string>();
    let total = 0;
    const pt = (p: unknown): [number, number] | null => {
      const la = (p as { lat?: unknown })?.lat, lo = (p as { lon?: unknown })?.lon;
      return validLatLon([la, lo]) ? [r6(la as number), r6(lo as number)] : null;
    };
    const line = (g: unknown): [number, number][] => {
      if (!Array.isArray(g)) return [];
      const r: [number, number][] = [];
      for (const p of g.slice(0, MAX_FEATURE_POINTS)) { const q = pt(p); if (q) r.push(q); }
      return r;
    };
    for (const e of els) {
      if (out.length >= MAX_FEATURES || total >= MAX_TOTAL_POINTS) break;
      if (!e || typeof e !== "object") continue;
      const o = e as { type?: unknown; id?: unknown; tags?: unknown; members?: unknown; geometry?: unknown };
      if ((o.type !== "node" && o.type !== "way" && o.type !== "relation") || typeof o.id !== "number" || !Number.isSafeInteger(o.id)) continue;
      const k = `${o.type}${o.id}`;
      if (seen.has(k)) continue;
      const raw = (o.tags && typeof o.tags === "object" ? o.tags : {}) as Record<string, unknown>;
      const tags: Record<string, string> = {};
      for (const key of SURROUND_TAG_KEYS) { const v = cleanTag(key, raw[key]); if (v !== null) tags[key] = v; }
      if (!Object.keys(tags).some((t) => t !== "name")) continue;
      const f: OsmFeatureDto = { id: o.id, type: o.type, tags };
      if (o.type === "node") {
        const q = pt(e);
        if (!q) continue;
        f.pt = q; total += 1;
      } else if (o.type === "way") {
        const g = line(o.geometry);
        if (g.length < 2) continue;
        f.geom = g; total += g.length;
      } else {
        if (!Array.isArray(o.members)) continue;
        const rings: [number, number][][] = [];
        let n = 0;
        for (const m of o.members) {
          if (!m || typeof m !== "object" || (m as { type?: unknown }).type !== "way") continue;
          const g = line((m as { geometry?: unknown }).geometry);
          if (g.length < 2 || n + g.length > MAX_FEATURE_POINTS) continue;
          rings.push(g); n += g.length;
        }
        if (!rings.length) continue;
        f.rings = rings; total += n;
      }
      seen.add(k);
      out.push(f);
    }
    return out;
  }
}
