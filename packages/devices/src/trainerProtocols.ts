/**
 * Weitere Trainer-Protokolle neben FTMS (rein, ohne Bluetooth-Zugriff – alles per Unit-Test abgedeckt):
 * - Cycling Power Service (0x1818): Leistung + Trittfrequenz/Tempo aus Umdrehungen (Leistungsmesser, Trainer ohne Steuerung)
 * - Wahoo-Trainer-Steuerung (eigene Characteristic im Cycling Power Service): aeltere KICKR/SNAP/CORE ohne FTMS-Firmware
 * - Tacx FE-C ueber Bluetooth (ANT+-FE-C-Seiten in einem BLE-Dienst): aeltere Tacx-Trainer (NEO, Flux, Vortex, …)
 * Moderne Trainer (KICKR ab Firmware 2020, Zwift Hub, Tacx NEO 2T, Elite, Saris, JetBlack …) sprechen FTMS.
 */

export const CYCLING_POWER_SERVICE = 0x1818;
export const CYCLING_POWER_MEASUREMENT = 0x2a63;
export const WAHOO_TRAINER_CHAR = "a026e005-0a7d-4ab3-97fa-f1500f9feb8b";
export const FEC_SERVICE = "6e40fec1-b5a3-f393-e0a9-e50e24dcca9e";
export const FEC_NOTIFY = "6e40fec2-b5a3-f393-e0a9-e50e24dcca9e";
export const FEC_WRITE = "6e40fec3-b5a3-f393-e0a9-e50e24dcca9e";

export type TrainerProtocol = "ftms" | "wahoo" | "fec" | "power";

export const PROTOCOL_LABEL: Record<TrainerProtocol, string> = {
  ftms: "FTMS", wahoo: "Wahoo-Protokoll", fec: "Tacx FE-C", power: "nur Leistung (keine Steuerung)",
};

// ---------- Cycling Power Measurement (0x2A63) ----------

export interface PowerMeasurement {
  powerW: number;
  /** kumulierte Kurbelumdrehungen (uint16) und Zeit des letzten Ereignisses (1/1024 s, uint16) */
  crank?: { revs: number; time: number };
  /** kumulierte Radumdrehungen (uint32) und Zeit (1/2048 s, uint16) */
  wheel?: { revs: number; time: number };
}

/** Parst die Cycling Power Measurement. null bei zu kurzen/ungueltigen Daten. */
export function parsePowerMeasurement(dv: DataView): PowerMeasurement | null {
  if (dv.byteLength < 4) return null;
  const flags = dv.getUint16(0, true);
  const out: PowerMeasurement = { powerW: dv.getInt16(2, true) };
  let o = 4;
  const need = (n: number) => o + n <= dv.byteLength;
  if (flags & 0x0001) o += 1; // Pedal Power Balance
  if (flags & 0x0004) o += 2; // Accumulated Torque
  if (flags & 0x0010) {
    if (!need(6)) return out;
    out.wheel = { revs: dv.getUint32(o, true), time: dv.getUint16(o + 4, true) };
    o += 6;
  }
  if (flags & 0x0020) {
    if (!need(4)) return out;
    out.crank = { revs: dv.getUint16(o, true), time: dv.getUint16(o + 2, true) };
    o += 4;
  }
  return out;
}

/**
 * Trittfrequenz bzw. Tempo aus zwei aufeinanderfolgenden Umdrehungs-Zaehlerstaenden (mit Ueberlauf).
 * Liefert null, wenn kein neues Ereignis vorliegt (gleiche Zeit) – dann gilt der alte Wert weiter.
 */
export function revsRate(prev: { revs: number; time: number } | undefined, cur: { revs: number; time: number }, revsMod: number, ticksPerSec: number): number | null {
  if (!prev) return null;
  const dRev = (cur.revs - prev.revs + revsMod) % revsMod;
  const dT = ((cur.time - prev.time + 65536) % 65536) / ticksPerSec;
  if (dT <= 0) return null;
  if (dRev === 0) return 0;
  const rate = dRev / dT; // Umdrehungen je Sekunde
  return Number.isFinite(rate) ? rate : null;
}

/** Trittfrequenz (rpm) aus Kurbeldaten, begrenzt auf plausible Werte. */
export function cadenceFromCrank(prev: PowerMeasurement["crank"], cur: NonNullable<PowerMeasurement["crank"]>): number | null {
  const r = revsRate(prev, cur, 65536, 1024);
  return r === null ? null : Math.min(250, Math.round(r * 60));
}

/** Tempo (km/h) aus Raddaten bei Radumfang circM (Standard 2,096 m = 700×25C). */
export function speedFromWheel(prev: PowerMeasurement["wheel"], cur: NonNullable<PowerMeasurement["wheel"]>, circM = 2.096): number | null {
  const r = revsRate(prev, cur, 2 ** 32, 2048);
  return r === null ? null : Math.min(120, Math.round(r * circM * 3.6 * 10) / 10);
}

// ---------- Wahoo-Trainer-Steuerung ----------

export const WAHOO_OP = { unlock: 0x20, erg: 0x42, sim: 0x43, crr: 0x44, wind: 0x45, grade: 0x46 } as const;

/** Entsperren – muss einmal nach dem Verbinden geschrieben werden. */
export const wahooUnlock = () => Uint8Array.of(WAHOO_OP.unlock, 0xee, 0xfc);

const u16 = (op: number, v: number) => {
  const b = new Uint8Array(3);
  b[0] = op;
  new DataView(b.buffer).setUint16(1, Math.max(0, Math.min(65535, Math.round(Number.isFinite(v) ? v : 0))), true);
  return b;
};

/** ERG: Zielleistung in W (uint16). */
export const wahooErg = (watts: number) => u16(WAHOO_OP.erg, Math.min(2000, watts));

/** Simulationsmodus: Gesamtgewicht (kg × 100), Crr (× 10000), Luftwiderstandsbeiwert Cw (kg/m × 1000). */
export function wahooSimMode(weightKg: number, crr: number, cw: number): Uint8Array {
  const b = new Uint8Array(7);
  const dv = new DataView(b.buffer);
  const c = (x: number, d: number) => Math.max(0, Math.min(65535, Math.round(Number.isFinite(x) ? x : d)));
  b[0] = WAHOO_OP.sim;
  dv.setUint16(1, c(weightKg * 100, 8500), true);
  dv.setUint16(3, c(crr * 10000, 40), true);
  dv.setUint16(5, c(cw * 1000, 510), true);
  return b;
}

/** Steigung: −100 … +100 % auf 0 … 65535 abgebildet ((g + 1) · 65535 / 2, g als Anteil). */
export function wahooGrade(gradePercent: number): Uint8Array {
  const g = Math.max(-1, Math.min(1, (Number.isFinite(gradePercent) ? gradePercent : 0) / 100));
  return u16(WAHOO_OP.grade, ((g + 1) * 65535) / 2);
}

// ---------- Tacx FE-C ueber Bluetooth ----------

/** ANT-Nachricht „Acknowledged Data“ (0x4F) auf Kanal 5 mit einer 8-Byte-Datenseite; letzte Stelle = XOR-Pruefsumme. */
export function fecMessage(page: number[]): Uint8Array {
  const data = page.slice(0, 8);
  while (data.length < 8) data.push(0xff);
  const msg = [0xa4, 0x09, 0x4f, 0x05, ...data];
  msg.push(msg.reduce((a, b) => a ^ b, 0));
  return Uint8Array.from(msg);
}

/** Seite 0x31: Zielleistung in 0,25 W. */
export function fecTargetPower(watts: number): Uint8Array {
  const v = Math.max(0, Math.min(4000, Math.round(Number.isFinite(watts) ? watts : 0))) * 4;
  return fecMessage([0x31, 0xff, 0xff, 0xff, 0xff, 0xff, v & 0xff, (v >> 8) & 0xff]);
}

/** Seite 0x33: Steigung ((% + 200) / 0,01) und Rollwiderstand (Crr / 5·10⁻⁵). */
export function fecTrackResistance(gradePercent: number, crr = 0.004): Uint8Array {
  const g = Math.max(-200, Math.min(200, Number.isFinite(gradePercent) ? gradePercent : 0));
  const v = Math.round((g + 200) * 100);
  const c = Math.max(0, Math.min(254, Math.round((Number.isFinite(crr) ? crr : 0.004) / 0.00005)));
  return fecMessage([0x33, 0xff, 0xff, 0xff, 0xff, v & 0xff, (v >> 8) & 0xff, c]);
}

/** Seite 0x32: Luftwiderstandsbeiwert (kg/m in 0,01), Wind (km/h + 127), Windschatten-Faktor 1,0. */
export function fecWindResistance(cw = 0.51, windMs = 0): Uint8Array {
  const k = Math.max(0, Math.min(186, Math.round((Number.isFinite(cw) ? cw : 0.51) * 100)));
  const w = Math.max(0, Math.min(254, Math.round((Number.isFinite(windMs) ? windMs : 0) * 3.6) + 127));
  return fecMessage([0x32, 0xff, 0xff, 0xff, 0xff, k, w, 100]);
}

export interface FecData { powerW?: number; cadenceRpm?: number; speedKmh?: number; heartRate?: number }

/**
 * Eingehende FE-C-Nachricht (Broadcast 0x4E/Ack 0x4F, Seite in Byte 4). Ausgewertet: 0x10 (Tempo, HF) und 0x19 (Leistung, Trittfrequenz).
 * Ungueltige Pruefsumme oder zu kurze Nachricht → null.
 */
export function parseFec(dv: DataView): FecData | null {
  if (dv.byteLength < 13 || dv.getUint8(0) !== 0xa4) return null;
  let x = 0;
  for (let i = 0; i < 12; i++) x ^= dv.getUint8(i);
  if (x !== dv.getUint8(12)) return null;
  const page = dv.getUint8(4);
  if (page === 0x10) {
    const speed = dv.getUint16(8, true); // 0,001 m/s
    const hr = dv.getUint8(10);
    return { speedKmh: speed === 0xffff ? undefined : Math.round(speed * 0.0036 * 10) / 10, heartRate: hr > 0 && hr < 0xff ? hr : undefined };
  }
  if (page === 0x19) {
    const cad = dv.getUint8(6);
    const power = dv.getUint16(9, true) & 0x0fff;
    return { cadenceRpm: cad === 0xff ? undefined : cad, powerW: power === 0x0fff ? undefined : power };
  }
  return {};
}
