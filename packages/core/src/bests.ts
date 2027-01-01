import { countsForBests, isRealRide, type RideRecord } from "./aggregate";
import { EFFORT_WINDOWS, LONG_EFFORT_FROM } from "./ride";

const DAY = 86_400_000;

/** Ein Bestwert mit Herkunft (welche Fahrt, wann). */
export interface BestEffort {
  window: number;
  watts: number;
  /** W/kg mit dem Gewicht zum Zeitpunkt der Fahrt */
  wkg: number;
  rideId: string;
  startedAt: number;
}

export type BestTable = Record<number, BestEffort | null>;

/** Fenster fuer die Anzeige: immer 5 s bis 90 min, dazu 120, 150, 180 … min, sofern je so lang mit gemessener Leistung gefahren. */
export function effortWindows(rides: readonly RideRecord[]): number[] {
  const long = new Set<number>();
  for (const r of rides) for (const k in r.summary.bestEfforts) {
    const w = Number(k);
    if (w >= LONG_EFFORT_FROM && r.summary.bestEfforts[w] != null && countsForBests(r)) long.add(w);
  }
  return [...EFFORT_WINDOWS, ...[...long].sort((a, b) => a - b)];
}

/** Bestwerte pro Fenster aus allen zaehlenden Fahrten (`countsForBests`) mit startedAt in [from, to). */
export function bestEffortsInRange(rides: RideRecord[], from: number, to: number, windows: readonly number[] = effortWindows(rides)): BestTable {
  const out: BestTable = {};
  for (const w of windows) out[w] = null;
  for (const r of rides) {
    if (r.startedAt < from || r.startedAt >= to) continue;
    for (const w of windows) {
      const v = r.summary.bestEfforts[w];
      if (v == null || !countsForBests(r)) continue;
      const cur = out[w];
      if (!cur || v > cur.watts) {
        out[w] = { window: w, watts: v, wkg: r.snapshot.weightKg > 0 ? v / r.snapshot.weightKg : 0, rideId: r.id, startedAt: r.startedAt };
      }
    }
  }
  return out;
}

/** Bestwerte der letzten `days` Tage bis `at` (inklusive). */
export const bestEffortsLastDays = (rides: RideRecord[], days: number, at: number, windows?: readonly number[]) =>
  bestEffortsInRange(rides, at - days * DAY, at + 1, windows);

/** Festes Fenster fuer „Stand am …“: der Vergleichswert haengt nur vom Datum ab, nie vom gerade gewaehlten Zeitraum. */
export const COMPARE_DAYS = 90;
export const bestEffortsAsOf = (rides: RideRecord[], at: number, windows?: readonly number[]) => bestEffortsLastDays(rides, COMPARE_DAYS, at, windows);

/** Allzeit-Bestwerte bis `at`. */
export const bestEffortsAllTime = (rides: RideRecord[], at = Number.MAX_SAFE_INTEGER, windows?: readonly number[]) =>
  bestEffortsInRange(rides, -Infinity, at + 1, windows);

/** Ein Bestwert fuer die Handy-Ansicht: Watt, Datum, Fahrt; o = outdoor gefahren. Kein W/kg (verriete das Gewicht). */
export interface StatsBest { w: number; d: string; r: string; o?: true }
/** all = Allzeit; recent = Kandidaten der letzten 90 Tage, neueste zuerst: jeder schlaegt alle neueren. So stimmt der 90-Tage-Wert
 *  auch Tage spaeter noch, wenn alte Kandidaten aus dem Zeitraum fallen. */
export interface StatsBests { sec: number; all: StatsBest; recent: StatsBest[] }
export const STATS_BEST_CANDIDATES = 40;

export function statsBests(all: readonly RideRecord[], now: number, dayKey: (t: number) => string): StatsBests[] {
  const rides = all.filter(isRealRide).sort((a, b) => b.startedAt - a.startedAt);
  const out: StatsBests[] = [];
  for (const sec of effortWindows(rides)) {
    let best: StatsBest | null = null, max = 0;
    const recent: StatsBest[] = [];
    for (const r of rides) {
      const v = countsForBests(r) ? Math.round(r.summary.bestEfforts?.[sec] ?? 0) : 0;
      if (v <= 0) continue;
      const e: StatsBest = { w: v, d: dayKey(r.startedAt), r: r.id, ...(r.source === "outdoor" ? { o: true as const } : {}) };
      if (!best || v > best.w) best = e;
      if (r.startedAt >= now - 90 * DAY && v > max) { max = v; recent.push(e); }
    }
    if (best) out.push({ sec, all: best, recent: recent.slice(-STATS_BEST_CANDIDATES) });
  }
  return out;
}

export interface TrendPoint { at: number; watts: number | null; rideId: string | null }

/**
 * Verlauf eines Bestwerts ueber die Zeit: an jedem Stichtag (woechentlich) der beste Wert
 * der vorangegangenen `lookbackDays` Tage. So sieht man, wie sich die Form entwickelt.
 */
export function bestEffortTrend(rides: RideRecord[], window: number, o: { end: number; weeks: number; lookbackDays: number }): TrendPoint[] {
  const pts: TrendPoint[] = [];
  for (let i = o.weeks - 1; i >= 0; i--) {
    const at = o.end - i * 7 * DAY;
    const b = bestEffortsLastDays(rides, o.lookbackDays, at, [window])[window];
    pts.push({ at, watts: b?.watts ?? null, rideId: b?.rideId ?? null });
  }
  return pts;
}

/** FTP-Schaetzung aus dem 20-min-Bestwert (klassisch 95 %). */
export const ftpFrom20Min = (watts: number) => Math.round(watts * 0.95);

/** Relative Veraenderung (z.B. 0.05 = +5 %). null, wenn ein Wert fehlt. */
export function relChange(now: number | null | undefined, then: number | null | undefined): number | null {
  if (now == null || then == null || then === 0) return null;
  return (now - then) / then;
}
