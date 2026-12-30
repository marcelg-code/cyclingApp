import { describe, expect, it } from "vitest";
import { newBike, type Bike } from "./bike";
import { bikeLook } from "./bikeArt";
import { bikeDuel, bikeOdometer, bikeStats, markServiced, serviceStatus, upgradeSuggestions } from "./bikeGarage";
import { VIRTUAL_ROUTES } from "./virtualRoutes";
import type { RideRecord } from "./aggregate";

const ride = (id: string, bikeId: string | undefined, km: number, sec: number, at: number, source: RideRecord["source"] = "live") =>
  ({ id, startedAt: at, source, summary: { distanceKm: km, durationSec: sec }, ...(bikeId ? { bike: { id: bikeId, name: "x" } } : {}) }) as unknown as RideRecord;

describe("Spielwerte", () => {
  it("liegen in 0–100 und ordnen die Radtypen sinnvoll", () => {
    const tt = bikeStats(newBike("tt", "a"), 75), city = bikeStats(newBike("city", "b"), 75), sb = bikeStats(newBike("superbike", "c"), 75);
    for (const s of [tt, city, sb]) for (const v of Object.values(s)) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(100); }
    expect(tt.aero).toBeGreaterThan(80);
    expect(city.aero).toBeLessThan(15);
    expect(sb.climb).toBeGreaterThan(city.climb + 50);
    expect(tt.overall).toBeGreaterThan(city.overall);
  });
});

describe("Upgrade-Tipps", () => {
  it("Stadtrad: bessere Reifen und Position, je Teil nur ein Vorschlag, Kette ans Ende", () => {
    const u = upgradeSuggestions({ ...newBike("city", "c"), drivetrain: "dirty" }, 75, 10);
    expect(u.length).toBeGreaterThan(2);
    expect(new Set(u.map((x) => x.part)).size).toBe(u.length);
    expect(u.find((x) => x.part === "tyres")?.patch.tyres).toBe("race");
    expect(u.find((x) => x.part === "position")?.patch.position).toBe("hoods");
    const chain = u.findIndex((x) => x.part === "drivetrain");
    expect(chain).toBe(u.length - 1);
    expect(u[chain]!.outdoorOnly).toBe(true);
    for (const x of u) expect(Math.max(x.flatGain, x.climbGain)).toBeGreaterThanOrEqual(0.1);
  });
  it("eigene Messwerte: keine Tipps zu Teilen, die sie ersetzen", () => {
    const b: Bike = { ...newBike("road", "r"), cdaOverride: 0.3, crrOverride: 0.004 };
    expect(upgradeSuggestions(b, 75, 10).some((x) => x.part === "wheels" || x.part === "tyres" || x.part === "position")).toBe(false);
  });
});

describe("Duell", () => {
  it("Zeitfahrrad schlägt Stadtrad in der Ebene, gleiche Räder = unentschieden", () => {
    const flat = VIRTUAL_ROUTES.find((r) => r.id === "seenrunde")!;
    const d = bikeDuel(newBike("tt", "a"), newBike("city", "b"), flat, 200, 75);
    expect(d.winner).toBe("a");
    expect(d.timeB - d.timeA).toBeCloseTo(d.gapSec, 6);
    expect(d.gapSec).toBeGreaterThan(60);
    expect(d.gapM).toBeGreaterThan(500);
    expect(bikeDuel(newBike("road", "x"), newBike("road", "y"), flat, 200, 75).winner).toBe("tie");
  });
});

describe("Kilometerzähler und Wartung", () => {
  const rides = [ride("1", "r", 30, 3600, 100), ride("2", "r", 45.5, 5400, 300), ride("3", "g", 20, 1800, 200), ride("4", undefined, 50, 3600, 50), ride("5", "r", 99, 3600, 400, "demo")];
  it("zählt nur Fahrten des Rads (ohne Demo) plus Start-Kilometer", () => {
    const o = bikeOdometer({ id: "r", startKm: 1000 }, rides);
    expect(o).toEqual({ km: 1075.5, hours: 2.5, rides: 2, longestKm: 45.5, lastRideAt: 300 });
    expect(bikeOdometer({ id: "neu" }, rides)).toEqual({ km: 0, hours: 0, rides: 0, longestKm: 0 });
  });
  it("Wartung: ok → bald → fällig, Erledigt setzt zurück", () => {
    const b = newBike("road", "r");
    let s = serviceStatus(b, { km: 200, hours: 6 });
    expect(s.find((x) => x.id === "chainLube")).toMatchObject({ state: "ok", left: 100 });
    s = serviceStatus(b, { km: 250, hours: 13 });
    expect(s.find((x) => x.id === "chainLube")!.state).toBe("soon");
    expect(s.find((x) => x.id === "sweat")!.state).toBe("soon");
    s = serviceStatus(b, { km: 320, hours: 16 });
    expect(s.find((x) => x.id === "chainLube")!.state).toBe("due");
    const done = markServiced(b, "chainLube", { km: 320, hours: 16 });
    expect(done.service?.chainLube).toBe(320);
    expect(serviceStatus(done, { km: 330, hours: 16 }).find((x) => x.id === "chainLube")).toMatchObject({ state: "ok", used: 10 });
    // Zaehlerstand der Wartung ueber dem aktuellen (z. B. Fahrt geloescht): nie negativ
    expect(serviceStatus(done, { km: 100, hours: 1 }).find((x) => x.id === "chainLube")!.used).toBe(0);
  });
});

describe("Lackierung", () => {
  it("Akzent und Lack-Stil nur mit gültigen Werten", () => {
    const b = newBike("road", "r");
    expect(bikeLook({ ...b, accent: "#123456", finish: "fade" })).toMatchObject({ accent: "#123456", finish: "fade" });
    expect(bikeLook({ ...b, accent: "red; x", finish: "neon" as never })).toMatchObject({ accent: "#f5f7fb", finish: "solid" });
  });
});
