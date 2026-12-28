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
 * Belastungs-Score: Trainingsbelastung (TSS), Intensitaet (IF) und Zeit weit ueber der Schwelle.
 * Daraus Chilis: < 2 → 1 · < 4 → 2 · < 6 → 3 · < 8 → 4 · sonst 5.
 */
export function strainScore(tss: number, intensityFactor: number, secAbove105: number, peakPct: number): number {
  return tss / 20 + 6 * Math.max(0, intensityFactor - 0.55) + secAbove105 / 300 + (peakPct >= 150 ? 1 : 0);
}
export const chilliesFromStrain = (s: number): Chillies => (s < 2 ? 1 : s < 4 ? 2 : s < 6 ? 3 : s < 8 ? 4 : 5);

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
  const strain = strainScore(tss, IF, above, peak);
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
