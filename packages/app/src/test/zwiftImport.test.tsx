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

import { ZwiftImport } from "../diary/ZwiftImport";
describe("Import ohne Export: Zwift-Ordner und intervals.icu (Desktop-Dienst)", () => {
  const b64 = async (f: File) => { let bin = ""; for (const x of new Uint8Array(await f.arrayBuffer())) bin += String.fromCharCode(x); return btoa(bin); };
  function fakeService(o: { connected: boolean }) {
    const calls: string[] = [];
    const files = { a: zwiftFile("2026-05-12-17-00-00.fit", Date.UTC(2026, 4, 12, 17), { min: 30 }), b: zwiftFile("2026-11-03-18-00-00.fit", Date.UTC(2026, 10, 3, 18), { min: 40 }) };
    const rouvy = zwiftFile("rouvy.fit", Date.UTC(2026, 9, 1, 7), { manufacturer: 1, min: 35 });
    let connected = o.connected;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input); calls.push(`${init?.method ?? "GET"} ${url}`);
      const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
      expect((init?.headers as Record<string, string>)["X-RideApp-Session"]).toBe("test-token");
      if (url === "/api/status") return json({ intervals: { connected, athlete: connected ? "Alex" : null }, zwift: { folder: "C:\\Users\\x\\Documents\\Zwift\\Activities", custom: "" } });
      if (url === "/api/zwift/files") return json({ folder: "x", files: [{ name: "2026-11-03-18-00-00.fit", size: 1, mtime: 2000 }, { name: "2026-05-12-17-00-00.fit", size: 1, mtime: 1000 }] });
      if (url.startsWith("/api/zwift/file?name=")) { const n = decodeURIComponent(url.split("=")[1]!); return json({ fitBase64: await b64(n.startsWith("2026-05") ? files.a : files.b) }); }
      if (url === "/api/intervals/key" && init?.method === "DELETE") { connected = false; return json({ intervals: { connected: false, athlete: null }, zwift: { folder: null, custom: "" } }); }
      if (url === "/api/intervals/key" && init?.method === "PUT") { connected = true; return json({ intervals: { connected: true, athlete: "Alex" }, zwift: { folder: null, custom: "" } }); }
      if (url.startsWith("/api/intervals/activities?")) return json({ activities: [
        { id: "i1", name: "ROUVY - Alpe", startedAt: 1, type: "VirtualRide", source: "ROUVY", durationSec: 2100, distanceKm: 20, avgWatts: 200, downloadable: true },
        { id: "i2", name: "Von Strava", startedAt: 2, type: "VirtualRide", source: "STRAVA", durationSec: 600, distanceKm: 5, avgWatts: null, downloadable: false },
      ] });
      if (url === "/api/intervals/activities/i1/fit") return json({ fitBase64: await b64(rouvy) });
      return json({ error: "unbekannt" }, 404);
    });
    return calls;
  }
  beforeEach(() => { const m = document.createElement("meta"); m.name = "rideapp-session"; m.content = "test-token"; document.head.appendChild(m); });
  afterEach(() => { document.querySelector('meta[name="rideapp-session"]')?.remove(); });

  it("Zwift-Ordner: holt alle, beim zweiten Mal nur neuere Dateien", async () => {
    const calls = fakeService({ connected: false });
    const { unmount } = render(<ZwiftImport profile={profile} onClose={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Neue Fahrten aus dem Zwift-Ordner holen" }));
    expect((await screen.findByLabelText("Import-Vorschau")).textContent).toMatch(/2 neu/);
    fireEvent.click(screen.getByRole("button", { name: /^2 Fahrten übernehmen/ }));
    await screen.findByText(/2 Fahrten aus Zwift im Tagebuch/);
    expect(await db.rides.count()).toBe(2);
    expect(localStorage.getItem("rideapp.zwift.folderSeen")).toBe("2000");
    unmount();
    calls.length = 0;
    render(<ZwiftImport profile={profile} onClose={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Neue Fahrten aus dem Zwift-Ordner holen" }));
    expect(await screen.findByText(/Keine neuen Fahrten \(2 schon geprüft\)/)).toBeTruthy();
    expect(calls.some((c) => c.includes("/api/zwift/file?"))).toBe(false); // nichts erneut geladen
  });

  it("intervals.icu: Schluessel verbinden, Indoor-Fahrten anderer Apps holen, Strava-Hinweis", async () => {
    const calls = fakeService({ connected: false });
    render(<ZwiftImport profile={profile} onClose={() => {}} />);
    fireEvent.change(await screen.findByLabelText("intervals.icu API-Schlüssel"), { target: { value: "abcdefghijklmnop1234" } });
    fireEvent.click(screen.getByRole("button", { name: "Verbinden" }));
    fireEvent.click(await screen.findByRole("button", { name: "Indoor-Fahrten holen" }));
    expect((await screen.findByLabelText("Import-Vorschau")).textContent).toMatch(/1 nicht von Zwift/);
    expect(screen.getByText(/1 Fahrt\(en\) stammen von Strava/)).toBeTruthy();
    expect(calls.filter((c) => c.includes("/fit"))).toEqual(["GET /api/intervals/activities/i1/fit"]); // Strava-Fahrt nicht angefragt
    fireEvent.click(screen.getByRole("button", { name: /^1 Fahrt übernehmen/ })); // andere Apps sind vorausgewaehlt
    await screen.findByText(/1 Fahrt aus Zwift im Tagebuch/);
    expect(await db.rides.count()).toBe(1);
    expect(calls.find((c) => c.startsWith("PUT /api/intervals/key"))).toBeTruthy();
  });

  it("Profil → Verbindungen: intervals.icu verbinden, Sprung in den Import, Trennen", async () => {
    const calls = fakeService({ connected: false });
    render(<App manager={new DeviceManager()} initialTab="profile" />);
    fireEvent.click(await screen.findByText("⚙ Einstellungen"));
    const card = (await screen.findByText("intervals.icu", { selector: "strong" })).closest("article")!;
    expect(within(card as HTMLElement).getByText("Nicht verbunden")).toBeTruthy();
    fireEvent.change(within(card as HTMLElement).getByLabelText("intervals.icu API-Schlüssel"), { target: { value: "abcdefghijklmnop1234" } });
    fireEvent.click(within(card as HTMLElement).getByRole("button", { name: "Verbinden" }));
    expect(await within(card as HTMLElement).findByText(/Verbunden als Alex/)).toBeTruthy();
    expect(calls.find((c) => c.startsWith("PUT /api/intervals/key"))).toBeTruthy();
    // Abholen passiert im Import-Dialog des Tagebuchs – ein Klick fuehrt dorthin
    fireEvent.click(within(card as HTMLElement).getByRole("button", { name: "Fahrten holen" }));
    expect(await screen.findByRole("button", { name: "Indoor-Fahrten holen" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Zwift-Fahrten importieren" })).toBeTruthy();
    // zurueck ins Profil: Trennen loescht den Schluessel
    fireEvent.click(screen.getByRole("button", { name: "Profil öffnen" }));
    fireEvent.click(await screen.findByText("⚙ Einstellungen"));
    const card2 = (await screen.findByText("intervals.icu", { selector: "strong" })).closest("article") as HTMLElement;
    fireEvent.click(await within(card2).findByRole("button", { name: "Trennen" }));
    expect(await within(card2).findByText(/Schlüssel wurde gelöscht/)).toBeTruthy();
    expect(calls.find((c) => c.startsWith("DELETE /api/intervals/key"))).toBeTruthy();
  });
});
