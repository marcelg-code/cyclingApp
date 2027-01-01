import { rollingMean, type RideSummary } from "./ride";

export type RideCategory =
  | "recovery" | "endurance" | "tempo" | "sweetspot" | "threshold" | "vo2max" | "anaerobic" | "ftptest" | "mixed";

export const RIDE_CATEGORIES: RideCategory[] =
  ["recovery", "endurance", "tempo", "sweetspot", "threshold", "vo2max", "anaerobic", "ftptest", "mixed"];

export const CATEGORY_LABELS: Record<RideCategory, string> = {
  recovery: "Erholung", endurance: "Grundlage", tempo: "Tempo", sweetspot: "Sweet Spot",
  threshold: "Schwelle", vo2max: "VO2max", anaerobic: "Anaerob/Sprint", ftptest: "FTP-Test", mixed: "Gemischt",
};

export interface Effort { start: number; durationSec: number; avgPct: number }

/**
 * Findet zusammenhaengende Belastungen, in denen die geglaettete Leistung im Band [lo, hi) (Anteil FTP) liegt.
 * Luecken bis `gap` Sekunden werden ueberbrueckt.
 */
export function detectEfforts(
  power: ArrayLike<number>, ftp: number,
  opts: { lo: number; hi?: number; smooth?: number; minSec: number; maxSec?: number; gap?: number },
): Effort[] {
  const sm = rollingMean(power, opts.smooth ?? 30);
  const hi = opts.hi ?? Infinity;
  const gap = opts.gap ?? 10;
  const inBand = (i: number) => { const r = sm[i]! / ftp; return r >= opts.lo && r < hi; };
  const out: Effort[] = [];
  let start = -1, last = -1;
  const close = () => {
    if (start < 0) return;
    const d = last - start + 1;
    if (d >= opts.minSec && d <= (opts.maxSec ?? Infinity)) {
      let s = 0;
      for (let i = start; i <= last; i++) s += power[i]!;
      out.push({ start, durationSec: d, avgPct: s / d / ftp });
    }
    start = -1;
  };
  for (let i = 0; i < power.length; i++) {
    if (inBand(i)) {
      if (start >= 0 && i - last - 1 > gap) close();
      if (start < 0) start = i;
      last = i;
    }
  }
  close();
  return out;
}

const total = (e: Effort[]) => e.reduce((a, x) => a + x.durationSec, 0);

export interface Classification { category: RideCategory; reason: string }

/** Regelbasierte Einordnung einer Fahrt. Reihenfolge = Prioritaet. */
export function classifyRide(power: ArrayLike<number>, summary: RideSummary, ftp: number, tags: string[] = []): Classification {
  const min = (s: number) => Math.round(s / 60);
  const best20 = summary.bestEfforts[1200] ?? null;

  if (tags.includes("ftptest")) return { category: "ftptest", reason: "Als FTP-Test gefahren" };
  if (best20 !== null && best20 >= ftp * 1.03) {
    return { category: "ftptest", reason: `20-min-Bestwert ${Math.round(best20)} W liegt über der FTP (${ftp} W)` };
  }

  // Jede Belastung muss auch zur Laenge der Fahrt passen: Ein paar Kuppen in 2 h Ausdauer machen daraus kein Sprinttraining.
  const dur = Math.max(1, summary.durationSec);
  const enough = (sec: number, minSec: number, share: number) => sec >= minSec && sec >= dur * share;
  const IF = summary.intensityFactor, zs = summary.powerZoneSec;

  const vo2 = detectEfforts(power, ftp, { lo: 1.06, hi: 1.5, minSec: 90, maxSec: 540 });
  if (enough(total(vo2), 480, 0.08)) return { category: "vo2max", reason: `${vo2.length} Intervalle über 106 % FTP, zusammen ${min(total(vo2))} min` };

  const sprints = detectEfforts(power, ftp, { lo: 1.25, smooth: 5, minSec: 8, maxSec: 120, gap: 2 });
  if (sprints.length >= 4 && enough(total(sprints), 60, 0.04)) return { category: "anaerobic", reason: `${sprints.length} Sprints über 125 % FTP (≤ 2 min), zusammen ${min(total(sprints))} min` };

  // viele kurze Intervalle (30/15, 40/20): einzeln zu kurz, zusammen viel Zeit ueber der Schwelle
  const z5up = (zs[4] ?? 0) + (zs[5] ?? 0);
  if (enough(z5up, 600, 0.12) && IF >= 0.8) return { category: "vo2max", reason: `Kurze Intervalle, zusammen ${min(z5up)} min über 105 % FTP` };

  const thr = detectEfforts(power, ftp, { lo: 0.95, hi: 1.06, minSec: 480 });
  if (enough(total(thr), 900, 0.12)) return { category: "threshold", reason: `${thr.length} Schwellenblöcke (95–105 % FTP), zusammen ${min(total(thr))} min` };

  const ss = detectEfforts(power, ftp, { lo: 0.86, hi: 0.96, minSec: 480 });
  if (enough(total(ss), 1200, 0.18)) return { category: "sweetspot", reason: `${ss.length} Sweet-Spot-Blöcke (88–94 % FTP), zusammen ${min(total(ss))} min` };

  const tempo = detectEfforts(power, ftp, { lo: 0.76, hi: 0.9, minSec: 600 });
  if (enough(total(tempo), 1200, 0.25)) return { category: "tempo", reason: `${tempo.length} Tempoblöcke (76–90 % FTP), zusammen ${min(total(tempo))} min` };

  const z12 = (zs[0]! + zs[1]!) / dur, z3 = zs[2]! / dur;
  if (IF < 0.6 && z12 >= 0.85) return { category: "recovery", reason: `IF ${IF.toFixed(2)}, ${Math.round(z12 * 100)} % in Z1–Z2` };
  // Wechsel um die Schwelle (Over-Unders): kein durchgehender Block, aber viel Zeit dort
  const nearThr = zs[3]! + zs[4]!;
  if (IF >= 0.8 && enough(nearThr, 1200, 0.25)) return { category: "threshold", reason: `Wechsel um die Schwelle, zusammen ${min(nearThr)} min in Z4–Z5` };
  if (IF >= 0.75 && IF < 0.9 && z3 >= 0.2) return { category: "tempo", reason: `IF ${IF.toFixed(2)}, ${Math.round(z3 * 100)} % in Z3` };
  // ueberwiegend ruhig: Ausdauer, auch mit Anstiegen, Antritten und Rollen dazwischen
  if (IF < 0.8 && z12 >= 0.55) return { category: "endurance", reason: `IF ${IF.toFixed(2)}, ${Math.round(z12 * 100)} % in Z1–Z2${sprints.length ? `, dazwischen ${sprints.length} kurze Spitzen` : ""}` };
  if (dur >= 5400 && IF < 0.75) return { category: "endurance", reason: `Lange Fahrt mit IF ${IF.toFixed(2)}` };
  return { category: "mixed", reason: `IF ${IF.toFixed(2)}, keine klare Struktur` };
}
