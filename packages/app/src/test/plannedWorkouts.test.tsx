import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceManager } from "@rideapp/devices";
import { defaultProfile, type UserProfile } from "@rideapp/core";
import { App } from "../App";
import { db } from "../db";
import { loadProfile, saveProfile } from "../profileStore";
import { MAX_PLANNED_KEPT, localIsoDay, upsertCustomWorkout } from "../trainings/workoutImport";

const ZWO = (name: string) => `<workout_file><name>${name}</name><sportType>bike</sportType><workout>
  <Warmup Duration="600" PowerLow="0.5" PowerHigh="0.75"/>
  <IntervalsT Repeat="3" OnDuration="600" OffDuration="300" OnPower="0.9" OffPower="0.55"/>
  <Cooldown Duration="300" PowerLow="0.65" PowerHigh="0.4"/>
</workout></workout_file>`;
const MRC = `[COURSE HEADER]\nFILE NAME = Rampen\nMINUTES PERCENT\n[END COURSE HEADER]\n[COURSE DATA]\n0\t50\n10\t50\n10\t100\n20\t100\n[END COURSE DATA]`;

const start = (tab: "home" | "trainings", p: Partial<UserProfile> = {}) => {
  saveProfile({ ...defaultProfile(), name: "Alex", ftpHistory: [{ date: "2026-01-01", watts: 200 }], ...p });
  render(<App manager={new DeviceManager()} initialTab={tab} />);
};
const desktop = () => { const meta = document.createElement("meta"); meta.name = "rideapp-session"; meta.content = "t"; document.head.appendChild(meta); };

// Vorschau-Dialog ist lazy: Modul vorab laden, damit der erste Transform unter Last nicht die Wartezeit sprengt
beforeAll(async () => { await import("../trainings/WorkoutPreviewDialog"); }, 60_000);

beforeEach(async () => {
  localStorage.clear();
  await Promise.all([db.rides.clear(), db.streams.clear(), db.achievements.clear()]);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); document.querySelector('meta[name="rideapp-session"]')?.remove(); });

describe("Trainingsdatei importieren (TrainingPeaks, Zwift …)", () => {
  it("ZWO und MRC werden eigene Workouts, Fehler werden genannt", async () => {
    start("trainings");
    const input = await screen.findByLabelText("Trainingsdatei importieren (ZWO, MRC, ERG)");
    fireEvent.change(input, { target: { files: [new File([ZWO("Sweet Spot TP")], "sst.zwo"), new File([MRC], "rampen.mrc"), new File(["kein Training"], "notiz.txt")] } });
    const note = await screen.findByText(/2 Trainings übernommen/);
    expect(note.textContent).toMatch(/notiz\.txt: Unbekanntes Format/);
    const mine = loadProfile().customWorkouts ?? [];
    expect(mine.map((w) => w.name).sort()).toEqual(["Rampen", "Sweet Spot TP"]);
    expect(mine.every((w) => w.custom && /^my-file-/.test(w.id))).toBe(true);
    // gleiche Datei nochmal → kein Duplikat
    fireEvent.change(input, { target: { files: [new File([ZWO("Sweet Spot TP")], "sst.zwo")] } });
    await screen.findByText(/„Sweet Spot TP“ übernommen/);
    expect(loadProfile().customWorkouts).toHaveLength(2);
    // Vorschau öffnet sich bei einer einzelnen Datei
    // (Selektor statt Rollensuche: die berechnet jedes Mal alle 150 Karten und blockiert unter Last das Nachladen)
    await waitFor(() => expect(document.querySelector("[role=dialog]")?.getAttribute("aria-label")).toBe("Vorschau: Sweet Spot TP"));
  }, 90_000);
});

describe("Home: geplante Einheiten über intervals.icu (TrainingPeaks)", () => {
  const fake = (planned: unknown[], connected = true) => {
    const calls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      calls.push(url);
      const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
      if (url === "/api/status") return json({ intervals: { connected, athlete: "Alex" }, strava: { configured: false, connected: false, settings: {} }, wahoo: { configured: false, connected: false, settings: {} } });
      if (url.startsWith("/api/intervals/planned")) return json({ planned });
      return json({ error: "x" }, 404);
    });
    return calls;
  };
  const today = localIsoDay(Date.now());

  it("zeigt die Einheit von heute; Fahren übernimmt sie als eigenes Workout", async () => {
    desktop();
    const calls = fake([{ id: "501", name: "TP: Sweet Spot 3x10", date: today, description: "Vom Coach", durationSec: 3600, load: 72, type: "Ride", zwo: ZWO("SST") }]);
    start("home");
    const panel = await screen.findByRole("region", { name: "Geplante Einheiten" });
    expect(within(panel).getByText("TP: Sweet Spot 3x10")).toBeTruthy();
    expect(panel.textContent).toMatch(/Heute/);
    expect(panel.textContent).toMatch(/72 TSS/);
    expect(panel.textContent).toMatch(/Vom Coach/);
    const q = calls.find((c) => c.startsWith("/api/intervals/planned"))!;
    expect(q).toMatch(new RegExp(`oldest=${today}&newest=\\d{4}-\\d{2}-\\d{2}$`));
    // Vorschau öffnen, von dort fahren
    fireEvent.click(within(panel).getByRole("button", { name: /Aufbau/ }));
    const dlg = await screen.findByRole("dialog");
    expect(dlg.textContent).toMatch(/TP: Sweet Spot 3x10/);
    fireEvent.click(within(dlg).getByRole("button", { name: /fahren|Los/i }));
    await waitFor(() => expect((loadProfile().customWorkouts ?? []).map((w) => w.id)).toEqual(["my-plan-501"]));
    expect(localStorage.getItem("rideapp.workout")).toMatch(/my-plan-501/);
  });

  it("ohne Schritte: Hinweis und Freies Fahren; nicht verbunden: kein Panel", async () => {
    desktop();
    fake([{ id: "7", name: "Lockere Runde", date: today, description: "", durationSec: 3600, load: null, type: "Ride", zwo: null }]);
    start("home");
    const panel = await screen.findByRole("region", { name: "Geplante Einheiten" });
    expect(panel.textContent).toMatch(/Ohne Intervall-Schritte/);
    expect(within(panel).getByRole("button", { name: "Freies Fahren" })).toBeTruthy();
    cleanup();
    fake([], false);
    start("home");
    await screen.findByText(/, Alex!/);
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByRole("region", { name: "Geplante Einheiten" })).toBeNull();
  });

  it("ohne Desktop-Dienst wird nichts abgefragt", async () => {
    const calls = fake([]);
    start("home");
    await screen.findByText(/, Alex!/);
    expect(calls.some((c) => c.includes("intervals"))).toBe(false);
  });

  it("übernommene geplante Einheiten werden begrenzt, eigene bleiben", () => {
    let p: UserProfile = { ...defaultProfile(), customWorkouts: [{ version: 1, id: "my-own-0001", name: "Eigen", custom: true, steps: [{ type: "steady", durationSec: 60, percentFtp: 50 }] }] };
    for (let i = 0; i < MAX_PLANNED_KEPT + 5; i++) p = upsertCustomWorkout(p, { version: 1, id: `my-plan-${i}`, name: `P${i}`, custom: true, steps: [{ type: "steady", durationSec: 60, percentFtp: 60 }] });
    const ids = p.customWorkouts!.map((w) => w.id);
    expect(ids).toContain("my-own-0001");
    expect(ids.filter((x) => x.startsWith("my-plan-"))).toHaveLength(MAX_PLANNED_KEPT);
    expect(ids).not.toContain("my-plan-0");
  });
});
