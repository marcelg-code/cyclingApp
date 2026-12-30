import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceManager } from "@rideapp/devices";
import { defaultProfile, type Workout } from "@rideapp/core";
import { App } from "../App";
import { db } from "../db";
import { loadProfile, saveProfile } from "../profileStore";

const mine: Workout = { version: 1, id: "my-sst-000001", name: "Mein Sweet Spot", custom: true, description: "3 × 10 min",
  steps: [{ type: "steady", durationSec: 600, percentFtp: 60 }, { type: "repeat", times: 3, steps: [{ type: "steady", durationSec: 600, percentFtp: 90 }, { type: "steady", durationSec: 300, percentFtp: 55 }] }] };
const annas = { id: "my-vo2-000002", name: "Annas VO2-Leiter", steps: [{ type: "steady", durationSec: 600, percentFtp: 60 }, { type: "repeat", times: 5, steps: [{ type: "steady", durationSec: 180, percentFtp: 115 }, { type: "steady", durationSec: 180, percentFtp: 50 }] }] };

const desktop = () => { const meta = document.createElement("meta"); meta.name = "rideapp-session"; meta.content = "t"; document.head.appendChild(meta); };
const fake = () => {
  const puts: unknown[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input), method = init?.method ?? "GET";
    const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
    if (url === "/api/community/status") return json({ joined: true, url: "https://community.example.org", communityId: "RA-X", settings: { shareRides: false, shareAchievements: false, shareDetails: false } });
    if (url === "/api/community/workouts" && method === "GET") return json({ own: [], connected: [{ author: { publicId: "Anna1234", displayName: "Anna" }, workouts: [annas, { id: "boese", steps: [] }] }] });
    if (url === "/api/community/workouts" && method === "PUT") { puts.push(JSON.parse(String(init?.body))); return json({ ok: true, stored: 1 }); }
    if (url === "/api/status") return json({ strava: { configured: false, connected: false, settings: {} }, wahoo: { configured: false, connected: false, settings: {} } });
    return json({ error: "x" }, 404);
  });
  return puts;
};

beforeEach(async () => {
  localStorage.clear();
  await Promise.all([db.rides.clear(), db.streams.clear(), db.achievements.clear()]);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); document.querySelector('meta[name="rideapp-session"]')?.remove(); });

describe("Eigene Trainings mit Verbundenen teilen", () => {
  it("Haken teilt nur Name/Ablauf; Trainings Verbundener erscheinen mit Autor und lassen sich anpassen", async () => {
    desktop();
    const puts = fake();
    saveProfile({ ...defaultProfile(), name: "Alex", ftpHistory: [{ date: "2026-01-01", watts: 200 }], customWorkouts: [mine] });
    render(<App manager={new DeviceManager()} initialTab="trainings" />);

    // Annas Training (ungueltiges faellt weg)
    const filter = await screen.findByRole("button", { name: /Von Verbundenen \(1\)/ });
    fireEvent.click(filter);
    const card = (await screen.findByText("Annas VO2-Leiter")).closest("article")!;
    expect(card.textContent).toMatch(/von Anna/);
    expect(within(card).queryByRole("button", { name: "Bearbeiten" })).toBeNull();
    expect(within(card).queryByLabelText(/Mit Verbundenen teilen/)).toBeNull();
    fireEvent.click(filter);

    // eigenes Training teilen
    const own = (await screen.findByText("Mein Sweet Spot")).closest("article")!;
    fireEvent.click(within(own).getByLabelText(/Mit Verbundenen teilen/));
    expect(loadProfile().customWorkouts![0]!.shared).toBe(true);
    await waitFor(() => expect(puts).toHaveLength(1), { timeout: 4000 });
    const sent = (puts[0] as { workouts: Record<string, unknown>[] }).workouts;
    expect(sent.map((w) => w.id)).toEqual(["my-sst-000001"]);
    expect(Object.keys(sent[0]!).sort()).toEqual(["description", "id", "name", "steps"]);

    // Annas Training als Vorlage anpassen
    fireEvent.click(screen.getByRole("button", { name: /Von Verbundenen/ }));
    const c2 = (await screen.findByText("Annas VO2-Leiter")).closest("article")!;
    fireEvent.click(within(c2).getByRole("button", { name: "Anpassen" }));
    expect((await screen.findByDisplayValue("Annas VO2-Leiter (von Anna)"))).toBeTruthy();
  }, 30_000);
});
