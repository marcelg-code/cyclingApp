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

beforeEach(async () => { localStorage.clear(); sessionStorage.clear(); await db.rides.clear(); await db.streams.clear(); vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); document.querySelector('meta[name="rideapp-session"]')?.remove(); });

describe("Wahoo ELEMNT BOLT: Fahrten erst nach Übernehmen ins Tagebuch", () => {
  function fakeWahoo() {
    const meta = document.createElement("meta"); meta.name = "rideapp-session"; meta.content = "t"; document.head.appendChild(meta);
    const settings = { autoImport: true, lastImport: 0 };
    const calls: string[] = [];
    const status = () => ({ app: { name: "RideApp", version: "t" }, strava: { configured: false, clientId: null, connected: false, athlete: null, scopeOk: false, redirectUri: "", settings: { autoUpload: true, includeHr: false, hideFromHome: false } },
      wahoo: { configured: true, clientId: "abc12345", connected: true, redirectUri: "http://127.0.0.1:5178/wahoo/callback", settings } });
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const path = String(input);
      calls.push(`${init?.method ?? "GET"} ${path}`);
      const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });
      if (path.startsWith("/api/wahoo/workouts?")) return json({ total: 3, workouts: [
        { id: 101, name: "Morgenrunde BOLT", starts: "2026-12-20T08:00:00.000Z", minutes: 30, hasFile: true, distanceM: 12000 },
        { id: 102, name: "Pendeln", starts: "2026-12-19T07:00:00.000Z", minutes: 25, hasFile: true, distanceM: 9000 },
        { id: 103, name: "Ohne Datei", starts: "2026-12-18T07:00:00.000Z", minutes: 10, hasFile: false, distanceM: null },
      ] });
      if (path === "/api/wahoo/workouts/101/fit" || path === "/api/wahoo/workouts/102/fit") return json({ fitBase64: b64 });
      if (path === "/api/wahoo/settings") { Object.assign(settings, JSON.parse(init!.body as string)); return json(status()); }
      return json(status());
    });
    return { calls, settings };
  }

  it("prüfen zeigt neue Fahrten ohne zu importieren; übernehmen, ablehnen, wieder anzeigen", async () => {
    const { calls, settings } = fakeWahoo();
    render(<ProfileScreen profile={profile} rides={[]} onChange={() => {}} onOpenRide={() => {}} wahooNotice="connected" />);
    expect(await screen.findByText(/Wahoo ist verbunden/)).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByText("Neue Fahrten prüfen")); });
    expect(await screen.findByText(/2 neue Fahrten bei Wahoo/)).toBeTruthy();
    expect(screen.queryByText("Ohne Datei")).toBeNull();
    expect(await db.rides.count()).toBe(0); // nur angesehen – nichts gespeichert
    expect(calls.some((c) => c.includes("/fit"))).toBe(false); // keine Datei geladen
    expect(settings.lastImport).toBe(Date.parse("2026-12-20T08:00:00.000Z")); // als gesehen markiert

    // nur die Morgenrunde übernehmen
    fireEvent.click(screen.getByLabelText("Pendeln auswählen"));
    await act(async () => { fireEvent.click(screen.getByText("Übernehmen (1)")); });
    expect(await screen.findByText(/1 Fahrt ins Tagebuch übernommen/)).toBeTruthy();
    const recs = await db.rides.toArray();
    expect(recs).toHaveLength(1);
    expect(recs[0]).toMatchObject({ source: "outdoor", name: "Morgenrunde BOLT", external: { kind: "wahoo", id: "101" }, outdoor: { device: "Wahoo", powerEstimated: false } });
    expect(calls.filter((c) => c.includes("/fit"))).toEqual(["GET /api/wahoo/workouts/101/fit"]);

    // Pendeln ablehnen → nicht mehr angeboten, nichts gespeichert
    expect(await screen.findByText(/1 neue Fahrt bei Wahoo/)).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByText("Ablehnen (1)")); });
    expect(await screen.findByText(/Keine neuen Fahrten/)).toBeTruthy();
    expect(await db.rides.count()).toBe(1);
    await act(async () => { fireEvent.click(screen.getByText("Abgelehnte (1) wieder anzeigen")); });
    expect(await screen.findByText(/1 neue Fahrt bei Wahoo/)).toBeTruthy();
  });

  it("beim Start: nur Hinweis, nichts im Tagebuch; „Ansehen“ öffnet den Posteingang", async () => {
    const { calls } = fakeWahoo();
    render(<App manager={new DeviceManager()} initialTab="home" />);
    expect(await screen.findByText(/2 neue Fahrten bei Wahoo – übernehmen oder ablehnen/)).toBeTruthy();
    expect(await db.rides.count()).toBe(0);
    expect(calls.some((c) => c.includes("/fit"))).toBe(false);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Ansehen" })); });
    expect(await screen.findByLabelText("Neue Wahoo-Fahrten")).toBeTruthy();
    expect(await screen.findByText(/2 neue Fahrten bei Wahoo\. Ins Tagebuch/)).toBeTruthy();
    expect(await db.rides.count()).toBe(0);
  });

  it("Start-Hinweis abgeschaltet: keine Abfrage bei Wahoo", async () => {
    const { calls, settings } = fakeWahoo();
    settings.autoImport = false;
    render(<App manager={new DeviceManager()} initialTab="home" />);
    await screen.findAllByText(/RideApp/);
    await new Promise((r) => setTimeout(r, 50));
    expect(calls.some((c) => c.startsWith("GET /api/wahoo/workouts"))).toBe(false);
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
