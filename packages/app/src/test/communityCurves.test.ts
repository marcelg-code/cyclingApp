import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeFit, unpackCurves, type RideCurves, type RideRecord } from "@rideapp/core";
import { db, packStreams } from "../db";
import { curveSig, syncCurves } from "../community/sync";
import { rideFit } from "../backup";
import type { CommunityStatus } from "../desktop/api";

const NOW = Date.now();
const SEC = 120;
const streams = () => ({
  power: Array.from({ length: SEC }, (_, i) => 150 + i), hr: Array.from({ length: SEC }, () => 140), cadence: Array.from({ length: SEC }, () => 90),
  speed: Array.from({ length: SEC }, () => 30), target: Array.from({ length: SEC }, () => null), ele: Array.from({ length: SEC }, (_, i) => 400 + i / 10),
});
const ride = (id: string, startedAt: number, o: Partial<RideRecord> = {}) => ({
  id, startedAt, name: `Fahrt ${id}`, source: "live", category: "sweetspot", drops: 1, snapshot: { ftp: 250, weightKg: 75, maxHr: 190 },
  summary: { durationSec: SEC, np: 210, intensityFactor: 0.84, tss: 2.3 }, ...o,
}) as unknown as RideRecord;

describe("Verläufe fürs Handy und FIT-Export", () => {
  let puts: RideCurves[];
  let details: string[];
  const st = (o: Partial<CommunityStatus["settings"]> = {}): CommunityStatus => ({ joined: true, url: "https://x", communityId: "RA-1", settings: {
    shareRides: false, shareAchievements: false, shareHr: false, shareWkg: false, shareImported: false, shareLive: false, liveWatts: false, shareDetails: true, shareCurves: true, ...o } });

  beforeEach(async () => {
    await db.rides.clear(); await db.streams.clear();
    puts = []; details = [];
    const meta = document.createElement("meta"); meta.name = "rideapp-session"; meta.content = "t"; document.head.appendChild(meta);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });
      const u = String(input);
      if (u.startsWith("/api/community/curves/") && init?.method === "PUT") { puts.push(JSON.parse(String(init.body))); return json({ ok: true, stored: true }); }
      if (u === "/api/community/curves") return json({ ids: puts.map((p) => p.clientId) });
      if (u === "/api/community/details") return json({ ids: details });
      return json({});
    });
  });
  afterEach(() => { vi.restoreAllMocks(); document.querySelector('meta[name="rideapp-session"]')?.remove(); });

  it("lädt Verläufe nur zu Fahrten mit Details, ohne HF ohne Freigabe; danach nur bei geänderter Freigabe", async () => {
    await db.rides.bulkPut([ride("ride-c-000001", NOW - 1000), ride("ride-c-000002", NOW - 2000)]);
    await db.streams.bulkPut([packStreams("ride-c-000001", streams()), packStreams("ride-c-000002", streams())]);
    details = ["ride-c-000001"];
    expect(await syncCurves(st({ shareCurves: false }))).toBe(0);
    expect(await syncCurves(st())).toBe(1);
    expect(puts[0]).toMatchObject({ v: 1, clientId: "ride-c-000001", sec: SEC });
    expect(puts[0]!.h).toBeUndefined();
    const u = unpackCurves(puts[0]!);
    expect(u.power!.slice(0, 3)).toEqual([150, 151, 152]);
    expect(u.cadence![0]).toBe(90);
    expect((await db.rides.get("ride-c-000001"))!.uploads?.curves?.sig).toBe(curveSig(st().settings));
    // unveraendert -> nichts
    puts.length = 1;
    expect(await syncCurves(st())).toBe(0);
    // HF-Verlauf freigegeben -> neu, mit HF
    expect(await syncCurves(st({ shareCurvesHr: true }))).toBe(1);
    expect(unpackCurves(puts.at(-1)!).hr![0]).toBe(140);
  });

  it("eine abgelehnte Fahrt (z. B. zu gross) haelt die uebrigen nicht auf", async () => {
    await db.rides.bulkPut([ride("ride-c-000001", NOW - 1000), ride("ride-c-000002", NOW - 2000)]);
    await db.streams.bulkPut([packStreams("ride-c-000001", streams()), packStreams("ride-c-000002", streams())]);
    details = ["ride-c-000001", "ride-c-000002"];
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const ok = vi.mocked(globalThis.fetch).getMockImplementation()!;
    vi.mocked(globalThis.fetch).mockImplementation(async (u, init) => (String(u).endsWith("ride-c-000001") ? new Response("{}", { status: 413 }) : ok(u, init)));
    expect(await syncCurves(st())).toBe(1);
    expect(puts.map((p) => p.clientId)).toEqual(["ride-c-000002"]);
    expect((await db.rides.get("ride-c-000001"))!.uploads?.curves).toBeUndefined();
  });

  it("FIT einer Fahrt: Leistung, HF, Kadenz, Tempo, Höhe und Zusammenfassung mit FTP der Fahrt", () => {
    const s = streams();
    const fit = decodeFit(rideFit(ride("ride-fit-0001", Date.UTC(2026, 11, 1, 8), { route: { id: "x", name: "Kurs" } }), s));
    expect(fit.samples).toHaveLength(SEC);
    expect(fit.samples[10]).toMatchObject({ power: 160, hr: 140, cadence: 90 });
    expect(fit.samples[10]!.ele).toBeCloseTo(401, 0);
    expect(fit.subSport).toBe(58);
  });
});
