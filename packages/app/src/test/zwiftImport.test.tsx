import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceManager } from "@rideapp/devices";
import { FIT_SUB_SPORT, ZWIFT_MANUFACTURER, defaultProfile, encodeFitActivity, type TrackPoint } from "@rideapp/core";
import { App } from "../App";
import { db } from "../db";
import { saveProfile } from "../profileStore";

const profile = { ...defaultProfile(), ftpHistory: [{ date: "2026-01-01", watts: 220 }, { date: "2026-10-01", watts: 260 }] };

function zwiftFile(name: string, start: number, o: { min?: number; watts?: number; manufacturer?: number } = {}) {
  const pts: TrackPoint[] = [];
  let dist = 0;
  for (let i = 0; i < (o.min ?? 30) * 60; i++) {
    dist += 9;
    pts.push({ lat: -11.64 + dist * 1e-6, lon: 166.95, time: start + i * 1000, power: o.watts ?? 200, hr: 140, cadence: 90, speed: 9, ele: 20, distance: dist });
  }
  const man = o.manufacturer ?? ZWIFT_MANUFACTURER;
  const bytes = encodeFitActivity(pts, { manufacturer: man, sport: 2, subSport: man === ZWIFT_MANUFACTURER ? FIT_SUB_SPORT.virtualActivity : FIT_SUB_SPORT.indoorCycling });
  return new File([new Uint8Array(bytes)], name, { type: "application/octet-stream" });
}

beforeEach(async () => {
  localStorage.clear();
  await db.rides.clear(); await db.streams.clear();
  saveProfile(profile);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const pick = (files: File[]) => fireEvent.change(screen.getByLabelText("Zwift-FIT-Dateien wählen"), { target: { files } });

describe("Zwift-Sammel-Import", () => {
  it("Vorschau, Uebernahme mit FTP zum Fahrtdatum, keine Duplikate beim zweiten Import", async () => {
    render(<App manager={new DeviceManager()} initialTab="ride" />);
    fireEvent.click(within(screen.getByRole("navigation")).getByText("Tagebuch"));
    fireEvent.click(await screen.findByText("Zwift-Fahrten importieren"));
    const may = Date.UTC(2026, 4, 12, 17), nov = Date.UTC(2026, 10, 3, 18);
    pick([
      zwiftFile("2026-05-12-17-00-00.fit", may, { min: 60, watts: 200 }),
      zwiftFile("2026-11-03-18-00-00.fit", nov, { min: 45, watts: 230 }),
      zwiftFile("kopie-von-zwift.com.fit", nov, { min: 45, watts: 230 }), // gleiche Fahrt von zwift.com
      zwiftFile("garmin-indoor.fit", Date.UTC(2026, 6, 1, 7), { manufacturer: 1 }),
      new File([new Uint8Array([1, 2, 3])], "kaputt.fit"),
      new File(["x"], "notiz.txt"),
    ]);
    const sum = await screen.findByLabelText("Import-Vorschau");
    expect(sum.textContent).toMatch(/5 Dateien:/);
    expect(sum.textContent).toMatch(/2 neu/);
    expect(sum.textContent).toMatch(/1 doppelt/);
    expect(sum.textContent).toMatch(/1 nicht von Zwift/);
    expect(sum.textContent).toMatch(/1 nicht lesbar/);
    expect(screen.getAllByText("Zwift · Watopia").length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole("button", { name: /^2 Fahrten übernehmen/ }));
    expect(await screen.findByText(/2 Fahrten aus Zwift im Tagebuch/)).toBeTruthy();
    const rides = (await db.rides.toArray()).sort((a, b) => a.startedAt - b.startedAt);
    expect(rides.map((r) => [r.source, r.external?.kind, r.snapshot.ftp, r.summary.durationSec])).toEqual([
      ["import", "zwift", 220, 3600], // Mai: FTP 220
      ["import", "zwift", 260, 2700], // November: FTP 260
    ]);
    expect(rides[0]!.summary.avgPower).toBe(200);
    expect(rides[0]!.summary.tss).toBeGreaterThan(0);
    expect(await db.streams.count()).toBe(2);
    fireEvent.click(screen.getByText("Fertig"));
    await waitFor(() => expect(document.querySelectorAll("table.rides tbody tr").length).toBe(2));
    expect(document.querySelector("table.rides")!.textContent).toMatch(/Zwift/);

    // zweiter Import derselben Dateien: nichts Neues
    fireEvent.click(screen.getByText("Zwift-Fahrten importieren"));
    pick([zwiftFile("2026-05-12-17-00-00.fit", may, { min: 60 })]);
    expect((await screen.findByLabelText("Import-Vorschau")).textContent).toMatch(/0 neu.*1 schon im Tagebuch/);
    expect((screen.getByRole("button", { name: "Nichts Neues zu übernehmen" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("Nicht-Zwift-Indoor-Fahrten nur auf Wunsch", async () => {
    render(<App manager={new DeviceManager()} initialTab="ride" />);
    fireEvent.click(within(screen.getByRole("navigation")).getByText("Tagebuch"));
    fireEvent.click(await screen.findByText("Zwift-Fahrten importieren"));
    pick([zwiftFile("garmin.fit", Date.UTC(2026, 6, 1, 7), { manufacturer: 1 })]);
    await screen.findByLabelText("Import-Vorschau");
    expect(screen.getByRole("button", { name: "Nichts Neues zu übernehmen" })).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/auch Indoor-Fahrten anderer Apps/));
    fireEvent.click(screen.getByRole("button", { name: /^1 Fahrt übernehmen/ }));
    await screen.findByText(/1 Fahrt aus Zwift im Tagebuch/);
    expect(await db.rides.count()).toBe(1);
  });
});
