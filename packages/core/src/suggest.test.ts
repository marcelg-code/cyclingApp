import { describe, expect, it } from "vitest";
import type { RideRecord } from "./aggregate";
import { WORKOUT_LIBRARY } from "./library";
import { suggestWorkout } from "./suggest";

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 22, 17).getTime();
const r = (daysAgo: number, tss: number, category = "endurance", IF = 0.7) =>
  ({ id: `r${daysAgo}-${tss}`, startedAt: NOW - daysAgo * DAY, source: "live", category, summary: { tss, intensityFactor: IF } }) as unknown as RideRecord;
const groupOf = (id: string) => WORKOUT_LIBRARY.find((w) => w.id === id)!.collections ?? [];

describe("Empfehlung fuer heute", () => {
  it("ohne Fahrten bzw. nach langer Pause: Grundlage", () => {
    const s = suggestWorkout([], WORKOUT_LIBRARY, NOW);
    expect(s.kind).toBe("endurance");
    expect(groupOf(s.workoutId)).toContain("endurance");
    expect(suggestWorkout([r(20, 60)], WORKOUT_LIBRARY, NOW).reason).toMatch(/Pause/);
  });
  it("harter Vortag → Erholung, harte Einheit vorgestern → Grundlage", () => {
    expect(suggestWorkout([r(0.5, 130, "threshold", 0.95)], WORKOUT_LIBRARY, NOW).kind).toBe("recovery");
    expect(suggestWorkout([r(1.5, 70, "vo2max", 0.92)], WORKOUT_LIBRARY, NOW).kind).toBe("endurance");
  });
  it("stark ermuedet (viel Belastung) → Erholung", () => {
    const rides = Array.from({ length: 7 }, (_, i) => r(i + 1.2, 140, "endurance", 0.8));
    expect(suggestWorkout(rides, WORKOUT_LIBRARY, NOW).kind).toBe("recovery");
  });
  it("frisch → VO2max; sonst die seltenste Intensitaet", () => {
    const base = Array.from({ length: 30 }, (_, i) => r(i + 9, 100)); // 30 Tage Training, dann 9 Tage Pause → frisch
    expect(suggestWorkout(base, WORKOUT_LIBRARY, NOW).kind).toBe("vo2max");
    const mixed = [...Array.from({ length: 30 }, (_, i) => r(i * 2 + 3, 45, i % 2 ? "sweetspot" : "vo2max", 0.85)), r(3, 50, "endurance")];
    const s = suggestWorkout(mixed, WORKOUT_LIBRARY, NOW);
    expect(s.kind).toBe("threshold");
    expect(groupOf(s.workoutId)).toContain("threshold");
  });
  it("stabil ueber den Tag, wechselt von Tag zu Tag", () => {
    const a = suggestWorkout([], WORKOUT_LIBRARY, NOW), b = suggestWorkout([], WORKOUT_LIBRARY, NOW + 3600_000);
    expect(a.workoutId).toBe(b.workoutId);
    const ids = new Set(Array.from({ length: 5 }, (_, i) => suggestWorkout([], WORKOUT_LIBRARY, NOW + i * DAY).workoutId));
    expect(ids.size).toBeGreaterThan(1);
  });
});
