import { FIT_SUB_SPORT, decodeFit, type FitSample } from "./fit";
import { detectFileKind } from "./activityImport";
import type { RideStreams } from "./ride";

/**
 * Sammel-Import von Zwift-Fahrten (FIT). Zwift speichert jede Fahrt lokal unter Dokumente\Zwift\Activities
 * bzw. zum Download auf zwift.com. Reine Funktionen – kein IO, keine Speicherung.
 *
 * Anders als bei Outdoor-Fahrten wird nichts geschaetzt: Leistung, Tempo, Strecke und Hoehe kommen so, wie Zwift sie
 * aufgezeichnet hat. Pausen (Luecken > MAX_GAP_SEC) werden ausgelassen – wie bei Fahrten in RideApp.
 */

export const ZWIFT_MANUFACTURER = 260;
/** Laengere Luecken zwischen Messpunkten gelten als Pause und werden nicht aufgezeichnet. */
export const MAX_GAP_SEC = 5;
/** Kuerzere Fahrten werden (wie in RideApp) nicht uebernommen. */
export const MIN_RIDE_SEC = 60;
export const MAX_ZWIFT_FILE_BYTES = 50 * 1024 * 1024;

/** Zwift-Welten liegen auf festen GPS-Koordinaten (z. B. Watopia im Pazifik) – grob genug zur Erkennung. */
export const ZWIFT_WORLDS: { name: string; lat: number; lon: number }[] = [
  { name: "Watopia", lat: -11.64, lon: 166.95 }, { name: "Makuri Islands", lat: -10.78, lon: 165.84 }, { name: "France", lat: -21.69, lon: 166.18 },
  { name: "Richmond", lat: 37.54, lon: -77.43 }, { name: "London", lat: 51.5, lon: -0.12 }, { name: "New York", lat: 40.77, lon: -73.97 },
  { name: "Innsbruck", lat: 47.27, lon: 11.4 }, { name: "Yorkshire", lat: 53.99, lon: -1.54 }, { name: "Paris", lat: 48.86, lon: 2.29 },
  { name: "Scotland", lat: 55.66, lon: -5.23 },
];

export function zwiftWorld(lat: number, lon: number): string | null {
  let best: { name: string; d: number } | null = null;
  for (const w of ZWIFT_WORLDS) {
    const d = Math.hypot(w.lat - lat, w.lon - lon);
    if (d < 1.5 && (!best || d < best.d)) best = { name: w.name, d };
  }
  return best?.name ?? null;
}

export interface IndoorStreams { streams: RideStreams; startedAt: number; distanceM: number }

/** Messpunkte (beliebiger Takt, mit Luecken) → 1-Hz-Streams wie bei Fahrten in RideApp. */
export function samplesToStreams(samples: FitSample[]): IndoorStreams {
  const sorted = samples.filter((s) => Number.isFinite(s.time)).sort((a, b) => a.time - b.time);
  if (!sorted.length) throw new Error("Keine Messpunkte");
  const t0 = sorted[0]!.time;
  const bySec = new Map<number, FitSample>();
  for (const s of sorted) bySec.set(Math.round((s.time - t0) / 1000), s); // je Sekunde der letzte Wert
  const secs = [...bySec.keys()].sort((a, b) => a - b);

  const power: number[] = [], hr: number[] = [], cad: number[] = [], speedMs: number[] = [], dist: number[] = [], ele: number[] = [];
  const hasDist = sorted.some((s) => s.distance !== undefined);
  const hasEle = sorted.some((s) => s.ele !== undefined);
  let lastDist = 0, lastEle = sorted.find((s) => s.ele !== undefined)?.ele ?? 0, prevSec: number | null = null;
  let prev: FitSample | null = null;
  const clamp = (v: number | undefined, max: number) => (v === undefined || !Number.isFinite(v) ? 0 : Math.max(0, Math.min(max, v)));
  const push = (s: FitSample, distM: number) => {
    power.push(Math.round(clamp(s.power, 2500)));
    hr.push(Math.round(clamp(s.hr, 250)));
    cad.push(Math.round(clamp(s.cadence, 250)));
    if (s.ele !== undefined) lastEle = s.ele;
    ele.push(lastEle);
    dist.push(distM);
    speedMs.push(s.speed ?? NaN);
  };
  for (const sec of secs) {
    const s = bySec.get(sec)!;
    const gap = prevSec === null ? 1 : sec - prevSec;
    if (prev && gap > MAX_GAP_SEC) { prev = null; } // Pause: Zeit auslassen
    // gemessene Strecke bevorzugen, sonst aus dem Tempo integrieren
    let d = hasDist && s.distance !== undefined ? s.distance : lastDist + (s.speed ?? 0) * (prev ? gap : 1);
    if (d < lastDist) d = lastDist;
    if (prev && gap > 1) {
      // kurze Luecke: Werte halten, Strecke linear auffuellen
      for (let k = 1; k < gap; k++) push(prev, lastDist + ((d - lastDist) * k) / gap);
    }
    push(s, d);
    lastDist = d; prevSec = sec; prev = s;
  }
  // Tempo: gemessener Wert, sonst aus der Streckenaenderung
  for (let i = 0; i < speedMs.length; i++) if (!Number.isFinite(speedMs[i]!)) speedMs[i] = i > 0 ? dist[i]! - dist[i - 1]! : 0;
  // Steigung ueber mindestens 50 m Strecke (FIT speichert Hoehen nur auf 0,2 m genau)
  const grade: number[] = [];
  let j = 0, g = 0;
  for (let i = 0; i < dist.length; i++) {
    while (j < i && dist[i]! - dist[j + 1]! >= 50) j++;
    const dd = dist[i]! - dist[j]!;
    if (dd >= 50) g = Math.max(-25, Math.min(25, ((ele[i]! - ele[j]!) / dd) * 100));
    grade.push(Math.round(g * 10) / 10);
  }
  const streams: RideStreams = {
    power, hr, cadence: cad,
    speed: speedMs.map((v) => Math.round(Math.max(0, Math.min(v, 30)) * 36) / 10),
    target: new Array<number | null>(power.length).fill(null),
    ...(hasEle ? { ele: ele.map((e) => Math.round(e * 10) / 10), grade } : {}),
  };
  return { streams, startedAt: t0, distanceM: lastDist };
}

export interface IndoorRideFile {
  fileName: string;
  /** Eindeutig je Fahrt (Startzeit) – gleiche Fahrt aus Ordner und zwift.com wird erkannt */
  externalId: string;
  startedAt: number;
  durationSec: number;
  name: string;
  world: string | null;
  isZwift: boolean;
  device: string | null;
  distanceKm: number;
  avgPower: number;
  streams: RideStreams;
}

/** Eine FIT-Datei einer Indoor-/Zwift-Fahrt auswerten. Wirft bei ungeeigneten Dateien eine verstaendliche Meldung. */
export function parseIndoorFit(fileName: string, bytes: Uint8Array): IndoorRideFile {
  if (bytes.length > MAX_ZWIFT_FILE_BYTES) throw new Error("Datei zu groß");
  if (detectFileKind(bytes) !== "fit") throw new Error("Keine FIT-Datei");
  const fit = decodeFit(bytes);
  if (fit.samples.length < 2) throw new Error("Keine Messpunkte in der Datei");
  const isZwift = fit.manufacturerId === ZWIFT_MANUFACTURER || fit.subSport === FIT_SUB_SPORT.virtualActivity;
  const { streams, startedAt, distanceM } = samplesToStreams(fit.samples);
  const n = streams.power.length;
  if (n < MIN_RIDE_SEC) throw new Error("Fahrt kürzer als 1 Minute");
  let sum = 0;
  for (let i = 0; i < n; i++) sum += streams.power[i]!;
  if (sum === 0) throw new Error("Keine Leistungsdaten");
  const gps = fit.samples.find((s) => s.lat !== undefined && s.lon !== undefined);
  const world = isZwift && gps ? zwiftWorld(gps.lat!, gps.lon!) : null;
  return {
    fileName, externalId: String(startedAt), startedAt, durationSec: n,
    name: isZwift ? (world ? `Zwift · ${world}` : "Zwift-Fahrt") : fileName.replace(/\.[^.]+$/, ""),
    world, isZwift, device: fit.manufacturer ?? null,
    distanceKm: Math.round(distanceM / 100) / 10, avgPower: Math.round(sum / n), streams,
  };
}
