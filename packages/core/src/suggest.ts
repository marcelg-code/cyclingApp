import type { RideRecord } from "./aggregate";
import type { Workout } from "./workout";
import { pmcSeries } from "./pmc";

/**
 * Empfehlung fuer heute: aus Form (TSB), Belastung der letzten Tage und dem, was zuletzt fehlte.
 * Regeln (nachvollziehbar, keine Blackbox):
 *  1. lange Pause (> 10 Tage) → locker einsteigen (Grundlage)
 *  2. sehr harter Vortag (> 100 TSS in 24 h) oder stark ermuedet (TSB < −25) → Erholung
 *  3. muede (TSB < −10) oder harte Einheit in den letzten 48 h → Grundlage
 *  4. frisch (TSB > 10) → VO2max
 *  5. sonst die Intensitaet, die in den letzten 14 Tagen am wenigsten vorkam (Sweet Spot, Schwelle, VO2max)
 * Innerhalb einer Gruppe wechselt das Workout taeglich (stabil ueber den Tag).
 */
export type SuggestionKind = "recovery" | "endurance" | "tempo-sweetspot" | "threshold" | "vo2max";
export interface Suggestion { kind: SuggestionKind; workoutId: string; headline: string; reason: string; tsb: number }

const DAY = 86_400_000;
const HEADLINES: Record<SuggestionKind, string> = {
  recovery: "Heute: Erholung", endurance: "Heute: Grundlage", "tempo-sweetspot": "Heute: Sweet Spot", threshold: "Heute: Schwelle", vo2max: "Heute: VO2max",
};

export function suggestWorkout(rides: RideRecord[], library: Workout[], now = Date.now()): Suggestion {
  const real = rides.filter((r) => r.source !== "demo" || rides.every((x) => x.source === "demo"));
  const last = pmcSeries(real, 1, now).at(-1);
  const tsb = last?.tsb ?? 0;
  const recent = (ms: number) => real.filter((r) => r.startedAt > now - ms && r.startedAt <= now);
  const lastRide = real.reduce<number>((m, r) => (r.startedAt <= now ? Math.max(m, r.startedAt) : m), 0);
  const tss24 = recent(DAY).reduce((s, r) => s + r.summary.tss, 0);
  const hard48 = recent(2 * DAY).some((r) => r.summary.intensityFactor >= 0.9 || ["threshold", "vo2max", "anaerobic", "ftptest"].includes(r.category));

  let kind: SuggestionKind, reason: string;
  if (!lastRide || now - lastRide > 10 * DAY) { kind = "endurance"; reason = lastRide ? "Längere Pause – locker wieder einsteigen und den Rhythmus finden." : "Der beste Start: locker und gleichmäßig, damit du dein Gefühl für die Watt bekommst."; }
  else if (tss24 > 100 || tsb < -25) { kind = "recovery"; reason = tss24 > 100 ? `Gestern war hart (${Math.round(tss24)} TSS) – heute locker, damit die Form wächst.` : `Du bist stark ermüdet (Form ${Math.round(tsb)}) – heute nur locker kurbeln.`; }
  else if (tsb < -10 || hard48) { kind = "endurance"; reason = hard48 ? "Nach einer harten Einheit: ruhige Grundlage festigt den Effekt." : `Etwas müde (Form ${Math.round(tsb)}) – Grundlage statt Intervalle.`; }
  else if (tsb > 10) { kind = "vo2max"; reason = `Du bist frisch (Form +${Math.round(tsb)}) – ideal für harte Intervalle.`; }
  else {
    const two = recent(14 * DAY);
    const count = (cats: string[]) => two.filter((r) => cats.includes(r.category)).length;
    const options: [SuggestionKind, number][] = [["tempo-sweetspot", count(["tempo", "sweetspot"])], ["threshold", count(["threshold", "ftptest"])], ["vo2max", count(["vo2max", "anaerobic"])]];
    options.sort((a, b) => a[1] - b[1]);
    kind = options[0]![0];
    reason = `Gute Form – ${kind === "tempo-sweetspot" ? "Sweet Spot" : kind === "threshold" ? "Schwelle" : "VO2max"} kam in den letzten zwei Wochen am seltensten vor.`;
  }
  const pool = library.filter((w) => w.steps.length > 0 && (w.collections ?? []).includes(kind));
  const day = Math.floor(now / DAY);
  const w = pool.length ? pool[day % pool.length]! : library.find((x) => x.steps.length > 0) ?? library[0]!;
  return { kind, workoutId: w.id, headline: HEADLINES[kind], reason, tsb };
}
