import { beforeEach, describe, expect, it } from "vitest";
import { WORKOUT_LIBRARY, aggregateRides, defaultProfile, periodRange, seededRandom, simulateWorkout, totals } from "@rideapp/core";
import { clearDemo, db, deleteRide, getStreams, listRides, saveRide, seedDemo } from "../db";

const profile = { ...defaultProfile(), ftpHistory: [{ date: "2026-01-01", watts: 250 }] };

beforeEach(async () => { await db.rides.clear(); await db.streams.clear(); });

describe("Persistenz", () => {
  it("speichert eine Fahrt und liest die Rohdaten verlustarm zurueck", async () => {
    const w = WORKOUT_LIBRARY.find((x) => x.id === "ss-2x15")!;
    const streams = simulateWorkout(w, { ftp: 250, maxHr: 190, rand: seededRandom(1) });
    const rec = await saveRide({ streams, startedAt: Date.now(), profile, workout: w });
    expect(rec.category).toBe("sweetspot");
    expect(rec.snapshot.ftp).toBe(250);
    expect(rec.drops).toBeGreaterThan(0);
    expect(rec.compliance).not.toBeNull();
    const back = await getStreams(rec.id);
    expect(back!.power).toEqual(streams.power);
    expect(back!.speed[100]).toBeCloseTo(streams.speed[100]!, 1);
    expect(back!.target[0]).toBe(streams.target[0]);
    expect((await listRides()).length).toBe(1);
    await deleteRide(rec.id);
    expect(await db.streams.count()).toBe(0);
  });

  it("Demo-Daten: 6 Monate laden, aggregieren und wieder loeschen", async () => {
    const t0 = performance.now();
    const n = await seedDemo(profile, 182, new Date(2026, 11, 21));
    const ms = performance.now() - t0;
    const rides = await listRides();
    expect(rides.length).toBe(n);
    expect(n).toBeGreaterThan(70);
    const cats = new Set(rides.map((r) => r.category));
    expect(cats.size).toBeGreaterThanOrEqual(6);
    const month = aggregateRides(rides, periodRange("month", new Date(2026, 10, 15)));
    expect(month.rides).toBeGreaterThan(5);
    expect(month.durationSec).toBeGreaterThan(5 * 3600);
    const t = totals(rides);
    console.log(`Demo: ${n} Fahrten in ${Math.round(ms)} ms, ${Math.round(t.distanceKm)} km, ${(t.durationSec / 3600).toFixed(1)} h, ${t.kwh.toFixed(1)} kWh, Kategorien: ${[...cats].join(", ")}, November: ${(month.durationSec / 3600).toFixed(1)} h`);
    const live = await saveRide({ streams: simulateWorkout(WORKOUT_LIBRARY[0]!, { ftp: 250, maxHr: 190, rand: seededRandom(2), durationSec: 600 }), startedAt: Date.now(), profile, workout: WORKOUT_LIBRARY[0]! });
    expect(await clearDemo()).toBe(n);
    expect((await listRides()).map((r) => r.id)).toEqual([live.id]);
  });
});
