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
  const kC = 1 - Math.exp(-1 / CTL_DAYS), kA = 1 - Math.exp(-1 / ATL_DAYS);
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

export type FormState = "fresh" | "neutral" | "optimal" | "tired" | "overreached";
/** Einordnung der Form (TSB). */
export function formState(tsb: number): FormState {
  if (tsb > 15) return "fresh";
  if (tsb > 5) return "neutral";
  if (tsb > -10) return "optimal";
  if (tsb > -30) return "tired";
  return "overreached";
}
/** Zeitkonstanten (Tage) von Fitness und Ermuedung */
export const CTL_DAYS = 42, ATL_DAYS = 7;

export const FORM_LABELS: Record<FormState, string> = {
  fresh: "Frisch – gut für Tests und Wettkämpfe",
  neutral: "Erholt",
  optimal: "Produktives Training",
  tired: "Ermüdet – Erholung einplanen",
  overreached: "Stark ermüdet – Pause empfohlen",
};
