import { describe, expect, it } from "vitest";
import {
  WORKOUT_LIBRARY, aggregateRides, classifyRide, detectEfforts, dropsForLevel, funUnit, generateDemoHistory,
  inFunUnit, levelFor, longestRun, nextKmMark, nextMilestone, periodRange, rollingMean, seededRandom, shiftPeriod,
  simulateWorkout, stepAt, summarizeRide, sweatDrops, targetCadenceAt, targetCompliance, totals, trailingAverages,
  workoutSegments, effectiveMaxHr, defaultProfile, type RideCategory, type RideRecord, type RideStreams,
} from "./index";

const snap = { ftp: 250, weightKg: 75, maxHr: 190 };
const constant = (watts: number, sec: number): RideStreams => ({
  power: new Array(sec).fill(watts), hr: new Array(sec).fill(140), cadence: new Array(sec).fill(90),
  speed: new Array(sec).fill(36), target: new Array(sec).fill(null),
});

describe("summarizeRide", () => {
  const s = summarizeRide(constant(250, 3600), snap);
  it("Grundwerte einer Stunde bei FTP", () => {
    expect(s.durationSec).toBe(3600);
    expect(s.workKj).toBeCloseTo(900);
    expect(s.kwh).toBeCloseTo(0.25);
    expect(s.distanceKm).toBeCloseTo(36);
    expect(s.tss).toBeCloseTo(100);
    expect(s.intensityFactor).toBeCloseTo(1);
    expect(s.avgWkg).toBeCloseTo(250 / 75);
  });
  it("Zonen und Bestwerte", () => {
    expect(s.powerZoneSec[3]).toBe(3600);
    expect(s.hrZoneSec[2]).toBe(3600); // 140/190 = 0.74 -> Z3
    expect(s.bestEfforts[1200]).toBeCloseTo(250);
    expect(s.bestEfforts[5400]).toBeNull();
    expect(s.longestAtOrAboveZone[3]).toBe(3600);
    expect(s.longestAtOrAboveZone[4]).toBe(0);
  });
  it("ohne HF null statt 0", () => {
    const r = summarizeRide({ ...constant(100, 60), hr: new Array(60).fill(0) }, snap);
    expect(r.avgHr).toBeNull();
    expect(r.hrZoneSec.every((v) => v === 0)).toBe(true);
  });
  it("leere Fahrt wirft nicht", () => {
    const r = summarizeRide(constant(0, 0), snap);
    expect(r.durationSec).toBe(0);
    expect(r.avgPower).toBe(0);
  });
});

describe("Hilfsfunktionen", () => {
  it("rollingMean", () => expect(rollingMean([2, 4, 6, 8], 2)).toEqual([2, 3, 5, 7]));
  it("trailingAverages markiert unvollstaendige Fenster", () => {
    const r = trailingAverages([100, 200, 300], [2, 5]);
    expect(r[0]).toEqual({ window: 2, value: 250, complete: true });
    expect(r[1]).toEqual({ window: 5, value: 200, complete: false });
  });
  it("longestRun mit Luecke", () => {
    const a = [1, 1, 0, 1, 1, 1, 0, 0, 0, 1];
    expect(longestRun(a.length, (i) => a[i] === 1)).toBe(3);
    expect(longestRun(a.length, (i) => a[i] === 1, 1)).toBe(6);
  });
  it("targetCompliance", () => {
    expect(targetCompliance([200, 200, 260], [200, 205, 200])).toBeCloseTo(2 / 3);
    expect(targetCompliance([200], [null])).toBeNull();
  });
  it("detectEfforts findet Intervalle", () => {
    const p = [...new Array(300).fill(100), ...new Array(180).fill(300), ...new Array(300).fill(100)];
    const e = detectEfforts(p, 250, { lo: 1.06, minSec: 90 });
    expect(e).toHaveLength(1);
    expect(e[0]!.durationSec).toBeGreaterThan(150);
  });
});

describe("Workout-Segmente", () => {
  const w = WORKOUT_LIBRARY.find((x) => x.id === "vo2-5x3")!;
  it("Segmente mit Startzeiten", () => {
    const segs = workoutSegments(w);
    expect(segs).toHaveLength(12);
    expect(segs[1]!.startSec).toBe(600);
  });
  it("stepAt und Zielkadenz", () => {
    const p = stepAt(w, 610)!;
    expect(p.segment.step.label).toBe("Belastung");
    expect(p.remaining).toBe(170);
    expect(p.next?.step.label).toBe("Erholung");
    expect(targetCadenceAt(w, 610)).toBe(100);
    expect(stepAt(w, 1e6)).toBeNull();
  });
});

describe("Klassifizierung der Bibliotheks-Workouts", () => {
  const expected: Record<string, RideCategory> = {
    "recovery-45": "recovery", "z2-60": "endurance", "z2-90": "endurance", "tempo-3x12": "tempo",
    "ss-2x15": "sweetspot", "thr-2x20": "threshold", "vo2-5x3": "vo2max", "anaerobic-8x30": "anaerobic",
  };
  for (const [id, cat] of Object.entries(expected)) {
    it(`${id} -> ${cat}`, () => {
      const w = WORKOUT_LIBRARY.find((x) => x.id === id)!;
      for (const seed of [1, 2, 3]) {
        const s = simulateWorkout(w, { ftp: 250, maxHr: 190, rand: seededRandom(seed) });
        const sum = summarizeRide(s, snap);
        expect(classifyRide(s.power, sum, 250).category, classifyRide(s.power, sum, 250).reason).toBe(cat);
      }
    });
  }
  it("FTP-Test nur, wenn er als Test gefahren wurde", () => {
    const w = WORKOUT_LIBRARY.find((x) => x.id === "ftp-20")!;
    const s = simulateWorkout(w, { ftp: 250, maxHr: 190, rand: seededRandom(5) });
    const sum = summarizeRide(s, snap);
    expect(classifyRide(s.power, sum, 250, w.tags).category).toBe("ftptest");
    expect(classifyRide(s.power, sum, 250).category).toBe("threshold");
  });
});

describe("Zeitraeume", () => {
  it("Woche beginnt montags", () => {
    const r = periodRange("week", new Date(2026, 11, 23)); // Mi
    expect(r.start).toEqual(new Date(2026, 11, 21));
    expect(r.end).toEqual(new Date(2026, 11, 28));
    expect(shiftPeriod(r, -1).start).toEqual(new Date(2026, 11, 14));
  });
  it("Monat und Jahr", () => {
    expect(periodRange("month", new Date(2026, 1, 15)).end).toEqual(new Date(2026, 2, 1));
    expect(shiftPeriod(periodRange("year", new Date(2026, 5, 1)), 1).start).toEqual(new Date(2027, 0, 1));
  });
  it("aggregateRides summiert und verteilt auf Buckets", () => {
    const sum = summarizeRide(constant(200, 3600), snap);
    const mk = (d: Date, cat: RideCategory): RideRecord => ({
      id: String(+d), userId: "u", startedAt: +d, name: "x", snapshot: snap, summary: sum,
      category: cat, categoryReason: "", drops: 10, compliance: null, source: "demo",
    });
    const rides = [mk(new Date(2026, 11, 21, 18), "endurance"), mk(new Date(2026, 11, 23, 18), "endurance"), mk(new Date(2026, 11, 29, 18), "vo2max")];
    const agg = aggregateRides(rides, periodRange("week", new Date(2026, 11, 22)));
    expect(agg.rides).toBe(2);
    expect(agg.durationSec).toBe(7200);
    expect(agg.buckets).toHaveLength(7);
    expect(agg.buckets[0]!.rides).toBe(1);
    expect(agg.buckets[2]!.rides).toBe(1);
    expect(agg.categories.endurance?.rides).toBe(2);
    expect(agg.bestEfforts[60]).toBeCloseTo(200);
    // Outdoor zaehlt fuer Umfang, aber nicht fuer Bestwerte
    const outSum = summarizeRide(constant(400, 3600), snap);
    const withOut = aggregateRides([...rides, { ...mk(new Date(2026, 11, 22, 18), "endurance"), summary: outSum, source: "outdoor" }], periodRange("week", new Date(2026, 11, 22)));
    expect(withOut.rides).toBe(3);
    expect(withOut.bestEfforts[60]).toBeCloseTo(200);
    const year = aggregateRides(rides, periodRange("year", new Date(2026, 0, 1)));
    expect(year.buckets).toHaveLength(12);
    expect(year.buckets[11]!.rides).toBe(3);
    expect(totals(rides).drops).toBe(30);
  });
});

describe("Gamification", () => {
  it("Schweisstropfen", () => {
    const s = summarizeRide(constant(250, 3600), snap); // 900 kJ, 60 min, 100 TSS, 60 min Z4
    expect(sweatDrops(s)).toBe(100 * (45 + 20 + 50));
  });
  it("Level-Kurve", () => {
    expect(levelFor(0).level).toBe(1);
    expect(levelFor(dropsForLevel(2)).level).toBe(2);
    expect(levelFor(dropsForLevel(3) - 1).level).toBe(2);
    const l = levelFor(8000); // Level 2: 5000..11000
    expect(l.level).toBe(2);
    expect(l.into).toBe(3000);
    expect(l.span).toBe(6000);
    expect(l.toNext).toBe(3000);
  });
  it("Spass-Einheiten", () => {
    expect(inFunUnit(funUnit("brezn"), 440)).toBeCloseTo(2);
    expect(inFunUnit(funUnit("phone"), 3600 * 0.15)).toBeCloseTo(10); // 0,15 kWh
    expect(funUnit("gibtsnicht").id).toBe("brezn");
  });
  it("Meilensteine", () => {
    const m = nextMilestone(20.5);
    expect(m.name).toBe("Halbmarathon");
    expect(m.remainingM).toBeCloseTo(600);
    expect(nextMilestone(230).atKm).toBe(250);
    const k = nextKmMark(12.66);
    expect(k.atKm).toBe(13);
    expect(k.remainingM).toBeCloseTo(340);
    expect(nextKmMark(13).atKm).toBe(14);
  });
  it("max. HF aus Geburtsjahr", () => {
    expect(effectiveMaxHr({ ...defaultProfile(), birthYear: 1996 }, 2026)).toBe(187);
    expect(effectiveMaxHr({ ...defaultProfile(), maxHr: 200 })).toBe(200);
  });
});

describe("Demo-Historie", () => {
  it("ist deterministisch und plausibel", () => {
    const o = { endDate: new Date(2026, 11, 21), days: 182, ftpStart: 220, ftpEnd: 250, maxHr: 188, seed: 7 };
    const a = generateDemoHistory(o);
    const b = generateDemoHistory(o);
    expect(a.length).toBe(b.length);
    expect(a[3]!.streams.power.slice(0, 50)).toEqual(b[3]!.streams.power.slice(0, 50));
    expect(a.length).toBeGreaterThan(70);
    expect(a.length).toBeLessThan(140);
    expect(a.every((r) => r.startedAt < +o.endDate)).toBe(true);
    expect(a[a.length - 1]!.ftp).toBeGreaterThan(a[0]!.ftp);
  });
});
