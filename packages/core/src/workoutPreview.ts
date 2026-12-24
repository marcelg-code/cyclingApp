import { workoutPercentSeries } from "./catalog";
import { flattenSteps, type FlatStep, type Workout, type WorkoutStep } from "./workout";
import { powerZone, type PowerZone } from "./zones";

/**
 * Vorschau eines Trainings vor dem Fahren: Bloecke (Wiederholungen zusammengefasst), Zeit je Leistungszone,
 * mittleres Ziel und Arbeit fuer die aktuelle FTP. Ziele bleiben in % FTP (Watt nur zur Anzeige).
 */
export interface PreviewPart { durationSec: number; fromPct: number; toPct: number; zone: PowerZone; cadence?: number; label?: string }
export interface PreviewBlock {
  /** 1 = einzelner Schritt, > 1 = Wiederholung */
  times: number;
  parts: PreviewPart[];
  /** Gesamtdauer des Blocks inkl. Wiederholungen */
  durationSec: number;
}
export interface WorkoutPreview {
  blocks: PreviewBlock[];
  /** Sekunden je Zone Z1–Z7 */
  zoneSec: number[];
  /** mittleres Ziel in % FTP */
  avgPct: number;
  /** Arbeit bei der gegebenen FTP (kJ, ≈ kcal) */
  workKj: number;
  /** Zahl der Intervalle ueber 90 % FTP (Belastungen) */
  efforts: number;
}

const part = (s: FlatStep): PreviewPart => {
  const fromPct = s.type === "steady" ? s.percentFtp : s.fromPercent;
  const toPct = s.type === "steady" ? s.percentFtp : s.toPercent;
  return { durationSec: s.durationSec, fromPct, toPct, zone: powerZone((fromPct + toPct) / 2, 100), ...(s.cadence ? { cadence: s.cadence } : {}), ...(s.label ? { label: s.label } : {}) };
};

function blocksOf(steps: WorkoutStep[]): PreviewBlock[] {
  const out: PreviewBlock[] = [];
  for (const s of steps) {
    if (s.type === "repeat") {
      const parts = flattenSteps(s.steps).map(part);
      out.push({ times: s.times, parts, durationSec: s.times * parts.reduce((a, p) => a + p.durationSec, 0) });
    } else {
      const p = part(s);
      // gleiche aufeinanderfolgende Einzelschritte nicht zusammenfassen – die Reihenfolge ist Teil des Trainings
      out.push({ times: 1, parts: [p], durationSec: p.durationSec });
    }
  }
  return out;
}

export function workoutPreview(w: Workout, ftp: number): WorkoutPreview {
  const pct = workoutPercentSeries(w);
  const zoneSec = [0, 0, 0, 0, 0, 0, 0];
  let sum = 0;
  for (const p of pct) { zoneSec[powerZone(p, 100) - 1]!++; sum += p; }
  const avgPct = pct.length ? sum / pct.length : 0;
  const efforts = flattenSteps(w.steps).filter((s, i, all) => {
    const hard = (x: FlatStep) => Math.max(x.type === "steady" ? x.percentFtp : Math.max(x.fromPercent, x.toPercent)) > 90;
    return hard(s) && !(i > 0 && hard(all[i - 1]!)); // zusammenhaengende harte Schritte = eine Belastung
  }).length;
  return { blocks: blocksOf(w.steps), zoneSec, avgPct, workKj: (sum / 100) * ftp / 1000, efforts };
}
