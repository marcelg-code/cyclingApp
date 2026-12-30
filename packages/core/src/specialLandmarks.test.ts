import { describe, expect, it } from "vitest";
import { SPECIAL_LANDMARKS, specialsNear } from "./specialLandmarks";
import { TrackFrame, buildSurroundings, nextHighlight, placeSurroundings, type OsmFeature } from "./surroundings";

/** gerade Spur nach Osten (alle 10 m) */
function straight(lengthM: number, lat: number, lon: number): number[][] {
  const k = 111_320 * Math.cos((lat * Math.PI) / 180);
  return Array.from({ length: Math.round(lengthM / 10) + 1 }, (_, i) => [lat, lon + (i * 10) / k, 480]);
}

describe("Sondermodelle bekannter Bauwerke", () => {
  // durch Ulm: 55 m suedlich am Muenster vorbei (Muenster links)
  const ulm = straight(1500, 48.398, 9.985);
  it("Repertoire: eindeutige IDs, plausible Masse; Vorfilter nur in der Naehe", () => {
    expect(new Set(SPECIAL_LANDMARKS.map((s) => s.id)).size).toBe(SPECIAL_LANDMARKS.length);
    for (const s of SPECIAL_LANDMARKS) { expect(s.top).toBeGreaterThanOrEqual(s.h); expect(s.visibleM).toBeGreaterThan(s.radiusM); }
    expect(specialsNear(ulm).map((s) => s.id)).toEqual(["ulm-minster"]);
    expect(specialsNear(straight(1500, 47.9, 8.0))).toEqual([]);
  });
  it("OSM-Kirche am richtigen Ort wird zum Sondermodell, andere bleiben Basis-Objekte", () => {
    const f = new TrackFrame(ulm);
    const at = (s: number, d: number) => { const p = f.at(s); return f.latLon(p.x + p.ty * d, p.y - p.tx * d); };
    const [mx, my] = f.xy(48.3985, 9.9925);
    const ms = f.passes(mx, my, 200)[0]!;
    const rect = (s0: number, s1: number, d0: number, d1: number) => [at(s0, d0), at(s1, d0), at(s1, d1), at(s0, d1), at(s0, d0)];
    const feats: OsmFeature[] = [
      { id: 1, type: "way", tags: { building: "church", amenity: "place_of_worship", religion: "christian", name: "Ulmer Münster" }, geom: rect(ms.s - 60, ms.s + 60, ms.d - 20, ms.d + 25) },
      { id: 2, type: "way", tags: { building: "church", amenity: "place_of_worship", religion: "christian", name: "St. Georg" }, geom: rect(1200, 1230, 15, 30) },
    ];
    const s = buildSurroundings("u", ulm, feats, 1);
    const m = s.items.find((i) => i.special === "ulm-minster")!;
    expect(m).toMatchObject({ kind: "church", name: "Ulmer Münster", top: 161.5, rank: 3 });
    expect(m.d0).toBeLessThan(0); // links
    expect(s.items.find((i) => i.name === "St. Georg")!.special).toBeUndefined();
    expect(placeSurroundings({ lengthM: 3000, turnaroundM: 1500 }, s).highlights.filter((i) => i.special === "ulm-minster")).toHaveLength(2);
  });
  it("fehlt das Bauwerk in den Daten, wird es ergaenzt (sichtbar von der Strecke)", () => {
    const s = buildSurroundings("u", ulm, [], 1);
    const m = s.items.filter((i) => i.special === "ulm-minster");
    expect(m).toHaveLength(1);
    expect(m[0]!.kind).toBe("church");
    // weit weg: nichts
    expect(buildSurroundings("x", straight(1500, 48.30, 9.80), [], 1).items.some((i) => i.special)).toBe(false);
  });
  it("Sondermodell wird doppelt so frueh angekuendigt (weithin sichtbar)", () => {
    const p = placeSurroundings({ lengthM: 1500 }, buildSurroundings("u", ulm, [], 1));
    const m = p.highlights.find((i) => i.special === "ulm-minster")!;
    const mid = (m.x0 + m.x1) / 2;
    expect(nextHighlight(p, mid - 500)!.it.special).toBe("ulm-minster");
    expect(nextHighlight(p, mid - 650)).toBeNull();
  });
});
