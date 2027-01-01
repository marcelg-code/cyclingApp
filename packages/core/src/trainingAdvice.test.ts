import { describe, expect, it } from "vitest";
import type { RideRecord } from "./aggregate";
import { WORKOUT_LIBRARY } from "./library";
import { trainingFocus } from "./effort";
import { formContext, workoutAdvice, type FormContext } from "./trainingAdvice";
import { workoutInfo } from "./catalog";
import type { Workout } from "./workout";

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 22, 17).getTime();
const r = (daysAgo: number, tss: number, category = "endurance", IF = 0.7) =>
  ({ id: `r${daysAgo}-${tss}`, startedAt: NOW - daysAgo * DAY, source: "live", category, summary: { tss, intensityFactor: IF } }) as unknown as RideRecord;
const W = (id: string) => WORKOUT_LIBRARY.find((w) => w.id === id)!;
const ctx = (over: Partial<FormContext>): FormContext =>
  ({ ctl: 50, atl: 50, tsb: 0, recentTss: 0, hardRecent: false, intense7: 0, intenseMax: 2, daysSinceLast: 2, suggested: "threshold", ...over });

describe("Trainingsberatung: Wirkung, Auswirkung und ob es heute passt", () => {
  it("Schwerpunkt aus der Kollektion; ohne Kollektion aus dem Zonenprofil", () => {
    expect(trainingFocus(W("recovery-45"))).toBe("recovery");
    expect(trainingFocus(W("z2-90"))).toBe("endurance");
    expect(trainingFocus(W("endurance-spikes"))).toBe("endurance"); // erste Kollektion zählt
    expect(trainingFocus(W("ss-2x20"))).toBe("tempo-sweetspot");
    expect(trainingFocus(W("thr-2x20"))).toBe("threshold");
    expect(trainingFocus(W("vo2-4x4"))).toBe("vo2max");
    expect(trainingFocus(W("sprint-10x15"))).toBe("anaerobic");
    expect(trainingFocus(W("ftp-20"))).toBe("ftptest");
    const own = (steps: Workout["steps"]): Workout => ({ version: 1, id: "x", name: "x", steps });
    expect(trainingFocus(own([{ type: "steady", durationSec: 3600, percentFtp: 65 }]))).toBe("endurance");
    expect(trainingFocus(own([{ type: "steady", durationSec: 1800, percentFtp: 45 }]))).toBe("recovery");
    expect(trainingFocus(own([{ type: "steady", durationSec: 600, percentFtp: 60 }, { type: "repeat", times: 2, steps: [{ type: "steady", durationSec: 1200, percentFtp: 90 }, { type: "steady", durationSec: 300, percentFtp: 50 }] }]))).toBe("tempo-sweetspot");
    expect(trainingFocus(own([{ type: "repeat", times: 5, steps: [{ type: "steady", durationSec: 180, percentFtp: 115 }, { type: "steady", durationSec: 180, percentFtp: 50 }] }]))).toBe("vo2max");
  });

  it("Auswirkung: Form morgen = heute − TSS·(1/7 − 1/42), Fitness +TSS/42, Ermüdung +TSS/7", () => {
    const w = W("thr-2x20");
    const tss = workoutInfo(w).tss;
    const a = workoutAdvice(w, ctx({ ctl: 60, atl: 55, tsb: 3 }));
    expect(a.impact.tss).toBeCloseTo(tss, 6);
    expect(a.impact.ctlDelta).toBeCloseTo(tss / 42, 6);
    expect(a.impact.atlDelta).toBeCloseTo(tss / 7, 6);
    expect(a.impact.formTomorrow).toBeCloseTo(60 + tss / 42 - (55 + tss / 7), 6);
    expect(a.impact.formTomorrowRest).toBeCloseTo(5, 6);
    expect(a.impact.recoveryDays).toBeGreaterThanOrEqual(1);
    expect(a.effect.length).toBeGreaterThan(20);
    expect(a.benefit.length).toBeGreaterThan(20);
    // Erholung kostet kaum Form
    const rec = workoutAdvice(W("recovery-30"), ctx({ ctl: 60, atl: 55, tsb: 3 }));
    expect(rec.impact.formTomorrow).toBeGreaterThan(a.impact.formTomorrow);
    expect(rec.impact.recoveryDays).toBeLessThanOrEqual(a.impact.recoveryDays);
  });

  it("stark ermüdet: Erholung ideal, Intervalle heute eher nicht", () => {
    const c = ctx({ ctl: 60, atl: 100, tsb: -40, suggested: "recovery" });
    expect(workoutAdvice(W("recovery-45"), c).fit).toBe("ideal");
    expect(workoutAdvice(W("vo2-4x4"), c).fit).toBe("avoid");
    expect(workoutAdvice(W("ss-2x20"), c).fit).toBe("avoid");
    expect(workoutAdvice(W("vo2-4x4"), c).fitText).toMatch(/Risiko|erholen/);
  });

  it("harte Einheit heute oder gestern: Grundlage passt, Schwelle/VO2max eher nicht, Sweet Spot mit Vorsicht", () => {
    const c = ctx({ tsb: -12, hardRecent: true, suggested: "endurance" });
    expect(workoutAdvice(W("z2-60"), c).fit).toBe("ideal");
    expect(workoutAdvice(W("ss-3x10"), c).fit).toBe("caution");
    expect(workoutAdvice(W("thr-2x20"), c).fit).toBe("avoid");
    expect(workoutAdvice(W("thr-2x20"), c).fitText).toMatch(/heute oder gestern/);
  });

  it("frisch: Intervalle und FTP-Test passen, Erholung ist kaum nötig; sehr frisch = zu wenig Reiz", () => {
    const fresh = ctx({ ctl: 50, atl: 38, tsb: 12, suggested: "vo2max" });
    expect(workoutAdvice(W("vo2-5x3"), fresh).fit).toBe("ideal");
    expect(workoutAdvice(W("ftp-20"), fresh).fit).toBe("ideal");
    expect(workoutAdvice(W("recovery-30"), fresh).fit).toBe("caution");
    const veryFresh = ctx({ ctl: 50, atl: 20, tsb: 30, suggested: "vo2max" });
    expect(workoutAdvice(W("recovery-30"), veryFresh).fitText).toMatch(/Reiz/);
  });

  it("FTP-Test bei Ermüdung: lieber verschieben; Training, das ins hohe Risiko führt, nur mit Vorsicht", () => {
    expect(workoutAdvice(W("ftp-20"), ctx({ tsb: -15, ctl: 50, atl: 65, suggested: "tempo-sweetspot" })).fit).toBe("caution");
    // Form bei −19,5 (noch nicht „müde“): eine lange Tempofahrt drückt sie unter −30
    const a = workoutAdvice(W("endurance-tempo-2h"), ctx({ ctl: 60, atl: 79.5, tsb: -19.5, suggested: "endurance" }));
    expect(a.impact.formTomorrow).toBeLessThan(-30);
    expect(a.fit).toBe("caution");
    expect(a.fitText).toMatch(/morgen/);
  });

  it("nach langer Pause: locker passt, harte Intervalle mit Vorsicht", () => {
    const c = ctx({ daysSinceLast: 14, tsb: 8, suggested: "endurance" });
    expect(workoutAdvice(W("z2-60"), c).fit).toBe("ideal");
    expect(workoutAdvice(W("vo2-4x4"), c).fit).toBe("caution");
    expect(workoutAdvice(W("vo2-4x4"), c).fitText).toMatch(/Pause/);
  });

  it("formContext aus den Fahrten: gleiche Empfehlung wie suggestWorkout, Demo-Fahrten zählen nicht neben echten", () => {
    const rides = Array.from({ length: 7 }, (_, i) => r(i + 1.2, 140, "endurance", 0.8));
    const c = formContext(rides, WORKOUT_LIBRARY, NOW);
    expect(c.suggested).toBe("recovery");
    expect(c.tsb).toBeLessThan(-30);
    expect(c.ctl).toBeGreaterThan(0);
    expect(c.daysSinceLast).toBeCloseTo(1.2, 5);
    const empty = formContext([], WORKOUT_LIBRARY, NOW);
    expect(empty).toMatchObject({ ctl: 0, atl: 0, tsb: 0, daysSinceLast: null, suggested: "endurance" });
    const withDemo = formContext([{ ...rides[0]!, source: "demo" } as RideRecord, r(30, 50)], WORKOUT_LIBRARY, NOW);
    expect(withDemo.daysSinceLast).toBeCloseTo(30, 5);
  });
});
