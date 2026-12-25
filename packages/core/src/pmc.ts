import type { RideRecord } from "./aggregate";

const DAY = 86_400_000;

export interface PmcPoint {
  /** Tagesbeginn (lokal), ms */
  day: number;
  tss: number;
  /** Fitness: exponentiell gewichtetes Mittel der Tages-TSS, Zeitkonstante 42 Tage */
  ctl: number;
  /** Ermuedung: Zeitkonstante 7 Tage */
  atl: number;
  /** Form = CTL − ATL des Vortags (wie im Performance Management Chart ueblich) */
  tsb: number;
}

const startOfDay = (t: number) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };

/**
 * Performance Management Chart: CTL/ATL/TSB pro Tag. Vorlauf von 120 Tagen, damit die Werte zu Beginn
 * des Anzeigezeitraums bereits eingeschwungen sind.
 */
export function pmcSeries(rides: RideRecord[], days: number, end = Date.now()): PmcPoint[] {
  const lastDay = startOfDay(end);
  const warmup = 120;
  const first = lastDay - (days + warmup - 1) * DAY;
  const tssByDay = new Map<number, number>();
  for (const r of rides) {
    if (r.startedAt < first || r.startedAt > end) continue;
    const d = startOfDay(r.startedAt);
    tssByDay.set(d, (tssByDay.get(d) ?? 0) + r.summary.tss);
  }
  const kC = pmcWeight(CTL_DAYS), kA = pmcWeight(ATL_DAYS);
  let ctl = 0, atl = 0;
  const out: PmcPoint[] = [];
  for (let i = 0; i < days + warmup; i++) {
    const day = startOfDay(first + i * DAY + DAY / 2); // robust gegen Sommerzeit
    const tss = tssByDay.get(day) ?? 0;
    const tsb = ctl - atl;
    ctl += (tss - ctl) * kC;
    atl += (tss - atl) * kA;
    if (i >= warmup) out.push({ day, tss, ctl, atl, tsb });
  }
  return out;
}

export type FormState = "transition" | "fresh" | "neutral" | "optimal" | "overreached";
/**
 * Einordnung der Form (TSB) nach Friel (TrainingPeaks, „Applying the Numbers, Part 3: TSB“), wie auch intervals.icu:
 * > +25 Uebergang (zu wenig Reiz), +5…+25 frisch, −10…+5 neutral (Graubereich), −30…−10 produktiv, < −30 hohes Risiko.
 */
export function formState(tsb: number): FormState {
  if (tsb > 25) return "transition";
  if (tsb > 5) return "fresh";
  if (tsb >= -10) return "neutral";
  if (tsb >= -30) return "optimal";
  return "overreached";
}
/** Zeitkonstanten (Tage) von Fitness und Ermuedung */
export const CTL_DAYS = 42, ATL_DAYS = 7;
/**
 * Gewicht des heutigen TSS: 1/τ – so dokumentiert TrainingPeaks die Rechnung
 * (CTL heute = CTL gestern + (TSS heute − CTL gestern) · 1/τ). Damit stimmen die Werte mit TrainingPeaks/WKO ueberein.
 */
export const pmcWeight = (tauDays: number) => 1 / tauDays;

export const FORM_LABELS: Record<FormState, string> = {
  transition: "Sehr frisch – zu wenig Reiz, Fitness sinkt",
  fresh: "Frisch – gut für Tests und Wettkämpfe",
  neutral: "Neutral – Fitness wird gehalten",
  optimal: "Produktives Training",
  overreached: "Hohes Risiko – Erholung einplanen",
};

/** Fitness, Ermuedung und Form auf eine Nachkommastelle (die Zehntel sind bei der Form durchaus relevant) */
export const roundPmc = (v: number) => Math.round(v * 10) / 10 + 0; // + 0: kein −0
const nf1 = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** Fitness/Ermuedung als Text, z. B. „45,3“ */
export const fmtPmc = (v: number) => nf1.format(roundPmc(v));
/** Form mit Vorzeichen (echtes Minus), z. B. „+3,4“, „−12,0“, „0,0“ */
export function fmtForm(v: number): string {
  const r = roundPmc(v);
  return r > 0 ? `+${nf1.format(r)}` : r < 0 ? `−${nf1.format(-r)}` : nf1.format(0);
}
