import { describe, expect, it } from "vitest";
import type { RideRecord } from "./aggregate";
import { formState } from "./pmc";
import { bestTwoWindows, formOutlook, ftpTestResult, planVsActual, rideHighlights } from "./rideReview";

const DAY = 86_400_000;
const now = new Date(2026, 11, 20, 18).getTime();
const flat = (sec: number, w: number) => Array.from({ length: sec }, () => w);

const ride = (id: string, daysAgo: number, o: { tss?: number; dur?: number; bests?: Record<number, number>; compliance?: number | null; source?: RideRecord["source"] } = {}): RideRecord => ({
  id, userId: "u", startedAt: now - daysAgo * DAY, name: id, snapshot: { ftp: 250, weightKg: 75, maxHr: 190 },
  summary: { tss: o.tss ?? 50, durationSec: o.dur ?? 3600, bestEfforts: o.bests ?? {} } as unknown as RideRecord["summary"],
  category: "mixed", categoryReason: "", drops: 0, compliance: o.compliance ?? null, source: o.source ?? "live",
});

describe("FTP-Test auswerten", () => {
  it("Rampentest: 75 % der besten Minute", () => {
    // 5 min Einfahren, dann jede Minute +15 W ab 125 W bis 350 W
    const p = [...flat(300, 120), ...Array.from({ length: 16 }, (_, i) => flat(60, 125 + i * 15)).flat()];
    const r = ftpTestResult("ftp-ramp", p, 250)!;
    expect(r).toMatchObject({ label: "Rampentest", basisW: 350, ftp: 263, previous: 250, deltaW: 13 });
    expect(r.deltaPct).toBeCloseTo(0.052, 3);
    // zu frueh abgebrochen → kein Ergebnis
    expect(ftpTestResult("ftp-ramp", p.slice(0, 500), 250)).toBeNull();
  });
  it("20 min: 95 %; 2 × 8 min: 90 % vom Mittel beider Blöcke", () => {
    expect(ftpTestResult("ftp-20", [...flat(900, 150), ...flat(1200, 280), ...flat(600, 120)], 250)!.ftp).toBe(266);
    const two = [...flat(600, 150), ...flat(480, 300), ...flat(600, 120), ...flat(480, 290), ...flat(300, 120)];
    expect(bestTwoWindows(two, 480)).toEqual([300, 290]);
    expect(ftpTestResult("ftp-2x8", two, 250)).toMatchObject({ basisW: 295, ftp: 266 });
  });
  it("kein Test, zu kurz oder unplausibel → nichts", () => {
    expect(ftpTestResult("sst-3x10", flat(3600, 250), 250)).toBeNull();
    expect(ftpTestResult(undefined, flat(3600, 250), 250)).toBeNull();
    expect(ftpTestResult("ftp-20", flat(1000, 280), 250)).toBeNull();
    expect(ftpTestResult("ftp-20", flat(1300, 600), 250)).toBeNull(); // +128 % → Messfehler
    expect(ftpTestResult("ftp-20", flat(1300, 280), 0)).toMatchObject({ ftp: 266, deltaW: 0, deltaPct: null }); // erste FTP
  });
});

describe("Plan gegen Ist", () => {
  it("Belastungen (≥ 85 % FTP) und Rest getrennt", () => {
    const power = [...flat(10, 100), ...flat(10, 240)];
    const target = [...flat(10, 125), ...flat(10, 250)];
    const r = planVsActual(power, target, 250)!;
    expect(r.work).toMatchObject({ sec: 10, avgPower: 240, avgTarget: 250 });
    expect(r.work!.ratio).toBeCloseTo(0.96);
    expect(r.easy).toMatchObject({ sec: 10, avgPower: 100, avgTarget: 125 });
    expect(planVsActual(flat(5, 200), flat(5, null as unknown as number), 250)).toBeNull();
  });
});

describe("Highlights", () => {
  const hist = [ride("a", 3, { tss: 80, dur: 5400, bests: { 60: 400, 300: 300 } }), ride("b", 10, { tss: 60, bests: { 60: 420, 300: 310 } }), ride("c", 20, { tss: 70 }),
    ride("d", 200, { bests: { 60: 450, 300: 330 } })];
  it("Allzeit-Bestwert, 90-Tage-Bestwert, Umfang und Präzision", () => {
    const r = ride("x", 0, { tss: 95, dur: 6000, bests: { 60: 460, 300: 315 }, compliance: 0.94 });
    const h = rideHighlights(r, [...hist, r]).map((x) => x.text);
    expect(h).toEqual([
      "Neuer Bestwert 1 min: 460 W (+10 W)", "Beste 5 min seit 90 Tagen: 315 W",
      "Meiste Belastung seit 30 Tagen: TSS 95", "Längste Fahrt seit 30 Tagen", "Präzise gefahren: 94 % im Zielkorridor",
    ]);
    const full = rideHighlights(r, [...hist, r]);
    expect(full[0]!.effort).toEqual({ label: "1 min", watts: 460, gain: 10 });
    expect(full[1]!.effort).toEqual({ label: "5 min", watts: 315, gain: 5 });
    expect(full[2]!.effort).toBeUndefined();
  });
  it("Outdoor zählt nicht für Bestwerte; Gleichstand ist kein Bestwert", () => {
    expect(rideHighlights(ride("o", 0, { bests: { 60: 999 }, source: "outdoor" }), hist).some((x) => x.kind === "pr")).toBe(false);
    expect(rideHighlights(ride("y", 0, { bests: { 60: 450.4 } }), hist).some((x) => x.kind === "pr")).toBe(false);
  });
});

describe("Form morgen", () => {
  it("harte Fahrt senkt die Form und hebt die Fitness", () => {
    const hist = Array.from({ length: 30 }, (_, i) => ride(`h${i}`, i + 1, { tss: 50 }));
    const r = ride("x", 0, { tss: 150 });
    const f = formOutlook(r, hist);
    expect(f.tomorrow).toBeLessThan(f.before);
    expect(f.ctlGain).toBeCloseTo(150 / 42, 1);
    expect(f.state).toBe(formState(f.tomorrow));
  });
});
