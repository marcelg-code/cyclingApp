import { describe, expect, it } from "vitest";
import type { RideRecord } from "./aggregate";
import { workoutInfo } from "./catalog";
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
    const mixed = [...Array.from({ length: 30 }, (_, i) => r(i * 5 + 3, 45, i % 2 ? "sweetspot" : "vo2max", 0.85)), ...Array.from({ length: 30 }, (_, i) => r(i * 2 + 2, 30))];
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

  // ---- Trainer-Regeln ----
  const long = (daysAgo: number, min: number, category = "endurance", IF = 0.68, tss = 45) =>
    ({ ...r(daysAgo, tss, category, IF), id: `l${daysAgo}`, summary: { tss, intensityFactor: IF, durationSec: min * 60 } }) as unknown as RideRecord;
  const minutesOf = (id: string) => workoutInfo(WORKOUT_LIBRARY.find((w) => w.id === id)!).durationSec / 60;
  it("Dauer passt zur Zeit: Einstieg höchstens 60 min, nach Pause 75, sonst nach der üblichen Dauer oder Angabe", () => {
    for (let d = 0; d < 60; d++) {
      const at = NOW + d * DAY;
      const first = suggestWorkout([], WORKOUT_LIBRARY, at);
      expect(minutesOf(first.workoutId)).toBeLessThanOrEqual(60);
      expect(workoutInfo(WORKOUT_LIBRARY.find((w) => w.id === first.workoutId)!).chillies).toBeLessThanOrEqual(2);
      const back = suggestWorkout([long(40, 180), long(45, 180), long(50, 180)], WORKOUT_LIBRARY, NOW + d * 1000);
      expect(minutesOf(back.workoutId)).toBeLessThanOrEqual(75);
      const mine = Array.from({ length: 12 }, (_, i) => ({ ...long(i * 3 + 2, 60), startedAt: at - (i * 3 + 2) * DAY }));
      const s = suggestWorkout(mine, WORKOUT_LIBRARY, at);
      expect(s.maxMin).toBe(75);
      expect(minutesOf(s.workoutId)).toBeLessThanOrEqual(75);
      expect(minutesOf(suggestWorkout(mine, WORKOUT_LIBRARY, at, { maxMin: 45 }).workoutId)).toBeLessThanOrEqual(45);
    }
  });
  it("höchstens zwei intensive Einheiten in 7 Tagen: bei drei festen Tagen bleibt mindestens eine locker", () => {
    let rides: RideRecord[] = [];
    const monday = new Date(2026, 8, 7, 18).getTime();
    for (let w = 0; w < 10; w++) {
      let intense = 0;
      for (const d of [1, 3, 5]) {
        const at = monday + (w * 7 + d) * DAY;
        const s = suggestWorkout(rides, WORKOUT_LIBRARY, at);
        const wo = WORKOUT_LIBRARY.find((x) => x.id === s.workoutId)!, i = workoutInfo(wo);
        const category = s.kind === "tempo-sweetspot" ? "sweetspot" : s.kind;
        if (s.kind !== "endurance" && s.kind !== "recovery") intense++;
        rides = [...rides, { id: `${w}-${d}`, startedAt: at, source: "live", category, summary: { tss: i.tss, intensityFactor: i.intensityFactor, durationSec: i.durationSec } } as unknown as RideRecord];
      }
      expect(intense).toBeLessThanOrEqual(2);
    }
    expect(rides.some((x) => x.category !== "endurance" && x.category !== "recovery")).toBe(true); // es bleibt nicht alles locker
  });
  it("die Uhrzeit entscheidet nicht: Kalendertage statt Stunden", () => {
    const tue = new Date(2026, 11, 15, 18).getTime();
    const base = Array.from({ length: 12 }, (_, i) => ({ ...long(0, 60), id: `b${i}`, startedAt: tue - (i * 3 + 4) * DAY }));
    const rides = [...base, { ...long(0, 60, "threshold", 0.92, 70), id: "hard", startedAt: tue }];
    const thu = (h: number, m: number) => suggestWorkout(rides, WORKOUT_LIBRARY, new Date(2026, 11, 17, h, m).getTime());
    expect(thu(17, 30)).toEqual(thu(18, 30));
    expect(suggestWorkout(rides, WORKOUT_LIBRARY, new Date(2026, 11, 16, 23).getTime()).kind).toBe("endurance");
  });
  it("heute schon gefahren: der Text spricht von heute, nicht von gestern", () => {
    expect(suggestWorkout([r(0.1, 130, "threshold", 0.95)], WORKOUT_LIBRARY, NOW).reason).toMatch(/^Heute schon 130 TSS/);
    expect(suggestWorkout([r(1, 130, "threshold", 0.95)], WORKOUT_LIBRARY, NOW).reason).toMatch(/^Gestern/);
  });
});
