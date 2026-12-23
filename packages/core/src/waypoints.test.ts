import { describe, expect, it } from "vitest";
import { insertIndexOnTrack, insertWaypoint, midpoint, moveWaypoint, type LatLon } from "./waypoints";

const A: LatLon = [48, 8], B: LatLon = [48, 8.1], C: LatLon = [48, 8.2], D: LatLon = [48, 8.3];

describe("Wegpunkte", () => {
  it("verschieben: nach oben, nach unten, Ränder und ungültige Indizes", () => {
    expect(moveWaypoint([A, B, C], 2, 1)).toEqual([A, C, B]);
    expect(moveWaypoint([A, B, C], 0, 1)).toEqual([B, A, C]);
    expect(moveWaypoint([A, B, C, D], 3, 0)).toEqual([D, A, B, C]); // Drag & Drop über mehrere Plätze
    expect(moveWaypoint([A, B, C], 0, -1)).toEqual([A, B, C]);
    expect(moveWaypoint([A, B, C], 2, 3)).toEqual([A, B, C]);
    expect(moveWaypoint([A, B, C], 1, 1)).toEqual([A, B, C]);
    const src = [A, B, C];
    moveWaypoint(src, 0, 2);
    expect(src).toEqual([A, B, C]); // unveraendert (rein)
  });

  it("einfügen: an Position, begrenzt auf 30 Punkte, Mittelpunkt", () => {
    expect(insertWaypoint([A, C], 1, B)).toEqual([A, B, C]);
    expect(insertWaypoint([A, B], 5, C)).toEqual([A, B, C]);
    expect(insertWaypoint([A, B], -3, C)).toEqual([C, A, B]);
    const full = Array.from({ length: 30 }, (_, i) => [48, 8 + i / 100] as LatLon);
    expect(insertWaypoint(full, 3, A)).toBe(full);
    expect(midpoint(A, C)).toEqual([48, 8.1]);
  });

  it("Klick auf die Route: Punkt landet zwischen den richtigen Pins", () => {
    // Route A → B → C → D als dichte Linie
    const track: LatLon[] = Array.from({ length: 31 }, (_, i) => [48, 8 + i / 100]);
    const pins = [A, B, C, D];
    expect(insertIndexOnTrack(pins, track, [48.0005, 8.05])).toBe(1); // zwischen A und B
    expect(insertIndexOnTrack(pins, track, [47.9995, 8.25])).toBe(3); // zwischen C und D
    expect(insertIndexOnTrack(pins, track, [48, 8.0])).toBe(1); // nie vor dem Start
    expect(insertIndexOnTrack(pins, track, [48, 8.3])).toBe(3); // nie nach dem Ziel
  });

  it("Rundkurs: Klick auf das Rückweg-Stück hängt hinten an", () => {
    const track: LatLon[] = [...Array.from({ length: 21 }, (_, i) => [48, 8 + i / 100] as LatLon), ...Array.from({ length: 20 }, (_, i) => [48 - (i + 1) / 1000, 8.2 - (i + 1) / 100] as LatLon)];
    const pins = [A, B, C];
    expect(insertIndexOnTrack(pins, track, [47.99, 8.1], true)).toBe(3);
    expect(insertIndexOnTrack(pins, track, [48, 8.15], true)).toBe(2);
  });

  it("Rundkurs mit Pins, die auf dem Rückweg liegen: Zuordnung läuft vorwärts", () => {
    // Hin- und Rückweg auf derselben Straße: A → C → zurück nach A, Pin B liegt auf dem Rückweg
    const out: LatLon[] = Array.from({ length: 21 }, (_, i) => [48, 8 + i / 100]);
    const track = [...out, ...out.slice(0, -1).reverse()];
    const pins: LatLon[] = [A, C, B];
    // Klick bei 8,15 auf dem Hinweg liegt zwischen A und C (Index 1), nicht zwischen C und B
    expect(insertIndexOnTrack(pins, track, [48, 8.05], true)).toBe(1);
  });
});
