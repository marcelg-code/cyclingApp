import { describe, expect, it } from "vitest";
import { WORKOUT_LIBRARY, baseCarbRate, carbShare, fuelPlan, fuelPlanForWorkout, trainingState, type RideRecord } from "./index";

const w = (id: string) => WORKOUT_LIBRARY.find((x) => x.id === id)!;
const base = { ftp: 250, weightKg: 75 };

describe("Verpflegung", () => {
  it("Richtwerte nach Dauer und Intensitaet", () => {
    expect(baseCarbRate(30 * 60, 0.6)).toBe(0);
    expect(baseCarbRate(60 * 60, 0.66)).toBe(15);
    expect(baseCarbRate(90 * 60, 0.82)).toBe(60);
    expect(baseCarbRate(150 * 60, 0.7)).toBe(60);
    expect(baseCarbRate(4 * 3600, 0.65)).toBe(90);
    expect(carbShare(0.55)).toBeCloseTo(0.4);
    expect(carbShare(1.0)).toBeGreaterThan(0.9);
  });
  it("Plaene fuer Workouts der Bibliothek", () => {
    for (const id of ["recovery-30", "z2-60", "ss-2x15", "vo2-4x4", "z2-120", "climb-granfondo"]) {
      const p = fuelPlanForWorkout(w(id), base);
      console.log(`${id.padEnd(16)} ${p.headline.padEnd(22)} Verbrauch ${Math.round(p.carbsBurnedG)} g KH, Zufuhr ${p.carbsTotalG} g (${Math.round(p.coverage * 100)} %), ${p.events.length} Einnahmen`);
    }
    expect(fuelPlanForWorkout(w("recovery-30"), base).carbsPerHour).toBe(0);
    expect(fuelPlanForWorkout(w("z2-120"), base).carbsPerHour).toBeGreaterThanOrEqual(60);
    expect(fuelPlanForWorkout(w("climb-granfondo"), base).importance).toBe(2);
  });
  it("Einnahmen werden aus harten Intervallen in Erholungsphasen verschoben", () => {
    const p = fuelPlanForWorkout(w("vo2-30-30"), base);
    expect(p.events.some((e) => e.shifted)).toBe(true);
  });
  it("Trainingsstand: muede oder nach harter Einheit → mehr Kohlenhydrate, Obergrenze Darmtraining", () => {
    const now = Date.UTC(2026, 11, 21, 12);
    const ride = (h: number, tss: number) => ({ startedAt: now - h * 3_600_000, summary: { tss } }) as unknown as RideRecord;
    const st = trainingState([ride(10, 120), ...Array.from({ length: 6 }, (_, i) => ride(24 * (i + 1), 90))], now);
    expect(st.hoursSinceHard).toBeCloseTo(10);
    expect(st.tsb).toBeLessThan(-15);
    const fresh = fuelPlan({ ...base, durationSec: 5400, intensityFactor: 0.82 });
    const tired = fuelPlan({ ...base, durationSec: 5400, intensityFactor: 0.82, state: st });
    expect(tired.carbsPerHour).toBe(fresh.carbsPerHour + 10);
    expect(tired.before.join(" ")).toMatch(/ermüdet/);
    expect(fuelPlan({ ...base, durationSec: 5 * 3600, intensityFactor: 0.75, prefs: { source: "bar", sweat: "high", maxCarbsPerHour: 60 } }).carbsPerHour).toBe(60);
  });
  it("Schweissrate bestimmt Fluessigkeit und Natrium", () => {
    const lo = fuelPlan({ ...base, durationSec: 3600, intensityFactor: 0.75, prefs: { source: "gel", sweat: "low", maxCarbsPerHour: 90 } });
    const hi = fuelPlan({ ...base, durationSec: 3600, intensityFactor: 0.75, prefs: { source: "gel", sweat: "high", maxCarbsPerHour: 90 } });
    expect(hi.fluidPerHourMl).toBeGreaterThan(lo.fluidPerHourMl);
    expect(hi.sodiumPerHourMg).toBeGreaterThan(lo.sodiumPerHourMg);
  });
});
