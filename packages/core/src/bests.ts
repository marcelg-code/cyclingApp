import { countsForBests, type RideRecord } from "./aggregate";
import { EFFORT_WINDOWS } from "./ride";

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

/** Bestwerte pro Fenster aus allen Indoor-Fahrten (`countsForBests`) mit startedAt in [from, to). */
export function bestEffortsInRange(rides: RideRecord[], from: number, to: number, windows: readonly number[] = EFFORT_WINDOWS): BestTable {
  const out: BestTable = {};
  for (const w of windows) out[w] = null;
  for (const r of rides) {
    if (r.startedAt < from || r.startedAt >= to || !countsForBests(r)) continue;
    for (const w of windows) {
      const v = r.summary.bestEfforts[w];
      if (v == null) continue;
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

/** Allzeit-Bestwerte bis `at`. */
export const bestEffortsAllTime = (rides: RideRecord[], at = Number.MAX_SAFE_INTEGER, windows?: readonly number[]) =>
  bestEffortsInRange(rides, -Infinity, at + 1, windows);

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
