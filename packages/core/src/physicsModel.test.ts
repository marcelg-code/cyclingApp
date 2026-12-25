import { describe, expect, it } from "vitest";
import {
  VIRTUAL_ROUTES, advanceVirtual, airDensity, bikeSetup, newBike, powerAt, steadySpeed, stepSpeed, trainerSimParams, wheelPowerSetup,
  type RiderSetup,
} from "./index";

const rider: RiderSetup = { massKg: 85, cda: 0.32, crr: 0.0042, crrV: 0.00008, eta: 0.977, rotatingKg: 1.5, bearings: true };

/** Referenzloesung mit sehr kleinem Zeitschritt. */
function ride(dt: number, P: number, T: number, grade = 0, v0 = 0) {
  let v = v0, d = 0;
  const perSec: number[] = [];
  const steps = Math.round(T / dt), every = Math.round(1 / dt);
  for (let i = 1; i <= steps; i++) {
    const n = stepSpeed(v, P, grade, rider, 1.2, dt).v;
    d += ((v + n) / 2) * dt; v = n;
    if (i % every === 0) perSec.push(v);
  }
  return { v, d, perSec };
}

describe("Fahrphysik – Pruefung gegen Referenz und Grenzfaelle", () => {
  it("Integration: Δt = 0,25 s weicht < 0,3 km/h von der Referenz (Δt = 1 ms) ab – auch beim Anfahren", () => {
    for (const [P, g, v0] of [[400, 0, 0], [300, 0.07, 0], [0, 0, 10], [800, 0, 5], [0, -0.08, 0], [1200, 0, 0]] as const) {
      const a = ride(0.25, P, 20, g, v0), b = ride(0.001, P, 20, g, v0);
      const maxErr = Math.max(...a.perSec.map((x, i) => Math.abs(x - b.perSec[i]!))) * 3.6;
      expect(maxErr, `P=${P} g=${g}`).toBeLessThan(0.3);
      expect(Math.abs(a.d - b.d), `Strecke P=${P} g=${g}`).toBeLessThan(1.5);
    }
  });

  it("Gleichgewicht: lange konstante Leistung endet bei steadySpeed (Leistungsbilanz geschlossen)", () => {
    for (const [P, g] of [[150, 0], [250, 0.07], [350, 0.02], [100, -0.03]] as const) {
      const v = ride(0.25, P, 300, g, 5).v;
      expect(v).toBeCloseTo(steadySpeed(P, g, rider, 1.2), 2);
      // Bilanz: Kurbelleistung = Summe der Widerstandsleistungen
      expect(powerAt(v, g, 0, rider, 1.2).total).toBeCloseTo(P, 0);
    }
  });

  it("Grenzfaelle: kein Rueckwaertsrollen, keine NaN, Tempo begrenzt", () => {
    expect(stepSpeed(0, 0, 0.2, rider, 1.2).v).toBe(0);
    expect(stepSpeed(0, 50, 0.25, rider, 1.2).v).toBe(0); // zu wenig Leistung fuer 25 %
    for (const P of [0, -100, 3000, Number.NaN]) {
      const s = stepSpeed(12, P, -0.15, rider, 1.2);
      expect(Number.isFinite(s.v)).toBe(true);
      expect(s.v).toBeGreaterThanOrEqual(0); expect(s.v).toBeLessThanOrEqual(30);
    }
    // steil bergab rollt das Rad von selbst an
    expect(stepSpeed(0, 0, -0.08, rider, 1.2).v).toBeGreaterThan(0);
    // flach bergab (−0,2 %) reicht nicht gegen den Rollwiderstand: bleibt stehen
    expect(stepSpeed(0, 0, -0.002, rider, 1.2).v).toBe(0);
  });

  it("Ausrollen bergab: Endgeschwindigkeit bei −6 % ohne Treten realistisch (50–65 km/h, Oberlenker)", () => {
    const v = ride(0.25, 0, 240, -0.06, 0).v * 3.6;
    expect(v).toBeGreaterThan(50); expect(v).toBeLessThan(65);
  });

  it("Trainerleistung wird am Hinterrad gemessen: kein zweiter Kettenverlust in der virtuellen Welt", () => {
    const dirty = bikeSetup({ ...newBike("road", "a"), drivetrain: "dirty" }, 75);
    const clean = bikeSetup({ ...newBike("road", "b"), drivetrain: "clean" }, 75);
    expect(wheelPowerSetup(dirty).eta).toBe(1);
    expect(steadySpeed(250, 0, wheelPowerSetup(dirty), 1.2)).toBeCloseTo(steadySpeed(250, 0, wheelPowerSetup(clean), 1.2), 6);
    // draussen (Kurbelleistung) kostet eine schmutzige Kette Tempo
    expect(steadySpeed(250, 0, dirty, 1.2)).toBeLessThan(steadySpeed(250, 0, clean, 1.2));
  });

  it("Luftdichte nimmt mit der Hoehe ab; virtuelle Welt nutzt die Hoehe der Strecke", () => {
    expect(airDensity(20, 0)).toBeGreaterThan(1.19); expect(airDensity(20, 0)).toBeLessThan(1.21);
    expect(airDensity(20, 2000)).toBeLessThan(airDensity(20, 0) * 0.82);
    const base = VIRTUAL_ROUTES[0]!;
    const flatAt = (ele: number) => ({ ...base, profile: { ...base.profile, grade: base.profile.grade.map(() => 0), ele: base.profile.ele.map(() => ele) } });
    let low = { distM: 0, speedMs: 8 }, high = { distM: 0, speedMs: 8 };
    for (let i = 0; i < 200; i++) { low = advanceVirtual(low, 250, 1, flatAt(0), rider); high = advanceVirtual(high, 250, 1, flatAt(2000), rider); }
    expect(high.speedMs).toBeGreaterThan(low.speedMs * 1.04); // duenne Luft: schneller in der Ebene
    expect(low.speedMs).toBeCloseTo(steadySpeed(250, 0, rider, airDensity(20, 0)), 1);
  });

  it("Strecken-Modus: Rollwiderstand und Luftwiderstandsbeiwert fuer den Trainer kommen vom Rad", () => {
    const tt = bikeSetup(newBike("tt", "t"), 75), city = bikeSetup(newBike("city", "c"), 75);
    const a = trainerSimParams(tt), b = trainerSimParams(city);
    expect(Math.abs(a.cw - 1.2 * tt.cda)).toBeLessThanOrEqual(0.005); // FE-C/FTMS: Cw in kg/m = CdA·ρ (Trainer rechnet ½·Cw·v²), Aufloesung 0,01
    // Standardwert der Spezifikation: 0,40 m² bei 1,275 kg/m³ → 0,51 kg/m
    expect(trainerSimParams({ ...tt, cda: 0.4, crrV: 0 }, 1.275).cw).toBe(0.51);
    expect(a.cw).toBeLessThan(b.cw);
    expect(a.crr).toBeLessThan(b.crr);
    // im gueltigen FTMS-Wertebereich (uint8: Crr·10⁴ ≤ 255, Cw·100 ≤ 255)
    for (const p of [a, b, trainerSimParams({ ...rider, crr: 0.05, cda: 9 })]) {
      expect(p.crr * 10000).toBeLessThanOrEqual(255); expect(p.cw * 100).toBeLessThanOrEqual(255);
      expect(p.crr).toBeGreaterThan(0); expect(p.cw).toBeGreaterThan(0);
    }
  });
});
