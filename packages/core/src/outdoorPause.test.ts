import { describe, expect, it } from "vitest";
import { outdoorToStreams, PAUSE_GAP_SEC } from "./index";
import type { OutdoorActivity } from "./activityImport";
import type { TrackPoint } from "./gpx";

const rider = { massKg: 85, cda: 0.32, crr: 0.004, eta: 0.97 };
const weather = { temperatureC: 20, seaLevelHpa: 1013, relHumidity: 0.5, windSpeedMs: 0, windFromDeg: 0 };
/** Gerade Strecke nach Osten, 8 m/s, 200 W gemessen, HF 140 */
function segment(t0: number, sec: number, lon0: number): TrackPoint[] {
  const dLon = 8 / (111_320 * Math.cos((48 * Math.PI) / 180));
  return Array.from({ length: sec }, (_, i) => ({ lat: 48, lon: lon0 + i * dLon, ele: 100, time: t0 + i * 1000, power: 200, hr: 140, cadence: 90, speed: 8 }));
}

describe("Outdoor-Import: Pausen", () => {
  it("Auto-Pause/Café-Stopp (Lücke ohne Bewegung) wird ausgelassen, nicht mit Fantasiewerten gefüllt", () => {
    const a = segment(0, 600, 8);
    const last = a[a.length - 1]!;
    const b = segment(last.time! + 1_800_000, 600, last.lon); // 30 min spaeter, gleicher Ort
    const act: OutdoorActivity = { name: "Mit Pause", source: { kind: "file" }, points: [...a, ...b], recorded: true, hasPower: true };
    const o = outdoorToStreams(act, rider as never, weather as never);
    expect(o.streams.power.length).toBeGreaterThan(1190);
    expect(o.streams.power.length).toBeLessThan(1210);
    const km = Array.from(o.streams.speed).reduce((s: number, v: number) => s + v / 3.6, 0) / 1000;
    expect(km).toBeGreaterThan(9); expect(km).toBeLessThan(10.2); // 2 × 600 s × 8 m/s = 9,6 km
    expect(Math.max(...Array.from(o.streams.power).slice(590, 610))).toBeLessThanOrEqual(200);
  });

  it("GPS-Lücke mit Bewegung (Tunnel) wird weiter interpoliert", () => {
    const a = segment(0, 300, 8);
    const last = a[a.length - 1]!;
    const dLon = 8 / (111_320 * Math.cos((48 * Math.PI) / 180));
    const b = segment(last.time! + 60_000, 300, last.lon + 60 * dLon); // 60 s ohne Punkte, aber 480 m weiter
    const o = outdoorToStreams({ name: "Tunnel", source: { kind: "file" }, points: [...a, ...b], recorded: true, hasPower: true }, rider as never, weather as never);
    expect(o.streams.power.length).toBeGreaterThan(650);
    expect(PAUSE_GAP_SEC).toBeGreaterThanOrEqual(5);
  });
});
