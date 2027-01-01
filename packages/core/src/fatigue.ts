import { countsForBests, isRealRide, type RideRecord } from "./aggregate";

/**
 * Leistung in Ermuedung („Durability“): Was geht noch, wenn schon Arbeit in den Beinen steckt?
 * Je Fahrt der beste Wert ueber 1, 5 und 20 min, der erst nach 1.000, 1.500, 2.000 bzw. 2.500 kJ beginnt.
 * Gute Fahrer verlieren hier weniger – das unterscheidet lange Rennen mehr als der frische Bestwert (Maunder et al. 2021).
 */
export const FATIGUE_KJ = [1000, 1500, 2000, 2500] as const;
export const FATIGUE_WINDOWS = [60, 300, 1200] as const;
/** kJ-Stufe → Fenster (s) → Watt */
export type FatigueBests = Record<number, Record<number, number>>;

/** undefined, wenn die Fahrt zu wenig Arbeit hatte */
export function fatigueBests(power: ArrayLike<number>): FatigueBests | undefined {
  const n = power.length, pre = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) pre[i + 1] = pre[i]! + power[i]!;
  const out: FatigueBests = {};
  for (const kj of FATIGUE_KJ) {
    if (pre[n]! < kj * 1000) break;
    let from = 0;
    while (pre[from]! < kj * 1000) from++;
    const row: Record<number, number> = {};
    for (const w of FATIGUE_WINDOWS) {
      let best = 0;
      for (let i = from; i + w <= n; i++) best = Math.max(best, pre[i + w]! - pre[i]!);
      if (best > 0) row[w] = Math.round(best / w);
    }
    if (Object.keys(row).length) out[kj] = row;
  }
  return Object.keys(out).length ? out : undefined;
}

export interface FatigueCell { watts: number; /** Verlust gegen den frischen Wert in % */ loss: number | null; rideId: string; startedAt: number }
export interface FatigueRow { window: number; fresh: { watts: number; rideId: string } | null; after: Partial<Record<number, FatigueCell>> }
/** Bestwerte frisch und nach Vorbelastung aus allen Fahrten der letzten `days` Tage. */
export function fatigueTable(rides: readonly RideRecord[], now = Date.now(), days = 90): FatigueRow[] {
  const list = rides.filter((r) => countsForBests(r) && r.startedAt <= now && r.startedAt >= now - days * 86_400_000);
  return FATIGUE_WINDOWS.map((window) => {
    let fresh: FatigueRow["fresh"] = null;
    const after: FatigueRow["after"] = {};
    for (const r of list) {
      const v = r.summary.bestEfforts[window];
      if (v && (!fresh || v > fresh.watts)) fresh = { watts: v, rideId: r.id };
      for (const kj of FATIGUE_KJ) {
        const w = r.fatigue?.[kj]?.[window];
        if (w && w > (after[kj]?.watts ?? 0)) after[kj] = { watts: w, loss: null, rideId: r.id, startedAt: r.startedAt };
      }
    }
    for (const kj of FATIGUE_KJ) { const c = after[kj]; if (c && fresh) c.loss = Math.max(0, (1 - c.watts / fresh.watts) * 100); }
    return { window, fresh, after };
  });
}
export const fatigueRides = (rides: readonly RideRecord[]) => rides.filter((r) => isRealRide(r) && r.fatigue).length;
