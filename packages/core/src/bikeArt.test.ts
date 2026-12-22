import { describe, expect, it } from "vitest";
import { BIKE_TYPES, newBike, type BikeType } from "./bike";
import { BIKE_VISUALS, FRAME_COLORS, bikeLook, isFrameColor } from "./bikeArt";

const TYPES = Object.keys(BIKE_TYPES) as BikeType[];

describe("Rad-Optik", () => {
  it("jeder Radtyp hat eine eigene Optik mit gültigen Farben", () => {
    for (const t of TYPES) {
      const v = BIKE_VISUALS[t];
      expect(v, t).toBeTruthy();
      expect(isFrameColor(v.frame), t).toBe(true);
      expect(isFrameColor(v.accent), t).toBe(true);
    }
    // die Typen unterscheiden sich sichtbar (Lenker, Rahmen oder Anbauteile)
    const sig = TYPES.map((t) => { const v = BIKE_VISUALS[t]; return `${v.bar}|${v.frameShape}|${v.fenders}|${v.rack}|${v.suspension}|${v.frame}`; });
    expect(new Set(sig).size).toBe(TYPES.length);
    expect(FRAME_COLORS.every(isFrameColor)).toBe(true);
  });

  it("Einstellungen der Garage sind am Rad zu sehen", () => {
    const road = bikeLook(newBike("road", "b1"));
    const deep = bikeLook({ ...newBike("road", "b1"), wheels: "deep" });
    expect(deep.rim).toBeGreaterThan(road.rim * 2);
    const gravel = bikeLook({ ...newBike("road", "b1"), tyres: "gravel" });
    const mtb = bikeLook({ ...newBike("road", "b1"), tyres: "mtb" });
    expect(gravel.tyre).toBeGreaterThan(road.tyre);
    expect(mtb.tyre).toBeGreaterThan(gravel.tyre);
    // Zeitfahrposition: Aufleger auch am Rennrad, Oberkörper tief
    const tt = bikeLook({ ...newBike("road", "b1"), position: "tt" });
    expect(tt.clipOns).toBe(true);
    expect(road.clipOns).toBe(false);
    expect(tt.torso).toBeLessThan(road.torso);
    expect(bikeLook(newBike("city", "b2")).torso).toBeGreaterThan(road.torso);
    // Zeitfahrrad mit Scheibe hinten
    expect(bikeLook(newBike("tt", "b3")).discRear).toBe(true);
    expect(road.discRear).toBe(false);
  });

  it("eigene Rahmenfarbe nur als gültiges Hex, sonst Vorlage", () => {
    expect(bikeLook({ ...newBike("road", "b1"), color: "#ff8519" }).frame).toBe("#ff8519");
    for (const bad of ["red", "#fff", "url(javascript:x)", "#12345g", "", " #ff8519", "#ff851900"]) {
      expect(bikeLook({ ...newBike("road", "b1"), color: bad }).frame, bad).toBe(BIKE_VISUALS.road.frame);
    }
    // unbekannter Typ aus einem alten/kaputten Profil fällt auf das Rennrad zurück
    expect(bikeLook({ ...newBike("road", "b1"), type: "rocket" as BikeType }).bar).toBe(BIKE_VISUALS.road.bar);
  });
});
