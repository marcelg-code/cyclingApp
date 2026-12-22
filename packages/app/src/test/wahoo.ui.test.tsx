import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceManager } from "@rideapp/devices";
import { defaultProfile, encodeFitActivity, testRide } from "@rideapp/core";
import { App } from "../App";
import { db } from "../db";
import { ProfileScreen } from "../ProfileScreen";

const profile = { ...defaultProfile(), ftpHistory: [{ date: "2026-01-01", watts: 250 }] };
const fitBytes = encodeFitActivity(testRide().points.slice(0, 1800), { manufacturer: 32 });
const b64 = btoa(String.fromCharCode(...fitBytes));

beforeEach(async () => { localStorage.clear(); await db.rides.clear(); await db.streams.clear(); vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); document.querySelector('meta[name="rideapp-session"]')?.remove(); });

describe("Wahoo ELEMNT BOLT: Import ins Tagebuch", () => {
  it("verbunden: Fahrten abholen, nicht doppelt importieren, Liste zeigt Status", async () => {
    const meta = document.createElement("meta"); meta.name = "rideapp-session"; meta.content = "t"; document.head.appendChild(meta);
    const settings = { autoImport: true, lastImport: 0 };
    const status = () => ({ app: { name: "RideApp", version: "t" }, strava: { configured: false, clientId: null, connected: false, athlete: null, scopeOk: false, redirectUri: "", settings: { autoUpload: true, includeHr: false, hideFromHome: false } },
      wahoo: { configured: true, clientId: "abc12345", connected: true, redirectUri: "http://127.0.0.1:5178/wahoo/callback", settings } });
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const path = String(input);
      const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });
      if (path.startsWith("/api/wahoo/workouts?")) return json({ total: 1, workouts: [{ id: 101, name: "Morgenrunde BOLT", starts: "2026-12-20T08:00:00.000Z", minutes: 30, hasFile: true, distanceM: 12000 }] });
      if (path === "/api/wahoo/workouts/101/fit") return json({ fitBase64: b64 });
      if (path === "/api/wahoo/settings") { Object.assign(settings, JSON.parse(init!.body as string)); return json(status()); }
      return json(status());
    });
    render(<ProfileScreen profile={profile} rides={[]} onChange={() => {}} onOpenRide={() => {}} wahooNotice="connected" />);
    expect(await screen.findByText(/Wahoo ist verbunden/)).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByText("Fahrten abholen")); });
    expect(await screen.findByText(/1 neu importiert/)).toBeTruthy();
    const recs = await db.rides.toArray();
    expect(recs).toHaveLength(1);
    expect(recs[0]).toMatchObject({ source: "outdoor", name: "Morgenrunde BOLT", external: { kind: "wahoo", id: "101" }, outdoor: { device: "Wahoo", powerEstimated: false } });
    expect(recs[0]!.summary.elevation).toBeTruthy();
    expect(settings.lastImport).toBe(Date.parse("2026-12-20T08:00:00.000Z"));
    await act(async () => { fireEvent.click(screen.getByText("Fahrten abholen")); });
    expect(await db.rides.count()).toBe(1); // kein Duplikat
    expect(await screen.findByText("Im Tagebuch")).toBeTruthy();
  });
});

describe("Outdoor: Datei ins Tagebuch uebernehmen", () => {
  it("FIT oeffnen, uebernehmen, zweites Mal als Duplikat erkannt, Tagebuch zeigt Outdoor", async () => {
    render(<App manager={new DeviceManager()} initialTab="ride" />);
    fireEvent.click(screen.getByText("Outdoor"));
    await screen.findByText("GPX / FIT öffnen");
    const input = document.querySelector('.file-btn input[type="file"]') as HTMLInputElement;
    await act(async () => { fireEvent.change(input, { target: { files: [new File([fitBytes as BlobPart], "bolt.fit")] } }); });
    const saveBtn = await screen.findByText("Ins Tagebuch übernehmen");
    await act(async () => { fireEvent.click(saveBtn); });
    expect(await screen.findByText(/im Tagebuch gespeichert \(Leistung gemessen\)/)).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByText("Ins Tagebuch übernehmen")); });
    expect(await screen.findByText(/bereits im Tagebuch/)).toBeTruthy();
    expect(await db.rides.count()).toBe(1);
    fireEvent.click(screen.getByText("Tagebuch"));
    fireEvent.click(await screen.findByRole("radio", { name: "Alle" }));
    expect((await screen.findAllByText(/^Outdoor/)).length).toBeGreaterThanOrEqual(1);
  });
});
