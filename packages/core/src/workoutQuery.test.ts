import { describe, expect, it } from "vitest";
import { WORKOUT_LIBRARY as LIB, formContext, workoutAdvice, workoutInfo, type Workout } from "./index";
import { focusOf, matchesExtra, queryWorkouts, sortWorkouts, workoutOrigins, type SortKey } from "./workoutQuery";

const all = LIB.filter((w) => w.steps.length > 0);
const form = formContext([], LIB);
const advice = new Map(all.map((w) => [w.id, workoutAdvice(w, form)]));
const ctx = { advice: (w: Workout) => advice.get(w.id) };

describe("Trainings filtern nach allen sichtbaren Kennzahlen", () => {
  it("TSS, IF und Spitze: jeder Treffer liegt im gewaehlten Bereich, mehrere Bereiche = ODER", () => {
    const low = queryWorkouts(all, { tss: new Set(["lt30"]) });
    expect(low.length).toBeGreaterThan(0);
    for (const w of low) expect(workoutInfo(w).tss).toBeLessThan(30);
    const two = queryWorkouts(all, { tss: new Set(["lt30", "30-60"]) });
    expect(two.length).toBeGreaterThan(low.length);
    for (const w of queryWorkouts(all, { intensity: new Set(["95+"]) })) expect(workoutInfo(w).intensityFactor).toBeGreaterThanOrEqual(0.95);
    const easy = queryWorkouts(all, { peak: new Set(["le90"]) });
    expect(easy.length).toBeGreaterThan(0);
    for (const w of easy) expect(workoutInfo(w).peakPct).toBeLessThanOrEqual(90.5);
  });
  it("Gruppen werden kombiniert (UND) – auch mit Dauer, Art und Anstrengung", () => {
    const a = queryWorkouts(all, { type: "vo2max", tss: new Set(["60-90"]), chillies: new Set([4, 5]) });
    expect(a.length).toBeGreaterThan(0);
    for (const w of a) {
      const i = workoutInfo(w);
      expect(i.collections).toContain("vo2max");
      expect(i.tss).toBeGreaterThanOrEqual(60); expect(i.tss).toBeLessThan(90);
      expect([4, 5]).toContain(i.chillies);
    }
  });
  it("Wirkung, Herkunft, „passt heute“ und Erholungszeit", () => {
    const vo2 = queryWorkouts(all, { focus: new Set(["vo2max"]) });
    expect(vo2.length).toBeGreaterThan(5);
    for (const w of vo2) expect(focusOf(w)).toBe("vo2max");
    const sci = queryWorkouts(all, { origin: new Set(["science"]) });
    expect(sci.length).toBeGreaterThan(0);
    for (const w of sci) expect(w.science).toBeTruthy();
    expect(workoutOrigins({ ...all[0]!, id: "my-plan-7", custom: true })).toEqual(["plan"]);
    expect(workoutOrigins({ ...all[0]!, id: "my-file-ab", custom: true })).toEqual(["file"]);
    expect(workoutOrigins({ ...all[0]!, id: "my-x", custom: true })).toEqual(["builder"]);
    const ideal = queryWorkouts(all, { fit: new Set(["ideal"]) }, undefined, ctx);
    for (const w of ideal) expect(advice.get(w.id)!.fit).toBe("ideal");
    const quick = queryWorkouts(all, { recovery: new Set(["0", "1"]) }, undefined, ctx);
    for (const w of quick) expect(advice.get(w.id)!.impact.recoveryDays).toBeLessThan(1.5);
    // ohne Beratung greifen „passt heute“/„erholt in“ nicht (keine Treffer statt falscher Treffer)
    expect(matchesExtra(all[0]!, { fit: new Set(["ideal"]) })).toBe(false);
  });
});

describe("Trainings sortieren", () => {
  const keys: [SortKey, (w: Workout) => number][] = [
    ["duration", (w) => workoutInfo(w).durationSec], ["tss", (w) => workoutInfo(w).tss], ["if", (w) => workoutInfo(w).intensityFactor],
    ["chillies", (w) => workoutInfo(w).chillies], ["peak", (w) => workoutInfo(w).peakPct], ["energy", (w) => workoutInfo(w).kjPerFtpW],
    ["recovery", (w) => advice.get(w.id)!.impact.recoveryDays],
  ];
  it.each(keys)("nach %s auf- und absteigend", (key, val) => {
    const up = sortWorkouts(all, key, "asc", ctx).map(val), down = sortWorkouts(all, key, "desc", ctx).map(val);
    for (let i = 1; i < up.length; i++) expect(up[i]!).toBeGreaterThanOrEqual(up[i - 1]!);
    for (let i = 1; i < down.length; i++) expect(down[i]!).toBeLessThanOrEqual(down[i - 1]!);
  });
  it("nach Name (deutsch, Zahlen natuerlich) und „passt heute“ (beste zuerst)", () => {
    const names = sortWorkouts(all, "name").map((w) => w.name);
    expect(names).toEqual([...names].sort(new Intl.Collator("de", { sensitivity: "base", numeric: true }).compare));
    const fit = sortWorkouts(all, "fit", "asc", ctx).map((w) => advice.get(w.id)!.fit);
    const order = ["ideal", "good", "caution", "avoid"];
    for (let i = 1; i < fit.length; i++) expect(order.indexOf(fit[i]!)).toBeGreaterThanOrEqual(order.indexOf(fit[i - 1]!));
  });
  it("kJ: Arbeit je Watt FTP (1 h bei 100 % = 3,6 kJ/W)", () => {
    const w: Workout = { version: 1, id: "t", name: "t", steps: [{ type: "steady", durationSec: 3600, percentFtp: 100 }] };
    expect(workoutInfo(w).kjPerFtpW).toBeCloseTo(3.6, 5);
  });
});
