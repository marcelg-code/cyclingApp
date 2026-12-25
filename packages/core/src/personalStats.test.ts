import { describe, expect, it } from "vitest";
import type { RideRecord } from "./aggregate";
import { levelFor } from "./gamification";
import { personalStats, sumStats } from "./personalStats";

const at = (y: number, m: number, d: number, h = 10) => new Date(y, m - 1, d, h).getTime();
const ride = (id: string, t: number, o: Partial<RideRecord> & { km?: number; hm?: number; kj?: number; sec?: number } = {}) => ({
  id, startedAt: t, name: id, source: "live", category: "endurance", drops: 500,
  snapshot: { ftp: 250, weightKg: 75 },
  summary: { durationSec: o.sec ?? 3600, distanceKm: o.km ?? 30, workKj: o.kj ?? 700, elevation: { gainM: o.hm ?? 200 }, avgHr: 140 },
  ...o,
}) as unknown as RideRecord;

describe("Persoenliche Statistik (Web-Ansicht)", () => {
  const rides = [
    ride("a", at(2026, 12, 20), {}),
    ride("b", at(2026, 12, 20, 18), { km: 10.04, hm: 50, kj: 300, sec: 1800 }),
    ride("c", at(2026, 12, 21), { source: "outdoor", km: 80, hm: 1200, kj: 2000, sec: 10800 }),
    ride("d", at(2026, 9, 1), { source: "import", external: { kind: "zwift", id: "1" } } as Partial<RideRecord>),
    ride("demo", at(2026, 12, 22), { source: "demo" }),
    ride("sim", at(2026, 12, 22), { simulated: true } as Partial<RideRecord>),
  ];
  it("Tagessummen je Indoor/Outdoor, ohne Demo/Simulator, neueste zuerst; Importe zaehlen als Indoor", () => {
    const s = personalStats(rides, { funUnit: "brezn", mountain: "zugspitze" });
    expect(s.days).toEqual([
      { d: "2026-12-21", k: "o", n: 1, sec: 10800, km: 80, hm: 1200, kj: 2000, tss: 0 },
      { d: "2026-12-20", k: "i", n: 2, sec: 5400, km: 40, hm: 250, kj: 1000, tss: 0 },
      { d: "2026-09-01", k: "i", n: 1, sec: 3600, km: 30, hm: 200, kj: 700, tss: 0 },
    ]);
    expect(JSON.stringify(s)).not.toMatch(/weight|ftp|"avgHr"|"hr"|"lat"|"lon"|"id"|startedAt/i);
    expect(Object.keys(s.days[0]!).sort()).toEqual(["d", "hm", "k", "kj", "km", "n", "sec", "tss"]);
  });
  it("Level wie in der App, Einheiten und Berg aus dem Profil", () => {
    const s = personalStats(rides, { funUnit: "pizza", funUnit2: "kettle", mountain: "everest" });
    expect(s.level).toBe(levelFor(6 * 500).level);
    expect(s.fun.map((u) => u.plural)).toEqual(["Pizzastücke", "Wasserkocher"]);
    expect(s.mountain).toEqual({ name: "Mount Everest", heightM: 8849, icon: "🗻" });
    expect(personalStats(rides, { funUnit: "brezn", funUnit2: "brezn" }).fun).toHaveLength(1);
    expect(personalStats([], {}).fun[0]!.plural).toBe("Brezn"); // Standard
  });
  it("Summen je Zeitraum und Art", () => {
    const { days } = personalStats(rides, {});
    expect(sumStats(days, null)).toEqual({ n: 4, sec: 19800, km: 150, hm: 1650, kj: 3700 });
    expect(sumStats(days, "2026-12-15", "i")).toMatchObject({ n: 2, km: 40 });
    expect(sumStats(days, "2026-12-15", "o")).toMatchObject({ n: 1, hm: 1200 });
    expect(sumStats(days, "2026-12-22").n).toBe(0);
  });
});
