import { describe, expect, it } from "vitest";
import {
  WORKOUT_LIBRARY, completedShare, createRideRecord, executionOf, isHardRide, isIntenseRide, seededRandom, simulateWorkout, trainingFocus, usualMinutes, workoutDuration, workoutPercentSeries,
  type RideRecord, type Workout,
} from "./index";

const snap = { ftp: 250, weightKg: 75, maxHr: 190 };
const W = (id: string) => WORKOUT_LIBRARY.find((w) => w.id === id)!;
const ride = (w: Workout, o: { share?: number; factor?: number; execution?: boolean } = {}): RideRecord => {
  const sec = Math.round(workoutDuration(w) * (o.share ?? 1)), f = o.factor ?? 1;
  const s = simulateWorkout(w, { ftp: 250 * f, maxHr: 190, rand: seededRandom(3), durationSec: sec });
  const execution = executionOf(w, 250, Array.from({ length: sec }, (_, i) => ({ planT: i, target: s.target[i] ?? null })));
  return createRideRecord({ id: "r", userId: "u", startedAt: 0, name: w.name, workoutId: w.id, tags: w.tags, snapshot: snap, streams: s, source: "live", ...(o.execution === false ? {} : { workout: w, execution }) });
};

describe("Ausführung und Härte einer Fahrt", () => {
  it("Anteil und Intensität; übersprungene Blöcke zählen nicht", () => {
    const w = W("thr-2x20"), pct = workoutPercentSeries(w);
    const all = pct.map((p, i) => ({ planT: i, target: Math.round((p / 100) * 250 * 0.92) }));
    expect(executionOf(w, 250, all)).toMatchObject({ doneSec: pct.length, totalSec: pct.length, intensity: 92 });
    expect(executionOf(w, 250, all.slice(600))!.doneSec).toBe(pct.length - 600);
    expect(executionOf(w, 250, all.map((x) => ({ ...x, target: null })))!.doneSec).toBe(0);
    expect(executionOf({ ...w, steps: [] }, 250, [])).toBeNull();
  });
  it("jedes harte Training der Kollektion wird nach der Fahrt als hart erkannt", () => {
    // Berge und Rennen ohne benannte Trainingsart zaehlen so, wie sie gefahren wurden
    const named = (w: Workout) => w.collections?.some((c) => ["threshold", "vo2max", "anaerobic", "ftp-tests"].includes(c));
    const hard = WORKOUT_LIBRARY.filter((w) => w.steps.length && named(w) && ["threshold", "vo2max", "anaerobic", "ftptest"].includes(trainingFocus(w)));
    expect(hard.length).toBeGreaterThan(50);
    expect(hard.filter((w) => !isHardRide(ride(w))).map((w) => w.id)).toEqual([]);
    const ss = WORKOUT_LIBRARY.filter((w) => trainingFocus(w) === "tempo-sweetspot");
    expect(ss.filter((w) => !isIntenseRide(ride(w))).map((w) => w.id)).toEqual([]);
  }, 60_000);
  it("nicht gefahrene Intervalle zählen nicht: abgebrochen oder stark reduziert entscheidet die Messung", () => {
    const w = W("vo2-4x4");
    expect(isHardRide(ride(w, { share: 0.15 }))).toBe(false);
    expect(ride(w, { factor: 0.6 }).category).not.toBe("vo2max");
  });
  it("sehr hohes Anstrengungsgefühl macht eine Fahrt hart", () => {
    const easy = ride(W("z2-60"));
    expect(isHardRide(easy)).toBe(false);
    expect(isHardRide({ ...easy, feel: { rpe: 9, at: 0 } })).toBe(true);
  });
  it("Anteil ohne gespeicherte Ausführung aus der Dauer geschätzt", () => {
    const w = W("z2-60");
    expect(completedShare(ride(w, { share: 0.05, execution: false }), w)).toBeLessThan(0.1);
    expect(completedShare(ride(w, { execution: false }), w)).toBe(1);
  });
  it("übliche Dauer: Median, Werktag und Wochenende getrennt", () => {
    const at = new Date(2026, 11, 23, 12).getTime(), DAY = 86_400_000; // Mittwoch
    const r = (d: number, min: number) => ({ startedAt: at - d * DAY, summary: { durationSec: min * 60 } }) as RideRecord;
    expect(usualMinutes([], at)).toBeNull();
    expect(usualMinutes([r(1, 60), r(2, 50), r(7, 70), r(3, 180), r(4, 200), r(10, 190)], at)).toBe(60);
    expect(usualMinutes([r(1, 60), r(2, 50), r(7, 70), r(3, 180), r(4, 200), r(10, 190)], at + 3 * DAY)).toBe(190);
  });

  it("lange Ausdauerfahrt mit kurzen Spitzen ist kein Sprinttraining", () => {
    const sec = 7200, rnd = seededRandom(5);
    // 2 h um 65 % FTP, alle 12 min eine Kuppe mit 20–40 s über 130 %
    const power = Array.from({ length: sec }, (_, i) => { const k = i % 720; return Math.round(250 * (k < 20 + (i % 3) * 7 ? 1.4 : 0.65) + (rnd() - 0.5) * 30); });
    const flat = (v: number) => new Array<number>(sec).fill(v);
    const r = createRideRecord({ id: "x", userId: "u", startedAt: 0, name: "Ausfahrt", snapshot: snap, source: "live", streams: { power, hr: flat(140), cadence: flat(88), speed: flat(30), target: new Array<null>(sec).fill(null) } });
    expect(r.category, r.categoryReason).toBe("endurance");
    expect(isIntenseRide(r)).toBe(false);
  });
  it("Sprinttraining bleibt Sprinttraining, auch ohne Plan", () => {
    expect(ride(W("anaerobic-8x30"), { execution: false }).category).toBe("anaerobic");
    expect(ride(W("sprint-10x15"), { execution: false }).category).toBe("anaerobic");
    expect(ride(W("z2-120"), { execution: false }).category).toBe("endurance");
    expect(ride(W("r-vo2-3x13-3015"), { execution: false }).category).toBe("vo2max");
  });
});
