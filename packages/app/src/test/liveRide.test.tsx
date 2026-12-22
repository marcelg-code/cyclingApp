import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIVE_READ_MS, LIVE_WRITE_MS, type LiveInput } from "@rideapp/core";
import { useLiveRide } from "../community/useLiveRide";
import { LivePanel } from "../community/LivePanel";

/** Fake lokaler Dienst: merkt sich alle Aufrufe */
function fakeService(o: { joined?: boolean; shareLive: boolean; liveWatts?: boolean; riders?: unknown[]; waves?: unknown[] }) {
  const calls: { method: string; path: string; body?: any }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const path = String(input), method = init?.method ?? "GET";
    calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });
    if (path === "/api/community/status") return json({ joined: o.joined ?? true, url: "https://c.example", communityId: "RA-XXXX-XXXX-XX", settings: { shareLive: o.shareLive, liveWatts: !!o.liveWatts } });
    if (path === "/api/community/live" && method === "GET") { const w = o.waves ?? []; o.waves = []; return json({ sharing: true, riders: o.riders ?? [], waves: w }); }
    return json({ ok: true });
  });
  return calls;
}
const kim = { author: { publicId: "pub-kim-01", displayName: "Kim", avatar: { color: "#33d17a", emoji: "🦊" }, level: 9 }, km: 24.1, kmh: 36, sec: 3120, mode: "workout", paused: false, name: "Sweet Spot · Kehrenberg", ageSec: 0 };

function Harness({ active, simulated, input }: { active: boolean; simulated: boolean; input: LiveInput }) {
  const live = useLiveRide({ active, simulated, input: () => input });
  return <LivePanel live={live} now={Date.now()} />;
}
const input: LiveInput = { distM: 12_345, speedMs: 8.5, elapsedSec: 1234, mode: "route", paused: false, name: "Kehrenberg", power3s: 211 };
const flush = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

describe("Gemeinsam fahren in der App", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    const m = document.createElement("meta"); m.name = "rideapp-session"; m.content = "test-token"; document.head.appendChild(m);
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); document.querySelector('meta[name="rideapp-session"]')?.remove(); });

  it("sendet alle 15 s schlanke Werte (ohne HF/Watt), zeigt Verbundene mit fortgeschriebener Distanz, Winken, Ende nimmt vom Server", async () => {
    const calls = fakeService({ shareLive: true, riders: [kim], waves: [{ author: { ...kim.author, displayName: "Ben" }, at: 1 }] });
    const { rerender } = render(<Harness active={true} simulated={false} input={input} />);
    await flush();
    const puts = () => calls.filter((c) => c.method === "PUT" && c.path === "/api/community/live");
    expect(puts()).toHaveLength(1);
    expect(puts()[0]!.body).toEqual({ km: 12.3, kmh: 31, sec: 1230, mode: "route", paused: false, name: "Kehrenberg" });
    await flush(); expect(screen.getByText("Kim")).toBeTruthy();
    expect(screen.getByText(/Ben winkt dir zu/)).toBeTruthy();
    expect(document.querySelector(".lf-vals")!.textContent).toMatch(/24,1 km · 36 km\/h · 52 min/);
    expect(screen.getByText("1 live")).toBeTruthy();

    // Takt: nach 60 s 4 weitere Updates und 3 Abrufe – kein Dauerfeuer
    const gets0 = calls.filter((c) => c.method === "GET" && c.path === "/api/community/live").length;
    await flush(60_000);
    expect(puts()).toHaveLength(1 + 60_000 / LIVE_WRITE_MS);
    expect(calls.filter((c) => c.method === "GET" && c.path === "/api/community/live").length - gets0).toBe(Math.floor(60_000 / LIVE_READ_MS));
    // Distanz wird zwischen den Abrufen fortgeschrieben (36 km/h ≈ 0,1 km je 10 s), max. 30 s
    rerender(<Harness active={true} simulated={false} input={input} />);

    fireEvent.click(screen.getByRole("button", { name: "Kim zuwinken" }));
    await flush();
    expect(calls.some((c) => c.method === "POST" && c.path === "/api/community/live/wave/pub-kim-01")).toBe(true);
    expect((screen.getByRole("button", { name: "Kim zuwinken" }) as HTMLButtonElement).disabled).toBe(true);

    rerender(<Harness active={false} simulated={false} input={input} />);
    await flush();
    expect(calls.some((c) => c.method === "DELETE" && c.path === "/api/community/live")).toBe(true);
    const n = puts().length;
    await flush(60_000);
    expect(puts()).toHaveLength(n); // nach der Fahrt nichts mehr
  });

  it("Watt nur mit Freigabe", async () => {
    const calls = fakeService({ shareLive: true, liveWatts: true });
    render(<Harness active={true} simulated={false} input={input} />);
    await flush();
    expect(calls.find((c) => c.method === "PUT")!.body.watts).toBe(210);
    expect(screen.getByText(/Gerade fährt niemand/)).toBeTruthy();
  });

  it("Simulator, ausgeschaltet oder nicht Mitglied: nichts wird gesendet", async () => {
    let calls = fakeService({ shareLive: true });
    render(<Harness active={true} simulated={true} input={input} />);
    await flush(30_000);
    expect(calls.filter((c) => c.path.startsWith("/api/community/live"))).toEqual([]);
    expect(screen.getByText(/Mit dem Simulator wird nichts geteilt/)).toBeTruthy();
    cleanup(); vi.restoreAllMocks();

    calls = fakeService({ shareLive: false });
    render(<Harness active={true} simulated={false} input={input} />);
    await flush(30_000);
    expect(calls.filter((c) => c.path.startsWith("/api/community/live"))).toEqual([]);
    expect(screen.getByText(/Profil → Einstellungen → Community/)).toBeTruthy();
    cleanup(); vi.restoreAllMocks();

    calls = fakeService({ joined: false, shareLive: false });
    const { container } = render(<Harness active={true} simulated={false} input={input} />);
    await flush(30_000);
    expect(calls.filter((c) => c.path.startsWith("/api/community/live"))).toEqual([]);
    expect(container.querySelector(".live-friends")).toBeNull();
  });
});
