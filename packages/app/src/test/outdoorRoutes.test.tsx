import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceManager } from "@rideapp/devices";
import { courseFromLegs, defaultProfile, importActivityFile, testRide, toGpx, type UserRoute } from "@rideapp/core";
import { App } from "../App";
import { db, routeFromRide, saveOutdoorRide, saveRide } from "../db";
import { createBackup, restoreBackup } from "../backup";
import { saveProfile } from "../profileStore";
import { WORKOUT_LIBRARY, seededRandom, simulateWorkout } from "@rideapp/core";

const profile = { ...defaultProfile(), ftpHistory: [{ date: "2026-01-01", watts: 250 }] };
/** A→B-Tour mit Anstieg (wie aus BRouter) */
const planned = courseFromLegs([{ len: 4000, grade: 0.005, turn: 0 }, { len: 3000, grade: 0.05, turn: 50 }, { len: 3000, grade: -0.01, turn: -30 }], { lat: 47.9, lon: 8.0, ele: 300, heading: 70 });
const plannedGpx = toGpx({ name: "brouter", points: planned });

beforeEach(async () => {
  localStorage.clear();
  await Promise.all([db.rides.clear(), db.streams.clear(), db.routes.clear(), db.tracks.clear()]);
  saveProfile(profile);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); document.querySelector('meta[name="rideapp-session"]')?.remove(); });

const goOutdoor = () => fireEvent.click(within(screen.getByRole("navigation")).getByText("Outdoor"));

describe("Outdoor: Strecken nachfahren", () => {
  it("geladene Tour als Strecke speichern → Indoor fahren waehlt sie im Fahrmodus", async () => {
    render(<App manager={new DeviceManager()} initialTab="ride" />);
    goOutdoor();
    fireEvent.click(await screen.findByText("Testfahrt laden"));
    fireEvent.click(await screen.findByText("Als Strecke speichern"));
    expect(await screen.findByText(/als Strecke gespeichert/)).toBeTruthy();
    const [r] = await db.routes.toArray();
    expect(r).toMatchObject({ origin: "file" });
    expect(r!.distanceM).toBeGreaterThan(10_000);
    fireEvent.click(screen.getByRole("button", { name: "Indoor fahren" }));
    const sel = (await screen.findByLabelText("Strecke wählen")) as HTMLSelectElement;
    await waitFor(() => expect(sel.value).toBe(`user:${r!.id}`));
    expect(within(sel).getByRole("group", { name: "Meine Strecken" }).textContent).toContain(r!.name);
    expect(screen.getByRole("img", { name: `Virtuelle Strecke ${r!.name}` })).toBeTruthy();
  });

  it("Outdoor-Fahrt im Tagebuch: mit GPS-Spur exakt, alte Fahrt ohne Spur aus dem Hoehenprofil", async () => {
    const t = testRide();
    const act = importActivityFile("bolt.gpx", new TextEncoder().encode(toGpx(t)), "file");
    const rec = (await saveOutdoorRide(act, profile, { kind: "file", id: "bolt-1" }))!;
    expect(await db.tracks.get(rec.id)).toBeTruthy();
    const r1 = await routeFromRide(rec);
    expect(r1).toMatchObject({ origin: "ride", rideId: rec.id });
    expect(r1.synthetic).toBeUndefined();
    expect(Math.abs(r1.distanceM / 1000 - rec.summary.distanceKm) / rec.summary.distanceKm).toBeLessThan(0.05);
    expect((await routeFromRide(rec)).id).toBe(r1.id); // kein Duplikat
    // aeltere Fahrt ohne gespeicherte Spur
    await db.tracks.delete(rec.id); await db.routes.clear();
    const r2 = await routeFromRide(rec);
    expect(r2.synthetic).toBe(true);
    expect(Math.abs(r2.gainM - r1.gainM)).toBeLessThan(r1.gainM * 0.35 + 30);
    // Indoor-Fahrten ohne Hoehendaten koennen nicht nachgefahren werden
    const w = WORKOUT_LIBRARY.find((x) => x.steps.length > 0)!;
    const live = await saveRide({ streams: { ...simulateWorkout(w, { ftp: 250, maxHr: 190, rand: seededRandom(1), durationSec: 300 }), ele: undefined }, startedAt: Date.now(), profile, workout: w });
    await expect(routeFromRide(live)).rejects.toThrow(/fehlen Strecken- und Höhendaten/);
  });

  it("Tagebuch → Indoor nachfahren", async () => {
    const act = importActivityFile("bolt.gpx", new TextEncoder().encode(toGpx(testRide())), "file");
    const rec = (await saveOutdoorRide(act, profile, { kind: "file", id: "bolt-2" }))!;
    render(<App manager={new DeviceManager()} initialTab="ride" />);
    fireEvent.click(within(screen.getByRole("navigation")).getByText("Tagebuch"));
    fireEvent.click(await screen.findByRole("radio", { name: "Alle" }));
    fireEvent.click(await screen.findByText(rec.name));
    fireEvent.click(await screen.findByRole("button", { name: "Indoor nachfahren" }));
    const sel = (await screen.findByLabelText("Strecke wählen")) as HTMLSelectElement;
    await waitFor(() => expect(sel.value).toMatch(/^user:/));
  });

  it("Meine Strecken: umbenennen, loeschen mit Rueckfrage; Sicherung enthaelt Strecken und Spuren", async () => {
    const act = importActivityFile("bolt.gpx", new TextEncoder().encode(toGpx(testRide())), "file");
    const rec = (await saveOutdoorRide(act, profile, { kind: "file", id: "bolt-3" }))!;
    const route = await routeFromRide(rec);
    const backup = await createBackup(profile);
    expect(backup.routes).toHaveLength(1);
    expect(Object.keys(backup.tracks ?? {})).toEqual([rec.id]);

    render(<App manager={new DeviceManager()} initialTab="ride" />);
    goOutdoor();
    fireEvent.click(await screen.findByRole("radio", { name: "Meine Strecken" }));
    fireEvent.click(await screen.findByText("Umbenennen"));
    fireEvent.change(screen.getByLabelText("Neuer Name"), { target: { value: "Hausrunde" } });
    fireEvent.click(screen.getByText("OK"));
    await waitFor(async () => expect((await db.routes.get(route.id))!.name).toBe("Hausrunde"));
    fireEvent.click(await screen.findByRole("button", { name: "Hausrunde löschen" }));
    fireEvent.click(screen.getByRole("button", { name: "Ja" }));
    await waitFor(async () => expect(await db.routes.count()).toBe(0));
    expect(await screen.findByText(/Noch keine eigenen Strecken/)).toBeTruthy();

    // Wiederherstellen aus der Sicherung: Strecke und Spur zurueck, manipulierte Strecke verworfen
    await Promise.all([db.rides.clear(), db.streams.clear(), db.tracks.clear()]);
    const bad = { ...backup, routes: [...backup.routes!, { ...backup.routes![0]!, id: "../böse", name: "x" }, { ...backup.routes![0]!, id: "aaaaaaaa-1", track: [[999, 0, 0], [1, 1, 1]] }] };
    const r = await restoreBackup(JSON.stringify(bad));
    expect(r.routes).toBe(1);
    expect(await db.tracks.get(rec.id)).toBeTruthy();
  });
});

describe("Outdoor: Tour planen", () => {
  function desktop(planCalls: unknown[]) {
    const meta = document.createElement("meta");
    meta.name = "rideapp-session"; meta.content = "test-token";
    document.head.appendChild(meta);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
      if (url === "/api/status") return json({ wahoo: { connected: true, settings: { autoImport: false, lastImport: 0, routes: true }, routesAllowed: true }, backup: { dir: "x", settings: { auto: false } } });
      if (url === "/api/map/route") { planCalls.push(JSON.parse(String(init?.body))); return json({ gpx: plannedGpx }); }
      if (url === "/api/wahoo/routes") { planCalls.push({ wahoo: JSON.parse(String(init?.body)) }); return json({ id: "w-1" }); }
      return json({}, 404);
    });
  }

  it("ohne Desktop-Dienst: Hinweis statt Karte", async () => {
    render(<App manager={new DeviceManager()} initialTab="ride" />);
    goOutdoor();
    fireEvent.click(await screen.findByRole("radio", { name: "Tour planen" }));
    expect(await screen.findByText(/Karte und Routenberechnung gibt es in der Desktop-App/)).toBeTruthy();
  });

  it("geplante Route bearbeiten: Rennrad-Routing, Tourdaten, speichern, an Wahoo senden", async () => {
    const calls: unknown[] = [];
    desktop(calls);
    const existing: UserRoute = {
      id: "plan-0001-abcd", name: "Feierabend", origin: "planned", createdAt: 1, updatedAt: 1, distanceM: 1, gainM: 0,
      waypoints: [[47.9, 8.0], [47.92, 8.08]], track: [[47.9, 8.0, 300], [47.92, 8.08, 400]],
    };
    await db.routes.put(existing);
    render(<App manager={new DeviceManager()} initialTab="ride" />);
    goOutdoor();
    fireEvent.click(await screen.findByRole("radio", { name: "Meine Strecken" }));
    fireEvent.click(await screen.findByText("Bearbeiten"));
    const stats = await screen.findByLabelText("Tourdaten", {}, { timeout: 5000 });
    expect(calls[0]).toEqual({ points: [[47.9, 8.0], [47.92, 8.08]], profile: "fastbike" });
    expect(stats.textContent).toMatch(/10,0km/);
    expect(stats.textContent).toMatch(/Hm ↑/);
    // Rundkurs: letzter Pin = Start
    fireEvent.click(screen.getByLabelText(/Rundkurs/));
    await waitFor(() => expect(calls.length).toBe(2));
    expect((calls[1] as { points: number[][] }).points).toEqual([[47.9, 8.0], [47.92, 8.08], [47.9, 8.0]]);
    fireEvent.click(screen.getByRole("button", { name: "Änderungen speichern" }));
    await waitFor(async () => expect((await db.routes.get(existing.id))!.roundTrip).toBe(true));
    const saved = (await db.routes.get(existing.id))!;
    expect(saved.distanceM).toBeGreaterThan(9900);
    expect(saved.createdAt).toBe(1);
    fireEvent.click(await screen.findByRole("button", { name: "An Wahoo senden" }));
    await waitFor(async () => expect((await db.routes.get(existing.id))!.wahoo?.id).toBe("w-1"));
    const up = (calls.find((c) => (c as { wahoo?: unknown }).wahoo) as { wahoo: { name: string; externalId: string; fitBase64: string; distance: number } }).wahoo;
    expect(up.name).toBe("Feierabend");
    expect(up.externalId).toBe("rideapp-route-plan-0001-abcd");
    expect(atob(up.fitBase64).slice(8, 12)).toBe(".FIT");
    expect(up.distance).toBe(saved.distanceM);
  });
});
