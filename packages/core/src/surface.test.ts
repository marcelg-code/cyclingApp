import { describe, expect, it } from "vitest";
import {
  SURFACE_CLASSES, SURFACE_INFO, classifyWay, disallowedShare, fillPrivateEnds, surfaceChoice, crrForSurface, matchSurfaces, surfaceQueryLine, surfaceShares, type OsmWay, type SurfaceClass,
} from "./surface";
import { buildProfile, estimateRidePower, simulateRoute, defaultStrategy, NO_WIND } from "./course";
import type { TrackPoint } from "./gpx";

/** Gerade Strecke nach Osten auf 48° N, Punkte alle ~10 m */
const line = (km: number, lat = 48): TrackPoint[] =>
  Array.from({ length: Math.round(km * 100) + 1 }, (_, i) => ({ lat, lon: 8 + (i * 10) / (111_320 * Math.cos((lat * Math.PI) / 180)), ele: 300 }));
const lonAt = (m: number, lat = 48) => 8 + m / (111_320 * Math.cos((lat * Math.PI) / 180));

describe("Untergrund aus OpenStreetMap", () => {
  it("klassifiziert nach surface, sonst nach highway/tracktype", () => {
    expect(classifyWay({ surface: "asphalt" })).toBe("asphalt");
    expect(classifyWay({ surface: "concrete" })).toBe("asphalt");
    expect(classifyWay({ surface: "paving_stones" })).toBe("paving");
    expect(classifyWay({ surface: "sett" })).toBe("cobbles");
    expect(classifyWay({ surface: "compacted" })).toBe("gravel");
    expect(classifyWay({ surface: "fine_gravel" })).toBe("gravel");
    expect(classifyWay({ surface: "unpaved" })).toBe("gravel");
    expect(classifyWay({ surface: "dirt" })).toBe("unpaved");
    expect(classifyWay({ surface: "grass" })).toBe("unpaved");
    expect(classifyWay({ surface: "asphalt;paving_stones" })).toBe("asphalt"); // erster Wert zaehlt
    expect(classifyWay({ highway: "secondary" })).toBe("asphalt");
    expect(classifyWay({ highway: "cycleway" })).toBe("asphalt");
    expect(classifyWay({ highway: "track", tracktype: "grade1" })).toBe("asphalt");
    expect(classifyWay({ highway: "track", tracktype: "grade2" })).toBe("gravel");
    expect(classifyWay({ highway: "track", tracktype: "grade4" })).toBe("unpaved");
    expect(classifyWay({ highway: "track" })).toBe("gravel");
    expect(classifyWay({ highway: "path" })).toBe("unpaved");
    expect(classifyWay({ highway: "weird" })).toBe("unknown");
    expect(classifyWay({})).toBe("unknown");
  });

  it("Auswahl fürs Routing und Anteil auf nicht erlaubtem Untergrund", () => {
    expect(surfaceChoice(["gravel", "asphalt", "asphalt", "x"])).toEqual(["asphalt", "gravel"]);
    expect(surfaceChoice(["asphalt", "paving", "cobbles", "gravel", "unpaved"])).toBeUndefined(); // alle = keine Einschraenkung
    expect(surfaceChoice([])).toBeUndefined();
    expect(surfaceChoice(undefined)).toBeUndefined();
    const sh = { asphalt: 0.8, paving: 0.05, cobbles: 0, gravel: 0.1, unpaved: 0.02, unknown: 0.03 };
    expect(disallowedShare(sh, ["asphalt", "paving"])).toBeCloseTo(0.12);
    expect(disallowedShare(sh, undefined)).toBe(0);
    expect(classifyWay({ surface: "concrete:plates" })).toBe("asphalt"); // wie im Routing-Profil
  });

  it("Rollwiderstand relativ zum Reifen des Rads", () => {
    expect(crrForSurface(0.004, "asphalt")).toBeCloseTo(0.004);
    expect(crrForSurface(0.004, "unknown")).toBeCloseTo(0.004);
    expect(crrForSurface(0.004, "gravel")).toBeGreaterThan(crrForSurface(0.004, "paving"));
    expect(crrForSurface(0.004, "unpaved")).toBeGreaterThan(crrForSurface(0.004, "cobbles"));
    for (const c of SURFACE_CLASSES) { expect(SURFACE_INFO[c].label.length).toBeGreaterThan(2); expect(SURFACE_INFO[c].color).toMatch(/^#[0-9a-f]{6}$/); }
  });

  it("ordnet jedem Profilpunkt den nächsten passenden Weg zu und rechnet Anteile", () => {
    const pts = line(2); // 2 km nach Osten
    const prof = buildProfile(pts, 10);
    const ways: OsmWay[] = [
      { tags: { highway: "residential", surface: "asphalt" }, geometry: [[48.00005, 8], [48.00005, lonAt(1000)]] },
      { tags: { highway: "track", surface: "gravel" }, geometry: [[47.99995, lonAt(1000)], [47.99995, lonAt(1500)]] },
      // Querstrasse an der Kreuzung bei 500 m – darf den Weg nicht „stehlen“ (Fahrtrichtung passt nicht)
      { tags: { highway: "primary", surface: "sett" }, geometry: [[47.99, lonAt(500)], [48.01, lonAt(500)]] },
    ];
    const cls = matchSurfaces(prof.lat, prof.lon, ways);
    expect(cls).toHaveLength(prof.dist.length);
    expect(cls[20]).toBe("asphalt");
    expect(cls[50]).toBe("asphalt"); // Kreuzung
    expect(cls[120]).toBe("gravel");
    expect(cls[180]).toBe("unknown"); // kein Weg in der Naehe
    const sh = surfaceShares(cls, prof.dist);
    expect(sh.asphalt).toBeCloseTo(0.5, 1);
    expect(sh.gravel).toBeCloseTo(0.25, 1);
    expect(sh.unknown).toBeCloseTo(0.25, 1);
    expect(Object.values(sh).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
  });

  it("private Enden übernehmen den Nachbar-Untergrund, echte Lücken bleiben unbekannt", () => {
    const dist = Array.from({ length: 301 }, (_, i) => i * 10); // 3 km
    const cls = dist.map((d): SurfaceClass => (d < 500 || d > 2500 ? "unknown" : d < 1500 ? "gravel" : d < 1800 ? "unknown" : "asphalt"));
    const f = fillPrivateEnds(cls, dist);
    expect(f[0]).toBe("gravel");
    expect(f[300]).toBe("asphalt");
    expect(f[160]).toBe("unknown"); // Luecke mitten in der Strecke
    expect(fillPrivateEnds(dist.map(() => "unknown" as const), dist).every((c) => c === "unknown")).toBe(true);
  });

  it("kurze Ausreißer (< 30 m) werden geglättet", () => {
    const pts = line(1);
    const prof = buildProfile(pts, 10);
    const ways: OsmWay[] = [
      { tags: { surface: "asphalt", highway: "tertiary" }, geometry: [[48.00003, 8], [48.00003, lonAt(1000)]] },
      { tags: { surface: "paving_stones", highway: "footway" }, geometry: [[48.00001, lonAt(495)], [48.00001, lonAt(505)]] },
    ];
    const cls = matchSurfaces(prof.lat, prof.lon, ways);
    expect(cls.filter((c) => c === "paving")).toHaveLength(0);
  });

  it("Physik: Schotter kostet mehr Leistung bzw. Zeit als Asphalt", () => {
    const pts = line(3);
    const rider = { massKg: 85, cda: 0.32, crr: 0.004, eta: 0.977 };
    const asph = simulateRoute(pts, rider, NO_WIND, defaultStrategy(250));
    const grav = simulateRoute(pts, rider, NO_WIND, defaultStrategy(250), 10, { crrAt: () => crrForSurface(rider.crr, "gravel") });
    expect(grav.summary.durationS).toBeGreaterThan(asph.summary.durationS * 1.05);
    const timed = pts.map((p, i) => ({ ...p, time: Date.UTC(2026, 5, 1) + i * 1000 })); // 10 m/s
    const a = estimateRidePower(timed, rider, NO_WIND);
    const g = estimateRidePower(timed, rider, NO_WIND, 10, { crrAt: (d) => (d > 1500 ? crrForSurface(rider.crr, "gravel") : rider.crr) });
    expect(g.summary.avgPower).toBeGreaterThan(a.summary.avgPower + 10);
  });

  it("Abfrage-Linie: Start/Ende (500 m) bleiben privat, vereinfacht, begrenzt", () => {
    const pts = line(10);
    const q = surfaceQueryLine(pts);
    expect(q.length).toBeGreaterThanOrEqual(2);
    expect(q.length).toBeLessThan(20); // gerade Linie → wenige Punkte
    expect(q[0]![1]).toBeGreaterThan(lonAt(490));
    expect(q[q.length - 1]![1]).toBeLessThan(lonAt(9510));
    for (const p of q) { expect(Math.round(p[0] * 1e5) / 1e5).toBe(p[0]); }
    expect(surfaceQueryLine(line(0.8))).toEqual([]); // zu kurz: nichts senden
    // Zickzack-Strecke wird auf hoechstens 3000 Punkte vereinfacht
    const zig: TrackPoint[] = Array.from({ length: 40_000 }, (_, i) => ({ lat: 48 + (i % 2) * 0.0004, lon: 8 + i * 0.0002 }));
    expect(surfaceQueryLine(zig).length).toBeLessThanOrEqual(3000);
  });
});
