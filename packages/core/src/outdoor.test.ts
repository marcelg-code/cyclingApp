import { describe, expect, it } from "vitest";
import {
  TEST_RIDE_TRUTH, airDensity, angleDiff, bearing, buildProfile, circumradius, cornerSpeedLimit, decodeFit, destination,
  detectClimbs, detectFileKind, encodeFitActivity, estimateRidePower, fitCrc, haversine, headwind, importActivityFile,
  parseGpx, powerAt, simulateRoute, steadySpeed, targetPowerFor, testCourse, testRide, toGpx, type RiderSetup,
} from "./index";

const rider: RiderSetup = { massKg: 85, cda: 0.32, crr: 0.004, eta: 0.977 };
const enc = (s: string) => new TextEncoder().encode(s);

describe("Physik", () => {
  it("Luftdichte: Meereshoehe 15 °C ≈ 1,225; 1000 m deutlich duenner", () => {
    expect(airDensity(15, 0, 1013.25, 0)).toBeCloseTo(1.225, 2);
    expect(airDensity(15, 1000, 1013.25, 0)).toBeLessThan(1.12);
    expect(airDensity(35, 0)).toBeLessThan(airDensity(0, 0));
  });
  it("Plausible Leistungen (Referenzwerte aus Rechnern wie bikecalculator)", () => {
    const rho = 1.2;
    const flat = powerAt(36 / 3.6, 0, 0, rider, rho).total; // 36 km/h Ebene
    expect(flat).toBeGreaterThan(220); expect(flat).toBeLessThan(270);
    const climb = powerAt(15 / 3.6, 0.07, 0, rider, rho).total; // 15 km/h bei 7 %
    expect(climb).toBeGreaterThan(260); expect(climb).toBeLessThan(310);
    expect(powerAt(30 / 3.6, -0.05, 0, rider, rho).total).toBeLessThan(0); // bergab rollt es
  });
  it("steadySpeed ist die Umkehrung von powerAt", () => {
    const v = steadySpeed(250, 0.03, rider, 1.2, 2);
    expect(powerAt(v, 0.03, 0, rider, 1.2, 2).total).toBeCloseTo(250, 0);
    expect(steadySpeed(250, 0, rider, 1.2, 4)).toBeLessThan(steadySpeed(250, 0, rider, 1.2, -4)); // Gegen- vs. Rueckenwind
  });
  it("Wind: Gegenwind positiv, Rueckenwind negativ, Seitenwind ~0", () => {
    expect(headwind(10, 270, 270, 1)).toBeCloseTo(10); // Westwind, Fahrt nach Westen
    expect(headwind(10, 270, 90, 1)).toBeCloseTo(-10);
    expect(Math.abs(headwind(10, 270, 0, 1))).toBeLessThan(1e-9);
    expect(angleDiff(350, 10)).toBe(-20);
  });
  it("Geo: Distanz, Kurs, Zielpunkt", () => {
    const [la, lo] = destination(48, 8, 90, 1000);
    expect(haversine(48, 8, la, lo)).toBeCloseTo(1000, 0);
    expect(bearing(48, 8, la, lo)).toBeCloseTo(90, 0);
  });
  it("Kurven: Radius und Grenzgeschwindigkeit", () => {
    expect(circumradius(-10, 0, 0, 10, 10, 0)).toBeCloseTo(10);
    expect(circumradius(0, 0, 1, 0, 2, 0)).toBe(Infinity);
    expect(cornerSpeedLimit(12) * 3.6).toBeGreaterThan(20); // Kehre r=12 m: ~25 km/h
    expect(cornerSpeedLimit(12) * 3.6).toBeLessThan(30);
  });
  it("Pacing: mehr Leistung am Berg, Rollen bergab", () => {
    const s = TEST_RIDE_TRUTH.strategy;
    expect(targetPowerFor(0, s)).toBe(190);
    expect(targetPowerFor(0.07, s)).toBe(Math.min(265, 190 * 1.35));
    expect(targetPowerFor(-0.06, s)).toBe(0);
  });
});

describe("Formate", () => {
  const ride = testRide();
  it("GPX schreiben und lesen (Leistung, HF, Kadenz, Temperatur)", () => {
    const back = parseGpx(toGpx(ride));
    expect(back.points).toHaveLength(ride.points.length);
    expect(back.name).toBe(ride.name);
    const p = back.points[500]!, q = ride.points[500]!;
    expect(p.lat).toBeCloseTo(q.lat, 6);
    expect(p).toMatchObject({ power: q.power, hr: q.hr, cadence: q.cadence, time: q.time });
    expect(p.temp).toBeCloseTo(q.temp!, 1);
  });
  it("GPX-Varianten: Route (rtept), Namensraum-Praefixe, Fehler", () => {
    const r = parseGpx(`<gpx><rte><name>A &amp; B</name><rtept lat="48" lon="8"><ele>100</ele></rtept><rtept lat='48.001' lon='8'/></rte></gpx>`);
    expect(r.name).toBe("A & B");
    expect(r.points).toHaveLength(2);
    expect(r.points[1]!.ele).toBeUndefined();
    const ns = parseGpx(`<gpx><trk><trkseg><trkpt lat="1" lon="2"><extensions><ns3:TrackPointExtension><ns3:hr>140</ns3:hr><ns3:cad>90</ns3:cad></ns3:TrackPointExtension></extensions></trkpt></trkseg></trk></gpx>`);
    expect(ns.points[0]).toMatchObject({ hr: 140, cadence: 90 });
    expect(() => parseGpx("<html/>")).toThrow();
  });
  it("FIT schreiben und lesen inkl. CRC", () => {
    const pts = ride.points.slice(0, 300);
    const bytes = encodeFitActivity(pts, { manufacturer: 32 });
    const fit = decodeFit(bytes);
    expect(fit.crcOk).toBe(true);
    expect(fit.manufacturer).toBe("Wahoo");
    expect(fit.points).toHaveLength(300);
    const p = fit.points[123]!, q = pts[123]!;
    expect(p.lat).toBeCloseTo(q.lat, 6);
    expect(p.ele).toBeCloseTo(q.ele!, 0);
    expect(p).toMatchObject({ power: q.power, hr: q.hr, cadence: q.cadence, time: q.time });
    // Beschaedigte Datei: CRC schlaegt an
    const bad = bytes.slice(); bad[100] = bad[100]! ^ 0xff;
    expect(decodeFit(bad).crcOk).toBe(false);
    expect(fitCrc(enc("123456789"))).toBe(0xbb3d); // CRC-16/ARC Pruefwert
  });
  it("Import erkennt Format am Inhalt", () => {
    const fitBytes = encodeFitActivity(ride.points.slice(0, 50), { manufacturer: 32 });
    expect(detectFileKind(fitBytes)).toBe("fit");
    const a = importActivityFile("bolt.fit", fitBytes);
    expect(a).toMatchObject({ recorded: true, hasPower: true, source: { kind: "file", device: "Wahoo" } });
    const route = importActivityFile("route.gpx", enc(toGpx(testCourse())));
    expect(route.recorded).toBe(false);
    expect(() => importActivityFile("x.txt", enc("hallo"))).toThrow(/Unbekanntes/);
  });
});

describe("Strecke", () => {
  const course = testCourse();
  const profile = buildProfile(course.points);
  it("Profil: Distanz und Hoehenmeter der Testrunde", () => {
    expect(profile.totalDist / 1000).toBeGreaterThan(24);
    expect(profile.totalDist / 1000).toBeLessThan(27);
    expect(profile.gain).toBeGreaterThan(450);
    expect(Math.max(...profile.grade)).toBeGreaterThan(0.06);
    // Kehren werden als enge Kurven erkannt
    expect(Math.min(...profile.radius)).toBeLessThan(20);
  });
  it("Anstiege: der Kehren-Anstieg wird als Kategorie erkannt", () => {
    const climbs = detectClimbs(profile);
    const main = climbs.reduce((a, b) => (b.gainM > a.gainM ? b : a));
    expect(main.gainM).toBeGreaterThan(250);
    expect(main.avgGrade).toBeGreaterThan(0.05); // inkl. flacherem Anlauf und Kehren
    expect(["2", "1", "HC"]).toContain(main.category);
    expect(climbs.some((c) => c.lengthM < 1000 && c.avgGrade > 0.07)).toBe(true); // die kurze Rampe
  });
  it("Planung: Simulation liefert plausible Zeit und bremst vor Kehren", () => {
    const r = simulateRoute(course.points, TEST_RIDE_TRUTH.rider, TEST_RIDE_TRUTH.weather, TEST_RIDE_TRUTH.strategy);
    const kmh = (r.summary.distanceM / r.summary.durationS) * 3.6;
    expect(kmh).toBeGreaterThan(20); expect(kmh).toBeLessThan(32);
    expect(Math.max(...r.speed) * 3.6).toBeLessThanOrEqual(16 * 3.6 + 0.01);
    expect(r.summary.energyShare.gravity).toBeGreaterThan(0.2);
    // in der Kehre (r=12 m) deutlich langsamer als die Hoechstgeschwindigkeit
    const iTight = profile.radius.indexOf(Math.min(...profile.radius));
    expect(r.speed[Math.round(profile.dist[iTight]! / 10)]! * 3.6).toBeLessThan(30);
  });
});

describe("Validierung: Leistungsschaetzung gegen bekannte Wahrheit", () => {
  const ride = testRide();
  const T = TEST_RIDE_TRUTH;
  // Ueber GPX-Roundtrip, wie bei einem echten Import
  const pts = parseGpx(toGpx(ride)).points;

  it("mit korrektem Wetter: Ø-Leistung ±5 %, 30-s-Fehler < 15 %, Korrelation > 0,9", () => {
    const r = estimateRidePower(pts, T.rider, T.weather);
    const c = r.summary.comparison!;
    console.log(`Schaetzung: Ø ${r.summary.avgPower.toFixed(0)} W vs. gemessen ${c.measuredAvg.toFixed(0)} W · Bias ${(c.bias * 100).toFixed(1)} % · MAE30 ${(c.mae30 * 100).toFixed(1)} % · r ${c.r30.toFixed(3)} · Wind ${r.summary.windCostW.toFixed(1)} W · Energie Steigung ${(r.summary.energyShare.gravity * 100).toFixed(0)} % / Luft ${(r.summary.energyShare.aero * 100).toFixed(0)} % / Rollen ${(r.summary.energyShare.rolling * 100).toFixed(0)} %`);
    expect(Math.abs(c.bias)).toBeLessThan(0.05);
    expect(c.mae30).toBeLessThan(0.15);
    expect(c.r30).toBeGreaterThan(0.9);
  });
  it("ohne Wind geschaetzt: Fehler deutlich groesser → Wind wird korrekt modelliert", () => {
    const withWind = estimateRidePower(pts, T.rider, T.weather).summary.comparison!;
    const noWind = estimateRidePower(pts, T.rider, { ...T.weather, windSpeedMs: 0 }).summary.comparison!;
    console.log(`MAE30 mit Wind ${(withWind.mae30 * 100).toFixed(1)} %, ohne Wind ${(noWind.mae30 * 100).toFixed(1)} %`);
    expect(noWind.mae30).toBeGreaterThan(withWind.mae30);
  });
  it("Anstiegs-Kennzahlen aus der Schaetzung (Leistung, VAM)", () => {
    const r = estimateRidePower(pts, T.rider, T.weather);
    const climbs = detectClimbs(buildProfile(pts), r);
    const main = climbs.reduce((a, b) => (b.gainM > a.gainM ? b : a));
    console.log(`Hauptanstieg: ${(main.lengthM / 1000).toFixed(1)} km, ${main.gainM.toFixed(0)} Hm, ${(main.avgGrade * 100).toFixed(1)} %, Kat. ${main.category}, Ø ${main.avgPower?.toFixed(0)} W, VAM ${main.vam?.toFixed(0)} m/h`);
    expect(main.avgPower!).toBeGreaterThan(220);
    expect(main.avgPower!).toBeLessThan(290);
    expect(main.vam!).toBeGreaterThan(600);
  });
  it("robust gegenueber FIT-Import (Radcomputer-Weg)", () => {
    const fitPts = decodeFit(encodeFitActivity(ride.points, { manufacturer: 32 })).points;
    const c = estimateRidePower(fitPts, T.rider, T.weather).summary.comparison!;
    expect(Math.abs(c.bias)).toBeLessThan(0.06);
  });
  it("Fahrt ohne Zeitstempel wird abgewiesen", () => {
    expect(() => estimateRidePower(testCourse().points, T.rider, T.weather)).toThrow(/Zeitstempel/);
  });
});

describe("Outdoor-Fahrt ins Tagebuch", () => {
  it("FIT vom Radcomputer → 1-Hz-Streams mit gemessener Leistung, HF, Hoehe; ohne Leistung geschaetzt", async () => {
    const { outdoorToStreams, importActivityFile, encodeFitActivity, createRideRecord } = await import("./index");
    const ride = testRide();
    const act = importActivityFile("bolt.fit", encodeFitActivity(ride.points, { manufacturer: 32 }));
    const o = outdoorToStreams(act, TEST_RIDE_TRUTH.rider, TEST_RIDE_TRUTH.weather);
    expect(o.powerEstimated).toBe(false);
    expect(o.streams.power.length).toBeGreaterThan(3000);
    expect(o.streams.hr[1000]).toBeGreaterThan(90);
    const rec = createRideRecord({ id: "x", userId: "u", startedAt: o.startedAt, name: act.name, snapshot: { ftp: 250, weightKg: 75, maxHr: 190 }, streams: o.streams, source: "outdoor", external: { kind: "file", id: "bolt.fit" }, outdoor: { device: act.source.device, powerEstimated: false } });
    expect(rec.summary.elevation!.gainM).toBeGreaterThan(350);
    expect(rec.summary.distanceKm).toBeGreaterThan(23);
    expect(rec.summary.avgPower).toBeGreaterThan(150);
    // ohne Leistungsmesser: geschaetzt
    const noPower = importActivityFile("x.fit", encodeFitActivity(ride.points.map((p) => ({ ...p, power: undefined })), { manufacturer: 32 }));
    const o2 = outdoorToStreams(noPower, TEST_RIDE_TRUTH.rider, TEST_RIDE_TRUTH.weather);
    expect(o2.powerEstimated).toBe(true);
    const avg = (a: ArrayLike<number>) => Array.from(a).reduce((s, v) => s + v, 0) / a.length;
    expect(Math.abs(avg(o2.streams.power) - avg(o.streams.power)) / avg(o.streams.power)).toBeLessThan(0.06);
    expect(() => outdoorToStreams(importActivityFile("r.gpx", new TextEncoder().encode(toGpx(testCourse()))), TEST_RIDE_TRUTH.rider, TEST_RIDE_TRUTH.weather)).toThrow(/Zeitstempel/);
  });
});
