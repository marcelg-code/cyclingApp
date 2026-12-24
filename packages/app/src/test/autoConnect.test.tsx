import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { DeviceManager, FtmsTrainer, HeartRateSensor, ZwiftController, rememberDevice, type DeviceInfo } from "@rideapp/devices";
import { AUTO_CONNECT_INTERVAL_MS, useAutoReconnect } from "../components/DeviceHub";

/** Nachgebautes Bluetooth-Geraet mit Werbepaketen (watchAdvertisements) */
class FakeBtDevice extends EventTarget {
  watching = 0;
  constructor(readonly id: string, readonly name: string) { super(); }
  watchAdvertisements = vi.fn(async ({ signal }: { signal?: AbortSignal } = {}) => { this.watching++; signal?.addEventListener("abort", () => { this.watching--; }); });
  advertise() { this.dispatchEvent(new Event("advertisementreceived")); }
}

function Probe({ manager }: { manager: DeviceManager }) { useAutoReconnect(manager); return null; }

describe("Bekannte Geräte ohne Klick verbinden", () => {
  let connects: { kind: string; id?: string }[];
  let result: "connected" | "error";
  const kickr = new FakeBtDevice("bt-kickr", "KICKR CORE");
  const watch = new FakeBtDevice("bt-hr", "Forerunner");
  const fakeConnect = (kind: string) => async function (this: { info: DeviceInfo }, dev?: FakeBtDevice) {
    connects.push({ kind, id: dev?.id });
    this.info = { ...this.info, state: result, bluetoothId: dev?.id ?? null } as DeviceInfo;
  };
  beforeEach(() => {
    vi.useFakeTimers();
    connects = []; result = "error";
    localStorage.clear();
    rememberDevice("trainer", kickr.id, kickr.name);
    rememberDevice("heartRate", watch.id, watch.name);
    Object.defineProperty(navigator, "bluetooth", { configurable: true, value: { getDevices: async () => [kickr, watch] } });
    vi.spyOn(FtmsTrainer.prototype, "connect").mockImplementation(fakeConnect("trainer") as never);
    vi.spyOn(HeartRateSensor.prototype, "connect").mockImplementation(fakeConnect("hr") as never);
    vi.spyOn(ZwiftController.prototype, "connect").mockImplementation(fakeConnect("zwift") as never);
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); delete (navigator as { bluetooth?: unknown }).bluetooth; });

  it("beim Start direkt verbinden; ausgeschaltete Geräte werden beobachtet und verbinden sich, sobald sie senden", async () => {
    const manager = new DeviceManager();
    render(<Probe manager={manager} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(connects).toEqual([{ kind: "trainer", id: "bt-kickr" }, { kind: "hr", id: "bt-hr" }]); // ohne Klick
    // beide waren aus (Fehler) -> nach dem Takt nur beobachten, nicht blind verbinden
    await act(async () => { await vi.advanceTimersByTimeAsync(AUTO_CONNECT_INTERVAL_MS); });
    expect(connects).toHaveLength(2);
    expect(kickr.watchAdvertisements).toHaveBeenCalledTimes(1);
    expect(watch.watchAdvertisements).toHaveBeenCalledTimes(1);
    // Trainer wird eingeschaltet -> sendet -> verbindet automatisch, Beobachtung endet
    result = "connected";
    await act(async () => { kickr.advertise(); kickr.advertise(); await vi.advanceTimersByTimeAsync(1); });
    expect(connects.filter((c) => c.kind === "trainer")).toHaveLength(2); // nur einmal trotz zwei Paketen
    expect(kickr.watching).toBe(0);
    // weitere Takte: verbundener Trainer wird nicht erneut beobachtet, die Uhr weiter (nur einmal)
    await act(async () => { await vi.advanceTimersByTimeAsync(AUTO_CONNECT_INTERVAL_MS * 2); });
    expect(kickr.watchAdvertisements).toHaveBeenCalledTimes(1);
    expect(watch.watching).toBe(1);
    await act(async () => { watch.advertise(); await vi.advanceTimersByTimeAsync(1); });
    expect(connects.filter((c) => c.kind === "hr")).toHaveLength(2);
  });

  it("ohne Browser-Freigabe (kein getDevices) passiert nichts", async () => {
    Object.defineProperty(navigator, "bluetooth", { configurable: true, value: {} });
    render(<Probe manager={new DeviceManager()} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(AUTO_CONNECT_INTERVAL_MS * 2); });
    expect(connects).toEqual([]);
  });
});
