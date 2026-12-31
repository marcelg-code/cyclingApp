import { LEVEL_LABEL, createPlan, mondayOf, planSummary, sessionDate, type FitnessLevel, type PlanCustom, type SessionKind, type TrainingPlan } from "./plans";
import { GOAL_LABEL, PLAN_TEMPLATES, STYLE_LABEL, type PlanGoal, type PlanStyle, type PlanTemplate } from "./planTemplates";
import type { Workout } from "./workout";

/**
 * Plan-Finder: bewertet alle Vorlagen gegen die Antworten und baut die besten gleich als fertigen, zugeschnittenen Plan.
 * Bewusst ein einfaches Punktesystem (Summe 100), damit jede Empfehlung begruendbar ist.
 */
export interface PlanQuery {
  goal: PlanGoal;
  level: FitnessLevel;
  /** Trainingstage, 0 = Montag */
  days: number[];
  hours: number;
  weekdayMax?: number; weekendMax?: number;
  /** gewuenschte Dauer; mit Event-Datum rechnet der Finder selbst */
  weeks?: number;
  /** YYYY-MM-DD */
  event?: string;
  style?: PlanStyle;
  emphasis?: SessionKind;
}
export interface PlanMatch { template: PlanTemplate; plan: TrainingPlan; score: number; reasons: string[]; cautions: string[]; hoursPerWeek: number }

/** Ziele, die sich als zusaetzlicher Schwerpunkt eignen. */
export const EMPHASIS_KINDS: SessionKind[] = ["sweetspot", "threshold", "vo2", "anaerobic", "climb", "tempo"];

const DAY = 86_400_000;
const parse = (v: string) => { const [y, m, d] = v.split("-").map(Number); return new Date(y!, m! - 1, d!, 12).getTime(); };
/** Kalenderwochen bis einschliesslich der Event-Woche (1 = diese Woche; ≤ 0 = vorbei). */
export const weeksUntil = (event: string, now = Date.now()) => Math.round((parse(mondayOf(parse(event))) - parse(mondayOf(now))) / (7 * DAY)) + 1;

const range = ([a, b]: [number, number]) => `${String(a).replace(".", ",")}–${String(b).replace(".", ",")} h`;
const nearest = (list: number[], v: number) => list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));

export function planForQuery(t: PlanTemplate, q: PlanQuery, o: { lib: Workout[]; ftp: number; id: string; now?: number; startNext?: boolean }): TrainingPlan {
  const now = o.now ?? Date.now();
  const lo = Math.min(...t.weekOptions), hi = Math.max(...t.weekOptions);
  const custom: PlanCustom = { days: [...new Set(q.days)].sort((a, b) => a - b), hours: q.hours,
    ...(q.weekdayMax ? { weekdayMax: q.weekdayMax } : {}), ...(q.weekendMax ? { weekendMax: q.weekendMax } : {}), ...(q.emphasis ? { emphasis: q.emphasis } : {}) };
  const until = q.event ? weeksUntil(q.event, now) : 0;
  if (q.event && until >= 2) {
    // Plan endet in der Event-Woche: zu frueh → er beginnt spaeter, knapp → er wird gekuerzt
    const weeks = Math.min(hi, until);
    const start = sessionDate({ startDate: mondayOf(parse(q.event)) }, -(weeks - 1), 0);
    return createPlan({ id: o.id, template: t, level: q.level, daysPerWeek: q.days.length, weeks, start, ftp: o.ftp, lib: o.lib, now, custom: { ...custom, event: q.event } });
  }
  const weeks = q.weeks ? nearest(t.weekOptions, q.weeks) : Math.max(lo, t.weeks);
  return createPlan({ id: o.id, template: t, level: q.level, daysPerWeek: q.days.length, weeks, start: now + (o.startNext ? 7 * DAY : 0), ftp: o.ftp, lib: o.lib, now, custom });
}

interface FinderOptions { lib: Workout[]; ftp: number; ctl?: number; now?: number; startNext?: boolean }

/** Eine Vorlage gegen die Antworten bewerten und den zugeschnittenen Plan bauen. */
export function matchPlan(t: PlanTemplate, q: PlanQuery, o: FinderOptions): PlanMatch {
  const now = o.now ?? Date.now(), n = new Set(q.days).size;
  const until = q.event ? weeksUntil(q.event, now) : 0;
  const main = t.goal === q.goal, fits = main || !!t.also?.includes(q.goal);
  const reasons: string[] = fits ? [main ? `Hauptziel „${GOAL_LABEL[t.goal]}“` : `Passt auch zu „${GOAL_LABEL[q.goal]}“`] : [], cautions: string[] = [];
  let score = main ? 40 : fits ? 26 : 0;

  if (t.levels.includes(q.level)) { score += 15; reasons.push(`Für ${LEVEL_LABEL[q.level]} geeignet`); }
  else cautions.push(`Eigentlich für ${t.levels.map((l) => LEVEL_LABEL[l]).join(" und ")}`);

  const [lo, hi] = t.hours;
  if (q.hours >= lo && q.hours <= hi) { score += 15 - 4 * Math.abs((q.hours - (lo + hi) / 2) / ((hi - lo) / 2)); reasons.push(`Umfang passt (${range(t.hours)})`); }
  else { score += Math.max(0, 11 - 30 * (q.hours < lo ? 1 - q.hours / lo : q.hours / hi - 1)); cautions.push(`Ausgelegt auf ${range(t.hours)} pro Woche`); }

  if (n >= t.minDays) score += 10;
  else cautions.push(`Besser mit mindestens ${t.minDays} Trainingstagen`);

  const min = Math.min(...t.weekOptions), max = Math.max(...t.weekOptions);
  if (q.event && until >= 2) {
    if (until >= min) { score += until <= max ? 10 : 6; reasons.push(t.taper ? "Spitzt auf dein Datum zu" : "Endet mit einer Zuspitzung auf dein Datum"); if (t.taper) score += 3; }
    else { score += Math.max(0, 6 - 2 * (min - until)); cautions.push(`Nur ${until} statt mindestens ${min} Wochen Zeit`); }
  } else if (q.weeks) {
    const d = Math.abs(nearest(t.weekOptions, q.weeks) - q.weeks);
    score += Math.max(0, 10 - 2 * d);
    if (d > 1) cautions.push(`Dauer weicht ab: ${nearest(t.weekOptions, q.weeks)} statt ${q.weeks} Wochen`);
  } else score += 10;

  if (!q.style) score += 10;
  else if (q.style === t.style) { score += 10; reasons.push(`Stil: ${STYLE_LABEL[t.style]}`); }
  else score += t.style === "mixed" || q.style === "mixed" ? 4 : 0;

  const plan = planForQuery(t, q, { lib: o.lib, ftp: o.ftp, id: "preview", now, startNext: o.startNext });
  const sum = planSummary(plan, o.lib);
  // Einstieg deutlich ueber der gewohnten Belastung (CTL ≈ TSS pro Tag)?
  const first = (plan.weeks.find((w) => !w.partial) ?? plan.weeks[0]!).tss / 7;
  if (o.ctl !== undefined && first > o.ctl * 1.5 + 10) cautions.push("Startet deutlich über deinem bisherigen Pensum – im Zweifel weniger Stunden wählen");
  if (Math.abs(sum.hoursPerWeek - q.hours) > q.hours * 0.2) cautions.push(`Mit deinen Zeitlimits ergeben sich etwa ${sum.hoursPerWeek.toFixed(1).replace(".", ",")} h pro Woche`);
  return { template: t, plan, score: Math.round(Math.min(100, score)), reasons, cautions, hoursPerWeek: sum.hoursPerWeek };
}

/** Passende Plaene, beste zuerst (nur Vorlagen, die das Ziel bedienen). */
export function findPlans(q: PlanQuery, o: FinderOptions & { limit?: number }): PlanMatch[] {
  return PLAN_TEMPLATES.filter((t) => t.goal === q.goal || t.also?.includes(q.goal)).map((t) => matchPlan(t, q, o))
    .sort((a, b) => b.score - a.score || a.cautions.length - b.cautions.length || Number(!!a.template.pro) - Number(!!b.template.pro)).slice(0, o.limit ?? 4);
}
