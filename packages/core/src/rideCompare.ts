import type { RideRecord } from "./aggregate";
import { stepPercent, workoutSegments, type Workout } from "./workout";

/**
 * Vergleich zweier oder mehrerer Fahrten – nur bei gleichem Training: Dann liegen die Intervalle uebereinander und Leistung,
 * Puls und Trittfrequenz lassen sich Block fuer Block gegenueberstellen.
 */
export const COMPARE_MAX = 4;
/** Kennung fuer „gleiches Training“; null bei freien und importierten Fahrten (nichts Gemeinsames zu vergleichen). */
export const compareKey = (r: Pick<RideRecord, "workoutId">): string | null => (r.workoutId && r.workoutId !== "free" ? r.workoutId : null);
/** Fahrten mit demselben Training, neueste zuerst */
export const sameWorkoutRides = (r: RideRecord, rides: readonly RideRecord[]): RideRecord[] => {
  const k = compareKey(r);
  return k ? rides.filter((x) => x.id !== r.id && compareKey(x) === k).sort((a, b) => b.startedAt - a.startedAt) : [];
};

export interface CompareBlock { label: string; from: number; to: number; /** Ø Ziel in % FTP */ pct: number }
/** Belastungsbloecke des Trainings (ab 76 % FTP; Pausen bis 60 s gehoeren zum Block). Ohne Intervalle: vier gleiche Abschnitte. */
export function compareBlocks(w: Workout): CompareBlock[] {
  const segs = workoutSegments(w), total = segs.length ? segs.at(-1)!.startSec + segs.at(-1)!.step.durationSec : 0;
  const out: CompareBlock[] = [];
  let cur: { from: number; to: number; sum: number } | null = null;
  const close = () => { if (cur && cur.to - cur.from >= 60) out.push({ label: "", from: cur.from, to: cur.to, pct: cur.sum / (cur.to - cur.from) }); cur = null; };
  let rest = 0, restSum = 0;
  for (const s of segs) {
    const pct = stepPercent(s.step), d = s.step.durationSec;
    if (pct >= 76) {
      if (!cur) cur = { from: s.startSec, to: s.startSec, sum: 0 };
      cur.sum += restSum + pct * d; cur.to = s.startSec + d; rest = 0; restSum = 0;
    } else if (cur) {
      rest += d; restSum += pct * d;
      if (rest > 60) { close(); rest = 0; restSum = 0; }
    }
  }
  close();
  if (!out.length && total >= 240) for (let i = 0; i < 4; i++) {
    const from = Math.floor((total * i) / 4), to = Math.floor((total * (i + 1)) / 4);
    out.push({ label: `${i + 1}. Viertel`, from, to, pct: 0 });
  }
  return out.map((b, i) => ({ ...b, label: b.label || `Block ${i + 1}` }));
}

export interface BlockValues { watts: number; hr: number | null; cadence: number | null }
/** Mittelwerte eines Abschnitts; null, wenn die Fahrt ihn nicht (zu mindestens 80 %) enthaelt. */
export function blockValues(s: { power: ArrayLike<number>; hr: ArrayLike<number>; cadence: ArrayLike<number> }, b: Pick<CompareBlock, "from" | "to">): BlockValues | null {
  const to = Math.min(b.to, s.power.length);
  if (to - b.from < (b.to - b.from) * 0.8) return null;
  const mean = (a: ArrayLike<number>, zeros: boolean) => { let v = 0, n = 0; for (let i = b.from; i < to; i++) if (zeros || a[i]! > 0) { v += a[i]!; n++; } return n ? v / n : null; };
  return { watts: mean(s.power, true) ?? 0, hr: mean(s.hr, false), cadence: mean(s.cadence, false) };
}

export interface CompareTotal extends BlockValues { /** Watt je Herzschlag pro Minute */ ef: number | null }
/** Zeitgewichtetes Mittel ueber die Bloecke, die alle verglichenen Fahrten enthalten */
export function compareTotals(blocks: readonly CompareBlock[], rows: readonly (readonly (BlockValues | null)[])[]): CompareTotal[] {
  const common = blocks.map((b, i) => ({ sec: b.to - b.from, i })).filter(({ i }) => rows.every((r) => r[i]));
  return rows.map((r) => {
    const avg = (f: (v: BlockValues) => number | null) => {
      let sum = 0, sec = 0;
      for (const c of common) { const v = f(r[c.i]!); if (v === null) return null; sum += v * c.sec; sec += c.sec; }
      return sec ? sum / sec : null;
    };
    const watts = avg((v) => v.watts) ?? 0, hr = avg((v) => v.hr);
    return { watts, hr, cadence: avg((v) => v.cadence), ef: hr && watts ? watts / hr : null };
  });
}

/** Einordnung in einem Satz: `b` (neuer) gegen `a` (aelter) */
export function compareVerdict(a: CompareTotal, b: CompareTotal): string {
  const dw = b.watts - a.watts, wPct = a.watts ? (dw / a.watts) * 100 : 0, same = Math.abs(wPct) < 2;
  const w = `${Math.abs(Math.round(dw))} W ${dw >= 0 ? "mehr" : "weniger"}`;
  let text: string;
  if (a.hr === null || b.hr === null) text = same ? "Gleiche Leistung in den Belastungen. Für die Einordnung fehlt der Puls mindestens einer Fahrt." : `${w} in den Belastungen. Für die Einordnung fehlt der Puls mindestens einer Fahrt.`;
  else {
    const dh = Math.round(b.hr - a.hr), ef = (b.ef! / a.ef! - 1) * 100;
    const h = dh === 0 ? "gleichem Puls" : `${Math.abs(dh)} Schlägen ${dh > 0 ? "mehr" : "weniger"}`;
    if (same) text = dh <= -3 ? `Gleiche Leistung bei ${h} – du bist fitter geworden.` : dh >= 3 ? `Gleiche Leistung bei ${h} – müder, wärmer oder weniger erholt als beim letzten Mal.` : "Gleiche Leistung, gleicher Puls – stabile Form.";
    else if (dw > 0) text = ef >= 1 ? `${w} bei ${h} – klarer Fortschritt.` : ef > -2 ? `${w}, der Puls stieg im gleichen Maß (${h}).` : `${w}, aber mit überproportional viel Puls (${h}).`;
    else text = ef >= 1 ? `${w}, dafür bei ${h} – lockerer und effizienter gefahren.` : ef > -2 ? `${w} bei ${h} – insgesamt ruhiger gefahren.` : `${w} bei ${h} – an dem Tag fehlte die Frische.`;
  }
  if (a.cadence !== null && b.cadence !== null && Math.abs(b.cadence - a.cadence) >= 4) text += ` Trittfrequenz ${Math.round(Math.abs(b.cadence - a.cadence))} rpm ${b.cadence > a.cadence ? "höher" : "niedriger"}${b.cadence > a.cadence ? " (entlastet die Muskeln, hebt den Puls etwas)" : " (mehr Kraft je Tritt, oft etwas weniger Puls)"}.`;
  return text;
}
