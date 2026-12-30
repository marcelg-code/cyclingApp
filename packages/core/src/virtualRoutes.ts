import { buildProfile, detectClimbs, type Climb, type CourseProfile } from "./course";
import type { TrackPoint } from "./gpx";
import { G, SIM_DT, airDensity, destination, stepSpeed, type RiderSetup } from "./physics";

/**
 * Virtuelle Strecken fuer das Indoor-Fahren (frei erfunden). Die Fahrerin/der Fahrer bewegt sich mit der
 * Geschwindigkeit, die sich physikalisch aus der getretenen Leistung und der Steigung ergibt.
 */
export interface Leg { len: number; grade: number; turn: number }

export type Scenery = "lake" | "forest" | "alpine" | "coast" | "desert" | "city";

/** Name der Welt fuer die Streckenauswahl */
export const SCENERY_LABEL: Record<Scenery, string> = {
  lake: "Seenland", forest: "Wald", alpine: "Alpen", coast: "Küste", desert: "Canyon", city: "Stadt bei Nacht",
};

export interface VirtualRoute {
  id: string;
  name: string;
  description: string;
  scenery: Scenery;
  profile: CourseProfile;
  lengthM: number;
  /** Hoehenmeter je Runde (fuer Listen, ohne das Profil zu bauen) */
  gainM: number;
  climbs: Climb[];
  /** Orte entlang der Strecke (Banner/Bogen in der Welt) */
  pois: { atM: number; name: string; kind: "banner" | "summit" | "sprint" | "turnaround" }[];
  /** Hin & zurueck: Distanz des Wendepunkts (m ab Start); fehlt bei Rundkursen */
  turnaroundM?: number;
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

/** Start aller erfundenen Strecken (Richtung in Grad, Kompass) */
const START_HEADING = 80;

/** Ende einer Abschnittsfolge in der Ebene (m; x Ost, y Nord) und Gesamtdrehung (Grad) – genau wie courseFromLegs, nur flach. */
export function legsEnd(legs: Leg[], heading0 = START_HEADING): { x: number; y: number; turn: number } {
  let x = 0, y = 0, h = heading0, turn = 0;
  for (const leg of legs) {
    const steps = Math.max(1, Math.round(leg.len / 5)), ds = leg.len / steps, dh = leg.turn / steps;
    for (let s = 0; s < steps; s++) {
      h += dh;
      const rad = (h * Math.PI) / 180;
      x += Math.sin(rad) * ds; y += Math.cos(rad) * ds;
    }
    turn += leg.turn;
  }
  return { x, y, turn };
}

/**
 * Macht aus einer Abschnittsfolge eine geometrisch geschlossene Runde: Ende = Start, Gesamtdrehung genau ±360°.
 * Dazu biegt jedes Viertel der Strecke gleichmaessig etwas nach und die Schlusskurve wird angepasst – mit der kleinsten
 * Korrektur, die die Runde schliesst (Gauss-Newton mit minimaler Norm). Laengen, Steigungen und Kehren bleiben; Karte und
 * Kurven in der Welt passen so zusammen (vorher endeten manche Runden bis zu 27 km neben dem Start und die Karte musste
 * die Luecke ueber die ganze Runde verteilen).
 */
export function closeGeometry(legs: Leg[], heading0 = START_HEADING): Leg[] {
  if (legs.length < 2) return legs;
  const L = legs.reduce((a, l) => a + l.len, 0);
  const designed = legs.reduce((a, l) => a + l.turn, 0);
  const target = designed >= 0 ? 360 : -360;
  const Q = 4;
  let acc = 0;
  const part = legs.map((l) => { const mid = acc + l.len / 2; acc += l.len; return Math.min(Q - 1, Math.floor((mid / L) * Q)); });
  const partLen = Array.from({ length: Q }, (_, q) => legs.reduce((a, l, i) => a + (part[i] === q ? l.len : 0), 0) || 1);
  // Unbekannte in Grad: Zusatzdrehung je Viertel (gleichmaessig ueber dessen Abschnitte verteilt) und in der Schlusskurve
  const apply = (u: number[]): Leg[] => legs.map((l, i) => ({
    ...l, turn: l.turn + (u[part[i]!]! * l.len) / partLen[part[i]!]! + (i === legs.length - 1 ? u[Q]! : 0),
  }));
  const residual = (u: number[]) => { const e = legsEnd(apply(u), heading0); return [e.x, e.y, ((e.turn - target) * L) / 360]; };
  const norm = (r: number[]) => Math.hypot(...r);
  let u = [...Array.from({ length: Q }, () => (target - designed) / Q), 0], r = residual(u);
  for (let it = 0; it < 80 && norm(r) > 0.5; it++) {
    // Jacobi-Matrix numerisch (3 × 5); Schritt mit minimaler Norm: du = −Jᵀ (J Jᵀ)⁻¹ r
    const J = r.map(() => new Array<number>(u.length).fill(0));
    u.forEach((_, j) => { const v = u.slice(); v[j]! += 0.01; residual(v).forEach((x, k) => { J[k]![j] = (x - r[k]!) / 0.01; }); });
    const A = J.map((a) => J.map((b) => a.reduce((s, x, k) => s + x * b[k]!, 0)));
    const det = A[0]![0]! * (A[1]![1]! * A[2]![2]! - A[1]![2]! * A[2]![1]!) - A[0]![1]! * (A[1]![0]! * A[2]![2]! - A[1]![2]! * A[2]![0]!) + A[0]![2]! * (A[1]![0]! * A[2]![1]! - A[1]![1]! * A[2]![0]!);
    if (!Number.isFinite(det) || Math.abs(det) < 1e-9) break;
    const inv = [
      [A[1]![1]! * A[2]![2]! - A[1]![2]! * A[2]![1]!, A[0]![2]! * A[2]![1]! - A[0]![1]! * A[2]![2]!, A[0]![1]! * A[1]![2]! - A[0]![2]! * A[1]![1]!],
      [A[1]![2]! * A[2]![0]! - A[1]![0]! * A[2]![2]!, A[0]![0]! * A[2]![2]! - A[0]![2]! * A[2]![0]!, A[0]![2]! * A[1]![0]! - A[0]![0]! * A[1]![2]!],
      [A[1]![0]! * A[2]![1]! - A[1]![1]! * A[2]![0]!, A[0]![1]! * A[2]![0]! - A[0]![0]! * A[2]![1]!, A[0]![0]! * A[1]![1]! - A[0]![1]! * A[1]![0]!],
    ].map((row) => row.map((x) => x / det));
    const y = inv.map((row) => row.reduce((s, x, k) => s + x * r[k]!, 0));
    const step = u.map((_, j) => -J.reduce((s, row, k) => s + row[j]! * y[k]!, 0));
    let lam = 1, next = u, rn = r;
    for (let k = 0; k < 14; k++, lam /= 2) {
      next = u.map((x, j) => x + lam * step[j]!);
      rn = residual(next);
      if (norm(rn) < norm(r)) break;
    }
    if (norm(rn) >= norm(r)) break;
    u = next; r = rn;
  }
  return apply(u);
}

/**
 * Eingebaute Strecke, erst bei Bedarf gebaut: Name, Laenge und Hoehenmeter stehen sofort aus den Abschnitten fest,
 * Profil/Kurven/Anstiege entstehen beim ersten Zugriff (z. B. wenn die Strecke gefahren wird). Spart beim Start
 * das Berechnen aller Strecken.
 */
function makeRoute(id: string, name: string, description: string, scenery: Scenery, legs: Leg[], pois: VirtualRoute["pois"] = []): VirtualRoute {
  let built: VirtualRoute | null = null;
  const get = () => (built ??= buildVirtualRoute(id, name, description, scenery, courseFromLegs(closeGeometry(legs)), pois));
  return {
    id, name, description, scenery,
    lengthM: legs.reduce((a, l) => a + l.len, 0),
    gainM: legs.reduce((a, l) => a + Math.max(0, l.len * l.grade), 0),
    get profile() { return get().profile; },
    get climbs() { return get().climbs; },
    get curve() { return get().curve; },
    get pois() { return get().pois; },
  };
}

/**
 * Virtuelle Strecke aus beliebigen Punkten (erfundene Abschnitte oder echte GPS-Spur).
 * smoothCurves glaettet die Richtungsaenderungen echter GPS-Spuren, damit die Strasse in der Welt ruhig verlaeuft.
 * "exact": geplante Route – Strassenverlauf 1:1 (Positionen und Kurven ungeglaettet), nur die Hoehe beruhigt.
 */
/** Hoechste Richtungsaenderung je Rasterschritt (Grad), auch fuer Kehren und Wenden */
export const MAX_STEP_TURN = 40;

/**
 * Wie eine eigene Strecke als Runde gefahren wird. `outAndBack`: die Punkte sind der Hinweg; gebaut wird Hin + Zurueck
 * mit Wende am Ende (links herum, wie beim Wenden auf der Strasse) und Wende zurueck in die Startrichtung am Start.
 * `loop`: Rundkurs; die Schlusskurve vom Ziel in die Startrichtung gehoert zur Runde.
 */
export type LapKind = "loop" | "outAndBack";

export function buildVirtualRoute(id: string, name: string, description: string, scenery: Scenery, points: TrackPoint[], pois: VirtualRoute["pois"] = [], smoothCurves: boolean | "exact" = false, lap?: LapKind): VirtualRoute {
  const course = lap === "outAndBack" ? [...points, ...points.slice(0, -1).reverse()] : points;
  const exact = smoothCurves === "exact";
  const profile = smoothCurves ? despikeProfile(buildProfile(course, 10, { exact })) : buildProfile(course, 10);
  const n = profile.dist.length;
  let heading = profile.heading;
  let turnaroundM: number | undefined;
  if (lap === "outAndBack") {
    // Rueckweg = Gegenrichtung des Hinwegs an der gespiegelten Stelle. Die Richtung aus der doppelten Spur zu nehmen
    // verzerrt die Kehre (Positionen werden ueber den Wendepunkt hinweg gemittelt, Richtung zwischen fast gleichen Punkten).
    const out = buildProfile(points, 10, { exact });
    const L = out.totalDist, m = out.heading.length;
    turnaroundM = L;
    const outAt = (d: number) => out.heading[Math.max(0, Math.min(m - 1, Math.round(d / out.step)))]!;
    heading = profile.dist.map((d) => (d <= L ? outAt(d) : (outAt(2 * L - d) + 180) % 360));
  }
  const norm = (d: number) => (d > 180 ? d - 360 : d < -180 ? d + 360 : d);
  let curve = heading.map((h, i) => {
    if (i === 0) return 0;
    let d = norm(h - heading[i - 1]!);
    // die Wende immer links herum (sonst entscheidet Rauschen ueber ±180°)
    if (turnaroundM !== undefined && profile.dist[i - 1]! <= turnaroundM && profile.dist[i]! > turnaroundM && d > 0) d -= 360;
    return d;
  });
  if (smoothCurves) {
    if (!exact) curve = curve.map((_, i) => {
      let s = 0, n = 0;
      for (let j = Math.max(0, i - 2); j <= Math.min(curve.length - 1, i + 2); j++) { s += curve[j]!; n++; }
      return s / n;
    });
    // Nur echte Ausreisser begrenzen (> 40° je 10 m); den Rest ueber die Nachbarn verteilen, damit der
    // Gesamtwinkel einer Kehre erhalten bleibt (vorher abgeschnitten → Strasse bog zu wenig ab)
    for (let i = 0; i < curve.length; i++) {
      const over = curve[i]! - Math.max(-MAX_STEP_TURN, Math.min(MAX_STEP_TURN, curve[i]!));
      if (over === 0) continue;
      curve[i] = curve[i]! - over;
      if (i + 1 < curve.length) curve[i + 1] = curve[i + 1]! + over;
    }
  }
  if (lap && n > 6) {
    // Uebergang Ziel → Start: die Drehung in die Startrichtung gehoert zur Runde (sonst geht die Strasse in der Welt
    // am Start geradeaus weiter). Hin & zurueck: zweite Wende, wieder links herum. Verteilt auf die letzten Meter.
    let close = norm(heading[0]! - heading[n - 1]!);
    if (lap === "outAndBack" && close > 0) close -= 360;
    const k = Math.min(n - 2, Math.max(5, Math.ceil(Math.abs(close) / 30)));
    for (let i = n - k; i < n; i++) curve[i] = curve[i]! + close / k;
    for (let i = n - 1; i > 1; i--) {
      const over = curve[i]! - Math.max(-MAX_STEP_TURN, Math.min(MAX_STEP_TURN, curve[i]!));
      if (over !== 0) { curve[i] = curve[i]! - over; curve[i - 1] = curve[i - 1]! + over; }
    }
  }
  const climbs = detectClimbs(profile);
  const climbPois = climbs.flatMap((c, i) => [
    { atM: c.startDist, name: `Bergwertung ${i + 1} · Ø ${(c.avgGrade * 100).toFixed(1).replace(".", ",")} %`, kind: "banner" as const },
    { atM: c.endDist, name: `Gipfel ${i + 1} · ${Math.round(profile.ele[Math.round(c.endDist / 10)] ?? 0)} m`, kind: "summit" as const },
  ]);
  return {
    id, name, description, scenery, profile, lengthM: profile.totalDist, gainM: profile.gain, climbs, curve,
    pois: [...pois, ...climbPois].sort((a, b) => a.atM - b.atM),
    ...(turnaroundM !== undefined ? { turnaroundM } : {}),
  };
}

/**
 * Echte GPS-Hoehen fuer die virtuelle Welt beruhigen: Median ueber 50 m entfernt Spruenge (Start, Bruecken,
 * Tunnel), danach Steigung neu berechnen. Gesamtanstieg bleibt nahezu gleich, Strasse und Widerstand ruckeln nicht.
 */
export function despikeProfile(p: CourseProfile): CourseProfile {
  const n = p.ele.length;
  if (n < 5) return p;
  const raw = trimEdgeArtifacts(p.ele, p.step);
  const med = raw.map((_, i) => {
    const w: number[] = [];
    for (let j = Math.max(0, i - 2); j <= Math.min(n - 1, i + 2); j++) w.push(raw[j]!);
    w.sort((a, b) => a - b);
    return w[Math.floor(w.length / 2)]!;
  });
  const ele = med.map((_, i) => {
    let s = 0, c = 0;
    for (let j = Math.max(0, i - 1); j <= Math.min(n - 1, i + 1); j++) { s += med[j]!; c++; }
    return s / c;
  });
  const grade = ele.map((_, i) => {
    const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2);
    const dd = p.dist[b]! - p.dist[a]!;
    return dd > 0 ? Math.max(-0.3, Math.min(0.3, (ele[b]! - ele[a]!) / dd)) : 0;
  });
  let gain = 0, loss = 0;
  for (let i = 1; i < n; i++) { const d = ele[i]! - ele[i - 1]!; if (d > 0) gain += d; else loss -= d; }
  return { ...p, ele, grade, gain, loss };
}

/** Steiler als das gilt am Anfang/Ende einer Spur als Messfehler (Barometer schwingt nach dem Einschalten ein). */
export const EDGE_ARTIFACT_GRADE = 0.2;

/**
 * Unplausible Steilstuecke an Anfang und Ende (hoechstens 500 m) durch die erste plausible Hoehe ersetzen.
 * Hin-und-zurueck-Strecken haben den Startfehler an beiden Enden.
 */
export function trimEdgeArtifacts(ele: number[], step: number): number[] {
  const out = ele.slice();
  const n = out.length, maxPts = Math.min(Math.floor(n / 3), Math.round(500 / step));
  const steep = (i: number, j: number) => Math.abs(out[j]! - out[i]!) / step > EDGE_ARTIFACT_GRADE;
  let a = -1;
  for (let i = 0; i < maxPts; i++) if (steep(i, i + 1)) a = i + 1;
  for (let i = 0; i < a; i++) out[i] = out[a]!;
  let b = n;
  for (let i = n - 1; i > n - 1 - maxPts; i--) if (steep(i - 1, i)) b = i - 1;
  for (let i = n - 1; i > b; i--) out[i] = out[b]!;
  return out;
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
  makeRoute("kuestenstrasse", "Küstenstraße", "Am Meer entlang mit Palmen, weiten Bögen und dem Anstieg zum Leuchtturm (2 km, 5 %)", "coast",
    closeLoop([
      { len: 1800, grade: 0.0, turn: 20 }, { len: 1200, grade: 0.012, turn: -35 }, { len: 900, grade: -0.012, turn: 25 },
      { len: 1400, grade: 0.0, turn: 45 }, { len: 2000, grade: 0.05, turn: -30 }, { len: 300, grade: 0.0, turn: 60 },
      { len: 1100, grade: -0.06, turn: -20 }, { len: 1500, grade: -0.02, turn: 40 }, { len: 1600, grade: 0.0, turn: -25 },
      { len: 600, grade: 0.03, turn: 30 }, { len: 600, grade: -0.03, turn: 0 }, { len: 1800, grade: 0.0, turn: 90 },
    ], 2000, 60),
    [{ atM: 2200, name: "Hafen", kind: "banner" }, { atM: 5600, name: "Sprint", kind: "sprint" }, { atM: 13500, name: "Strandbar", kind: "banner" }]),
  makeRoute("canyonpass", "Canyon-Pass", "Durch rote Felsen und Tafelberge: lange Anfahrt mit 1–2 %, kurz hinab zur Oase, dann 5 km Pass mit 4–5 % und eine weite Abfahrt", "desert",
    closeLoop([
      { len: 3000, grade: 0.01, turn: 0 }, { len: 2000, grade: 0.018, turn: 25 }, { len: 1500, grade: 0.012, turn: -30 },
      { len: 700, grade: -0.025, turn: 15 }, { len: 2500, grade: 0.045, turn: 35 }, { len: 2500, grade: 0.05, turn: -40 }, { len: 1500, grade: 0.0, turn: 20 },
      { len: 2500, grade: -0.05, turn: 50 }, { len: 2000, grade: -0.035, turn: -30 },
    ], 3500, 70),
    [{ atM: 4000, name: "Sprint", kind: "sprint" }, { atM: 7000, name: "Oase", kind: "banner" }, { atM: 14300, name: "Aussichtspunkt", kind: "banner" }]),
  makeRoute("neonstadt", "Neonstadt", "Kriterium bei Nacht: flach, viele 90°-Ecken, Brücke mit 4 % – ideal für kurze, harte Intervalle", "city",
    closeLoop([
      { len: 900, grade: 0.0, turn: 0 }, { len: 40, grade: 0.0, turn: 90 }, { len: 600, grade: 0.0, turn: 0 },
      { len: 40, grade: 0.0, turn: -90 }, { len: 400, grade: 0.04, turn: 0 }, { len: 400, grade: -0.04, turn: 0 },
      { len: 700, grade: 0.0, turn: 15 }, { len: 40, grade: 0.0, turn: 90 }, { len: 1000, grade: 0.0, turn: -10 },
      { len: 40, grade: 0.0, turn: 90 }, { len: 500, grade: 0.0, turn: 0 }, { len: 40, grade: 0.0, turn: -90 },
      { len: 600, grade: 0.01, turn: 0 }, { len: 40, grade: 0.0, turn: 90 }, { len: 1100, grade: 0.0, turn: 5 },
      { len: 60, grade: 0.0, turn: 90 }, { len: 800, grade: 0.0, turn: 0 }, { len: 40, grade: 0.0, turn: -90 },
      { len: 500, grade: 0.0, turn: 0 }, { len: 40, grade: 0.0, turn: 90 },
    ], 700, 80),
    [{ atM: 1200, name: "Altstadt", kind: "banner" }, { atM: 2600, name: "Brücke", kind: "banner" }, { atM: 4900, name: "Sprint", kind: "sprint" }]),

  // ---------- Kurse: unterschiedliche Laengen und Hoehenprofile ----------
  makeRoute("parkkriterium", "Stadtpark-Kriterium", "3 km kurze Runde mit vier Ecken – für Sprints und Rennsimulation", "city",
    closeLoop([
      { len: 700, grade: 0.0, turn: 0 }, { len: 40, grade: 0.0, turn: 90 }, { len: 500, grade: 0.015, turn: 0 }, { len: 40, grade: 0.0, turn: 90 },
      { len: 700, grade: 0.0, turn: 0 }, { len: 40, grade: 0.0, turn: 90 }, { len: 500, grade: -0.015, turn: 0 }, { len: 40, grade: 0.0, turn: 80 },
    ], 600, 10),
    [{ atM: 1300, name: "Sprint", kind: "sprint" }]),
  makeRoute("hafensprint", "Hafensprint", "5 km flach am Hafen mit zwei kurzen Brücken – schnell und rhythmisch", "coast",
    closeLoop([
      { len: 900, grade: 0.0, turn: 10 }, { len: 200, grade: 0.04, turn: 0 }, { len: 200, grade: -0.04, turn: 0 }, { len: 1000, grade: 0.0, turn: 60 },
      { len: 600, grade: 0.0, turn: 40 }, { len: 150, grade: 0.05, turn: 0 }, { len: 150, grade: -0.05, turn: 0 }, { len: 1000, grade: 0.0, turn: 120 },
    ], 800, 130),
    [{ atM: 2500, name: "Sprint", kind: "sprint" }, { atM: 3800, name: "Fischmarkt", kind: "banner" }]),
  makeRoute("waldmauer", "Waldmauer", "7 km mit der „Mauer“: 1 km mit 8–10 % – kurz und brutal", "forest",
    closeLoop([
      { len: 1500, grade: 0.0, turn: 20 }, { len: 800, grade: 0.015, turn: -30 }, { len: 500, grade: 0.08, turn: 15 }, { len: 500, grade: 0.1, turn: -10 },
      { len: 600, grade: 0.0, turn: 40 }, { len: 1200, grade: -0.04, turn: -30 },
    ], 2000, 60),
    [{ atM: 2300, name: "Die Mauer", kind: "banner" }]),
  makeRoute("duenenwellen", "Dünenwellen", "10 km Achterbahn durch die Dünen: ständig 3–6 % rauf und runter", "desert",
    closeLoop(Array.from({ length: 8 }, (_, i): Leg[] => [
      { len: 450 + (i % 3) * 100, grade: 0.035 + (i % 3) * 0.012, turn: i % 2 ? -25 : 25 }, { len: 500 + (i % 2) * 150, grade: -0.04, turn: i % 2 ? 20 : -15 },
    ]).flat(), 1500, 40),
    [{ atM: 5000, name: "Sprint", kind: "sprint" }]),
  makeRoute("ringstrasse", "Ringstraße", "21 km um die Stadt: lange Geraden, drei Brücken und ein langer Tunnelausgang mit 3 %", "city",
    closeLoop([
      ...Array.from({ length: 3 }, (): Leg[] => [
        { len: 2500, grade: 0.0, turn: 20 }, { len: 60, grade: 0.0, turn: 90 }, { len: 350, grade: 0.045, turn: 0 }, { len: 350, grade: -0.045, turn: 0 },
        { len: 1800, grade: 0.0, turn: -10 },
      ]).flat(),
      { len: 1200, grade: -0.02, turn: 0 }, { len: 1500, grade: 0.03, turn: 30 },
    ], 2000, 30),
    [{ atM: 2600, name: "Brücke Nord", kind: "banner" }, { atM: 8000, name: "Sprint", kind: "sprint" }, { atM: 13200, name: "Brücke Süd", kind: "banner" }]),
  makeRoute("gipfelsturm", "Gipfelsturm", "24 km: 11 km Anstieg mit Ø 7 % und zehn Kehren, dann eine lange Abfahrt", "alpine",
    closeLoop([
      { len: 1500, grade: 0.01, turn: 0 },
      ...Array.from({ length: 10 }, (_, i): Leg[] => [{ len: 1050, grade: 0.072 + (i % 3) * 0.006, turn: 0 }, { len: 50, grade: 0.05, turn: i % 2 ? -150 : 150 }]).flat(),
      { len: 800, grade: 0.0, turn: 30 },
      ...Array.from({ length: 8 }, (_, i): Leg[] => [{ len: 1000, grade: -0.075, turn: 0 }, { len: 80, grade: -0.04, turn: i % 2 ? -120 : 120 }]).flat(),
    ], 2500, 40),
    [{ atM: 1200, name: "Fuß des Bergs", kind: "banner" }]),
  makeRoute("canyontreppe", "Canyon-Treppe", "32 km: fünf Stufen mit je 1,5 km Anstieg und flachen Plateaus – Rhythmuswechsel", "desert",
    closeLoop([
      { len: 2000, grade: 0.0, turn: 0 },
      ...Array.from({ length: 5 }, (_, i): Leg[] => [{ len: 1500, grade: 0.05 + (i % 2) * 0.01, turn: i % 2 ? 30 : -25 }, { len: 2200, grade: -0.006, turn: i % 2 ? -20 : 35 }]).flat(),
      { len: 3000, grade: -0.04, turn: 50 }, { len: 3000, grade: -0.03, turn: -40 },
    ], 5500, 60),
    [{ atM: 1500, name: "Sprint", kind: "sprint" }, { atM: 21000, name: "Hochplateau", kind: "banner" }]),
  makeRoute("uferweg", "Uferweg lang", "34 km fast flach um den großen See – ideal für lange Grundlage und Tempo", "lake",
    closeLoop(Array.from({ length: 6 }, (_, i): Leg[] => [
      { len: 3500, grade: 0.0, turn: 25 + (i % 2) * 15 }, { len: 800, grade: 0.012, turn: -15 }, { len: 800, grade: -0.012, turn: 20 },
    ]).flat(), 3500, 60),
    [{ atM: 6000, name: "Sprint", kind: "sprint" }, { atM: 17000, name: "Strandbad", kind: "banner" }, { atM: 28000, name: "Fähranleger", kind: "banner" }]),
  makeRoute("huegelmarathon", "Hügelmarathon", "46 km wellig durch Wald und Felder: zwölf Hügel mit 3–7 % – für lange Ausdauer mit Biss", "forest",
    closeLoop(Array.from({ length: 12 }, (_, i): Leg[] => [
      { len: 1200, grade: 0.0, turn: i % 2 ? 30 : -20 }, { len: 600 + (i % 4) * 150, grade: 0.03 + (i % 3) * 0.02, turn: i % 2 ? -15 : 25 },
      { len: 900, grade: -0.035, turn: i % 3 ? 20 : -30 }, { len: 700, grade: 0.0, turn: 0 },
    ]).flat(), 3000, 50),
    [{ atM: 11000, name: "Sprint", kind: "sprint" }, { atM: 23000, name: "Dorfplatz", kind: "banner" }, { atM: 36000, name: "Sprint", kind: "sprint" }]),
  makeRoute("doppelpass", "Doppelpass", "46 km Königsetappe: zwei Pässe (9 und 7 km) mit Tal dazwischen", "alpine",
    closeLoop([
      { len: 4000, grade: 0.008, turn: 0 },
      ...Array.from({ length: 9 }, (_, i): Leg[] => [{ len: 950, grade: 0.068, turn: 0 }, { len: 50, grade: 0.05, turn: i % 2 ? -140 : 140 }]).flat(),
      ...Array.from({ length: 6 }, (_, i): Leg[] => [{ len: 1100, grade: -0.07, turn: i % 2 ? 40 : -40 }]).flat(),
      { len: 6000, grade: 0.0, turn: 60 },
      ...Array.from({ length: 7 }, (_, i): Leg[] => [{ len: 950, grade: 0.075, turn: 0 }, { len: 50, grade: 0.05, turn: i % 2 ? 150 : -150 }]).flat(),
      ...Array.from({ length: 6 }, (_, i): Leg[] => [{ len: 1200, grade: -0.07, turn: i % 2 ? -35 : 35 }]).flat(),
    ], 6000, 80),
    [{ atM: 3500, name: "Sprint", kind: "sprint" }, { atM: 21000, name: "Talort", kind: "banner" }]),
  makeRoute("kuestenklassiker", "Küstenklassiker", "60 km Eintagesklassiker an der Küste: kurze, steile Rampen, Wind und ein Leuchtturm-Finale", "coast",
    closeLoop([
      ...Array.from({ length: 10 }, (_, i): Leg[] => [
        { len: 2500, grade: 0.0, turn: i % 2 ? 35 : -25 }, { len: 400 + (i % 3) * 200, grade: 0.06 + (i % 2) * 0.02, turn: 10 },
        { len: 900, grade: -0.04, turn: i % 2 ? -20 : 30 }, { len: 1500, grade: 0.0, turn: 0 },
      ]).flat(),
      { len: 1500, grade: 0.055, turn: 40 },
    ], 4000, 70),
    [{ atM: 15000, name: "Sprint", kind: "sprint" }, { atM: 30000, name: "Fischerdorf", kind: "banner" }, { atM: 45000, name: "Sprint", kind: "sprint" }]),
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

/** Luftdichte in der virtuellen Welt: 20 °C, Standardatmosphaere auf der Hoehe der Strecke (Alpenpass ≈ −10 %). */
export const virtualRho = (eleM: number) => airDensity(20, Math.max(-400, Math.min(5000, eleM)), 1013.25, 0.5);

/**
 * Ein Zeitschritt der virtuellen Fahrt: Antrieb aus der Leistung gegen Hangabtrieb, Roll- und Luftwiderstand.
 * Heun-Verfahren mit Teilschritten von 0,25 s (stabil und genau auch bei Sprints).
 * `rho` fest vorgeben (Tests) oder weglassen: dann aus der Hoehe der Strecke.
 */
export function advanceVirtual(s: VirtualState, powerW: number, dt: number, r: VirtualRoute, rider: RiderSetup, rho?: number): VirtualState {
  let { distM, speedMs } = s;
  const sub = Math.max(1, Math.ceil(dt / SIM_DT));
  const h = dt / sub;
  for (let i = 0; i < sub; i++) {
    const grade = routeAt(r, r.profile.grade, distM);
    const prev = speedMs;
    speedMs = stepSpeed(speedMs, powerW, grade, rider, rho ?? virtualRho(routeAt(r, r.profile.ele, distM)), h).v;
    distM += ((prev + speedMs) / 2) * h;
  }
  return { distM, speedMs };
}

/** Ab hier gilt Rollen ohne Treten als Fahren (keine Auto-Pause): bergab ab 2 % Gefaelle und mindestens 10 km/h. */
export const COAST_MIN_SPEED_MS = 10 / 3.6;
export const COAST_MAX_GRADE = -0.02;
/** Rollt der Fahrer gerade bergab? Dann laeuft die Fahrt weiter, auch ohne Tritt (wie draussen in der Abfahrt). */
export const rollsDownhill = (speedMs: number, grade: number) => speedMs >= COAST_MIN_SPEED_MS && grade <= COAST_MAX_GRADE;

/** Grobe Zeitschaetzung fuer eine Runde bei konstanter Leistung (fuer die Streckenauswahl). */
export function lapTimeEstimate(r: VirtualRoute, powerW: number, rider: RiderSetup): number {
  let s: VirtualState = { distM: 0, speedMs: 5 };
  let t = 0;
  while (s.distM < r.lengthM && t < 6 * 3600) { s = advanceVirtual(s, powerW, 1, r, rider); t++; }
  return t;
}

export const gravityConst = G;

/** Ab dieser Entfernung kuendigt das Fahrbild die Wende an (m) */
export const TURNAROUND_NOTICE_M = 500;

/**
 * Hin & zurueck: wo der Fahrer gerade ist. `toTurnM` = Meter bis zur Wende (Hinweg), `sinceTurnM` = Meter seit der
 * Wende (Rueckweg), `toStartM` = Meter bis zurueck am Start. null bei Rundkursen.
 */
export function outAndBackState(r: Pick<VirtualRoute, "lengthM" | "turnaroundM">, distM: number):
  { phase: "out" | "back"; toTurnM: number; sinceTurnM: number; toStartM: number } | null {
  const T = r.turnaroundM;
  if (T === undefined || !(r.lengthM > 0)) return null;
  const d = ((distM % r.lengthM) + r.lengthM) % r.lengthM;
  return d < T
    ? { phase: "out", toTurnM: T - d, sinceTurnM: 0, toStartM: r.lengthM - d }
    : { phase: "back", toTurnM: 0, sinceTurnM: d - T, toStartM: r.lengthM - d };
}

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
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity; // Schleife: lange Spuren sprengen Math.min(...) den Stack
  for (let i = 0; i < n; i++) { const x = xs[i]!, y = ys[i]!; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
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
