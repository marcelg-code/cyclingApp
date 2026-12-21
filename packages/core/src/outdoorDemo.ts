import { seededRandom } from "./demo";
import { destination, type RiderSetup } from "./physics";
import { simulateRoute, type PacingStrategy, type Weather } from "./course";
import type { Track, TrackPoint } from "./gpx";

/**
 * Synthetischer Testdatensatz fuer die Outdoor-Analyse (frei erfunden, keine echte Strecke):
 * Flachstueck → welliger Abschnitt → Anstieg mit 6 Kehren → Hochebene → kurvige Abfahrt → Talweg zurueck
 * (Gegenwind) → kurze steile Rampe → Ziel. Rund 25 km, ~500 Hm.
 */
interface Leg { len: number; grade: number; turn: number; radius?: number }

const LEGS: Leg[] = [
  { len: 2500, grade: 0.002, turn: 0 },
  { len: 1500, grade: 0.012, turn: 30 },
  { len: 900, grade: -0.01, turn: -20 },
  { len: 700, grade: 0.035, turn: 10 },
  // Anstieg mit Kehren: Geraden mit 7,5 %, Kehren (180°, r = 12 m) etwas flacher
  ...Array.from({ length: 6 }, (_, i): Leg[] => [
    { len: 620, grade: 0.075, turn: 0 },
    { len: Math.PI * 12, grade: 0.05, turn: i % 2 ? -180 : 180, radius: 12 },
  ]).flat(),
  { len: 600, grade: 0.07, turn: 0 },
  { len: 1400, grade: 0.004, turn: 60 },
  // Abfahrt mit engen Kurven
  ...Array.from({ length: 7 }, (_, i): Leg[] => [
    { len: 380, grade: -0.068, turn: 0 },
    { len: 45, grade: -0.05, turn: i % 2 ? -85 : 85, radius: 28 },
  ]).flat(),
  { len: 900, grade: -0.03, turn: 70 },
  { len: 5500, grade: -0.002, turn: 20 },
  { len: 750, grade: 0.09, turn: 0 },
  { len: 500, grade: 0.0, turn: -30 },
  { len: 3000, grade: -0.004, turn: 10 },
];

const START = { lat: 47.92, lon: 8.02, ele: 420, heading: 80 };

/** Geometrie der Testrunde: Punkte alle ~5 m (ohne Zeit) – wie eine geplante Route aus Komoot o.ae. */
export function testCourse(): Track {
  const pts: TrackPoint[] = [{ lat: START.lat, lon: START.lon, ele: START.ele }];
  let { lat, lon, ele, heading } = START;
  for (const leg of LEGS) {
    const steps = Math.max(1, Math.round(leg.len / 5));
    const ds = leg.len / steps;
    for (let s = 0; s < steps; s++) {
      heading += leg.turn / steps;
      [lat, lon] = destination(lat, lon, heading, ds);
      ele += leg.grade * ds;
      pts.push({ lat, lon, ele });
    }
  }
  return { name: "Synthetische Testrunde (Schwarzwald-Stil)", points: pts };
}

/** "Wahre" Bedingungen der Testfahrt – die Schaetzung soll diese wiederfinden. */
export const TEST_RIDE_TRUTH = {
  weather: { temperatureC: 12, windSpeedMs: 5, windFromDeg: 250, seaLevelHpa: 1016, relHumidity: 0.6 } satisfies Weather,
  rider: { massKg: 75 + 9 + 1.5, cda: 0.32, crr: 0.005, eta: 0.977 } satisfies RiderSetup,
  strategy: { flatPower: 190, climbBoost: 0.05, maxPower: 265, coastBelowGrade: -0.045, maxSpeed: 16, brakeDecel: 2.5 } satisfies PacingStrategy,
  startedAt: Date.UTC(2026, 8, 12, 8, 30, 0),
};

/**
 * Simuliert die Testrunde als echte Fahrt mit 1-Hz-Aufzeichnung wie von einem Radcomputer:
 * Zeit, Position (mit GPS-Rauschen), barometrische Hoehe (Rauschen + Drift), Leistung (Tretschwankung),
 * Herzfrequenz, Kadenz (0 beim Rollen), Temperatur (sinkt mit der Hoehe).
 */
export function testRide(seed = 7): Track {
  const T = TEST_RIDE_TRUTH;
  const course = testCourse();
  const sim = simulateRoute(course.points, T.rider, T.weather, T.strategy, 5);
  const rand = seededRandom(seed);
  const gauss = () => { let s = 0; for (let i = 0; i < 6; i++) s += rand(); return s - 3; };
  // Geometrie der Simulation (Distanzraster) fuer die Interpolation
  const cdLat: number[] = [], cdLon: number[] = [];
  {
    // Positionen am Distanzraster aus der Route interpolieren
    const pts = course.points;
    let acc = 0, j = 0;
    const cum = [0];
    for (let i = 1; i < pts.length; i++) { acc += Math.hypot((pts[i]!.lat - pts[i - 1]!.lat) * 111_195, (pts[i]!.lon - pts[i - 1]!.lon) * 111_195 * Math.cos((pts[i]!.lat * Math.PI) / 180)); cum.push(acc); }
    for (const d of sim.dist) {
      while (j < cum.length - 2 && cum[j + 1]! < d) j++;
      const f = cum[j + 1]! > cum[j]! ? Math.min(1, (d - cum[j]!) / (cum[j + 1]! - cum[j]!)) : 0;
      cdLat.push(pts[j]!.lat + (pts[j + 1]!.lat - pts[j]!.lat) * f);
      cdLon.push(pts[j]!.lon + (pts[j + 1]!.lon - pts[j]!.lon) * f);
    }
  }
  const out: TrackPoint[] = [];
  const end = sim.t[sim.t.length - 1]!;
  let k = 0, gpsE = 0, gpsN = 0, baro = 0, hr = 95, wobble = 0;
  for (let s = 0; s <= end; s++) {
    while (k < sim.t.length - 2 && sim.t[k + 1]! < s) k++;
    const f = (s - sim.t[k]!) / (sim.t[k + 1]! - sim.t[k]! || 1);
    const lerp = (a: number[]) => a[k]! + (a[k + 1]! - a[k]!) * f;
    const truePower = sim.power[k]!;
    wobble = wobble * 0.8 + gauss() * 0.03;
    const power = truePower > 0 ? Math.max(0, Math.round(truePower * (1 + wobble) + gauss() * 4)) : 0;
    gpsE = gpsE * 0.9 + gauss() * 0.6; gpsN = gpsN * 0.9 + gauss() * 0.6; // korreliertes GPS-Rauschen (~2 m)
    baro = baro * 0.98 + gauss() * 0.12;
    const lat = lerp(cdLat) + gpsN / 111_195;
    const lon = lerp(cdLon) + gpsE / (111_195 * Math.cos((47.92 * Math.PI) / 180));
    const ele = lerp(sim.ele) + baro;
    hr += ((100 + truePower * 0.33) - hr) / 25;
    out.push({
      lat, lon, ele: Math.round(ele * 10) / 10, time: T.startedAt + s * 1000, power,
      hr: Math.round(hr + gauss()), cadence: power > 0 ? Math.round(86 + gauss() * 3) : 0,
      temp: Math.round((T.weather.temperatureC - (ele - START.ele) * 0.0065) * 10) / 10,
    });
  }
  return { name: "Synthetische Testfahrt (mit Leistungsmesser)", points: out };
}
