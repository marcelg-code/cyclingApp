import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceManager, SimHeartRate, SimTrainer } from "@rideapp/devices";
import { App } from "../App";
import { db } from "../db";

async function tick(sec: number) {
  for (let i = 0; i < sec; i++) await act(async () => { vi.advanceTimersByTime(1000); });
}
const overlay = () => document.querySelector(".overlay")?.textContent ?? "";
const elapsedText = () => document.querySelector(".cstats li[data-elapsed]")?.getAttribute("data-elapsed");
const remainText = () => document.querySelector(".cstats li.remain b")?.textContent;

async function setup() {
  const m = new DeviceManager();
  const trainer = new SimTrainer(), hr = new SimHeartRate();
  m.add(trainer); m.add(hr);
  render(<App manager={m} initialTab="ride" />);
  await act(async () => { await trainer.connect(); await hr.connect(); });
  return { trainer };
}

describe("Simulation: Fahrt mit simuliertem KICKR + HF", () => {
  beforeEach(async () => {
    localStorage.clear();
    await db.rides.clear(); await db.streams.clear();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

  it("VO2max: Start mit dem ersten Tritt, Intensität 95 %, Blöcke mit Sternen, Auto-Pause → Nachfrage → Auto-Ende", { timeout: 60_000 }, async () => {
    const { trainer } = await setup();
    fireEvent.change(screen.getByLabelText("Workout wählen"), { target: { value: "vo2-5x3" } });
    fireEvent.change(screen.getByLabelText("Strecke wählen"), { target: { value: "kehrenberg" } });

    // Aufmerksamkeitsmodus: Start-Knopf scharf, aber erst Treten startet
    trainer.setPedaling(false);
    fireEvent.click(screen.getByText("▶ Training starten"));
    await tick(4);
    expect(overlay()).toMatch(/Tritt in die Pedale/);
    expect(elapsedText()).toBe("00:00");
    // rechts: Restzeit statt Fahrzeit – vor dem Start die ganze Dauer
    const total0 = remainText()!;
    expect(total0).toMatch(/^\d/);
    expect(document.querySelector(".cstats li.remain small")!.textContent).toBe(`Rest · von ${total0}`);
    trainer.setPedaling(true);
    await tick(2);
    expect(overlay()).toBe("");

    await tick(620); // im 1. Intervall
    // Restzeit läuft herunter: Rest + gefahren = Gesamtdauer
    const toSec = (t: string) => t.split(":").map(Number).reduce((a, b) => a * 60 + b, 0);
    expect(toSec(remainText()!) + toSec(elapsedText()!)).toBe(toSec(total0));
    expect(trainer.targetPower).toBe(230); // 115 % von FTP 200
    // Intensitaet senken: 5 × Pfeil runter = 95 % (1-%-Schritte)
    for (let i = 0; i < 5; i++) fireEvent.keyDown(window, { key: "ArrowDown" });
    await tick(1);
    expect(document.querySelector(".intensity b")!.textContent).toBe("95 %");
    expect(trainer.targetPower).toBe(219); // 230 × 0,95
    expect(document.querySelector(".hud-target b")!.textContent).toMatch(/^219/);
    // Zielbox: Zone, Zeitbalken (0–100 %), Vorschau „Danach"; Minikarte mit Abstand zum nächsten Tor
    expect(document.querySelector(".hc-zone")!.textContent).toMatch(/Z\d/);
    const bar = document.querySelector('.hc-bar[role="progressbar"]')!;
    const pct = Number(bar.getAttribute("aria-valuenow"));
    expect(pct).toBeGreaterThanOrEqual(0);
    expect(pct).toBeLessThanOrEqual(100);
    expect(document.querySelector(".hc-next")!.textContent).toMatch(/Danach.*W/);
    expect(document.querySelector(".minimap")!.getAttribute("aria-label")).toMatch(/Streckenkarte/);
    expect(document.querySelector(".minimap .mm-gate")).not.toBeNull();
    const gateTxt = document.querySelector(".mm-gate-txt")!.textContent!;
    expect(gateTxt).toMatch(/^Tor \d/);
    await tick(10);
    expect(Number(bar.getAttribute("aria-valuenow"))).toBeGreaterThan(pct); // Balken füllt sich
    // Bloecke: Einfahren absolviert, aktueller Block markiert, max. 10 sichtbar
    expect(document.querySelector(".blocks-count")!.textContent).toMatch(/1 \/ 12/);
    expect(document.querySelectorAll(".block-list li.current")).toHaveLength(1);
    expect(document.querySelectorAll(".block-list li:not(.more)").length).toBeLessThanOrEqual(10);
    expect(document.querySelector(".stars .star.gold, .stars .star.silver")).not.toBeNull();
    // virtuelle Strecke: Tempo aus der Physik
    const speed = Number(document.querySelector('.cstats li[title="Geschwindigkeit (virtuell)"] b')!.textContent!.replace(",", "."));
    expect(speed).toBeGreaterThan(10);
    console.log("Links:", document.querySelector(".block-list")!.textContent!.slice(0, 160));
    console.log("Bestwerte:", document.querySelector(".live-bests")!.textContent);

    // Aufhoeren zu treten: 10 s -> Pause, +20 s -> Nachfrage, +30 s -> automatisch beendet + gespeichert
    trainer.setPedaling(false);
    await tick(11);
    expect(overlay()).toMatch(/Pause – du trittst gerade nicht/);
    const frozen = elapsedText();
    await tick(5);
    expect(elapsedText()).toBe(frozen); // Zeit steht in der Pause
    await tick(16);
    expect(overlay()).toMatch(/Training beenden\?/);
    await tick(31);
    await vi.waitFor(async () => expect(await db.rides.count()).toBe(1), { timeout: 5000 });
    const rec = (await db.rides.toArray())[0]!;
    console.log(`Auto-Ende: ${rec.name}, ${rec.summary.durationSec} s, ${rec.summary.distanceKm.toFixed(2)} km (virtuell), Ø ${Math.round(rec.summary.avgPower)} W`);
    expect(rec.summary.durationSec).toBeGreaterThan(620);
    expect(rec.summary.distanceKm).toBeGreaterThan(3);
    expect(rec.route).toEqual({ id: "kehrenberg", name: "Kehrenberg" });
    expect(rec.summary.elevation!.gainM).toBeGreaterThan(20); // Anfahrt zum Kehrenberg steigt leicht
    const st = await db.streams.get(rec.id);
    expect(st!.ele!.length).toBe(rec.summary.durationSec);
    expect(await screen.findByText("Bestwerte dieser Fahrt")).toBeTruthy(); // Analyse geöffnet
  });

  it("Free Ride: Pause durch Nichttreten, Weiterfahren durch Treten, kurze Fahrt wird nicht gespeichert", async () => {
    const { trainer } = await setup();
    // Freie Fahrt startet im Strecken-Modus; L schaltet den Watt-Lock ein (Startwert auf 5 W gerundet), ↑ = +1 W
    fireEvent.keyDown(window, { key: "l" });
    await act(async () => {});
    const w0 = trainer.targetPower;
    expect(w0 % 5).toBe(0);
    expect(trainer.mode).toBe("erg");
    for (let i = 0; i < 2; i++) { fireEvent.keyDown(window, { key: "ArrowUp" }); fireEvent.keyUp(window, { key: "ArrowUp" }); }
    await act(async () => {});
    expect(trainer.targetPower).toBe(w0 + 2);
    fireEvent.keyDown(window, { code: "Space" }); // scharf
    await tick(3);
    trainer.setPedaling(false);
    await tick(11);
    expect(overlay()).toMatch(/Pause/);
    trainer.setPedaling(true);
    await tick(2);
    expect(overlay()).toBe(""); // automatisch weiter
    fireEvent.click(screen.getByText("Beenden & speichern"));
    await act(async () => {});
    expect(await db.rides.count()).toBe(0); // < 30 s
    expect(screen.getByText("▶ Training starten")).toBeTruthy();
  });
});
