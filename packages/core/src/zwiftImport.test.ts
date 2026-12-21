import { describe, expect, it } from "vitest";
import { encodeFitActivity, decodeFit, FIT_SUB_SPORT } from "./fit";
import type { TrackPoint } from "./gpx";
import { MAX_GAP_SEC, ZWIFT_MANUFACTURER, parseIndoorFit, samplesToStreams, zwiftWorld } from "./zwiftImport";
import { defaultProfile, ftpAt } from "./profile";

const T0 = Date.UTC(2026, 10, 3, 17, 30, 0);

/** Zwift-artige Fahrt: 1 Hz, Watopia-Koordinaten, Strecke, Hoehe, optional Pause und Luecke. */
function zwiftPoints(o: { sec?: number; pauseAt?: number; pauseSec?: number; gapAt?: number; gps?: boolean; power?: (i: number) => number } = {}): TrackPoint[] {
  const sec = o.sec ?? 600;
  const pts: TrackPoint[] = [];
  let dist = 0, t = T0;
  for (let i = 0; i < sec; i++) {
    if (o.pauseAt === i) t += (o.pauseSec ?? 120) * 1000;
    if (o.gapAt !== undefined && i >= o.gapAt && i < o.gapAt + 2) { t += 1000; dist += 9; continue; } // 2 s ohne Messpunkt
    const v = 9; // m/s
    dist += v;
    const ele = 20 + Math.max(0, dist - 2000) * 0.05; // ab 2 km 5 % Anstieg
    pts.push({
      lat: o.gps === false ? NaN : -11.64 + dist * 1e-6, lon: o.gps === false ? NaN : 166.95,
      time: t, power: o.power ? o.power(i) : 200 + (i % 10), hr: 140, cadence: 90, speed: v, ele, distance: dist,
    });
    t += 1000;
  }
  return pts;
}
const zwiftFit = (pts: TrackPoint[]) => encodeFitActivity(pts, { manufacturer: ZWIFT_MANUFACTURER, sport: 2, subSport: FIT_SUB_SPORT.virtualActivity });

describe("Zwift-Import", () => {
  it("FIT-Decoder liefert auch Messpunkte ohne GPS, Strecke und Sportart", () => {
    const fit = decodeFit(zwiftFit(zwiftPoints({ sec: 30, gps: false })));
    expect(fit.manufacturer).toBe("Zwift");
    expect(fit.subSport).toBe(FIT_SUB_SPORT.virtualActivity);
    expect(fit.points).toHaveLength(0); // keine GPS-Punkte
    expect(fit.samples).toHaveLength(30);
    expect(fit.samples[29]!.distance).toBeCloseTo(270, 1);
  });

  it("erkennt die Zwift-Welt an den Koordinaten", () => {
    expect(zwiftWorld(-11.6, 166.9)).toBe("Watopia");
    expect(zwiftWorld(-10.8, 165.8)).toBe("Makuri Islands");
    expect(zwiftWorld(47.27, 11.4)).toBe("Innsbruck");
    expect(zwiftWorld(49.0, 8.4)).toBeNull(); // Karlsruhe ist keine Zwift-Welt
  });

  it("Watopia-Fahrt: gemessene Werte, Name, Strecke, Hoehe und Steigung", () => {
    const r = parseIndoorFit("2026-11-03-17-30-00.fit", zwiftFit(zwiftPoints({ sec: 600 })));
    expect(r).toMatchObject({ isZwift: true, world: "Watopia", name: "Zwift · Watopia", device: "Zwift", durationSec: 600, startedAt: T0, externalId: String(T0) });
    expect(r.distanceKm).toBeCloseTo(5.4, 1);
    expect(r.avgPower).toBe(205);
    expect(r.streams.speed[100]).toBeCloseTo(32.4, 1); // 9 m/s
    expect(r.streams.grade![500]).toBeCloseTo(5, 0); // Anstieg nach 2 km
    expect(r.streams.grade![100]).toBeCloseTo(0, 1);
    expect(Array.from(r.streams.target).every((t) => t === null)).toBe(true);
  });

  it("Pausen werden ausgelassen, kurze Luecken aufgefuellt", () => {
    const paused = parseIndoorFit("p.fit", zwiftFit(zwiftPoints({ sec: 300, pauseAt: 150, pauseSec: 600 })));
    expect(paused.durationSec).toBe(300); // 10 min Pause zaehlen nicht
    const gap = parseIndoorFit("g.fit", zwiftFit(zwiftPoints({ sec: 300, gapAt: 100 })));
    expect(gap.durationSec).toBe(300); // 2 s Luecke (≤ MAX_GAP_SEC) wird gehalten
    expect(MAX_GAP_SEC).toBe(5);
    const d = gap.streams.speed;
    expect(d[100]).toBeGreaterThan(0);
  });

  it("ohne GPS (z. B. Zwift im Trainingsmodus) geht es auch – ohne Welt", () => {
    const r = parseIndoorFit("x.fit", zwiftFit(zwiftPoints({ sec: 120, gps: false })));
    expect(r).toMatchObject({ isZwift: true, world: null, name: "Zwift-Fahrt", durationSec: 120 });
  });

  it("lehnt ungeeignete Dateien verstaendlich ab", () => {
    expect(() => parseIndoorFit("a.fit", new TextEncoder().encode("<gpx></gpx>"))).toThrow(/Keine FIT-Datei/);
    expect(() => parseIndoorFit("a.fit", zwiftFit(zwiftPoints({ sec: 40 })))).toThrow(/kürzer als 1 Minute/);
    expect(() => parseIndoorFit("a.fit", zwiftFit(zwiftPoints({ sec: 120, power: () => 0 })))).toThrow(/Keine Leistungsdaten/);
    const other = parseIndoorFit("garmin.fit", encodeFitActivity(zwiftPoints({ sec: 120 }), { manufacturer: 1 }));
    expect(other).toMatchObject({ isZwift: false, device: "Garmin" });
  });

  it("samplesToStreams ohne Strecke: Strecke aus dem Tempo", () => {
    const s = samplesToStreams(Array.from({ length: 100 }, (_, i) => ({ time: T0 + i * 1000, power: 150, speed: 10 })));
    expect(s.distanceM).toBeCloseTo(1000, -1);
    expect(s.streams.ele).toBeUndefined();
  });

  it("FTP zum Fahrtdatum (fuer nachtraeglich importierte Fahrten)", () => {
    const p = { ...defaultProfile(), ftpHistory: [{ date: "2026-03-01", watts: 230 }, { date: "2026-09-15", watts: 255 }, { date: "2026-01-10", watts: 220 }] };
    expect(ftpAt(p, Date.UTC(2026, 5, 1, 12))).toBe(230);
    expect(ftpAt(p, Date.UTC(2026, 8, 15, 12))).toBe(255);
    expect(ftpAt(p, Date.UTC(2025, 5, 1, 12))).toBe(220); // vor dem ersten Eintrag: erster Wert
    expect(ftpAt(p, Date.UTC(2026, 11, 20, 12))).toBe(255);
  });
});
