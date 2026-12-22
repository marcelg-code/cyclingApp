import { describe, expect, it } from "vitest";
import { BUILDER_PRESETS, CUSTOM_LIMITS, WORKOUT_LIBRARY, builderSteps, moveItem, workoutInfo, sanitizeWorkout, sanitizeWorkouts, targetPowerAt, workoutDuration, type Workout } from "./index";

const mine = (o: Partial<Workout> = {}): Workout => ({ version: 1, id: "my-abcd1234", name: "Test", custom: true, steps: BUILDER_PRESETS.map((p) => p.step), ...o });

describe("Workout-Baukasten", () => {
  it("Verschieben per Drag & Drop", () => {
    expect(moveItem(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveItem(["a", "b", "c", "d"], 3, 0)).toEqual(["d", "a", "b", "c"]);
    expect(moveItem(["a", "b"], 5, 0)).toEqual(["a", "b"]);
    expect(moveItem(["a", "b", "c"], 0, 99)).toEqual(["b", "c", "a"]);
  });
  it("Ziele relativ zur FTP: andere FTP → andere Watt", () => {
    const w = sanitizeWorkout(mine({ steps: [{ type: "steady", durationSec: 600, percentFtp: 90 }] }))!;
    expect(targetPowerAt(w, 10, 200)).toBe(180);
    expect(targetPowerAt(w, 10, 300)).toBe(270);
  });
  it("Vorlagen aus der Kollektion: verschachtelte Wiederholungen werden aufgefaltet, Belastung bleibt gleich", () => {
    for (const src of WORKOUT_LIBRARY.filter((w) => w.steps.length)) {
      const steps = builderSteps(src.steps);
      const w = sanitizeWorkout({ ...src, id: "my-copy1234", steps });
      if (workoutDuration(src) <= CUSTOM_LIMITS.maxTotalSec && steps.length <= CUSTOM_LIMITS.maxSteps) {
        expect(w, src.id).not.toBeNull();
        expect(workoutDuration(w!), src.id).toBe(workoutDuration(src));
        expect(workoutInfo(w!).tss, src.id).toBeCloseTo(workoutInfo(src).tss, 5);
      }
    }
  });
  it("Bausteine ergeben ein gueltiges Workout", () => {
    const w = sanitizeWorkout(mine())!;
    expect(w).not.toBeNull();
    expect(w.steps).toHaveLength(BUILDER_PRESETS.length);
    expect(workoutDuration(w)).toBeGreaterThan(3600);
  });
  it("Pruefung: Grenzen, unbekannte Felder, Verschachtelung, IDs", () => {
    expect(sanitizeWorkout(mine({ id: "free" }))).toBeNull(); // eingebaute IDs nicht ueberschreibbar
    expect(sanitizeWorkout(mine({ steps: [] }))).toBeNull();
    expect(sanitizeWorkout({ ...mine(), steps: [{ type: "steady", durationSec: "x", percentFtp: 50 }] })).toBeNull();
    // tiefe Verschachtelung wird abgelehnt
    expect(sanitizeWorkout(mine({ steps: [{ type: "repeat", times: 2, steps: [{ type: "repeat", times: 2, steps: [{ type: "steady", durationSec: 60, percentFtp: 50 }] }] }] }))).toBeNull();
    // Werte werden begrenzt, Fremdes verworfen, Steuerzeichen entfernt
    const w = sanitizeWorkout({ ...mine({ steps: [{ type: "steady", durationSec: 1, percentFtp: 999, cadence: 500 }], name: "A\u0007B", collections: ["vo2max", "evil"] }), evil: "<script>" })!;
    expect(w.steps[0]).toEqual({ type: "steady", durationSec: CUSTOM_LIMITS.minSec, percentFtp: CUSTOM_LIMITS.maxPct, cadence: 150 });
    expect(w.name).toBe("AB");
    expect(w.collections).toEqual(["vo2max"]);
    expect("evil" in w).toBe(false);
    // zu lang insgesamt
    expect(sanitizeWorkout(mine({ steps: [{ type: "repeat", times: 50, steps: [{ type: "steady", durationSec: 3600, percentFtp: 50 }] }] }))).toBeNull();
    expect(sanitizeWorkouts([mine(), mine(), null, "x", mine({ id: "my-zzzz9999" })]).map((x) => x.id)).toEqual(["my-abcd1234", "my-zzzz9999"]);
    expect(sanitizeWorkouts("x")).toEqual([]);
  });
});
