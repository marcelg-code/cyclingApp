import type { RideRecord } from "./aggregate";
import { workoutInfo } from "./catalog";
import { MAX_INTENSE_PER_WEEK, recentLoad, usualMinutes } from "./effort";
import type { Workout } from "./workout";
import { fmtForm, pmcSeries } from "./pmc";

/**
 * Empfehlung fuer heute: aus Form (TSB), Belastung der letzten Tage und dem, was zuletzt fehlte.
 * Regeln (nachvollziehbar, keine Blackbox), gerechnet in Kalendertagen – die Uhrzeit spielt keine Rolle:
 *  1. lange Pause (> 10 Tage) oder erste Fahrt → locker einsteigen (Grundlage)
 *  2. heute und gestern zusammen > 100 TSS oder stark ermuedet (TSB < −30) → Erholung
 *  3. muede (TSB < −20) oder harte Einheit heute/gestern → Grundlage
 *  4. schon zwei intensive Einheiten (ab Tempo) in 7 Tagen → Grundlage
 *  5. frisch (TSB > 10) → VO2max
 *  6. sonst die Intensitaet, die in den letzten 14 Tagen am wenigsten vorkam (Sweet Spot, Schwelle, VO2max)
 * Die Dauer richtet sich nach der angegebenen Zeit, sonst nach der ueblichen Fahrtdauer; wer wenig trainiert, bekommt keine sehr
 * harten Einheiten. Innerhalb der passenden Trainings wechselt der Vorschlag taeglich (stabil ueber den Tag).
 */
export type SuggestionKind = "recovery" | "endurance" | "tempo-sweetspot" | "threshold" | "vo2max";
export interface Suggestion {
  kind: SuggestionKind; workoutId: string; headline: string; reason: string; tsb: number;
  /** laengste vorgeschlagene Dauer in Minuten */
  maxMin: number;
}
export interface SuggestOptions { /** heute verfuegbare Zeit in Minuten (sonst uebliche Dauer) */ maxMin?: number | null }

const DAY = 86_400_000;
const HEADLINES: Record<SuggestionKind, string> = {
  recovery: "Heute: Erholung", endurance: "Heute: Grundlage", "tempo-sweetspot": "Heute: Sweet Spot", threshold: "Heute: Schwelle", vo2max: "Heute: VO2max",
};
/** Ohne Fahrten: eine Stunde ist ein guter Anfang. Nach langer Pause hoechstens 75 min. */
const FIRST_MIN = 60, COMEBACK_MIN = 75;

/** Laengste sinnvolle Dauer: ein Viertel mehr als ueblich, 45 min bis 3 h */
export function suggestedMaxMinutes(rides: readonly RideRecord[], now: number, comeback = false): number {
  const usual = usualMinutes(rides, now);
  const cap = usual === null ? FIRST_MIN : Math.max(45, Math.min(180, usual * 1.25));
  return Math.round(comeback ? Math.min(cap, COMEBACK_MIN) : cap);
}

export function suggestWorkout(rides: RideRecord[], library: Workout[], now = Date.now(), o: SuggestOptions = {}): Suggestion {
  const real = rides.filter((r) => r.source !== "demo" || rides.every((x) => x.source === "demo"));
  const last = pmcSeries(real, 1, now).at(-1);
  const tsb = last?.tsb ?? 0, ctl = last?.ctl ?? 0;
  const load = recentLoad(real, now), tss2 = load.tssToday + load.tssYesterday;
  const comeback = load.daysSinceLast === null || load.daysSinceLast > 10;

  let kind: SuggestionKind, reason: string;
  if (comeback) { kind = "endurance"; reason = load.daysSinceLast !== null ? "Längere Pause – locker wieder einsteigen und den Rhythmus finden." : "Der beste Start: locker und gleichmäßig, damit du dein Gefühl für die Watt bekommst."; }
  else if (tss2 > 100) {
    kind = "recovery";
    reason = load.tssToday > 0 && load.tssYesterday > 0 ? `Heute und gestern zusammen ${Math.round(tss2)} TSS – jetzt locker, damit die Form wächst.`
      : load.tssToday > 0 ? `Heute schon ${Math.round(tss2)} TSS gefahren – höchstens noch locker ausrollen.` : `Gestern war hart (${Math.round(tss2)} TSS) – heute locker, damit die Form wächst.`;
  }
  else if (tsb < -30) { kind = "recovery"; reason = `Du bist stark ermüdet (Form ${fmtForm(tsb)}) – heute nur locker kurbeln.`; }
  else if (load.hardToday || load.hardYesterday) { kind = "endurance"; reason = `${load.hardToday ? "Heute" : "Gestern"} war eine harte Einheit dran – ruhige Grundlage festigt den Effekt.`; }
  else if (tsb < -20) { kind = "endurance"; reason = `Etwas müde (Form ${fmtForm(tsb)}) – Grundlage statt Intervalle.`; }
  else if (load.intense7 >= MAX_INTENSE_PER_WEEK) { kind = "endurance"; reason = `Schon ${load.intense7} intensive Einheiten in den letzten 7 Tagen – jetzt zählt ruhige Grundlage.`; }
  else if (tsb > 10) { kind = "vo2max"; reason = `Du bist frisch (Form ${fmtForm(tsb)}) – ideal für harte Intervalle.`; }
  else {
    const two = real.filter((r) => r.startedAt > now - 14 * DAY && r.startedAt <= now);
    const count = (cats: string[]) => two.filter((r) => cats.includes(r.category)).length;
    const options: [SuggestionKind, number][] = [["tempo-sweetspot", count(["tempo", "sweetspot"])], ["threshold", count(["threshold", "ftptest"])], ["vo2max", count(["vo2max", "anaerobic"])]];
    options.sort((a, b) => a[1] - b[1]);
    kind = options[0]![0];
    reason = `Gute Form – ${kind === "tempo-sweetspot" ? "Sweet Spot" : kind === "threshold" ? "Schwelle" : "VO2max"} kam in den letzten zwei Wochen am seltensten vor.`;
  }

  const maxMin = o.maxMin && o.maxMin > 0 ? o.maxMin : suggestedMaxMinutes(real, now, comeback);
  const w = pickWorkout(library, kind, maxMin, comeback ? 2 : ctl < 20 ? 3 : ctl < 45 ? 4 : 5, now);
  return { kind, workoutId: w.id, headline: HEADLINES[kind], reason, tsb, maxMin };
}

/** Passendes Training: Art, Dauer und Anstrengung. Passt nichts, wird zuerst die Anstrengung, dann die Dauer gelockert. */
function pickWorkout(library: Workout[], kind: SuggestionKind, maxMin: number, maxChillies: number, now: number): Workout {
  const min = (w: Workout) => workoutInfo(w).durationSec / 60;
  const all = library.filter((w) => w.steps.length > 0 && (w.collections ?? []).includes(kind));
  const short = all.filter((w) => min(w) <= maxMin);
  const easy = short.filter((w) => workoutInfo(w).chillies <= maxChillies);
  const base = easy.length ? easy : short;
  // die Zeit auch nutzen: nichts unter 60 % der Dauer, wenn es Passenderes gibt (Erholung darf kurz sein)
  const filled = kind === "recovery" ? base : base.filter((w) => min(w) >= maxMin * 0.6);
  const pool = filled.length ? filled : base;
  const d = new Date(now), day = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY);
  if (pool.length) return pool[day % pool.length]!;
  if (all.length) return all.reduce((a, b) => (min(b) < min(a) ? b : a));
  return library.find((x) => x.steps.length > 0) ?? library[0]!;
}
