import type { TrackPoint } from "./gpx";

/**
 * Minimaler FIT-Decoder/-Encoder (Garmin Flexible and Interoperable Data Transfer).
 * Liest die fuer Fahrten relevanten Nachrichten: file_id (0), record (20), session (18) und sport (12).
 * Wahoo ELEMNT BOLT, Garmin Edge, Hammerhead Karoo und Zwift speichern Aktivitaeten als FIT.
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

export const MANUFACTURERS: Record<number, string> = { 1: "Garmin", 32: "Wahoo", 255: "Entwicklung", 260: "Zwift", 289: "Hammerhead", 294: "Coros" };
/** FIT sub_sport „virtual_activity“ (Zwift, Rouvy u. a.) und „indoor_cycling“ */
export const FIT_SUB_SPORT = { indoorCycling: 6, road: 7, virtualActivity: 58 } as const;
/** Art der Fahrt fuer den FIT-Export: Outdoor = Strasse, auf virtueller Strecke/aus Zwift = virtuell, sonst Indoor-Rad */
export function fitSubSportFor(r: { source: string; route?: unknown; external?: { kind: string } }): number {
  if (r.source === "outdoor") return FIT_SUB_SPORT.road;
  if (r.route || r.external?.kind === "zwift") return FIT_SUB_SPORT.virtualActivity;
  return FIT_SUB_SPORT.indoorCycling;
}

/** Ein Messpunkt (record) – auch ohne GPS, z. B. bei Indoor-Fahrten. */
export interface FitSample {
  /** ms seit Epoch */
  time: number;
  power?: number;
  hr?: number;
  cadence?: number;
  /** m/s */
  speed?: number;
  /** m seit Start */
  distance?: number;
  /** m */
  ele?: number;
  lat?: number;
  lon?: number;
}

export interface FitActivity {
  /** Dateityp laut file_id (4 = Aktivitaet, 6 = Kurs) */
  fileType?: number;
  /** Hersteller-Nummer laut FIT-Profil (260 = Zwift) */
  manufacturerId?: number;
  manufacturer?: string;
  sport?: number;
  subSport?: number;
  /** alle Messpunkte mit Zeitstempel, auch ohne GPS */
  samples: FitSample[];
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
  const out: FitActivity = { points: [], samples: [], crcOk };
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
      const ft = vals.get(0); if (ft !== undefined) out.fileType = ft;
      if (m !== undefined) { out.manufacturerId = m; out.manufacturer = MANUFACTURERS[m] ?? `Hersteller ${m}`; }
      out.product = vals.get(2);
      const tc = vals.get(4);
      if (tc !== undefined) out.timeCreated = (tc + FIT_EPOCH_S) * 1000;
    } else if (def.global === 18 || def.global === 12) {
      // session (Feld 5/6) bzw. sport (Feld 0/1): Sportart und Unterart
      const sp = vals.get(def.global === 18 ? 5 : 0), sub = vals.get(def.global === 18 ? 6 : 1);
      if (sp !== undefined) out.sport ??= sp;
      if (sub !== undefined) out.subSport ??= sub;
    } else if (def.global === 20) {
      const la = vals.get(0), lo = vals.get(1);
      if (ts !== undefined) {
        const s: FitSample = { time: (ts + FIT_EPOCH_S) * 1000 };
        const eAlt = vals.get(78), alt = vals.get(2);
        if (eAlt !== undefined) s.ele = eAlt / 5 - 500; else if (alt !== undefined) s.ele = alt / 5 - 500;
        const eSpd = vals.get(73), spd = vals.get(6);
        if (eSpd !== undefined) s.speed = eSpd / 1000; else if (spd !== undefined) s.speed = spd / 1000;
        const dist = vals.get(5); if (dist !== undefined) s.distance = dist / 100;
        const pw = vals.get(7); if (pw !== undefined) s.power = pw;
        const hr = vals.get(3); if (hr !== undefined) s.hr = hr;
        const cad = vals.get(4); if (cad !== undefined) s.cadence = cad;
        if (la !== undefined && lo !== undefined) { s.lat = la * SEMI; s.lon = lo * SEMI; }
        out.samples.push(s);
      }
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
export function encodeFitActivity(points: TrackPoint[], o: { manufacturer?: number; product?: number; sport?: number; subSport?: number } = {}): Uint8Array {
  const withDist = points.some((p) => p.distance !== undefined);
  const recordFields: [number, number, number][] = [
    [253, 4, 0x86], [0, 4, 0x85], [1, 4, 0x85], [2, 2, 0x84], [3, 1, 0x02], [4, 1, 0x02], [6, 2, 0x84], [7, 2, 0x84], [13, 1, 0x01],
    ...(withDist ? [[5, 4, 0x86] as [number, number, number]] : []),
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
    u32(Number.isFinite(p.lat) ? Math.round(p.lat / SEMI) | 0 : 0x7fffffff); // NaN = ohne GPS
    u32(Number.isFinite(p.lon) ? Math.round(p.lon / SEMI) | 0 : 0x7fffffff);
    u16(p.ele !== undefined ? Math.round((p.ele + 500) * 5) : 0xffff);
    u8(p.hr ?? 0xff);
    u8(p.cadence ?? 0xff);
    u16(p.speed !== undefined ? Math.round(p.speed * 1000) : 0xffff);
    u16(p.power ?? 0xffff);
    u8(p.temp !== undefined ? Math.round(p.temp) & 0xff : 0x7f);
    if (withDist) u32(p.distance !== undefined ? Math.round(p.distance * 100) : 0xffffffff);
  }
  if (o.sport !== undefined || o.subSport !== undefined) {
    def(2, 18, [[5, 1, 0x00], [6, 1, 0x00]]);
    u8(2); u8(o.sport ?? 0xff); u8(o.subSport ?? 0xff);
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

/** Eine Fahrt als FIT-Aktivitaet (1 Hz, ohne GPS). Werte, die fehlen, werden als ungueltig geschrieben. */
export interface FitRideInput {
  startedAt: number;
  /** 2 = Radfahren; sub_sport 6 = Indoor-Rad, 58 = virtuelle Aktivitaet, 7 = Strasse */
  subSport?: number;
  power?: ArrayLike<number>;
  hr?: ArrayLike<number>;
  cadence?: ArrayLike<number>;
  /** km/h */
  speedKmh?: ArrayLike<number>;
  /** m */
  ele?: ArrayLike<number>;
  sec: number;
  /** FTP zum Zeitpunkt der Fahrt (Schwellenleistung in der Session) */
  ftp?: number;
  np?: number; tss?: number; intensityFactor?: number;
}

/**
 * Vollstaendige FIT-Aktivitaet: file_id, event (Start), records, event (Stop), lap, session, activity –
 * so, wie Garmin Connect, Strava, TrainingPeaks und intervals.icu sie erwarten.
 */
export function encodeFitRide(r: FitRideInput): Uint8Array {
  const body: number[] = [];
  const u8 = (v: number) => body.push(v & 0xff);
  const u16 = (v: number) => { u8(v); u8(v >> 8); };
  const u32 = (v: number) => { u16(v & 0xffff); u16((v >>> 16) & 0xffff); };
  type F = [num: number, size: 1 | 2 | 4, type: number];
  const ENUM = 0x00, U8 = 0x02, U16 = 0x84, U32 = 0x86;
  const def = (local: number, global: number, fields: F[]) => {
    u8(0x40 | local); u8(0); u8(0); u16(global); u8(fields.length);
    for (const [n, sz, t] of fields) { u8(n); u8(sz); u8(t); }
  };
  const put = (sz: 1 | 2 | 4, v: number | undefined) => {
    const ok = v !== undefined && Number.isFinite(v);
    if (sz === 1) u8(ok ? Math.max(0, Math.min(254, Math.round(v!))) : 0xff);
    else if (sz === 2) u16(ok ? Math.max(0, Math.min(65534, Math.round(v!))) : 0xffff);
    else u32(ok ? Math.max(0, Math.min(0xfffffffe, Math.round(v!))) : 0xffffffff);
  };
  const msg = (local: number, fields: F[], values: (number | undefined)[]) => { u8(local); fields.forEach(([, sz], i) => put(sz, values[i])); };
  const ts = (ms: number) => Math.round(ms / 1000) - FIT_EPOCH_S;
  const n = Math.max(0, Math.floor(r.sec));
  const t0 = ts(r.startedAt), tEnd = t0 + Math.max(0, n - 1);
  const at = (a: ArrayLike<number> | undefined, i: number) => (a && i < a.length ? a[i] : undefined);
  const stats = (a: ArrayLike<number> | undefined, skipZero = false) => {
    if (!a || !a.length) return { avg: undefined, max: undefined };
    let s = 0, m = 0, c = 0;
    for (let i = 0; i < Math.min(n, a.length); i++) { const v = a[i]!; if (skipZero && v <= 0) continue; s += v; c++; if (v > m) m = v; }
    return c ? { avg: s / c, max: m } : { avg: undefined, max: undefined };
  };

  const fileId: F[] = [[0, 1, ENUM], [1, 2, U16], [2, 2, U16], [4, 4, U32]];
  def(0, 0, fileId); msg(0, fileId, [4, 255, 0, t0]);
  const event: F[] = [[253, 4, U32], [0, 1, ENUM], [1, 1, ENUM]];
  def(1, 21, event); msg(1, event, [t0, 0, 0]); // Timer Start
  const rec: F[] = [[253, 4, U32], [7, 2, U16], [3, 1, U8], [4, 1, U8], [6, 2, U16], [5, 4, U32], ...(r.ele ? [[2, 2, U16] as F] : [])];
  def(2, 20, rec);
  let dist = 0;
  for (let i = 0; i < n; i++) {
    const kmh = at(r.speedKmh, i);
    if (kmh !== undefined) dist += kmh / 3.6;
    const hr = at(r.hr, i), cad = at(r.cadence, i), e = at(r.ele, i);
    msg(2, rec, [t0 + i, at(r.power, i), hr && hr > 0 ? hr : undefined, cad, kmh !== undefined ? (kmh / 3.6) * 1000 : undefined,
      r.speedKmh ? dist * 100 : undefined, ...(r.ele ? [e !== undefined ? (e + 500) * 5 : undefined] : [])]);
  }
  msg(1, event, [tEnd, 0, 4]); // Timer Stop (alle)

  const pw = stats(r.power), hr = stats(r.hr, true), cad = stats(r.cadence, true);
  let work: number | undefined;
  if (r.power) { work = 0; for (let i = 0; i < r.power.length; i++) work += r.power[i] ?? 0; }
  const totals = [n * 1000, n * 1000, r.speedKmh ? dist * 100 : undefined] as const;
  const lap: F[] = [[253, 4, U32], [2, 4, U32], [7, 4, U32], [8, 4, U32], [9, 4, U32], [19, 2, U16], [20, 2, U16], [15, 1, U8], [16, 1, U8], [17, 1, U8], [41, 4, U32], [0, 1, ENUM], [1, 1, ENUM], [25, 1, ENUM]];
  def(3, 19, lap);
  msg(3, lap, [tEnd, t0, ...totals, pw.avg, pw.max, hr.avg, hr.max, cad.avg, work, 9, 1, 2]);
  const ses: F[] = [[253, 4, U32], [2, 4, U32], [7, 4, U32], [8, 4, U32], [9, 4, U32], [5, 1, ENUM], [6, 1, ENUM], [20, 2, U16], [21, 2, U16],
    [16, 1, U8], [17, 1, U8], [18, 1, U8], [34, 2, U16], [35, 2, U16], [36, 2, U16], [45, 2, U16], [48, 4, U32], [25, 2, U16], [26, 2, U16], [0, 1, ENUM], [1, 1, ENUM]];
  def(4, 18, ses);
  msg(4, ses, [tEnd, t0, ...totals, 2, r.subSport ?? FIT_SUB_SPORT.indoorCycling, pw.avg, pw.max, hr.avg, hr.max, cad.avg,
    r.np, r.tss !== undefined ? r.tss * 10 : undefined, r.intensityFactor !== undefined ? r.intensityFactor * 1000 : undefined, r.ftp, work, 0, 1, 8, 1]);
  const act: F[] = [[253, 4, U32], [0, 4, U32], [1, 2, U16], [2, 1, ENUM], [3, 1, ENUM], [4, 1, ENUM]];
  def(5, 34, act);
  msg(5, act, [tEnd, n * 1000, 1, 0, 26, 1]);

  const out = new Uint8Array(14 + body.length + 2);
  const dv = new DataView(out.buffer);
  out[0] = 14; out[1] = 0x20; dv.setUint16(2, 2132, true); dv.setUint32(4, body.length, true);
  out.set([0x2e, 0x46, 0x49, 0x54], 8);
  dv.setUint16(12, fitCrc(out, 0, 12), true);
  out.set(body, 14);
  dv.setUint16(14 + body.length, fitCrc(out, 0, 14 + body.length), true);
  return out;
}

/**
 * FIT-Kursdatei (file_id.type = course) fuer Radcomputer (Wahoo ELEMNT, Garmin Edge):
 * file_id, course (Name, Radsport), lap (Gesamtwerte), event start/stop und records mit Position, Hoehe, Distanz.
 * Zeitstempel ergeben sich aus einer angenommenen Geschwindigkeit (nur fuer die Reihenfolge relevant).
 */
export function encodeFitCourse(points: TrackPoint[], name: string, o: { speedMs?: number; start?: number } = {}): Uint8Array {
  if (points.length < 2) throw new Error("Zu wenige Punkte für einen Kurs");
  const speed = o.speedMs ?? 7;
  const start = Math.round((o.start ?? Date.now()) / 1000) - FIT_EPOCH_S;
  const body: number[] = [];
  const u8 = (v: number) => body.push(v & 0xff);
  const u16 = (v: number) => { u8(v); u8(v >> 8); };
  const u32 = (v: number) => { u16(v & 0xffff); u16((v >>> 16) & 0xffff); };
  const def = (local: number, global: number, fields: [number, number, number][]) => {
    u8(0x40 | local); u8(0); u8(0); u16(global); u8(fields.length);
    for (const [n, s, t] of fields) { u8(n); u8(s); u8(t); }
  };
  const semi = (deg: number) => Math.round(deg / SEMI) | 0;
  // Strecke, Anstieg, Abstieg
  const dist = [0];
  let ascent = 0, descent = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!;
    const dLat = ((b.lat - a.lat) * Math.PI) / 180, dLon = ((b.lon - a.lon) * Math.PI) / 180;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
    dist.push(dist[i - 1]! + 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h))));
    const de = (b.ele ?? 0) - (a.ele ?? 0);
    if (de > 0) ascent += de; else descent -= de;
  }
  const total = dist[dist.length - 1]!;
  const end = start + Math.round(total / speed);
  const first = points[0]!, last = points[points.length - 1]!;
  const nameBytes = Array.from(new TextEncoder().encode(name)).slice(0, 31);

  def(0, 0, [[0, 1, 0x00], [1, 2, 0x84], [2, 2, 0x84], [4, 4, 0x86]]);
  u8(0); u8(6); u16(255); u16(0); u32(start); // type 6 = course
  def(1, 31, [[4, 1, 0x00], [5, 32, 0x07]]);
  u8(1); u8(2); for (let i = 0; i < 32; i++) u8(nameBytes[i] ?? 0); // sport 2 = Radsport
  def(2, 19, [[253, 4, 0x86], [2, 4, 0x86], [3, 4, 0x85], [4, 4, 0x85], [5, 4, 0x85], [6, 4, 0x85], [7, 4, 0x86], [8, 4, 0x86], [9, 4, 0x86], [21, 2, 0x84], [22, 2, 0x84]]);
  u8(2); u32(end); u32(start); u32(semi(first.lat)); u32(semi(first.lon)); u32(semi(last.lat)); u32(semi(last.lon));
  u32((end - start) * 1000); u32((end - start) * 1000); u32(Math.round(total * 100)); u16(Math.round(ascent)); u16(Math.round(descent));
  def(3, 21, [[253, 4, 0x86], [0, 1, 0x00], [1, 1, 0x00]]);
  u8(3); u32(start); u8(0); u8(0); // timer start
  def(4, 20, [[253, 4, 0x86], [0, 4, 0x85], [1, 4, 0x85], [2, 2, 0x84], [5, 4, 0x86]]);
  points.forEach((p, i) => {
    u8(4); u32(start + Math.round(dist[i]! / speed)); u32(semi(p.lat)); u32(semi(p.lon));
    u16(p.ele !== undefined ? Math.max(0, Math.round((p.ele + 500) * 5)) : 0xffff); u32(Math.round(dist[i]! * 100));
  });
  u8(3); u32(end); u8(0); u8(4); // timer stop_all
  const out = new Uint8Array(14 + body.length + 2);
  const dv = new DataView(out.buffer);
  out[0] = 14; out[1] = 0x20; dv.setUint16(2, 2132, true); dv.setUint32(4, body.length, true);
  out.set([0x2e, 0x46, 0x49, 0x54], 8);
  dv.setUint16(12, fitCrc(out, 0, 12), true);
  out.set(body, 14);
  dv.setUint16(14 + body.length, fitCrc(out, 0, 14 + body.length), true);
  return out;
}
