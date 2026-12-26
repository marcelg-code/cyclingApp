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
    const l = parseZwiftMessage(playMessage("left", ["down", "shiftDownLeft"]));
    expect(l.side).toBe("left");
    expect([...l.pressed].sort()).toEqual(["down", "shiftDownLeft"]);
  });
  it("Play wie in Zwift: links = runterschalten + Pfeile, rechts = hochschalten + A/B/Y/Z (Rohbytes)", () => {
    // Linke Play, Schalttaste (Feld 6) gedrueckt: 07 08 01 10 01 18 01 20 01 28 01 30 00 38 01
    const left = parseZwiftMessage(Uint8Array.from([0x07, 0x08, 0x01, 0x10, 0x01, 0x18, 0x01, 0x20, 0x01, 0x28, 0x01, 0x30, 0x00, 0x38, 0x01]));
    expect(left).toMatchObject({ side: "left" });
    expect([...left.pressed]).toEqual(["shiftDownLeft"]);
    // Rechte Play, Schalttaste + Y
    const right = parseZwiftMessage(Uint8Array.from([0x07, 0x08, 0x00, 0x10, 0x00, 0x18, 0x01, 0x20, 0x01, 0x28, 0x01, 0x30, 0x00, 0x38, 0x01]));
    expect(right).toMatchObject({ side: "right" });
    expect([...right.pressed].sort()).toEqual(["shiftUpRight", "y"]);
    // Pfeile nur links, Buchstaben nur rechts
    for (const k of ["up", "down", "left", "right"] as const) expect(parseZwiftMessage(playMessage("left", [k])).pressed.has(k)).toBe(true);
    for (const k of ["a", "b", "y", "z"] as const) expect(parseZwiftMessage(playMessage("right", [k])).pressed.has(k)).toBe(true);
  });
  it("Play: analoger Hebel ab Schwelle (sint32, beide Richtungen)", () => {
    expect([...parseZwiftMessage(playMessage("left", [], -100)).pressed]).toEqual(["paddleLeft"]);
    expect([...parseZwiftMessage(playMessage("right", [], 100)).pressed]).toEqual(["paddleRight"]);
    expect(parseZwiftMessage(playMessage("right", [], 20)).pressed.size).toBe(0); // leicht beruehrt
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
    expect(e.update(parseZwiftMessage(playMessage("left", ["shiftDownLeft"])))).toEqual(["shiftDownLeft"]);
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
  gatt: { connect: () => Promise<unknown> } = { connect: async () => ({ getPrimaryService: async () => ({ getCharacteristic: async (u: string) => this.char(u) }), disconnect() {} }) };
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
  it("Zwift Ride / Click v2: Dienst 0xFC82 statt des alten Dienstes, Tasten als Ride-Bitmaske", async () => {
    const mem = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v) });
    const dev = new FakeDevice();
    dev.name = "Zwift Click";
    const asked: unknown[] = [];
    dev.gatt = { connect: async () => ({
      getPrimaryService: async (svc: unknown) => {
        asked.push(svc);
        if (svc !== 0xfc82) throw new Error("NotFoundError");
        return { getCharacteristic: async (u: string) => dev.char(u) };
      },
      disconnect() {},
    }) };
    const c = new ZwiftController();
    const got: string[] = [];
    c.onButton((b) => got.push(b));
    await c.connect(dev as unknown as BluetoothDevice);
    expect(c.info.state).toBe("connected");
    expect(asked).toEqual([ZWIFT_UUID.service, 0xfc82]);
    dev.char(ZWIFT_UUID.async).emit(rideMessage(["shiftUpRight"]));
    dev.char(ZWIFT_UUID.async).emit(rideMessage([]));
    dev.char(ZWIFT_UUID.async).emit(rideMessage(["shiftDownLeft"]));
    expect(got).toEqual(["shiftUpRight", "shiftDownLeft"]);
    await c.disconnect();
  });
  it("Zwei Play-Controller: Seite wird erkannt, dasselbe Geraet nicht doppelt", async () => {
    const mem = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v) });
    const leftDev = Object.assign(new FakeDevice(), { id: "play-L", name: "Zwift Play" });
    const rightDev = Object.assign(new FakeDevice(), { id: "play-R", name: "Zwift Play" });
    const a = new ZwiftController("zwift-left"), b = new ZwiftController("zwift-right");
    const got: string[] = [];
    a.onButton((x) => got.push(x)); b.onButton((x) => got.push(x));
    await a.connect(leftDev as unknown as BluetoothDevice);
    b.excludeBluetoothId = "play-L";
    await b.connect(leftDev as unknown as BluetoothDevice);
    expect(b.info.state).toBe("error");
    expect(b.info.error).toMatch(/andere Seite/);
    await b.connect(rightDev as unknown as BluetoothDevice);
    expect(b.info.state).toBe("connected");
    leftDev.char(ZWIFT_UUID.async).emit(playMessage("left", ["shiftDownLeft"]));
    rightDev.char(ZWIFT_UUID.async).emit(playMessage("right", ["shiftUpRight"]));
    expect(got).toEqual(["shiftDownLeft", "shiftUpRight"]);
    expect([a.side, b.side]).toEqual(["left", "right"]);
    expect(JSON.parse(mem.get("rideapp.devices.v1")!).map((k: { id: string; slot: string }) => `${k.id}:${k.slot}`)).toEqual(["play-R:zwift-right", "play-L:zwift-left"]);
    await a.disconnect(); await b.disconnect();
  });
  it("Druecken und Loslassen werden getrennt gemeldet (fuer Halte-Befehle)", async () => {
    const s = new SimZwiftController();
    const ev: string[] = [];
    s.onButton((b) => ev.push(`down:${b}`)); s.onRelease((b) => ev.push(`up:${b}`));
    await s.connect();
    s.down("z"); s.down("z"); // gehalten: nur eine Druck-Flanke
    s.up("z");
    s.down("plus"); s.up("plus");
    expect(ev).toEqual(["down:z", "up:z", "down:plus", "up:plus"]);
  });
  it("Simulierter Controller erzeugt echte Protokoll-Meldungen", async () => {
    const s = new SimZwiftController();
    const got: string[] = [];
    s.onButton((b) => got.push(b));
    await s.connect();
    s.press("plus"); s.press("shiftUpRight"); s.press("a"); s.press("shiftDownLeft"); s.press("up"); s.press("paddleLeft");
    expect(got).toEqual(["plus", "shiftUpRight", "a", "shiftDownLeft", "up", "paddleLeft"]);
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
