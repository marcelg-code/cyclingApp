import type { TrackPoint } from "./gpx";
import {
  airDensity, bearing, circumradius, cornerSpeedLimit, forces, haversine, headwind as headwindOf, powerAt, toRad,
  type RiderSetup,
} from "./physics";
import { normalizedPower } from "./metrics";

/** Wetter waehrend der Fahrt. Wind in 10 m Hoehe (wie von Wetterdiensten geliefert). */
export interface Weather {
  temperatureC: number;
  windSpeedMs: number;
  /** Richtung, AUS der der Wind kommt (Grad, 0 = Nord, 270 = West) */
  windFromDeg: number;
  /** Luftdruck auf Meereshoehe (hPa) */
  seaLevelHpa?: number;
  relHumidity?: number;
  /** Abschwaechung von 10 m auf Fahrerhoehe; zusaetzlich Abschattung (Wald, Ort). 0,7 = offenes Gelaende */
  windFactor?: number;
}

export const NO_WIND: Weather = { temperatureC: 20, windSpeedMs: 0, windFromDeg: 0 };

/** Hoehenprofil im festen Distanzraster. */
export interface CourseProfile {
  step: number;
  dist: number[];
  lat: number[];
  lon: number[];
  /** geglaettete Hoehe */
  ele: number[];
  /** Steigung als Anteil (0.06 = 6 %) */
  grade: number[];
  /** Fahrtrichtung in Grad */
  heading: number[];
  /** Kurvenradius in m (Infinity = gerade) */
  radius: number[];
  /** Kurvengrenzgeschwindigkeit m/s */
  cornerLimit: number[];
  totalDist: number;
  gain: number;
  loss: number;
  hasElevation: boolean;
}

function movingAvg(a: number[], half: number): number[] {
  const out = new Array<number>(a.length);
  for (let i = 0; i < a.length; i++) {
    let s = 0, n = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(a.length - 1, i + half); j++) { s += a[j]!; n++; }
    out[i] = s / n;
  }
  return out;
}

/** Kumulierte Distanz entlang der Rohpunkte (m). */
export function cumulativeDistance(points: TrackPoint[]): number[] {
  const d = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!;
    d.push(d[i - 1]! + haversine(a.lat, a.lon, b.lat, b.lon));
  }
  return d;
}

/** Index i mit x[i] <= v < x[i+1] (x aufsteigend), per Binaersuche. */
function locate(x: number[], v: number): number {
  let lo = 0, hi = x.length - 1;
  if (v <= x[0]!) return 0;
  if (v >= x[hi]!) return hi - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (x[m]! <= v) lo = m; else hi = m; }
  return lo;
}
function interp(x: number[], y: number[], v: number): number {
  const i = locate(x, v);
  const x0 = x[i]!, x1 = x[i + 1] ?? x0;
  const f = x1 > x0 ? (v - x0) / (x1 - x0) : 0;
  return y[i]! + (y[i + 1] ?? y[i]!) * f - y[i]! * f;
}

/**
 * Baut das Streckenprofil: Resampling auf `step` m, Glaettung der (verrauschten) GPS-Hoehe,
 * Steigung ueber ±2 Schritte, Fahrtrichtung und Kurvenradius aus der Geometrie.
 */
/** exact: Positionen nicht glaetten (geplante Routen: exakte Strassengeometrie ohne GPS-Rauschen) */
export function buildProfile(points: TrackPoint[], step = 10, opts: { exact?: boolean } = {}): CourseProfile {
  if (points.length < 2) throw new Error("Zu wenige Punkte");
  const cd = cumulativeDistance(points);
  const total = cd[cd.length - 1]!;
  const hasElevation = points.some((p) => p.ele !== undefined);
  // fehlende Hoehe: letzten bekannten Wert uebernehmen (linear statt fuer jeden Punkt rueckwaerts zu suchen)
  let lastEle = 0;
  const rawEle = points.map((p) => (p.ele !== undefined ? (lastEle = p.ele) : hasElevation ? lastEle : 0));
  const lats = points.map((p) => p.lat), lons = points.map((p) => p.lon);

  const dist: number[] = [];
  for (let d = 0; d <= total; d += step) dist.push(d);
  if (total - dist[dist.length - 1]! > 0.5) dist.push(total);
  let lat = dist.map((d) => interp(cd, lats, d));
  let lon = dist.map((d) => interp(cd, lons, d));
  const ele0 = dist.map((d) => interp(cd, rawEle, d));
  // Glaettung: Positionen leicht (GPS-Zittern), Hoehe staerker (GPS-Hoehe ist ungenau)
  if (!opts.exact) { lat = movingAvg(lat, 1); lon = movingAvg(lon, 1); }
  const ele = movingAvg(movingAvg(ele0, 3), 3);

  const n = dist.length;
  const k = 2;
  const grade = new Array<number>(n), heading = new Array<number>(n), radius = new Array<number>(n);
  const lat0 = toRad(lat[0]!);
  const X = (i: number) => toRad(lon[i]! - lon[0]!) * Math.cos(lat0) * 6_371_000;
  const Y = (i: number) => toRad(lat[i]! - lat[0]!) * 6_371_000;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - k), b = Math.min(n - 1, i + k);
    const dd = dist[b]! - dist[a]!;
    grade[i] = dd > 0 ? Math.max(-0.3, Math.min(0.3, (ele[b]! - ele[a]!) / dd)) : 0;
    const h1 = Math.max(0, i - 1), h2 = Math.min(n - 1, i + 1);
    heading[i] = bearing(lat[h1]!, lon[h1]!, lat[h2]!, lon[h2]!);
    radius[i] = a < i && b > i ? circumradius(X(a), Y(a), X(i), Y(i), X(b), Y(b)) : Infinity;
  }
  // Kurvenradius: kleinster Wert in der Umgebung (Kurven ueber mehrere Punkte)
  const rMin = radius.map((r, i) => Math.min(r, radius[i - 1] ?? Infinity, radius[i + 1] ?? Infinity));
  let gain = 0, loss = 0;
  for (let i = 1; i < n; i++) { const d = ele[i]! - ele[i - 1]!; if (d > 0) gain += d; else loss -= d; }
  return {
    step, dist, lat, lon, ele, grade, heading, radius: rMin, cornerLimit: rMin.map((r) => cornerSpeedLimit(r)),
    totalDist: total, gain, loss, hasElevation,
  };
}

/** Wert des Profils an Distanz d (naechster Rasterpunkt). */
const at = (p: CourseProfile, arr: number[], d: number) => arr[Math.max(0, Math.min(arr.length - 1, Math.round(d / p.step)))]!;

export interface PowerBreakdown { gravity: number; rolling: number; aero: number; inertia: number }

/** Ergebnis einer Schaetzung/Simulation – spaltenweise, ein Eintrag pro Sample. */
export interface CourseResult {
  mode: "measured" | "planned";
  /** Sekunden seit Start */
  t: number[];
  dist: number[];
  ele: number[];
  grade: number[];
  /** m/s */
  speed: number[];
  /** geschaetzte Kurbelleistung W (>= 0) */
  power: number[];
  /** gemessene Leistung, falls vorhanden */
  measured: (number | null)[];
  /** Gegenwind auf Fahrerhoehe m/s */
  headwind: number[];
  rho: number[];
  /** Leistungsanteile je Sample (W, nur waehrend getreten wird) */
  parts: { gravity: number[]; rolling: number[]; aero: number[]; inertia: number[] };
  summary: CourseSummary;
}

export interface CourseSummary {
  distanceM: number;
  gainM: number;
  lossM: number;
  durationS: number;
  movingS: number;
  avgSpeedMs: number;
  avgPower: number;
  np: number;
  workKj: number;
  /** Energieanteile (0..1) waehrend getreten wird */
  energyShare: PowerBreakdown;
  /** mittlere Mehr-/Minderleistung durch Wind (W, positiv = Wind kostet) */
  windCostW: number;
  avgRho: number;
  /** Vergleich mit gemessener Leistung (30 s geglaettet) */
  comparison: { measuredAvg: number; bias: number; mae30: number; r30: number } | null;
}

/** Fahrer-Setup fuer die Physik aus Profilwerten. */
export function riderSetup(o: { weightKg: number; bikeWeightKg: number; cda: number; crr: number; extraKg?: number }): RiderSetup {
  return { massKg: o.weightKg + o.bikeWeightKg + (o.extraKg ?? 1.5), cda: o.cda, crr: o.crr, eta: 0.977 };
}

function finish(
  mode: CourseResult["mode"], profile: CourseProfile, s: Omit<CourseResult, "summary" | "mode">, rider: RiderSetup, dt: number[],
): CourseResult {
  const n = s.power.length;
  let work = 0, moving = 0, windCost = 0, rhoSum = 0;
  const e = { gravity: 0, rolling: 0, aero: 0, inertia: 0 };
  for (let i = 0; i < n; i++) {
    const p = s.power[i]!, d = dt[i]!;
    work += p * d;
    rhoSum += s.rho[i]! * d;
    if (s.speed[i]! > 1) moving += d;
    if (p > 0) {
      e.gravity += Math.max(0, s.parts.gravity[i]!) * d;
      e.rolling += Math.max(0, s.parts.rolling[i]!) * d;
      e.aero += Math.max(0, s.parts.aero[i]!) * d;
      e.inertia += Math.max(0, s.parts.inertia[i]!) * d;
      const v = s.speed[i]!;
      const still = 0.5 * s.rho[i]! * rider.cda * v * v * v / rider.eta;
      windCost += (s.parts.aero[i]! - still) * d;
    }
  }
  const eSum = e.gravity + e.rolling + e.aero + e.inertia || 1;
  const duration = s.t[n - 1]! - s.t[0]! + (dt[n - 1] ?? 0);
  // Leistung fuer NP auf 1-Hz-Raster bringen
  const p1 = resample1Hz(s.t, s.power);
  let comparison: CourseSummary["comparison"] = null;
  if (s.measured.some((m) => m !== null)) {
    const m1 = resample1Hz(s.t, s.measured.map((m) => m ?? 0));
    const a = smooth30(p1), b = smooth30(m1);
    let err = 0, sa = 0, sb = 0, cnt = 0;
    for (let i = 0; i < a.length; i++) { err += Math.abs(a[i]! - b[i]!); sa += a[i]!; sb += b[i]!; cnt++; }
    const ma = sa / cnt, mb = sb / cnt;
    let cov = 0, va = 0, vb = 0;
    for (let i = 0; i < a.length; i++) { cov += (a[i]! - ma) * (b[i]! - mb); va += (a[i]! - ma) ** 2; vb += (b[i]! - mb) ** 2; }
    comparison = { measuredAvg: mb, bias: mb ? (ma - mb) / mb : 0, mae30: mb ? err / cnt / mb : 0, r30: cov / Math.sqrt(va * vb || 1) };
  }
  return {
    mode, ...s,
    summary: {
      distanceM: profile.totalDist, gainM: profile.gain, lossM: profile.loss, durationS: duration, movingS: moving,
      avgSpeedMs: moving ? s.dist[n - 1]! / moving : 0, avgPower: duration ? work / duration : 0, np: normalizedPower(p1),
      workKj: work / 1000,
      energyShare: { gravity: e.gravity / eSum, rolling: e.rolling / eSum, aero: e.aero / eSum, inertia: e.inertia / eSum },
      windCostW: duration ? windCost / duration : 0, avgRho: duration ? rhoSum / duration : 0, comparison,
    },
  };
}

function resample1Hz(t: number[], v: number[]): number[] {
  const out: number[] = [];
  const end = t[t.length - 1] ?? 0;
  for (let s = t[0] ?? 0; s <= end; s += 1) out.push(interp(t, v, s));
  return out;
}
const smooth30 = (a: number[]) => {
  const out: number[] = [];
  let s = 0;
  for (let i = 0; i < a.length; i++) { s += a[i]!; if (i >= 30) s -= a[i - 30]!; out.push(s / Math.min(i + 1, 30)); }
  return out;
};

/** Luecke in der Aufzeichnung, ab der (ohne Bewegung) eine Pause angenommen wird (s) */
export const PAUSE_GAP_SEC = 10;
/** Unter diesem Ø-Tempo ueber die Luecke gilt sie als Pause (m/s) */
const PAUSE_SPEED_MS = 1;

/**
 * Schaetzt die Leistung einer GEFAHRENEN Strecke (GPX/FIT mit Zeitstempeln):
 * gemessene Geschwindigkeit + Beschleunigung + Steigung + Luftdichte + Gegenwind entlang der Fahrtrichtung.
 * Negative Leistung (Rollen, Bremsen) wird zu 0.
 */
/** Optionen der Strecken-Physik: Rollwiderstand je Distanz (Untergrund, siehe surface.ts). */
export interface CourseOptions { crrAt?: (distM: number) => number }
const riderAt = (rider: RiderSetup, o: CourseOptions | undefined, d: number): RiderSetup => (o?.crrAt ? { ...rider, crr: o.crrAt(d) } : rider);

export function estimateRidePower(points: TrackPoint[], rider: RiderSetup, weather: Weather, step = 10, opts?: CourseOptions): CourseResult {
  const pts = points.filter((p) => p.time !== undefined);
  if (pts.length < 10) throw new Error("Fahrt braucht Zeitstempel (GPX/FIT einer gefahrenen Tour)");
  const profile = buildProfile(pts, step);
  const cd = cumulativeDistance(pts);
  const t0 = pts[0]!.time!;
  const tt = pts.map((p) => (p.time! - t0) / 1000);
  // 1-Hz-Zeitachse ohne Pausen: Luecken > PAUSE_GAP_SEC ohne nennenswerte Bewegung (Auto-Pause, Cafe-Stopp)
  // werden ausgelassen statt mit interpolierten Werten gefuellt; GPS-Luecken mit Bewegung (Tunnel) bleiben.
  const ts: number[] = [0];
  for (let i = 1; i < tt.length; i++) {
    const gap = tt[i]! - tt[i - 1]!;
    const paused = gap > PAUSE_GAP_SEC && (cd[i]! - cd[i - 1]!) / gap < PAUSE_SPEED_MS;
    let s = paused ? tt[i]! : ts[ts.length - 1]! + 1;
    for (; s <= tt[i]!; s++) ts.push(s);
  }
  const dist = ts.map((s) => interp(tt, cd, s));
  // Geschwindigkeit: Geraetewert bevorzugt (Radsensor/Doppler), sonst aus der Distanz (geglaettet)
  const hasSpeed = pts.filter((p) => p.speed !== undefined).length > pts.length * 0.8;
  const spd = hasSpeed ? pts.map((p) => p.speed ?? 0) : [];
  let speed = hasSpeed
    ? ts.map((s) => interp(tt, spd, s))
    : ts.map((_, i) => (dist[Math.min(ts.length - 1, i + 2)]! - dist[Math.max(0, i - 2)]!) / (Math.min(ts.length - 1, i + 2) - Math.max(0, i - 2) || 1));
  speed = movingAvg(speed, 2);
  const accel = movingAvg(speed.map((_, i) => (speed[Math.min(ts.length - 1, i + 1)]! - speed[Math.max(0, i - 1)]!) / 2), 1);
  const hasMeasured = pts.some((p) => p.power !== undefined);
  const hasTemp = pts.some((p) => p.temp !== undefined);
  const temps = hasTemp ? pts.map((p) => p.temp ?? weather.temperatureC) : [];
  const measuredW = hasMeasured ? pts.map((p) => p.power ?? 0) : [];
  const out = {
    t: ts, dist, ele: [] as number[], grade: [] as number[], speed, power: [] as number[], measured: [] as (number | null)[],
    headwind: [] as number[], rho: [] as number[], parts: { gravity: [] as number[], rolling: [] as number[], aero: [] as number[], inertia: [] as number[] },
  };
  for (let i = 0; i < ts.length; i++) {
    const d = dist[i]!;
    const ele = at(profile, profile.ele, d), grade = at(profile, profile.grade, d), head = at(profile, profile.heading, d);
    const temp = hasTemp ? interp(tt, temps, ts[i]!) : weather.temperatureC;
    const rho = airDensity(temp, ele, weather.seaLevelHpa, weather.relHumidity);
    const hw = headwindOf(weather.windSpeedMs, weather.windFromDeg, head, weather.windFactor ?? 0.7);
    const v = speed[i]!;
    const pw = v < 0.8 ? { gravity: 0, rolling: 0, aero: 0, inertia: 0, total: 0 } : powerAt(v, grade, accel[i]!, riderAt(rider, opts, d), rho, hw);
    const total = Math.max(0, pw.total);
    out.ele.push(ele); out.grade.push(grade); out.power.push(total); out.headwind.push(hw); out.rho.push(rho);
    out.parts.gravity.push(total > 0 ? pw.gravity : 0); out.parts.rolling.push(total > 0 ? pw.rolling : 0);
    out.parts.aero.push(total > 0 ? pw.aero : 0); out.parts.inertia.push(total > 0 ? pw.inertia : 0);
    out.measured.push(hasMeasured ? interp(tt, measuredW, ts[i]!) : null);
  }
  return finish("measured", profile, out, rider, ts.map(() => 1));
}

/** Wie viel Leistung bei welcher Steigung (Planung). */
export interface PacingStrategy {
  /** Leistung in der Ebene (W) */
  flatPower: number;
  /** Zusaetzliche Leistung je % Steigung (Anteil von flatPower), z.B. 0.04 = +4 % pro % Steigung */
  climbBoost: number;
  /** Obergrenze (W), z.B. FTP */
  maxPower: number;
  /** ab diesem Gefaelle wird nicht mehr getreten (negativ, z.B. -0.04) */
  coastBelowGrade: number;
  /** Hoechstgeschwindigkeit bergab (m/s) – Komfort/Sicherheit */
  maxSpeed: number;
  /** Bremsverzoegerung vor Kurven (m/s²) */
  brakeDecel: number;
}

export const defaultStrategy = (ftp: number): PacingStrategy => ({
  flatPower: Math.round(ftp * 0.7), climbBoost: 0.05, maxPower: Math.round(ftp * 0.95), coastBelowGrade: -0.045, maxSpeed: 17, brakeDecel: 2.5,
});

export function targetPowerFor(grade: number, s: PacingStrategy): number {
  if (grade <= s.coastBelowGrade) return 0;
  if (grade < 0) return s.flatPower * (1 - grade / s.coastBelowGrade);
  return Math.min(s.maxPower, s.flatPower * (1 + s.climbBoost * grade * 100));
}

/**
 * Simuliert eine GEPLANTE Route (GPX ohne Zeit) mit Pacing-Strategie:
 * Vorwaerts-Integration der Bewegungsgleichung im Distanzraster, Kurven-/Hoechstgeschwindigkeit mit
 * vorausschauendem Bremsen (Rueckwaertspass). Ergebnis: Zeit, Tempo und Leistung entlang der Strecke.
 */
export function simulateRoute(points: TrackPoint[], rider: RiderSetup, weather: Weather, strategy: PacingStrategy, step = 10, opts?: CourseOptions): CourseResult {
  const profile = buildProfile(points, step);
  const n = profile.dist.length;
  const limit = profile.cornerLimit.map((c) => Math.min(c, strategy.maxSpeed));
  const allowed = [...limit];
  for (let i = n - 2; i >= 0; i--) {
    const ds = profile.dist[i + 1]! - profile.dist[i]!;
    allowed[i] = Math.min(allowed[i]!, Math.sqrt(allowed[i + 1]! ** 2 + 2 * strategy.brakeDecel * ds));
  }
  const out = {
    t: [0], dist: [...profile.dist], ele: [...profile.ele], grade: [...profile.grade], speed: [Math.min(4, allowed[0]!)],
    power: [] as number[], measured: [] as (number | null)[], headwind: [] as number[], rho: [] as number[],
    parts: { gravity: [] as number[], rolling: [] as number[], aero: [] as number[], inertia: [] as number[] },
  };
  const dt: number[] = [];
  for (let i = 0; i < n; i++) {
    const v = out.speed[i]!;
    const grade = profile.grade[i]!;
    const rho = airDensity(weather.temperatureC, profile.ele[i]!, weather.seaLevelHpa, weather.relHumidity);
    const hw = headwindOf(weather.windSpeedMs, weather.windFromDeg, profile.heading[i]!, weather.windFactor ?? 0.7);
    const ds = i < n - 1 ? profile.dist[i + 1]! - profile.dist[i]! : profile.step;
    const target = targetPowerFor(grade, strategy);
    const r = riderAt(rider, opts, profile.dist[i]!);
    const f = forces(v, grade, 0, r, rho, hw);
    const resist = f.gravity + f.rolling + f.aero;
    const drive = (target * r.eta) / Math.max(v, 1.5);
    let vNext = Math.sqrt(Math.max(1.5 ** 2, v * v + (2 * ds * (drive - resist)) / r.massKg));
    vNext = Math.min(vNext, i < n - 1 ? allowed[i + 1]! : vNext);
    const vAvg = (v + vNext) / 2;
    const a = (vNext * vNext - v * v) / (2 * ds);
    // tatsaechlich noetige Leistung (beim Bremsen/Begrenzen weniger als das Ziel)
    const pw = powerAt(vAvg, grade, a, r, rho, hw);
    const p = Math.max(0, Math.min(target, pw.total));
    const k = pw.total > 0 ? p / pw.total : 0;
    out.power.push(p); out.measured.push(null); out.headwind.push(hw); out.rho.push(rho);
    out.parts.gravity.push(pw.gravity * k); out.parts.rolling.push(pw.rolling * k); out.parts.aero.push(pw.aero * k); out.parts.inertia.push(pw.inertia * k);
    const step_dt = ds / vAvg;
    dt.push(step_dt);
    if (i < n - 1) { out.speed.push(vNext); out.t.push(out.t[i]! + step_dt); }
  }
  return finish("planned", profile, out, rider, dt);
}

export interface Climb {
  startDist: number;
  endDist: number;
  lengthM: number;
  gainM: number;
  avgGrade: number;
  maxGrade: number;
  /** Strava-aehnliche Kategorie */
  category: "HC" | "1" | "2" | "3" | "4" | "–";
  /** Kennzahlen aus einem Ergebnis (optional) */
  avgPower?: number;
  durationS?: number;
  vam?: number;
}

/** Findet Anstiege: zusammenhaengend steigend (kleine Dellen bis 10 m erlaubt), ≥ 300 m, ≥ 20 Hm, ≥ 3 %. */
export function detectClimbs(p: CourseProfile, r?: CourseResult): Climb[] {
  const out: Climb[] = [];
  const n = p.ele.length;
  let start = 0, peak = 0;
  const close = () => {
    const len = p.dist[peak]! - p.dist[start]!;
    const gain = p.ele[peak]! - p.ele[start]!;
    if (len >= 300 && gain >= 20 && gain / len >= 0.03) {
      const grade = gain / len;
      let maxG = 0;
      for (let i = start; i <= peak; i++) maxG = Math.max(maxG, p.grade[i]!);
      const score = len * grade * 100;
      const category = score >= 80000 ? "HC" : score >= 64000 ? "1" : score >= 32000 ? "2" : score >= 16000 ? "3" : score >= 8000 ? "4" : "–";
      const c: Climb = { startDist: p.dist[start]!, endDist: p.dist[peak]!, lengthM: len, gainM: gain, avgGrade: grade, maxGrade: maxG, category };
      if (r) {
        let i0 = r.dist.findIndex((d) => d >= c.startDist), i1 = r.dist.findIndex((d) => d >= c.endDist);
        if (i1 < 0) i1 = r.dist.length - 1;
        if (i0 >= 0 && i1 > i0) {
          const dur = r.t[i1]! - r.t[i0]!;
          let work = 0;
          for (let i = i0; i < i1; i++) work += r.power[i]! * (r.t[i + 1]! - r.t[i]!);
          c.durationS = dur; c.avgPower = dur ? work / dur : 0; c.vam = dur ? (gain / dur) * 3600 : 0;
        }
      }
      out.push(c);
    }
  };
  for (let i = 1; i < n; i++) {
    if (p.ele[i]! > p.ele[peak]!) peak = i;
    else if (p.ele[peak]! - p.ele[i]! > 10 || (p.dist[i]! - p.dist[peak]! > 500 && p.ele[i]! < p.ele[peak]!)) {
      close();
      start = i; peak = i;
    }
    // Fusspunkt wandert auf flachen/fallenden Abschnitten mit – sonst verwaessert eine lange flache Anfahrt den Anstieg
    if (p.ele[i]! <= p.ele[start]! && peak === start) { start = i; peak = i; }
    else if (p.ele[i]! < p.ele[start]!) { start = i; peak = i; }
  }
  close();
  return out;
}
