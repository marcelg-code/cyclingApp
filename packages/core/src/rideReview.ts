import type { RideRecord } from "./aggregate";
import { bestEffortsInRange, bestEffortsLastDays } from "./bests";
import { countsForBests } from "./aggregate";
import { meanMaxPower } from "./metrics";
import { formState, pmcSeries, type FormState } from "./pmc";

/**
 * Rueckblick nach der Fahrt: FTP-Test auswerten, Plan gegen Ist, Highlights und Form morgen.
 * Alles rein rechnerisch aus der gespeicherten Fahrt (1 Hz) und den bisherigen Fahrten.
 */

const DAY = 86_400_000;

/** Auswertung der eingebauten FTP-Tests (Faktoren wie in den Beschreibungen der Tests) */
export const FTP_TEST_PROTOCOLS: Record<string, { label: string; windowSec: number; factor: number; basis: string; twoBlocks?: boolean }> = {
  "ftp-ramp": { label: "Rampentest", windowSec: 60, factor: 0.75, basis: "beste Minute" },
  "ftp-20": { label: "20-min-Test", windowSec: 1200, factor: 0.95, basis: "beste 20 min" },
  "ftp-2x8": { label: "2 × 8-min-Test", windowSec: 480, factor: 0.9, basis: "Ø der zwei 8-min-Blöcke", twoBlocks: true },
};

export interface FtpTestResult {
  protocol: string; label: string; basis: string;
  /** Grundlage in Watt (z. B. beste Minute) */
  basisW: number; factor: number;
  /** neue FTP (gerundet) */
  ftp: number;
  /** FTP vor dem Test (0 = keine) */
  previous: number;
  deltaW: number; deltaPct: number | null;
}

/** Bestes Mittel zweier sich nicht ueberlappender Fenster der Laenge w (null, wenn die Fahrt zu kurz ist). */
export function bestTwoWindows(power: ArrayLike<number>, w: number): [number, number] | null {
  const n = power.length;
  if (w <= 0 || n < 2 * w) return null;
  const pre = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) pre[i + 1] = pre[i]! + power[i]!;
  const avg = (i: number) => (pre[i + w]! - pre[i]!) / w; // Fenster ab i
  const m = n - w + 1;
  // bestes Fenster bis einschliesslich i (links) bzw. ab i (rechts)
  const left = new Float64Array(m), right = new Float64Array(m);
  for (let i = 0; i < m; i++) left[i] = Math.max(i ? left[i - 1]! : -Infinity, avg(i));
  for (let i = m - 1; i >= 0; i--) right[i] = Math.max(i < m - 1 ? right[i + 1]! : -Infinity, avg(i));
  let best: [number, number] | null = null;
  for (let i = 0; i + w < m; i++) {
    const a = left[i]!, b = right[i + w]!;
    if (!best || a + b > best[0] + best[1]) best = [a, b];
  }
  return best;
}

/**
 * FTP aus einem gefahrenen FTP-Test (nur eingebaute Tests). null, wenn kein Test, zu kurz gefahren oder unplausibel
 * (unter 50 W, ueber 700 W oder mehr als ±50 % neben der bisherigen FTP – dann eher Messfehler als Formsprung).
 */
export function ftpTestResult(workoutId: string | undefined, power: ArrayLike<number>, previous: number): FtpTestResult | null {
  const p = workoutId ? FTP_TEST_PROTOCOLS[workoutId] : undefined;
  if (!p) return null;
  let basisW: number | null;
  if (p.twoBlocks) { const two = bestTwoWindows(power, p.windowSec); basisW = two ? (two[0] + two[1]) / 2 : null; }
  else basisW = meanMaxPower(power, [p.windowSec])[p.windowSec] ?? null;
  if (!basisW) return null;
  // Rampentest: erst nach ein paar Stufen aussagekraeftig (Einfahren 5 min + 5 Stufen)
  if (workoutId === "ftp-ramp" && power.length < 600) return null;
  const ftp = Math.round(basisW * p.factor);
  if (ftp < 50 || ftp > 700) return null;
  if (previous > 0 && (ftp < previous * 0.5 || ftp > previous * 1.5)) return null;
  return { protocol: workoutId!, label: p.label, basis: p.basis, basisW: Math.round(basisW), factor: p.factor, ftp, previous,
    deltaW: previous > 0 ? ftp - previous : 0, deltaPct: previous > 0 ? (ftp - previous) / previous : null };
}

export interface PhaseStats { sec: number; avgPower: number; avgTarget: number; /** Ist / Ziel */ ratio: number }
/** Plan gegen Ist: Belastungen (Ziel ≥ 85 % FTP) und der Rest, je Ø Leistung gegen Ø Ziel. Ohne Ziel: null. */
export function planVsActual(power: ArrayLike<number>, target: ArrayLike<number | null>, ftp: number): { work: PhaseStats | null; easy: PhaseStats | null } | null {
  const acc = { work: { n: 0, p: 0, t: 0 }, easy: { n: 0, p: 0, t: 0 } };
  for (let i = 0; i < power.length; i++) {
    const t = target[i];
    if (t == null || t <= 0) continue;
    const a = t >= 0.85 * ftp ? acc.work : acc.easy;
    a.n++; a.p += power[i]!; a.t += t;
  }
  if (!acc.work.n && !acc.easy.n) return null;
  const out = (a: { n: number; p: number; t: number }): PhaseStats | null => (a.n ? { sec: a.n, avgPower: a.p / a.n, avgTarget: a.t / a.n, ratio: a.p / a.t } : null);
  return { work: out(acc.work), easy: out(acc.easy) };
}

export interface Highlight {
  icon: string; text: string; kind: "pr" | "best90" | "volume" | "precision";
  /** Bei Bestwerten: Zeitfenster (z. B. "5 min"), Watt und Steigerung gegenueber dem bisherigen Wert (0 = erster Wert). */
  effort?: { label: string; watts: number; gain: number };
}
const HIGHLIGHT_WINDOWS = [5, 60, 300, 1200, 3600];
const winLabel = (s: number) => (s < 60 ? `${s} s` : `${s / 60} min`);

/**
 * Highlights dieser Fahrt: neue Bestwerte (Allzeit, sonst 90 Tage, je mindestens +1 W), meiste TSS bzw. laengste Fahrt seit 30 Tagen
 * (bei mindestens 3 Fahrten im Zeitraum) und praezises Fahren (≥ 90 % im Zielkorridor, ab 10 min). Hoechstens 5, wichtigste zuerst.
 */
export function rideHighlights(ride: RideRecord, rides: readonly RideRecord[]): Highlight[] {
  const others = rides.filter((r) => r.id !== ride.id);
  const out: Highlight[] = [];
  if (countsForBests(ride)) {
    const all = bestEffortsInRange(others, -Infinity, ride.startedAt, HIGHLIGHT_WINDOWS);
    const d90 = bestEffortsLastDays(others, 90, ride.startedAt, HIGHLIGHT_WINDOWS);
    for (const w of HIGHLIGHT_WINDOWS) {
      const v = ride.summary.bestEfforts[w];
      if (v == null) continue;
      const a = all[w]?.watts ?? 0, b = d90[w]?.watts ?? 0;
      const effort = (prev: number) => ({ label: winLabel(w), watts: Math.round(v), gain: prev ? Math.round(v - prev) : 0 });
      if (Math.round(v) >= Math.round(a) + 1) out.push({ icon: "🏆", kind: "pr", effort: effort(a), text: a ? `Neuer Bestwert ${winLabel(w)}: ${Math.round(v)} W (+${Math.round(v - a)} W)` : `Erster Bestwert ${winLabel(w)}: ${Math.round(v)} W` });
      else if (b && Math.round(v) >= Math.round(b) + 1) out.push({ icon: "📈", kind: "best90", effort: effort(b), text: `Beste ${winLabel(w)} seit 90 Tagen: ${Math.round(v)} W` });
    }
  }
  const month = others.filter((r) => r.startedAt < ride.startedAt && r.startedAt >= ride.startedAt - 30 * DAY && r.source !== "demo");
  if (month.length >= 3) {
    if (ride.summary.tss > Math.max(...month.map((r) => r.summary.tss))) out.push({ icon: "🔥", kind: "volume", text: `Meiste Belastung seit 30 Tagen: TSS ${Math.round(ride.summary.tss)}` });
    if (ride.summary.durationSec > Math.max(...month.map((r) => r.summary.durationSec))) out.push({ icon: "⏱", kind: "volume", text: "Längste Fahrt seit 30 Tagen" });
  }
  if (ride.compliance !== null && ride.compliance >= 0.9 && ride.summary.durationSec >= 600) out.push({ icon: "🎯", kind: "precision", text: `Präzise gefahren: ${Math.round(ride.compliance * 100)} % im Zielkorridor` });
  const order = { pr: 0, best90: 1, volume: 2, precision: 3 };
  return out.sort((a, b) => order[a.kind] - order[b.kind]).slice(0, 5);
}

export interface FormOutlook {
  /** Form (TSB) heute frueh, vor der Fahrt */ before: number;
  /** Form morgen frueh, nach der Fahrt */ tomorrow: number; state: FormState;
  /** Fitness (CTL) durch diese Fahrt */ ctlGain: number;
}
/** Form morgen: Performance Management Chart mit und ohne diese Fahrt. */
export function formOutlook(ride: RideRecord, rides: readonly RideRecord[]): FormOutlook {
  const all = rides.some((r) => r.id === ride.id) ? [...rides] : [...rides, ride];
  const end = ride.startedAt + DAY;
  const withRide = pmcSeries(all, 2, end), without = pmcSeries(all.filter((r) => r.id !== ride.id), 2, end);
  const today = withRide[0]!, tomorrow = withRide[1]!;
  return { before: today.tsb, tomorrow: tomorrow.tsb, state: formState(tomorrow.tsb), ctlGain: today.ctl - without[0]!.ctl };
}
