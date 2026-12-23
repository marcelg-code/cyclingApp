import { describe, expect, it } from "vitest";
import { countsForBests, bestEffortTrend, bestEffortsAllTime, bestEffortsInRange, bestEffortsLastDays, ftpFrom20Min, relChange, type RideRecord } from "./index";

const DAY = 86_400_000;
const now = new Date(2026, 11, 21, 12).getTime();
const ride = (id: string, daysAgo: number, p5: number, p20: number | null, weight = 75): RideRecord => ({
  id, userId: "u", startedAt: now - daysAgo * DAY, name: id, snapshot: { ftp: 250, weightKg: weight, maxHr: 190 },
  summary: { bestEfforts: { 300: p5, 1200: p20 } } as unknown as RideRecord["summary"],
  category: "mixed", categoryReason: "", drops: 0, compliance: null, source: "demo",
});
const rides = [ride("a", 10, 300, 260), ride("b", 60, 320, 250), ride("c", 150, 340, 270, 80), ride("d", 400, 360, null)];

describe("Bestwerte", () => {
  it("Fenster 30/90/180 Tage und Allzeit mit Herkunft", () => {
    expect(bestEffortsLastDays(rides, 30, now)[300]).toMatchObject({ watts: 300, rideId: "a" });
    expect(bestEffortsLastDays(rides, 90, now)[300]).toMatchObject({ watts: 320, rideId: "b" });
    const b180 = bestEffortsLastDays(rides, 180, now)[1200]!;
    expect(b180).toMatchObject({ watts: 270, rideId: "c" });
    expect(b180.wkg).toBeCloseTo(270 / 80);
    expect(bestEffortsAllTime(rides)[300]).toMatchObject({ watts: 360, rideId: "d" });
    expect(bestEffortsLastDays(rides, 30, now)[60]).toBeNull();
  });
  it("Vergleich mit Zeitpunkt in der Vergangenheit", () => {
    const at = now - 100 * DAY; // 90-Tage-Fenster davor enthaelt c (50 Tage vor dem Stichtag)
    expect(bestEffortsLastDays(rides, 90, at)[300]).toMatchObject({ rideId: "c" });
    expect(bestEffortsAllTime(rides, at)[300]).toMatchObject({ rideId: "d" });
    expect(bestEffortsInRange(rides, now - 5 * DAY, now)[300]).toBeNull();
  });
  it("Trend: woechentliche rollierende Bestwerte", () => {
    const t = bestEffortTrend(rides, 300, { end: now, weeks: 30, lookbackDays: 90 });
    expect(t).toHaveLength(30);
    expect(t[t.length - 1]).toMatchObject({ watts: 320, rideId: "b" });
    expect(t[0]!.at).toBe(now - 29 * 7 * DAY);
    expect(t[0]!.watts).toBeNull(); // 203–293 Tage zurueck: keine Fahrt
    expect(t[9]).toMatchObject({ watts: 340, rideId: "c" }); // Stichtag vor 140 Tagen: c liegt 10 Tage davor
  });
  it("nur Indoor-Fahrten zaehlen (Outdoor-Leistung ist geschaetzt bzw. nicht vergleichbar)", () => {
    const out = { ...ride("o", 5, 999, 999), source: "outdoor" as const };
    const imp = { ...ride("z", 6, 330, 280), source: "import" as const };
    expect(bestEffortsLastDays([...rides, out], 30, now)[300]).toMatchObject({ watts: 300, rideId: "a" });
    expect(bestEffortsAllTime([...rides, out])[1200]).toMatchObject({ watts: 270, rideId: "c" });
    expect(bestEffortsLastDays([...rides, imp], 30, now)[300]).toMatchObject({ watts: 330, rideId: "z" }); // Zwift-Import = indoor gemessen
    expect(countsForBests(out)).toBe(false);
    expect(countsForBests(imp)).toBe(true);
  });
  it("Hilfen", () => {
    expect(ftpFrom20Min(280)).toBe(266);
    expect(relChange(110, 100)).toBeCloseTo(0.1);
    expect(relChange(null, 100)).toBeNull();
  });
});
