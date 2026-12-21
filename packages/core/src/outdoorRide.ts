import type { OutdoorActivity } from "./activityImport";
import { estimateRidePower, type Weather } from "./course";
import type { RiderSetup } from "./physics";
import type { RideStreams } from "./ride";

export interface OutdoorStreams {
  streams: RideStreams;
  startedAt: number;
  /** true, wenn keine gemessene Leistung vorlag und geschaetzt wurde */
  powerEstimated: boolean;
}

/** Wert zum Zeitpunkt t (s) per linearer Interpolation; null-Werte werden uebersprungen. */
function sampler(tt: number[], vals: (number | undefined)[]) {
  const idx: number[] = [], v: number[] = [];
  vals.forEach((x, i) => { if (x !== undefined && Number.isFinite(x)) { idx.push(tt[i]!); v.push(x); } });
  let j = 0;
  return (t: number) => {
    if (!idx.length) return 0;
    while (j < idx.length - 2 && idx[j + 1]! < t) j++;
    if (t <= idx[0]!) return v[0]!;
    if (t >= idx[idx.length - 1]!) return v[v.length - 1]!;
    const f = (t - idx[j]!) / (idx[j + 1]! - idx[j]! || 1);
    return v[j]! + (v[j + 1]! - v[j]!) * f;
  };
}

/**
 * Wandelt eine gefahrene Outdoor-Aktivitaet in 1-Hz-Streams wie bei Indoor-Fahrten:
 * Leistung gemessen (falls vorhanden) sonst physikalisch geschaetzt, dazu HF, Kadenz, Tempo, Hoehe, Steigung.
 */
export function outdoorToStreams(a: OutdoorActivity, rider: RiderSetup, weather: Weather): OutdoorStreams {
  const pts = a.points.filter((p) => p.time !== undefined);
  if (pts.length < 10) throw new Error("Die Aktivität hat keine Zeitstempel – nur gefahrene Touren können übernommen werden");
  const est = estimateRidePower(pts, rider, weather);
  const t0 = pts[0]!.time!;
  const tt = pts.map((p) => (p.time! - t0) / 1000);
  const hr = sampler(tt, pts.map((p) => p.hr));
  const cad = sampler(tt, pts.map((p) => p.cadence));
  const hasHr = pts.some((p) => (p.hr ?? 0) > 0), hasCad = pts.some((p) => p.cadence !== undefined);
  const measured = a.hasPower;
  const n = est.t.length;
  const streams: RideStreams = {
    power: est.t.map((_, i) => Math.round(measured ? (est.measured[i] ?? 0) : est.power[i]!)),
    hr: est.t.map((s) => (hasHr ? Math.round(hr(s)) : 0)),
    cadence: est.t.map((s) => (hasCad ? Math.round(cad(s)) : 0)),
    speed: est.speed.map((v) => Math.round(v * 36) / 10),
    target: new Array<number | null>(n).fill(null),
    ele: est.ele.map((e) => Math.round(e * 10) / 10),
    grade: est.grade.map((g) => Math.round(g * 1000) / 10),
  };
  return { streams, startedAt: t0, powerEstimated: !measured };
}
