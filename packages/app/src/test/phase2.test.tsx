import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceManager, SimTrainer } from "@rideapp/devices";
import { defaultProfile } from "@rideapp/core";
import { App } from "../App";
import { db, getStreams, seedDemo } from "../db";
import { createBackup, restoreBackup } from "../backup";
import { saveProfile } from "../profileStore";

const profile = { ...defaultProfile(), ftpHistory: [{ date: "2026-01-01", watts: 250 }] };

beforeEach(async () => { localStorage.clear(); await db.rides.clear(); await db.streams.clear(); vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("Datensicherung", () => {
  it("Export → alles loeschen → Einspielen: verlustfrei, keine Duplikate", async () => {
    await seedDemo(profile, 30);
    const before = await db.rides.toArray();
    const someId = before[0]!.id;
    const streamsBefore = await getStreams(someId);
    const json = JSON.stringify(await createBackup({ ...profile, name: "Sicherungstest" }));
    await db.rides.clear(); await db.streams.clear();
    const r = await restoreBackup(json);
    expect(r.added).toBe(before.length);
    expect(r.profile?.name).toBe("Sicherungstest");
    expect(await getStreams(someId)).toEqual(streamsBefore);
    expect((await db.rides.get(someId))?.summary).toEqual(before[0]!.summary);
    const again = await restoreBackup(json);
    expect(again).toMatchObject({ added: 0, skipped: before.length });
    console.log(`Sicherung: ${before.length} Fahrten, ${(json.length / 1024).toFixed(0)} KB`);
  });
  it("lehnt ungueltige und manipulierte Dateien ab", async () => {
    await expect(restoreBackup("kein json")).rejects.toThrow(/Keine gültige/);
    await expect(restoreBackup(JSON.stringify({ app: "Andere", version: 1, rides: [], streams: {} }))).rejects.toThrow(/Keine RideApp-Sicherung/);
    await seedDemo(profile, 30); // genug Fahrten (zufaellige Beispieldaten) fuer drei Manipulationen
    const b = await createBackup(profile);
    expect(b.rides.length).toBeGreaterThanOrEqual(4);
    await db.rides.clear(); await db.streams.clear();
    const bad = structuredClone(b);
    bad.rides[0]!.id = "../../böse";                       // ungueltige ID
    (bad.rides[1] as unknown as { source: string }).source = "hacker"; // unbekannte Quelle
    bad.streams[bad.rides[2]!.id]!.power = "AAAA";         // Rohdaten passen nicht zur Dauer
    const r = await restoreBackup(JSON.stringify(bad));
    expect(r.skipped).toBe(3);
    expect(r.added).toBe(b.rides.length - 3);
  });
});

describe("Auswertung: Fitness & Form", () => {
  it("zeigt CTL/ATL/TSB mit Einordnung", async () => {
    saveProfile(profile);
    await seedDemo(profile, 120);
    render(<App manager={new DeviceManager()} initialTab="ride" />);
    fireEvent.click(within(screen.getByRole("navigation")).getByText("Auswertung"));
    expect(await screen.findByText("Fitness & Form")).toBeTruthy();
    const kpis = [...document.querySelectorAll(".fitness .kpi")].map((k) => k.textContent);
    console.log("Fitness:", kpis.join(" | "));
    expect(kpis).toHaveLength(3);
    expect(kpis[0]).toMatch(/Fitness \(CTL\)/);
  });
});

describe("Veraltete Live-Werte", () => {
  it("Trainer sendet > 3 s nichts → Feld orange, Leistung als veraltet markiert", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    const m = new DeviceManager();
    const t = new SimTrainer();
    m.add(t);
    render(<App manager={m} initialTab="ride" />);
    await act(async () => { await t.connect(); });
    await act(async () => { vi.advanceTimersByTime(2000); });
    expect(document.querySelector(".stale-badge")).toBeNull();
    clearInterval((t as unknown as { timer: ReturnType<typeof setInterval> }).timer); // Trainer verstummt, bleibt "verbunden"
    await act(async () => { vi.advanceTimersByTime(4000); });
    expect(document.querySelector(".stale-badge")?.textContent).toBe("veraltet");
    expect(document.querySelector(".conn-dots i:first-child")!.className).toBe("stale"); // Statuspunkt orange
    fireEvent.click(screen.getByRole("button", { name: /^Verbindungen öffnen/ }));
    expect(screen.getByRole("button", { name: /^Trainer:/ }).textContent).toMatch(/keine Daten > 3 s/);
  });
});
