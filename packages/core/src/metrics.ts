import { powerZone } from "./zones";

/** Normalized Power: 30-s gleitender Mittelwert, 4. Potenz, Wurzel. Annahme 1 Hz. */
export function normalizedPower(power: ArrayLike<number>): number {
  const n = power.length;
  if (n < 30) return n ? mean(power) : 0;
  let sum = 0;
  for (let i = 0; i < 30; i++) sum += power[i]!;
  let acc = Math.pow(sum / 30, 4);
  let count = 1;
  for (let i = 30; i < n; i++) {
    sum += power[i]! - power[i - 30]!;
    acc += Math.pow(sum / 30, 4);
    count++;
  }
  return Math.pow(acc / count, 0.25);
}

export const intensityFactor = (np: number, ftp: number) => (ftp > 0 ? np / ftp : 0);

export function tss(durationSec: number, np: number, ftp: number): number {
  if (ftp <= 0) return 0;
  const IF = np / ftp;
  return (durationSec * np * IF) / (ftp * 3600) * 100;
}

/** Sekunden pro Leistungszone (Index 0 = Z1). */
export function timeInPowerZones(power: ArrayLike<number>, ftp: number): number[] {
  const out = [0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < power.length; i++) out[powerZone(power[i]!, ftp) - 1]! += 1;
  return out;
}

/** Mean-Max-Power fuer gegebene Fenster (Sekunden). null, wenn Fahrt kuerzer. */
export function meanMaxPower(power: ArrayLike<number>, windows: number[]): Record<number, number | null> {
  const prefix = new Float64Array(power.length + 1);
  for (let i = 0; i < power.length; i++) prefix[i + 1] = prefix[i]! + power[i]!;
  const res: Record<number, number | null> = {};
  for (const w of windows) {
    if (w > power.length) { res[w] = null; continue; }
    let best = 0;
    for (let i = w; i <= power.length; i++) best = Math.max(best, prefix[i]! - prefix[i - w]!);
    res[w] = best / w;
  }
  return res;
}

export function mean(a: ArrayLike<number>): number {
  if (!a.length) return 0;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]!;
  return s / a.length;
}
