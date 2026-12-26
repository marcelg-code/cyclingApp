import { G } from "./physics";
import { routeAt, type VirtualRoute } from "./virtualRoutes";
import { MAX_LEAN, visualSlope } from "./worldScale";

export { ELEVATION_EXAGGERATION, MAX_LEAN, MAX_VISUAL_SLOPE, visualSlope } from "./worldScale";

/**
 * Geometrie fuer das Fahrbild (rein, ohne Zeichnen): weiche Anzeige-Distanz, Strasse vor dem Fahrer und Schraeglage.
 * Alles ist stetig in der Distanz – kleine Bewegung des Fahrers = kleine Bewegung im Bild (kein Springen).
 */

/** Ab dieser Abweichung wird nicht nachgefuehrt, sondern gesetzt (Streckenwechsel, nachgeholte Sekunden). */
export const FOLLOW_SNAP_M = 40;
/** Wie schnell eine Abweichung abgebaut wird (1/s): 1,5 → nach ~2 s fast weg, ohne sichtbares Ruckeln. */
export const FOLLOW_GAIN = 1.5;
/** Laenger als so viele Sekunden ohne neuen Messwert wird nicht weiter hochgerechnet. */
export const FOLLOW_MAX_AHEAD_S = 1.5;

/**
 * Naechste Anzeige-Distanz. Die Messung kommt nur einmal je Sekunde; dazwischen wird mit dem Tempo hochgerechnet.
 * Statt beim naechsten Messwert auf die neue Distanz zu springen (vor oder zurueck), faehrt die Anzeige mit
 * leicht angepasstem Tempo auf das Ziel zu – nie rueckwaerts.
 * @param prev bisherige Anzeige-Distanz (null = erster Aufruf)
 * @param base letzte gemessene Distanz, @param speedMs Tempo dazu, @param elapsedSec Zeit seit der Messung
 */
export function followDistance(prev: number | null, base: number, speedMs: number, elapsedSec: number, dt: number): number {
  const v = Math.max(0, speedMs);
  const target = base + v * Math.min(FOLLOW_MAX_AHEAD_S, Math.max(0, elapsedSec));
  if (prev === null || !Number.isFinite(prev) || Math.abs(target - prev) > FOLLOW_SNAP_M) return target;
  const err = target - prev;
  const step = Math.max(0, v + err * FOLLOW_GAIN) * Math.max(0, dt);
  // Ohne Tempo nur bis zum Ziel aufschliessen, nie darueber hinaus
  return v === 0 ? prev + Math.min(step, Math.max(0, err)) : prev + step;
}

/**
 * Anzeige-Distanz fuer das Fahrbild: nimmt die Messwerte (alle 0,5 s) und liefert je Bild die weich hochgerechnete Distanz.
 * Wichtig: Der Zeitanker wird nur bei einer NEUEN Messung gesetzt. Andere Aktualisierungen (Trittfrequenz, Farbe, HF …)
 * duerfen ihn nicht verschieben – sonst beginnt die Hochrechnung wieder bei der alten Distanz und das Bild haengt nach.
 */
export class DistanceFollower {
  private base = 0;
  private speed = 0;
  private at = 0;
  private shown: number | null = null;
  private started = false;

  /** Neuer Messwert. Gleiche Werte wie zuvor aendern nichts (kein neuer Zeitanker). */
  measure(distM: number, speedMs: number, now: number) {
    if (this.started && distM === this.base && speedMs === this.speed) return;
    this.started = true;
    this.base = distM; this.speed = speedMs; this.at = now;
  }
  /** Strecke gewechselt: Anzeige neu setzen. */
  reset() { this.shown = null; }
  /** Distanz fuer das aktuelle Bild. exact = genau der Messwert (reduzierte Bewegung). */
  frame(now: number, dt: number, moving: boolean, exact = false): number {
    if (exact) return (this.shown = this.base);
    this.shown = followDistance(this.shown, this.base, moving ? this.speed : 0, (now - this.at) / 1000, dt);
    return this.shown;
  }
  /** Sekunden seit der letzten Messung */
  sinceMeasure(now: number) { return (now - this.at) / 1000; }
}

/**
 * Sichtbares Hoehenprofil: aufsummierte scheinbare Steigung (visualSlope) der Steigung, mit der auch Widerstand und
 * Anzeige rechnen. Damit ist die gezeichnete Neigung jedes Abschnitts eine feste Eigenschaft der Strecke – gleich,
 * ob der Fahrer davor oder schon darauf steht – und entspricht ueberall der angezeigten Steigung.
 */
const visualCache = new WeakMap<VirtualRoute, Float64Array>();
export function visualProfile(r: VirtualRoute): Float64Array {
  let v = visualCache.get(r);
  if (v) return v;
  const g = r.profile.grade, step = r.profile.step;
  v = new Float64Array(g.length);
  for (let i = 1; i < g.length; i++) v[i] = v[i - 1]! + step * visualSlope((g[i - 1]! + g[i]!) / 2);
  visualCache.set(r, v);
  return v;
}
/** Sichtbare Hoehe an Weltdistanz d (m), stetig auch ueber Rundengrenzen hinweg. Nur Differenzen sind sinnvoll. */
export function visualHeight(r: VirtualRoute, d: number): number {
  const v = visualProfile(r), L = r.lengthM, step = r.profile.step;
  const at = (x: number) => { const i = Math.min(v.length - 1, Math.floor(x)), j = Math.min(v.length - 1, i + 1); return v[i]! + (v[j]! - v[i]!) * (x - i); };
  const lap = Math.floor(d / L);
  return at((d - lap * L) / step) + lap * at(L / step);
}

export interface RoadPoint {
  /** Weltdistanz (m) – fuer Streifen, Objekte, Schilder */
  d: number;
  /** Meter nach vorn bzw. zur Seite (rechts +) im Blickrahmen des Fahrers, Hoehe ueber dem Boden unter dem Fahrer */
  fwd: number;
  lat: number;
  h: number;
}

export interface RoadOptions {
  /** Abstand der Rasterpunkte (m) */
  seg: number;
  /** Anzahl Rasterpunkte voraus */
  count: number;
  /** Hoechster Richtungswinkel zum Fahrer (rad) – Kehren laufen seitlich aus dem Bild statt rueckwaerts */
  maxTurn: number;
  /** Meter hinter dem Fahrer, die noch gebraucht werden (unterer Bildrand) */
  behind: number;
}

/**
 * Richtungsaenderung je Meter (rad/m) an Distanz d. curve[i] ist die Drehung zwischen Rasterpunkt i−1 und i (Mitte bei
 * i − ½); daher um einen halben Rasterschritt versetzt lesen – sonst kaeme jede Kurve im Bild 5 m zu spaet.
 */
export const curvatureAt = (r: VirtualRoute, d: number) => (routeAt(r, r.curve, d + r.profile.step / 2) * Math.PI) / 180 / r.profile.step;

/**
 * Strasse vor dem Fahrer im Blickrahmen des Fahrers: Startpunkt ist genau der Fahrer (fwd = 0, lat = 0, h = 0),
 * Richtung = Fahrtrichtung dort. Die Rasterpunkte liegen fest in der Welt (Vielfache von seg), ihre Lage wird
 * aber vom Fahrer aus aufsummiert – dadurch aendert sich das Bild stetig mit der Distanz.
 */
export function roadAhead(r: VirtualRoute, D: number, o: RoadOptions): RoadPoint[] {
  const v0 = visualHeight(r, D);
  const pts: RoadPoint[] = [];
  // kurz hinter dem Fahrer: gerade nach hinten verlaengert (liegt unter dem Fahrer am Bildrand)
  if (o.behind > 0) pts.push({ d: D - o.behind, fwd: -o.behind, lat: 0, h: visualHeight(r, D - o.behind) - v0 });
  pts.push({ d: D, fwd: 0, lat: 0, h: 0 });
  let theta = 0, fwd = 0, lat = 0, at = D;
  const first = (Math.floor(D / o.seg) + 1) * o.seg;
  for (let n = 0; n < o.count; n++) {
    const d = first + n * o.seg;
    const len = d - at;
    if (len <= 1e-6) continue;
    const k = curvatureAt(r, at + len / 2);
    const mid = Math.max(-o.maxTurn, Math.min(o.maxTurn, theta + (k * len) / 2));
    fwd += len * Math.cos(mid);
    lat += len * Math.sin(mid);
    theta = Math.max(-o.maxTurn, Math.min(o.maxTurn, theta + k * len));
    at = d;
    pts.push({ d, fwd, lat, h: visualHeight(r, d) - v0 });
  }
  return pts;
}

/**
 * Schraeglage in der Kurve: Gleichgewicht aus Fliehkraft und Gewicht, tan φ = v² · κ / g.
 * Mit κ aus einem Kurvenstueck um den Fahrer gemittelt (kurz: ±10 m), damit sie nur in der Kurve anliegt.
 */
export function leanAngle(r: VirtualRoute, D: number, speedMs: number): number {
  const k = (curvatureAt(r, D - 10) + 2 * curvatureAt(r, D) + curvatureAt(r, D + 10)) / 4;
  const phi = Math.atan((speedMs * speedMs * k) / G);
  return Math.max(-MAX_LEAN, Math.min(MAX_LEAN, phi));
}

/** Hoehenvorschau: Hoehe (m, echt) und Steigung in gleichmaessigen Schritten ab dem Fahrer. */
export function elevationAhead(r: VirtualRoute, D: number, lengthM = 2000, n = 80): { s: number; ele: number; grade: number }[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const s = (lengthM * i) / n;
    return { s, ele: routeAt(r, r.profile.ele, D + s), grade: routeAt(r, r.profile.grade, D + s) };
  });
}
