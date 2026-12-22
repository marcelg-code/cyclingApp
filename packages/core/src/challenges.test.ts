import { describe, expect, it } from "vitest";
import type { RideRecord } from "./aggregate";
import { weekStartOf, weeklyChallenges } from "./challenges";
import { achievementTimeline } from "./achievements";

const DAY = 86_400_000;
const MON = new Date(2026, 11, 14, 18).getTime(); // Montag, KW 51
let n = 0;
const ride = (at: number, o: { min?: number; tss?: number; z4?: number; gain?: number; cat?: string } = {}) => ({
  id: `c-${++n}`, startedAt: at, source: "live", category: o.cat ?? "endurance", drops: 500,
  summary: { durationSec: (o.min ?? 60) * 60, tss: o.tss ?? 50, distanceKm: 30, bestEfforts: {}, elevation: { gainM: o.gain ?? 100 },
    powerZoneSec: [0, 0, 0, (o.z4 ?? 5) * 60, 0, 0, 0] },
}) as unknown as RideRecord;

describe("Wochen-Challenges", () => {
  it("Wochenstart ist Montag 00:00", () => {
    expect(new Date(weekStartOf(MON + 3 * DAY)).getDay()).toBe(1);
    expect(weekStartOf(MON + 3 * DAY)).toBe(new Date(2026, 11, 14).getTime());
  });
  it("drei Challenges, an das eigene Niveau der Vorwochen angepasst und stabil ueber die Woche", () => {
    // 4 Vorwochen: je 3 Fahrten à 60 min → Schnitt 180 min / 3 Fahrten
    const hist = Array.from({ length: 12 }, (_, i) => ride(MON - (i * 2 + 1) * DAY - 3600_000));
    const c = weeklyChallenges(hist, MON);
    expect(c).toHaveLength(3);
    expect(c[0]).toMatchObject({ metric: "minutes", target: 195, progress: 0, done: false }); // 180 × 1,1 → 195
    expect(c[1]).toMatchObject({ metric: "rides", target: 3 });
    const later = weeklyChallenges([...hist, ride(MON + DAY, { min: 90 })], MON + 2 * DAY);
    expect(later.map((x) => x.target)).toEqual(c.map((x) => x.target)); // Ziele bleiben gleich
    expect(later[0]!.progress).toBe(90);
    expect(later[1]!.progress).toBe(1);
  });
  it("Einsteiger ohne Historie: sinnvolle Mindestziele", () => {
    const c = weeklyChallenges([], MON);
    expect(c[0]!.target).toBe(60);
    expect(c[1]!.target).toBe(2);
  });
  it("Spezial-Challenge wechselt woechentlich", () => {
    const kinds = new Set(Array.from({ length: 5 }, (_, i) => weeklyChallenges([], MON + i * 7 * DAY)[2]!.metric));
    expect(kinds.size).toBe(5);
  });
  it("Erfolg, sobald alle drei geschafft sind – einmal pro Woche", () => {
    const rides = [ride(MON, { min: 70, z4: 30, gain: 500, tss: 200, cat: "threshold" }), ride(MON + DAY, { min: 80, z4: 30, gain: 500, tss: 200, cat: "vo2max" }), ride(MON + 2 * DAY, { min: 60 })];
    const a = achievementTimeline(rides).filter((x) => x.kind === "challenge");
    expect(a).toHaveLength(1);
    expect(a[0]!.key).toBe("challenge:2026-W51");
    expect(a[0]!.rideId).toBe(rides[1]!.id); // zweite Fahrt erfuellt 2 Fahrten + 60 min + Spezial
  });
});
