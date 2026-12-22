import { describe, expect, it } from "vitest";
import { SCENERY_LABEL, VIRTUAL_ROUTES, advanceVirtual, lapTimeEstimate, routeAt, steadySpeed, type RiderSetup } from "./index";

const rider: RiderSetup = { massKg: 85, cda: 0.32, crr: 0.004, eta: 0.977 };

describe("Virtuelle Strecken", () => {
  it("Uebersicht: Laenge, Hoehenmeter, Anstiege, Rundenzeit bei 200 W", () => {
    for (const r of VIRTUAL_ROUTES) {
      const t = lapTimeEstimate(r, 200, rider);
      console.log(`${r.name}: ${(r.lengthM / 1000).toFixed(1)} km, ↑ ${Math.round(r.profile.gain)} Hm, ${r.climbs.length} Anstiege, ${Math.round(t / 60)} min bei 200 W, POIs: ${r.pois.map((p) => p.name).join(", ")}`);
      expect(r.lengthM).toBeGreaterThan(3000);
      // Rundkurs: Hoehe am Ende ≈ Anfang
      expect(Math.abs(r.profile.ele[r.profile.ele.length - 1]! - r.profile.ele[0]!)).toBeLessThan(3);
      expect(r.curve.length).toBe(r.profile.dist.length);
      // Laenge/Hoehenmeter aus den Abschnitten passen zum gebauten Profil
      expect(Math.abs(r.lengthM - r.profile.totalDist)).toBeLessThan(2);
      expect(Math.abs(r.gainM - r.profile.gain)).toBeLessThan(Math.max(10, r.gainM * 0.1));
    }
    expect(VIRTUAL_ROUTES.find((r) => r.id === "kehrenberg")!.climbs.some((c) => c.gainM > 350)).toBe(true);
  });
  it("Sechs Welten, Kurse von kurz bis lang mit verschiedenen Profilen", () => {
    const sceneries = VIRTUAL_ROUTES.map((r) => r.scenery);
    expect(new Set(sceneries).size).toBe(6);
    for (const s of sceneries) expect(SCENERY_LABEL[s]).toBeTruthy();
    // jede Welt hat mindestens zwei Strecken; Laengen von unter 5 km bis ueber 50 km
    for (const s of Object.keys(SCENERY_LABEL)) expect(sceneries.filter((x) => x === s).length).toBeGreaterThanOrEqual(2);
    const km = VIRTUAL_ROUTES.map((r) => r.lengthM / 1000);
    expect(Math.min(...km)).toBeLessThan(5);
    expect(Math.max(...km)).toBeGreaterThan(50);
    // Profile: flach (< 5 Hm/km) bis bergig (> 25 Hm/km)
    const perKm = VIRTUAL_ROUTES.map((r) => r.profile.gain / (r.lengthM / 1000));
    expect(perKm.some((v) => v < 5)).toBe(true);
    expect(perKm.some((v) => v > 25)).toBe(true);
    const byId = (id: string) => VIRTUAL_ROUTES.find((r) => r.id === id)!;
    // Kueste: Anstieg zum Leuchtturm; Canyon: langer Pass; Stadt: flach mit vielen engen Ecken
    expect(byId("kuestenstrasse").climbs.some((c) => c.gainM >= 80)).toBe(true);
    expect(byId("canyonpass").climbs.some((c) => c.gainM >= 200)).toBe(true);
    const city = byId("neonstadt");
    expect(city.profile.gain).toBeLessThan(60);
    expect(city.curve.filter((c) => Math.abs(c) >= 15).length).toBeGreaterThanOrEqual(10);
    expect(new Set(VIRTUAL_ROUTES.map((r) => r.id)).size).toBe(VIRTUAL_ROUTES.length);
  });
  it("Physik: konstante Leistung in der Ebene → Gleichgewichtstempo", () => {
    const flat = { ...VIRTUAL_ROUTES[0]!, profile: { ...VIRTUAL_ROUTES[0]!.profile, grade: VIRTUAL_ROUTES[0]!.profile.grade.map(() => 0) } };
    let s = { distM: 0, speedMs: 0 };
    for (let i = 0; i < 120; i++) s = advanceVirtual(s, 220, 1, flat, rider, 1.2);
    expect(s.speedMs).toBeCloseTo(steadySpeed(220, 0, rider, 1.2), 1);
    // Aufhoeren zu treten: rollt aus, aber nicht rueckwaerts
    for (let i = 0; i < 300; i++) s = advanceVirtual(s, 0, 1, flat, rider, 1.2);
    expect(s.speedMs).toBeLessThan(3);
    expect(s.speedMs).toBeGreaterThanOrEqual(0);
  });
  it("Rundkurs: Distanz ueber eine Runde hinaus wird umgebrochen", () => {
    const r = VIRTUAL_ROUTES[1]!;
    expect(routeAt(r, r.profile.ele, r.lengthM + 50)).toBeCloseTo(routeAt(r, r.profile.ele, 50), 3);
  });
});

import { gateDistance, routeOutline } from "./virtualRoutes";
describe("Mini-Karte und Tore", () => {
  it("Umriss im Einheitsquadrat, Rundkurs schliesst, Position je Distanz", () => {
    for (const r of VIRTUAL_ROUTES) {
      const o = routeOutline(r);
      expect(o.pts.length).toBeGreaterThan(20);
      expect(o.pts.length).toBeLessThanOrEqual(242);
      for (const [x, y] of o.pts) { expect(x).toBeGreaterThanOrEqual(-1e-9); expect(x).toBeLessThanOrEqual(1 + 1e-9); expect(y).toBeGreaterThanOrEqual(-1e-9); expect(y).toBeLessThanOrEqual(1 + 1e-9); }
      const [sx, sy] = o.at(0), [ex, ey] = o.at(r.lengthM - 1);
      expect(Math.hypot(sx - ex, sy - ey)).toBeLessThan(0.08); // Runde endet nahe am Start
      expect(o.at(r.lengthM + 100)).toEqual(o.at(100)); // zweite Runde
    }
  });
  it("Tor: voraus nach Tempo × Restzeit, bei 0 s genau am Fahrer", () => {
    expect(gateDistance(1000, 10, 30)).toBe(1300);
    expect(gateDistance(1000, 10, 0)).toBe(1000);
    expect(gateDistance(1000, -1, 5)).toBe(1000);
  });
});
