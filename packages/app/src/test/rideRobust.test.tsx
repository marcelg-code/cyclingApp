import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceManager, SimHeartRate, SimTrainer, type DeviceInfo } from "@rideapp/devices";
import { App } from "../App";
import { db } from "../db";
import { DRAFT_KEY, freshLive, pickLive } from "../useRide";

async function tick(sec: number) {
  for (let i = 0; i < sec; i++) await act(async () => { vi.advanceTimersByTime(1000); });
}
const elapsedSec = () => {
  const t = document.querySelector(".cstats li[data-elapsed]")?.getAttribute("data-elapsed") ?? "00:00";
  const [m, s] = t.split(":").map(Number); return m! * 60 + s!;
};
async function setup() {
  const m = new DeviceManager();
  const trainer = new SimTrainer(), hr = new SimHeartRate();
  m.add(trainer); m.add(hr);
  const view = render(<App manager={m} initialTab="ride" />);
  await act(async () => { await trainer.connect(); await hr.connect(); });
  return { trainer, m, view };
}

describe("Fahrt: robust gegen Hintergrund, Absturz und alte Werte", () => {
  beforeEach(async () => {
    localStorage.clear();
    await db.rides.clear(); await db.streams.clear();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

  it("gedrosselter Takt im Hintergrund: verpasste Sekunden werden nachgetragen; Simulator-Fahrt wird markiert", { timeout: 60_000 }, async () => {
    await setup();
    fireEvent.click(screen.getByText("▶ Training starten"));
    await tick(6);
    const before = elapsedSec();
    expect(before).toBeGreaterThanOrEqual(4);
    // Browser drosselt: 59 s lang kein Takt, dann einer
    vi.setSystemTime(Date.now() + 59_000);
    await tick(1);
    expect(elapsedSec() - before).toBeGreaterThanOrEqual(59);
    expect(elapsedSec() - before).toBeLessThanOrEqual(61);
    fireEvent.click(screen.getByRole("button", { name: "Beenden & speichern" }));
    await act(async () => { await vi.waitFor(async () => expect(await db.rides.count()).toBe(1)); });
    const rec = (await db.rides.toArray())[0]!;
    expect(rec.simulated).toBe(true);
    expect(rec.summary.durationSec).toBeGreaterThanOrEqual(60);
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it("Zwischenstand alle 30 s; nach Absturz wird die Fahrt angeboten und gespeichert", { timeout: 60_000 }, async () => {
    const { view } = await setup();
    fireEvent.click(screen.getByText("▶ Training starten"));
    await tick(40);
    const draft = JSON.parse(localStorage.getItem(DRAFT_KEY)!);
    expect(draft.samples.length).toBeGreaterThanOrEqual(25);
    expect(draft.simulated).toBe(true);
    view.unmount(); // Fenster zu / Absturz
    await setup();
    const notice = await screen.findByRole("status", { name: "Unterbrochene Fahrt" });
    expect(notice.textContent).toMatch(/Freie Fahrt/);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Fahrt speichern" })); });
    await act(async () => { await vi.waitFor(async () => expect(await db.rides.count()).toBe(1)); });
    expect(screen.queryByRole("status", { name: "Unterbrochene Fahrt" })).toBeNull();
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
  });
});

describe("Live-Werte", () => {
  const dev = (id: string, roles: DeviceInfo["roles"], values: DeviceInfo["values"], lastSeen = 1000): DeviceInfo =>
    ({ id, name: id, kind: "x", roles, state: "connected", values, lastSeen } as unknown as DeviceInfo);
  it("veraltete Werte (> 3 s) zählen als 0, damit Auto-Pause greift", () => {
    const l = pickLive([dev("kickr", ["trainer"], { power: 250, cadence: 90, speed: 30 }, 1000), dev("hr", ["heartRate"], { heartRate: 140 }, 1000)]);
    expect(freshLive(l, 2000).power).toBe(250);
    const s = freshLive(l, 5000);
    expect([s.power, s.cadence, s.speed, s.hr]).toEqual([0, 0, 0, 0]);
  });
  it("echter Trainer + nur simulierte HF: keine Fantasie-HF in der Fahrt", () => {
    expect(pickLive([dev("kickr", ["trainer"], { power: 200 }), dev("sim-hr", ["heartRate"], { heartRate: 135 })]).hr).toBe(0);
    expect(pickLive([dev("sim-trainer", ["trainer"], { power: 200 }), dev("sim-hr", ["heartRate"], { heartRate: 135 })]).hr).toBe(135);
  });
});
