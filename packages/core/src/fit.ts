import type { TrackPoint } from "./gpx";

/**
 * Minimaler FIT-Decoder/-Encoder (Garmin Flexible and Interoperable Data Transfer).
 * Liest die fuer Fahrten relevanten Nachrichten: file_id (0) und record (20).
 * Wahoo ELEMNT BOLT, Garmin Edge und Hammerhead Karoo speichern Aktivitaeten als FIT.
 */

const FIT_EPOCH_S = 631_065_600; // 1989-12-31T00:00:00Z
const SEMI = 180 / 2 ** 31;

const CRC_TABLE = [0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401, 0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400];
export function fitCrc(bytes: Uint8Array, start = 0, end = bytes.length, crc = 0): number {
  for (let i = start; i < end; i++) {
    const b = bytes[i]!;
    let t = CRC_TABLE[crc & 0xf]!;
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ t ^ CRC_TABLE[b & 0xf]!;
    t = CRC_TABLE[crc & 0xf]!;
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ t ^ CRC_TABLE[(b >> 4) & 0xf]!;
  }
  return crc;
}

export const MANUFACTURERS: Record<number, string> = { 1: "Garmin", 32: "Wahoo", 255: "Entwicklung", 289: "Hammerhead", 294: "Coros" };

export interface FitActivity {
  manufacturer?: string;
  product?: number;
  /** ms seit Epoch */
  timeCreated?: number;
  points: TrackPoint[];
  crcOk: boolean;
}

interface FieldDef { num: number; size: number; type: number }
interface MsgDef { global: number; little: boolean; fields: FieldDef[]; devBytes: number }

/** Ungueltige Werte je Basistyp (FIT-Profil). */
function readField(dv: DataView, off: number, f: FieldDef, little: boolean): number | undefined {
  const t = f.type & 0x1f;
  let v: number;
  switch (t) {
    case 0x00: case 0x02: case 0x0d: v = dv.getUint8(off); return v === 0xff ? undefined : v;
    case 0x01: v = dv.getInt8(off); return v === 0x7f ? undefined : v;
    case 0x0a: v = dv.getUint8(off); return v === 0 ? undefined : v;
    case 0x03: if (f.size < 2) return undefined; v = dv.getInt16(off, little); return v === 0x7fff ? undefined : v;
    case 0x04: if (f.size < 2) return undefined; v = dv.getUint16(off, little); return v === 0xffff ? undefined : v;
    case 0x0b: if (f.size < 2) return undefined; v = dv.getUint16(off, little); return v === 0 ? undefined : v;
    case 0x05: if (f.size < 4) return undefined; v = dv.getInt32(off, little); return v === 0x7fffffff ? undefined : v;
    case 0x06: if (f.size < 4) return undefined; v = dv.getUint32(off, little); return v === 0xffffffff ? undefined : v;
    case 0x0c: if (f.size < 4) return undefined; v = dv.getUint32(off, little); return v === 0 ? undefined : v;
    case 0x08: if (f.size < 4) return undefined; v = dv.getFloat32(off, little); return Number.isFinite(v) ? v : undefined;
    case 0x09: if (f.size < 8) return undefined; v = dv.getFloat64(off, little); return Number.isFinite(v) ? v : undefined;
    default: return undefined; // Strings, 64-bit: fuer Fahrten nicht benoetigt
  }
}

export function decodeFit(bytes: Uint8Array): FitActivity {
  if (bytes.length < 14) throw new Error("FIT-Datei zu kurz");
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerSize = bytes[0]!;
  if ((headerSize !== 12 && headerSize !== 14) || String.fromCharCode(bytes[8]!, bytes[9]!, bytes[10]!, bytes[11]!) !== ".FIT") {
    throw new Error("Keine FIT-Datei");
  }
  const dataSize = dv.getUint32(4, true);
  const end = Math.min(bytes.length, headerSize + dataSize);
  const crcOk = bytes.length >= end + 2 && fitCrc(bytes, 0, end) === dv.getUint16(end, true);

  const defs = new Map<number, MsgDef>();
  const out: FitActivity = { points: [], crcOk };
  let lastTs = 0;
  let off = headerSize;

  while (off < end) {
    const h = bytes[off++]!;
    if (h & 0x80) {
      // Kompakter Zeitstempel-Header
      const local = (h >> 5) & 0x03;
      const offset = h & 0x1f;
      let ts = (lastTs & ~0x1f) + offset;
      if (offset < (lastTs & 0x1f)) ts += 0x20;
      lastTs = ts;
      const def = defs.get(local);
      if (!def) throw new Error("FIT: Daten ohne Definition");
      off = readData(def, off, ts);
      continue;
    }
    const local = h & 0x0f;
    if (h & 0x40) {
      const little = bytes[off + 1] === 0;
      const global = dv.getUint16(off + 2, little);
      const n = bytes[off + 4]!;
      off += 5;
      const fields: FieldDef[] = [];
      for (let i = 0; i < n; i++, off += 3) fields.push({ num: bytes[off]!, size: bytes[off + 1]!, type: bytes[off + 2]! });
      let devBytes = 0;
      if (h & 0x20) {
        const nd = bytes[off++]!;
        for (let i = 0; i < nd; i++, off += 3) devBytes += bytes[off + 1]!;
      }
      defs.set(local, { global, little, fields, devBytes });
    } else {
      const def = defs.get(local);
      if (!def) throw new Error("FIT: Daten ohne Definition");
      off = readData(def, off, undefined);
    }
  }
  return out;

  function readData(def: MsgDef, o: number, compressedTs: number | undefined): number {
    const vals = new Map<number, number | undefined>();
    for (const f of def.fields) { vals.set(f.num, readField(dv, o, f, def.little)); o += f.size; }
    o += def.devBytes;
    const ts = vals.get(253) ?? compressedTs;
    if (vals.get(253) !== undefined) lastTs = vals.get(253)!;
    if (def.global === 0) {
      const m = vals.get(1);
      if (m !== undefined) out.manufacturer = MANUFACTURERS[m] ?? `Hersteller ${m}`;
      out.product = vals.get(2);
      const tc = vals.get(4);
      if (tc !== undefined) out.timeCreated = (tc + FIT_EPOCH_S) * 1000;
    } else if (def.global === 20) {
      const la = vals.get(0), lo = vals.get(1);
      if (la === undefined || lo === undefined) return o; // Punkte ohne GPS (z.B. Tunnel) ueberspringen
      const p: TrackPoint = { lat: la * SEMI, lon: lo * SEMI };
      if (ts !== undefined) p.time = (ts + FIT_EPOCH_S) * 1000;
      const eAlt = vals.get(78), alt = vals.get(2);
      if (eAlt !== undefined) p.ele = eAlt / 5 - 500; else if (alt !== undefined) p.ele = alt / 5 - 500;
      const eSpd = vals.get(73), spd = vals.get(6);
      if (eSpd !== undefined) p.speed = eSpd / 1000; else if (spd !== undefined) p.speed = spd / 1000;
      const pw = vals.get(7); if (pw !== undefined) p.power = pw;
      const hr = vals.get(3); if (hr !== undefined) p.hr = hr;
      const cad = vals.get(4); if (cad !== undefined) p.cadence = cad;
      const tmp = vals.get(13); if (tmp !== undefined) p.temp = tmp;
      out.points.push(p);
    }
    return o;
  }
}

/** Schreibt eine minimale FIT-Aktivitaet (file_id + records). Fuer Tests und spaeteren FIT-Export. */
export function encodeFitActivity(points: TrackPoint[], o: { manufacturer?: number; product?: number } = {}): Uint8Array {
  const recordFields: [number, number, number][] = [
    [253, 4, 0x86], [0, 4, 0x85], [1, 4, 0x85], [2, 2, 0x84], [3, 1, 0x02], [4, 1, 0x02], [6, 2, 0x84], [7, 2, 0x84], [13, 1, 0x01],
  ];
  const body: number[] = [];
  const u8 = (v: number) => body.push(v & 0xff);
  const u16 = (v: number) => { u8(v); u8(v >> 8); };
  const u32 = (v: number) => { u16(v & 0xffff); u16((v >>> 16) & 0xffff); };
  const def = (local: number, global: number, fields: [number, number, number][]) => {
    u8(0x40 | local); u8(0); u8(0); u16(global); u8(fields.length);
    for (const [n, s, t] of fields) { u8(n); u8(s); u8(t); }
  };
  const fitTs = (ms: number) => Math.round(ms / 1000) - FIT_EPOCH_S;

  def(0, 0, [[0, 1, 0x00], [1, 2, 0x84], [2, 2, 0x84], [4, 4, 0x86]]);
  u8(0); u8(4); u16(o.manufacturer ?? 255); u16(o.product ?? 0); u32(fitTs(points[0]?.time ?? 0));
  def(1, 20, recordFields);
  for (const p of points) {
    u8(1);
    u32(p.time !== undefined ? fitTs(p.time) : 0xffffffff);
    u32(Math.round(p.lat / SEMI) | 0);
    u32(Math.round(p.lon / SEMI) | 0);
    u16(p.ele !== undefined ? Math.round((p.ele + 500) * 5) : 0xffff);
    u8(p.hr ?? 0xff);
    u8(p.cadence ?? 0xff);
    u16(p.speed !== undefined ? Math.round(p.speed * 1000) : 0xffff);
    u16(p.power ?? 0xffff);
    u8(p.temp !== undefined ? Math.round(p.temp) & 0xff : 0x7f);
  }
  const out = new Uint8Array(14 + body.length + 2);
  const dv = new DataView(out.buffer);
  out[0] = 14; out[1] = 0x20; dv.setUint16(2, 2132, true); dv.setUint32(4, body.length, true);
  out.set([0x2e, 0x46, 0x49, 0x54], 8);
  dv.setUint16(12, fitCrc(out, 0, 12), true);
  out.set(body, 14);
  dv.setUint16(14 + body.length, fitCrc(out, 0, 14 + body.length), true);
  return out;
}
