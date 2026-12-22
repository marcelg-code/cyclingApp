import { buildProfile, detectClimbs, type Climb, type CourseProfile } from "./course";
import type { TrackPoint } from "./gpx";
import { G, SIM_DT, destination, stepSpeed, type RiderSetup } from "./physics";

/**
 * Virtuelle Strecken fuer das Indoor-Fahren (frei erfunden). Die Fahrerin/der Fahrer bewegt sich mit der
 * Geschwindigkeit, die sich physikalisch aus der getretenen Leistung und der Steigung ergibt.
 */
export interface Leg { len: number; grade: number; turn: number }

export type Scenery = "lake" | "forest" | "alpine";

export interface VirtualRoute {
  id: string;
  name: string;
  description: string;
  scenery: Scenery;
  profile: CourseProfile;
  lengthM: number;
  climbs: Climb[];
  /** Orte entlang der Strecke (Banner/Bogen in der Welt) */
  pois: { atM: number; name: string; kind: "banner" | "summit" | "sprint" }[];
  /** Richtungsaenderung je Rasterschritt (Grad) fuer die Kurvendarstellung */
  curve: number[];
}

/** Punkte entlang einer Folge von Abschnitten (alle ~5 m). */
export function courseFromLegs(legs: Leg[], start = { lat: 47.9, lon: 8.0, ele: 400, heading: 80 }): TrackPoint[] {
  const pts: TrackPoint[] = [{ lat: start.lat, lon: start.lon, ele: start.ele }];
  let { lat, lon, ele, heading } = start;
  for (const leg of legs) {
    const steps = Math.max(1, Math.round(leg.len / 5));
    const ds = leg.len / steps;
    for (let s = 0; s < steps; s++) {
      heading += leg.turn / steps;
      [lat, lon] = destination(lat, lon, heading, ds);
      ele += leg.grade * ds;
      pts.push({ lat, lon, ele });
    }
  }
  return pts;
}

/** Schliesst einen Rundkurs: letzter Abschnitt gleicht die Hoehe aus, damit die Runde nahtlos weitergeht. */
function closeLoop(legs: Leg[], lastLen: number, lastTurn = 0): Leg[] {
  const net = legs.reduce((a, l) => a + l.len * l.grade, 0);
  return [...legs, { len: lastLen, grade: -net / lastLen, turn: lastTurn }];
}

function makeRoute(id: string, name: string, description: string, scenery: Scenery, legs: Leg[], pois: VirtualRoute["pois"] = []): VirtualRoute {
  return buildVirtualRoute(id, name, description, scenery, courseFromLegs(legs), pois);
}

/**
 * Virtuelle Strecke aus beliebigen Punkten (erfundene Abschnitte oder echte GPS-Spur).
 * smoothCurves glaettet die Richtungsaenderungen echter GPS-Spuren, damit die Strasse in der Welt ruhig verlaeuft.
 */
export function buildVirtualRoute(id: string, name: string, description: string, scenery: Scenery, points: TrackPoint[], pois: VirtualRoute["pois"] = [], smoothCurves = false): VirtualRoute {
  const profile = buildProfile(points, 10);
  let curve = profile.heading.map((h, i) => {
    if (i === 0) return 0;
    let d = h - profile.heading[i - 1]!;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    return d;
  });
  if (smoothCurves) {
    curve = curve.map((_, i) => {
      let s = 0, n = 0;
      for (let j = Math.max(0, i - 2); j <= Math.min(curve.length - 1, i + 2); j++) { s += curve[j]!; n++; }
      return Math.max(-25, Math.min(25, s / n));
    });
  }
  const climbs = detectClimbs(profile);
  const climbPois = climbs.flatMap((c, i) => [
    { atM: c.startDist, name: `Bergwertung ${i + 1} · Ø ${(c.avgGrade * 100).toFixed(1).replace(".", ",")} %`, kind: "banner" as const },
    { atM: c.endDist, name: `Gipfel ${i + 1} · ${Math.round(profile.ele[Math.round(c.endDist / 10)] ?? 0)} m`, kind: "summit" as const },
  ]);
  return {
    id, name, description, scenery, profile, lengthM: profile.totalDist, climbs, curve,
    pois: [...pois, ...climbPois].sort((a, b) => a.atM - b.atM),
  };
}

export const VIRTUAL_ROUTES: VirtualRoute[] = [
  makeRoute("seenrunde", "Seenrunde", "Flach am Wasser entlang, sanfte Kurven, zwei kleine Wellen – zum Rollen und für Intervalle", "lake",
    closeLoop([
      { len: 1500, grade: 0.0, turn: 0 }, { len: 800, grade: 0.0, turn: 40 }, { len: 1200, grade: 0.004, turn: -25 },
      { len: 500, grade: 0.035, turn: 10 }, { len: 500, grade: -0.035, turn: 0 }, { len: 2000, grade: 0.0, turn: 70 },
      { len: 900, grade: 0.0, turn: -30 }, { len: 700, grade: 0.03, turn: 20 }, { len: 700, grade: -0.03, turn: 0 },
      { len: 1800, grade: 0.0, turn: 90 },
    ], 1600, 50),
    [{ atM: 3200, name: "Sprint", kind: "sprint" }, { atM: 7600, name: "Bootshaus", kind: "banner" }]),
  makeRoute("waldwellen", "Waldwellen", "Wellige Runde durch den Wald: kurze Anstiege 3–6 %, nie lange flach", "forest",
    closeLoop([
      { len: 800, grade: 0.0, turn: 0 }, { len: 600, grade: 0.045, turn: 25 }, { len: 500, grade: -0.04, turn: -30 },
      { len: 900, grade: 0.03, turn: 15 }, { len: 700, grade: -0.05, turn: 40 }, { len: 400, grade: 0.06, turn: -20 },
      { len: 1200, grade: 0.01, turn: 30 }, { len: 600, grade: -0.045, turn: -35 }, { len: 1000, grade: 0.035, turn: 20 },
      { len: 800, grade: -0.02, turn: 60 }, { len: 1500, grade: 0.0, turn: -40 }, { len: 700, grade: 0.05, turn: 30 },
    ], 2500, 45),
    [{ atM: 4300, name: "Lichtung", kind: "banner" }, { atM: 9800, name: "Sprint", kind: "sprint" }]),
  makeRoute("kehrenberg", "Kehrenberg", "Anfahrt durchs Tal, dann 7 km Anstieg mit Kehren und eine schnelle Abfahrt", "alpine",
    closeLoop([
      { len: 2500, grade: 0.008, turn: 0 }, { len: 1500, grade: 0.02, turn: 30 },
      ...Array.from({ length: 6 }, (_, i): Leg[] => [{ len: 900, grade: 0.065, turn: 0 }, { len: 60, grade: 0.05, turn: i % 2 ? -160 : 160 }]).flat(),
      { len: 800, grade: 0.07, turn: 20 }, { len: 1000, grade: 0.0, turn: -40 },
      ...Array.from({ length: 5 }, (_, i): Leg[] => [{ len: 700, grade: -0.07, turn: 0 }, { len: 80, grade: -0.04, turn: i % 2 ? -100 : 100 }]).flat(),
    ], 3500, 60),
    [{ atM: 1800, name: "Dorfdurchfahrt", kind: "banner" }]),
];

export const isBuiltInRoute = (id: string) => VIRTUAL_ROUTES.some((r) => r.id === id);
export const virtualRoute = (id: string) => VIRTUAL_ROUTES.find((r) => r.id === id) ?? VIRTUAL_ROUTES[0]!;

/** Wert im Raster an Distanz d (Rundkurs: d wird modulo Laenge genommen). */
export function routeAt(r: VirtualRoute, arr: number[], d: number): number {
  const L = r.lengthM;
  const x = (((d % L) + L) % L) / r.profile.step;
  const i = Math.floor(x), f = x - i;
  const a = arr[Math.min(i, arr.length - 1)]!, b = arr[Math.min(i + 1, arr.length - 1)]!;
  return a + (b - a) * f;
}

export interface VirtualState { distM: number; speedMs: number }

/**
 * Ein Zeitschritt der virtuellen Fahrt: Antrieb aus der Leistung gegen Hangabtrieb, Roll- und Luftwiderstand.
 * Explizites Euler-Verfahren mit kleinen Teilschritten (stabil auch bei Sprints).
 */
export function advanceVirtual(s: VirtualState, powerW: number, dt: number, r: VirtualRoute, rider: RiderSetup, rho = 1.2): VirtualState {
  let { distM, speedMs } = s;
  const sub = Math.max(1, Math.ceil(dt / SIM_DT));
  const h = dt / sub;
  for (let i = 0; i < sub; i++) {
    const grade = routeAt(r, r.profile.grade, distM);
    const prev = speedMs;
    speedMs = stepSpeed(speedMs, powerW, grade, rider, rho, h).v;
    distM += ((prev + speedMs) / 2) * h;
  }
  return { distM, speedMs };
}

/** Grobe Zeitschaetzung fuer eine Runde bei konstanter Leistung (fuer die Streckenauswahl). */
export function lapTimeEstimate(r: VirtualRoute, powerW: number, rider: RiderSetup): number {
  let s: VirtualState = { distM: 0, speedMs: 5 };
  let t = 0;
  while (s.distM < r.lengthM && t < 6 * 3600) { s = advanceVirtual(s, powerW, 1, r, rider); t++; }
  return t;
}

export const gravityConst = G;

/**
 * Umriss der Strecke fuer die Mini-Karte: Punkte in einem Einheitsquadrat (0..1, Seitenverhaeltnis bleibt, Nord oben).
 * `every` = jeder wievielte Rasterpunkt; `at(d)` liefert die Position bei Distanz d (Rundkurs: modulo Laenge).
 */
export interface RouteOutline { pts: [number, number][]; at: (d: number) => [number, number] }

export function routeOutline(r: VirtualRoute, maxPts = 240, closeLoop = isBuiltInRoute(r.id)): RouteOutline {
  const { lat, lon } = r.profile;
  const n = lat.length;
  if (n === 0) return { pts: [], at: () => [0.5, 0.5] };
  const k = Math.cos(((lat[0] ?? 0) * Math.PI) / 180);
  let xs = lon.map((v) => v * k), ys = lat.map((v) => -v);
  if (closeLoop && n > 1) {
    // erfundene Runden: Schliessfehler gleichmaessig verteilen, damit die Karte eine geschlossene Runde zeigt
    const ex = xs[n - 1]! - xs[0]!, ey = ys[n - 1]! - ys[0]!;
    xs = xs.map((v, i) => v - (ex * i) / (n - 1));
    ys = ys.map((v, i) => v - (ey * i) / (n - 1));
  }
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, maxY - minY) || 1;
  const offX = (1 - (maxX - minX) / span) / 2, offY = (1 - (maxY - minY) / span) / 2;
  const norm = (i: number): [number, number] => [offX + (xs[i]! - minX) / span, offY + (ys[i]! - minY) / span];
  const every = Math.max(1, Math.ceil(n / maxPts));
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i += every) pts.push(norm(i));
  pts.push(norm(n - 1));
  const at = (d: number): [number, number] => {
    const L = r.lengthM;
    const x = (((d % L) + L) % L) / r.profile.step;
    const i = Math.min(n - 1, Math.floor(x)), j = Math.min(n - 1, i + 1), f = x - Math.floor(x);
    const a = norm(i), b = norm(j);
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  };
  return { pts, at };
}

/**
 * Wo das naechste Tor (Blockwechsel) in der Welt steht: so weit voraus, wie man bei aktuellem Tempo bis zum Wechsel
 * faehrt. Bei Restzeit 0 liegt es genau am Fahrer – man faehrt also zum Wechselzeitpunkt hindurch.
 */
export function gateDistance(distM: number, speedMs: number, remainingSec: number): number {
  return distM + Math.max(0, speedMs) * Math.max(0, remainingSec);
}
