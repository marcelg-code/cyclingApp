import type { RideRecord } from "./aggregate";
import { isRealRide } from "./aggregate";

/**
 * Puls als Berater: Was sagt die Herzfrequenz zur Leistung?
 *  - Entkopplung (Pw:Hr, Friel): Steigt der Puls bei gleicher Leistung ueber die Fahrt? Unter 5 % = aerob stabil.
 *  - Effizienz (EF): Watt je Herzschlag-pro-Minute (NP ÷ Ø HF). Steigt sie ueber Wochen, wird die Grundlage besser.
 *  - Tagesform: EF heute gegen die eigenen vergleichbaren Fahrten der letzten 6 Wochen.
 *  - Herzfrequenzreserve (Karvonen): (HF − Ruhepuls) ÷ (HFmax − Ruhepuls) – beruecksichtigt den eigenen Ruhepuls.
 * Hinweise, keine Diagnosen: Hitze, Koffein, Schlaf und Fluessigkeit veraendern den Puls ebenfalls.
 */
const WARMUP_SEC = 600, MIN_SEC = 1800;
const DAY = 86_400_000;

export interface Decoupling {
  /** Abfall der Effizienz von der ersten zur zweiten Haelfte in % (positiv = Puls driftet nach oben) */
  pct: number;
  /** Ø Watt und Puls je Haelfte */
  first: { watts: number; hr: number }; second: { watts: number; hr: number };
  /** ausgewertete Minuten (ohne 10 min Einfahren) */
  minutes: number;
}
/** null, wenn zu kurz (< 40 min), zu wenig Pulswerte oder die Fahrt nicht gleichmaessig war (Intervalle) – dann sagt die Zahl nichts. */
export function decoupling(power: ArrayLike<number>, hr: ArrayLike<number>, ftp: number): Decoupling | null {
  const from = WARMUP_SEC, n = Math.min(power.length, hr.length), len = n - from;
  if (len < MIN_SEC) return null;
  const mid = from + Math.floor(len / 2);
  const half = (a: number, b: number) => {
    let p = 0, h = 0, k = 0;
    for (let i = a; i < b; i++) if (hr[i]! > 40) { p += power[i]!; h += hr[i]!; k++; }
    return k >= (b - a) * 0.8 ? { watts: p / k, hr: h / k } : null;
  };
  const first = half(from, mid), second = half(mid, n);
  if (!first || !second || first.watts < 40 || second.watts < 40) return null;
  // gleichmaessig? 5-min-Mittel duerfen hoechstens 15 % FTP um den Schnitt schwanken, und nicht ueber 90 % FTP liegen
  const avg = (first.watts + second.watts) / 2;
  if (avg > 0.9 * ftp) return null;
  for (let i = from; i + 300 <= n; i += 300) {
    let s = 0; for (let j = i; j < i + 300; j++) s += power[j]!;
    if (Math.abs(s / 300 - avg) > 0.15 * ftp) return null;
  }
  const ef1 = first.watts / first.hr, ef2 = second.watts / second.hr;
  return { pct: ((ef1 - ef2) / ef1) * 100, first, second, minutes: Math.round(len / 60) };
}
export type DriftLevel = "stable" | "moderate" | "high";
export const driftLevel = (pct: number): DriftLevel => (pct < 5 ? "stable" : pct < 10 ? "moderate" : "high");
export const DRIFT_TEXT: Record<DriftLevel, string> = {
  stable: "Puls und Leistung laufen zusammen – diese Dauer und Intensität verkraftest du aerob gut.",
  moderate: "Der Puls steigt leicht – normal bei langer Dauer oder Wärme. Trinken und etwas weniger Watt halten ihn flacher.",
  high: "Der Puls steigt deutlich bei gleicher Leistung – zu lang oder zu hart für heute, zu warm oder zu wenig getrunken.",
};

/** Effizienz: NP je Schlag pro Minute; null ohne Puls */
export const efficiency = (r: Pick<RideRecord, "summary">): number | null => (r.summary.avgHr && r.summary.avgHr > 60 && r.summary.np > 0 ? r.summary.np / r.summary.avgHr : null);

/** Ruhige, vergleichbare Fahrt: gemessene Leistung, ≥ 30 min, IF unter 0,8 */
const steadyRide = (r: RideRecord) => !r.outdoor?.powerEstimated && r.summary.durationSec >= 1800 && r.summary.intensityFactor > 0.4 && r.summary.intensityFactor < 0.8 && efficiency(r) !== null;

export interface HeartToday { ef: number; usual: number; /** Abweichung in %: negativ = Puls hoeher als ueblich */ pct: number; compared: number }
/** Effizienz dieser Fahrt gegen den Median vergleichbarer Fahrten (aehnliche Intensitaet, gleiche Umgebung, 6 Wochen davor). Ab 3 Fahrten. */
export function heartToday(ride: RideRecord, rides: readonly RideRecord[]): HeartToday | null {
  const ef = efficiency(ride);
  if (ef === null || ride.outdoor?.powerEstimated || ride.summary.durationSec < 1200) return null;
  const outdoor = ride.source === "outdoor";
  const list = rides.filter((r) => r.id !== ride.id && r.startedAt < ride.startedAt && r.startedAt >= ride.startedAt - 42 * DAY && (r.source === "outdoor") === outdoor
    && !r.outdoor?.powerEstimated && r.summary.durationSec >= 1200 && Math.abs(r.summary.intensityFactor - ride.summary.intensityFactor) <= 0.08)
    .map(efficiency).filter((x): x is number => x !== null).sort((a, b) => a - b);
  if (list.length < 3) return null;
  const usual = list.length % 2 ? list[(list.length - 1) / 2]! : (list[list.length / 2 - 1]! + list[list.length / 2]!) / 2;
  return { ef, usual, pct: (ef / usual - 1) * 100, compared: list.length };
}
export function heartTodayText(h: HeartToday): string {
  if (h.pct <= -6) return "Dein Puls war deutlich höher als sonst bei dieser Leistung – Zeichen für Ermüdung, Hitze, wenig Schlaf oder einen beginnenden Infekt. Morgen lieber locker.";
  if (h.pct <= -3) return "Dein Puls war etwas höher als sonst bei dieser Leistung – im Blick behalten.";
  if (h.pct >= 4) return "Weniger Puls als sonst für die gleiche Leistung – ein gutes Zeichen für deine Ausdauer (bei starker Müdigkeit kann der Puls auch gedrückt sein).";
  return "Puls und Leistung passen wie gewohnt zusammen.";
}

export interface EfficiencyPoint { at: number; ef: number; rideId: string }
export interface EfficiencyTrend { points: EfficiencyPoint[]; /** letztes gegen erstes Drittel in % (null bei weniger als 6 Fahrten) */ pct: number | null }
/** Verlauf der Effizienz aus ruhigen Indoor-Fahrten (gleiche Bedingungen). */
export function efficiencyTrend(rides: readonly RideRecord[], now = Date.now(), days = 182): EfficiencyTrend {
  const pool = rides.some(isRealRide) ? rides.filter(isRealRide) : rides; // nur Beispieldaten: damit rechnen
  const points = pool.filter((r) => r.source !== "outdoor" && r.startedAt <= now && r.startedAt >= now - days * DAY && steadyRide(r))
    .map((r) => ({ at: r.startedAt, ef: efficiency(r)!, rideId: r.id })).sort((a, b) => a.at - b.at);
  const k = Math.max(3, Math.floor(points.length / 3));
  const mean = (l: EfficiencyPoint[]) => l.reduce((a, p) => a + p.ef, 0) / l.length;
  return { points, pct: points.length >= 6 ? (mean(points.slice(-k)) / mean(points.slice(0, k)) - 1) * 100 : null };
}

/** Anteil der Herzfrequenzreserve (0..1); null ohne plausiblen Ruhepuls */
export function hrReserve(hr: number, rest: number | undefined, max: number): number | null {
  return rest && rest >= 30 && rest < max - 40 ? Math.max(0, Math.min(1, (hr - rest) / (max - rest))) : null;
}
