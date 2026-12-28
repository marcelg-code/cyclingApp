import { describe, expect, it } from "vitest";
import { avgNonZero, bandPath, clock, fitAxis, linePath, niceStep, timeTicks, yAxis } from "../web/charts";

describe("Web-Ansicht: Verlaufs-Diagramme", () => {
  it("runden die y-Achse auf schöne Gitterlinien über dem Maximum", () => {
    expect(niceStep(612)).toBe(250);
    expect(yAxis(612)).toEqual({ min: 0, max: 750, ticks: [0, 250, 500, 750] });
    expect(yAxis(178, 60).max).toBeGreaterThanOrEqual(178);
    expect(yAxis(0).max).toBeGreaterThan(0); // nie leere Skala
  });
  it("setzen Zeitmarken je nach Dauer und schreiben Fahrzeit lesbar", () => {
    expect(timeTicks(3600)).toEqual([900, 1800, 2700]);
    expect(timeTicks(600)).toEqual([300]);
    expect(timeTicks(4 * 3600)).toEqual([3600, 7200, 10800]);
    expect(clock(75)).toBe("1:15");
    expect(clock(3900)).toBe("1:05 h");
  });
  it("Linie mit Lücken, Band aus min/max, Mittel ohne Nullen", () => {
    const id = (v: number) => v;
    expect(linePath([{ t: 0, v: 1 }, { t: 1, v: null }, { t: 2, v: 3 }], id, id)).toBe("M0.0,1.0M2.0,3.0");
    expect(bandPath([{ t: 0, min: 1, max: 2 }, { t: 1, min: 0, max: 4 }], id, id)).toBe("M0.0,2.0L1.0,4.0L1.0,0.0L0.0,1.0Z");
    expect(avgNonZero([0, 100, 0, 200])).toBe(150);
  });
  it("schneidet die y-Achse auf den Wertebereich zu: Kadenz 80–100 statt 0–125, Leistung 120–300", () => {
    const cad = fitAxis(82, 96);
    expect(cad.min).toBeGreaterThanOrEqual(70); expect(cad.min).toBeLessThanOrEqual(82);
    expect(cad.max).toBeGreaterThanOrEqual(96); expect(cad.max).toBeLessThanOrEqual(105);
    const pw = fitAxis(120, 300);
    expect(pw.min).toBeLessThanOrEqual(120); expect(pw.min).toBeGreaterThan(0); expect(pw.max).toBeGreaterThanOrEqual(300);
    // VO2max-Fahrt: Leistung 100–304 W → 50–350 statt 0–400, HF 95–172 → 80–180 statt 50–200
    expect(fitAxis(100, 304)).toMatchObject({ min: 50, max: 350 });
    expect(fitAxis(95, 172)).toMatchObject({ min: 80, max: 180 });
    expect(fitAxis(88, 88).max - fitAxis(88, 88).min).toBeGreaterThanOrEqual(10); // flache Linie bleibt flach
    expect(fitAxis(2, 40).min).toBe(0); // nie unter 0
    for (const a of [cad, pw]) expect(a.ticks[0]).toBe(a.min);
  });
});
