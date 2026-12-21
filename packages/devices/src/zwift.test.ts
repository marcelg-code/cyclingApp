import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ButtonEdges, RIDE_ON, SimZwiftController, ZWIFT_UUID, ZwiftController, clickMessage, parseZwiftMessage, playMessage, readProto, rideMessage,
} from "./zwift";
import { SimTrainer } from "./simulators";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("Zwift-Protokoll", () => {
  it("Protobuf-Varints (auch 32-Bit-Masken)", () => {
    const m = readProto(Uint8Array.from([0x08, 0xff, 0xff, 0xff, 0xff, 0x0f, 0x10, 0x01]));
    expect(m.get(1)).toEqual([0xffffffff]);
    expect(m.get(2)).toEqual([1]);
  });
  it("Click: + und − (0 = gedrueckt)", () => {
    expect([...parseZwiftMessage(clickMessage(true, false)).pressed]).toEqual(["plus"]);
    expect([...parseZwiftMessage(clickMessage(false, true)).pressed]).toEqual(["minus"]);
    expect(parseZwiftMessage(clickMessage(false, false)).pressed.size).toBe(0);
    // Rohbytes wie vom Geraet: 37 08 00 10 01 = Plus gedrueckt
    expect([...parseZwiftMessage(Uint8Array.from([0x37, 0x08, 0x00, 0x10, 0x01])).pressed]).toEqual(["plus"]);
  });
  it("Play: Seiten und Tasten", () => {
    const r = parseZwiftMessage(playMessage("right", ["a", "shiftUpRight"]));
    expect(r).toMatchObject({ kind: "play", side: "right" });
    expect([...r.pressed].sort()).toEqual(["a", "shiftUpRight"]);
    const l = parseZwiftMessage(playMessage("left", ["down", "shiftUpLeft"]));
    expect(l.side).toBe("left");
    expect([...l.pressed].sort()).toEqual(["down", "shiftUpLeft"]);
  });
  it("Ride: Bitmaske active-low, mehrere Tasten gleichzeitig", () => {
    const r = parseZwiftMessage(rideMessage(["shiftUpRight", "a", "z"]));
    expect([...r.pressed].sort()).toEqual(["a", "shiftUpRight", "z"]);
    expect(parseZwiftMessage(rideMessage([])).pressed.size).toBe(0);
  });
  it("Akku, RideOn-Antwort, unbekannte/kaputte Meldungen", () => {
    expect(parseZwiftMessage(Uint8Array.from([0x19, 0x08, 0x00, 0x10, 0x55]))).toMatchObject({ kind: "battery", battery: 85 });
    expect(parseZwiftMessage(Uint8Array.from([...RIDE_ON, 2, 4])).kind).toBe("rideOn");
    expect(parseZwiftMessage(Uint8Array.from([0x37, 0x08])).kind).toBe("other");
    expect(parseZwiftMessage(Uint8Array.from([0x99])).kind).toBe("other");
  });
  it("Flankenerkennung: Halten loest nur einmal aus, Play-Seiten getrennt", () => {
    const e = new ButtonEdges();
    expect(e.update(parseZwiftMessage(clickMessage(true, false)))).toEqual(["plus"]);
    expect(e.update(parseZwiftMessage(clickMessage(true, false)))).toEqual([]); // gehalten
    expect(e.update(parseZwiftMessage(clickMessage(false, false)))).toEqual([]);
    expect(e.update(parseZwiftMessage(clickMessage(true, false)))).toEqual(["plus"]);
    expect(e.update(parseZwiftMessage(playMessage("left", ["shiftUpLeft"])))).toEqual(["shiftUpLeft"]);
    expect(e.update(parseZwiftMessage(playMessage("right", ["shiftUpRight"])))).toEqual(["shiftUpRight"]);
  });
});

// ---- nachgebauter Bluetooth-Stack ----
class FakeChar extends EventTarget {
  value: DataView | null = null;
  writes: number[][] = [];
  async startNotifications() { return this; }
  async writeValue(b: Uint8Array) { this.writes.push([...b]); }
  emit(bytes: Uint8Array) { this.value = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); this.dispatchEvent(new Event("characteristicvaluechanged")); }
}
class FakeDevice extends EventTarget {
  id = "zc-1"; name = "Zwift Click";
  chars = new Map<string, FakeChar>();
  char(u: string) { if (!this.chars.has(u)) this.chars.set(u, new FakeChar()); return this.chars.get(u)!; }
  gatt = { connect: async () => ({ getPrimaryService: async () => ({ getCharacteristic: async (u: string) => this.char(u) }), disconnect() {} }) };
}

describe("Zwift-Treiber", () => {
  it("Handshake RideOn, Keepalive, Tasten und Akku", async () => {
    vi.useFakeTimers();
    const mem = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v) });
    const dev = new FakeDevice();
    const c = new ZwiftController();
    const got: string[] = [];
    c.onButton((b) => got.push(b));
    await c.connect(dev as unknown as BluetoothDevice);
    expect(c.info.state).toBe("connected");
    expect(dev.char(ZWIFT_UUID.syncRx).writes[0]).toEqual([...RIDE_ON]);
    await vi.advanceTimersByTimeAsync(9000);
    expect(dev.char(ZWIFT_UUID.syncRx).writes.length).toBe(1 + 3); // Keepalive alle 3 s
    dev.char(ZWIFT_UUID.async).emit(clickMessage(true, false));
    dev.char(ZWIFT_UUID.async).emit(clickMessage(false, false));
    dev.char(ZWIFT_UUID.async).emit(clickMessage(false, true));
    dev.char(ZWIFT_UUID.async).emit(Uint8Array.from([0x19, 0x10, 0x4b]));
    expect(got).toEqual(["plus", "minus"]);
    expect(c.info.battery).toBe(75);
    expect(c.lastButton).toBe("minus");
    await c.disconnect();
    await vi.advanceTimersByTimeAsync(9000);
    expect(dev.char(ZWIFT_UUID.syncRx).writes.length).toBe(4); // Keepalive gestoppt
  });
  it("Simulierter Controller erzeugt echte Protokoll-Meldungen", async () => {
    const s = new SimZwiftController();
    const got: string[] = [];
    s.onButton((b) => got.push(b));
    await s.connect();
    s.press("plus"); s.press("shiftUpRight"); s.press("a");
    expect(got).toEqual(["plus", "shiftUpRight", "a"]);
  });
});

describe("Simulationsmodus (SIM)", () => {
  it("Simulator: Leistung folgt der Steigung, ERG schaltet zurueck", async () => {
    vi.useFakeTimers();
    const t = new SimTrainer();
    await t.connect();
    await t.setSimulation(0);
    await vi.advanceTimersByTimeAsync(1000);
    const flat = t.info.values.power!;
    await t.setSimulation(8);
    await vi.advanceTimersByTimeAsync(1000);
    expect(t.info.values.power!).toBeGreaterThan(flat + 80);
    await t.setTargetPower(200);
    await vi.advanceTimersByTimeAsync(1000);
    expect(Math.abs(t.info.values.power! - 200)).toBeLessThan(10);
    await t.disconnect();
  });
});
