import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceManager } from "@rideapp/devices";
import { WORKOUT_LIBRARY, defaultProfile, seededRandom, simulateWorkout } from "@rideapp/core";
import { App } from "../App";
import { db, saveRide } from "../db";
import { saveProfile } from "../profileStore";

const profile = { ...defaultProfile(), name: "Alex", weightKg: 75, ftpHistory: [{ date: "2026-01-01", watts: 250 }] };
const W = (id: string) => WORKOUT_LIBRARY.find((x) => x.id === id)!;
const card = (name: string) => screen.getByRole("button", { name: `Vorschau: ${name}` }).closest("article")!;

beforeEach(async () => {
  localStorage.clear();
  await Promise.all([db.rides.clear(), db.streams.clear(), db.achievements.clear()]);
  saveProfile(profile);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Trainings: Beratung passend zur Form", () => {
  it("nach harter Einheit: Karten zeigen, was heute passt; Filter „Passend“; Vorschau erklärt Wirkung und Auswirkung", async () => {
    const wo = W("thr-2x20");
    await saveRide({ streams: simulateWorkout(wo, { ftp: 250, maxHr: 190, rand: seededRandom(3) }), startedAt: Date.now() - 0.3 * 86_400_000, profile, workout: wo });
    render(<App manager={new DeviceManager()} initialTab="trainings" />);
    expect(await screen.findByText(/Deine Form heute/)).toBeTruthy();
    await waitFor(() => expect(within(card("VO2max 4 × 4 min")).getByLabelText(/^Heute eher nicht/)).toBeTruthy()); // Fahrten geladen
    expect(screen.getByText(/empfohlen:/).textContent).toMatch(/Grundlage|Erholung/);
    expect(within(card("Grundlage 60 min")).getByLabelText(/^(Ideal heute|Passt heute)/)).toBeTruthy();
    // Filter: nur passende Trainings, VO2max verschwindet
    const total = document.querySelectorAll(".wo-card").length;
    fireEvent.click(screen.getByRole("button", { name: /Passend zu meiner Form/ }));
    const shown = document.querySelectorAll(".wo-card").length;
    expect(shown).toBeGreaterThan(0);
    expect(shown).toBeLessThan(total);
    expect(screen.queryByRole("button", { name: "Vorschau: VO2max 4 × 4 min" })).toBeNull();
    expect(document.querySelector(".wo-card .fit-badge")!.className).toMatch(/ideal/); // beste zuerst
    // Vorschau: Für dich heute
    fireEvent.click(screen.getByRole("button", { name: "Vorschau: Grundlage 60 min" }));
    const sec = await screen.findByRole("region", { name: "Für dich heute" });
    expect(within(sec).getByRole("heading", { name: /^Wirkung/ })).toBeTruthy();
    expect(within(sec).getByText(/Mitochondrien/)).toBeTruthy();
    expect(within(sec).getByText("Hilfreich für")).toBeTruthy();
    expect(within(sec).getByText("Form morgen")).toBeTruthy();
    expect(within(sec).getByText("Erholt in")).toBeTruthy();
    expect(within(sec).getByText(/Harte Einheit heute oder gestern/)).toBeTruthy();
  }, 60_000);
});
