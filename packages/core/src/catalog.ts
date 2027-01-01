import { COLLECTIONS } from "./library";
import { normalizedPower } from "./metrics";
import { flattenSteps, stepPercentAt, workoutDuration, type Workout } from "./workout";

export type Chillies = 1 | 2 | 3 | 4 | 5;

/** Geplante Kennzahlen eines Workouts (unabhaengig von der FTP, da in % FTP). */
export interface WorkoutInfo {
  durationSec: number;
  intensityFactor: number;
  tss: number;
  /** Sekunden ueber 105 % FTP */
  secAbove105: number;
  /** hoechster Zielwert in % FTP */
  peakPct: number;
  /** Anstrengung 1–5 */
  chillies: Chillies;
  /** Belastungs-Score, aus dem die Chilis abgeleitet werden */
  strain: number;
  /** Arbeit in kJ je Watt FTP (× FTP = kJ des Trainings) */
  kjPerFtpW: number;
  collections: string[];
}

/** Zielverlauf in % FTP mit 1 Hz. */
export function workoutPercentSeries(w: Workout): number[] {
  const out: number[] = [];
  for (const s of flattenSteps(w.steps)) for (let t = 0; t < s.durationSec; t++) out.push(stepPercentAt(s, t));
  return out;
}

/**
 * Wie viele Minuten man eine Leistung (% FTP) in einer Einheit hoechstens sammeln kann – mit Pausen, daher mehr als am Stueck.
 * Richtwerte aus der Leistungs-Dauer-Kurve; dazwischen wird logarithmisch interpoliert.
 */
const CAPACITY_MIN: readonly (readonly [number, number])[] = [
  [56, 1500], [65, 540], [75, 330], [85, 150], [90, 115], [95, 85], [100, 62], [106, 40], [115, 26], [120, 21], [135, 11], [150, 7], [200, 3.5], [300, 2],
];
export function capacityMinutes(pct: number): number {
  if (pct <= 50) return Infinity;
  if (pct <= CAPACITY_MIN[0]![0]) return CAPACITY_MIN[0]![1];
  for (let i = 1; i < CAPACITY_MIN.length; i++) {
    const [p0, m0] = CAPACITY_MIN[i - 1]!, [p1, m1] = CAPACITY_MIN[i]!;
    if (pct <= p1) return Math.exp(Math.log(m0) + (Math.log(m1 / m0) * (pct - p0)) / (p1 - p0));
  }
  return CAPACITY_MIN.at(-1)![1];
}

/**
 * Anstrengungs-Score aus zwei Teilen:
 *  - verbrauchte Kapazitaet: Summe aus Zeit ÷ hoechstens moegliche Zeit bei dieser Leistung (1 = alles gegeben) × 6
 *  - Haerte: die haertesten 20 min (Normalized Power, Anteil FTP) ueber 0,55 × 9
 * So macht Dauer allein ein Training nicht „schwer“: 3 h Grundlage bleiben leichter als 2 × 20 min an der Schwelle.
 * Chilis: < 1,5 → 1 · < 3,5 → 2 · < 5,5 → 3 · < 8 → 4 · sonst 5.
 */
export function strainScore(pct: readonly number[]): number {
  let used = 0;
  for (const p of pct) used += 1 / 60 / capacityMinutes(p);
  return 6 * used + 9 * Math.max(0, hardest20(pct) - 0.55);
}
/** NP der haertesten 20 min (Raster 1 min) als Anteil der FTP; kuerzere Trainings komplett */
function hardest20(pct: readonly number[]): number {
  let best = 0;
  for (let a = 0; a === 0 || a + 1200 <= pct.length; a += 60) best = Math.max(best, normalizedPower(pct.slice(a, a + 1200)));
  return best / 100;
}
export const chilliesFromStrain = (s: number): Chillies => (s < 1.5 ? 1 : s < 3.5 ? 2 : s < 5.5 ? 3 : s < 8 ? 4 : 5);

const infoCache = new WeakMap<Workout, WorkoutInfo>();

export function workoutInfo(w: Workout): WorkoutInfo {
  const cached = infoCache.get(w);
  if (cached) return cached;
  const info = computeInfo(w);
  infoCache.set(w, info);
  return info;
}

function computeInfo(w: Workout): WorkoutInfo {
  const pct = workoutPercentSeries(w);
  const n = pct.length;
  const IF = n ? normalizedPower(pct) / 100 : 0;
  const tss = (n / 3600) * IF * IF * 100;
  let above = 0, peak = 0, sum = 0;
  for (const p of pct) { if (p > 105) above++; peak = Math.max(peak, p); sum += p; }
  const strain = n ? strainScore(pct) : 0;
  const minutes = n / 60;
  const auto = n ? COLLECTIONS.filter((c) => c.auto?.(minutes)).map((c) => c.id) : [];
  return {
    durationSec: n, intensityFactor: IF, tss, secAbove105: above, peakPct: peak,
    chillies: w.chillies ?? (n ? chilliesFromStrain(strain) : 1), strain, kjPerFtpW: sum / 100 / 1000,
    collections: [...new Set([...auto, ...(w.collections ?? [])])],
  };
}

/** Workouts einer Kollektion, sortiert nach Dauer. */
export function workoutsInCollection(collectionId: string, list: Workout[]): Workout[] {
  return list
    .filter((w) => w.steps.length > 0 && workoutInfo(w).collections.includes(collectionId))
    .sort((a, b) => workoutDuration(a) - workoutDuration(b));
}

/** Auswahl in der Trainingskollektion: Dauer und Trainingsart sind unabhaengig und werden kombiniert (UND). */
export interface WorkoutFilter {
  /** "all", "mine" (eigene Workouts) oder eine Dauer-Kollektion (under30, 30-60, 60-90, 90plus) */
  duration?: string;
  /** "all" oder eine Trainingsart (recovery, endurance, vo2max, …) */
  type?: string;
  /** Anstrengung 1–5; leer = alle */
  chillies?: ReadonlySet<number>;
  /** Suchtext in Name und Beschreibung */
  query?: string;
}

const matches = (w: Workout, id: string | undefined) =>
  !id || id === "all" ? true : id === "mine" ? !!w.custom : workoutInfo(w).collections.includes(id);

/** Workouts, die zu allen gewaehlten Filtern passen, nach Dauer sortiert (Freie Fahrt ohne Schritte nie). */
export function filterWorkouts(list: Workout[], f: WorkoutFilter): Workout[] {
  const term = (f.query ?? "").trim().toLowerCase();
  return list
    .filter((w) => w.steps.length > 0 && matches(w, f.duration) && matches(w, f.type)
      && (!f.chillies?.size || f.chillies.has(workoutInfo(w).chillies))
      && (!term || w.name.toLowerCase().includes(term) || (w.description ?? "").toLowerCase().includes(term)))
    .sort((a, b) => workoutDuration(a) - workoutDuration(b));
}
