import { describe, expect, it } from "vitest";
import { VIRTUAL_ROUTES, advanceVirtual, lapTimeEstimate, routeAt, steadySpeed, type RiderSetup } from "./index";

const rider: RiderSetup = { massKg: 85, cda: 0.32, crr: 0.004, eta: 0.977 };

describe("Virtuelle Strecken", () => {
  it("Uebersicht: Laenge, Hoehenmeter, Anstiege, Rundenzeit bei 200 W", () => {
    for (const r of VIRTUAL_ROUTES) {
      const t = lapTimeEstimate(r, 200, rider);
      console.log(`${r.name}: ${(r.lengthM / 1000).toFixed(1)} km, ↑ ${Math.round(r.profile.gain)} Hm, ${r.climbs.length} Anstiege, ${Math.round(t / 60)} min bei 200 W, POIs: ${r.pois.map((p) => p.name).join(", ")}`);
      expect(r.lengthM).toBeGreaterThan(8000);
      // Rundkurs: Hoehe am Ende ≈ Anfang
      expect(Math.abs(r.profile.ele[r.profile.ele.length - 1]! - r.profile.ele[0]!)).toBeLessThan(3);
      expect(r.curve.length).toBe(r.profile.dist.length);
    }
    expect(VIRTUAL_ROUTES.find((r) => r.id === "kehrenberg")!.climbs.some((c) => c.gainM > 350)).toBe(true);
  });
  it("Physik: konstante Leistung in der Ebene → Gleichgewichtstempo", () => {
    const flat = { ...VIRTUAL_ROUTES[0]!, profile: { ...VIRTUAL_ROUTES[0]!.profile, grade: VIRTUAL_ROUTES[0]!.profile.grade.map(() => 0) } };
    let s = { distM: 0, speedMs: 0 };
    for (let i = 0; i < 120; i++) s = advanceVirtual(s, 220, 1, flat, rider);
    expect(s.speedMs).toBeCloseTo(steadySpeed(220, 0, rider, 1.2), 1);
    // Aufhoeren zu treten: rollt aus, aber nicht rueckwaerts
    for (let i = 0; i < 300; i++) s = advanceVirtual(s, 0, 1, flat, rider);
    expect(s.speedMs).toBeLessThan(3);
    expect(s.speedMs).toBeGreaterThanOrEqual(0);
  });
  it("Rundkurs: Distanz ueber eine Runde hinaus wird umgebrochen", () => {
    const r = VIRTUAL_ROUTES[1]!;
    expect(routeAt(r, r.profile.ele, r.lengthM + 50)).toBeCloseTo(routeAt(r, r.profile.ele, 50), 3);
  });
});
