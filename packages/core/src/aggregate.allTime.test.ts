import { describe, expect, it } from "vitest";
import { aggregateRides, allTimeByYear, allTimeRange, shiftPeriod, type RideRecord } from "./aggregate";

const ride = (t: number, sec = 3600) => ({ id: String(t), startedAt: t, drops: 10, category: "endurance",
  summary: { durationSec: sec, distanceKm: 30, workKj: 600, kwh: 0.6, tss: 50, powerZoneSec: [0, 0, 0, 0, 0, 0, 0], hrZoneSec: [0, 0, 0, 0, 0], bestEfforts: {} } }) as unknown as RideRecord;

describe("Gesamtzeitraum", () => {
  it("von der ersten Fahrt bis heute, monatliche Balken", () => {
    const now = new Date(2026, 11, 22).getTime();
    const rides = [ride(new Date(2026, 2, 15).getTime()), ride(new Date(2026, 11, 1).getTime(), 1800), ride(new Date(2026, 2, 20).getTime())];
    const r = allTimeRange(rides, now);
    expect(r.start).toEqual(new Date(2026, 2, 1));
    expect(r.end).toEqual(new Date(2027, 0, 1));
    const a = aggregateRides(rides, r);
    expect(a.rides).toBe(3);
    expect(a.buckets).toHaveLength(10); // Maerz–Dezember
    expect(a.buckets[0]!.rides).toBe(2);
    expect(a.buckets[9]!.durationSec).toBe(1800);
    expect(shiftPeriod(r, -1)).toBe(r); // kein Vorzeitraum
  });
  it("ueber drei Jahren: jaehrliche Balken", () => {
    const now = new Date(2026, 11, 22).getTime();
    const rides = [ride(new Date(2021, 5, 1).getTime()), ride(new Date(2026, 1, 1).getTime())];
    const r = allTimeRange(rides, now);
    expect(allTimeByYear(r)).toBe(true);
    const a = aggregateRides(rides, r);
    expect(a.buckets.map((b) => b.start.getFullYear())).toEqual([2021, 2022, 2023, 2024, 2025, 2026]);
    expect(a.buckets[0]!.rides).toBe(1);
    expect(a.buckets[5]!.rides).toBe(1);
  });
  it("ohne Fahrten: aktueller Monat", () => {
    const now = new Date(2026, 11, 22).getTime();
    expect(aggregateRides([], allTimeRange([], now)).buckets).toHaveLength(1);
  });
});
