import { isRealRide, type RideRecord } from "./aggregate";
import { isoWeek } from "./calendar";
import type { PlanWeekTarget } from "./plans";

/**
 * Wochen-Challenges: jede Woche drei Herausforderungen, passend zum eigenen Niveau.
 * Grundlage sind die vier Wochen VOR der Woche – so bleiben die Ziele die ganze Woche gleich.
 *  1. Volumen: Trainingszeit ~5 % ueber dem eigenen Schnitt (auf 15 min gerundet)
 *  2. Konstanz: Anzahl Fahrten (eigener Schnitt, mindestens 2)
 *  3. Spezial (wechselt woechentlich): Zeit in Z4+, Hoehenmeter, eine lange Fahrt, TSS oder zwei verschiedene Trainingsarten
 * Jede vierte Woche ist leichter (80 % des Schnitts) – Ziele, die jede Woche wachsen, liessen keine Erholung zu.
 *
 * Mit Trainingsplan gibt der Plan die Ziele vor: seine Einheiten, sein Umfang und die Schluesseleinheit der Woche
 * (in Entlastungswochen: locker bleiben). Steht der Plan wegen einer Pause still, gibt es keine Challenges.
 */
export type ChallengeMetric = "minutes" | "rides" | "z4min" | "gainM" | "longRideMin" | "tss" | "categories" | "planSessions" | "easyRides";
export interface Challenge {
  id: string;
  metric: ChallengeMetric;
  icon: string;
  title: string;
  target: number;
  unit: string;
  progress: number;
  done: boolean;
}

const DAY = 86_400_000;
/** Montag 00:00 (Ortszeit) der Woche von `at` */
export function weekStartOf(at: number): number {
  const d = new Date(at);
  const day = (d.getDay() + 6) % 7;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - day).getTime();
}

const counts = (r: RideRecord) => isRealRide(r);
const roundTo = (v: number, step: number) => Math.max(step, Math.round(v / step) * step);
/** Woche als Zahl fuer die Rotation (stabil, ohne Zufall) */
const weekNumber = (wk: string) => Number(wk.slice(0, 4)) * 53 + Number(wk.slice(6));

/** Umfang der Planwoche als Ziel: 95 %, auf 5 min abgerundet – ein paar Minuten frueher fertig zaehlt trotzdem */
export const planMinutes = (p: Pick<PlanWeekTarget, "minutes">) => Math.max(5, Math.floor((p.minutes * 0.95) / 5) * 5);
/** Alle geschafft? (Pausenwoche ohne Challenges: nein) */
export const allChallengesDone = (list: readonly Challenge[]) => list.length > 0 && list.every((c) => c.done);

/** Die drei Challenges der Woche, in der `at` liegt, mit Fortschritt aus den Fahrten dieser Woche. */
export function weeklyChallenges(allRides: RideRecord[], at = Date.now(), plan: PlanWeekTarget | null = null): Challenge[] {
  if (plan?.paused) return [];
  const rides = allRides.some(counts) ? allRides.filter(counts) : allRides; // nur Beispieldaten: damit rechnen
  const ws = weekStartOf(at), we = ws + 7 * DAY;
  const wk = isoWeek(at);
  const base = rides.filter((r) => r.startedAt >= ws - 28 * DAY && r.startedAt < ws);
  const week = rides.filter((r) => r.startedAt >= ws && r.startedAt < we && r.startedAt <= at);
  const avgMin = base.reduce((s, r) => s + r.summary.durationSec / 60, 0) / 4;
  const avgRides = base.length / 4;
  const avgTss = base.reduce((s, r) => s + r.summary.tss, 0) / 4;

  const sum = (f: (r: RideRecord) => number) => week.reduce((s, r) => s + f(r), 0);
  const z4 = (r: RideRecord) => (r.summary.powerZoneSec ?? []).slice(3).reduce((a, b) => a + b, 0) / 60;
  const mk = (metric: ChallengeMetric, icon: string, title: string, target: number, unit: string, progress: number): Challenge =>
    ({ id: `${wk}:${metric}`, metric, icon, title, target, unit, progress, done: progress >= target });

  const maxMin = Math.max(0, ...week.map((r) => r.summary.durationSec / 60));
  if (plan && plan.sessions > 0) {
    const min = planMinutes(plan), easyRides = week.filter((r) => r.summary.intensityFactor < 0.76).length;
    const long = Math.max(10, Math.floor((plan.longestMin * 0.95) / 5) * 5);
    return [
      mk("planSessions", "🗓️", plan.sessions === 1 ? "Die Plan-Einheit der Woche" : plan.sessions === 2 ? "Beide Plan-Einheiten" : `Alle ${plan.sessions} Plan-Einheiten`, plan.sessions, "Einheiten", plan.done),
      mk("minutes", "⏱️", `${min} Minuten laut Plan`, min, "min", sum((r) => r.summary.durationSec / 60)),
      plan.focus !== "build" && plan.easy > 0
        ? mk("easyRides", "🌿", plan.easy === 1 ? "Eine Fahrt wirklich locker" : `${plan.easy} Fahrten wirklich locker`, plan.easy, "Fahrten", easyRides)
        : mk("longRideMin", "🛣️", `Die längste Einheit: über ${long} min`, long, "min", maxMin),
    ];
  }
  const easyWeek = Math.floor(weekNumber(wk)) % 4 === 3, grow = easyWeek ? 0.8 : 1.05;
  const minutes = roundTo(Math.max(60, avgMin * grow), 15);
  const nRides = Math.max(2, Math.min(7, Math.round(avgRides) || 2));
  const list = [
    mk("minutes", "⏱️", `${minutes} Minuten trainieren`, minutes, "min", sum((r) => r.summary.durationSec / 60)),
    mk("rides", "📅", `${nRides} Fahrten`, nRides, "Fahrten", week.length),
  ];
  const specials: (() => Challenge)[] = [
    () => { const t = roundTo(Math.max(15, (base.reduce((s, r) => s + z4(r), 0) / 4) * grow), 5); return mk("z4min", "🔥", `${t} min in Z4 oder höher`, t, "min", sum(z4)); },
    () => { const t = roundTo(Math.max(300, (base.reduce((s, r) => s + (r.summary.elevation?.gainM ?? 0), 0) / 4) * grow), 50); return mk("gainM", "⛰️", `${t} Höhenmeter`, t, "Hm", sum((r) => r.summary.elevation?.gainM ?? 0)); },
    () => { const t = roundTo(Math.max(75, Math.max(0, ...base.map((r) => r.summary.durationSec / 60)) * 0.9), 15); return mk("longRideMin", "🛣️", `Eine Fahrt über ${t} Minuten`, t, "min", maxMin); },
    () => { const t = roundTo(Math.max(150, avgTss * grow), 25); return mk("tss", "📈", `${t} TSS Trainingsbelastung`, t, "TSS", sum((r) => r.summary.tss)); },
    () => mk("categories", "🎨", "Zwei verschiedene Trainingsarten", 2, "Arten", new Set(week.map((r) => r.category)).size),
  ];
  list.push(specials[weekNumber(wk) % specials.length]!());
  return list;
}

/** Wurden in der Woche von `at` alle drei Challenges geschafft – und wenn ja, mit welcher Fahrt? */
export function challengeWeekCompletedBy(rides: RideRecord[], ws: number, plan: (at: number) => PlanWeekTarget | null = () => null): RideRecord | null {
  const we = ws + 7 * DAY;
  const week = rides.filter((r) => r.startedAt >= ws && r.startedAt < we).sort((a, b) => a.startedAt - b.startedAt);
  for (const r of week) if (allChallengesDone(weeklyChallenges(rides, r.startedAt, plan(r.startedAt)))) return r;
  return null;
}
