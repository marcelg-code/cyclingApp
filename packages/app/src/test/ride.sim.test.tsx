import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceManager, SimHeartRate, SimTrainer } from "@rideapp/devices";
import { App } from "../App";
import { db } from "../db";

async function tick(sec: number) {
  for (let i = 0; i < sec; i++) await act(async () => { vi.advanceTimersByTime(1000); });
}

describe("Simulation: Fahrt mit simuliertem KICKR + HF", () => {
  beforeEach(async () => {
    localStorage.clear();
    await db.rides.clear(); await db.streams.clear();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it("VO2max-Workout: ERG folgt dem Plan, Dashboard zeigt Werte, Fahrt wird gespeichert", async () => {
    const m = new DeviceManager();
    const trainer = new SimTrainer(), hr = new SimHeartRate();
    m.add(trainer); m.add(hr);
    render(<App manager={m} />);
    await act(async () => { await trainer.connect(); await hr.connect(); });

    fireEvent.change(screen.getByLabelText("Workout wählen"), { target: { value: "vo2-5x3" } });
    fireEvent.click(screen.getByText("Fahrt starten"));

    await tick(300); // Einfahren-Rampe
    expect(trainer.targetPower).toBeGreaterThan(90);
    expect(trainer.targetPower).toBeLessThan(150);
    await tick(320); // jetzt im 1. Intervall (600 s + 20 s)
    expect(trainer.targetPower).toBe(230); // 115 % von FTP 200
    expect(document.querySelector(".target-step")?.textContent).toContain("Belastung");
    expect(screen.getAllByText("Z5").length).toBeGreaterThan(0);
    expect(document.querySelector(".scene-main b")?.textContent).toMatch(/\d/);

    // Countdown in den letzten 5 s des Intervalls (Intervall endet bei 780 s)
    await tick(156);
    expect(document.querySelector(".countdown-overlay")).not.toBeNull();
    await tick(10);
    expect(trainer.targetPower).toBe(100); // Erholung 50 %

    const avgRows = [...document.querySelectorAll(".avg-row")].map((r) => r.textContent);
    console.log("Live-Durchschnitte:", avgRows.join(" | "));
    console.log("Ziel-Box:", document.querySelector(".target-box")?.textContent);
    console.log("Szene:", document.querySelector(".scene-overlay")?.textContent);

    fireEvent.click(screen.getByText("Fahrt beenden"));
    await act(async () => { fireEvent.click(screen.getByText("Speichern & analysieren")); });
    await vi.waitFor(async () => expect(await db.rides.count()).toBe(1), { timeout: 5000 });
    const rec = (await db.rides.toArray())[0]!;
    console.log(`Gespeichert: ${rec.name}, ${rec.summary.durationSec} s, ${rec.summary.distanceKm.toFixed(2)} km, NP ${Math.round(rec.summary.np)} W, Kategorie ${rec.category}, ${rec.drops} Tropfen, Ziel-Treue ${Math.round((rec.compliance ?? 0) * 100)} %`);
    expect(rec.summary.durationSec).toBeGreaterThanOrEqual(785);
    expect(rec.summary.avgHr).toBeGreaterThan(100);
    expect(rec.compliance).toBeGreaterThan(0.9);
    expect(await db.streams.count()).toBe(1);
  });

  it("Free Ride: Pfeiltasten steuern ERG, kurze Fahrt wird verworfen", async () => {
    const m = new DeviceManager();
    const trainer = new SimTrainer();
    m.add(trainer);
    render(<App manager={m} />);
    await act(async () => { await trainer.connect(); });
    fireEvent.keyDown(window, { key: "ArrowUp" });
    fireEvent.keyDown(window, { key: "ArrowUp" });
    await act(async () => {});
    expect(trainer.targetPower).toBe(170);
    fireEvent.keyDown(window, { code: "Space" });
    await tick(10);
    fireEvent.keyDown(window, { code: "Space" });
    fireEvent.click(screen.getByText("Fahrt beenden"));
    expect(await db.rides.count()).toBe(0);
    expect(screen.getByText("Fahrt starten")).toBeTruthy();
  });
});
