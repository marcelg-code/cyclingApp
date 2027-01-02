import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceManager } from "@rideapp/devices";
import { CATEGORY_RULE, WORKOUT_LIBRARY, createPlan, currentFtp, defaultProfile, pausePlan, planMinutes, seededRandom, simulateWorkout, templateById, type RideRecord, type UserProfile } from "@rideapp/core";
import { App } from "../App";
import { backfillJudgement, db, saveRide, setRideFeeling } from "../db";
import { loadProfile, saveProfile } from "../profileStore";
import { FTP_SNOOZE_KEY } from "../home/FtpCard";
import { weekGoal, weekTarget } from "../trainings/planWeek";
import { RideFeel } from "../diary/RideFeel";

const DAY = 86_400_000;
const base: UserProfile = { ...defaultProfile(), name: "Alex", restHr: 50, maxHr: 190, ftpHistory: [{ date: "2026-01-01", watts: 250 }] };
const wo = (id: string) => WORKOUT_LIBRARY.find((w) => w.id === id)!;
const ride = (daysAgo: number, id: string, seed: number, profile = base): Promise<RideRecord> =>
  saveRide({ streams: simulateWorkout(wo(id), { ftp: 250, maxHr: 190, rand: seededRandom(seed) }), startedAt: Date.now() - daysAgo * DAY, profile, workout: wo(id) });
beforeEach(async () => { localStorage.clear(); await Promise.all([db.rides.clear(), db.streams.clear(), db.achievements.clear()]); });
afterEach(cleanup);

describe("FTP-Hinweis auf Home", () => {
  it("neues Profil: Test zum Start vorschlagen; eigener Wert wird übernommen, auch genau 200 W", async () => {
    saveProfile(defaultProfile());
    render(<App manager={new DeviceManager()} />);
    const card = await screen.findByRole("region", { name: "Hinweis zur FTP" });
    expect(within(card).getByText("Zum Start: Bestimme deine FTP")).toBeTruthy();
    fireEvent.click(within(card).getByText("Ich kenne meine FTP"));
    fireEvent.change(within(card).getByLabelText(/FTP in Watt/), { target: { value: "200" } });
    fireEvent.click(within(card).getByText("Eintragen"));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Hinweis zur FTP" })).toBeNull());
    expect(currentFtp(loadProfile())).toBe(200);
  });
  it("Rampentest öffnet das Fahren mit dem Test; „Später“ merkt sich sieben Tage", async () => {
    saveProfile(defaultProfile());
    render(<App manager={new DeviceManager()} />);
    fireEvent.click(within(await screen.findByRole("region", { name: "Hinweis zur FTP" })).getByText("Später"));
    expect(screen.queryByRole("region", { name: "Hinweis zur FTP" })).toBeNull();
    expect(JSON.parse(localStorage.getItem(FTP_SNOOZE_KEY)!).until).toBeGreaterThan(Date.now() + 6 * DAY);
    cleanup(); localStorage.removeItem(FTP_SNOOZE_KEY);
    render(<App manager={new DeviceManager()} />);
    fireEvent.click(within(await screen.findByRole("region", { name: "Hinweis zur FTP" })).getByText("Rampentest"));
    expect(localStorage.getItem("rideapp.workout")).toBe("ftp-ramp");
  });
});

describe("Zeit heute", () => {
  it("30 Minuten: Empfehlung passt in die Zeit", async () => {
    saveProfile(base);
    render(<App manager={new DeviceManager()} />);
    const time = await screen.findByRole("group", { name: "Zeit heute" });
    fireEvent.click(within(time).getByText("30 min"));
    const txt = screen.getByTitle("Aufbau des Trainings ansehen").textContent!;
    expect(Number(/(\d+) ?min/.exec(txt)![1])).toBeLessThanOrEqual(35);
  });
});

describe("Gefühl nach der Fahrt", () => {
  it("antippen, Notiz, zurücknehmen", async () => {
    const r = await ride(0.1, "ss-2x15", 1);
    const { rerender } = render(<RideFeel ride={r} />);
    fireEvent.click(screen.getByLabelText("7 von 10: hart"));
    await waitFor(async () => expect((await db.rides.get(r.id))!.feel?.rpe).toBe(7));
    rerender(<RideFeel ride={(await db.rides.get(r.id))!} />);
    const note = screen.getByLabelText("Notiz zur Fahrt");
    fireEvent.change(note, { target: { value: "schwere Beine" } }); fireEvent.blur(note);
    await waitFor(async () => expect((await db.rides.get(r.id))!.feel?.note).toBe("schwere Beine"));
    fireEvent.click(screen.getByLabelText("7 von 10: hart"));
    await waitFor(async () => expect((await db.rides.get(r.id))!.feel).toBeUndefined());
  });
  it("Werte außerhalb 1–10 werden begrenzt", async () => {
    const r = await ride(0.1, "ss-2x15", 1);
    await setRideFeeling(r.id, { rpe: 42, note: "x".repeat(900) });
    const f = (await db.rides.get(r.id))!.feel!;
    expect(f.rpe).toBe(10); expect(f.note!.length).toBe(500);
  });
});

describe("Ein roter Faden: Wochenziel und Challenges folgen dem Plan", () => {
  const now = Date.now();
  const monday = now - ((new Date(now).getDay() + 6) % 7) * DAY;
  const plan = createPlan({ id: "p", template: templateById("ftp")!, level: "intermediate", daysPerWeek: 4, weeks: 8, start: monday, ftp: 250, lib: WORKOUT_LIBRARY, now: monday });
  const p: UserProfile = { ...base, weeklyGoal: { metric: "km", value: 300 }, plan };
  it("Ziel aus dem Plan statt eigenem Ziel; in der Pause keines", () => {
    const g = weekGoal(p, [], now);
    expect(g.source).toBe("plan");
    expect(g.goal!.value * 60).toBeCloseTo(planMinutes(weekTarget(p, [], now)!));
    expect(weekGoal({ ...p, plan: undefined }, [], now)).toMatchObject({ source: "own", goal: { metric: "km", value: 300 } });
    const ill = pausePlan(plan, { reason: "ill", from: plan.startDate }, WORKOUT_LIBRARY, now);
    expect(weekGoal({ ...p, plan: ill }, [], now)).toMatchObject({ source: "paused", goal: null });
  });
  it("Home zeigt Ziel und Challenges laut Plan; krank: keine Empfehlung", async () => {
    saveProfile(p);
    render(<App manager={new DeviceManager()} />);
    expect(await screen.findByText(/Aus deinem Trainingsplan/)).toBeTruthy();
    expect(screen.getByText(/laut Plan$/, { selector: "small" })).toBeTruthy();
    cleanup();
    saveProfile({ ...p, plan: pausePlan(plan, { reason: "ill", from: plan.startDate }, WORKOUT_LIBRARY, now) });
    render(<App manager={new DeviceManager()} />);
    expect(await screen.findByRole("region", { name: "Pause wegen Krankheit" })).toBeTruthy();
    expect(screen.getByText(/keine Challenges und kein Wochenziel/)).toBeTruthy();
    expect(screen.queryByText("Empfehlung für heute")).toBeNull();
  });
});

describe("Dasselbe Training vergleichen", () => {
  it("aus der Fahrt heraus: Blöcke mit Leistung, Puls und Trittfrequenz, älteste Fahrt ist A", async () => {
    saveProfile(base);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const a = await ride(20, "ss-2x15", 1), b = await ride(2, "ss-2x15", 2);
    await ride(1, "ss-2x20", 3);
    render(<App manager={new DeviceManager()} initialTab="diary" />);
    fireEvent.click((await screen.findAllByText(b.name))[0]!);
    expect(await screen.findByRole("region", { name: "Gefühl nach der Fahrt" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Puls-Auswertung" })).toBeTruthy();
    fireEvent.click(screen.getByText(/Mit letztem Mal vergleichen/));
    const blocks = await screen.findByRole("region", { name: "Blöcke im Vergleich" });
    expect(within(blocks).getAllByText(/^Block [12]$/, { exact: false }).length).toBeGreaterThanOrEqual(2);
    const heads = [...document.querySelectorAll(".compare-head strong")].map((x) => x.textContent);
    expect(heads).toHaveLength(2);
    expect(a.startedAt).toBeLessThan(b.startedAt);
    expect(document.querySelector(".compare-head .muted")!.textContent).toMatch(/ältere Fahrt/);
    vi.restoreAllMocks();
  });
});

describe("Ältere Fahrten neu einordnen", () => {
  it("einmalig: Regel vermerkt, Tropfen unverändert", async () => {
    const r = await ride(5, "ss-2x15", 1);
    await db.rides.where("id").equals(r.id).modify((x) => { delete x.categoryRule; x.category = "anaerobic"; });
    expect(await backfillJudgement()).toBe(1);
    const n = (await db.rides.get(r.id))!;
    expect(n.category).not.toBe("anaerobic"); expect(n.categoryRule).toBe(CATEGORY_RULE); expect(n.drops).toBe(r.drops);
    expect(await backfillJudgement()).toBe(0);
  });
  it("Import mit dem Startwert 200 W wird mit der echten FTP neu gerechnet, Tropfen bleiben", async () => {
    const r = await ride(5, "ss-2x15", 1);
    await db.rides.where("id").equals(r.id).modify((x) => { x.source = "import"; x.snapshot = { ...x.snapshot, ftp: 200 }; });
    const p = { ...base, ftpHistory: [{ date: "2020-01-01", watts: 276 }] };
    expect(await backfillJudgement(undefined, p)).toBe(1);
    const n = (await db.rides.get(r.id))!;
    expect(n.snapshot.ftp).toBe(276); expect(n.drops).toBe(r.drops);
    expect(n.summary.intensityFactor).toBeCloseTo(n.summary.np / 276, 3); expect(n.summary.distanceKm).toBe(r.summary.distanceKm);
    expect(await backfillJudgement(undefined, p)).toBe(0);
  });
  it("von Hand gewählte Art bleibt, „Automatisch“ setzt sie zurück", async () => {
    saveProfile(base);
    const r = await ride(5, "ss-2x15", 1);
    render(<App manager={new DeviceManager()} initialTab="diary" />);
    fireEvent.click((await screen.findAllByText(r.name))[0]!);
    fireEvent.change(await screen.findByLabelText("Art der Fahrt"), { target: { value: "mixed" } });
    await waitFor(async () => expect(await db.rides.get(r.id)).toMatchObject({ category: "mixed", categoryManual: true }));
    await db.rides.where("id").equals(r.id).modify((x) => { delete x.categoryRule; });
    await backfillJudgement();
    expect((await db.rides.get(r.id))!.category).toBe("mixed");
    await screen.findByText("↺ Automatisch bestimmen");
    fireEvent.change(screen.getByLabelText("Art der Fahrt"), { target: { value: "auto" } });
    await waitFor(async () => expect((await db.rides.get(r.id))!.category).toBe(r.category));
  });
});
