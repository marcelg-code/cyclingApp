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

export interface Classification { category: RideCategory; reason: string }

/**
 * Art einer Fahrt aus dem Leistungsverlauf. Eine Regel fuer alle Fahrten:
 *  1. Zeit je Intensitaet zusammenzaehlen – auch in Stuecken, nicht nur in durchgehenden Bloecken.
 *     Gerechnet wird mit der ueber 30 s geglaetteten Leistung, damit Antritte und Kuppen nicht zaehlen.
 *  2. Von hart nach locker: die erste Stufe mit genug Zeit (Minuten UND Anteil an der Fahrt) gewinnt (`LEVELS`).
 *  3. Kurze harte Intervalle verschwinden in der Glaettung und werden eigens gesucht: kurze Pausen = VO2max, lange Pausen = Sprint.
 * FTP-Test ist nur, was als Test gefahren wurde. Geschaetzte Leistung (Outdoor ohne Leistungsmesser) wird staerker
 * geglaettet und nie als VO2max oder Sprint gewertet: Spitzen sind dort Rechenfehler, keine Antritte.
 */
export const LEVELS: readonly { category: RideCategory; from: number; minSec: number; share: number }[] = [
  { category: "vo2max", from: 1.06, minSec: 480, share: 0.12 },
  { category: "threshold", from: 0.945, minSec: 600, share: 0.15 },
  { category: "sweetspot", from: 0.86, minSec: 720, share: 0.2 },
  { category: "tempo", from: 0.755, minSec: 1080, share: 0.3 },
];

/** Kurze Belastungen ueber 110 % FTP (8 s bis 2 min) und wie dicht sie aufeinander folgen */
function shortEfforts(power: ArrayLike<number>, ftp: number) {
  const list = detectEfforts(power, ftp, { lo: 1.1, smooth: 5, minSec: 8, maxSec: 130, gap: 2 });
  let sec = 0, peak = 0;
  const rests: number[] = [];
  list.forEach((e, i) => {
    sec += e.durationSec; peak += e.durationSec * e.avgPct;
    if (i) rests.push((e.start - list[i - 1]!.start - list[i - 1]!.durationSec) / list[i - 1]!.durationSec);
  });
  rests.sort((a, b) => a - b);
  return { count: list.length, sec, avgPct: sec ? peak / sec : 0, rest: rests.length ? rests[Math.floor(rests.length / 2)]! : Infinity,
    /** Arbeit ueber der Schwelle, bezogen auf die ganze Fahrt: trennt Sprinttraining von Ausdauer mit ein paar Antritten */
    load: sec ? (peak - sec) / Math.max(1, power.length) : 0 };
}

export function classifyRide(power: ArrayLike<number>, summary: RideSummary, ftp: number, tags: string[] = [], o: { estimated?: boolean } = {}): Classification {
  if (tags.includes("ftptest")) return { category: "ftptest", reason: "Als FTP-Test gefahren" };
  const dur = Math.max(1, summary.durationSec), IF = summary.intensityFactor;
  const min = (s: number) => Math.round(s / 60), pct = (s: number) => Math.round((100 * s) / dur);
  const sm = rollingMean(power, o.estimated ? 120 : 30);
  const above = (from: number) => { let n = 0; for (let i = 0; i < sm.length; i++) if (sm[i]! >= from * ftp) n++; return n; };

  if (!o.estimated) {
    const s = shortEfforts(power, ftp);
    if (s.count >= 6 && s.load >= 0.022 && s.rest <= 2.3 && !(s.avgPct >= 1.35 && s.rest >= 1.5)) {
      return { category: "vo2max", reason: `${s.count} kurze Intervalle über 110 % FTP mit kurzen Pausen, zusammen ${min(s.sec)} min` };
    }
    if (s.count >= 3 && s.rest >= 1.5 && ((s.avgPct >= 1.35 && s.load >= 0.018) || (s.avgPct >= 1.28 && s.load >= 0.035))) {
      return { category: "anaerobic", reason: `${s.count} Sprints mit Ø ${Math.round(s.avgPct * 100)} % FTP und langen Pausen` };
    }
  }
  for (const l of LEVELS) {
    if (o.estimated && l.category === "vo2max") continue;
    const sec = above(l.from);
    if (sec >= l.minSec && sec >= dur * l.share) {
      return { category: l.category, reason: `${min(sec)} min ab ${Math.round(l.from * 100)} % FTP (${pct(sec)} % der Fahrt)` };
    }
  }
  const z12 = (summary.powerZoneSec[0] ?? 0) + (summary.powerZoneSec[1] ?? 0);
  if (IF < 0.6) return { category: "recovery", reason: `Sehr locker: IF ${IF.toFixed(2).replace(".", ",")}, ${pct(z12)} % in Z1–Z2` };
  const vi = summary.avgPower > 0 ? summary.np / summary.avgPower : 1;
  if (!o.estimated && IF >= 0.7 && vi >= 1.2) return { category: "mixed", reason: `Sehr wechselhaft (VI ${vi.toFixed(2).replace(".", ",")}), keine Intensität überwiegt` };
  return { category: "endurance", reason: `Überwiegend ruhig: IF ${IF.toFixed(2).replace(".", ",")}, ${pct(z12)} % in Z1–Z2` };
}
