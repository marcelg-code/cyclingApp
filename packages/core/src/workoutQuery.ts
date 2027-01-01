import { filterWorkouts, workoutInfo, type WorkoutFilter } from "./catalog";
import { trainingFocus, type TrainingFocus } from "./effort";
import type { AdviceFit, WorkoutAdvice } from "./trainingAdvice";
import type { Workout } from "./workout";

/**
 * Filter und Sortierung der Trainings nach allem, was auf Karte und Vorschau zu sehen ist: Dauer, Art, Anstrengung,
 * TSS, IF, Spitzenintensitaet, Energie, Wirkung, „passt heute“, Erholungszeit und Herkunft.
 * Innerhalb einer Gruppe gilt ODER (z. B. TSS < 30 oder 30–60), zwischen den Gruppen UND.
 */

/** Wertebereich [min, max) */
export interface ValueBucket { id: string; label: string; min: number; max: number }

export const TSS_BUCKETS: ValueBucket[] = [
  { id: "lt30", label: "unter 30", min: 0, max: 30 }, { id: "30-60", label: "30–60", min: 30, max: 60 },
  { id: "60-90", label: "60–90", min: 60, max: 90 }, { id: "90-120", label: "90–120", min: 90, max: 120 },
  { id: "120+", label: "über 120", min: 120, max: Infinity },
];
export const IF_BUCKETS: ValueBucket[] = [
  { id: "lt65", label: "unter 0,65", min: 0, max: 0.65 }, { id: "65-75", label: "0,65–0,75", min: 0.65, max: 0.75 },
  { id: "75-85", label: "0,75–0,85", min: 0.75, max: 0.85 }, { id: "85-95", label: "0,85–0,95", min: 0.85, max: 0.95 },
  { id: "95+", label: "ab 0,95", min: 0.95, max: Infinity },
];
/** Hoechster Zielwert in % FTP */
export const PEAK_BUCKETS: ValueBucket[] = [
  { id: "le90", label: "bis 90 %", min: 0, max: 90.5 }, { id: "91-105", label: "91–105 %", min: 90.5, max: 105.5 },
  { id: "106-120", label: "106–120 %", min: 105.5, max: 120.5 }, { id: "121-150", label: "121–150 %", min: 120.5, max: 150.5 },
  { id: "150+", label: "über 150 %", min: 150.5, max: Infinity },
];
/** Ruhetage, bis die Form wieder auf dem heutigen Stand ist */
export const RECOVERY_BUCKETS: ValueBucket[] = [
  { id: "0", label: "sofort", min: 0, max: 0.5 }, { id: "1", label: "1 Tag", min: 0.5, max: 1.5 },
  { id: "2-3", label: "2–3 Tage", min: 1.5, max: 3.5 }, { id: "4+", label: "4 Tage und mehr", min: 3.5, max: Infinity },
];
const inBucket = (v: number, ids: ReadonlySet<string> | undefined, list: ValueBucket[]) =>
  !ids?.size || list.some((b) => ids.has(b.id) && v >= b.min && v < b.max);

export type WorkoutOrigin = "library" | "science" | "builder" | "file" | "plan" | "community";
export const ORIGIN_LABEL: Record<WorkoutOrigin, string> = {
  library: "📘 Bibliothek", science: "📚 Mit Studie", builder: "🧩 Baukasten", file: "📄 Importiert", plan: "📅 Geplant", community: "👥 Von Verbundenen",
};
/** Woher ein Training stammt (ein Bibliotheks-Training mit Studienbezug hat beides) */
export function workoutOrigins(w: Workout): WorkoutOrigin[] {
  if (w.author) return ["community"];
  if (w.custom) return [w.id.startsWith("my-plan-") ? "plan" : w.id.startsWith("my-file-") ? "file" : "builder"];
  return w.science ? ["library", "science"] : ["library"];
}

export const FIT_ORDER: AdviceFit[] = ["ideal", "good", "caution", "avoid"];

export interface WorkoutQuery extends WorkoutFilter {
  tss?: ReadonlySet<string>;
  intensity?: ReadonlySet<string>;
  peak?: ReadonlySet<string>;
  recovery?: ReadonlySet<string>;
  origin?: ReadonlySet<WorkoutOrigin>;
  focus?: ReadonlySet<TrainingFocus>;
  fit?: ReadonlySet<AdviceFit>;
}

/** Beratung je Training (Form heute); ohne sie greifen „passt heute“ und „erholt in“ nicht */
export interface QueryContext { advice?: (w: Workout) => WorkoutAdvice | undefined }

const focusCache = new WeakMap<Workout, TrainingFocus>();
export const focusOf = (w: Workout): TrainingFocus => {
  let f = focusCache.get(w);
  if (!f) { f = trainingFocus(w); focusCache.set(w, f); }
  return f;
};

/** Passt das Training zu den zusaetzlichen Filtern (ohne Dauer/Art/Anstrengung/Suche, die filterWorkouts prueft)? */
export function matchesExtra(w: Workout, q: WorkoutQuery, ctx: QueryContext = {}): boolean {
  const i = workoutInfo(w);
  if (!inBucket(i.tss, q.tss, TSS_BUCKETS) || !inBucket(i.intensityFactor, q.intensity, IF_BUCKETS) || !inBucket(i.peakPct, q.peak, PEAK_BUCKETS)) return false;
  if (q.origin?.size && !workoutOrigins(w).some((o) => q.origin!.has(o))) return false;
  if (q.focus?.size && !q.focus.has(focusOf(w))) return false;
  if (q.fit?.size || q.recovery?.size) {
    const a = ctx.advice?.(w);
    if (!a) return false;
    if (q.fit?.size && !q.fit.has(a.fit)) return false;
    if (!inBucket(a.impact.recoveryDays, q.recovery, RECOVERY_BUCKETS)) return false;
  }
  return true;
}

export type SortKey = "duration" | "tss" | "if" | "chillies" | "peak" | "energy" | "recovery" | "fit" | "name";
export type SortDir = "asc" | "desc";
export const SORT_LABEL: Record<SortKey, string> = {
  duration: "Dauer", tss: "TSS", if: "Intensität (IF)", chillies: "Anstrengung", peak: "Spitzenintensität",
  energy: "Energie (kJ)", recovery: "Erholungszeit", fit: "Passt heute", name: "Name",
};

const collator = new Intl.Collator("de", { sensitivity: "base", numeric: true });

/** Sortiert eine Liste (stabil: bei Gleichstand nach Dauer, dann Name). */
export function sortWorkouts(list: Workout[], key: SortKey = "duration", dir: SortDir = "asc", ctx: QueryContext = {}): Workout[] {
  const val = (w: Workout): number => {
    const i = workoutInfo(w);
    switch (key) {
      case "duration": return i.durationSec;
      case "tss": return i.tss;
      case "if": return i.intensityFactor;
      case "chillies": return i.chillies;
      case "peak": return i.peakPct;
      case "energy": return i.kjPerFtpW;
      case "recovery": return ctx.advice?.(w)?.impact.recoveryDays ?? Infinity;
      case "fit": { const f = ctx.advice?.(w)?.fit; return f ? FIT_ORDER.indexOf(f) : FIT_ORDER.length; }
      case "name": return 0;
    }
  };
  const sign = dir === "asc" ? 1 : -1;
  return list
    .map((w) => ({ w, v: val(w), d: workoutInfo(w).durationSec }))
    .sort((a, b) => (key === "name" ? sign * collator.compare(a.w.name, b.w.name) : sign * (a.v - b.v) || 0)
      || a.d - b.d || collator.compare(a.w.name, b.w.name))
    .map((x) => x.w);
}

/** Filtern und sortieren in einem Schritt */
export function queryWorkouts(list: Workout[], q: WorkoutQuery, sort: { key: SortKey; dir: SortDir } = { key: "duration", dir: "asc" }, ctx: QueryContext = {}): Workout[] {
  return sortWorkouts(filterWorkouts(list, q).filter((w) => matchesExtra(w, q, ctx)), sort.key, sort.dir, ctx);
}
