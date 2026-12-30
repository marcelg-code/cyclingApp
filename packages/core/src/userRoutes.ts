import { buildProfile, detectClimbs } from "./course";
import type { TrackPoint } from "./gpx";
import { destination, haversine } from "./physics";
import { SCENERY_LABEL, buildVirtualRoute, type Scenery, type VirtualRoute } from "./virtualRoutes";
import { surfaceChoice, type SurfaceClass } from "./surface";
import type { SurroundingsInfo } from "./surroundings";

/**
 * Eigene Strecken: aus Outdoor-Fahrten, GPX/FIT-Dateien oder der Tourenplanung.
 * Gespeichert wird eine vereinfachte Spur (alle ~15 m); daraus entstehen die virtuelle Welt, GPX und FIT-Kurs.
 */
export type RouteOrigin = "ride" | "file" | "planned";

/** Woher die Strecke stammt (fuer den Hinweis in „Meine Strecken“): App/Dienst, Geraet, Dateiformat */
export interface RouteSource { app?: string; device?: string; format?: "gpx" | "fit" }

/** Dienst bzw. Quelle einer Fahrt (RideRecord.external.kind / OutdoorActivity.source.kind) → Name */
const SOURCE_APP: Record<string, string> = { wahoo: "Wahoo", strava: "Strava", garmin: "Garmin", karoo: "Hammerhead Karoo", intervals: "intervals.icu", zwift: "Zwift" };
export const sourceApp = (kind: string | undefined) => (kind ? SOURCE_APP[kind] : undefined);

const clip = (v: unknown) => (typeof v === "string" && v.trim() ? v.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 40) : undefined);
/** Herkunft aus Quelle (kind), Geraet, Dateiname/-format und App bilden; leere Felder fallen weg */
export function makeRouteSource(o: { kind?: string; device?: string; fileName?: string; format?: string; app?: string }): RouteSource | undefined {
  const ext = o.format ?? /\.(gpx|fit)(?::|$)/i.exec(o.fileName ?? "")?.[1]?.toLowerCase();
  const app = clip(o.app) ?? sourceApp(o.kind);
  const device = clip(o.device);
  const out: RouteSource = { ...(app ? { app } : {}), ...(device && device !== app ? { device } : {}), ...(ext === "gpx" || ext === "fit" ? { format: ext } : {}) };
  return Object.keys(out).length ? out : undefined;
}

/**
 * Kurzer Hinweis, woher die Strecke kommt, z. B. „Fahrt mit Wahoo · ELEMNT BOLT“, „GPX von Komoot“, „FIT · Garmin“.
 * null = nichts bekannt (geplante Strecken tragen schon „Geplant“).
 */
export function routeSourceLabel(r: { origin: RouteOrigin; source?: RouteSource }): string | null {
  const s = r.source;
  if (r.origin === "planned") return null;
  if (r.origin === "ride") {
    const who = s?.app ?? s?.device;
    if (!who) return s?.format ? `Fahrt aus ${s.format.toUpperCase()}-Datei` : null;
    return `Fahrt mit ${who}${s?.app && s.device ? ` · ${s.device}` : ""}`;
  }
  if (!s) return null;
  const fmt = s.format ? s.format.toUpperCase() : "Datei";
  if (s.app) return `${fmt} von ${s.app}${s.device ? ` · ${s.device}` : ""}`;
  return s.device ? `${fmt}-Datei von ${s.device}` : s.format ? `${fmt}-Datei` : null;
}

export interface UserRoute {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  origin: RouteOrigin;
  /** [lat, lon, ele] entlang der Strecke */
  track: [number, number, number][];
  /** Pins der Planung [lat, lon] */
  waypoints?: [number, number][];
  roundTrip?: boolean;
  /** beim Planen erlaubte Untergruende (fehlt = alle) */
  surfaces?: SurfaceClass[];
  distanceM: number;
  gainM: number;
  /** Outdoor-Fahrt, aus der die Strecke stammt */
  rideId?: string;
  /** an Wahoo gesendet */
  wahoo?: { id: string; at: number };
  /** Herkunft (Dienst/App, Geraet, Format) */
  source?: RouteSource;
  /** Geplante Route (Planer, GPX/FIT ohne Zeitstempel): Strassenverlauf 1:1, nur die Hoehe geglaettet */
  exact?: boolean;
  /** true, wenn keine GPS-Spur vorlag und Kurven nachgebildet wurden */
  synthetic?: boolean;
  /** Gewaehlte Welt (sonst automatisch passend zum Gelaende) */
  scenery?: Scenery;
  /** Echte Umgebung geladen (Kurzfassung; die Objekte liegen in einer eigenen Tabelle, nicht in der Sicherung) */
  surroundings?: SurroundingsInfo;
}

export const ROUTE_STEP_M = 15;
/** Geplante Routen: feiner abgetastet und ungeglaettet (Ecken weichen hoechstens ~3 m ab) */
export const EXACT_STEP_M = 10;
/** Weiter als das auseinander: A→B-Strecke (wird virtuell als Hin- und Rueckweg gefahren). */
export const LOOP_GAP_M = 300;

/** Spur gleichmaessig vereinfachen (geglaettete Positionen/Hoehe alle ~15 m; exact: Positionen 1:1 alle 10 m). */
export function simplifyTrack(points: TrackPoint[], step = ROUTE_STEP_M, exact = false): { track: UserRoute["track"]; distanceM: number; gainM: number } {
  const valid = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
  if (valid.length < 2) throw new Error("Die Strecke hat zu wenige GPS-Punkte");
  const p = buildProfile(valid, exact ? Math.min(step, EXACT_STEP_M) : step, { exact });
  if (p.totalDist < 200) throw new Error("Die Strecke ist kürzer als 200 m");
  const r = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
  return {
    track: p.dist.map((_, i) => [r(p.lat[i]!, 6), r(p.lon[i]!, 6), r(p.ele[i]!, 1)] as [number, number, number]),
    distanceM: Math.round(p.totalDist), gainM: Math.round(p.gain),
  };
}

export function makeUserRoute(o: { id: string; name: string; origin: RouteOrigin; points: TrackPoint[]; waypoints?: [number, number][]; roundTrip?: boolean; surfaces?: SurfaceClass[]; rideId?: string; synthetic?: boolean; source?: RouteSource; now?: number }): UserRoute {
  const surfaces = surfaceChoice(o.surfaces);
  const exact = !o.synthetic && plannedGeometry(o.origin, o.points);
  const s = simplifyTrack(o.points, ROUTE_STEP_M, exact);
  const now = o.now ?? Date.now();
  return {
    id: o.id, name: o.name.trim().slice(0, 80) || "Meine Strecke", createdAt: now, updatedAt: now, origin: o.origin, ...s,
    ...(o.waypoints ? { waypoints: o.waypoints } : {}), ...(o.roundTrip ? { roundTrip: true } : {}), ...(surfaces ? { surfaces } : {}),
    ...(o.rideId ? { rideId: o.rideId } : {}), ...(o.synthetic ? { synthetic: true } : {}), ...(o.source ? { source: o.source } : {}),
    ...(exact ? { exact: true } : {}),
  };
}

/**
 * Geplante Geometrie (Strassenverlauf aus einem Routenplaner, kein GPS-Rauschen): aus dem Planer, oder eine Datei ohne
 * Zeitstempel (GPX/FIT-Kurs aus Komoot, BRouter, Strava-Route …). Aufgezeichnete Fahrten haben Zeitstempel.
 */
export function plannedGeometry(origin: RouteOrigin, points: readonly TrackPoint[]): boolean {
  if (origin === "planned") return true;
  return origin === "file" && points.length > 1 && !points.some((p) => p.time !== undefined);
}
/** Strassenverlauf 1:1 fahren? (aeltere geplante Touren ohne Kennzeichen ebenso) */
export const isExactRoute = (r: Pick<UserRoute, "exact" | "origin" | "synthetic">) => !r.synthetic && (r.exact ?? r.origin === "planned");

export const routePoints = (r: Pick<UserRoute, "track">): TrackPoint[] => r.track.map(([lat, lon, ele]) => ({ lat, lon, ele }));

/** Ist die Strecke ein Rundkurs (Start ≈ Ziel)? */
export function isLoop(r: Pick<UserRoute, "track">): boolean {
  const a = r.track[0]!, b = r.track[r.track.length - 1]!;
  return haversine(a[0], a[1], b[0], b[1]) <= LOOP_GAP_M;
}

/** Landschaft passend zum Gelaende: Berge → alpin, flach → See, sonst Wald. */
export function pickScenery(distanceM: number, gainM: number, maxEle: number): Scenery {
  const perKm = gainM / Math.max(1, distanceM / 1000);
  if (maxEle > 900 || perKm > 18) return "alpine";
  if (perKm < 5) return "lake";
  return "forest";
}

/**
 * Eigene Strecke → fahrbare virtuelle Welt. A→B-Strecken werden als Hin- und Rueckweg gebaut,
 * damit die Runde nahtlos weitergeht (Wendepunkt als Markierung).
 */
export function virtualFromUserRoute(r: UserRoute): VirtualRoute {
  const pts = routePoints(r);
  const loop = isLoop(r);
  let maxEle = -Infinity;
  for (const t of r.track) if (t[2] > maxEle) maxEle = t[2]; // Schleife statt Math.max(...): lange Spuren sprengen sonst den Stack
  const scenery = r.scenery ?? pickScenery(r.distanceM, r.gainM, maxEle);
  const pois: VirtualRoute["pois"] = loop ? [] : [{ atM: r.distanceM, name: "Wendepunkt", kind: "turnaround" }];
  const desc = `${r.origin === "planned" ? "Geplante Tour" : r.origin === "ride" ? "Deine Outdoor-Fahrt" : "Aus Datei"} · ${loop ? "Rundkurs" : "Hin & zurück"}`
    + `${r.synthetic ? " · Kurven nachgebildet" : isExactRoute(r) ? " · Straßenverlauf 1:1" : ""}`;
  const v = buildVirtualRoute(`user:${r.id}`, r.name, desc, scenery, pts, pois, isExactRoute(r) ? "exact" : true, loop ? "loop" : "outAndBack");
  // Wendepunkt genau dort, wo die Welt wendet (Spurlaenge und Rasterlaenge weichen um wenige Meter ab)
  return v.turnaroundM === undefined ? v : { ...v, pois: v.pois.map((p) => (p.kind === "turnaround" ? { ...p, atM: v.turnaroundM! } : p)) };
}

/**
 * Fuer alte Outdoor-Fahrten ohne gespeicherte GPS-Spur: Punkte aus Strecke und Hoehe,
 * mit sanft nachgebildeten Kurven (die echten Kurven sind nicht bekannt).
 */
export function trackFromElevation(distM: ArrayLike<number>, ele: ArrayLike<number>, start = { lat: 47.9, lon: 8.0 }): TrackPoint[] {
  const pts: TrackPoint[] = [];
  let { lat, lon } = start, heading = 60, last = 0;
  for (let i = 0; i < distM.length; i++) {
    const d = distM[i]!;
    if (i > 0 && d - last < 10) continue;
    heading += 6 * Math.sin(d / 900) + 3 * Math.sin(d / 270);
    if (i > 0) [lat, lon] = destination(lat, lon, heading, d - last);
    pts.push({ lat, lon, ele: ele[i] });
    last = d;
  }
  return pts;
}

/** Kennzahlen fuer Listen: km, Hm, Anstiege. */
export function routeStats(r: UserRoute) {
  const prof = buildProfile(routePoints(r), 10);
  return { distanceKm: r.distanceM / 1000, gainM: r.gainM, climbs: detectClimbs(prof).length, loop: isLoop(r) };
}

const ORIGINS: RouteOrigin[] = ["ride", "file", "planned"];
/** Spur aus fremder Quelle (Sicherung) pruefen. */
export function isValidTrack(t: unknown, max = 200_000): t is UserRoute["track"] {
  return Array.isArray(t) && t.length >= 2 && t.length <= max && t.every((p) => Array.isArray(p) && p.length === 3
    && p.every((v) => typeof v === "number" && Number.isFinite(v)) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180 && Math.abs(p[2]) < 10_000);
}
/** Eigene Strecke aus einer Sicherung pruefen (unbekannte Felder werden verworfen). */
export function sanitizeUserRoute(r: unknown): UserRoute | null {
  if (!r || typeof r !== "object") return null;
  const o = r as Record<string, unknown>;
  if (typeof o.id !== "string" || !/^[A-Za-z0-9-]{8,64}$/.test(o.id) || typeof o.name !== "string" || !ORIGINS.includes(o.origin as RouteOrigin) || !isValidTrack(o.track)) return null;
  const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
  const wp = Array.isArray(o.waypoints) && o.waypoints.length <= 30 && o.waypoints.every((p) => Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === "number" && Number.isFinite(v)))
    ? (o.waypoints as [number, number][]) : undefined;
  return {
    id: o.id, name: o.name.slice(0, 80), origin: o.origin as RouteOrigin, track: o.track,
    createdAt: num(o.createdAt, Date.now()), updatedAt: num(o.updatedAt, Date.now()), distanceM: num(o.distanceM), gainM: num(o.gainM),
    ...(wp ? { waypoints: wp } : {}), ...(o.roundTrip === true ? { roundTrip: true } : {}), ...(o.synthetic === true ? { synthetic: true } : {}),
    ...(o.exact === true ? { exact: true } : {}),
    ...(Array.isArray(o.surfaces) && surfaceChoice(o.surfaces) ? { surfaces: surfaceChoice(o.surfaces) } : {}),
    ...(typeof o.rideId === "string" && /^[A-Za-z0-9-]{8,64}$/.test(o.rideId) ? { rideId: o.rideId } : {}),
    ...(typeof o.scenery === "string" && o.scenery in SCENERY_LABEL ? { scenery: o.scenery as Scenery } : {}),
    ...(o.source && typeof o.source === "object" ? (() => { const x = o.source as Record<string, unknown>; const src = makeRouteSource({ app: x.app as string, device: x.device as string, format: x.format === "gpx" || x.format === "fit" ? x.format : undefined }); return src ? { source: src } : {}; })() : {}),
  };
}
