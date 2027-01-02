import type { RideRecord } from "./aggregate";
import type { Classification, RideCategory } from "./classify";
import { workoutInfo, workoutPercentSeries } from "./catalog";
import { workoutDuration, type Workout } from "./workout";

/**
 * Gemeinsame Grundlage fuer Empfehlung, Beratung und Trainingsplan:
 *  - Schwerpunkt eines Trainings (`trainingFocus`)
 *  - wie viel davon mit welcher Intensitaet gefahren wurde (`RideExecution`)
 *  - ob eine Fahrt hart war (`isHardRide`) bzw. intensiv (`isIntenseRide`, ab Tempo/Sweet Spot)
 *  - Abstand in Kalendertagen: die Uhrzeit der Fahrt spielt keine Rolle
 */

/** Schwerpunkt eines Trainings */
export type TrainingFocus = "recovery" | "endurance" | "tempo-sweetspot" | "threshold" | "vo2max" | "anaerobic" | "ftptest";

const FOCUS_COLLECTIONS: TrainingFocus[] = ["recovery", "endurance", "tempo-sweetspot", "threshold", "vo2max", "anaerobic"];

/** Vom Training selbst benannte Trainingsart (Kollektion); Rennen, Berge, eigene Trainings haben keine. */
const namedFocus = (w: Workout) => (w.collections ?? []).find((c): c is TrainingFocus => (FOCUS_COLLECTIONS as string[]).includes(c));

/** Schwerpunkt: Test-Tag, sonst die erste Trainingsart-Kollektion, sonst aus dem Zonenprofil */
export function trainingFocus(w: Workout): TrainingFocus {
  if (w.tags?.includes("ftptest") || w.collections?.includes("ftp-tests")) return "ftptest";
  const col = namedFocus(w);
  if (col) return col;
  const pct = workoutPercentSeries(w);
  let z3 = 0, z4 = 0, z5 = 0, z6 = 0;
  for (const p of pct) { if (p > 120) z6++; else if (p > 105) z5++; else if (p > 90) z4++; else if (p > 75) z3++; }
  // Minuten und Anteil: eine Minute Antritte in 2 h Rennen macht daraus kein Sprinttraining
  const n = Math.max(1, pct.length);
  if (z6 >= 60 && z6 >= n * 0.04 && z5 < z6 * 2 && z4 < z6 * 3) return "anaerobic";
  if (z5 + z6 >= 6 * 60 && z5 + z6 >= n * 0.08) return "vo2max";
  if (z4 + z5 + z6 >= 10 * 60 && z4 + z5 + z6 >= n * 0.15) return "threshold";
  if (z3 + z4 + z5 + z6 >= 15 * 60 && z3 + z4 + z5 + z6 >= n * 0.25) return "tempo-sweetspot";
  return workoutInfo(w).intensityFactor < 0.6 ? "recovery" : "endurance";
}

/** Wie ein Workout gefahren wurde (wird mit der Fahrt gespeichert). */
export interface RideExecution {
  /** tatsaechlich gefahrene Sekunden des Plans (uebersprungene Bloecke zaehlen nicht) */
  doneSec: number;
  totalSec: number;
  /** uebersprungene Sekunden: der Verlauf liegt dann nicht mehr auf dem Plan */
  skippedSec?: number;
  /** eingestellte Intensitaet in % des Plans, nach Leistung gewichtet (100 = wie geplant) */
  intensity: number;
  /** aeltere Fahrt: aus Dauer und Intensitaetsfaktor geschaetzt */
  estimated?: true;
}

/** Ab diesem Anteil gilt ein Training als gefahren */
export const DONE_SHARE = 0.8;
/** Unter dieser Intensitaet (% des Plans) wurde ein Training spuerbar reduziert */
export const REDUCED_INTENSITY = 95;

/** Aus den Sekundenwerten der Fahrt: `planT` = Position im Plan, `target` = Zielwatt (null = ohne Ziel). */
export function executionOf(w: Workout, ftp: number, samples: readonly { planT: number; target: number | null }[]): RideExecution | null {
  const pct = workoutPercentSeries(w);
  if (!pct.length || ftp <= 0) return null;
  const seen = new Uint8Array(pct.length);
  let done = 0, end = 0, target = 0, planned = 0;
  for (const s of samples) {
    const i = Math.floor(s.planT);
    if (i < 0 || i >= pct.length || s.target === null || seen[i]) continue;
    seen[i] = 1; done++; end = Math.max(end, i + 1);
    target += s.target; planned += (pct[i]! / 100) * ftp;
  }
  const skippedSec = end - done;
  return { doneSec: done, totalSec: pct.length, ...(skippedSec > 5 ? { skippedSec } : {}), intensity: planned > 0 ? Math.round((target / planned) * 100) : 100 };
}

/** Gespeicherte Ausfuehrung; fuer aeltere Fahrten aus Dauer und Intensitaetsfaktor geschaetzt. null ohne Workout. */
export function rideExecution(r: Pick<RideRecord, "execution" | "workoutId" | "summary">, w: Workout | undefined): RideExecution | null {
  if (r.execution) return r.execution;
  if (!w || r.workoutId !== w.id) return null;
  const totalSec = workoutDuration(w);
  if (!totalSec) return null;
  const IF = workoutInfo(w).intensityFactor;
  const pct = IF > 0 && r.summary.intensityFactor > 0 ? Math.round((r.summary.intensityFactor / IF) * 100) : 100;
  return { doneSec: Math.min(totalSec, Math.round(r.summary.durationSec ?? 0)), totalSec, intensity: Math.max(50, Math.min(150, pct)), estimated: true };
}

/** Wie viel eines geplanten Trainings geschafft ist (0..1): der groessere Anteil aus Dauer und Belastung (TSS). */
export function completedShare(r: Pick<RideRecord, "execution" | "workoutId" | "summary">, w: Workout): number {
  const x = rideExecution(r, w), tss = workoutInfo(w).tss;
  const time = x && x.totalSec ? x.doneSec / x.totalSec : 0;
  return Math.max(0, Math.min(1, Math.max(time, tss > 0 ? r.summary.tss / tss : 0)));
}

const FOCUS_CATEGORY: Record<Exclude<TrainingFocus, "tempo-sweetspot">, RideCategory> = {
  recovery: "recovery", endurance: "endurance", threshold: "threshold", vo2max: "vo2max", anaerobic: "anaerobic", ftptest: "ftptest",
};
/**
 * Art der Fahrt aus dem geplanten Training: nur wenn mindestens 80 % davon gefahren wurden und die Intensitaet stimmt (90–110 %).
 * Trainings ohne benannte Trainingsart (Rennen, Berge, eigene) zaehlen so, wie sie gefahren wurden.
 * Kurze Intervalle (30/15, Over-Unders) erkennt man am Leistungsverlauf allein nicht zuverlaessig – der Plan weiss es.
 */
export function plannedCategory(w: Workout, x: RideExecution, measured: RideCategory): Classification | null {
  if (!x.totalSec || x.doneSec / x.totalSec < DONE_SHARE || x.intensity < 90 || x.intensity > 110) return null;
  const f = trainingFocus(w);
  if (f !== "ftptest" && !namedFocus(w)) return null;
  let category: RideCategory;
  if (f !== "tempo-sweetspot") category = FOCUS_CATEGORY[f];
  else if (measured === "tempo" || measured === "sweetspot") category = measured;
  else {
    let tempo = 0, ss = 0;
    for (const p of workoutPercentSeries(w)) { if (p >= 86) ss++; else if (p >= 76) tempo++; }
    category = ss >= tempo ? "sweetspot" : "tempo";
  }
  return { category, reason: `Training „${w.name}“ gefahren (${Math.round((100 * x.doneSec) / x.totalSec)} %, Intensität ${x.intensity} %)` };
}

const HARD: readonly RideCategory[] = ["threshold", "vo2max", "anaerobic", "ftptest"];
const INTENSE: readonly RideCategory[] = [...HARD, "tempo", "sweetspot"];
/** Ab diesem Anstrengungsempfinden (RPE 1–10) war es hart – egal, was die Watt sagen */
export const HARD_RPE = 9;
type Judged = Pick<RideRecord, "category" | "summary" | "feel">;
/** Harte Einheit: an oder ueber der Schwelle, IF ≥ 0,9 oder als (fast) maximal empfunden */
export const isHardRide = (r: Judged) => r.summary.intensityFactor >= 0.9 || HARD.includes(r.category) || (r.feel?.rpe ?? 0) >= HARD_RPE;
/** Intensive Einheit: hart oder Tempo/Sweet Spot */
export const isIntenseRide = (r: Judged) => isHardRide(r) || INTENSE.includes(r.category);

/** Hoechstens so viele intensive Einheiten in 7 Tagen – der Rest bleibt locker (Seiler 2010) */
export const MAX_INTENSE_PER_WEEK = 2;

const DAY = 86_400_000;
const dayNumber = (t: number) => { const d = new Date(t); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY); };
/** Kalendertage zwischen Fahrt und jetzt: 0 = heute, 1 = gestern */
export const daysAgo = (at: number, now: number) => dayNumber(now) - dayNumber(at);

export interface RecentLoad {
  /** TSS von heute bzw. gestern */
  tssToday: number; tssYesterday: number;
  /** harte Einheit heute bzw. gestern */
  hardToday: boolean; hardYesterday: boolean;
  /** intensive Einheiten der letzten 7 Kalendertage (inkl. heute) */
  intense7: number;
  /** Tage seit der letzten Fahrt (null = noch keine) */
  daysSinceLast: number | null;
}
/** Was steckt in den Beinen? Gerechnet in Kalendertagen. */
export function recentLoad(rides: readonly RideRecord[], now: number): RecentLoad {
  const out: RecentLoad = { tssToday: 0, tssYesterday: 0, hardToday: false, hardYesterday: false, intense7: 0, daysSinceLast: null };
  let last = -Infinity;
  for (const r of rides) {
    if (r.startedAt > now) continue;
    last = Math.max(last, r.startedAt);
    const d = daysAgo(r.startedAt, now);
    if (d > 6) continue;
    if (isIntenseRide(r)) out.intense7++;
    if (d === 0) { out.tssToday += r.summary.tss; out.hardToday ||= isHardRide(r); }
    if (d === 1) { out.tssYesterday += r.summary.tss; out.hardYesterday ||= isHardRide(r); }
  }
  if (last > -Infinity) out.daysSinceLast = (now - last) / DAY;
  return out;
}

/** Uebliche Fahrtdauer in Minuten (Median der letzten 6 Wochen, getrennt nach Werktag/Wochenende, wenn genug Fahrten da sind). null = unbekannt. */
export function usualMinutes(rides: readonly RideRecord[], now: number): number | null {
  const weekend = (t: number) => [0, 6].includes(new Date(t).getDay());
  const recent = rides.filter((r) => r.startedAt <= now && r.startedAt > now - 42 * DAY && (r.summary.durationSec ?? 0) >= 900);
  const same = recent.filter((r) => weekend(r.startedAt) === weekend(now));
  const list = (same.length >= 3 ? same : recent).map((r) => r.summary.durationSec / 60).sort((a, b) => a - b);
  return list.length ? list[Math.floor((list.length - 1) / 2)]! : null;
}
