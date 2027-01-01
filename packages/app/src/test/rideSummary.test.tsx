import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WORKOUT_LIBRARY, currentFtp, defaultProfile, type RideRecord, type UserProfile } from "@rideapp/core";
import { db, saveRide } from "../db";
import { RideSummaryDialog } from "../diary/RideSummaryDialog";

const ramp = WORKOUT_LIBRARY.find((w) => w.id === "ftp-ramp")!;
const flat = (n: number, v: number) => Array.from({ length: n }, () => v);
/** Rampentest bis 350 W: 5 min Einfahren, dann jede Minute +15 W */
const power = [...flat(300, 120), ...Array.from({ length: 16 }, (_, i) => flat(60, 125 + i * 15)).flat()];
const profile: UserProfile = { ...defaultProfile(), name: "Alex", weightKg: 75, ftpHistory: [{ date: "2026-01-01", watts: 250 }] };

async function savedRamp(simulated = false): Promise<RideRecord> {
  return saveRide({ streams: { power, hr: flat(power.length, 150), cadence: flat(power.length, 90), speed: flat(power.length, 32), target: power.map((p) => p) },
    startedAt: Date.now() - power.length * 1000, profile, workout: ramp, route: { id: "seenrunde", name: "Seenrunde" }, simulated });
}

beforeEach(async () => { localStorage.clear(); await Promise.all([db.rides.clear(), db.streams.clear(), db.achievements.clear()]); vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Zusammenfassung nach der Fahrt", () => {
  it("Kernzahlen, Verlauf, Form morgen; FTP-Test: neue FTP übernehmen (Fahrt behält ihre FTP)", async () => {
    const rec = await savedRamp();
    const onUpdate = vi.fn(), onClose = vi.fn();
    render(<RideSummaryDialog ride={rec} rides={[rec]} profile={profile} onUpdateProfile={onUpdate} onClose={onClose} />);
    const dlg = screen.getByRole("dialog", { name: "Zusammenfassung der Fahrt" });
    expect(dlg.textContent).toMatch(/Rampentest/);
    expect(dlg.textContent).toMatch(/Form morgen/);
    const card = await screen.findByRole("region", { name: "Ergebnis FTP-Test" });
    expect(card.textContent).toMatch(/Neue FTP: 263 W/);
    expect(dlg.textContent).toMatch(/FTP-Test ausgewertet/);
    expect(card.textContent).toMatch(/bisher 250 W · \+13 W/);
    expect(await screen.findByRole("img", { name: /Leistungsverlauf/ })).toBeTruthy();
    expect(dlg.textContent).toMatch(/Plan gegen Ist/);
    fireEvent.click(within(card).getByRole("button", { name: "FTP übernehmen" }));
    const next = onUpdate.mock.calls[0]![0] as UserProfile;
    expect(currentFtp(next)).toBe(263);
    expect(next.ftpHistory).toHaveLength(2);
    expect(card.textContent).toMatch(/Diese Fahrt behält 250 W/);
    expect((await db.rides.get(rec.id))!.snapshot.ftp).toBe(250);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("mit dem simulierten Trainer kein FTP-Vorschlag", async () => {
    const rec = await savedRamp(true);
    render(<RideSummaryDialog ride={rec} rides={[rec]} profile={profile} onUpdateProfile={() => {}} onClose={() => {}} />);
    await screen.findByRole("img", { name: /Leistungsverlauf/ });
    expect(screen.queryByRole("region", { name: "Ergebnis FTP-Test" })).toBeNull();
  });

  it("übersprungene Blöcke: im Ziel, aber unter 80 % gefahren ist nicht „geschafft“", () => {
    const rec: RideRecord = { id: "x", source: "live", name: "Mini-Regeneration", startedAt: Date.now() - 200_000, snapshot: { ftp: 250, weightKg: 75 }, workoutId: "rec-15", category: "recovery", compliance: null,
      summary: { durationSec: 193, avgPower: 112, maxPower: 129, np: 114, intensityFactor: 0.45, tss: 1, workKj: 22, avgHr: null, maxHr: null, avgCadence: 88, distanceKm: 1.4, powerZoneSec: [193, 0, 0, 0, 0, 0, 0], hrZoneSec: [0, 0, 0, 0, 0], bestEfforts: {} } } as unknown as RideRecord;
    const text = (doneSec: number) => { render(<RideSummaryDialog ride={{ ...rec, execution: { doneSec, totalSec: 900, intensity: 100 } }} completed rides={[rec]} profile={profile} onUpdateProfile={() => {}} onClose={() => {}} />); const t = screen.getByRole("dialog").textContent!; cleanup(); return t; };
    expect(text(193)).toMatch(/Training beendet · 21 % des Plans/);
    expect(text(800)).toMatch(/Training geschafft/);
  });
});
