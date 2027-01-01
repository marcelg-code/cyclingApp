import { describe, expect, it } from "vitest";
import type { RideRecord } from "./aggregate";
import { personalStats } from "./personalStats";
import { pmcSeries } from "./pmc";
import { addDays, mondayOf, pmcFromDays, weekSummary } from "./statsSeries";

const at = (y: number, m: number, d: number, h = 10) => new Date(y, m - 1, d, h).getTime();
const ride = (id: string, t: number, tss: number, zones?: number[], source = "live") => ({
  id, startedAt: t, name: id, source, category: "endurance", drops: 100,
  snapshot: { ftp: 250, weightKg: 75 },
  summary: { durationSec: zones ? zones.reduce((a, b) => a + b, 0) : 3600, distanceKm: 30, workKj: 700, tss, powerZoneSec: zones },
}) as unknown as RideRecord;

describe("Datums-Helfer", () => {
  it("addDays ueber Monats-/Jahresgrenze und Sommerzeit", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-29", -1)).toBe("2026-03-28");
    expect(addDays("2026-10-25", 1)).toBe("2026-10-26");
  });
  it("mondayOf liefert den Montag der Woche", () => {
    expect(mondayOf("2026-12-25")).toBe("2026-12-21"); // Freitag
    expect(mondayOf("2026-12-21")).toBe("2026-12-21");
    expect(mondayOf("2026-12-27")).toBe("2026-12-21"); // Sonntag
  });
});

describe("Fitness/Ermuedung aus Tagessummen (Web-Ansicht)", () => {
  const rides = [
    ride("a", at(2026, 9, 1), 80), ride("b", at(2026, 10, 3), 120), ride("c", at(2026, 12, 20), 60),
    ride("d", at(2026, 12, 20, 18), 40), ride("e", at(2026, 12, 23), 150, undefined, "outdoor"),
  ];
  it("gleiche Werte wie pmcSeries der App", () => {
    const { days } = personalStats(rides, {});
    const web = pmcFromDays(days, 60, "2026-12-25");
    const app = pmcSeries(rides, 60, at(2026, 12, 25, 12));
    expect(web).toHaveLength(60);
    expect(web[59]!.d).toBe("2026-12-25");
    web.forEach((p, i) => {
      expect(p.tss).toBeCloseTo(app[i]!.tss, 6);
      expect(p.ctl).toBeCloseTo(app[i]!.ctl, 6);
      expect(p.atl).toBeCloseTo(app[i]!.atl, 6);
      expect(p.tsb).toBeCloseTo(app[i]!.tsb, 6);
    });
  });
  it("Tage ohne TSS (alte Statistik) zaehlen als 0", () => {
    expect(pmcFromDays([{ d: "2026-12-20", k: "i", n: 1, sec: 3600, km: 30, hm: 0, kj: 700 }], 3, "2026-12-22").every((p) => p.ctl === 0)).toBe(true);
  });
});

describe("Wochenuebersicht", () => {
  const z = (a: number) => [a, a * 2, a * 3, 0, 0, 0, 0];
  const rides = [
    ride("mo", at(2026, 12, 21), 50, z(300)),
    ride("mi1", at(2026, 12, 23), 40, z(200)),
    ride("mi2", at(2026, 12, 23, 18), 30, undefined, "outdoor"),
    ride("alt", at(2026, 12, 20), 99, z(999)),
  ];
  it("Mo–So mit Zeit und Zonen, Summe, Ruhetage", () => {
    const { days } = personalStats(rides, {});
    const w = weekSummary(days, "2026-12-25");
    expect(w.from).toBe("2026-12-21");
    expect(w.days.map((d) => d.d)).toEqual(["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"]);
    expect(w.days[0]!.sec).toBe(1800);
    expect(w.days[0]!.z).toEqual([300, 600, 900, 0, 0, 0, 0]);
    expect(w.days[2]!.sec).toBe(1200 + 3600); // Outdoor ohne Zonen zaehlt bei der Zeit
    expect(w.days[2]!.z).toEqual([200, 400, 600, 0, 0, 0, 0]);
    expect(w.days[1]!.sec).toBe(0);
    expect(w.sec).toBe(6600);
    expect(w.tss).toBe(120);
    expect(w.z).toEqual([500, 1000, 1500, 0, 0, 0, 0]);
    expect(w.days.map((d) => d.future)).toEqual([false, false, false, false, false, true, true]);
  });
});

describe("HF-Zonen je Woche", () => {
  const withHr = (id: string, t: number, hz: number[]) => { const r = ride(id, t, 50, [600, 600, 600, 0, 0, 0, 0]); r.summary.hrZoneSec = hz; return r; };
  const now = at(2026, 12, 25);
  const rides = [withHr("a", at(2026, 12, 21), [100, 200.4, 300, 0, 0]), withHr("b", at(2026, 12, 23), [0, 100, 0, 50, 10]), withHr("uralt", at(2025, 11, 1), [9, 9, 9, 9, 9])];
  it("nur mit Freigabe, nur die letzten 53 Wochen, Summe der Woche", () => {
    expect(JSON.stringify(personalStats(rides, {}, now))).not.toContain('"hz"');
    const { days } = personalStats(rides, {}, now, null, { hr: true });
    expect(days.filter((d) => d.hz).map((d) => d.d)).toEqual(["2026-12-23", "2026-12-21"]);
    expect(weekSummary(days, "2026-12-25").hz).toEqual([100, 300, 300, 50, 10]);
    expect(weekSummary(days, "2026-12-25", -1).hz).toEqual([0, 0, 0, 0, 0]);
  });
});

describe("Statistik v2", () => {
  it("Tages-TSS und Zonen, Wochenziel aus dem Profil", () => {
    const s = personalStats([ride("a", at(2026, 12, 21), 50.4, [10.4, 20, 30, 0, 0, 0, 0]), ride("o", at(2026, 12, 21, 18), 20, undefined, "outdoor")],
      { weeklyGoal: { metric: "hours", value: 5 } });
    expect(s.v).toBe(5);
    expect(s.goal).toEqual({ metric: "hours", value: 5 });
    expect(s.days.find((d) => d.k === "i")).toMatchObject({ tss: 50, z: [10, 20, 30, 0, 0, 0, 0] });
    expect(s.days.find((d) => d.k === "o")).toMatchObject({ tss: 20 });
    expect(s.days.find((d) => d.k === "o")!.z).toBeUndefined();
    expect(personalStats([], {}).goal).toBeUndefined();
  });
});
