import { describe, expect, it } from "vitest";
import { meanMaxPower, summarizeRide, targetCompliance, trailingAverages, workoutSegments, WORKOUT_LIBRARY } from "./index";

/** Was die Fahrt-Ansicht pro Sekunde rechnet – bei einer 3-h-Fahrt (10.800 Messpunkte). */
describe("Performance pro Sekunden-Takt", () => {
  it("Analyse einer 3-h-Fahrt bleibt unter 25 ms pro Takt", () => {
    const n = 3 * 3600;
    const s = {
      power: Array.from({ length: n }, (_, i) => 180 + 60 * Math.sin(i / 60)), hr: Array.from({ length: n }, () => 140),
      cadence: Array.from({ length: n }, () => 90), speed: Array.from({ length: n }, () => 32), target: Array.from({ length: n }, () => 200),
      ele: Array.from({ length: n }, (_, i) => 400 + 50 * Math.sin(i / 600)), grade: Array.from({ length: n }, (_, i) => 3 * Math.cos(i / 600)),
    };
    const segs = workoutSegments(WORKOUT_LIBRARY.find((w) => w.id === "climb-granfondo")!);
    const runs = 20;
    const times: number[] = [];
    for (let k = 0; k < runs; k++) {
      const t0 = performance.now();
      summarizeRide(s, { ftp: 250, weightKg: 75, maxHr: 190 });
      meanMaxPower(s.power, [5, 60, 300, 1200, 3600]);
      trailingAverages(s.power, [3, 15, 60]);
      for (const g of segs) targetCompliance(s.power.slice(g.startSec, g.startSec + g.step.durationSec), s.target.slice(g.startSec, g.startSec + g.step.durationSec));
      times.push(performance.now() - t0);
    }
    const ms = Math.min(...times); // bester Lauf = Kosten des Algorithmus; parallele Testdateien verfaelschen den Median
    console.log(`3-h-Fahrt: ${ms.toFixed(1)} ms pro Takt`);
    expect(ms).toBeLessThan(25);
  });
});
