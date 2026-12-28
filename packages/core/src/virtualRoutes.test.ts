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

import { closeGeometry, legsEnd, type Leg } from "./virtualRoutes";
describe("Geschlossene Runden (Karte = Welt)", () => {
  it("jede eingebaute Strecke endet am Start, mit genau einer Umdrehung", () => {
    for (const r of VIRTUAL_ROUTES) {
      const p = r.profile, n = p.lat.length;
      const k = Math.cos((p.lat[0]! * Math.PI) / 180) * 111320;
      const gap = Math.hypot((p.lon[n - 1]! - p.lon[0]!) * k, (p.lat[n - 1]! - p.lat[0]!) * 111320);
      expect(gap, r.id).toBeLessThan(50); // vorher bis zu 27 km
      const turn = r.curve.reduce((a, b) => a + b, 0);
      expect(Math.abs(Math.abs(turn) - 360), r.id).toBeLessThan(5);
    }
  });
  it("Laenge, Steigungen und Kehren bleiben erhalten, die Korrektur ist sanft", () => {
    const legs: Leg[] = [
      { len: 1500, grade: 0.01, turn: 0 },
      ...Array.from({ length: 6 }, (_, i): Leg[] => [{ len: 1000, grade: 0.07, turn: 0 }, { len: 50, grade: 0.05, turn: i % 2 ? -150 : 150 }]).flat(),
      { len: 4000, grade: -0.05, turn: 30 }, { len: 2500, grade: 0.0, turn: 40 },
    ];
    const closed = closeGeometry(legs);
    expect(closed.map((l) => [l.len, l.grade])).toEqual(legs.map((l) => [l.len, l.grade]));
    const e = legsEnd(closed);
    expect(Math.hypot(e.x, e.y)).toBeLessThan(1);
    expect(e.turn).toBeCloseTo(360, 0);
    // Kehren bleiben Kehren: Zusatz je 50-m-Kehre nur wenige Grad
    closed.forEach((l, i) => { if (l.len === 50) expect(Math.abs(l.turn - legs[i]!.turn)).toBeLessThan(10); });
  });
  it("Karte: Fahrtrichtung passt zu den Kurven (Rechtskurve = im Uhrzeigersinn)", () => {
    const r = VIRTUAL_ROUTES.find((x) => x.id === "hafensprint")!;
    const o = routeOutline(r);
    // Flaeche mit Vorzeichen (y nach unten): positiv = im Uhrzeigersinn, passend zu +360°
    let area = 0;
    for (let i = 0; i < o.pts.length - 1; i++) { const [x1, y1] = o.pts[i]!, [x2, y2] = o.pts[i + 1]!; area += x1 * y2 - x2 * y1; }
    expect(area).toBeGreaterThan(0);
  });
});

import { rollsDownhill } from "./virtualRoutes";
describe("Rollen bergab", () => {
  it("zaehlt in der Abfahrt als Fahren, flach oder langsam nicht", () => {
    expect(rollsDownhill(50 / 3.6, -0.07)).toBe(true);
    expect(rollsDownhill(12 / 3.6, -0.025)).toBe(true);
    expect(rollsDownhill(30 / 3.6, -0.01)).toBe(false); // flach ausrollen → Auto-Pause wie bisher
    expect(rollsDownhill(8 / 3.6, -0.08)).toBe(false);  // steht fast
    expect(rollsDownhill(40 / 3.6, 0.03)).toBe(false);
  });
});
