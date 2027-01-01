import { ATL_DAYS, CTL_DAYS, pmcWeight } from "./pmc";
import type { StatsDay } from "./personalStats";

/**
 * Auswertungen aus den Tagessummen der persoenlichen Statistik (Web-Ansicht am Handy):
 * Fitness/Ermuedung/Form wie `pmcSeries` der App und die Wochenuebersicht mit Zonen.
 * Rechnet nur mit Datums-Texten (JJJJ-MM-TT) – unabhaengig von Zeitzone und Sommerzeit.
 */

const DAY = 86_400_000;
const toUtc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const fromUtc = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Datum ± n Tage */
export const addDays = (d: string, n: number) => fromUtc(toUtc(d) + n * DAY);
/** Montag der Woche zum Datum */
export const mondayOf = (d: string) => addDays(d, -((new Date(toUtc(d)).getUTCDay() + 6) % 7));

export interface DayPmc { d: string; tss: number; ctl: number; atl: number; tsb: number }

/** CTL/ATL/TSB je Tag bis `end` (inklusive), mit 120 Tagen Vorlauf – dieselbe Rechnung wie `pmcSeries`. */
export function pmcFromDays(days: StatsDay[], n: number, end: string): DayPmc[] {
  const warmup = 120;
  const first = addDays(end, -(n + warmup - 1));
  const tssBy = new Map<string, number>();
  for (const s of days) if (s.d >= first && s.d <= end && s.tss) tssBy.set(s.d, (tssBy.get(s.d) ?? 0) + s.tss);
  const kC = pmcWeight(CTL_DAYS), kA = pmcWeight(ATL_DAYS);
  let ctl = 0, atl = 0;
  const out: DayPmc[] = [];
  let t = toUtc(first);
  for (let i = 0; i < n + warmup; i++, t += DAY) {
    const d = fromUtc(t);
    const tss = tssBy.get(d) ?? 0;
    const tsb = ctl - atl;
    ctl += (tss - ctl) * kC;
    atl += (tss - atl) * kA;
    if (i >= warmup) out.push({ d, tss, ctl, atl, tsb });
  }
  return out;
}

export interface WeekDay { d: string; sec: number; tss: number; km: number; z: number[]; future: boolean }
export interface WeekSummary { from: string; days: WeekDay[]; sec: number; tss: number; km: number; z: number[]; /** Sekunden je HF-Zone der Woche (alles 0 = keine HF) */ hz: number[] }

const zero7 = () => [0, 0, 0, 0, 0, 0, 0];

/** Woche (Mo–So) um `today`: Zeit, TSS, km und Zeit je Leistungszone pro Tag und gesamt, dazu Zeit je HF-Zone. */
export function weekSummary(days: StatsDay[], today: string, weekOffset = 0): WeekSummary {
  const from = addDays(mondayOf(today), weekOffset * 7);
  const list: WeekDay[] = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(from, i);
    return { d, sec: 0, tss: 0, km: 0, z: zero7(), future: d > today };
  });
  const hz = [0, 0, 0, 0, 0];
  const idx = new Map(list.map((w, i) => [w.d, i]));
  for (const s of days) {
    const i = idx.get(s.d);
    if (i === undefined) continue;
    const w = list[i]!;
    w.sec += s.sec; w.tss += s.tss ?? 0; w.km += s.km;
    s.z?.forEach((v, j) => { if (j < 7) w.z[j]! += v; });
    s.hz?.forEach((v, j) => { if (j < 5) hz[j]! += v; });
  }
  const sum: WeekSummary = { from, days: list, sec: 0, tss: 0, km: 0, z: zero7(), hz };
  for (const w of list) { sum.sec += w.sec; sum.tss += w.tss; sum.km += w.km; w.z.forEach((v, j) => (sum.z[j]! += v)); }
  sum.km = Math.round(sum.km * 10) / 10;
  return sum;
}
