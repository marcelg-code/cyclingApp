import { describe, expect, it } from "vitest";
import type { RideRecord } from "./aggregate";
import { DEFAULT_COMMUNITY_PREFS, shareableAchievement, shareableActivity } from "./community";

const ride = (o: Partial<RideRecord> = {}) => ({
  id: "ride-0001-aaaa", startedAt: 1_766_000_000_000, name: "Sweet Spot 2 × 20", source: "live", category: "sweetspot", drops: 1234,
  snapshot: { ftp: 250, weightKg: 75, maxHr: 190 },
  summary: { durationSec: 3600.4, distanceKm: 31.26, tss: 72.4, avgPower: 201.6, np: 220.2, avgHr: 141.3, elevation: { gainM: 312.7 }, bestEfforts: {} },
  ...o,
}) as unknown as RideRecord;

describe("Community: Datenschutz beim Teilen", () => {
  it("nur Zusammenfassung – ohne HF und W/kg (Standard)", () => {
    const a = shareableActivity(ride(), { ...DEFAULT_COMMUNITY_PREFS, shareRides: true })!;
    expect(a).toEqual({ clientId: "ride-0001-aaaa", startedAt: 1_766_000_000_000, name: "Sweet Spot 2 × 20", category: "sweetspot", kind: "indoor",
      durationSec: 3600, distanceKm: 31.3, gainM: 313, avgPower: 202, np: 220, tss: 72, drops: 1234 });
    expect(JSON.stringify(a)).not.toMatch(/weight|ftp|lat|lon|hr/i);
  });
  it("HF und W/kg nur auf Wunsch", () => {
    const a = shareableActivity(ride(), { ...DEFAULT_COMMUNITY_PREFS, shareHr: true, shareWkg: true })!;
    expect(a.avgHr).toBe(141);
    expect(a.wkg).toBe(2.69);
  });
  it("Demo nie, Importe nur auf Wunsch (mit App-Name)", () => {
    expect(shareableActivity(ride({ source: "demo" }), { ...DEFAULT_COMMUNITY_PREFS, shareImported: true })).toBeNull();
    const imp = ride({ source: "import", external: { kind: "zwift", id: "1" } });
    expect(shareableActivity(imp, DEFAULT_COMMUNITY_PREFS)).toBeNull();
    expect(shareableActivity(imp, { ...DEFAULT_COMMUNITY_PREFS, shareImported: true })).toMatchObject({ kind: "import", app: "Zwift" });
    expect(shareableActivity(ride({ source: "outdoor" }), DEFAULT_COMMUNITY_PREFS)!.kind).toBe("outdoor");
  });
  it("nur frische Erfolge", () => {
    const a = { key: "level:5", kind: "level" as const, at: 1000, rideId: "x", icon: "⬆️", title: "Level 5 erreicht", detail: "Kettenputzer" };
    expect(shareableAchievement(a, 1000 + 3 * 86_400_000)).toEqual({ key: "level:5", at: 1000, kind: "level", icon: "⬆️", title: "Level 5 erreicht", detail: "Kettenputzer" });
    expect(shareableAchievement(a, 1000 + 8 * 86_400_000)).toBeNull();
  });
});
