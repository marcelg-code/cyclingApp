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

import { DETAIL_WINDOWS, rideDetail } from "./community";
describe("Fahrt-Details fürs Handy (privat, optional für Verbundene)", () => {
  const DAY = 86_400_000;
  const at = 1_766_000_000_000;
  const detailRide = (o: Partial<RideRecord> & { best?: Record<number, number | null> } = {}) => {
    const { best, ...rest } = o;
    return ride({
      summary: {
        durationSec: 3600.4, distanceKm: 31.26, workKj: 725.6, avgPower: 201.6, maxPower: 612.4, np: 220.2, intensityFactor: 0.8808, tss: 72.4,
        avgHr: 141.3, maxHr: 171.2, avgCadence: 88.6, avgSpeed: 31.24, elevation: { gainM: 312.7 },
        powerZoneSec: [600.2, 1200, 900, 700, 150, 40, 10], bestEfforts: best ?? { 5: 600, 30: 450, 60: 400, 300: 300, 600: 280, 1200: 260, 1800: 240, 3600: 220 },
      } as unknown as RideRecord["summary"],
      ...rest,
    });
  };

  it("Kennzahlen, Zonen, Bestleistung je Intervall gegen die 90 Tage davor (ohne die Fahrt selbst)", () => {
    const r = detailRide({ id: "ride-now", startedAt: at });
    const old = detailRide({ id: "ride-old", startedAt: at - 30 * DAY, best: { 60: 420, 300: 290, 600: 300 } });
    const tooOld = detailRide({ id: "ride-91", startedAt: at - 91 * DAY, best: { 60: 999 } });
    const outdoor = detailRide({ id: "ride-out", startedAt: at - DAY, source: "outdoor", best: { 60: 999 } }); // zaehlt nicht fuer Bestwerte
    const d = rideDetail(r, [r, old, tooOld, outdoor], DEFAULT_COMMUNITY_PREFS)!;
    expect(d).toMatchObject({
      clientId: "ride-now", startedAt: at, name: "Sweet Spot 2 × 20", category: "sweetspot", kind: "indoor",
      durationSec: 3600, distanceKm: 31.3, gainM: 313, workKj: 726, avgPower: 202, maxPower: 612, np: 220, if: 0.88, tss: 72,
      avgSpeed: 31.2, avgCadence: 89, zones: [600, 1200, 900, 700, 150, 40, 10],
    });
    expect(d.efforts.map((e) => e.sec)).toEqual([...DETAIL_WINDOWS]);
    const e = Object.fromEntries(d.efforts.map((x) => [x.sec, x]));
    expect(e[60]).toEqual({ sec: 60, watts: 400, best90: 420 });
    expect(e[300]).toEqual({ sec: 300, watts: 300, best90: 290 }); // neuer 90-Tage-Bestwert
    expect(e[600]).toEqual({ sec: 600, watts: 280, best90: 300 });
    expect(e[1200]).toEqual({ sec: 1200, watts: 260, best90: null }); // vorher keine Fahrt so lang
  });

  it("HF nur mit Freigabe; nie Gewicht, W/kg, FTP, GPS oder Rohdaten", () => {
    const r = detailRide({ startedAt: at });
    const plain = rideDetail(r, [r], DEFAULT_COMMUNITY_PREFS)!;
    expect(plain.avgHr).toBeUndefined();
    expect(plain.maxHr).toBeUndefined();
    expect(JSON.stringify(plain)).not.toMatch(/weight|ftp|wkg|lat|lon|stream/i);
    const hr = rideDetail(r, [r], { ...DEFAULT_COMMUNITY_PREFS, shareHr: true })!;
    expect(hr).toMatchObject({ avgHr: 141, maxHr: 171 });
  });

  it("Simulator und Demo nie; Outdoor mit geschätzter Leistung markiert; Importe mit App-Name", () => {
    expect(rideDetail(detailRide({ simulated: true }), [], DEFAULT_COMMUNITY_PREFS)).toBeNull();
    expect(rideDetail(detailRide({ source: "demo" }), [], DEFAULT_COMMUNITY_PREFS)).toBeNull();
    const out = rideDetail(detailRide({ source: "outdoor", outdoor: { powerEstimated: true } } as unknown as Partial<RideRecord>), [], DEFAULT_COMMUNITY_PREFS)!;
    expect(out).toMatchObject({ kind: "outdoor", powerEstimated: true });
    const imp = rideDetail(detailRide({ source: "import", external: { kind: "zwift", id: "1" } }), [], DEFAULT_COMMUNITY_PREFS)!;
    expect(imp).toMatchObject({ kind: "import", app: "Zwift" });
  });
});
