import { describe, expect, it } from "vitest";
import {
  WORKOUT_LIBRARY, blockValues, compareTotals, compareVerdict, decoupling, driftLevel, efficiencyTrend, fatigueBests, fatigueTable, heartToday, heartTodayText, hrReserve,
  type RideRecord,
} from "./index";

const DAY = 86_400_000, NOW = new Date(2026, 5, 15, 12).getTime();
const fill = (n: number, v: number | ((i: number) => number)) => Array.from({ length: n }, (_, i) => (typeof v === "number" ? v : v(i)));
const ride = (id: string, daysAgo: number, np: number, avgHr: number | null, o: Partial<RideRecord> = {}): RideRecord => ({
  id, userId: "u", startedAt: NOW - daysAgo * DAY, name: id, snapshot: { ftp: 250, weightKg: 75, maxHr: 190 }, category: "endurance", categoryReason: "", drops: 0, compliance: null, source: "live",
  summary: { durationSec: 3600, np, avgHr, intensityFactor: np / 250, bestEfforts: {} } as unknown as RideRecord["summary"], ...o,
});

describe("Puls-Auswertung", () => {
  it("Entkopplung: gleiche Watt, steigender Puls", () => {
    const n = 5400;
    expect(decoupling(fill(n, 165), fill(n, 135), 250)!.pct).toBeCloseTo(0);
    const d = decoupling(fill(n, 165), fill(n, (i) => 130 + (i / n) * 24), 250)!;
    expect(d.pct).toBeGreaterThan(5); expect(driftLevel(d.pct)).toBe("moderate");
    expect(d.minutes).toBe(80);
  });
  it("keine Aussage bei Intervallen, zu kurzer Fahrt oder ohne Puls", () => {
    expect(decoupling(fill(5400, (i) => (i % 1200 < 600 ? 270 : 110)), fill(5400, 140), 250)).toBeNull();
    expect(decoupling(fill(1800, 165), fill(1800, 135), 250)).toBeNull();
    expect(decoupling(fill(5400, 165), fill(5400, 0), 250)).toBeNull();
  });
  it("Tagesform gegen vergleichbare Fahrten", () => {
    const base = [ride("a", 3, 170, 136), ride("b", 8, 168, 135), ride("c", 12, 172, 137)];
    const h = heartToday(ride("x", 0, 170, 150), base)!;
    expect(h.compared).toBe(3); expect(h.pct).toBeLessThan(-6); expect(heartTodayText(h)).toMatch(/deutlich höher/);
    expect(heartToday(ride("x", 0, 170, 136), base)!.pct).toBeCloseTo(0, 0);
    expect(heartToday(ride("x", 0, 245, 170), base)).toBeNull(); // andere Intensität
    expect(heartToday(ride("x", 0, 170, null), base)).toBeNull();
  });
  it("Effizienz-Verlauf und Herzfrequenzreserve", () => {
    const t = efficiencyTrend(Array.from({ length: 9 }, (_, i) => ride(`e${i}`, 90 - i * 10, 170, 140 - i)), NOW);
    expect(t.points).toHaveLength(9); expect(t.pct!).toBeGreaterThan(3);
    expect(efficiencyTrend([ride("a", 1, 170, 140)], NOW).pct).toBeNull();
    expect(hrReserve(125, 50, 200)).toBeCloseTo(0.5);
    expect(hrReserve(125, undefined, 200)).toBeNull();
  });
});

describe("Leistung in Ermüdung", () => {
  it("beste 5 min erst nach der Vorbelastung", () => {
    // 1 h 200 W (720 kJ), 5 min 320 W, dann 200 W, nach ~1.100 kJ 5 min 280 W
    const p = [...fill(3600, 200), ...fill(300, 320), ...fill(1500, 200), ...fill(300, 280), ...fill(600, 200)];
    const f = fatigueBests(p)!;
    expect(f[1000]![300]).toBe(280);
    expect(f[1500]).toBeUndefined();
    expect(fatigueBests(fill(1800, 200))).toBeUndefined();
    const r = ride("f", 2, 200, 140, { fatigue: f }); r.summary.bestEfforts = { 60: 320, 300: 320, 1200: 230 };
    const row = fatigueTable([r], NOW).find((x) => x.window === 300)!;
    expect(row.after[1000]!.loss).toBeCloseTo(12.5);
    expect(fatigueTable([{ ...r, source: "outdoor" }], NOW)[0]!.fresh).toBeNull();
  });
});

describe("Vergleich gleicher Trainings", () => {
  it("versetzter Start: Werte aus dem verschobenen Abschnitt", () => {
    const power = [...fill(60, 100), ...fill(300, 250)], s = { power, hr: fill(360, 150), cadence: fill(360, 90) };
    expect(blockValues(s, { from: 0, to: 300 }, 60)!.watts).toBe(250);
    expect(blockValues(s, { from: 0, to: 300 }, -120)).toBeNull(); // Anfang fehlt
  });
  it("Urteil: Einzahl bei einem Schlag", () => {
    const v = (watts: number, hr: number) => ({ watts, hr, cadence: null, ef: watts / hr });
    expect(compareVerdict(v(205, 160), v(216, 159))).toBe("11 W mehr bei 1 Schlag weniger – klarer Fortschritt.");
  });
  it("Mittelwerte je Block und Urteil mit Leistung, Puls und Trittfrequenz", () => {
    const blocks = [{ label: "Block 1", from: 720, to: 1920, pct: 98 }, { label: "Block 2", from: 2220, to: 3420, pct: 98 }], n = 3900;
    const row = (p: number, h: number, c: number, len = n) => blocks.map((b) => blockValues({ power: fill(len, p), hr: fill(len, h), cadence: fill(len, c) }, b));
    const [a, b] = compareTotals(blocks, [row(240, 165, 85), row(240, 158, 92)]);
    expect(b).toMatchObject({ watts: 240, hr: 158, cadence: 92 });
    expect(compareVerdict(a!, b!)).toMatch(/Gleiche Leistung bei 7 Schlägen weniger – du bist fitter geworden\. Trittfrequenz 7 rpm höher/);
    const [x, y] = compareTotals(blocks, [row(240, 165, 85), row(252, 165, 85)]);
    expect(compareVerdict(x!, y!)).toMatch(/12 W mehr bei gleichem Puls – klarer Fortschritt/);
    // abgebrochen: nur gemeinsame Blöcke
    expect(row(240, 165, 85, 2000)[1]).toBeNull();
    const [, short] = compareTotals(blocks, [row(240, 165, 85), row(250, 0, 85, blocks[0]!.to)]);
    expect(short).toMatchObject({ watts: 250, hr: null, ef: null });
  });
});
