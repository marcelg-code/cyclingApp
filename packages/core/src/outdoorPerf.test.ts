import { describe, expect, it } from "vitest";
import { destination, makeUserRoute, outdoorToStreams, routeOutline, virtualFromUserRoute, type TrackPoint } from "./index";

/** Lange Outdoor-Fahrt (1 Hz) mit Hoehe, Tempo, Leistung, HF und Temperatur – wie von einem Radcomputer. */
function longRide(hours: number, loop: boolean): TrackPoint[] {
  const n = Math.round(hours * 3600);
  const pts: TrackPoint[] = [];
  let lat = 47.9, lon = 8.0, heading = 40;
  const t0 = Date.UTC(2026, 5, 1, 7);
  for (let i = 0; i < n; i++) {
    const v = 8 + 2 * Math.sin(i / 400);
    heading += loop ? 360 / n : 2 * Math.sin(i / 900);
    [lat, lon] = destination(lat, lon, heading, v);
    pts.push({ lat, lon, ele: 400 + 150 * Math.sin(i / 1800) + (i % 7 === 0 ? undefined! : 0), time: t0 + i * 1000, power: 200 + 40 * Math.sin(i / 50), hr: 140, cadence: 88, temp: 18 + 4 * Math.sin(i / 7200), speed: v });
  }
  for (let i = 0; i < n; i += 13) delete pts[i]!.ele; // fehlende Hoehenwerte wie bei echten Geraeten
  return pts;
}
const time = (f: () => void) => { const t0 = performance.now(); f(); return performance.now() - t0; };

describe("Outdoor → virtuelle Welt: Performance", () => {
  it("7-h-Ausfahrt (~200 km): Auswertung, Strecke und Welt in vertretbarer Zeit", () => {
    const pts = longRide(7, true);
    const rider = { massKg: 85, cda: 0.32, crr: 0.004, eta: 0.977 };
    let streams = 0;
    const tStreams = time(() => { streams = outdoorToStreams({ name: "x", source: { kind: "file" }, points: pts, recorded: true, hasPower: true }, rider, { temperatureC: 20, windSpeedMs: 0, windFromDeg: 0, seaLevelHpa: 1013, relHumidity: 0.5 }).streams.power.length; });
    let route!: ReturnType<typeof makeUserRoute>;
    const tRoute = time(() => { route = makeUserRoute({ id: "abcdefgh", name: "Lang", origin: "ride", points: pts }); });
    let world!: ReturnType<typeof virtualFromUserRoute>;
    const tWorld = time(() => { world = virtualFromUserRoute(route); });
    const tOutline = time(() => routeOutline(world));
    console.log(`Auswertung ${tStreams.toFixed(0)} ms · Strecke ${tRoute.toFixed(0)} ms · Welt ${tWorld.toFixed(0)} ms · Minikarte ${tOutline.toFixed(0)} ms · ${(route.distanceM / 1000).toFixed(0)} km, ${route.track.length} Punkte`);
    expect(streams).toBe(pts.length);
    expect(route.distanceM).toBeGreaterThan(150_000);
    expect(world.lengthM).toBeGreaterThan(150_000);
    // Grenzen mit Luft fuer volle Rechner (alle Pakete testen parallel); sie sollen O(n²)-Rueckfaelle fangen (frueher 42 s), keine ms messen
    expect(tStreams).toBeLessThan(5000);
    expect(tRoute + tWorld + tOutline).toBeLessThan(5000);
  });
  it("sehr lange A→B-Strecke (≈ 600 km, Hin & zurück) ohne Stack-Ueberlauf", () => {
    const pts = longRide(20, false);
    const route = makeUserRoute({ id: "abcdefgh", name: "Weit", origin: "file", points: pts });
    const world = virtualFromUserRoute(route);
    expect(world.lengthM).toBeGreaterThan(2 * route.distanceM * 0.99);
    expect(routeOutline(world).pts.length).toBeGreaterThan(20);
  });
});
