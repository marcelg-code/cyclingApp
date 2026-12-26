import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CYCLING_POWER_MEASUREMENT, CYCLING_POWER_SERVICE, FEC_NOTIFY, FEC_SERVICE, FEC_WRITE, WAHOO_TRAINER_CHAR,
  cadenceFromCrank, fecMessage, fecTargetPower, fecTrackResistance, fecWindResistance, parseFec, parsePowerMeasurement, speedFromWheel,
  wahooErg, wahooGrade, wahooSimMode, wahooUnlock,
} from "./trainerProtocols";
import { FTMS_CONTROL_POINT, FTMS_SERVICE, FtmsTrainer, INDOOR_BIKE_DATA } from "./ftms";

const dv = (b: number[]) => new DataView(Uint8Array.from(b).buffer);
const le16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];

describe("Cycling Power Measurement", () => {
  it("liest Leistung, Rad- und Kurbeldaten", () => {
    // Flags: Rad (0x10) + Kurbel (0x20); 250 W; Rad 1000 Umdr. @ 2048; Kurbel 50 @ 1024
    const m = parsePowerMeasurement(dv([0x30, 0x00, ...le16(250), 0xe8, 0x03, 0, 0, ...le16(2048), ...le16(50), ...le16(1024)]));
    expect(m).toEqual({ powerW: 250, wheel: { revs: 1000, time: 2048 }, crank: { revs: 50, time: 1024 } });
  });
  it("ueberspringt Pedal-Balance und Drehmoment, verkraftet kurze Daten", () => {
    expect(parsePowerMeasurement(dv([0x25, 0x00, ...le16(180), 50, 0, 0, ...le16(10), ...le16(512)]))).toEqual({ powerW: 180, crank: { revs: 10, time: 512 } });
    expect(parsePowerMeasurement(dv([0x20, 0x00, 100, 0, 1]))).toEqual({ powerW: 100 });
    expect(parsePowerMeasurement(dv([0x00, 0x00]))).toBeNull();
  });
  it("Trittfrequenz und Tempo aus Umdrehungen, mit Ueberlauf", () => {
    expect(cadenceFromCrank({ revs: 10, time: 0 }, { revs: 11, time: 683 })).toBe(90); // 1 Umdr. in 0,667 s
    expect(cadenceFromCrank({ revs: 65535, time: 65000 }, { revs: 0, time: 65000 + 683 - 65536 })).toBe(90);
    expect(cadenceFromCrank({ revs: 10, time: 100 }, { revs: 10, time: 100 })).toBeNull(); // kein neues Ereignis
    expect(cadenceFromCrank(undefined, { revs: 10, time: 100 })).toBeNull();
    // 4 Radumdrehungen je Sekunde × 2,096 m = 30,2 km/h
    expect(speedFromWheel({ revs: 100, time: 0 }, { revs: 104, time: 2048 })).toBeCloseTo(30.2, 1);
  });
});

describe("Wahoo-Protokoll", () => {
  it("kodiert Entsperren, ERG, Simulation und Steigung", () => {
    expect([...wahooUnlock()]).toEqual([0x20, 0xee, 0xfc]);
    expect([...wahooErg(250)]).toEqual([0x42, 250, 0]);
    expect([...wahooErg(-5)]).toEqual([0x42, 0, 0]);
    expect([...wahooErg(99999)]).toEqual([0x42, ...le16(2000)]);
    expect([...wahooSimMode(85, 0.004, 0.51)]).toEqual([0x43, ...le16(8500), ...le16(40), ...le16(510)]);
    expect([...wahooGrade(0)]).toEqual([0x46, ...le16(32768)]);
    expect([...wahooGrade(100)]).toEqual([0x46, 0xff, 0xff]);
    expect([...wahooGrade(-500)]).toEqual([0x46, 0, 0]);
    expect([...wahooGrade(NaN)]).toEqual([0x46, ...le16(32768)]);
  });
});

describe("Tacx FE-C", () => {
  const checksumOk = (b: Uint8Array) => b.slice(0, 12).reduce((a, x) => a ^ x, 0) === b[12];
  it("baut Nachrichten mit Pruefsumme", () => {
    const m = fecMessage([0x31]);
    expect(m.length).toBe(13);
    expect([...m.slice(0, 5)]).toEqual([0xa4, 0x09, 0x4f, 0x05, 0x31]);
    expect(checksumOk(m)).toBe(true);
  });
  it("Zielleistung in 0,25 W, Steigung und Crr, Wind", () => {
    const p = fecTargetPower(250);
    expect([p[4], p[10], p[11]]).toEqual([0x31, ...le16(1000)]);
    const t = fecTrackResistance(5, 0.004);
    expect([t[4], t[9], t[10], t[11]]).toEqual([0x33, ...le16(20500), 80]);
    expect([...fecTrackResistance(-300).slice(9, 11)]).toEqual([0, 0]);
    const w = fecWindResistance(0.51, 0);
    expect([w[4], w[9], w[10], w[11]]).toEqual([0x32, 51, 127, 100]);
    for (const b of [p, t, w]) expect(checksumOk(b)).toBe(true);
  });
  it("liest Leistung/Trittfrequenz (0x19) und Tempo/HF (0x10), verwirft kaputte Nachrichten", () => {
    const msg = (page: number[]) => { const b = [0xa4, 0x09, 0x4e, 0x05, ...page]; b.push(b.reduce((a, x) => a ^ x, 0)); return dv(b); };
    expect(parseFec(msg([0x19, 1, 92, 0, 0, 0x2c, 0x01 | 0x30, 0]))).toEqual({ cadenceRpm: 92, powerW: 300 });
    expect(parseFec(msg([0x10, 25, 0, 0, ...le16(8333), 140, 0]))).toEqual({ speedKmh: 30, heartRate: 140 });
    const bad = msg([0x19, 1, 92, 0, 0, 0x2c, 0x01, 0]);
    bad.setUint8(12, bad.getUint8(12) ^ 0xff);
    expect(parseFec(bad)).toBeNull();
    expect(parseFec(dv([0xa4, 1, 2]))).toBeNull();
  });
});

// ---- Nachgebauter Bluetooth-Stack mit festgelegten Diensten ----
class Char extends EventTarget {
  value: DataView | null = null;
  writes: number[][] = [];
  failWrites = 0;
  constructor(private uuid: string | number) { super(); }
  async startNotifications() { return this; }
  async writeValue(b: Uint8Array) {
    if (this.failWrites > 0) { this.failWrites--; throw new Error("GATT-Fehler"); }
    this.writes.push([...b]);
    if (this.uuid === FTMS_CONTROL_POINT) queueMicrotask(() => this.emit([0x80, b[0]!, 0x01]));
  }
  emit(bytes: number[]) { this.value = dv(bytes); this.dispatchEvent(new Event("characteristicvaluechanged")); }
}
class Dev extends EventTarget {
  chars = new Map<string | number, Char>();
  constructor(public id: string, public name: string, private services: Record<string, (string | number)[]>) { super(); }
  char(u: string | number) { if (!this.chars.has(u)) this.chars.set(u, new Char(u)); return this.chars.get(u)!; }
  gatt = {
    connect: async () => ({
      disconnect: () => {},
      getPrimaryService: async (s: string | number) => {
        const list = this.services[String(s)];
        if (!list) throw new Error("NotFoundError");
        return { getCharacteristic: async (u: string | number) => { if (!list.includes(u)) throw new Error("NotFoundError"); return this.char(u); } };
      },
    }),
  };
}
const asBt = (d: Dev) => d as unknown as BluetoothDevice;
const mem = new Map<string, string>();
beforeEach(() => { mem.clear(); vi.stubGlobal("localStorage", { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v) }); });
afterEach(() => vi.unstubAllGlobals());

describe("Trainer: Protokoll automatisch erkennen", () => {
  it("FTMS hat Vorrang, auch wenn Cycling Power daneben angeboten wird (KICKR mit aktueller Firmware)", async () => {
    const d = new Dev("k", "KICKR CORE", { [FTMS_SERVICE]: [FTMS_CONTROL_POINT, INDOOR_BIKE_DATA], [CYCLING_POWER_SERVICE]: [CYCLING_POWER_MEASUREMENT, WAHOO_TRAINER_CHAR] });
    const t = new FtmsTrainer();
    await t.connect(asBt(d));
    expect(t.protocol).toBe("ftms");
    expect(t.info).toMatchObject({ state: "connected", protocol: "FTMS" });
    expect(await t.setTargetPower(200)).toBe(true);
    expect(d.char(WAHOO_TRAINER_CHAR).writes).toEqual([]);
  });

  it("aelterer KICKR ohne FTMS: Wahoo-Protokoll – entsperren, ERG, Simulation, Messwerte", async () => {
    const d = new Dev("w", "KICKR SNAP 1234", { [CYCLING_POWER_SERVICE]: [CYCLING_POWER_MEASUREMENT, WAHOO_TRAINER_CHAR] });
    const t = new FtmsTrainer();
    await t.connect(asBt(d));
    expect(t.protocol).toBe("wahoo");
    expect(t.info.protocol).toBe("Wahoo-Protokoll");
    const w = d.char(WAHOO_TRAINER_CHAR);
    expect(w.writes[0]).toEqual([0x20, 0xee, 0xfc]);
    expect(await t.setTargetPower(230)).toBe(true);
    expect(w.writes.at(-1)).toEqual([0x42, 230, 0]);
    expect(t.info.values.targetPower).toBe(230);
    expect(await t.setSimulation(4, { crr: 0.005, cw: 0.4 })).toBe(true);
    expect(w.writes.at(-2)?.[0]).toBe(0x43); // Simulationsmodus einmal einrichten
    expect(w.writes.at(-1)).toEqual([...wahooGrade(4)]);
    await t.setSimulation(5);
    expect(w.writes.at(-1)).toEqual([...wahooGrade(5)]);
    expect(w.writes.filter((x) => x[0] === 0x43)).toHaveLength(1);
    // Leistung + Kurbel → Trittfrequenz
    const m = d.char(CYCLING_POWER_MEASUREMENT);
    m.emit([0x20, 0, ...le16(210), ...le16(10), ...le16(0)]);
    m.emit([0x20, 0, ...le16(215), ...le16(11), ...le16(683)]);
    expect(t.info.values).toMatchObject({ power: 215, cadence: 90 });
  });

  it("Schreibfehler wird einmal wiederholt, danach verstaendlicher Fehler", async () => {
    const d = new Dev("w2", "KICKR", { [CYCLING_POWER_SERVICE]: [CYCLING_POWER_MEASUREMENT, WAHOO_TRAINER_CHAR] });
    const t = new FtmsTrainer();
    await t.connect(asBt(d));
    d.char(WAHOO_TRAINER_CHAR).failWrites = 1;
    expect(await t.setTargetPower(150)).toBe(true);
    d.char(WAHOO_TRAINER_CHAR).failWrites = 2;
    expect(await t.setTargetPower(160)).toBe(false);
    expect(t.info.error).toMatch(/160 W nicht übernommen/);
  });

  it("Tacx FE-C: Zielleistung, Steigung mit Wind/Crr, Messwerte", async () => {
    const d = new Dev("t", "Tacx Flux 2 12345", { [FEC_SERVICE]: [FEC_NOTIFY, FEC_WRITE] });
    const t = new FtmsTrainer();
    await t.connect(asBt(d));
    expect(t.protocol).toBe("fec");
    expect(await t.setTargetPower(250)).toBe(true);
    const w = d.char(FEC_WRITE);
    expect(w.writes.at(-1)).toEqual([...fecTargetPower(250)]);
    expect(await t.setSimulation(6, { crr: 0.004, cw: 0.45 })).toBe(true);
    expect(w.writes.slice(-2)).toEqual([[...fecWindResistance(0.45)], [...fecTrackResistance(6, 0.004)]]);
    const rx = d.char(FEC_NOTIFY);
    const b = [0xa4, 0x09, 0x4e, 0x05, 0x19, 1, 88, 0, 0, 0xf0, 0x00, 0];
    b.push(b.reduce((a, x) => a ^ x, 0));
    rx.emit(b);
    expect(t.info.values).toMatchObject({ power: 240, cadence: 88 });
  });

  it("Leistungsmesser ohne Steuerung: Messwerte ja, Zielwatt abgelehnt mit Hinweis", async () => {
    const d = new Dev("p", "Assioma", { [CYCLING_POWER_SERVICE]: [CYCLING_POWER_MEASUREMENT] });
    const t = new FtmsTrainer();
    await t.connect(asBt(d));
    expect(t.protocol).toBe("power");
    expect(t.info.state).toBe("connected");
    d.char(CYCLING_POWER_MEASUREMENT).emit([0, 0, ...le16(199)]);
    expect(t.info.values.power).toBe(199);
    expect(await t.setTargetPower(200)).toBe(false);
    expect(await t.setSimulation(3)).toBe(false);
    expect(t.info.error).toMatch(/nicht unterstützt/);
  });

  it("Geraet ohne bekannten Dienst: klare Fehlermeldung", async () => {
    const d = new Dev("x", "Unbekannt", {});
    const t = new FtmsTrainer();
    await t.connect(asBt(d));
    expect(t.info.state).toBe("error");
    expect(t.info.error).toMatch(/Kein unterstützter Trainer-Dienst/);
  });
});
