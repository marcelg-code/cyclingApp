import type { RideStreams } from "./ride";

/**
 * Verlaeufe einer Fahrt fuer die Handy-Ansicht (Diagramme, FIT-Download): 1 Hz, kompakt als Base64.
 * Nur Kanaele, die freigegeben sind – Herzfrequenz nur mit eigener Freigabe. Kein GPS, keine Position.
 *
 * Kodierung (little endian):
 *   p  Leistung W        uint16
 *   c  Trittfrequenz rpm uint8
 *   h  Herzfrequenz bpm  uint8
 *   s  Tempo 0,1 km/h    uint16
 *   e  Hoehe (m+500)·5   uint16 (wie FIT)
 */
export const CURVES_VERSION = 1;
/** Hoechstens 8 h je Fahrt (laengere Fahrten werden nicht hochgeladen) */
export const MAX_CURVE_SEC = 8 * 3600;

export type CurveChannel = "p" | "c" | "h" | "s" | "e";
export const CURVE_BYTES: Record<CurveChannel, 1 | 2> = { p: 2, c: 1, h: 1, s: 2, e: 2 };
export const CURVE_CHANNELS = Object.keys(CURVE_BYTES) as CurveChannel[];

export interface RideCurves {
  v: number;
  clientId: string;
  startedAt: number;
  /** Anzahl Sekunden (Werte je Kanal) */
  sec: number;
  p?: string; c?: string; h?: string; s?: string; e?: string;
}

export interface CurveShare { power: boolean; cadence: boolean; hr: boolean }

export interface UnpackedCurves { sec: number; power?: number[]; cadence?: number[]; hr?: number[]; speedKmh?: number[]; ele?: number[] }

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_INV = new Map([...B64].map((ch, i) => [ch, i]));

export function toBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!, b = bytes[i + 1], c = bytes[i + 2];
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + (b === undefined ? "=" : B64[(n >> 6) & 63]!) + (c === undefined ? "=" : B64[n & 63]!);
  }
  return out;
}

/** Base64 → Bytes; null bei ungueltigen Zeichen */
export function fromBase64(s: string): Uint8Array | null {
  if (s.length % 4 !== 0) return null;
  const pad = s.endsWith("==") ? 2 : s.endsWith("=") ? 1 : 0;
  const out = new Uint8Array((s.length / 4) * 3 - pad);
  let o = 0;
  for (let i = 0; i < s.length; i += 4) {
    const q = [0, 1, 2, 3].map((k) => (s[i + k] === "=" && i + k >= s.length - pad ? 0 : B64_INV.get(s[i + k]!)));
    if (q.some((x) => x === undefined)) return null;
    const n = (q[0]! << 18) | (q[1]! << 12) | (q[2]! << 6) | q[3]!;
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

const clampInt = (v: number, max: number) => (Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : 0);

function encode(values: ArrayLike<number>, n: number, bytes: 1 | 2, scale = 1, offset = 0): string {
  const out = new Uint8Array(n * bytes);
  const max = bytes === 1 ? 255 : 65535;
  for (let i = 0; i < n; i++) {
    const v = clampInt(((values[i] ?? 0) + offset) * scale, max);
    if (bytes === 1) out[i] = v; else { out[2 * i] = v & 255; out[2 * i + 1] = v >> 8; }
  }
  return toBase64(out);
}

function decode(s: string | undefined, n: number, bytes: 1 | 2, scale = 1, offset = 0): number[] | undefined {
  if (s === undefined) return undefined;
  const b = fromBase64(s);
  if (!b || b.length !== n * bytes) return undefined;
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) out[i] = (bytes === 1 ? b[i]! : b[2 * i]! | (b[2 * i + 1]! << 8)) / scale - offset;
  return out;
}

/** Verlaeufe einer Fahrt packen; null, wenn nichts freigegeben oder die Fahrt zu lang/leer ist. */
export function packCurves(clientId: string, startedAt: number, st: RideStreams, share: CurveShare): RideCurves | null {
  const n = st.power.length;
  if (!n || n > MAX_CURVE_SEC || (!share.power && !share.cadence && !share.hr)) return null;
  const c: RideCurves = { v: CURVES_VERSION, clientId, startedAt, sec: n };
  if (share.power) {
    c.p = encode(st.power, n, 2);
    c.s = encode(st.speed, n, 2, 10);
    if (st.ele?.length === n) c.e = encode(st.ele, n, 2, 5, 500);
  }
  if (share.cadence) c.c = encode(st.cadence, n, 1);
  // HF nur mit eigener Freigabe und nur, wenn ueberhaupt gemessen wurde
  if (share.hr && Array.prototype.some.call(st.hr, (x: number) => x > 0)) c.h = encode(st.hr, n, 1);
  return c;
}

export function unpackCurves(c: RideCurves): UnpackedCurves {
  const n = c.sec;
  const out: UnpackedCurves = { sec: n };
  const p = decode(c.p, n, 2); if (p) out.power = p;
  const ca = decode(c.c, n, 1); if (ca) out.cadence = ca;
  const h = decode(c.h, n, 1); if (h) out.hr = h;
  const s = decode(c.s, n, 2, 10); if (s) out.speedKmh = s;
  const e = decode(c.e, n, 2, 5, 500); if (e) out.ele = e;
  return out;
}

/**
 * Fuer Diagramme ausduennen: hoechstens `max` Punkte, je Abschnitt der Mittelwert (Spitzen bleiben als min/max erhalten).
 */
export function downsample(values: number[], max = 600): { t: number; avg: number; min: number; max: number }[] {
  const n = values.length;
  if (!n) return [];
  const k = Math.max(1, Math.ceil(n / max));
  const out: { t: number; avg: number; min: number; max: number }[] = [];
  for (let i = 0; i < n; i += k) {
    let s = 0, lo = Infinity, hi = -Infinity, m = 0;
    for (let j = i; j < Math.min(n, i + k); j++) { const v = values[j]!; s += v; m++; if (v < lo) lo = v; if (v > hi) hi = v; }
    out.push({ t: i, avg: s / m, min: lo, max: hi });
  }
  return out;
}
