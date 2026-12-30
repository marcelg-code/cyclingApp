import { describe, expect, it } from "vitest";
import { courseFromLegs } from "./virtualRoutes";
import { decodeFit, encodeFitCourse } from "./fit";
import { parseGpx, toGpx } from "./gpx";
import { advanceVirtual, outAndBackState, routeAt, routeOutline } from "./virtualRoutes";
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

  /** Fahrtrichtung, wie die Welt sie aus den Kurven aufsummiert (Grad, 0–360) */
  const worldHeading = (v: ReturnType<typeof virtualFromUserRoute>, d: number) => {
    const n = Math.round(d / v.profile.step);
    let h = v.profile.heading[0]!;
    for (let i = 1; i <= n; i++) h += v.curve[i]!;
    return ((h % 360) + 360) % 360;
  };
  const angleDiff = (a: number, b: number) => Math.abs((((a - b) % 360) + 540) % 360 - 180);
  const totalTurn = (v: ReturnType<typeof virtualFromUserRoute>) => v.curve.reduce((a, b) => a + b, 0);

  it("A→B: Rueckweg genau in Gegenrichtung, Kehre am Wendepunkt und am Start vollstaendig", () => {
    const v = virtualFromUserRoute(makeUserRoute({ id: "r1", name: "Zum Pass", origin: "planned", points: aToB }));
    const L = v.lengthM / 2;
    // Hinweg folgt der Spur
    for (const d of [1000, 4000, 7000]) expect(angleDiff(worldHeading(v, d), v.profile.heading[Math.round(d / 10)]!)).toBeLessThan(3);
    // Rueckweg: an jeder Stelle die Gegenrichtung des Hinwegs
    for (const d of [500, 1000, 4000, 7000]) expect(angleDiff(worldHeading(v, 2 * L - d), worldHeading(v, d) + 180)).toBeLessThan(3);
    // Kehre am Wendepunkt nach spaetestens 80 m fertig
    expect(angleDiff(worldHeading(v, L + 80), worldHeading(v, L - 80) + 180)).toBeLessThan(5);
    // eine Runde = Hin, Wende, Zurueck, Wende: zusammen eine volle Drehung (Start wieder in Startrichtung)
    expect(Math.abs(Math.abs(totalTurn(v)) - 360)).toBeLessThan(2);
    // keine Kehre ruckartig: hoechstens 40° je 10 m
    expect(Math.max(...v.curve.map(Math.abs))).toBeLessThanOrEqual(40.001);
  });

  it("Wendepunkt: Markierung genau an der Wende, Hinweg/Rueckweg fuer Anzeige und Karte", () => {
    const v = virtualFromUserRoute(makeUserRoute({ id: "r1", name: "Zum Pass", origin: "planned", points: aToB }));
    const T = v.turnaroundM!;
    expect(T).toBeCloseTo(v.lengthM / 2, -1);
    expect(v.pois.find((p) => p.kind === "turnaround")?.atM).toBe(T);
    const out = outAndBackState(v, 1000)!;
    expect(out.phase).toBe("out");
    expect(out.toTurnM).toBeCloseTo(T - 1000);
    expect(out.toStartM).toBeCloseTo(v.lengthM - 1000);
    const back = outAndBackState(v, T + 300)!;
    expect(back.phase).toBe("back");
    expect(back.sinceTurnM).toBeCloseTo(300);
    expect(outAndBackState(v, v.lengthM + 10)!.phase).toBe("out"); // zweite Runde
    // Karte: Punkt laeuft auf dem Rueckweg zurueck (gleiche Stelle wie auf dem Hinweg)
    const o = routeOutline(v);
    const a = o.at(2000), b = o.at(2 * T - 2000);
    expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(0.01);
    expect(outAndBackState(virtualFromUserRoute(makeUserRoute({ id: "r2", name: "Runde", origin: "file", points: loop })), 500)).toBeNull();
  });

  it("Rundkurs: Schlusskurve zum Start ist in der Runde enthalten", () => {
    const side = { len: 1500, grade: 0, turn: 0 }, corner = { len: 20, grade: 0, turn: 90 };
    const sq = courseFromLegs([side, corner, side, corner, side, corner, side], { lat: 47.9, lon: 8.0, ele: 300, heading: 0 });
    const v = virtualFromUserRoute(makeUserRoute({ id: "r3", name: "Quadrat", origin: "file", points: sq }));
    expect(v.description).toMatch(/Rundkurs/);
    // 3 Ecken in der Spur + 1 Ecke beim Uebergang Ziel → Start = 360°
    expect(Math.abs(totalTurn(v) - 360)).toBeLessThan(3);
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

describe("Geplante Routen: Straßenverlauf 1:1", () => {
  // L-förmige Route wie aus dem Planer: 600 m nach Osten, dann rechtwinklig 600 m nach Norden (Eckpunkte, kein Rauschen)
  const k = 111_320 * Math.cos((48 * Math.PI) / 180);
  const corner = { lat: 48, lon: 8 + 600 / k };
  const planned = [{ lat: 48, lon: 8, ele: 300 }, { ...corner, ele: 300 }, { lat: 48 + 600 / 110_540, lon: corner.lon, ele: 300 }];
  /** groesster Abstand der gespeicherten Spur von der Ecke (m) */
  const cornerGap = (track: number[][]) => Math.min(...track.map(([la, lo]) => Math.hypot((la! - corner.lat) * 110_540, (lo! - corner.lon) * k)));

  it("Planer und Datei ohne Zeitstempel: exakt, alle 10 m; aufgezeichnete Fahrt: geglaettet", () => {
    const p = makeUserRoute({ id: "plan-0001", name: "Plan", origin: "planned", points: planned });
    expect(p.exact).toBe(true);
    expect(p.track.length).toBeGreaterThan(115); // 1200 m / 10 m
    expect(cornerGap(p.track)).toBeLessThan(1);
    const f = makeUserRoute({ id: "file-0001", name: "Komoot", origin: "file", points: planned });
    expect(f.exact).toBe(true);
    const rec = makeUserRoute({ id: "file-0002", name: "Aufzeichnung", origin: "file", points: planned.map((q, i) => ({ ...q, time: i * 60_000 })) });
    expect(rec.exact).toBeUndefined();
    expect(cornerGap(rec.track)).toBeGreaterThan(2); // Mittelung schneidet die Ecke an
    expect(makeUserRoute({ id: "ride-0001", name: "Fahrt", origin: "ride", points: planned }).exact).toBeUndefined();
    expect(sanitizeUserRoute(JSON.parse(JSON.stringify(p)))!.exact).toBe(true);
  });

  it("Welt: Abzweigung als scharfe Ecke (90° auf wenigen Metern), Gesamtwinkel exakt", () => {
    const v = virtualFromUserRoute(makeUserRoute({ id: "plan-0002", name: "Plan", origin: "planned", points: planned }));
    expect(v.description).toMatch(/Straßenverlauf 1:1/);
    const T = v.turnaroundM!;
    const out = v.curve.slice(0, Math.floor(T / 10) - 3);
    const peak = Math.max(...out.map(Math.abs));
    const sum = out.reduce((a, b) => a + b, 0);
    expect(Math.abs(sum + 90)).toBeLessThan(3); // nach Norden = 90° links
    expect(peak).toBeGreaterThan(30); // nicht ueber 50 m verschmiert
    // dieselbe Strecke als aufgezeichnete Fahrt: weicher
    const soft = virtualFromUserRoute(makeUserRoute({ id: "file-0003", name: "Aufz.", origin: "file", points: planned.map((q, i) => ({ ...q, time: i * 60_000 })) }));
    const softPeak = Math.max(...soft.curve.slice(0, Math.floor(soft.turnaroundM! / 10) - 3).map(Math.abs));
    expect(softPeak).toBeLessThan(peak);
  });
});
