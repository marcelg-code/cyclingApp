import { describe, expect, it } from "vitest";
import {
  WORKOUT_LIBRARY, classifyRide, createRideRecord, defaultProfile, executionOf, judgeRide, placeholderFtpFix, seededRandom, simulateWorkout, summarizeRide, trainingFocus,
  type RideCategory, type RideRecord, type Workout,
} from "./index";

const FTP = 250, snap = { ftp: FTP, weightKg: 75, maxHr: 190 };
/** Abschnitte [Minuten, % FTP] mit etwas Rauschen */
const ridden = (parts: [number, number][], noise = 12, seed = 7) => {
  const rnd = seededRandom(seed);
  return parts.flatMap(([m, p]) => Array.from({ length: Math.round(m * 60) }, () => Math.max(0, Math.round((FTP * p) / 100 + (rnd() - 0.5) * 2 * noise))));
};
const streams = (power: number[]) => ({ power, hr: power.map(() => 140), cadence: power.map(() => 88), speed: power.map(() => 30), target: power.map(() => null) });
const judge = (power: number[], o: { estimated?: boolean } = {}) => classifyRide(power, summarizeRide(streams(power), snap), FTP, [], o);
const rep = (n: number, ...p: [number, number][]) => Array.from({ length: n }, () => p).flat();

describe("Art der Fahrt aus dem Leistungsverlauf", () => {
  const cases: [string, [number, number][], RideCategory][] = [
    ["30 min Tempo in Stücken zählen zusammen", [[10, 55], ...rep(6, [5, 80], [3, 60]), [8, 50]], "tempo"],
    ["Sweet Spot in kurzen Blöcken", [[10, 55], ...rep(4, [6, 91], [3, 55]), [10, 50]], "sweetspot"],
    ["Schwelle 3 × 8", [[12, 55], ...rep(3, [8, 99], [4, 55]), [10, 50]], "threshold"],
    ["VO2max 5 × 4", [[12, 55], ...rep(5, [4, 112], [4, 50]), [8, 50]], "vo2max"],
    ["30/15 sind VO2max", [[12, 55], ...rep(3, ...rep(13, [0.5, 120], [0.25, 50]), [3, 50]), [8, 50]], "vo2max"],
    ["Sprints mit langen Pausen", [[15, 60], ...rep(8, [0.5, 170], [3.5, 50]), [10, 50]], "anaerobic"],
    ["ruhige Stunde", [[60, 67]], "endurance"],
    ["sehr locker", [[45, 48]], "recovery"],
    ["2 h ruhig mit 12 min Anstieg", [[60, 66], [12, 88], [50, 64]], "endurance"],
    ["2 h Rennen mit zwei Attacken ist kein Sprinttraining", [[40, 72], [15, 84], [1, 140], [15, 85], [1, 145], [20, 80], [28, 68]], "tempo"],
    ["ein harter Anstieg in sonst lockerer Fahrt", [[15, 40], [5, 118], [14, 40], [3, 125], [8, 40]], "mixed"],
  ];
  for (const [name, parts, cat] of cases) it(name, () => { const c = judge(ridden(parts)); expect(c.category, c.reason).toBe(cat); });

  it("hohe 20 min sind kein FTP-Test – der Hinweis auf die FTP kommt woanders", () => {
    expect(judge(ridden([[15, 55], [20, 106], [15, 50]])).category).not.toBe("ftptest");
  });
  it("geschätzte Leistung: Spitzen sind Rechenfehler, keine Sprints oder VO2max", () => {
    const power = ridden([[10, 60], ...rep(40, [0.5, 170], [2.5, 45])]);
    expect(["anaerobic", "vo2max"]).toContain(judge(power).category);
    expect(["endurance", "recovery", "tempo"]).toContain(judge(power, { estimated: true }).category);
  });
  it("Bibliothek ohne Kenntnis des Plans: mindestens 9 von 10 Trainings richtig, nie Erholung als hart", () => {
    const named = ["recovery", "endurance", "tempo-sweetspot", "threshold", "vo2max", "anaerobic"];
    let ok = 0, n = 0;
    for (const w of WORKOUT_LIBRARY) {
      const f = trainingFocus(w);
      if (!w.steps.length || f === "ftptest" || !w.collections?.some((c) => named.includes(c))) continue;
      const c = judge(simulateWorkout(w, { ftp: FTP, maxHr: 190, rand: seededRandom(2) }).power as number[]).category;
      n++; if (c === f || (f === "tempo-sweetspot" && (c === "tempo" || c === "sweetspot"))) ok++;
      if (f === "recovery") expect(c, w.id).toMatch(/recovery|endurance/);
    }
    expect(n).toBeGreaterThan(120);
    expect(ok / n).toBeGreaterThanOrEqual(0.9);
  }, 60_000);
});

describe("Training gefahren: benannte Art zählt, Rennen und eigene Trainings nach Messung", () => {
  const run = (w: Workout) => {
    const s = simulateWorkout(w, { ftp: FTP, maxHr: 190, rand: seededRandom(3) });
    const execution = executionOf(w, FTP, Array.from(s.target, (t, i) => ({ planT: i, target: t })));
    return { c: judgeRide(s.power, summarizeRide(s, snap), FTP, { workout: w, execution }), m: judgeRide(s.power, summarizeRide(s, snap), FTP) };
  };
  const W = (id: string) => WORKOUT_LIBRARY.find((w) => w.id === id)!;
  it("Straßenrennen 2 h ist nicht anaerob", () => {
    const { c, m } = run(W("r-race-road"));
    expect(c).toEqual(m); expect(c.category).not.toBe("anaerobic");
    expect(trainingFocus(W("r-race-road"))).not.toBe("anaerobic");
  });
  it("Trainings mit benannter Art behalten sie", () => { expect(run(W("vo2-4x4")).c.category).toBe("vo2max"); });
});

describe("Fahrten mit dem Startwert der App (200 W)", () => {
  const p = { ...defaultProfile(), ftpHistory: [{ date: "2026-10-01", watts: 262 }, { date: "2026-11-15", watts: 276 }] };
  const r = (o: Partial<RideRecord>) => ({ ...createRideRecord({ id: "x", userId: "u", startedAt: new Date(2026, 9, 20).getTime(), name: "x", snapshot: { ...snap, ftp: 200 }, streams: streams(ridden([[5, 60]])), source: "import" }), ...o });
  it("Import und Outdoor bekommen die FTP zum Fahrtdatum", () => {
    expect(placeholderFtpFix(r({}), p)).toBe(262);
    expect(placeholderFtpFix(r({ source: "outdoor", startedAt: new Date(2026, 5, 1).getTime() }), p)).toBe(262);
  });
  it("nicht bei eigenen Fahrten, echten 200 W oder unbekannter FTP", () => {
    expect(placeholderFtpFix(r({ source: "live" }), p)).toBeNull();
    expect(placeholderFtpFix(r({ snapshot: { ...snap, ftp: 250 } }), p)).toBeNull();
    expect(placeholderFtpFix(r({}), { ...p, ftpHistory: [{ date: "2026-08-01", watts: 200 }, ...p.ftpHistory] })).toBeNull();
    expect(placeholderFtpFix(r({}), { ...p, ftpHistory: [{ date: "2026-08-01", watts: 200, assumed: true }] })).toBeNull();
  });
});
