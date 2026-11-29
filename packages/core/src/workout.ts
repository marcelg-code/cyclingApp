/** Ziele immer in % FTP, damit Workouts mit dem Profil skalieren. */
export type WorkoutStep =
  | { type: "steady"; durationSec: number; percentFtp: number; label?: string }
  | { type: "ramp"; durationSec: number; fromPercent: number; toPercent: number; label?: string }
  | { type: "repeat"; times: number; steps: WorkoutStep[] };

export interface Workout {
  version: 1;
  id: string;
  name: string;
  steps: WorkoutStep[];
}

type FlatStep = Exclude<WorkoutStep, { type: "repeat" }>;

export function flattenSteps(steps: WorkoutStep[]): FlatStep[] {
  return steps.flatMap((s) =>
    s.type === "repeat" ? Array.from({ length: s.times }, () => flattenSteps(s.steps)).flat() : [s],
  );
}

export const workoutDuration = (w: Workout) =>
  flattenSteps(w.steps).reduce((a, s) => a + s.durationSec, 0);

/** Zielwatt zum Zeitpunkt t (Sekunden). null nach Ende. Free Ride = Workout ohne Schritte. */
export function targetPowerAt(w: Workout, t: number, ftp: number): number | null {
  let start = 0;
  for (const s of flattenSteps(w.steps)) {
    if (t < start + s.durationSec) {
      const p = s.type === "steady"
        ? s.percentFtp
        : s.fromPercent + ((s.toPercent - s.fromPercent) * (t - start)) / s.durationSec;
      return Math.round((p / 100) * ftp);
    }
    start += s.durationSec;
  }
  return null;
}
