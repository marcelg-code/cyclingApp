/**
 * Untergrund einer Strecke aus OpenStreetMap-Wegen (rein, ohne IO).
 * Der lokale Dienst holt die Wege (Overpass); hier werden sie klassifiziert, der Strecke zugeordnet und ausgewertet.
 */
import type { TrackPoint } from "./gpx";
import { cumulativeDistance } from "./course";
import type { LatLon } from "./waypoints";

export type SurfaceClass = "asphalt" | "paving" | "cobbles" | "gravel" | "unpaved" | "unknown";
export const SURFACE_CLASSES: readonly SurfaceClass[] = ["asphalt", "paving", "cobbles", "gravel", "unpaved", "unknown"];

/** Bezeichnung, Farbe und Rollwiderstand relativ zu Asphalt (Faktor auf den Crr des Reifens). */
export const SURFACE_INFO: Record<SurfaceClass, { label: string; color: string; crrFactor: number }> = {
  asphalt: { label: "Asphalt / Beton", color: "#8d99b3", crrFactor: 1 },
  paving: { label: "Pflaster / Platten", color: "#c9a26b", crrFactor: 1.6 },
  cobbles: { label: "Kopfsteinpflaster", color: "#ff8519", crrFactor: 2.4 },
  gravel: { label: "Schotter / Wassergebunden", color: "#e0c341", crrFactor: 2.2 },
  unpaved: { label: "Naturweg / Erde", color: "#a0663a", crrFactor: 3.5 },
  unknown: { label: "Unbekannt (wie Asphalt gerechnet)", color: "#4a5570", crrFactor: 1 },
};

/** Untergruende, die man beim Planen erlauben/ausschliessen kann (Kurzname fuer Knoepfe). */
export const ROUTABLE_SURFACES: readonly SurfaceClass[] = ["asphalt", "paving", "cobbles", "gravel", "unpaved"];
export const SURFACE_SHORT: Record<SurfaceClass, string> = {
  asphalt: "Asphalt", paving: "Pflaster", cobbles: "Kopfstein", gravel: "Schotter", unpaved: "Naturweg", unknown: "Unbekannt",
};

/** Auswahl fuers Routing: geordnet, ohne Doppelte/Unbekannte; alle (oder keine gueltige) = keine Einschraenkung (undefined). */
export function surfaceChoice(list: readonly unknown[] | undefined): SurfaceClass[] | undefined {
  if (!list) return undefined;
  const set = new Set(list);
  const out = ROUTABLE_SURFACES.filter((c) => set.has(c));
  return out.length === 0 || out.length === ROUTABLE_SURFACES.length ? undefined : out;
}

/** Anteil der Strecke auf nicht erlaubtem Untergrund (Unbekannt zaehlt nicht). */
export function disallowedShare(shares: Record<SurfaceClass, number>, allowed: readonly SurfaceClass[] | undefined): number {
  if (!allowed) return 0;
  return ROUTABLE_SURFACES.filter((c) => !allowed.includes(c)).reduce((s, c) => s + shares[c], 0);
}

/** Crr fuer einen Untergrund – ausgehend vom Reifen des Rads auf Asphalt. */
export const crrForSurface = (tyreCrr: number, c: SurfaceClass) => tyreCrr * SURFACE_INFO[c].crrFactor;

export interface OsmWayTags { surface?: string; highway?: string; tracktype?: string }
export interface OsmWay { tags: OsmWayTags; geometry: LatLon[] }

const BY_SURFACE: Record<string, SurfaceClass> = {
  // gleiche Zuordnung wie das Routing-Profil (BRouter fasst concrete:plates/lanes unter concrete und bricks/chipseal unter paved zusammen)
  asphalt: "asphalt", concrete: "asphalt", "concrete:lanes": "asphalt", "concrete:plates": "asphalt", cement: "asphalt", paved: "asphalt", chipseal: "asphalt", bricks: "asphalt", brick: "asphalt",
  paving_stones: "paving", "paving_stones:lanes": "paving", metal: "paving", wood: "paving", rubber: "asphalt",
  sett: "cobbles", cobblestone: "cobbles", unhewn_cobblestone: "cobbles", "cobblestone:flattened": "cobbles",
  compacted: "gravel", fine_gravel: "gravel", gravel: "gravel", pebblestone: "gravel", unpaved: "gravel", rock: "gravel", stone: "gravel", clay: "gravel",
  dirt: "unpaved", earth: "unpaved", ground: "unpaved", grass: "unpaved", grass_paver: "unpaved", mud: "unpaved", sand: "unpaved", woodchips: "unpaved",
};
const PAVED_HIGHWAYS = new Set([
  "motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "service",
  "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link", "cycleway", "road", "busway",
]);

/** Klasse eines Wegs: `surface` (erster Wert), sonst aus `highway`/`tracktype`. */
export function classifyWay(t: OsmWayTags): SurfaceClass {
  const s = t.surface?.split(";")[0]?.trim();
  if (s && BY_SURFACE[s]) return BY_SURFACE[s];
  const h = t.highway;
  if (!h) return "unknown";
  if (PAVED_HIGHWAYS.has(h)) return "asphalt";
  if (h === "track") {
    const g = t.tracktype;
    return g === "grade1" ? "asphalt" : g === "grade3" || g === "grade4" || g === "grade5" ? "unpaved" : "gravel";
  }
  if (h === "path" || h === "bridleway") return "unpaved";
  if (h === "footway" || h === "pedestrian" || h === "steps") return "paving";
  return "unknown";
}

/** Max. Abstand Strecke ↔ Weg (m) und Aufschlag, wenn die Richtung nicht passt (Kreuzungen). */
const MAX_DIST_M = 25;
const TURN_PENALTY_M = 20;
const CELL = 0.002; // Rasterzelle in Grad (~150–220 m)
const MIN_RUN_M = 30;

/** Untergrund je Profilpunkt (gleiche Laenge wie lat/lon). Kein Weg innerhalb 25 m → "unknown". */
export function matchSurfaces(lat: readonly number[], lon: readonly number[], ways: readonly OsmWay[]): SurfaceClass[] {
  const n = lat.length;
  if (!n) return [];
  const lat0 = lat[0]!, kx = 111_320 * Math.cos((lat0 * Math.PI) / 180), ky = 110_540;
  // Segmente in lokalen Metern + Rasterindex
  const segs: { ax: number; ay: number; bx: number; by: number; cls: SurfaceClass; dir: number }[] = [];
  const grid = new Map<string, number[]>();
  const padDeg = (MAX_DIST_M + 5) / ky;
  for (const w of ways) {
    const cls = classifyWay(w.tags);
    const g = w.geometry;
    for (let i = 1; i < g.length; i++) {
      const a = g[i - 1]!, b = g[i]!;
      const ax = (a[1] - lon[0]!) * kx, ay = (a[0] - lat0) * ky, bx = (b[1] - lon[0]!) * kx, by = (b[0] - lat0) * ky;
      const id = segs.push({ ax, ay, bx, by, cls, dir: Math.atan2(by - ay, bx - ax) }) - 1;
      const padLon = padDeg * (ky / kx);
      const x0 = Math.floor((Math.min(a[1], b[1]) - padLon) / CELL), x1 = Math.floor((Math.max(a[1], b[1]) + padLon) / CELL);
      const y0 = Math.floor((Math.min(a[0], b[0]) - padDeg) / CELL), y1 = Math.floor((Math.max(a[0], b[0]) + padDeg) / CELL);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > 400) continue; // unplausibel langes Segment
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        const k = `${x}:${y}`;
        const list = grid.get(k);
        if (list) list.push(id); else grid.set(k, [id]);
      }
    }
  }
  const out: SurfaceClass[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const px = (lon[i]! - lon[0]!) * kx, py = (lat[i]! - lat0) * ky;
    const h1 = Math.max(0, i - 1), h2 = Math.min(n - 1, i + 1);
    const hdir = Math.atan2((lat[h2]! - lat[h1]!) * ky, (lon[h2]! - lon[h1]!) * kx);
    const cand = grid.get(`${Math.floor(lon[i]! / CELL)}:${Math.floor(lat[i]! / CELL)}`) ?? [];
    let best: SurfaceClass = "unknown", bestCost = Infinity;
    for (const id of cand) {
      const s = segs[id]!;
      const dx = s.bx - s.ax, dy = s.by - s.ay, len2 = dx * dx + dy * dy;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - s.ax) * dx + (py - s.ay) * dy) / len2)) : 0;
      const d = Math.hypot(px - (s.ax + t * dx), py - (s.ay + t * dy));
      if (d > MAX_DIST_M) continue;
      let ang = Math.abs(hdir - s.dir) % Math.PI; // ungerichtet
      if (ang > Math.PI / 2) ang = Math.PI - ang;
      const cost = d + (h1 !== h2 && ang > Math.PI / 4 ? TURN_PENALTY_M : 0);
      if (cost < bestCost) { bestCost = cost; best = s.cls; }
    }
    out[i] = best;
  }
  return smoothRuns(out, lat, lon);
}

/** Kurze Abschnitte (< 30 m) uebernehmen den Untergrund davor (bzw. danach am Anfang). */
function smoothRuns(c: SurfaceClass[], lat: readonly number[], lon: readonly number[]): SurfaceClass[] {
  const pts = lat.map((la, i) => ({ lat: la, lon: lon[i]! }));
  const d = cumulativeDistance(pts);
  const out = [...c];
  let i = 0;
  while (i < out.length) {
    let j = i;
    while (j + 1 < out.length && out[j + 1] === out[i]) j++;
    const len = d[Math.min(out.length - 1, j + 1)]! - d[i]!;
    const prev = i > 0 ? out[i - 1] : undefined, next = out[j + 1];
    if (len < MIN_RUN_M && (prev !== undefined || next !== undefined)) {
      const fill = prev ?? next!;
      for (let k = i; k <= j; k++) out[k] = fill;
    }
    i = j + 1;
  }
  return out;
}

/**
 * Start und Ziel (je `trimM`) werden aus Datenschutzgruenden nicht abgefragt: dort gilt der Untergrund
 * des naechsten bekannten Abschnitts (meist dieselbe Strasse).
 */
export function fillPrivateEnds(cls: readonly SurfaceClass[], dist: readonly number[], trimM = PRIVACY_TRIM_M): SurfaceClass[] {
  const out = [...cls];
  const total = dist[dist.length - 1] ?? 0;
  const first = out.findIndex((c, i) => c !== "unknown" && dist[i]! >= trimM - 1);
  const lastIdx = (() => { for (let i = out.length - 1; i >= 0; i--) if (out[i] !== "unknown" && dist[i]! <= total - trimM + 1) return i; return -1; })();
  if (first < 0 || lastIdx < 0) return out;
  for (let i = 0; i < out.length && dist[i]! < trimM + 50 && i < first; i++) if (out[i] === "unknown") out[i] = out[first]!;
  for (let i = out.length - 1; i >= 0 && dist[i]! > total - trimM - 50 && i > lastIdx; i--) if (out[i] === "unknown") out[i] = out[lastIdx]!;
  return out;
}

/** Anteil (0..1) je Untergrund nach Distanz. */
export function surfaceShares(cls: readonly SurfaceClass[], dist: readonly number[]): Record<SurfaceClass, number> {
  const res = Object.fromEntries(SURFACE_CLASSES.map((c) => [c, 0])) as Record<SurfaceClass, number>;
  const n = Math.min(cls.length, dist.length);
  let total = 0;
  for (let i = 0; i < n; i++) {
    const ds = i < n - 1 ? dist[i + 1]! - dist[i]! : 0;
    res[cls[i]!] += ds; total += ds;
  }
  if (total > 0) for (const c of SURFACE_CLASSES) res[c] /= total;
  else res.unknown = 1;
  return res;
}

/** Crr als Funktion der Distanz (fuer simulateRoute/estimateRidePower). */
export function crrAlong(cls: readonly SurfaceClass[], step: number, tyreCrr: number): (distM: number) => number {
  const crr = cls.map((c) => crrForSurface(tyreCrr, c));
  return (d) => crr[Math.max(0, Math.min(crr.length - 1, Math.round(d / step)))] ?? tyreCrr;
}

export const PRIVACY_TRIM_M = 500;
export const MAX_QUERY_POINTS = 3000;

/**
 * Linie fuer die Abfrage der Wege: ohne die ersten/letzten 500 m (Wohnort bleibt privat),
 * vereinfacht (Douglas-Peucker, Abweichung < tolM, Standard 8 m, notfalls groeber bis max. 3000 Punkte), auf ~1 m gerundet.
 */
export function surfaceQueryLine(points: readonly TrackPoint[], trimM = PRIVACY_TRIM_M, tolM = 8): LatLon[] {
  if (points.length < 2) return [];
  const d = cumulativeDistance(points as TrackPoint[]);
  const total = d[d.length - 1]!;
  if (total <= 2 * trimM + 50) return [];
  const inner = points.filter((_, i) => d[i]! >= trimM && d[i]! <= total - trimM);
  if (inner.length < 2) return [];
  const lat0 = inner[0]!.lat, kx = 111_320 * Math.cos((lat0 * Math.PI) / 180), ky = 110_540;
  const xy = inner.map((p) => [(p.lon - inner[0]!.lon) * kx, (p.lat - lat0) * ky] as const);
  let tol = tolM, keep = douglasPeucker(xy, tol);
  while (keep.length > MAX_QUERY_POINTS) { tol *= 2; keep = douglasPeucker(xy, tol); }
  const r5 = (v: number) => Math.round(v * 1e5) / 1e5;
  return keep.map((i) => [r5(inner[i]!.lat), r5(inner[i]!.lon)]);
}

/** Douglas-Peucker in Bloecken zu 500 Punkten (Blockgrenzen bleiben) – so nie quadratisch in der Streckenlaenge. */
function douglasPeucker(p: readonly (readonly [number, number])[], tol: number): number[] {
  const keep = new Uint8Array(p.length);
  keep[0] = 1; keep[p.length - 1] = 1;
  const stack: [number, number][] = [];
  for (let a = 0; a < p.length - 1; a += 500) { const b = Math.min(p.length - 1, a + 500); keep[b] = 1; stack.push([a, b]); }
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = p[a]!, [bx, by] = p[b]!;
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
    let far = -1, fd = tol;
    for (let i = a + 1; i < b; i++) {
      const [x, y] = p[i]!;
      const dist = len > 0 ? Math.abs(dy * (x - ax) - dx * (y - ay)) / len : Math.hypot(x - ax, y - ay);
      if (dist > fd) { fd = dist; far = i; }
    }
    if (far >= 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  const out: number[] = [];
  keep.forEach((k, i) => { if (k) out.push(i); });
  return out;
}

/** Untergrund-Ergebnis fuer eine Strecke (fuer Anzeige und Physik). */
export interface SurfaceAnalysis { step: number; cls: SurfaceClass[]; shares: Record<SurfaceClass, number> }
