import type { RideRecord } from "./aggregate";
import { workoutInfo, workoutPercentSeries } from "./catalog";
import { DIGEST_PROFILE_POINTS, DIGEST_WEEKS_AHEAD, addDays, ymdOf, type DigestSession, type PlanDigest } from "./planAgenda";
import { planStatus, type TrainingPlan } from "./plans";
import { templateById } from "./planTemplates";
import type { Workout } from "./workout";

/** Verlauf eines Trainings auf wenige Punkte verdichtet (Mittel je Abschnitt, % FTP) */
export function workoutSketch(w: Workout, points = DIGEST_PROFILE_POINTS): number[] {
  const s = workoutPercentSeries(w), n = Math.min(points, s.length);
  return Array.from({ length: n }, (_, i) => {
    const a = Math.floor((i * s.length) / n), b = Math.max(a + 1, Math.floor(((i + 1) * s.length) / n));
    let sum = 0; for (let j = a; j < b; j++) sum += s[j]!;
    return Math.round(sum / (b - a));
  });
}

/**
 * Auszug aus dem Trainingsplan: laufende Woche (dazu gestern) und die naechsten Wochen.
 * Nur Name, Art, Datum, Dauer, TSS, Verlauf in % FTP und Status – keine Watt, keine FTP, kein Zuschnitt, keine Fahrt-IDs.
 */
export function planDigest(plan: TrainingPlan, rides: RideRecord[], lib: Workout[], now = Date.now()): PlanDigest | null {
  const t = templateById(plan.templateId);
  if (!t || !plan.weeks.length) return null;
  const today = ymdOf(now), last = addDays(plan.startDate, plan.weeks.length * 7 - 1);
  const wd = (new Date(now).getDay() + 6) % 7;
  const monday = addDays(today, -wd), from = wd === 0 ? addDays(today, -1) : monday;
  const base = plan.startDate > monday ? plan.startDate : monday;
  const horizon = addDays(base, (DIGEST_WEEKS_AHEAD + 1) * 7 - 1), upTo = horizon < last ? horizon : last;
  const byId = new Map(lib.map((w) => [w.id, w]));
  const sessions: DigestSession[] = [];
  for (const s of planStatus(plan, rides, lib, now)) {
    const d = ymdOf(s.date), w = byId.get(s.session.workoutId);
    if (d < from || d > upTo || !w) continue;
    const info = workoutInfo(w);
    sessions.push({ d, k: s.session.kind, n: w.name, min: Math.round(info.durationSec / 60), tss: Math.round(info.tss), s: s.state === "today" || s.state === "planned" ? "open" : s.state, p: workoutSketch(w) });
  }
  return { name: t.name, icon: t.icon, start: plan.startDate, focus: plan.weeks.map((w) => w.focus), upTo, sessions };
}
