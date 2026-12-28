import { describe, expect, it } from "vitest";
import { decodeFit, encodeFitRide, fitSubSportFor, FIT_SUB_SPORT } from "./fit";
import { MAX_CURVE_SEC, downsample, fromBase64, packCurves, toBase64, unpackCurves } from "./rideCurves";
import type { RideStreams } from "./ride";

const streams = (n: number, hr = true): RideStreams => ({
  power: Array.from({ length: n }, (_, i) => 150 + (i % 60)),
  cadence: Array.from({ length: n }, (_, i) => 85 + (i % 7)),
  hr: Array.from({ length: n }, (_, i) => (hr ? 120 + Math.floor(i / 60) : 0)),
  speed: Array.from({ length: n }, () => 30.4),
  target: Array.from({ length: n }, () => null),
  ele: Array.from({ length: n }, (_, i) => 400 + i * 0.1),
});

describe("Verläufe kompakt (Handy-Ansicht)", () => {
  it("Base64 hin und zurück, auch mit Rest-Bytes; ungültige Zeichen → null", () => {
    for (const len of [0, 1, 2, 3, 4, 5, 257]) {
      const b = Uint8Array.from({ length: len }, (_, i) => (i * 37) & 255);
      expect(Array.from(fromBase64(toBase64(b))!)).toEqual(Array.from(b));
      expect(toBase64(b)).toBe(Buffer.from(b).toString("base64"));
    }
    expect(fromBase64("ab$=")).toBeNull();
    expect(fromBase64("abc")).toBeNull();
  });
  it("packen/entpacken: Werte bleiben, nur freigegebene Kanäle", () => {
    const st = streams(3600);
    const c = packCurves("r1", 1_700_000_000_000, st, { power: true, cadence: true, hr: false })!;
    expect(c.h).toBeUndefined(); // HF nur mit eigener Freigabe
    const u = unpackCurves(c);
    expect(u.power).toEqual(Array.from(st.power));
    expect(u.cadence).toEqual(Array.from(st.cadence));
    expect(u.speedKmh![0]).toBeCloseTo(30.4, 5);
    expect(u.ele![100]).toBeCloseTo(410, 1);
    expect(u.hr).toBeUndefined();
    // Groesse: 1 h mit Leistung, Tempo, Hoehe, Trittfrequenz ≈ 7 B/s → ~34 kB Base64
    expect(JSON.stringify(c).length).toBeLessThan(40_000);
    const withHr = packCurves("r1", 0, st, { power: false, cadence: false, hr: true })!;
    expect(withHr.p).toBeUndefined();
    expect(unpackCurves(withHr).hr![120]).toBe(122);
  });
  it("nichts freigegeben, leer, zu lang oder HF nie gemessen", () => {
    expect(packCurves("r", 0, streams(10), { power: false, cadence: false, hr: false })).toBeNull();
    expect(packCurves("r", 0, streams(0), { power: true, cadence: true, hr: true })).toBeNull();
    expect(packCurves("r", 0, streams(MAX_CURVE_SEC + 1), { power: true, cadence: false, hr: false })).toBeNull();
    expect(packCurves("r", 0, streams(60, false), { power: false, cadence: true, hr: true })!.h).toBeUndefined();
  });
  it("falsche Länge eines Kanals wird verworfen (kein Lesen über das Ende)", () => {
    const c = packCurves("r", 0, streams(100), { power: true, cadence: true, hr: true })!;
    expect(unpackCurves({ ...c, sec: 101 }).power).toBeUndefined();
  });
  it("Ausdünnen für Diagramme: höchstens max Punkte, Spitzen bleiben", () => {
    const v = Array.from({ length: 7200 }, (_, i) => (i === 3001 ? 900 : 200));
    const d = downsample(v, 600);
    expect(d.length).toBeLessThanOrEqual(600);
    expect(Math.max(...d.map((x) => x.max))).toBe(900);
    expect(d[0]!.avg).toBe(200);
  });
});

describe("FIT-Aktivität (Export)", () => {
  it("lesbar mit dem eigenen Decoder: Zeit, Leistung, HF, Trittfrequenz, Tempo, Strecke, Sportart, CRC", () => {
    const st = streams(1800);
    const start = Date.UTC(2026, 11, 20, 17, 0, 0);
    const bytes = encodeFitRide({ startedAt: start, sec: 1800, power: st.power, hr: st.hr, cadence: st.cadence, speedKmh: st.speed, ele: st.ele, ftp: 250, np: 190, tss: 45.3, intensityFactor: 0.76, subSport: FIT_SUB_SPORT.virtualActivity });
    const f = decodeFit(bytes);
    expect(f.crcOk).toBe(true);
    expect(f.fileType).toBe(4);
    expect(f.sport).toBe(2);
    expect(f.subSport).toBe(58);
    expect(f.samples).toHaveLength(1800);
    expect(f.samples[0]!.time).toBe(start);
    expect(f.samples[1799]!.time).toBe(start + 1799_000);
    expect(f.samples[42]).toMatchObject({ power: 192, hr: 120, cadence: 85 });
    expect(f.samples[10]!.speed).toBeCloseTo(30.4 / 3.6, 2);
    expect(f.samples[1799]!.distance!).toBeCloseTo((1800 * 30.4) / 3.6, -1);
    expect(f.points).toHaveLength(0); // kein GPS
  });
  it("ohne HF/Trittfrequenz: Felder ungültig statt 0", () => {
    const f = decodeFit(encodeFitRide({ startedAt: Date.UTC(2026, 0, 1), sec: 60, power: Array(60).fill(200) }));
    expect(f.samples[5]!.hr).toBeUndefined();
    expect(f.samples[5]!.cadence).toBeUndefined();
    expect(f.samples[5]!.power).toBe(200);
  });
  it("FIT-Art je Fahrt: Outdoor = Straße, Strecke/Zwift = virtuell, sonst Indoor", () => {
    expect(fitSubSportFor({ source: "outdoor" })).toBe(7);
    expect(fitSubSportFor({ source: "live", route: { id: "x" } })).toBe(58);
    expect(fitSubSportFor({ source: "import", external: { kind: "zwift" } })).toBe(58);
    expect(fitSubSportFor({ source: "live" })).toBe(6);
  });
});
