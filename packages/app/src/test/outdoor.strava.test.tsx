import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceManager } from "@rideapp/devices";
import { WORKOUT_LIBRARY, defaultProfile, encodeFitActivity, seededRandom, simulateWorkout, testCourse, testRide, toGpx } from "@rideapp/core";
import { App } from "../App";
import { db, saveRide } from "../db";
import { autoUploadIfEnabled } from "../desktop/stravaSync";
import { ProfileScreen } from "../ProfileScreen";

const profile = { ...defaultProfile(), ftpHistory: [{ date: "2026-01-01", watts: 250 }] };

beforeEach(async () => {
  localStorage.clear();
  await db.rides.clear(); await db.streams.clear();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); document.querySelector('meta[name="rideapp-session"]')?.remove(); });

describe("Outdoor-Ansicht", () => {
  it("Testfahrt: Schaetzung, Vergleich mit Leistungsmesser, Anstiege", async () => {
    render(<App manager={new DeviceManager()} initialTab="ride" />);
    fireEvent.click(within(screen.getByRole("navigation")).getByText("Outdoor"));
    fireEvent.click(await screen.findByText("Testfahrt laden"));
    expect(await screen.findByText("Gemessen (Leistungsmesser)")).toBeTruthy();
    const kpis = [...document.querySelectorAll(".kpis .kpi")].map((k) => k.textContent);
    console.log("Outdoor-KPIs:", kpis.join(" | "));
    expect(kpis.join(" ")).toMatch(/Gefahrene|Fahrzeit/);
    expect(document.querySelectorAll(".mini tbody tr").length).toBeGreaterThanOrEqual(2); // Anstiege
    expect(document.querySelector(".route-map polyline")).not.toBeNull();
    // Wetter aendern -> neu gerechnet
    const before = document.querySelector(".kpis .kpi:nth-child(3) .kpi-value")!.textContent;
    fireEvent.change(screen.getByLabelText("Wind km/h"), { target: { value: "0" } });
    expect(document.querySelector(".kpis .kpi:nth-child(3) .kpi-value")!.textContent).not.toBe(before);
  });

  it("Route ohne Zeit: Planung mit Pacing; Datei-Import FIT und GPX", async () => {
    render(<App manager={new DeviceManager()} initialTab="ride" />);
    fireEvent.click(within(screen.getByRole("navigation")).getByText("Outdoor"));
    fireEvent.click(await screen.findByText("Test-Route laden"));
    expect(await screen.findByText("Geschätzte Fahrzeit")).toBeTruthy();
    const t1 = document.querySelector(".kpis .kpi:nth-child(2) .kpi-value")!.textContent;
    fireEvent.change(document.querySelector('input[type="range"]')!, { target: { value: "85" } });
    expect(document.querySelector(".kpis .kpi:nth-child(2) .kpi-value")!.textContent).not.toBe(t1); // mehr Leistung -> schneller

    const input = document.querySelector('.file-btn input[type="file"]') as HTMLInputElement;
    const fit = new File([encodeFitActivity(testRide().points.slice(0, 1200), { manufacturer: 32 }) as BlobPart], "bolt.fit");
    await act(async () => { fireEvent.change(input, { target: { files: [fit] } }); });
    expect(await screen.findByText("Wahoo")).toBeTruthy();
    expect(screen.getByText("Gefahrene Tour")).toBeTruthy();
    const gpx = new File([toGpx(testCourse())], "route.gpx");
    await act(async () => { fireEvent.change(input, { target: { files: [gpx] } }); });
    expect(await screen.findByText("Geplante Route")).toBeTruthy();
    const bad = new File(["hallo"], "x.txt");
    await act(async () => { fireEvent.change(input, { target: { files: [bad] } }); });
    expect(await screen.findByText(/Unbekanntes Dateiformat/)).toBeTruthy();
  });
});

describe("Strava im Profil", () => {
  it("ohne Desktop-Dienst: Hinweis statt Eingabefeldern (Secret nie im Browser)", () => {
    render(<ProfileScreen profile={profile} rides={[]} onChange={() => {}} onOpenRide={() => {}} stravaNotice="x" />);
    expect(screen.getAllByText("Desktop-App nötig")).toHaveLength(3); // Strava + Wahoo + intervals.icu
    expect(screen.queryByLabelText("Client-Secret")).toBeNull();
  });

  it("mit Desktop-Dienst: Zugangsdaten speichern, Einstellungen, Auto-Upload ohne HF, nie Demo-Fahrten", async () => {
    const meta = document.createElement("meta");
    meta.name = "rideapp-session"; meta.content = "test-token";
    document.head.appendChild(meta);
    const state = { configured: false, connected: false, settings: { autoUpload: true, includeHr: false, hideFromHome: false } };
    const calls: { path: string; method: string; headers: Record<string, string>; body?: string }[] = [];
    const status = () => ({ app: { name: "RideApp", version: "t" }, strava: { ...state, clientId: state.configured ? "123" : null, athlete: state.connected ? "Marcel" : null, scopeOk: true, redirectUri: "http://127.0.0.1:5178/strava/callback" } });
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const path = String(input), method = init?.method ?? "GET", body = init?.body as string | undefined;
      calls.push({ path, method, headers: init?.headers as Record<string, string>, body });
      const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });
      if (path === "/api/strava/credentials" && method === "PUT") { state.configured = true; return json(status()); }
      if (path === "/api/strava/settings") { Object.assign(state.settings, JSON.parse(body!)); return json(status()); }
      if (path === "/api/strava/upload") return json({ uploadId: "1", activityId: "777", status: "ok", error: null, duplicate: false });
      return json(status());
    });

    const { unmount } = render(<ProfileScreen profile={profile} rides={[]} onChange={() => {}} onOpenRide={() => {}} stravaNotice="x" />);
    expect((await screen.findAllByText("Nicht verbunden")).length).toBeGreaterThanOrEqual(1);
    fireEvent.change(screen.getByLabelText("Client-ID"), { target: { value: "123" } });
    const secretInput = screen.getByLabelText("Client-Secret") as HTMLInputElement;
    expect(secretInput.type).toBe("password");
    fireEvent.change(secretInput, { target: { value: "a".repeat(40) } });
    await act(async () => { fireEvent.click(screen.getByText("Speichern")); });
    const put = calls.find((c) => c.path === "/api/strava/credentials")!;
    expect(put.headers["X-RideApp-Session"]).toBe("test-token");
    expect(JSON.parse(put.body!)).toEqual({ clientId: "123", clientSecret: "a".repeat(40) });
    expect(await screen.findByText("Mit Strava verbinden")).toBeTruthy();
    expect(screen.queryByDisplayValue("a".repeat(40))).toBeNull(); // Secret nicht mehr im DOM
    unmount();

    state.connected = true;
    render(<ProfileScreen profile={profile} rides={[]} onChange={() => {}} onOpenRide={() => {}} stravaNotice="x" />);
    expect(await screen.findByText(/Verbunden als Marcel/)).toBeTruthy();
    const hrSwitch = screen.getByRole("switch", { name: /Herzfrequenz mitsenden/ }) as HTMLInputElement;
    expect(hrSwitch.checked).toBe(false); // Gesundheitsdaten standardmaessig aus

    // Auto-Upload einer echten Fahrt: TCX ohne HF
    const w = WORKOUT_LIBRARY.find((x) => x.id === "ss-2x15")!;
    const live = await saveRide({ streams: simulateWorkout(w, { ftp: 250, maxHr: 190, rand: seededRandom(3), durationSec: 600 }), startedAt: Date.now(), profile, workout: w });
    const res = await autoUploadIfEnabled(live);
    expect(res).toMatchObject({ status: "done", activityId: "777" });
    const up = JSON.parse(calls.find((c) => c.path === "/api/strava/upload")!.body!);
    expect(up.trainer).toBe(true);
    expect(up.tcx).toContain("<ns3:Watts>");
    expect(up.tcx).not.toContain("HeartRate");
    expect(up.description).not.toMatch(/kg|Gewicht|Alter/);
    await waitFor(async () => expect((await db.rides.get(live.id))?.uploads?.strava).toMatchObject({ status: "done", activityId: "777" }));

    // Demo-Fahrten werden nie hochgeladen
    const n = calls.filter((c) => c.path === "/api/strava/upload").length;
    expect(await autoUploadIfEnabled({ ...live, source: "demo" })).toBeNull();
    expect(calls.filter((c) => c.path === "/api/strava/upload").length).toBe(n);

    // Auto-Upload aus -> kein Upload
    state.settings.autoUpload = false;
    expect(await autoUploadIfEnabled(live)).toBeNull();
  });
});
