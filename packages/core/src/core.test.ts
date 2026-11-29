import { describe, expect, it } from "vitest";
import { normalizedPower, tss, timeInPowerZones, meanMaxPower, powerZone, targetPowerAt, type Workout } from "./index";

describe("metrics", () => {
  it("NP bei konstanter Leistung = Leistung", () => {
    expect(normalizedPower(new Array(120).fill(200))).toBeCloseTo(200, 5);
  });
  it("1 h bei FTP = 100 TSS", () => {
    expect(tss(3600, 250, 250)).toBeCloseTo(100, 5);
  });
  it("Zonenzeit", () => {
    const z = timeInPowerZones([100, 100, 250, 400], 250); // Z1,Z1,Z4,Z6... 400/250=1.6 -> Z7
    expect(z[0]).toBe(2);
    expect(z[3]).toBe(1);
    expect(z[6]).toBe(1);
  });
  it("Zonengrenzen", () => {
    expect(powerZone(137, 250)).toBe(1);
    expect(powerZone(138, 250)).toBe(2);
  });
  it("meanMax", () => {
    const r = meanMaxPower([100, 300, 300, 100], [2, 10]);
    expect(r[2]).toBe(300);
    expect(r[10]).toBeNull();
  });
});

describe("workout", () => {
  const w: Workout = {
    version: 1, id: "t", name: "t",
    steps: [
      { type: "steady", durationSec: 60, percentFtp: 50 },
      { type: "repeat", times: 2, steps: [{ type: "steady", durationSec: 30, percentFtp: 100 }] },
    ],
  };
  it("Zielwatt skaliert mit FTP", () => {
    expect(targetPowerAt(w, 10, 200)).toBe(100);
    expect(targetPowerAt(w, 70, 200)).toBe(200);
    expect(targetPowerAt(w, 500, 200)).toBeNull();
  });
});
