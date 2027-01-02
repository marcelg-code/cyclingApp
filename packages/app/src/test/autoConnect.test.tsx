import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { DeviceManager, FtmsTrainer, HeartRateSensor, ZwiftController, knownDevices, rememberDevice, type DeviceInfo } from "@rideapp/devices";
import { defaultProfile } from "@rideapp/core";
import { checkUpdate, installUpdate, resetUpdateStore } from "../update/updateStore";
import { AUTO_CONNECT_INTERVAL_MS, RETRY_COOLDOWN_MS, START_FALLBACK_MS, SEARCH_SHOW_MS, WATCH_RENEW_MS, DeviceHub, useAutoReconnect } from "../components/DeviceHub";

/** Nachgebautes Bluetooth-Geraet mit Werbepaketen (watchAdvertisements) */
class FakeBtDevice extends EventTarget {
  watching = 0;
  constructor(readonly id: string, readonly name: string) { super(); }
  watchAdvertisements = vi.fn(async ({ signal }: { signal?: AbortSignal } = {}) => { this.watching++; signal?.addEventListener("abort", () => { this.watching--; }); });
  advertise() { this.dispatchEvent(new Event("advertisementreceived")); }
}

function Probe({ manager }: { manager: DeviceManager }) {
  const waiting = useAutoReconnect(manager);
  return <i data-testid="waiting">{waiting.map((w) => `${w.role}:${w.name}`).join(",")}</i>;
}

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

  it("beim Start sofort beobachten: eingeschaltetes Gerät verbindet beim ersten Signal; sonst „sucht …“, Rückfall direkt, nach Fehler gleich wieder beobachten", async () => {
    const manager = new DeviceManager();
    render(<Probe manager={manager} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(connects).toEqual([]); // kein Blindversuch
    expect(kickr.watching).toBe(1);
    expect(watch.watching).toBe(1);
    expect(screen.getByTestId("waiting").textContent).toBe("trainer:KICKR CORE,heartRate:Forerunner");
    // Trainer ist an -> erstes Werbepaket -> verbindet sofort (nur einmal trotz zwei Paketen)
    result = "connected";
    await act(async () => { kickr.advertise(); kickr.advertise(); await vi.advanceTimersByTimeAsync(1); });
    expect(connects).toEqual([{ kind: "trainer", id: "bt-kickr" }]);
    expect(kickr.watching).toBe(0);
    expect(screen.getByTestId("waiting").textContent).toBe("heartRate:Forerunner");
    // Uhr sendet nichts -> nach START_FALLBACK_MS einmal direkt versuchen (schlägt fehl)
    result = "error";
    await act(async () => { await vi.advanceTimersByTimeAsync(START_FALLBACK_MS); });
    expect(connects.filter((c) => c.kind === "hr")).toHaveLength(1);
    // nach kurzer Pause wieder beobachten – ohne weiteren Blindversuch
    await act(async () => { await vi.advanceTimersByTimeAsync(RETRY_COOLDOWN_MS + AUTO_CONNECT_INTERVAL_MS); });
    expect(watch.watching).toBe(1);
    expect(connects.filter((c) => c.kind === "hr")).toHaveLength(1);
    const kickrWatches = kickr.watchAdvertisements.mock.calls.length;
    expect(kickr.watching).toBe(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(WATCH_RENEW_MS * 2); });
    expect(kickr.watchAdvertisements.mock.calls.length).toBe(kickrWatches); // verbundener Trainer wird nicht mehr beobachtet
    // HF übertragen gestartet -> verbindet
    result = "connected";
    await act(async () => { watch.advertise(); await vi.advanceTimersByTimeAsync(1); });
    expect(connects.filter((c) => c.kind === "hr")).toHaveLength(2);
    expect(screen.getByTestId("waiting").textContent).toBe("");
  });

  it("eingeschlafene Suche: wird regelmäßig und bei Fokus neu gestartet – spät eingeschaltetes Gerät verbindet trotzdem", async () => {
    // wie Edge unter Windows: jede Suche liefert nur 4 s lang Signale, meldet danach aber keinen Fehler
    const until = new Map<FakeBtDevice, number>();
    for (const d of [kickr, watch]) d.watchAdvertisements.mockImplementation(async ({ signal } = {}) => {
      d.watching++; until.set(d, Date.now() + 4000);
      signal?.addEventListener("abort", () => { d.watching--; });
    });
    const send = (d: FakeBtDevice) => { if (d.watching > 0 && Date.now() < until.get(d)!) d.advertise(); };
    render(<Probe manager={new DeviceManager()} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); }); // eine Minute lang ist alles aus
    connects.length = 0; result = "connected";
    // Trainer geht an und sendet jede Sekunde
    await act(async () => { for (let i = 0; i < WATCH_RENEW_MS / 1000 + 1; i++) { send(kickr); await vi.advanceTimersByTimeAsync(1000); } });
    expect(connects).toEqual([{ kind: "trainer", id: "bt-kickr" }]);
    // nie mehr als eine Suche je Geraet
    expect(watch.watching).toBe(1);
    // Suche der Uhr schlaeft; Fenster bekommt den Fokus -> sofort neu
    until.set(watch, 0);
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    const before = watch.watchAdvertisements.mock.calls.length;
    await act(async () => { window.dispatchEvent(new Event("focus")); await vi.advanceTimersByTimeAsync(1); });
    expect(watch.watchAdvertisements.mock.calls.length).toBe(before + 1);
    await act(async () => { send(watch); await vi.advanceTimersByTimeAsync(1); });
    expect(connects.at(-1)).toEqual({ kind: "hr", id: "bt-hr" });
  });

  it("Statuspunkte: blau blinkend beim Suchen, orange wenn nichts gefunden wird, blau wenn verbunden", async () => {
    const manager = new DeviceManager();
    const hub = () => <DeviceHub manager={manager} devices={manager.list().map((d) => ({ ...d }))} />;
    const { container, rerender } = render(hub());
    const dots = () => [...container.querySelectorAll(".conn-dots i")].map((i) => i.className);
    const wait = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); rerender(hub()); };
    await wait(1100);
    expect(dots()).toEqual(["seek", "off", "seek"]); // Steuerung: kein bekanntes Geraet
    await wait(START_FALLBACK_MS + 1000); // Direktversuch schlug fehl: blinkt weiter, springt nicht hin und her
    expect(dots()).toEqual(["seek", "off", "seek"]);
    await wait(SEARCH_SHOW_MS);
    expect(dots()).toEqual(["off", "off", "off"]);
    expect(kickr.watching).toBe(1); // lauscht im Hintergrund weiter
    result = "connected";
    await act(async () => { kickr.advertise(); });
    await wait(1);
    expect(dots()).toEqual(["on", "off", "off"]);
  });

  it("nach einem Update (Seite lädt neu): Geräte bleiben bekannt und verbinden sich wieder ohne Klick", async () => {
    result = "connected";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => new Response(JSON.stringify(
      String(url).includes("/api/ping") ? { app: "rideapp", version: "9.9.9" } : { current: "1.0.0", latest: "9.9.9", changes: [], phase: "restarting" })));
    resetUpdateStore();
    document.head.innerHTML = '<meta name="rideapp-session" content="t">';
    const before = render(<Probe manager={new DeviceManager()} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); kickr.advertise(); await vi.advanceTimersByTimeAsync(1); });
    expect(connects.filter((c) => c.kind === "trainer")).toHaveLength(1);
    const known = JSON.stringify(knownDevices());
    const reload = vi.fn();
    await act(async () => {
      const check = checkUpdate(true); await vi.advanceTimersByTimeAsync(10); await check;
      const run = installUpdate(defaultProfile(), { backup: async () => {}, reload, pollMs: 10 }); await vi.advanceTimersByTimeAsync(2000); await run;
    });
    expect(reload).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(knownDevices())).toBe(known);
    // neue Seite: frischer DeviceManager, gleiche Browser-Freigaben
    before.unmount();
    render(<Probe manager={new DeviceManager()} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); kickr.advertise(); watch.advertise(); await vi.advanceTimersByTimeAsync(1); });
    expect(connects.filter((c) => c.kind === "trainer")).toHaveLength(2);
    expect(connects.filter((c) => c.kind === "hr")).toHaveLength(1);
    resetUpdateStore(); document.head.innerHTML = "";
  });

  it("ohne watchAdvertisements beim Start einmal direkt verbinden", async () => {
    const plain = { id: "bt-kickr", name: "KICKR CORE", addEventListener() {}, removeEventListener() {} };
    Object.defineProperty(navigator, "bluetooth", { configurable: true, value: { getDevices: async () => [plain] } });
    render(<Probe manager={new DeviceManager()} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(AUTO_CONNECT_INTERVAL_MS * 2); });
    expect(connects).toEqual([{ kind: "trainer", id: "bt-kickr" }]);
  });

  it("ohne Browser-Freigabe (kein getDevices) passiert nichts", async () => {
    Object.defineProperty(navigator, "bluetooth", { configurable: true, value: {} });
    render(<Probe manager={new DeviceManager()} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(AUTO_CONNECT_INTERVAL_MS * 2); });
    expect(connects).toEqual([]);
  });
});
