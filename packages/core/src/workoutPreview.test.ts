import { describe, expect, it } from "vitest";
import type { Workout } from "./workout";
import { workoutPreview } from "./workoutPreview";

const w: Workout = { version: 1, id: "t", name: "Test", steps: [
  { type: "ramp", durationSec: 600, fromPercent: 45, toPercent: 70 },
  { type: "repeat", times: 4, steps: [{ type: "steady", durationSec: 180, percentFtp: 115, cadence: 95 }, { type: "steady", durationSec: 180, percentFtp: 50 }] },
  { type: "steady", durationSec: 300, percentFtp: 50, label: "Ausrollen" },
] };

describe("Trainings-Vorschau", () => {
  const p = workoutPreview(w, 250);
  it("Blöcke mit zusammengefassten Wiederholungen", () => {
    expect(p.blocks.map((b) => [b.times, b.durationSec, b.parts.length])).toEqual([[1, 600, 1], [4, 1440, 2], [1, 300, 1]]);
    expect(p.blocks[0]!.parts[0]).toMatchObject({ fromPct: 45, toPct: 70, zone: 2 });
    expect(p.blocks[1]!.parts[0]).toMatchObject({ fromPct: 115, toPct: 115, zone: 5, cadence: 95 });
    expect(p.blocks[2]!.parts[0]!.label).toBe("Ausrollen");
  });
  it("Zeit je Zone ergibt die Gesamtdauer, Belastungen gezählt, Arbeit für die FTP", () => {
    expect(p.zoneSec.reduce((a, b) => a + b, 0)).toBe(2340);
    expect(p.zoneSec[4]).toBe(720); // 4 × 3 min Z5
    expect(p.zoneSec[0]).toBe(720 + 300 + 241); // Erholung + Ausrollen + unterer Teil der Rampe (≤ 55 %)
    expect(p.efforts).toBe(4);
    // Arbeit = Ø % × FTP × Dauer
    expect(p.workKj).toBeCloseTo((p.avgPct / 100) * 250 * 2340 / 1000, 5);
    expect(workoutPreview({ ...w, steps: [] }, 250)).toMatchObject({ blocks: [], avgPct: 0, workKj: 0, efforts: 0 });
  });
});
