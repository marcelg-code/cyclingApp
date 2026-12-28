/**
 * Reine Hilfen fuer die Verlaufs-Diagramme der Web-Ansicht (Leistung, HF, Trittfrequenz) – ohne DOM, getestet.
 */

/** Schoene Schrittweite fuer etwa `count` Gitterlinien */
export function niceStep(range: number, count = 3, nearest = false): number {
  if (!(range > 0)) return 1;
  const raw = range / count;
  const p = 10 ** Math.floor(Math.log10(raw));
  const f = raw / p;
  if (nearest) return (f < 1.5 ? 1 : f < 2.25 ? 2 : f < 3.5 ? 2.5 : f < 7.5 ? 5 : 10) * p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

/** y-Achse: unten fest (0 bzw. `floor`), oben auf die naechste Gitterlinie ueber dem Maximum gerundet */
export function yAxis(max: number, floor = 0, count = 3): { min: number; max: number; ticks: number[] } {
  const hi = Math.max(max, floor + 1);
  const step = niceStep(hi - floor, count);
  const top = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let v = floor; v <= top + 1e-9; v += step) ticks.push(Math.round(v * 100) / 100);
  return { min: floor, max: top, ticks };
}

/**
 * y-Achse auf den Wertebereich zugeschnitten (z. B. Trittfrequenz 80–100 statt 0–125): etwas Luft ober- und unterhalb,
 * Grenzen auf schoene Gitterlinien gerundet, mindestens `minSpan` breit (flache Linien nicht aufblasen), nie unter 0.
 */
export function fitAxis(lo: number, hi: number, minSpan = 10, count = 4): { min: number; max: number; ticks: number[] } {
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi < lo) return yAxis(0);
  let a = lo, b = hi;
  if (b - a < minSpan) { const m = (a + b) / 2; a = m - minSpan / 2; b = m + minSpan / 2; }
  const pad = (b - a) * 0.08;
  a = Math.max(0, a - pad); b += pad;
  const step = niceStep(b - a, count, true);
  const min = Math.max(0, Math.floor(a / step) * step), max = Math.ceil(b / step) * step;
  const ticks: number[] = [];
  for (let v = min; v <= max + 1e-9; v += step) ticks.push(Math.round(v * 100) / 100);
  return { min, max, ticks };
}

/** Zeitmarken (Sekunden) im Abstand 5/10/15/30/60/120 min – etwa `count` Stueck, ohne 0 */
export function timeTicks(sec: number, count = 4): number[] {
  const steps = [60, 120, 300, 600, 900, 1800, 3600, 7200];
  const step = steps.find((s) => sec / s <= count) ?? 7200;
  const out: number[] = [];
  for (let t = step; t < sec; t += step) out.push(t);
  return out;
}

/** Fahrzeit als m:ss bzw. h:mm */
export function clock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s >= 3600) return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")} h`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Pfad (SVG `d`) durch Punkte {t, v}; Luecken (v = null) unterbrechen die Linie */
export function linePath(pts: { t: number; v: number | null }[], x: (t: number) => number, y: (v: number) => number): string {
  let d = "", open = false;
  for (const p of pts) {
    if (p.v === null) { open = false; continue; }
    d += `${open ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`;
    open = true;
  }
  return d;
}

/** Flaeche zwischen min und max (Spitzen sichtbar trotz Ausduennen) */
export function bandPath(pts: { t: number; min: number; max: number }[], x: (t: number) => number, y: (v: number) => number): string {
  if (!pts.length) return "";
  const up = pts.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.max).toFixed(1)}`).join("");
  const down = [...pts].reverse().map((p) => `L${x(p.t).toFixed(1)},${y(p.min).toFixed(1)}`).join("");
  return `${up}${down}Z`;
}

/** Mittelwert ohne Nullen (HF/Kadenz: 0 = kein Sensor bzw. Rollen) */
export function avgNonZero(v: ArrayLike<number>): number {
  let s = 0, n = 0;
  for (let i = 0; i < v.length; i++) if (v[i]! > 0) { s += v[i]!; n++; }
  return n ? s / n : 0;
}
