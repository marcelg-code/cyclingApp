import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceManager, SimHeartRate, SimTrainer } from "@rideapp/devices";
import { App } from "../App";
import { db } from "../db";

async function tick(sec: number) { for (let i = 0; i < sec; i++) await act(async () => { vi.advanceTimersByTime(1000); }); }
const alertText = () => document.querySelector(".hud-alert")?.textContent ?? "";
const hudTarget = () => document.querySelector(".hud-target")?.textContent ?? "";

/** Trainer wie ein KICKR, der Befehle zeitweise nicht uebernimmt: bestaetigt wird nur, was er wirklich angenommen hat. */
class FlakyTrainer extends SimTrainer {
  failNext = 0;
  sent: number[] = [];
  confirmed: number | undefined;
  override async setTargetPower(w: number) {
    this.sent.push(w);
    this.mode = "erg";
    this.targetPower = w;
    if (this.failNext > 0) {
      this.failNext--;
      this.set({ error: `Zielwatt ${w} W nicht übernommen: Trainer antwortet nicht` });
      return false;
    }
    this.confirmed = w;
    this.set({ error: undefined, values: { ...this.info.values, targetPower: w } });
    return true;
  }
  protected override tick() {
    const v = super.tick();
    if (this.confirmed === undefined) delete (v as Partial<typeof v>).targetPower; else v.targetPower = this.confirmed;
    return v;
  }
}

async function setup() {
  const m = new DeviceManager();
  const trainer = new FlakyTrainer(), hr = new SimHeartRate();
  m.add(trainer); m.add(hr);
  render(<App manager={m} initialTab="ride" />);
  await act(async () => { await trainer.connect(); await hr.connect(); });
  return { trainer };
}

describe("Widerstand am Trainer: nur bestaetigte Werte zaehlen, Fehler sichtbar, automatisch neu senden", () => {
  beforeEach(async () => {
    localStorage.clear();
    await db.rides.clear(); await db.streams.clear();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

  it("Workout: Schalten aendert das Ziel (1 %, Shift 5 %); abgelehnte Befehle werden gemeldet und wiederholt, bis der Trainer sie uebernimmt", { timeout: 60_000 }, async () => {
    const { trainer } = await setup();
    fireEvent.change(screen.getByLabelText("Workout wählen"), { target: { value: "vo2-5x3" } });
    fireEvent.click(screen.getByText("▶ Training starten"));
    await tick(3);
    const start = trainer.confirmed!;
    expect(start).toBeGreaterThan(0);
    expect(alertText()).toBe("");

    // Trainer nimmt die naechsten 3 Befehle nicht an
    trainer.failNext = 3;
    fireEvent.keyDown(window, { key: "ArrowUp", shiftKey: true }); // grosser Schritt +5 %
    await act(async () => {});
    const wanted = Math.round((start * 105) / 100);
    expect(trainer.sent.at(-1)).toBe(wanted);
    await tick(1);
    expect(alertText()).toMatch(/Trainer übernimmt den Widerstand nicht/);
    expect(alertText()).toMatch(new RegExp(`Zielwatt ${wanted} W nicht übernommen`));
    // kein Dauerfeuer: hoechstens ein Versuch je 2 s
    const n0 = trainer.sent.length;
    await tick(1);
    expect(trainer.sent.length - n0).toBeLessThanOrEqual(1);
    await tick(6);
    // nach 3 Fehlversuchen uebernommen: Hinweis weg, bestaetigter Wert = Ziel
    expect(trainer.failNext).toBe(0);
    expect(trainer.confirmed).toBe(wanted);
    expect(alertText()).toBe("");
    expect(hudTarget()).toMatch(new RegExp(`${wanted}W`));
    expect(hudTarget()).not.toMatch(/Trainer übernimmt/);
  });

  it("Freie Fahrt mit Watt-Lock: +1 W je Schaltschritt, sofort angezeigt, deutlich markiert; abgelehnte Werte werden wiederholt", { timeout: 60_000 }, async () => {
    const { trainer } = await setup();
    fireEvent.click(screen.getByText("▶ Training starten"));
    await tick(2);
    expect(trainer.confirmed).toBeUndefined(); // Strecken-Modus: kein ERG-Ziel
    fireEvent.click(screen.getByRole("button", { name: "🔓 Watt-Lock" }));
    await act(async () => {});
    const w0 = trainer.confirmed!;
    expect(w0 % 5).toBe(0);
    expect(document.querySelector(".hud-card.locked")).toBeTruthy();
    expect(hudTarget()).toMatch(/🔒 Watt-Lock/);
    expect(screen.getByRole("button", { name: "🔒 Watt-Lock lösen" }).getAttribute("aria-pressed")).toBe("true");
    trainer.failNext = 1;
    fireEvent.keyDown(window, { key: "ArrowUp" }); fireEvent.keyUp(window, { key: "ArrowUp" });
    await act(async () => {});
    expect(hudTarget()).toMatch(new RegExp(`${w0 + 1}W`)); // angefordertes Ziel sofort sichtbar
    await tick(4);
    expect(trainer.confirmed).toBe(w0 + 1);
    expect(alertText()).toBe("");
    // Shift+↑ = +10 W, Knopf „+ 10 W“ ebenso; Loesen → zurueck in den Strecken-Modus
    fireEvent.keyDown(window, { key: "ArrowUp", shiftKey: true }); fireEvent.keyUp(window, { key: "ArrowUp" });
    fireEvent.click(screen.getByRole("button", { name: "Zielwatt um 10 W erhöhen" }));
    await act(async () => {});
    expect(trainer.targetPower).toBe(w0 + 21);
    fireEvent.click(screen.getByRole("button", { name: "🔒 Watt-Lock lösen" }));
    await tick(1);
    expect(document.querySelector(".hud-card.locked")).toBeNull();
    expect(hudTarget()).toMatch(/Gang · Strecke/);
  });
});
