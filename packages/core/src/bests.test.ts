import { describe, expect, it } from "vitest";
import { countsForBests, bestEffortTrend, bestEffortsAllTime, bestEffortsAsOf, bestEffortsInRange, bestEffortsLastDays, effortWindows, ftpFrom20Min, hasPowerMeter, longEffortWindows, newBike, outdoorBike, defaultProfile, personalStats, relChange, summarizeRide, type RideRecord } from "./index";

const DAY = 86_400_000;
const now = new Date(2026, 11, 21, 12).getTime();
const ride = (id: string, daysAgo: number, p5: number, p20: number | null, weight = 75): RideRecord => ({
  id, userId: "u", startedAt: now - daysAgo * DAY, name: id, snapshot: { ftp: 250, weightKg: weight, maxHr: 190 },
  summary: { bestEfforts: { 300: p5, 1200: p20 } } as unknown as RideRecord["summary"],
  category: "mixed", categoryReason: "", drops: 0, compliance: null, source: "demo",
});
const rides = [ride("a", 10, 300, 260), ride("b", 60, 320, 250), ride("c", 150, 340, 270, 80), ride("d", 400, 360, null)];

describe("Bestwerte", () => {
  it("Fenster 30/90/180 Tage und Allzeit mit Herkunft", () => {
    expect(bestEffortsLastDays(rides, 30, now)[300]).toMatchObject({ watts: 300, rideId: "a" });
    expect(bestEffortsLastDays(rides, 90, now)[300]).toMatchObject({ watts: 320, rideId: "b" });
    const b180 = bestEffortsLastDays(rides, 180, now)[1200]!;
    expect(b180).toMatchObject({ watts: 270, rideId: "c" });
    expect(b180.wkg).toBeCloseTo(270 / 80);
    expect(bestEffortsAllTime(rides)[300]).toMatchObject({ watts: 360, rideId: "d" });
    expect(bestEffortsLastDays(rides, 30, now)[60]).toBeNull();
  });
  it("Vergleich mit Zeitpunkt in der Vergangenheit", () => {
    const at = now - 100 * DAY; // 90-Tage-Fenster davor enthaelt c (50 Tage vor dem Stichtag)
    expect(bestEffortsLastDays(rides, 90, at)[300]).toMatchObject({ rideId: "c" });
    expect(bestEffortsAllTime(rides, at)[300]).toMatchObject({ rideId: "d" });
    expect(bestEffortsInRange(rides, now - 5 * DAY, now)[300]).toBeNull();
  });
  it("Stand an einem Datum: festes 90-Tage-Fenster, unabhaengig von der Auswahl", () => {
    expect(bestEffortsAsOf(rides, now)[300]).toMatchObject({ rideId: "b" });
    expect(bestEffortsAsOf(rides, now - 100 * DAY)).toEqual(bestEffortsLastDays(rides, 90, now - 100 * DAY));
  });
  it("Trend: woechentliche rollierende Bestwerte", () => {
    const t = bestEffortTrend(rides, 300, { end: now, weeks: 30, lookbackDays: 90 });
    expect(t).toHaveLength(30);
    expect(t[t.length - 1]).toMatchObject({ watts: 320, rideId: "b" });
    expect(t[0]!.at).toBe(now - 29 * 7 * DAY);
    expect(t[0]!.watts).toBeNull(); // 203–293 Tage zurueck: keine Fahrt
    expect(t[9]).toMatchObject({ watts: 340, rideId: "c" }); // Stichtag vor 140 Tagen: c liegt 10 Tage davor
  });
  it("nur Indoor-Fahrten zaehlen (Outdoor-Leistung ist geschaetzt bzw. nicht vergleichbar)", () => {
    const out = { ...ride("o", 5, 999, 999), source: "outdoor" as const };
    const imp = { ...ride("z", 6, 330, 280), source: "import" as const };
    expect(bestEffortsLastDays([...rides, out], 30, now)[300]).toMatchObject({ watts: 300, rideId: "a" });
    expect(bestEffortsAllTime([...rides, out])[1200]).toMatchObject({ watts: 270, rideId: "c" });
    expect(bestEffortsLastDays([...rides, imp], 30, now)[300]).toMatchObject({ watts: 330, rideId: "z" }); // Zwift-Import = indoor gemessen
    expect(countsForBests(out)).toBe(false);
    expect(countsForBests(imp)).toBe(true);
  });
  it("Hilfen", () => {
    expect(ftpFrom20Min(280)).toBe(266);
    expect(relChange(110, 100)).toBeCloseTo(0.1);
    expect(relChange(null, 100)).toBeNull();
  });
  it("ab 120 min in 30-min-Schritten, nur wenn so lange gefahren", () => {
    expect(longEffortWindows(7199)).toEqual([]);
    expect(longEffortWindows(7200)).toEqual([7200]);
    expect(longEffortWindows(3 * 3600 + 60)).toEqual([7200, 9000, 10800]);
    const n = 9100, flat = new Array(n).fill(200);
    const s = summarizeRide({ power: flat, hr: flat, cadence: flat, speed: flat, target: flat }, { ftp: 250, weightKg: 75, maxHr: 190 });
    expect(s.bestEfforts[7200]).toBeCloseTo(200);
    expect(s.bestEfforts[9000]).toBeCloseTo(200);
    expect(10800 in s.bestEfforts).toBe(false);
    expect(effortWindows(rides).at(-1)).toBe(5400);
    const long = { ...ride("l", 5, 300, 250), summary: s };
    expect(effortWindows([...rides, long]).slice(-3)).toEqual([5400, 7200, 9000]);
    expect(bestEffortsAllTime([...rides, long])[9000]).toMatchObject({ rideId: "l" });
  });
  it("Outdoor zaehlt nur mit gemessener Leistung und Rad mit Leistungsmesser", () => {
    const pm = { ...newBike("road", "pm"), powerMeter: true }, plain = newBike("gravel", "plain");
    const out = (bike: string | null, powerEstimated: boolean, powerMeter?: boolean) => ({ ...ride("o", 5, 999, 999), source: "outdoor" as const,
      outdoor: { powerEstimated, ...(powerMeter ? { powerMeter } : {}) }, ...(bike ? { bike: { id: bike, name: bike } } : {}) });
    expect(hasPowerMeter(out("pm", false), [pm, plain])).toBe(true);
    expect(hasPowerMeter(out("pm", true), [pm, plain])).toBe(false); // geschaetzt
    expect(hasPowerMeter(out("plain", false), [pm, plain])).toBe(false);
    expect(hasPowerMeter(out(null, false), [pm, plain])).toBe(false);
    expect(hasPowerMeter(out("weg", false, true), [plain])).toBe(true); // Rad geloescht: bleibt
    expect(countsForBests(out("pm", false, true))).toBe(true);
    expect(countsForBests(out("pm", true, true))).toBe(false);
    expect(countsForBests(out("pm", false))).toBe(false);
    expect(bestEffortsAllTime([...rides, out("pm", false, true)])[300]).toMatchObject({ watts: 999 });
    // neue Outdoor-Fahrt: Rad nur, wenn eindeutig
    const p = { ...defaultProfile(), activeBikeId: "plain" };
    expect(outdoorBike({ ...p, bikes: [plain, pm] }, true)?.id).toBe("pm");
    expect(outdoorBike({ ...p, bikes: [plain, pm] }, false)).toBeNull();
    expect(outdoorBike({ ...p, bikes: [plain] }, true)).toBeNull();
    expect(outdoorBike({ ...p, bikes: [plain, pm, { ...pm, id: "pm2" }] }, true)).toBeNull();
    expect(outdoorBike({ ...p, activeBikeId: "pm2", bikes: [plain, pm, { ...pm, id: "pm2" }] }, true)?.id).toBe("pm2");
  });
  it("Bestwerte fuers Handy: Allzeit + Kandidaten der letzten 90 Tage, ohne Demo und ohne W/kg", () => {
    const real = rides.map((r) => ({ ...r, source: "live" as const, summary: { ...r.summary, durationSec: 3600, distanceKm: 30, workKj: 700 } }));
    const b = personalStats(real, {}, now).bests!;
    const p5 = b.find((x) => x.sec === 300)!;
    expect(p5.all).toMatchObject({ w: 360, r: "d" });
    expect(p5.recent.map((x) => [x.r, x.w])).toEqual([["a", 300], ["b", 320]]); // b faellt spaeter heraus, dann gilt a
    expect(JSON.stringify(b)).not.toMatch(/wkg|weight/);
    expect(personalStats(rides, {}, now).bests).toBeUndefined();
  });
});
