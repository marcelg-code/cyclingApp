import { describe, expect, it } from "vitest";
import type { RideRecord } from "./aggregate";
import { achievementTimeline, achievementsForRide, isoWeek } from "./achievements";
import { dropsForLevel } from "./gamification";

const DAY = 86_400_000;
const T0 = new Date(2026, 8, 7, 18, 0).getTime(); // Montag, 7.9.2026

let n = 0;
function ride(day: number, o: { sec?: number; km?: number; tss?: number; drops?: number; best?: Partial<Record<number, number>>; source?: RideRecord["source"] } = {}): RideRecord {
  n++;
  return {
    id: `ride-${String(n).padStart(4, "0")}`, startedAt: T0 + day * DAY, name: "Fahrt", source: o.source ?? "live", drops: o.drops ?? 1000,
    summary: { durationSec: o.sec ?? 3600, distanceKm: o.km ?? 30, tss: o.tss ?? 50, bestEfforts: { 5: 600, 60: 400, 300: 280, 1200: 240, 3600: 220, ...(o.best ?? {}) } },
  } as unknown as RideRecord;
}

describe("Erfolge", () => {
  it("erste Fahrt, keine Rekorde ohne genug Historie, Demo-Daten zaehlen nicht", () => {
    const a = achievementTimeline([ride(0, { source: "demo", best: { 300: 999 } }), ride(1), ride(2, { best: { 300: 300 } })]);
    expect(a.map((x) => x.key)).toEqual(["first"]);
  });

  it("Allzeit- vor 90-Tage-Bestwert, je Fenster hoechstens einer", () => {
    const rides = [ride(0), ride(1), ride(2), ride(3, { best: { 1200: 260 } })];
    const a = achievementTimeline(rides).filter((x) => x.kind === "pr");
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ scope: "all", window: 1200, value: 260, title: "Neuer Allzeit-Bestwert 20 min", detail: "260 W (vorher 240 W)" });
    // 4 Monate spaeter: schwaecher als Allzeit, aber bester Wert der letzten 90 Tage
    const later = [...rides, ride(130, { best: { 1200: 200 } }), ride(131, { best: { 1200: 200 } }), ride(132, { best: { 1200: 200 } }), ride(133, { best: { 1200: 230 } })];
    const b = achievementTimeline(later).filter((x) => x.kind === "pr");
    expect(b.map((x) => [x.scope, x.window, x.value])).toEqual([["all", 1200, 260], ["90d", 1200, 230]]);
    expect(b[1]!.title).toBe("Neuer 90-Tage-Bestwert 20 min");
  });

  it("Outdoor-Fahrten ergeben keine Bestwerte und zaehlen nicht als Vergleich", () => {
    const rides = [ride(0), ride(1), ride(2), ride(3, { source: "outdoor", best: { 1200: 300 } }), ride(4, { best: { 1200: 250 } })];
    const a = achievementTimeline(rides).filter((x) => x.kind === "pr");
    expect(a.map((x) => [x.window, x.value])).toEqual([[1200, 250]]);
    expect(a[0]!.detail).toBe("250 W (vorher 240 W)");
  });

  it("Bestwert nur bei sichtbarer Steigerung (mind. +1 W gerundet)", () => {
    const rides = [ride(0), ride(1), ride(2), ride(3, { best: { 1200: 240.4 } }), ride(4, { best: { 1200: 240.6 } })];
    const a = achievementTimeline(rides).filter((x) => x.kind === "pr");
    expect(a.map((x) => x.value)).toEqual([240.6]); // 240,4 zeigt „240 W (vorher 240 W)“ → kein Erfolg
    expect(a[0]!.detail).toBe("241 W (vorher 240 W)");
  });

  it("Level-Aufstieg, Meilensteine km/Stunden/Fahrten", () => {
    const need = dropsForLevel(3);
    const rides = Array.from({ length: 10 }, (_, i) => ride(i, { km: 12, sec: 3600, drops: Math.ceil(need / 10) }));
    const keys = achievementTimeline(rides).map((x) => x.key);
    expect(keys).toContain("level:2");
    expect(keys).toContain("level:3");
    expect(keys).toContain("km:100"); // 9 × 12 km = 108
    expect(keys).toContain("hours:10");
    expect(keys).toContain("rides:10");
    expect(keys.filter((k) => k.startsWith("km:"))).toEqual(["km:100"]);
  });

  it("Wochenziel: genau einmal pro Woche, beim Ueberschreiten", () => {
    const goal = { metric: "hours" as const, value: 3 };
    const rides = [ride(0, { sec: 3600 }), ride(2, { sec: 3600 }), ride(4, { sec: 3600 }), ride(5, { sec: 3600 }), ride(8, { sec: 4 * 3600 })];
    const a = achievementTimeline(rides, { weeklyGoal: goal }).filter((x) => x.kind === "weeklyGoal");
    expect(a.map((x) => x.key)).toEqual([`weekly:${isoWeek(T0)}`, `weekly:${isoWeek(T0 + 8 * DAY)}`]);
    expect(a[0]!.rideId).toBe(rides[2]!.id); // dritte Stunde
    expect(a[0]!.detail).toMatch(/^3 h in 2026 · KW 37$/);
    expect(achievementTimeline(rides).some((x) => x.kind === "weeklyGoal")).toBe(false); // ohne Ziel
  });

  it("laengste Fahrt erst nach einigen Fahrten und ab 1 h", () => {
    const rides = [...Array.from({ length: 5 }, (_, i) => ride(i, { sec: 3600 })), ride(6, { sec: 5400 }), ride(7, { sec: 5000 })];
    const a = achievementTimeline(rides).filter((x) => x.kind === "longestRide");
    expect(a.map((x) => x.detail)).toEqual(["1 h 30 min"]);
  });

  it("achievementsForRide: nur Erfolge der neuen Fahrt, stabile Schluessel", () => {
    const hist = [ride(0, { km: 10 }), ride(1, { km: 10 }), ride(2, { km: 10 })];
    const fresh = ride(3, { km: 10, best: { 5: 900, 300: 300 } });
    const a = achievementsForRide(hist, fresh);
    expect(a.map((x) => x.key).sort()).toEqual([`pr:all:300:${fresh.id}`, `pr:all:5:${fresh.id}`]);
    expect(achievementsForRide([...hist, fresh], fresh).map((x) => x.key).sort()).toEqual(a.map((x) => x.key).sort());
  });

  it("ISO-Woche: Jahreswechsel", () => {
    expect(isoWeek(new Date(2026, 11, 31, 12).getTime())).toBe("2026-W53");
    expect(isoWeek(new Date(2027, 0, 4, 12).getTime())).toBe("2027-W01");
    expect(isoWeek(new Date(2026, 0, 1, 12).getTime())).toBe("2026-W01");
  });
});
