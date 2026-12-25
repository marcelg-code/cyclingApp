import { describe, expect, it } from "vitest";
import { formState, pmcSeries, type RideRecord } from "./index";

const DAY = 86_400_000;
const end = new Date(2026, 11, 21, 20).getTime();
const ride = (daysAgo: number, tss: number) => ({ startedAt: end - daysAgo * DAY, summary: { tss } }) as unknown as RideRecord;

describe("Fitness & Form (PMC)", () => {
  it("konstant 100 TSS/Tag → CTL und ATL naehern sich 100, TSB → 0", () => {
    const rides = Array.from({ length: 300 }, (_, i) => ride(i, 100));
    const s = pmcSeries(rides, 30, end);
    expect(s).toHaveLength(30);
    const last = s[s.length - 1]!;
    expect(last.atl).toBeGreaterThan(99);
    expect(last.ctl).toBeGreaterThan(90);
    expect(Math.abs(last.tsb)).toBeLessThan(10);
  });
  it("Belastungsblock nach Pause → ATL steigt schneller als CTL, Form wird negativ; danach Erholung", () => {
    const rides = Array.from({ length: 10 }, (_, i) => ride(12 + i, 150));
    const s = pmcSeries(rides, 30, end);
    const peak = s.reduce((a, p) => (p.atl > a.atl ? p : a));
    expect(peak.atl).toBeGreaterThan(peak.ctl);
    expect(Math.min(...s.map((p) => p.tsb))).toBeLessThan(-30);
    expect(s[s.length - 1]!.tsb).toBeGreaterThan(Math.min(...s.map((p) => p.tsb))); // erholt sich
  });
  it("Einordnung der Form", () => {
    expect(formState(30)).toBe("transition");
    expect(formState(20)).toBe("fresh");
    expect(formState(0)).toBe("neutral");
    expect(formState(-20)).toBe("optimal");
    expect(formState(-40)).toBe("overreached");
  });
});

describe("Anzeige mit einer Nachkommastelle", () => {
  it("Fitness/Ermuedung und Form: Zehntel, echtes Minus, kein −0", async () => {
    const { fmtPmc, fmtForm, roundPmc } = await import("./pmc");
    expect(fmtPmc(45.26)).toBe("45,3");
    expect(fmtPmc(7)).toBe("7,0");
    expect(fmtForm(3.44)).toBe("+3,4");
    expect(fmtForm(-12)).toBe("−12,0");
    expect(fmtForm(-0.04)).toBe("0,0");
    expect(Object.is(roundPmc(-0.04), -0)).toBe(false);
  });
  it("Wochenziel: eine Nachkommastelle, ganze Zahlen ohne ,0", async () => {
    const { weeklyGoalLabel, roundGoal } = await import("./achievements");
    expect(roundGoal(7.46)).toBe(7.5);
    expect(weeklyGoalLabel({ metric: "hours", value: 7.5 })).toBe("7,5 h");
    expect(weeklyGoalLabel({ metric: "hours", value: 8 })).toBe("8 h");
    expect(weeklyGoalLabel({ metric: "km", value: 152.25 })).toBe("152,3 km");
    expect(weeklyGoalLabel({ metric: "tss", value: 1200 })).toBe("1.200 TSS");
  });
});
