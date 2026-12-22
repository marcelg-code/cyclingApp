import { describe, expect, it } from "vitest";
import { MOUNTAINS, inMountains, mountain, nextAscent } from "./gamification";
describe("Berge als Hoehen-Einheit", () => {
  it("Zugspitze, Everest, Fortschritt zur naechsten Besteigung", () => {
    expect(inMountains(29_620, mountain("zugspitze"))).toBeCloseTo(10);
    expect(inMountains(8849, mountain("everest"))).toBe(1);
    expect(mountain("gibtsnicht").id).toBe("zugspitze");
    expect(nextAscent(4000, mountain("zugspitze"))).toEqual({ done: 1, progress: expect.closeTo((4000 - 2962) / 2962, 5), remainingM: 1924 });
    expect(inMountains(-50, mountain("montblanc"))).toBe(0);
  });
  it("Seven Summits + Alpen-Klassiker, eindeutige ids, mit Icon", () => {
    expect(new Set(MOUNTAINS.map((m) => m.id)).size).toBe(MOUNTAINS.length);
    expect(MOUNTAINS.map((m) => m.id)).toEqual(expect.arrayContaining(["everest", "aconcagua", "denali", "kilimanjaro", "elbrus", "vinson", "puncakjaya", "montblanc", "zugspitze", "grossglockner"]));
    for (const m of MOUNTAINS) expect(m.icon.length).toBeGreaterThan(0);
  });
});
