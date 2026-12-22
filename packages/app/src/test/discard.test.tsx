import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceManager, SimTrainer } from "@rideapp/devices";
import { App } from "../App";
import { db } from "../db";

async function tick(sec: number) { for (let i = 0; i < sec; i++) await act(async () => { vi.advanceTimersByTime(1000); }); }
const clock = () => document.querySelector(".hud-time")?.textContent ?? "";
const overlay = () => document.querySelector(".overlay")?.textContent ?? "";

async function startRide() {
  const m = new DeviceManager();
  const trainer = new SimTrainer();
  m.add(trainer);
  render(<App manager={m} initialTab="ride" />);
  await act(async () => { await trainer.connect(); });
  fireEvent.click(screen.getByRole("button", { name: /Training starten/ }));
  await tick(40);
  return trainer;
}

beforeEach(async () => {
  localStorage.clear();
  await db.rides.clear(); await db.streams.clear();
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("Training ohne Speichern beenden", () => {
  it("Rueckfrage haelt an, Tasten setzen nicht fort, Verwerfen speichert nichts", { timeout: 60_000 }, async () => {
    await startRide();
    fireEvent.click(screen.getByRole("button", { name: "Ohne Speichern beenden" }));
    const dlg = screen.getByRole("alertdialog", { name: "Training verwerfen?" });
    expect(dlg.textContent).toMatch(/gehen verloren – kein Tagebucheintrag/);
    const t0 = clock();
    await tick(10);
    expect(clock()).toBe(t0); // angehalten
    fireEvent.keyDown(window, { code: "Space" }); // Start/Pause waehrend der Rueckfrage: ignoriert
    await tick(3);
    expect(clock()).toBe(t0);
    expect(screen.getByRole("alertdialog", { name: "Training verwerfen?" })).toBeTruthy();
    // Zurueck -> pausiert, dann ueber das Pausen-Fenster erneut
    fireEvent.click(within(dlg).getByText("Zurück (pausiert)"));
    expect(overlay()).toMatch(/Pausiert/);
    fireEvent.click(within(document.querySelector(".overlay") as HTMLElement).getByText("Ohne Speichern beenden"));
    fireEvent.click(screen.getByText("Ja, verwerfen"));
    await tick(1);
    expect(overlay()).toMatch(/Bereit\?/);
    expect(screen.getByRole("navigation").querySelector(".tab.active")!.textContent).toBe("Fahren"); // kein Sprung ins Tagebuch
    expect(await db.rides.count()).toBe(0);
  });

  it("aus der Nachfrage nach Auto-Pause: Countdown stoppt, nichts wird automatisch gespeichert", { timeout: 60_000 }, async () => {
    const trainer = await startRide();
    trainer.setPedaling(false);
    await tick(32); // 10 s Auto-Pause + 20 s -> Nachfrage
    const ask = screen.getByRole("alertdialog", { name: "Training beenden?" });
    fireEvent.click(within(ask).getByText("Ohne Speichern beenden"));
    await tick(60); // laenger als der 30-s-Countdown
    expect(await db.rides.count()).toBe(0);
    fireEvent.click(screen.getByText("Ja, verwerfen"));
    await tick(1);
    expect(overlay()).toMatch(/Bereit\?/);
    expect(await db.rides.count()).toBe(0);
  });

  it("Beenden & speichern funktioniert weiterhin", { timeout: 60_000 }, async () => {
    await startRide();
    fireEvent.click(screen.getByRole("button", { name: "Beenden & speichern" }));
    await vi.waitFor(async () => expect(await db.rides.count()).toBe(1));
  });
});
