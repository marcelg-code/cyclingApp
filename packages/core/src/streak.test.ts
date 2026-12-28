import { describe, expect, it } from "vitest";
import { weekStreakInfo } from "./streak";

// Mittwoch, 23.12.2026, 12:00 Ortszeit
const NOW = new Date(2026, 11, 23, 12).getTime();
const at = (y: number, m: number, d: number, h = 18) => new Date(y, m - 1, d, h).getTime();

describe("Wochen-Streak", () => {
  it("zählt Wochen in Folge; die laufende Woche bricht die Serie nicht", () => {
    const rides = [at(2026, 12, 15), at(2026, 12, 9), at(2026, 12, 3)]; // letzte, vorletzte, drittletzte Woche
    const s = weekStreakInfo(rides, NOW, 4);
    expect(s).toMatchObject({ current: 3, best: 3, thisWeekDone: false, daysLeft: 5 });
    expect(s.weeks.map((w) => w.inStreak)).toEqual([true, true, true, false]);
    expect(s.weeks.at(-1)!.current).toBe(true);
    // heute gefahren -> diese Woche zaehlt mit
    const t = weekStreakInfo([...rides, at(2026, 12, 23, 7)], NOW, 4);
    expect(t).toMatchObject({ current: 4, thisWeekDone: true });
    expect(t.weeks.at(-1)!.days).toEqual([0, 0, 1, 0, 0, 0, 0]);
  });
  it("Lücke beendet die Serie; Rekord bleibt; Tage je Woche Mo–So", () => {
    const rides = [at(2026, 12, 21), at(2026, 12, 21, 7), at(2026, 12, 6), at(2026, 11, 30), at(2026, 11, 24), at(2026, 11, 16)];
    const s = weekStreakInfo(rides, NOW, 6);
    expect(s.current).toBe(1); // nur diese Woche (Mo 21.12.)
    expect(s.best).toBe(3); // Wochen ab 16.11., 23.11., 30.11. (6.12. ist Sonntag) – dann zwei Wochen Pause
    expect(s.weeks.at(-1)!.days).toEqual([2, 0, 0, 0, 0, 0, 0]);
    expect(s.weeks.map((w) => w.active)).toEqual([true, true, true, false, false, true]);
    expect(s.weeks.map((w) => w.inStreak)).toEqual([false, false, false, false, false, true]);
  });
  it("ohne Fahrten: 0, künftige Fahrten zählen nicht", () => {
    expect(weekStreakInfo([], NOW)).toMatchObject({ current: 0, best: 0, thisWeekDone: false });
    expect(weekStreakInfo([at(2026, 12, 25)], NOW).current).toBe(0);
    expect(weekStreakInfo([], NOW).weeks).toHaveLength(12);
  });
});
