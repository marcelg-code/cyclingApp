import { describe, expect, it } from "vitest";
import { LIVE_EXTRAPOLATE_MAX_SEC, OWN_ROUTE_LABEL, fmtLiveDuration, liveKm, livePosM, liveSnapshot, ridersOnRoute } from "./live";

const base = { distM: 24_137, speedMs: 8.61, elapsedSec: 3127, mode: "workout" as const, paused: false, workoutName: "Sweet Spot 2 × 15", routeId: "kehrenberg", routeName: "Kehrenberg", power3s: 213.4 };

describe("Live-Schnappschuss (Gemeinsam fahren)", () => {
  it("rundet grob und enthält standardmäßig weder Watt noch HF oder Gewicht", () => {
    const s = liveSnapshot(base, { watts: false });
    expect(s).toEqual({ km: 24.1, kmh: 31, sec: 3120, mode: "workout", paused: false, name: "Sweet Spot 2 × 15 · Kehrenberg", route: "kehrenberg" });
    expect(Object.keys(s).sort()).toEqual(["km", "kmh", "mode", "name", "paused", "route", "sec"]);
  });
  it("Watt nur mit Freigabe, auf 5 W gerundet; Name gekürzt und ohne Steuerzeichen", () => {
    const s = liveSnapshot({ ...base, workoutName: "A\u0007".padEnd(90, "x") }, { watts: true });
    expect(s.watts).toBe(215);
    expect(s.name!.length).toBeLessThanOrEqual(60);
    expect(s.name).not.toMatch(/\u0007/);
  });
  it("Pause: Tempo 0; ungültige Werte werden begrenzt", () => {
    expect(liveSnapshot({ ...base, paused: true }, { watts: false }).kmh).toBe(0);
    const s = liveSnapshot({ ...base, distM: -5, speedMs: Number.NaN, elapsedSec: -1 }, { watts: true });
    expect(s).toMatchObject({ km: 0, kmh: 0, sec: 0 });
  });
  it("Distanz zwischen den Updates fortschreiben – höchstens 30 s, nicht in der Pause", () => {
    const r = { km: 10, kmh: 36, paused: false, ageSec: 0 };
    expect(liveKm(r, 10)).toBeCloseTo(10.1, 5);
    expect(liveKm({ ...r, ageSec: 25 }, 20)).toBeCloseTo(10 + (36 / 3600) * LIVE_EXTRAPOLATE_MAX_SEC, 5);
    expect(liveKm({ ...r, paused: true }, 10)).toBe(10);
  });
  it("eigene (GPS-)Strecken bleiben privat: keine Kennung, kein Name – nur „Eigene Strecke“", () => {
    const s = liveSnapshot({ ...base, workoutName: undefined, mode: "free", routeId: "user-8f3a", routeName: "Runde ab Zuhause Musterweg 5" }, { watts: false });
    expect(s.route).toBeUndefined();
    expect(s.name).toBe(OWN_ROUTE_LABEL);
    expect(JSON.stringify(s)).not.toContain("Musterweg");
    const w = liveSnapshot({ ...base, routeId: "user-8f3a", routeName: "Zuhause" }, { watts: false });
    expect(w.name).toBe(`Sweet Spot 2 × 15 · ${OWN_ROUTE_LABEL}`);
    // freie Fahrt auf eingebauter Strecke: nur der Streckenname
    expect(liveSnapshot({ ...base, workoutName: undefined, mode: "free" }, { watts: false })).toMatchObject({ name: "Kehrenberg", route: "kehrenberg" });
  });
  it("Position auf der Runde: fortgeschrieben, über Runden hinweg modulo Streckenlänge", () => {
    const r = { km: 10.5, kmh: 36, paused: false, ageSec: 0 };
    expect(livePosM(r, 0, 4000)).toBeCloseTo(2500, 5); // 10,5 km auf 4-km-Runde = 3. Runde bei 2,5 km
    expect(livePosM(r, 10, 4000)).toBeCloseTo(2600, 5);
    expect(livePosM({ ...r, km: 0 }, 0, 4000)).toBe(0);
    expect(livePosM(r, 0, 0)).toBe(0); // ungültige Länge
  });
  it("Mitfahrer auf derselben Strecke (nur mit Werten)", () => {
    const a = { route: "kehrenberg", km: 1 }, b = { route: "seenrunde", km: 2 }, c = { route: "kehrenberg" }, d = { km: 4 };
    expect(ridersOnRoute([a, b, c, d], "kehrenberg")).toEqual([a]);
    expect(ridersOnRoute([a, b], "user-1")).toEqual([]);
  });
  it("Fahrzeit kurz formatiert", () => {
    expect(fmtLiveDuration(3127)).toBe("52 min");
    expect(fmtLiveDuration(3900)).toBe("1:05 h");
    expect(fmtLiveDuration(125)).toBe("2 min");
  });
});
