import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceManager, SimHeartRate, SimTrainer, SimZwiftController } from "@rideapp/devices";
import { bikeSetup, defaultProfile, newBike, trainerSimParams } from "@rideapp/core";
import { App } from "../App";
import { db, seedDemo } from "../db";
import { saveProfile } from "../profileStore";

async function tick(sec: number) { for (let i = 0; i < sec; i++) await act(async () => { vi.advanceTimersByTime(1000); }); }
const hud = () => document.querySelector(".hud-target")?.textContent ?? "";

async function setup() {
  const m = new DeviceManager();
  const trainer = new SimTrainer(), hr = new SimHeartRate(), zc = new SimZwiftController();
  m.add(trainer); m.add(hr); m.add(zc);
  render(<App manager={m} initialTab="ride" />);
  await act(async () => { await trainer.connect(); await hr.connect(); await zc.connect(); });
  const press = async (b: Parameters<SimZwiftController["press"]>[0]) => { await act(async () => { zc.press(b); }); };
  const down = async (b: Parameters<SimZwiftController["press"]>[0]) => { await act(async () => { zc.down(b); }); };
  const up = async (b: Parameters<SimZwiftController["press"]>[0]) => { await act(async () => { zc.up(b); }); };
  return { trainer, press, down, up };
}

describe("Zwift Controller, Strecken-Modus und Verpflegung im Fahrmodus", () => {
  beforeEach(async () => {
    localStorage.clear();
    await db.rides.clear(); await db.streams.clear();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

  it("Workout: Click +/− aendert die Intensitaet, Y ueberspringt den Block, A pausiert", { timeout: 60_000 }, async () => {
    const { trainer, press, down, up } = await setup();
    fireEvent.change(screen.getByLabelText("Workout wählen"), { target: { value: "vo2-5x3" } });
    expect(document.querySelector(".conn-dots i:nth-child(2)")!.className).toBe("on"); // Statuspunkt Steuerung blau
    await press("a"); // Start (scharf)
    await tick(3);
    expect(document.querySelector(".overlay")).toBeNull(); // laeuft (Simulator tritt)
    await press("plus"); await press("plus");
    expect(document.querySelector(".intensity b")!.textContent).toBe("102 %");
    expect(document.querySelector(".hud-flash")!.textContent).toMatch(/Click \+ → Intensität 102 % · Ziel \d+ W/);
    await press("minus");
    expect(document.querySelector(".intensity b")!.textContent).toBe("101 %");
    // Y kurz gedrueckt: nichts passiert (Schutz gegen versehentliches Ueberspringen)
    await press("y");
    await tick(1);
    expect(document.querySelector(".hold-skip.cancelled")!.textContent).toMatch(/Abgebrochen – Y 5 s halten/);
    expect(document.querySelector(".blocks-count")!.textContent).toMatch(/0 \/ 12/);
    const before = document.querySelector(".hud-time")!.textContent;
    expect(before).not.toMatch(/Belastung/);
    // Y 3 s halten und loslassen: abgebrochen
    await down("y");
    await tick(3);
    expect(document.querySelector(".hold-skip")!.textContent).toMatch(/Y halten …Block wird in 2 s übersprungen/);
    await up("y");
    await tick(1);
    expect(document.querySelector(".hud-time")!.textContent).not.toMatch(/Belastung/);
    // Y 5 s halten: naechster Block -> direkt ins erste Intervall (115 % × 1,01 von 200 W)
    await down("y");
    await tick(5);
    await up("y");
    await tick(1);
    expect(document.querySelector(".hud-time")!.textContent).toMatch(/Belastung/);
    expect(trainer.targetPower).toBe(232); // 115 % × 1,01 von 200 W
    expect(trainer.info.values.targetPower).toBe(232); // vom Trainer bestaetigt
    expect(document.querySelector(".blocks-count")!.textContent).toMatch(/1 \/ 12/);
    await press("a"); // Pause
    await tick(1);
    expect(document.querySelector(".overlay")!.textContent).toMatch(/Pausiert/);
    await press("b"); // weiter
    await tick(1);
    expect(document.querySelector(".overlay")).toBeNull();
  });

  it("Freie Fahrt: Strecken-Modus mit Gaengen; Watt-Lock per Hoch + Runter 3 s, ±1 W, gehalten ±5 W, Z loest", { timeout: 60_000 }, async () => {
    const { trainer, press, down, up } = await setup();
    fireEvent.change(screen.getByLabelText("Strecke wählen"), { target: { value: "waldwellen" } });
    await press("a");
    await tick(2);
    // Standard: Strecken-Modus mit Gaengen
    expect(hud()).toMatch(/Gang · Strecke/);
    expect(hud()).toMatch(/12\/24/);
    expect(trainer.mode).toBe("sim");
    // Rad aus der Garage (Standard-Rennrad, Oberlenker): Crr und Cw = CdA·ρ (FE-C/FTMS) gehen an den Trainer, nicht die festen 0,004/0,51
    const road = trainerSimParams(bikeSetup(newBike("road", "x"), defaultProfile().weightKg));
    expect(trainer.simParams).toEqual(road);
    expect(trainer.simParams.cw).toBeGreaterThan(0.33);
    expect(trainer.simParams.cw).toBeLessThan(0.45);
    const g0 = trainer.simGrade;
    await press("plus"); await press("plus"); await press("plus");
    await tick(1);
    expect(hud()).toMatch(/15\/24/);
    expect(trainer.simGrade).toBeCloseTo(g0 + 3 * 0.6, 1); // je Gang +0,6 % Widerstand
    await press("up"); // grosser Schritt +3
    await tick(1);
    expect(hud()).toMatch(/18\/24/);
    // Watt-Lock per Kombination: Hoch + Runter gemeinsam 3 s halten (mit Ring-Anzeige)
    await down("plus"); await down("minus");
    await tick(1);
    expect(document.querySelector(".hold-skip")!.textContent).toMatch(/Watt-Lock in 2 s an/);
    await tick(2);
    await up("plus"); await up("minus");
    await tick(1);
    expect(trainer.mode).toBe("erg");
    expect(hud()).toMatch(/🔒 Watt-Lock/);
    const w0 = trainer.targetPower;
    expect(w0 % 5).toBe(0);
    expect(document.querySelector(".hud-flash")!.textContent).toMatch(/Hoch \+ Runter → 🔒 Watt-Lock \d+ W/);
    await press("plus"); await press("plus"); // je +1 W
    expect(trainer.targetPower).toBe(w0 + 2);
    await press("minus");
    expect(trainer.targetPower).toBe(w0 + 1);
    await press("up"); // grosser Schritt +10 W
    expect(trainer.targetPower).toBe(w0 + 11);
    // gehalten: nach 0,6 s alle 0,25 s +5 W
    await down("plus");
    await act(async () => { vi.advanceTimersByTime(600 + 2 * 250 + 10); });
    await up("plus");
    expect(trainer.targetPower).toBe(w0 + 11 + 1 + 3 * 5);
    await press("z"); // Z: Watt-Lock aus
    await tick(1);
    expect(trainer.mode).toBe("sim");
    expect(hud()).toMatch(/Gang · Strecke/);
  });

  it("Zwift Play wie in Zwift: linke Seite runter + Pfeile, rechte Seite hoch + A/B/Y/Z", { timeout: 60_000 }, async () => {
    const { trainer, press } = await setup();
    await press("a"); // rechts: Start
    await tick(2);
    expect(hud()).toMatch(/12\/24/);
    await press("shiftUpRight"); // rechte Schalttaste: schwerer
    expect(hud()).toMatch(/13\/24/);
    await press("shiftDownLeft"); await press("shiftDownLeft"); // linke Schalttaste: leichter
    expect(hud()).toMatch(/11\/24/);
    expect(document.querySelector(".hud-flash")!.textContent).toMatch(/Runterschalten links/);
    await press("up"); // linkes Steuerkreuz: grosser Schritt
    expect(hud()).toMatch(/14\/24/);
    await press("down");
    expect(hud()).toMatch(/11\/24/);
    await press("paddleLeft"); // Hebel: standardmaessig ohne Funktion
    expect(hud()).toMatch(/11\/24/);
    expect(trainer.mode).toBe("sim");
  });

  it("Tastatur: N antippen ueberspringt nicht, N 5 s halten (mit Tasten-Wiederholung) schon", { timeout: 60_000 }, async () => {
    const { trainer } = await setup();
    fireEvent.change(screen.getByLabelText("Workout wählen"), { target: { value: "vo2-5x3" } });
    fireEvent.keyDown(window, { code: "Space" });
    await tick(3);
    fireEvent.keyDown(window, { key: "n" }); fireEvent.keyUp(window, { key: "n" });
    await tick(6);
    expect(document.querySelector(".hud-time")!.textContent).not.toMatch(/Belastung/);
    fireEvent.keyDown(window, { key: "n" });
    for (let i = 0; i < 5; i++) { await tick(1); fireEvent.keyDown(window, { key: "n", repeat: true }); }
    fireEvent.keyUp(window, { key: "n" });
    await tick(2);
    expect(document.querySelector(".hud-time")!.textContent).toMatch(/Belastung/);
    expect(trainer.targetPower).toBe(230); // 115 % von 200 W
  });

  it("Verbindungsmenue: dezentes Symbol, zwei Controller-Plaetze (links/rechts)", async () => {
    render(<App manager={new DeviceManager()} initialTab="ride" />);
    expect(document.querySelector(".dev-pill")).toBeNull(); // keine grossen Felder mehr in der Kopfleiste
    const btn = screen.getByRole("button", { name: /^Verbindungen öffnen/ });
    expect(btn.getAttribute("aria-label")).toMatch(/nicht verbunden: Trainer, Herzfrequenz/);
    fireEvent.click(btn);
    const menu = screen.getByRole("dialog", { name: "Verbindungen" });
    fireEvent.click(within(menu).getByRole("button", { name: /^Steuerung:/ }));
    expect(within(menu).getByLabelText("Controller Links").textContent).toMatch(/runterschalten · Pfeiltasten/);
    expect(within(menu).getByLabelText("Controller Rechts").textContent).toMatch(/hochschalten · A B Y Z/);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Verbindungen" })).toBeNull();
  });

  it("Verpflegung: Plan rechts, Erinnerung zur Einnahmezeit", { timeout: 60_000 }, async () => {
    await setup();
    fireEvent.change(screen.getByLabelText("Workout wählen"), { target: { value: "z2-90" } });
    expect(document.querySelector(".fuel")!.textContent).toMatch(/KH\/h/);
    fireEvent.keyDown(window, { code: "Space" });
    await tick(905);
    const rem = document.querySelector(".fuel-reminder");
    expect(rem!.textContent).toMatch(/ml trinken/);
    expect(within(rem as HTMLElement).getByRole("button", { name: /Erledigt/ })).toBeTruthy();
    // Start/Pause (Zwift A bzw. Leertaste) quittiert den Hinweis – die Fahrt laeuft weiter
    const before = document.querySelector(".hud-time")!.textContent;
    fireEvent.keyDown(window, { code: "Space" }); fireEvent.keyUp(window, { code: "Space" });
    expect(document.querySelector(".fuel-reminder")).toBeNull();
    await tick(3);
    expect(document.querySelector(".hud-time")!.textContent).not.toBe(before);
    expect(screen.queryByText(/pausiert/i)).toBeNull();
    expect(document.querySelector(".fuel-next")!.textContent).toMatch(/Nächste Einnahme/);
  });
});

describe("Profil: Zeitraum im Track Record", () => {
  it("Gesamt / 30 Tage / 7 Tage", async () => {
    localStorage.clear();
    await db.rides.clear(); await db.streams.clear();
    const p = { ...defaultProfile(), ftpHistory: [{ date: "2026-01-01", watts: 250 }] };
    saveProfile(p);
    await seedDemo(p, 120);
    render(<App manager={new DeviceManager()} initialTab="ride" />);
    fireEvent.click(screen.getByLabelText("Profil öffnen"));
    const km = () => Number(document.querySelector(".pc-stat b")!.textContent!.replace(/\D/g, ""));
    await vi.waitFor(() => expect(km()).toBeGreaterThan(100));
    const all = km();
    fireEvent.click(screen.getByRole("radio", { name: "Letzte 30 Tage" }));
    const d30 = km();
    fireEvent.click(screen.getByRole("radio", { name: "Letzte 7 Tage" }));
    const d7 = km();
    console.log(`Track Record km: gesamt ${all}, 30 Tage ${d30}, 7 Tage ${d7}`);
    expect(d30).toBeLessThan(all);
    expect(d7).toBeLessThan(d30);
    cleanup();
  });
});
