import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceManager, SimHeartRate, SimTrainer } from "@rideapp/devices";
import { App } from "../App";
import { db } from "../db";

async function tick(sec: number) {
  for (let i = 0; i < sec; i++) await act(async () => { vi.advanceTimersByTime(1000); });
}
const num = (t: string | null | undefined) => Number((t ?? "").replace(",", "."));
/** km rechts (Aufzeichnung) und in der Minikarte (Welt) */
const kmRight = () => num(document.querySelector('.cstats li[title="Distanz (virtuell)"] b')?.textContent);
const kmMap = () => num(document.querySelector(".mm-txt b")?.textContent);

/** Zieleinfahrt am Ende des Trainings und gleiche km in Anzeige, Karte und gespeicherter Fahrt. */
describe("Simulation: Zieleinfahrt und km", () => {
  beforeEach(async () => {
    localStorage.clear();
    await db.rides.clear(); await db.streams.clear();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

  it("letzter Block: Zielbogen statt Tor, „Danach 🏁 Ziel“; im Ziel geschafft, km stimmen überein", { timeout: 60_000 }, async () => {
    const m = new DeviceManager();
    const trainer = new SimTrainer(), hr = new SimHeartRate();
    m.add(trainer); m.add(hr);
    render(<App manager={m} initialTab="ride" />);
    await act(async () => { await trainer.connect(); await hr.connect(); });
    fireEvent.change(screen.getByLabelText("Workout wählen"), { target: { value: "rec-15" } });
    fireEvent.change(screen.getByLabelText("Strecke wählen"), { target: { value: "seenrunde" } });
    trainer.setPedaling(true);
    fireEvent.click(screen.getByText("▶ Training starten"));
    await tick(300);
    // mitten im Training: Tor zum nächsten Block, noch kein Ziel
    expect(document.querySelector(".mm-gate-txt")!.textContent).toMatch(/^Tor /);
    expect(document.querySelector(".hc-finish")).toBeNull();
    // km rechts (Summe der aufgezeichneten Sekunden) = km in der Karte (Welt)
    expect(Math.abs(kmRight() - kmMap())).toBeLessThanOrEqual(0.1);

    await tick(560); // letzter Block (Ausfahren)
    expect(document.querySelector(".hc-finish")!.textContent).toMatch(/Danach.*Ziel/);
    expect(document.querySelector(".mm-gate-txt")!.textContent).toMatch(/^🏁 Ziel \d/);
    expect(document.querySelector(".minimap .mm-gate.finish")).not.toBeNull();
    expect(Math.abs(kmRight() - kmMap())).toBeLessThanOrEqual(0.1);

    await tick(60);
    expect(document.querySelector(".overlay")!.textContent).toMatch(/Workout geschafft/);
    const shown = kmMap();
    fireEvent.click(screen.getByText("Speichern & analysieren"));
    await vi.waitFor(async () => expect(await db.rides.count()).toBe(1), { timeout: 5000 });
    const rec = (await db.rides.toArray())[0]!;
    // gespeicherte Distanz = was die Karte zeigte (vorher lag die Summe der Momentwerte daneben)
    expect(Math.abs(rec.summary.distanceKm - shown)).toBeLessThanOrEqual(0.1);
    // Zusammenfassung als Fenster: Workout bis ins Ziel gefahren
    const dlg = await screen.findByRole("dialog", { name: "Zusammenfassung der Fahrt" }, { timeout: 10000 });
    expect(dlg.textContent).toMatch(/Training geschafft/);
  });

  it("nach dem Workout frei weiterfahren: gleiche Fahrt, länger, Workout bleibt gespeichert", { timeout: 60_000 }, async () => {
    const m = new DeviceManager();
    const trainer = new SimTrainer();
    m.add(trainer);
    render(<App manager={m} initialTab="ride" />);
    await act(async () => { await trainer.connect(); });
    fireEvent.change(screen.getByLabelText("Workout wählen"), { target: { value: "rec-15" } });
    trainer.setPedaling(true);
    fireEvent.click(screen.getByText("▶ Training starten"));
    await tick(925);
    expect(document.querySelector(".overlay")!.textContent).toMatch(/Workout geschafft/);
    fireEvent.click(screen.getByRole("button", { name: /Frei weiterfahren/ }));
    expect(document.querySelector(".overlay.success")).toBeNull();
    await tick(120);
    // weiter aufgezeichnet, keine Rückfrage
    expect(document.querySelector(".overlay.success")).toBeNull();
    trainer.setPedaling(false);
    await tick(70); // Auto-Pause → Nachfrage → automatisch gespeichert
    await vi.waitFor(async () => expect(await db.rides.count()).toBe(1), { timeout: 5000 });
    const rec = (await db.rides.toArray())[0]!;
    expect(rec.workoutId).toBe("rec-15");
    expect(rec.summary.durationSec).toBeGreaterThanOrEqual(900 + 115);
  });
});
