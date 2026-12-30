/** Ziele immer in % FTP, damit Workouts mit dem Profil skalieren. `cadence` = optionale Zielkadenz (rpm). */
export type WorkoutStep =
  | { type: "steady"; durationSec: number; percentFtp: number; cadence?: number; label?: string }
  | { type: "ramp"; durationSec: number; fromPercent: number; toPercent: number; cadence?: number; label?: string }
  | { type: "repeat"; times: number; steps: WorkoutStep[] };

export interface Workout {
  version: 1;
  id: string;
  name: string;
  description?: string;
  /** z.B. "ftptest", damit die Klassifizierung den Test erkennt */
  tags?: string[];
  /** Kollektionen (Trainingsarten), ein Training kann in mehreren sein. Dauer-Kollektionen werden automatisch zugeordnet. */
  collections?: string[];
  /** Feste Chili-Bewertung 1–5 (sonst berechnet, siehe workoutChillies) */
  chillies?: 1 | 2 | 3 | 4 | 5;
  /** Wissenschaftliche Einordnung (Kurzverweis), z. B. "30/15-Intervalle (Rønnestad et al. 2020)" */
  science?: string;
  /** Eigenes Workout aus dem Baukasten */
  custom?: boolean;
  /** Eigenes Workout: mit Verbundenen in der Community teilen */
  shared?: boolean;
  /** Training eines verbundenen Mitglieds (Anzeigename) – nur lesen, fahren, uebernehmen */
  author?: string;
  steps: WorkoutStep[];
}

export type FlatStep = Exclude<WorkoutStep, { type: "repeat" }>;

export function flattenSteps(steps: WorkoutStep[]): FlatStep[] {
  return steps.flatMap((s) =>
    s.type === "repeat" ? Array.from({ length: s.times }, () => flattenSteps(s.steps)).flat() : [s],
  );
}

export const workoutDuration = (w: Workout) =>
  flattenSteps(w.steps).reduce((a, s) => a + s.durationSec, 0);

/** Mittlere Intensitaet eines Schritts in % FTP. */
export const stepPercent = (s: FlatStep) => (s.type === "steady" ? s.percentFtp : (s.fromPercent + s.toPercent) / 2);

/** Intensitaet in % FTP zum Zeitpunkt `t` relativ zum Schrittbeginn. */
export function stepPercentAt(s: FlatStep, t: number): number {
  return s.type === "steady" ? s.percentFtp : s.fromPercent + ((s.toPercent - s.fromPercent) * t) / s.durationSec;
}

export interface Segment {
  index: number;
  startSec: number;
  step: FlatStep;
}

/** Flache Schrittliste mit Startzeiten. */
export function workoutSegments(w: Workout): Segment[] {
  let start = 0;
  return flattenSteps(w.steps).map((step, index) => {
    const seg = { index, startSec: start, step };
    start += step.durationSec;
    return seg;
  });
}

export interface StepPosition {
  segment: Segment;
  /** Sekunden seit Beginn des Schritts */
  inStep: number;
  remaining: number;
  next: Segment | null;
}

/** Aktueller Schritt zum Zeitpunkt t. null nach Ende oder bei Free Ride. */
export function stepAt(w: Workout, t: number): StepPosition | null {
  const segs = workoutSegments(w);
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i]!;
    if (t < s.startSec + s.step.durationSec) {
      return { segment: s, inStep: t - s.startSec, remaining: s.startSec + s.step.durationSec - t, next: segs[i + 1] ?? null };
    }
  }
  return null;
}

/** Zielwatt zum Zeitpunkt t (Sekunden). null nach Ende. Free Ride = Workout ohne Schritte. */
export function targetPowerAt(w: Workout, t: number, ftp: number): number | null {
  const pos = stepAt(w, t);
  if (!pos) return null;
  return Math.round((stepPercentAt(pos.segment.step, pos.inStep) / 100) * ftp);
}

/** Zielkadenz zum Zeitpunkt t, falls im Schritt definiert. */
export function targetCadenceAt(w: Workout, t: number): number | null {
  return stepAt(w, t)?.segment.step.cadence ?? null;
}
