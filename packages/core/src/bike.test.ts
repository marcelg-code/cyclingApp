import { describe, expect, it } from "vitest";
import {
  BIKE_TYPES, activeBike, bikePerformance, bikeSetup, defaultProfile, elevationStats, forces, garage, generateDemoHistory,
  newBike, powerCurve, stepSpeed, type BikeType,
} from "./index";

describe("Fahrmodell", () => {
  const road = bikeSetup(newBike("road", "r"), 75);
  it("Rollwiderstand steigt mit dem Tempo, Luftwiderstand quadratisch", () => {
    const f10 = forces(10 / 3.6, 0, 0, road, 1.2), f40 = forces(40 / 3.6, 0, 0, road, 1.2);
    expect(f40.rolling).toBeGreaterThan(f10.rolling);
    expect(f40.aero / f10.aero).toBeCloseTo(16, 0); // (40/10)²
  });
  it("Traegheit: schwere Laufraeder beschleunigen langsamer, Ausrollen mit Schwung", () => {
    const light = bikeSetup({ ...newBike("road", "a"), wheels: "light" }, 75);
    const heavy = bikeSetup({ ...newBike("road", "b"), wheels: "heavy" }, 75);
    expect(bikePerformance(heavy).accel0to30).toBeGreaterThan(bikePerformance(light).accel0to30);
    const p = bikePerformance(road);
    expect(p.accel0to30).toBeGreaterThan(3); expect(p.accel0to30).toBeLessThan(15);
    expect(p.coast35to20).toBeGreaterThan(150); // ein Rennrad rollt weit
  });
  it("kein Rueckwaertsrollen am Berg, Antriebskraft beim Anfahren begrenzt", () => {
    expect(stepSpeed(0, 0, 0.15, road, 1.2).v).toBe(0);
    const start = stepSpeed(0, 1200, 0, road, 1.2, 0.25);
    expect(start.a).toBeLessThanOrEqual(0.5 * 9.81 * road.massKg / road.massKg + 1e-9);
  });
  it("Radtypen: plausible Tempi, Zeitfahrrad schneller, MTB langsamer", () => {
    const perf = (t: BikeType) => bikePerformance(bikeSetup(newBike(t, t), 75));
    const rows = (Object.keys(BIKE_TYPES) as BikeType[]).map((t) => { const p = perf(t); return `${BIKE_TYPES[t].label.padEnd(20)} 200 W: ${p.flat200.toFixed(1)} km/h · 300 W: ${p.flat300.toFixed(1)} · 7 %/250 W: ${p.climb7.toFixed(1)} · 0→30: ${p.accel0to30.toFixed(1)} s · Ausrollen 35→20: ${Math.round(p.coast35to20)} m`; });
    console.log(rows.join("\n"));
    expect(perf("road").flat200).toBeGreaterThan(28); expect(perf("road").flat200).toBeLessThan(35);
    expect(perf("tt").flat200).toBeGreaterThan(perf("road").flat200);
    expect(perf("mtb").flat200).toBeLessThan(perf("road").flat200);
    expect(perf("road").climb7).toBeGreaterThan(11); expect(perf("road").climb7).toBeLessThan(17);
  });
  it("Leistungskurve: Luftanteil waechst mit dem Tempo", () => {
    const c = powerCurve(road);
    expect(c[0]!.aero / c[0]!.total).toBeLessThan(c[c.length - 1]!.aero / c[c.length - 1]!.total);
  });
});

describe("Garage im Profil", () => {
  it("aeltere Profile bekommen ein Rad mit dem bisherigen Gewicht", () => {
    const p = { ...defaultProfile(), bikeWeightKg: 7.4 };
    expect(garage(p)).toHaveLength(1);
    expect(activeBike(p).weightKg).toBe(7.4);
    const b2 = newBike("gravel", "g");
    expect(activeBike({ ...p, bikes: [newBike("road", "r"), b2], activeBikeId: "g" }).type).toBe("gravel");
  });
});

describe("Hoehenmeter", () => {
  it("Hysterese filtert Rauschen, Steigungskennzahlen", () => {
    const ele = [100, 100.2, 100.1, 100.3, 101, 102, 103, 102.6, 102.9, 101, 100];
    const e = elevationStats(ele, [0, 0, 0, 2, 5, 5, 5, 0, 0, -6, -6])!;
    expect(e.gainM).toBeCloseTo(3, 0);
    expect(e.lossM).toBeCloseTo(3, 0);
    expect(e.climbingSec).toBe(4);
    expect(e.avgClimbGradePct).toBeCloseTo(4.25);
    expect(elevationStats(undefined, undefined)).toBeNull();
  });
  it("Demo-Fahrten haben Strecke, Hoehe und realistisches Tempo", () => {
    const d = generateDemoHistory({ endDate: new Date(2026, 11, 21), days: 21, ftpStart: 240, ftpEnd: 250, maxHr: 188, seed: 3 });
    expect(d.every((r) => r.route && r.streams.ele && r.streams.ele.length === r.streams.power.length)).toBe(true);
    const kehren = d.find((r) => r.route.id === "kehrenberg");
    if (kehren) expect(elevationStats(kehren.streams.ele, kehren.streams.grade)!.gainM).toBeGreaterThan(100);
    const avgKmh = d[0]!.streams.speed.reduce((a, b) => a + b, 0) / d[0]!.streams.speed.length;
    expect(avgKmh).toBeGreaterThan(15); expect(avgKmh).toBeLessThan(40);
  });
});
