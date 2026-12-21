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
    expect(formState(20)).toBe("fresh");
    expect(formState(0)).toBe("optimal");
    expect(formState(-20)).toBe("tired");
    expect(formState(-40)).toBe("overreached");
  });
});
