import type { CompareBlock } from "./rideCompare";

/**
 * Intensitaetsverlauf einer Fahrt in % FTP – daran erkennt der Vergleich gleiche Trainings, egal ob in RideApp gefahren oder importiert
 * und egal, wie sie heissen. Mit Zielwerten zaehlt der Plan (wie gut er getroffen wurde, zeigt erst der Vergleich), sonst die Leistung.
 */
export const COURSE_STEP = 5;
/** Fenster der Glaettung: nimmt das Rauschen der Messung, laesst 30/15-Intervalle erkennbar */
const WINDOW = 15;
export interface RideCourse { /** % FTP alle `COURSE_STEP` Sekunden, ueber 15 s gemittelt */ pct: number[]; /** aus Zielwerten oder gemessen */ from: "target" | "power" }

export function rideCourse(s: { power: ArrayLike<number>; target?: ArrayLike<number | null> }, ftp: number): RideCourse {
  const n = s.power.length, t = s.target;
  if (ftp <= 0) return { pct: [], from: "power" };
  // Ziele: mindestens 80 % bis zum letzten Ziel; freies Weiterfahren nach dem Workout gehoert nicht zum Verlauf
  let last = 0, count = 0;
  if (t) for (let i = 0; i < n; i++) if ((t[i] ?? 0) > 0) { last = i + 1; count++; }
  const planned = last >= 300 && count >= last * 0.8, end = planned ? last : n;
  const pct: number[] = [];
  for (let i = 0; i + COURSE_STEP <= end; i += COURSE_STEP) {
    const a = Math.max(0, i - (WINDOW - COURSE_STEP) / 2), b = Math.min(end, i + (WINDOW + COURSE_STEP) / 2);
    let sum = 0;
    for (let k = a; k < b; k++) { const v = planned ? t![k] ?? 0 : 0; sum += v > 0 ? v : s.power[k]!; }
    pct.push((100 * sum) / (b - a) / ftp);
  }
  return { pct, from: planned ? "target" : "power" };
}

/** Gleicher Verlauf (wird von selbst ausgewaehlt) oder nur aehnlich (laesst sich dazunehmen) */
export type CourseKind = "same" | "similar";
export interface CourseMatch { kind: CourseKind; /** mittlere Abweichung in Prozentpunkten FTP */ diff: number; /** so viele Sekunden spaeter beginnt `b` (Import mit Vorlauf) */ shiftSec: number }

/** Hoechstens so viel versetzt duerfen zwei Aufzeichnungen beginnen */
const MAX_SHIFT = 90 / COURSE_STEP;
/** Mindestens dieser Anteil der laengeren Fahrt muss uebereinanderliegen */
const MIN_OVERLAP = 0.9;
/** Bis zu dieser Schwankung (% FTP) ist eine Fahrt gleichmaessig: Dann zaehlt das Niveau, ein Muster gibt es nicht */
const STEADY_SD = 12;
/** Grenzen der mittleren Abweichung in Prozentpunkten FTP; in den Belastungen (ab 76 %) eigens, sonst gleichen ruhige Teile den Unterschied aus */
const SAME_DIFF = 6, SAME_HARD_DIFF = 7, /** zwei Plaene ohne Messrauschen */ SAME_PLAN_HARD_DIFF = 5, SIMILAR_DIFF = 13;
/** Ueber 160 % zaehlt jede Spitze gleich: Ob ein Sprint 200 oder 300 % hatte, aendert am Ablauf nichts */
const CAP = 160;

export function courseMatch(a: RideCourse, b: RideCourse): CourseMatch | null {
  const A = a.pct, B = b.pct, long = Math.max(A.length, B.length);
  if (Math.min(A.length, B.length) < long * MIN_OVERLAP || long < 300 / COURSE_STEP) return null;
  const mean = (x: number[]) => x.reduce((p, v) => p + Math.min(CAP, v), 0) / x.length;
  if (Math.abs(mean(A) - mean(B)) > SIMILAR_DIFF + 3) return null; // schon im Mittel zu verschieden – spart den genauen Vergleich
  let best: { diff: number; hard: number; r: number; sd: number; shift: number } | null = null;
  for (let s = -MAX_SHIFT; s <= MAX_SHIFT; s++) { // B[i + s] liegt ueber A[i]
    const from = Math.max(0, -s), to = Math.min(A.length, B.length - s), n = to - from;
    if (n < long * MIN_OVERLAP) continue;
    let d = 0, h = 0, hn = 0, sa = 0, sb = 0, aa = 0, bb = 0, ab = 0;
    for (let i = from; i < to; i++) {
      const x = Math.min(CAP, A[i]!), y = Math.min(CAP, B[i + s]!);
      const e = Math.abs(x - y);
      d += e; if (x >= 76 || y >= 76) { h += e; hn++; }
      sa += x; sb += y; aa += x * x; bb += y * y; ab += x * y;
    }
    // bei gleicher Abweichung gewinnt der kleinere Versatz
    if (best && d / n > best.diff - (Math.abs(s) < Math.abs(best.shift) ? -1e-9 : 1e-9)) continue;
    const va = Math.max(0, aa / n - (sa / n) ** 2), vb = Math.max(0, bb / n - (sb / n) ** 2);
    best = { diff: d / n, hard: hn >= 60 / COURSE_STEP ? h / hn : 0, r: va > 0 && vb > 0 ? (ab / n - (sa * sb) / n / n) / Math.sqrt(va * vb) : 0, sd: Math.sqrt(Math.max(va, vb)), shift: s };
  }
  if (!best) return null;
  const steady = best.sd < STEADY_SD;
  const kind: CourseKind | null = best.diff <= SAME_DIFF && best.hard <= (a.from === "target" && b.from === "target" ? SAME_PLAN_HARD_DIFF : SAME_HARD_DIFF) && (steady || best.r >= 0.88) ? "same"
    : best.diff <= SIMILAR_DIFF && (steady || best.r >= 0.6) ? "similar" : null;
  return kind && { kind, diff: best.diff, shiftSec: best.shift * COURSE_STEP };
}

/** Belastungsbloecke aus dem Verlauf (fuer Importe ohne Trainingsplan): ab 76 % FTP, Pausen bis 60 s gehoeren dazu. Ohne: vier Viertel. */
export function courseBlocks(c: RideCourse): CompareBlock[] {
  const out: CompareBlock[] = [], p = c.pct, gap = 60 / COURSE_STEP;
  let from = -1, last = -1;
  const close = () => {
    if (from >= 0 && last + 1 - from >= 60 / COURSE_STEP) {
      const part = p.slice(from, last + 1);
      out.push({ label: `Block ${out.length + 1}`, from: from * COURSE_STEP, to: (last + 1) * COURSE_STEP, pct: part.reduce((a, b) => a + b, 0) / part.length });
    }
    from = -1;
  };
  p.forEach((v, i) => { if (v >= 76) { if (from >= 0 && i - last - 1 > gap) close(); if (from < 0) from = i; last = i; } });
  close();
  const total = p.length * COURSE_STEP, hard = out.reduce((a, b) => a + b.to - b.from, 0);
  // Nur einzelne Kuppen in ruhiger Fahrt (oder zerfasert) sind keine Intervalle
  if (out.length && out.length <= 16 && hard >= total * 0.1) return out;
  return total < 240 ? [] : Array.from({ length: 4 }, (_, i) => ({ label: `${i + 1}. Viertel`, from: Math.floor((total * i) / 4), to: Math.floor((total * (i + 1)) / 4), pct: 0 }));
}
