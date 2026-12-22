import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FtmsTrainer, FTMS_CONTROL_POINT, INDOOR_BIKE_DATA } from "./ftms";
import { HeartRateSensor } from "./heartRate";
import { SimTrainer } from "./simulators";
import { forgetDevice, knownDevices, permittedDevices, rememberDevice } from "./ble";

// ---- Nachgebauter Web-Bluetooth-Stack ----
class FakeChar extends EventTarget {
  value: DataView | null = null;
  writes: number[][] = [];
  constructor(private uuid: string | number, private dev: FakeDevice) { super(); }
  async startNotifications() { return this; }
  async writeValue(b: Uint8Array) {
    this.writes.push([...b]);
    if (this.uuid === FTMS_CONTROL_POINT) {
      if (this.dev.hang) return new Promise<void>(() => {}); // Windows-BLE-Stack haengt beim Schreiben
      if (this.dev.silent > 0) { this.dev.silent--; return; } // Antwort geht verloren
      const notPermitted = this.dev.rejectControl || this.dev.revokeOnce.delete(b[0]!);
      queueMicrotask(() => { this.value = new DataView(new Uint8Array([0x80, b[0]!, notPermitted ? 0x05 : 0x01]).buffer); this.dispatchEvent(new Event("characteristicvaluechanged")); });
    }
  }
  emit(bytes: number[]) { this.value = new DataView(new Uint8Array(bytes).buffer); this.dispatchEvent(new Event("characteristicvaluechanged")); }
}
class FakeDevice extends EventTarget {
  connected = false;
  failConnects = 0;
  connects = 0;
  rejectControl = false;
  /** diese Opcodes einmal mit „Steuerung nicht erlaubt“ beantworten */
  revokeOnce = new Set<number>();
  /** so viele Befehle ohne Antwort */
  silent = 0;
  hang = false;
  chars = new Map<string | number, FakeChar>();
  constructor(public id: string, public name: string) { super(); }
  char(uuid: string | number) { if (!this.chars.has(uuid)) this.chars.set(uuid, new FakeChar(uuid, this)); return this.chars.get(uuid)!; }
  gatt = {
    connect: async () => {
      this.connects++;
      if (this.failConnects > 0) { this.failConnects--; throw new Error("nicht in Reichweite"); }
      this.connected = true;
      this.chars.clear(); // neue Objekte nach jedem Verbinden, wie im Browser
      return { getPrimaryService: async () => ({ getCharacteristic: async (u: string | number) => this.char(u) }), disconnect: () => { this.connected = false; } };
    },
  };
  drop() { this.connected = false; this.dispatchEvent(new Event("gattserverdisconnected")); }
}

const mem = new Map<string, string>();
beforeEach(() => {
  mem.clear();
  vi.stubGlobal("localStorage", { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const asBt = (d: FakeDevice) => d as unknown as BluetoothDevice;
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

describe("Herzfrequenz-Treiber", () => {
  it("verbindet bekanntes Geraet ohne Dialog, merkt es sich, liest Werte", async () => {
    const dev = new FakeDevice("hr-1", "Forerunner 965");
    const hr = new HeartRateSensor();
    await hr.connect(asBt(dev));
    expect(hr.info).toMatchObject({ state: "connected", name: "Forerunner 965", bluetoothId: "hr-1" });
    dev.char("heart_rate_measurement").emit([0, 142]);
    expect(hr.info.values.heartRate).toBe(142);
    expect(knownDevices()).toMatchObject([{ role: "heartRate", id: "hr-1", name: "Forerunner 965" }]);
  });

  it("verbindet nach Abbruch automatisch neu (Backoff), gibt nach 5 Versuchen auf", async () => {
    vi.useFakeTimers();
    const dev = new FakeDevice("hr-2", "HRM");
    const hr = new HeartRateSensor();
    await hr.connect(asBt(dev));
    dev.failConnects = 1;
    dev.drop();
    expect(hr.info).toMatchObject({ state: "reconnecting", reconnectAttempt: 1 });
    await vi.advanceTimersByTimeAsync(1000); // Versuch 1 scheitert
    expect(hr.info).toMatchObject({ state: "reconnecting", reconnectAttempt: 2 });
    await vi.advanceTimersByTimeAsync(2000); // Versuch 2 klappt
    expect(hr.info.state).toBe("connected");
    dev.char("heart_rate_measurement").emit([0, 150]);
    expect(hr.info.values.heartRate).toBe(150);

    dev.failConnects = 99;
    dev.drop();
    await vi.advanceTimersByTimeAsync(31_000);
    expect(hr.info.state).toBe("error");
    expect(dev.connects).toBe(1 + 2 + 5); // erst, 1 Fehlversuch + Erfolg, dann 5 Fehlversuche
  });

  it("manuelles Trennen loest keinen Reconnect aus", async () => {
    vi.useFakeTimers();
    const dev = new FakeDevice("hr-3", "HRM");
    const hr = new HeartRateSensor();
    await hr.connect(asBt(dev));
    await hr.disconnect();
    dev.drop();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(hr.info.state).toBe("disconnected");
    expect(dev.connects).toBe(1);
  });
});

describe("FTMS-Treiber (KICKR)", () => {
  it("uebernimmt Steuerung, liest Leistung, stellt ERG-Ziel nach Reconnect wieder her", async () => {
    vi.useFakeTimers();
    const dev = new FakeDevice("kickr-1", "KICKR CORE 1234");
    const t = new FtmsTrainer();
    const p = t.connect(asBt(dev));
    await flush(); await vi.advanceTimersByTimeAsync(10); await p;
    expect(t.info).toMatchObject({ state: "connected", name: "KICKR CORE 1234" });
    expect(dev.char(FTMS_CONTROL_POINT).writes.map((w) => w[0])).toEqual([0x00, 0x07]); // requestControl, start
    dev.char(INDOOR_BIKE_DATA).emit([0x44, 0x00, 0x4e, 0x0c, 0xb0, 0x00, 0xd4, 0x00]);
    expect(t.info.values).toMatchObject({ power: 212, cadence: 88 });
    const sp = t.setTargetPower(230); await flush(); await sp;
    expect(t.targetPower).toBe(230);

    dev.drop();
    expect(t.info.state).toBe("reconnecting");
    await vi.advanceTimersByTimeAsync(1000); await flush(); await vi.advanceTimersByTimeAsync(10); await flush();
    expect(t.info.state).toBe("connected");
    const writes = dev.char(FTMS_CONTROL_POINT).writes;
    expect(writes.map((w) => w[0])).toEqual([0x00, 0x07, 0x05]); // nach Reconnect: Steuerung, Start, Zielwatt
    expect(writes[2]).toEqual([0x05, 230, 0]);
    expect(knownDevices()[0]).toMatchObject({ role: "trainer", id: "kickr-1" });
  });

  async function connected(id: string) {
    vi.useFakeTimers();
    const dev = new FakeDevice(id, "KICKR CORE");
    const t = new FtmsTrainer();
    const p = t.connect(asBt(dev));
    await flush(); await vi.advanceTimersByTimeAsync(10); await p;
    expect(t.info.state).toBe("connected");
    return { dev, t, cp: dev.char(FTMS_CONTROL_POINT) };
  }

  it("Zielwatt: bestaetigter Wert steht in values.targetPower", async () => {
    const { t, cp } = await connected("k-a");
    const ok = t.setTargetPower(180); await vi.advanceTimersByTimeAsync(10);
    expect(await ok).toBe(true);
    expect(t.info.values.targetPower).toBe(180);
    expect(cp.writes.at(-1)).toEqual([0x05, 180, 0]);
  });

  it("Steuerung verloren: fordert sie neu an und wiederholt das Zielwatt", async () => {
    const { dev, t, cp } = await connected("k-b");
    dev.revokeOnce.add(0x05);
    const ok = t.setTargetPower(210); await vi.advanceTimersByTimeAsync(50);
    expect(await ok).toBe(true);
    expect(cp.writes.slice(2).map((w) => w[0])).toEqual([0x05, 0x00, 0x07, 0x05]);
    expect(t.info.values.targetPower).toBe(210);
    expect(t.info.error).toBeUndefined();
  });

  it("verlorene Antwort: ein zweiter Versuch, dann weiter", async () => {
    const { dev, t, cp } = await connected("k-c");
    dev.silent = 1;
    const ok = t.setTargetPower(150); await vi.advanceTimersByTimeAsync(2100);
    expect(await ok).toBe(true);
    expect(cp.writes.slice(2).map((w) => w[0])).toEqual([0x05, 0x05]);
  });

  it("haengender Schreibbefehl blockiert nie die folgenden Befehle", async () => {
    const { dev, t } = await connected("k-d");
    dev.hang = true;
    const first = t.setTargetPower(250);
    await vi.advanceTimersByTimeAsync(4100); // 2 Versuche à 2 s
    expect(await first).toBe(false);
    expect(t.info.error).toMatch(/Zielwatt 250 W nicht übernommen: Trainer antwortet nicht/);
    expect(t.info.values.targetPower).toBeUndefined(); // nicht als uebernommen anzeigen
    dev.hang = false;
    const second = t.setSimulation(3.5, { crr: 0.004, cw: 0.19 }); await vi.advanceTimersByTimeAsync(10);
    expect(await second).toBe(true);
    expect(t.info.values.simGrade).toBe(3.5);
    expect(t.info.error).toBeUndefined();
  });

  it("verstaendlicher Fehler, wenn eine andere App die Steuerung haelt", async () => {
    const dev = new FakeDevice("kickr-2", "KICKR");
    dev.rejectControl = true;
    const t = new FtmsTrainer();
    await t.connect(asBt(dev));
    expect(t.info.state).toBe("error");
    expect(t.info.error).toMatch(/Zwift oder die Wahoo-App/);
  });
});

describe("Bekannte Geraete", () => {
  it("merken, Reihenfolge, vergessen, getDevices-Abgleich", async () => {
    rememberDevice("trainer", "a", "KICKR A");
    rememberDevice("heartRate", "h", "Uhr");
    rememberDevice("trainer", "b", "KICKR B");
    expect(knownDevices().filter((d) => d.role === "trainer").map((d) => d.id)).toEqual(["b", "a"]);
    forgetDevice("trainer", "b");
    expect(knownDevices().map((d) => d.id)).toEqual(["h", "a"]);
    vi.stubGlobal("navigator", { bluetooth: { getDevices: async () => [new FakeDevice("a", "KICKR A"), new FakeDevice("x", "fremd")] } });
    const found = await permittedDevices("trainer");
    expect(found.map((f) => f.device.id)).toEqual(["a"]);
    vi.stubGlobal("navigator", {});
    expect(await permittedDevices("trainer")).toEqual([]);
  });
});

describe("Simulator", () => {
  it("kann aufhoeren zu treten (fuer Auto-Pause-Tests)", async () => {
    vi.useFakeTimers();
    const s = new SimTrainer();
    await s.connect();
    await vi.advanceTimersByTimeAsync(1000);
    expect(s.info.values.cadence).toBeGreaterThan(80);
    s.setPedaling(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(s.info.values).toMatchObject({ power: 0, cadence: 0 });
    await s.disconnect();
  });
});
