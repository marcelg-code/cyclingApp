/**
 * Vergleich mehrerer Fahrten mit gleichem Intensitaetsverlauf (`courseMatch` in rideCourse.ts): Dann liegen die Intervalle uebereinander,
 * und Leistung, Puls und Trittfrequenz lassen sich Block fuer Block gegenueberstellen.
 */
export const COMPARE_MAX = 8;

export interface CompareBlock { label: string; from: number; to: number; /** Ø Ziel in % FTP */ pct: number }
export interface BlockValues { watts: number; hr: number | null; cadence: number | null }
/** Mittelwerte eines Abschnitts; null, wenn die Fahrt ihn nicht (zu mindestens 80 %) enthaelt. `shift`: so viele Sekunden spaeter beginnt diese Fahrt. */
export function blockValues(s: { power: ArrayLike<number>; hr: ArrayLike<number>; cadence: ArrayLike<number> }, b: Pick<CompareBlock, "from" | "to">, shift = 0): BlockValues | null {
  const from = Math.max(0, b.from + shift), to = Math.min(b.to + shift, s.power.length);
  if (to - from < (b.to - b.from) * 0.8) return null;
  const mean = (a: ArrayLike<number>, zeros: boolean) => { let v = 0, n = 0; for (let i = from; i < to; i++) if (zeros || a[i]! > 0) { v += a[i]!; n++; } return n ? v / n : null; };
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
    const h = dh === 0 ? "gleichem Puls" : `${Math.abs(dh)} ${Math.abs(dh) === 1 ? "Schlag" : "Schlägen"} ${dh > 0 ? "mehr" : "weniger"}`;
    if (same) text = dh <= -3 ? `Gleiche Leistung bei ${h} – du bist fitter geworden.` : dh >= 3 ? `Gleiche Leistung bei ${h} – müder, wärmer oder weniger erholt als beim letzten Mal.` : "Gleiche Leistung, gleicher Puls – stabile Form.";
    else if (dw > 0) text = ef >= 1 ? `${w} bei ${h} – klarer Fortschritt.` : ef > -2 ? `${w}, der Puls stieg im gleichen Maß (${h}).` : `${w}, aber mit überproportional viel Puls (${h}).`;
    else text = ef >= 1 ? `${w}, dafür bei ${h} – lockerer und effizienter gefahren.` : ef > -2 ? `${w} bei ${h} – insgesamt ruhiger gefahren.` : `${w} bei ${h} – an dem Tag fehlte die Frische.`;
  }
  if (a.cadence !== null && b.cadence !== null && Math.abs(b.cadence - a.cadence) >= 4) text += ` Trittfrequenz ${Math.round(Math.abs(b.cadence - a.cadence))} rpm ${b.cadence > a.cadence ? "höher" : "niedriger"}${b.cadence > a.cadence ? " (entlastet die Muskeln, hebt den Puls etwas)" : " (mehr Kraft je Tritt, oft etwas weniger Puls)"}.`;
  return text;
}
