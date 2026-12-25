import { describe, expect, it } from "vitest";
import { courseFromLegs } from "./virtualRoutes";
import { decodeFit, encodeFitCourse } from "./fit";
import { parseGpx, toGpx } from "./gpx";
import { advanceVirtual, routeAt } from "./virtualRoutes";
import { gpxCreator, importActivityFile } from "./activityImport";
import { isLoop, makeRouteSource, makeUserRoute, pickScenery, routeSourceLabel, sanitizeUserRoute, routePoints, simplifyTrack, trackFromElevation, virtualFromUserRoute } from "./userRoutes";

const rider = { massKg: 82, cda: 0.32, crr: 0.004, eta: 0.977 };
/** 8 km A→B mit 3 km Anstieg 6 % und einer Kurve */
const aToB = courseFromLegs([{ len: 3000, grade: 0, turn: 0 }, { len: 3000, grade: 0.06, turn: 40 }, { len: 2000, grade: 0, turn: -20 }], { lat: 47.9, lon: 8.0, ele: 300, heading: 90 });
/** Rundkurs: zurueck zum Start */
const loop = courseFromLegs([{ len: 2000, grade: 0.02, turn: 0 }, { len: 1500, grade: 0, turn: 180 }, { len: 2000, grade: -0.02, turn: 0 }, { len: 1500, grade: 0, turn: 180 }]);

describe("Eigene Strecken", () => {
  it("vereinfacht die Spur (≈15 m), behaelt Laenge und Hoehenmeter", () => {
    const s = simplifyTrack(aToB);
    expect(s.distanceM).toBeGreaterThan(7900);
    expect(s.distanceM).toBeLessThan(8100);
    expect(s.gainM).toBeGreaterThan(170); // 3 km × 6 % = 180 m
    expect(s.gainM).toBeLessThan(190);
    expect(s.track.length).toBeGreaterThan(500);
    expect(s.track.length).toBeLessThan(560);
    expect(() => simplifyTrack(aToB.slice(0, 5))).toThrow(/kürzer als 200 m/);
  });

  it("A→B wird als Hin & zurueck gefahren, Rundkurs bleibt Rundkurs", () => {
    const ab = makeUserRoute({ id: "r1", name: "Zum Pass", origin: "planned", points: aToB, now: 1 });
    expect(isLoop(ab)).toBe(false);
    const v = virtualFromUserRoute(ab);
    expect(v.id).toBe("user:r1");
    expect(v.lengthM).toBeGreaterThan(15800); // doppelte Laenge
    expect(v.pois.some((p) => /Wendepunkt/.test(p.name))).toBe(true);
    expect(v.climbs.length).toBeGreaterThanOrEqual(1);
    // Steigung im Anstieg ≈ 6 %, auf dem Rueckweg ≈ −6 %
    expect(routeAt(v, v.profile.grade, 4500)).toBeCloseTo(0.06, 1);
    expect(routeAt(v, v.profile.grade, 16000 - 4500)).toBeCloseTo(-0.06, 1);
    expect(v.description).toMatch(/Hin & zurück/);
    const lp = makeUserRoute({ id: "r2", name: "Runde", origin: "file", points: loop });
    expect(isLoop(lp)).toBe(true);
    expect(virtualFromUserRoute(lp).description).toMatch(/Rundkurs/);
  });

  it("Physik laeuft auf der virtuellen Strecke (Anstieg langsamer als flach)", () => {
    const v = virtualFromUserRoute(makeUserRoute({ id: "r1", name: "Zum Pass", origin: "planned", points: aToB }));
    let s = { distM: 0, speedMs: 8 };
    for (let i = 0; i < 120; i++) s = advanceVirtual(s, 220, 1, v, rider);
    const flat = s.speedMs;
    s = { distM: 3600, speedMs: 5 };
    for (let i = 0; i < 120; i++) s = advanceVirtual(s, 220, 1, v, rider);
    expect(flat).toBeGreaterThan(9);
    expect(s.speedMs).toBeLessThan(5);
  });

  it("Landschaft passend zum Gelaende", () => {
    expect(pickScenery(40000, 100, 300)).toBe("lake");
    expect(pickScenery(40000, 500, 500)).toBe("forest");
    expect(pickScenery(40000, 1200, 1500)).toBe("alpine");
  });

  it("alte Outdoor-Fahrt ohne GPS: Strecke aus Hoehenprofil mit nachgebildeten Kurven", () => {
    const n = 2000;
    const dist = Array.from({ length: n }, (_, i) => i * 6); // 12 km
    const ele = dist.map((d) => 200 + Math.max(0, d - 6000) * 0.04);
    const pts = trackFromElevation(dist, ele);
    const r = makeUserRoute({ id: "r3", name: "Alte Tour", origin: "ride", points: pts, synthetic: true });
    expect(r.distanceM).toBeGreaterThan(11800);
    expect(r.gainM).toBeGreaterThan(220);
    expect(virtualFromUserRoute(r).description).toMatch(/Kurven nachgebildet/);
  });

  it("FIT-Kurs fuer den Radcomputer: Kurs-Typ, alle Punkte, Hoehe und Distanz", () => {
    const r = makeUserRoute({ id: "r1", name: "Zum Pass", origin: "planned", points: aToB });
    const bytes = encodeFitCourse(routePoints(r), r.name, { start: Date.UTC(2026, 11, 1) });
    const fit = decodeFit(bytes);
    expect(fit.crcOk).toBe(true);
    expect(fit.fileType).toBe(6);
    expect(fit.points).toHaveLength(r.track.length);
    expect(Math.abs(fit.samples.at(-1)!.distance! - r.distanceM) / r.distanceM).toBeLessThan(0.005);
    expect(fit.points[0]!.lat).toBeCloseTo(r.track[0]![0], 5);
    expect(Math.abs(fit.points.at(-1)!.ele! - r.track.at(-1)![2])).toBeLessThan(0.3);
  });

  it("GPX-Export und -Import ergibt dieselbe Strecke", () => {
    const r = makeUserRoute({ id: "r1", name: "Zum Pass", origin: "planned", points: aToB });
    const back = parseGpx(toGpx({ name: r.name, points: routePoints(r) }));
    expect(back.name).toBe("Zum Pass");
    expect(back.points).toHaveLength(r.track.length);
    expect(Math.abs(simplifyTrack(back.points).distanceM - r.distanceM) / r.distanceM).toBeLessThan(0.005);
  });
  it("Welt fuer eigene Strecke waehlbar, sonst automatisch; aus Sicherung nur bekannte Welten", () => {
    const pts = Array.from({ length: 200 }, (_, i) => ({ lat: 47.9 + i * 0.0002, lon: 8 + Math.sin(i / 20) * 0.001, ele: 300 }));
    const r = makeUserRoute({ id: "abcdefgh", name: "Flach", origin: "file", points: pts });
    expect(virtualFromUserRoute(r).scenery).toBe("lake");
    expect(virtualFromUserRoute({ ...r, scenery: "city" }).scenery).toBe("city");
    expect(sanitizeUserRoute({ ...r, scenery: "desert" })!.scenery).toBe("desert");
    expect("scenery" in sanitizeUserRoute({ ...r, scenery: "mars" })!).toBe(false);
    expect(sanitizeUserRoute({ ...r, surfaces: ["gravel", "asphalt", "lava"] })!.surfaces).toEqual(["asphalt", "gravel"]);
    expect("surfaces" in sanitizeUserRoute({ ...r, surfaces: "asphalt" })!).toBe(false);
  });
});

describe("Herkunft eigener Strecken", () => {
  it("baut die Herkunft aus Dienst, Geraet und Datei", () => {
    expect(makeRouteSource({ kind: "wahoo", device: "ELEMNT BOLT" })).toEqual({ app: "Wahoo", device: "ELEMNT BOLT" });
    expect(makeRouteSource({ kind: "file", fileName: "tour.GPX:1700000000000", app: "Komoot" })).toEqual({ app: "Komoot", format: "gpx" });
    expect(makeRouteSource({ kind: "file", device: "Garmin", format: "fit" })).toEqual({ device: "Garmin", format: "fit" });
    expect(makeRouteSource({ kind: "wahoo", device: "Wahoo" })).toEqual({ app: "Wahoo" }); // doppelt → einmal
    expect(makeRouteSource({ kind: "file" })).toBeUndefined();
  });
  it("zeigt einen kurzen Hinweis je Herkunft", () => {
    expect(routeSourceLabel({ origin: "ride", source: { app: "Wahoo", device: "ELEMNT BOLT" } })).toBe("Fahrt mit Wahoo · ELEMNT BOLT");
    expect(routeSourceLabel({ origin: "ride", source: { app: "intervals.icu" } })).toBe("Fahrt mit intervals.icu");
    expect(routeSourceLabel({ origin: "ride", source: { format: "fit" } })).toBe("Fahrt aus FIT-Datei");
    expect(routeSourceLabel({ origin: "file", source: { app: "Komoot", format: "gpx" } })).toBe("GPX von Komoot");
    expect(routeSourceLabel({ origin: "file", source: { device: "Garmin", format: "fit" } })).toBe("FIT-Datei von Garmin");
    expect(routeSourceLabel({ origin: "file", source: { format: "gpx" } })).toBe("GPX-Datei");
    expect(routeSourceLabel({ origin: "planned" })).toBeNull();
    expect(routeSourceLabel({ origin: "ride" })).toBeNull();
  });
  it("bleibt in der Sicherung erhalten, fremde Felder fallen weg", () => {
    const r = makeUserRoute({ id: "route-src-1", name: "X", origin: "file", points: [{ lat: 48, lon: 8, ele: 1 }, { lat: 48.01, lon: 8, ele: 2 }], source: { app: "Komoot", format: "gpx" } });
    expect(sanitizeUserRoute(JSON.parse(JSON.stringify({ ...r, source: { ...r.source, evil: "<script>", format: "exe" } })))!.source).toEqual({ app: "Komoot" });
    expect(sanitizeUserRoute(r)!.source).toEqual({ app: "Komoot", format: "gpx" });
  });
  it("liest die App aus dem GPX-creator", () => {
    expect(gpxCreator(`<?xml version="1.0"?><gpx version="1.1" creator="https://www.komoot.de" xmlns="x">`)).toBe("Komoot");
    expect(gpxCreator(`<gpx creator='StravaGPX Android'>`)).toBe("Strava");
    expect(gpxCreator(`<gpx creator="Mein Tool 2.0 <b>">`)).toBe("Mein Tool 2.0");
    expect(gpxCreator(`<gpx version="1.1">`)).toBeUndefined();
    const act = importActivityFile("t.gpx", new TextEncoder().encode(`<gpx creator="Garmin Connect"><trk><trkseg><trkpt lat="48" lon="8"><ele>1</ele></trkpt><trkpt lat="48.01" lon="8"><ele>2</ele></trkpt></trkseg></trk></gpx>`));
    expect(act.source).toMatchObject({ app: "Garmin", format: "gpx" });
  });
});
