import { describe, expect, it } from "vitest";
import { COLLECTIONS, RECOVERY_WORKOUTS, RESEARCH_WORKOUTS, WORKOUT_LIBRARY, dropsForLevel, levelFor, levelStep, levelTitle, workoutInfo, workoutsInCollection } from "./index";

const byId = (id: string) => WORKOUT_LIBRARY.find((w) => w.id === id)!;

describe("Trainingskollektion", () => {
  it("Uebersicht aller Workouts (Dauer, IF, TSS, Chilis)", () => {
    const rows = WORKOUT_LIBRARY.filter((w) => w.steps.length).map((w) => {
      const i = workoutInfo(w);
      return `${"🌶".repeat(i.chillies).padEnd(10)} ${w.name.padEnd(34)} ${String(Math.round(i.durationSec / 60)).padStart(4)} min  IF ${i.intensityFactor.toFixed(2)}  TSS ${String(Math.round(i.tss)).padStart(3)}  [${i.collections.join(", ")}]`;
    });
    console.log(rows.join("\n"));
    expect(rows.length).toBeGreaterThanOrEqual(140);
  });
  it("100 Trainings mit wissenschaftlicher Einordnung, sinnvolle Intensitaeten", () => {
    expect(RESEARCH_WORKOUTS).toHaveLength(100);
    for (const w of RESEARCH_WORKOUTS) {
      expect(w.science, w.id).toBeTruthy();
      const i = workoutInfo(w);
      expect(i.durationSec, w.id).toBeGreaterThanOrEqual(15 * 60);
      expect(i.durationSec, w.id).toBeLessThanOrEqual(4.5 * 3600);
      expect(i.peakPct, w.id).toBeLessThanOrEqual(250);
      expect(i.intensityFactor, w.id).toBeLessThan(1.05);
    }
    // Erholung bleibt locker, VO2max ist hart
    for (const w of workoutsInCollection("recovery", RESEARCH_WORKOUTS)) expect(workoutInfo(w).intensityFactor, w.id).toBeLessThan(0.66);
    for (const w of workoutsInCollection("vo2max", RESEARCH_WORKOUTS)) expect(workoutInfo(w).chillies, w.id).toBeGreaterThanOrEqual(3);
  });
  it("Erholung in jedem Zeitrahmen: mindestens zwei sehr lockere Trainings je Dauer-Kollektion", () => {
    expect(RECOVERY_WORKOUTS.length).toBeGreaterThanOrEqual(8);
    for (const w of RECOVERY_WORKOUTS) {
      const i = workoutInfo(w);
      expect(w.science, w.id).toBeTruthy();
      expect(i.collections, w.id).toContain("recovery");
      expect(i.intensityFactor, w.id).toBeLessThan(0.62);
      expect(i.peakPct, w.id).toBeLessThanOrEqual(75);
      expect(WORKOUT_LIBRARY, w.id).toContain(w);
    }
    for (const d of ["under30", "30-60", "60-90", "90plus"]) {
      const rec = workoutsInCollection("recovery", WORKOUT_LIBRARY).filter((w) => workoutInfo(w).collections.includes(d));
      expect(rec.length, d).toBeGreaterThanOrEqual(2);
      for (const w of rec) expect(workoutInfo(w).intensityFactor, w.id).toBeLessThan(0.66);
    }
  });
  it("eindeutige IDs, jedes Training in mindestens einer Trainingsart und einer Dauer-Kollektion", () => {
    const ids = WORKOUT_LIBRARY.map((w) => w.id);
    expect(new Set(ids).size).toBe(ids.length);
    const typeIds = new Set(COLLECTIONS.filter((c) => !c.auto).map((c) => c.id));
    for (const w of WORKOUT_LIBRARY.filter((x) => x.steps.length)) {
      const cols = workoutInfo(w).collections;
      expect(cols.some((c) => typeIds.has(c)), w.id).toBe(true);
      expect(cols.filter((c) => !typeIds.has(c)), w.id).toHaveLength(1);
      for (const c of w.collections ?? []) expect(typeIds.has(c), `${w.id}: ${c}`).toBe(true);
    }
  });
  it("jede Kollektion hat Trainings; Mehrfachzuordnung", () => {
    for (const c of COLLECTIONS) expect(workoutsInCollection(c.id, WORKOUT_LIBRARY).length, c.id).toBeGreaterThanOrEqual(2);
    expect(workoutInfo(byId("climb-tt-20")).collections).toEqual(expect.arrayContaining(["climb", "threshold"]));
  });
  it("Chilis spiegeln die Anstrengung", () => {
    const c = (id: string) => workoutInfo(byId(id)).chillies;
    expect(c("recovery-30")).toBe(1);
    expect(c("recovery-45")).toBe(1);
    expect(c("z2-60")).toBe(2);
    expect(c("ss-2x15")).toBeGreaterThanOrEqual(3);
    expect(c("thr-2x20")).toBeGreaterThanOrEqual(4);
    expect(c("vo2-5x3")).toBeGreaterThanOrEqual(4);
    expect(c("ftp-20")).toBe(5);
    expect(c("ftp-ramp")).toBe(5);
    expect(c("z2-60")).toBeLessThan(c("thr-2x20"));
    // Dauer allein macht ein Training nicht schwer
    expect(c("r-z2-180")).toBe(2);
    expect(c("r-z2-240")).toBe(3);
    expect(c("r-z2-180")).toBeLessThan(c("ss-2x20"));
    expect(c("r-dur-granfondo")).toBe(4); // lang und hinten hart
  });
  it("Kennzahlen: 1 h bei 100 % = IF 1, TSS 100", () => {
    const i = workoutInfo({ version: 1, id: "x", name: "x", steps: [{ type: "steady", durationSec: 3600, percentFtp: 100 }] });
    expect(i.intensityFactor).toBeCloseTo(1);
    expect(i.tss).toBeCloseTo(100);
    expect(i.collections).toEqual(["30-60"]);
  });
});

describe("Level-System", () => {
  it("am Anfang bringt eine mittlere 1-h-Fahrt (~80 Tropfen) je ein Level", () => {
    for (let ride = 1; ride <= 4; ride++) expect(levelFor(8000 * ride).level, `Fahrt ${ride}`).toBe(ride + 1);
    expect(levelStep(1)).toBe(5000);
  });
  it("spaeter langsamer; nach ~6 Monaten (≈ 750.000 Tropfen) deutlich ueber Level 9", () => {
    expect(levelStep(20)).toBeGreaterThan(levelStep(5) * 4);
    const l = levelFor(750_000).level;
    console.log(`6 Monate ≈ Level ${l}, 1 Jahr ≈ Level ${levelFor(1_500_000).level}, 2 Jahre ≈ Level ${levelFor(3_000_000).level}`);
    expect(l).toBeGreaterThanOrEqual(15);
    expect(l).toBeLessThanOrEqual(25);
  });
  it("Kurve monoton, Titel ab Level 51 mit Zusatz", () => {
    for (let n = 2; n < 60; n++) expect(dropsForLevel(n + 1)).toBeGreaterThan(dropsForLevel(n));
    expect(levelTitle(1)).toBe("Stützradl");
    expect(levelTitle(50)).toBe("Radsport-Olymp");
    expect(levelTitle(52)).toBe("Radsport-Olymp +2");
    const l = levelFor(dropsForLevel(7) + 1000);
    expect(l).toMatchObject({ level: 7, into: 1000 });
  });
});

import { filterWorkouts, WORKOUT_LIBRARY as LIB, workoutInfo as info, workoutDuration as dur } from "./index";
describe("Trainings filtern: Dauer UND Trainingsart", () => {
  const minutes = (w: (typeof LIB)[number]) => dur(w) / 60;
  it("kombiniert Dauer und Art, jedes Ergebnis erfuellt beide", () => {
    const r = filterWorkouts(LIB, { duration: "30-60", type: "vo2max" });
    expect(r.length).toBeGreaterThan(0);
    for (const w of r) {
      expect(minutes(w)).toBeGreaterThanOrEqual(31); expect(minutes(w)).toBeLessThanOrEqual(60);
      expect(info(w).collections).toContain("vo2max");
    }
    // Schnittmenge ist kleiner als jeder Filter allein
    expect(r.length).toBeLessThan(filterWorkouts(LIB, { duration: "30-60" }).length);
    expect(r.length).toBeLessThan(filterWorkouts(LIB, { type: "vo2max" }).length);
  });
  it("'all' bzw. leer = kein Filter; Freie Fahrt nie; nach Dauer sortiert", () => {
    const all = filterWorkouts(LIB, { duration: "all", type: "all" });
    expect(all.length).toBe(LIB.filter((w) => w.steps.length > 0).length);
    expect(filterWorkouts(LIB, {}).length).toBe(all.length);
    for (let i = 1; i < all.length; i++) expect(dur(all[i]!)).toBeGreaterThanOrEqual(dur(all[i - 1]!));
  });
  it("Anstrengung, Suche und eigene Workouts wirken zusaetzlich", () => {
    const hard = filterWorkouts(LIB, { type: "vo2max", chillies: new Set([5]) });
    for (const w of hard) expect(info(w).chillies).toBe(5);
    const q = filterWorkouts(LIB, { duration: "under30", query: "hiit" });
    expect(q.map((w) => w.id)).toContain("vo2-hiit-20");
    const mine = { ...LIB[5]!, id: "custom-x", custom: true };
    expect(filterWorkouts([...LIB, mine], { duration: "mine" }).map((w) => w.id)).toEqual(["custom-x"]);
    // keine Treffer: leere Liste statt Fehler
    expect(filterWorkouts(LIB, { duration: "under30", type: "endurance", query: "gibt es nicht" })).toEqual([]);
  });
});
