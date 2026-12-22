import { describe, expect, it } from "vitest";
import { ALL_BASIC_UNLOCKED_AT, UNLOCKS, bikeUnlocked, colorUnlocked, nextUnlocks, patternUnlocked, unlocksAtLevel } from "./unlocks";
import { BIKE_TYPES, type BikeType } from "./bike";
import { KIT_COLORS, PATTERNS, SPECIAL_JERSEYS } from "./avatar";

describe("Freischaltungen", () => {
  it("Grundraeder sofort, Aero/Zeitfahren mit Fahrpraxis (vor Level 30), Premium/Retro spaeter", () => {
    expect(bikeUnlocked("road", 1) && bikeUnlocked("city", 1) && bikeUnlocked("mtb", 1)).toBe(true);
    expect(bikeUnlocked("aero", 7)).toBe(false);
    expect(bikeUnlocked("aero", 8)).toBe(true);
    expect(bikeUnlocked("tt", 15)).toBe(true);
    expect(bikeUnlocked("superbike", 34)).toBe(false);
    expect(bikeUnlocked("retro", 40)).toBe(true);
    // jeder Radtyp hat ein Level
    for (const t of Object.keys(BIKE_TYPES) as BikeType[]) expect(UNLOCKS.some((u) => u.kind === "bike" && u.id === t)).toBe(true);
  });
  it("Alles Bisherige spaetestens mit Level 30 frei", () => {
    const L = ALL_BASIC_UNLOCKED_AT;
    for (const t of ["road", "aero", "tt", "gravel", "mtb", "city"] as BikeType[]) expect(bikeUnlocked(t, L)).toBe(true);
    for (const p of PATTERNS) expect(patternUnlocked(p.id, L)).toBe(true);
    for (const c of KIT_COLORS) expect(colorUnlocked(c, L)).toBe(true);
    const p = { level: L, rides: 0, km: 0, gainM: 0, prs: 0 };
    for (const j of SPECIAL_JERSEYS.filter((x) => !["retro", "gold"].includes(x.id))) expect(j.unlocked(p)).toBe(true);
  });
  it("Anfaenger: Grundmuster und sechs Farben sofort", () => {
    expect(PATTERNS.filter((p) => patternUnlocked(p.id, 1)).map((p) => p.id)).toEqual(["plain", "stripes"]);
    expect(KIT_COLORS.filter((c) => colorUnlocked(c, 1))).toHaveLength(6);
  });
  it("Neu je Level und naechste Ziele", () => {
    expect(unlocksAtLevel(8).map((u) => u.id).sort()).toEqual(["aero", "dots", "green"]);
    expect(unlocksAtLevel(1)).toEqual([]);
    const n = nextUnlocks(7, 2);
    expect(n.every((u) => u.level > 7)).toBe(true);
    expect(n[0]!.level).toBe(8);
    expect(nextUnlocks(60)).toEqual([]);
  });
});
