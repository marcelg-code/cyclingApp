import { mean, meanMaxPower, normalizedPower, intensityFactor, tss, timeInPowerZones } from "./metrics";
import { hrZone, powerZone } from "./zones";

/** Rohdaten einer Fahrt, 1 Hz, spaltenweise. hr/cadence 0 = kein Wert. target null = kein Ziel. */
export interface RideStreams {
  power: ArrayLike<number>;
  hr: ArrayLike<number>;
  cadence: ArrayLike<number>;
  /** km/h */
  speed: ArrayLike<number>;
  target: ArrayLike<number | null>;
  /** Hoehe in m (virtuelle Strecke oder GPS), optional */
  ele?: ArrayLike<number>;
  /** Steigung in % je Sekunde, optional */
  grade?: ArrayLike<number>;
}

/** Profilwerte zum Zeitpunkt der Fahrt (Architekturregel 5). */
export interface RideSnapshot {
  ftp: number;
  weightKg: number;
  maxHr: number;
}

/** Standardfenster fuer Bestwerte und Live-Durchschnitte (Sekunden). */
export const EFFORT_WINDOWS = [5, 15, 30, 60, 300, 600, 1200, 1800, 3600, 5400] as const;
/** Lange Bestwerte: ab 120 min in 30-min-Schritten, nur wenn die Fahrt so lang war (hoechstens 12 h). */
export const LONG_EFFORT_FROM = 7200, LONG_EFFORT_STEP = 1800, LONG_EFFORT_MAX = 43_200;
export function longEffortWindows(durationSec: number): number[] {
  const out: number[] = [];
  for (let w = LONG_EFFORT_FROM; w <= Math.min(durationSec, LONG_EFFORT_MAX); w += LONG_EFFORT_STEP) out.push(w);
  return out;
}

export interface RideSummary {
  durationSec: number;
  distanceKm: number;
  workKj: number;
  /** mechanische Arbeit in kWh */
  kwh: number;
  /** grob: mechanische kJ ≈ verbrannte kcal (Wirkungsgrad ~24 %) */
  kcal: number;
  avgPower: number;
  maxPower: number;
  np: number;
  intensityFactor: number;
  tss: number;
  avgWkg: number;
  avgHr: number | null;
  maxHr: number | null;
  avgCadence: number | null;
  avgSpeed: number;
  /** Sekunden pro Leistungszone, Index 0 = Z1 */
  powerZoneSec: number[];
  /** Sekunden pro HF-Zone, Index 0 = Z1. Leer (alles 0) ohne HF. */
  hrZoneSec: number[];
  /** Bestwerte (Mean-Max) pro Fenster in Sekunden */
  bestEfforts: Record<number, number | null>;
  /** Laengste zusammenhaengende Belastung >= Zone (Index 0 = Z1 ... 6 = Z7), 10-s-geglaettet */
  longestAtOrAboveZone: number[];
  /** Hoehenmeter und Steigungen (nur mit Hoehendaten, sonst null/fehlend bei alten Fahrten) */
  elevation?: ElevationStats | null;
}

export interface ElevationStats {
  gainM: number;
  lossM: number;
  /** steilste Stelle (10-s-Mittel) in % */
  maxGradePct: number;
  /** steilstes Gefaelle (10-s-Mittel) in % (negativ) */
  minGradePct: number;
  /** Sekunden bergauf (≥ 2 %) */
  climbingSec: number;
  /** Ø Steigung waehrend des Kletterns in % */
  avgClimbGradePct: number;
}

/** Hoehenmeter mit 0,5-m-Hysterese (filtert Rauschen) und Steigungskennzahlen. */
export function elevationStats(ele: ArrayLike<number> | undefined, grade: ArrayLike<number> | undefined): ElevationStats | null {
  if (!ele || ele.length < 2) return null;
  let gain = 0, loss = 0, ref = ele[0]!;
  for (let i = 1; i < ele.length; i++) {
    const e = ele[i]!;
    if (e - ref > 0.5) { gain += e - ref; ref = e; } else if (ref - e > 0.5) { loss += ref - e; ref = e; }
  }
  let maxG = 0, minG = 0, climb = 0, climbSum = 0;
  if (grade && grade.length) {
    const sm = rollingMean(grade, 10);
    for (let i = 0; i < sm.length; i++) { maxG = Math.max(maxG, sm[i]!); minG = Math.min(minG, sm[i]!); }
    for (let i = 0; i < grade.length; i++) if (grade[i]! >= 2) { climb++; climbSum += grade[i]!; }
  }
  return { gainM: gain, lossM: loss, maxGradePct: maxG, minGradePct: minG, climbingSec: climb, avgClimbGradePct: climb ? climbSum / climb : 0 };
}

export const sumOf = (a: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]!;
  return s;
};

/** Gleitender (nachlaufender) Mittelwert mit Fenster w. Ergebnis gleich lang wie die Eingabe. */
export function rollingMean(a: ArrayLike<number>, w: number): number[] {
  const out = new Array<number>(a.length);
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    sum += a[i]!;
    if (i >= w) sum -= a[i - w]!;
    out[i] = sum / Math.min(i + 1, w);
  }
  return out;
}

export interface TrailingAverage {
  window: number;
  value: number;
  /** false, solange weniger als `window` Sekunden vorliegen */
  complete: boolean;
}

/** Durchschnitt der letzten w Werte fuer jedes Fenster (Live-Anzeige). */
export function trailingAverages(a: ArrayLike<number>, windows: readonly number[]): TrailingAverage[] {
  return windows.map((w) => {
    const n = Math.min(w, a.length);
    let s = 0;
    for (let i = a.length - n; i < a.length; i++) s += a[i]!;
    return { window: w, value: n ? s / n : 0, complete: a.length >= w };
  });
}

/** Laengste Folge, in der pred gilt. Luecken bis `gap` Sekunden werden ueberbrueckt. */
export function longestRun(n: number, pred: (i: number) => boolean, gap = 0): number {
  let best = 0, start = -1, lastTrue = -1;
  for (let i = 0; i < n; i++) {
    if (pred(i)) {
      if (start === -1 || i - lastTrue - 1 > gap) start = i;
      lastTrue = i;
      best = Math.max(best, lastTrue - start + 1);
    }
  }
  return best;
}

function hrValues(hr: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (let i = 0; i < hr.length; i++) if (hr[i]! > 0) out.push(hr[i]!);
  return out;
}

export function summarizeRide(s: RideStreams, snap: RideSnapshot): RideSummary {
  const n = s.power.length;
  const work = sumOf(s.power);
  const np = normalizedPower(s.power);
  const hrs = hrValues(s.hr);
  const cads: number[] = [];
  for (let i = 0; i < s.cadence.length; i++) if (s.cadence[i]! > 0) cads.push(s.cadence[i]!);
  const distanceKm = sumOf(s.speed) / 3600;

  const hrZoneSec = [0, 0, 0, 0, 0];
  for (const h of hrs) hrZoneSec[hrZone(h, snap.maxHr) - 1]! += 1;

  const smooth = rollingMean(s.power, 10);
  const longestAtOrAboveZone = [1, 2, 3, 4, 5, 6, 7].map((z) =>
    longestRun(n, (i) => powerZone(smooth[i]!, snap.ftp) >= z, 5),
  );

  let maxPower = 0;
  for (let i = 0; i < n; i++) maxPower = Math.max(maxPower, s.power[i]!);
  const avgPower = n ? work / n : 0;

  return {
    durationSec: n,
    distanceKm,
    workKj: work / 1000,
    kwh: work / 3_600_000,
    kcal: work / 1000,
    avgPower,
    maxPower,
    np,
    intensityFactor: intensityFactor(np, snap.ftp),
    tss: tss(n, np, snap.ftp),
    avgWkg: snap.weightKg > 0 ? avgPower / snap.weightKg : 0,
    avgHr: hrs.length ? mean(hrs) : null,
    maxHr: hrs.length ? hrs.reduce((m, v) => (v > m ? v : m), 0) : null,
    avgCadence: cads.length ? mean(cads) : null,
    avgSpeed: n ? (distanceKm / n) * 3600 : 0,
    powerZoneSec: timeInPowerZones(s.power, snap.ftp),
    hrZoneSec,
    bestEfforts: meanMaxPower(s.power, [...EFFORT_WINDOWS, ...longEffortWindows(s.power.length)]),
    longestAtOrAboveZone,
    elevation: elevationStats(s.ele, s.grade),
  };
}

/** Anteil der Sekunden mit Ziel, in denen die Leistung innerhalb der Toleranz lag (0..1). null ohne Ziel. */
export function targetCompliance(power: ArrayLike<number>, target: ArrayLike<number | null>, tolPct = 0.05, tolW = 10): number | null {
  let hit = 0, total = 0;
  for (let i = 0; i < power.length; i++) {
    const t = target[i];
    if (t === null || t === undefined || t <= 0) continue;
    total++;
    if (Math.abs(power[i]! - t) <= Math.max(tolW, t * tolPct)) hit++;
  }
  return total ? hit / total : null;
}
