import { describe, expect, it } from "vitest";
import {
  COVER_CLASSES, TrackFrame, buildSurroundings, classifyOsm, coverAt, itemsInWindow, nextHighlight, osmColour, placeSurroundings,
  surroundingsInfo, surroundingsQueryLine, townAt, trackSig, placeKind, type OsmFeature, type PlacedItem, type PlacedSurroundings, type RouteSurroundings,
} from "./surroundings";
import { demoOsmFeatures } from "./surroundingsDemo";
import { courseFromLegs } from "./virtualRoutes";
import { makeUserRoute, routePoints, virtualFromUserRoute } from "./userRoutes";
import type { LatLon } from "./waypoints";

/** gerade Spur nach Osten (alle 10 m) */
function straight(lengthM: number, lat = 48, lon = 8): number[][] {
  const k = 111_320 * Math.cos((lat * Math.PI) / 180);
  return Array.from({ length: Math.round(lengthM / 10) + 1 }, (_, i) => [lat, lon + (i * 10) / k, 300]);
}
function helpers(track: number[][]) {
  const f = new TrackFrame(track);
  const at = (s: number, d: number): LatLon => { const p = f.at(s); return f.latLon(p.x + p.ty * d, p.y - p.tx * d); };
  const rect = (s0: number, s1: number, d0: number, d1: number): LatLon[] => [at(s0, d0), at(s1, d0), at(s1, d1), at(s0, d1), at(s0, d0)];
  let id = 1;
  const way = (tags: Record<string, string>, g: LatLon[]): OsmFeature => ({ id: id++, type: "way", tags, geom: g });
  const node = (tags: Record<string, string>, s: number, d: number): OsmFeature => ({ id: id++, type: "node", tags, pt: at(s, d) });
  return { f, at, rect, way, node };
}
const code = (c: (typeof COVER_CLASSES)[number]) => String.fromCharCode(97 + COVER_CLASSES.indexOf(c));

describe("Umgebung: OSM-Objekte einordnen", () => {
  it("Gebäude, Wahrzeichen, Flächen, Gewässer, Bäume", () => {
    expect(classifyOsm({ building: "house" })).toEqual({ t: "building", style: "house" });
    expect(classifyOsm({ building: "yes", "building:levels": "6" })).toEqual({ t: "building", style: "apartments" });
    expect(classifyOsm({ building: "church", amenity: "place_of_worship" })).toEqual({ t: "building", style: "public", landmark: "church" });
    expect(classifyOsm({ amenity: "place_of_worship", name: "Waldkapelle" })).toEqual({ t: "landmark", kind: "chapel" });
    expect(classifyOsm({ amenity: "place_of_worship", religion: "muslim" })).toBeNull();
    expect(classifyOsm({ "generator:source": "wind", power: "generator" })).toEqual({ t: "landmark", kind: "windturbine" });
    expect(classifyOsm({ man_made: "tower", "tower:type": "communication" })).toEqual({ t: "landmark", kind: "commtower" });
    expect(classifyOsm({ man_made: "tower", "tower:type": "communication", location: "roof" })).toBeNull(); // Dachantenne
    expect(classifyOsm({ man_made: "mast", height: "8" })).toBeNull();
    expect(classifyOsm({ historic: "memorial", memorial: "stolperstein", name: "X" })).toBeNull();
    expect(classifyOsm({ historic: "memorial" })).toBeNull(); // namenlose Tafel
    expect(classifyOsm({ historic: "memorial", memorial: "statue", name: "Y" })).toEqual({ t: "landmark", kind: "statue" });
    expect(classifyOsm({ tourism: "artwork", artwork_type: "mural" })).toBeNull();
    expect(classifyOsm({ tourism: "artwork" })).toEqual({ t: "landmark", kind: "sculpture" });
    expect(classifyOsm({ tourism: "attraction" })).toBeNull(); // ohne Namen nichts zu zeigen
    expect(classifyOsm({ landuse: "forest" })).toEqual({ t: "cover", cover: "forest" });
    expect(classifyOsm({ leisure: "park" })).toEqual({ t: "cover", cover: "park" });
    expect(classifyOsm({ natural: "water", water: "lake" })).toEqual({ t: "cover", cover: "water" });
    expect(classifyOsm({ waterway: "river" })).toEqual({ t: "waterway", width: 16 });
    expect(classifyOsm({ waterway: "stream", tunnel: "culvert" })).toBeNull();
    expect(classifyOsm({ natural: "tree" })).toEqual({ t: "tree" });
    expect(classifyOsm({ building: "roof" })).toBeNull();
    expect(classifyOsm({ building: "house", location: "underground" })).toBeNull();
  });
  it("Farben aus building:colour", () => {
    expect(osmColour("#ABC")).toBe("#aabbcc");
    expect(osmColour("#a1b2c3")).toBe("#a1b2c3");
    expect(osmColour("Light Grey")).toBe("#d0d2d4");
    expect(osmColour("url(javascript:x)")).toBeUndefined();
  });
});

describe("Umgebung: Spur als Bezugssystem", () => {
  it("rechts/links in Fahrtrichtung, mehrere Vorbeifahrten", () => {
    const track = straight(1000);
    const { f, at } = helpers(track);
    const [x, y] = f.xy(...at(300, 20));
    const p = f.passes(x, y, 60);
    expect(p).toHaveLength(1);
    expect(p[0]!.s).toBeCloseTo(300, 0);
    expect(p[0]!.d).toBeCloseTo(20, 0);
    const [x2, y2] = f.xy(...at(300, -20));
    expect(f.passes(x2, y2, 60)[0]!.d).toBeCloseTo(-20, 0);
    expect(f.passes(x2, y2, 10)).toHaveLength(0);
    // hin und auf derselben Strasse zurueck: zwei Treffer, auf dem Rueckweg auf der anderen Seite
    const back = [...track, ...[...track].reverse().slice(1)];
    const fb = new TrackFrame(back);
    const q = fb.passes(...fb.xy(...at(300, 20)), 60);
    expect(q).toHaveLength(2);
    expect(q[0]!.d).toBeCloseTo(20, 0);
    expect(q[1]!.d).toBeCloseTo(-20, 0);
    expect(q[1]!.s).toBeCloseTo(1700, 0);
  });
});

describe("Umgebung aufbauen", () => {
  const track = straight(2000);
  const h = helpers(track);
  const feats: OsmFeature[] = [
    h.way({ building: "house" }, h.rect(100, 120, 15, 27)),
    h.way({ building: "house" }, h.rect(200, 212, -3, -10)), // zu nah → nach aussen geschoben
    h.way({ building: "house" }, h.rect(300, 320, -8, 8)), // Spur fuehrt hindurch → weg
    h.way({ building: "house" }, h.rect(400, 420, 80, 95)), // zu weit weg
    h.way({ building: "yes" }, h.rect(450, 453, 10, 13)), // < 18 m² → weg
    h.way({ building: "church", amenity: "place_of_worship", name: "St. Peter" }, h.rect(600, 630, 12, 26)),
    h.node({ amenity: "place_of_worship", name: "St. Peter" }, 615, 19), // derselbe Ort als Knoten → doppelt, weg
    ...[0, 4, 8, 12, 16].map((k) => h.node({ historic: "memorial", memorial: "statue", name: `Figur ${k}` }, 700 + k, 10)),
    h.node({ historic: "memorial", memorial: "stolperstein", name: "Stein" }, 720, -8),
    h.node({ "generator:source": "wind" }, 900, 400),
    h.way({ landuse: "forest", name: "Hardtwald" }, h.rect(500, 800, -6, -300)),
    { id: 99, type: "relation", tags: { leisure: "park", name: "Stadtpark" }, rings: [[h.at(1200, 5), h.at(1400, 5), h.at(1400, 200)], [h.at(1400, 200), h.at(1200, 200), h.at(1200, 5)]] },
    h.way({ waterway: "river", name: "Dreisam" }, [h.at(1000, -300), h.at(1000, 300)]),
    h.node({ natural: "tree", leaf_type: "needleleaved" }, 1500, 9),
  ];
  const s = buildSurroundings("r1", track, feats, 1);

  it("Gebäude mit Lage entlang/quer, zu nah nach aussen, Durchfahrt und Ferne weg", () => {
    const b = s.items.filter((i) => i.kind === "building");
    expect(b).toHaveLength(2);
    expect(b[0]).toMatchObject({ style: "house", roof: expect.any(Number) });
    expect(b[0]!.s0).toBeCloseTo(100, 0); expect(b[0]!.s1).toBeCloseTo(120, 0);
    expect(b[0]!.d0).toBeCloseTo(15, 0); expect(b[0]!.d1).toBeCloseTo(27, 0);
    expect(b[1]!.d0).toBeCloseTo(-7.5, 1); expect(b[1]!.d1).toBeCloseTo(-14.5, 0);
  });
  it("Kirche mit Grundriss (Knoten am selben Ort entfällt), kleine Wahrzeichen ausgedünnt, Gedenksteine weg", () => {
    const ch = s.items.filter((i) => i.kind === "church");
    expect(ch).toHaveLength(1);
    expect(ch[0]).toMatchObject({ name: "St. Peter", rank: 3 });
    expect(ch[0]!.s1 - ch[0]!.s0).toBeCloseTo(30, 0);
    expect(s.items.filter((i) => i.kind === "statue")).toHaveLength(1);
    expect(s.items.some((i) => i.name === "Stein")).toBe(false);
    const wt = s.items.find((i) => i.kind === "windturbine")!;
    expect(wt.d0).toBeGreaterThan(380);
    expect(wt.h).toBeGreaterThan(80);
  });
  it("Flächen links/rechts (auch Relation aus ungeordneten Teilen), Schilder, Brücke mit Wasser", () => {
    expect(s.coverL.length).toBe(Math.ceil(s.lengthM / 10));
    expect(s.coverL[60]).toBe(code("forest"));
    expect(s.coverR[60]).toBe(code("none"));
    expect(s.coverR[130]).toBe(code("park"));
    expect(s.coverL[130]).toBe(code("none"));
    const signs = s.items.filter((i) => i.kind === "sign");
    expect(signs.map((i) => [i.name, Math.sign(i.d0)])).toEqual([["Hardtwald", -1], ["Stadtpark", 1]]);
    const br = s.items.find((i) => i.kind === "bridge")!;
    expect(br).toMatchObject({ name: "Dreisam", d0: 0, d1: 0 });
    expect((br.s0 + br.s1) / 2).toBeCloseTo(1000, 0);
    expect(s.coverL[100]).toBe(code("water"));
    expect(s.coverR[100]).toBe(code("water"));
    const tree = s.items.find((i) => i.kind === "tree")!;
    expect(tree.conifer).toBe(true);
  });
  it("sortiert, deterministisch, Zusammenfassung", () => {
    expect(s.items.map((i) => i.s0)).toEqual([...s.items].map((i) => i.s0).sort((a, b) => a - b));
    expect(buildSurroundings("r1", track, feats, 1)).toEqual(s);
    const info = surroundingsInfo(s);
    expect(info).toMatchObject({ buildings: 2, bridges: 1, trees: 1 });
    expect(info.landmarks).toBe(3); // Kirche, Figur, Windrad
    expect(info.highlights[0]).toBe("St. Peter");
    expect(info.highlights).toContain("Dreisam");
    expect(info.cover.map((c) => c.cls)).toEqual(["forest", "park", "water"]); // 300 m Wald, 200 m Park, Bach
  });
});

describe("Umgebung: Kirchtürme, Stadttore, Masten", () => {
  const track = straight(1500);
  const h = helpers(track);
  const s = buildSurroundings("t", track, [
    h.way({ building: "church", amenity: "place_of_worship", name: "Hoher Turm", height: "91" }, h.rect(100, 140, 15, 35)),
    h.way({ building: "church", amenity: "place_of_worship", name: "Dorfkirche", height: "20" }, h.rect(300, 325, -12, -26)),
    h.node({ amenity: "place_of_worship", name: "Ohne Höhe" }, 500, 40),
    h.way({ building: "yes", historic: "city_gate", name: "Isartor" }, h.rect(700, 715, -10, 10)), // Strasse fuehrt hindurch
    h.node({ historic: "city_gate", name: "Seitentor" }, 900, 40),
    h.node({ man_made: "mast" }, 1100, 80),
    h.node({ man_made: "tower", "tower:type": "communication", name: "Fernsehturm", height: "182" }, 1200, 300),
  ], 1);
  const by = (n: string) => s.items.find((i) => i.name === n)!;
  it("Turmhöhe getrennt vom Schiff", () => {
    expect(by("Hoher Turm")).toMatchObject({ h: 14, top: 91 });
    expect(by("Dorfkirche").h + by("Dorfkirche").roof!).toBeCloseTo(20, 0);
    expect(by("Dorfkirche").top).toBeGreaterThan(30);
    expect(by("Ohne Höhe")).toMatchObject({ h: 13, top: 45 });
  });
  it("Tor über der Straße = Torbogen, Tor daneben bleibt seitlich", () => {
    expect(by("Isartor")).toMatchObject({ kind: "gate", d0: 0, d1: 0 });
    expect(by("Seitentor").d0).toBeGreaterThan(20);
  });
  it("Mast ohne Höhe klein, Fernsehturm hoch und wichtig", () => {
    const mast = s.items.find((i) => i.kind === "commtower" && !i.name)!;
    expect(mast.h).toBeLessThan(46); expect(mast.rank).toBe(1);
    expect(by("Fernsehturm")).toMatchObject({ h: 182, rank: 3 });
    expect(surroundingsInfo(s).highlights[0]).toBe("Fernsehturm");
  });
});

describe("Umgebung auf der virtuellen Runde", () => {
  const track = straight(2000);
  const h = helpers(track);
  const s = buildSurroundings("r", track, [
    h.way({ building: "house" }, h.rect(100, 120, 15, 27)),
    h.way({ landuse: "forest" }, h.rect(500, 800, -6, -300)),
    h.way({ building: "church", amenity: "place_of_worship", name: "St. Anna" }, h.rect(600, 630, 12, 26)),
    h.node({ tourism: "artwork", artwork_type: "statue", name: "Reiter" }, 560, -9),
  ], 1);

  it("Hin & zurück: Rückweg in umgekehrter Reihenfolge auf der anderen Seite", () => {
    const p = placeSurroundings({ lengthM: 4000, turnaroundM: 2000 }, s);
    const houses = p.items.filter((i) => i.kind === "building");
    expect(houses).toHaveLength(2);
    expect(houses[0]!.x0).toBeCloseTo(100, 0); expect(houses[0]!.d0).toBeGreaterThan(0);
    expect(houses[1]!.x0).toBeCloseTo(3880, 0); expect(houses[1]!.x1).toBeCloseTo(3900, 0); expect(houses[1]!.d0).toBeLessThan(0);
    expect(coverAt(p, 650, -1)).toBe("forest");
    expect(coverAt(p, 650, 1)).toBe("none");
    expect(coverAt(p, 4000 - 650, 1)).toBe("forest"); // Rueckweg: Wald jetzt rechts
    expect(coverAt(p, 4000 - 650, -1)).toBe("none");
    expect(coverAt(p, 8000 - 650, 1)).toBe("forest"); // zweite Runde
  });
  it("Rundkurs: proportional; Fenster über die Rundengrenze; nächstes Wahrzeichen", () => {
    const p = placeSurroundings({ lengthM: 2100 }, s);
    const h0 = p.items.find((i) => i.kind === "building")!;
    expect(h0.x0).toBeCloseTo(105, 0);
    const win = itemsInWindow(p, 2000, 2300).filter((w) => w.it.kind === "building");
    expect(win).toHaveLength(1);
    expect(win[0]!.x0).toBeCloseTo(2205, 0);
    const n = nextHighlight(p, 300, 400)!;
    expect(n.it.name).toBe("St. Anna"); // Kirche schlaegt die naehere Figur
    expect(n.side).toBe("rechts");
    expect(nextHighlight(p, 580, 300)!.it.name).toBe("St. Anna");
    expect(nextHighlight(p, 1000, 300)).toBeNull();
  });
  it("Hinweis endet, wenn ein weit seitliches Wahrzeichen aus dem Blickfeld ist", () => {
    const castle: PlacedItem = { kind: "castle", x0: 500, x1: 540, d0: -190, d1: -170, h: 20, name: "Burg", seed: 1, rank: 3 };
    const p: PlacedSurroundings = { items: [castle], maxSpan: 40, step: 10, coverL: new Uint8Array(0), coverR: new Uint8Array(0), highlights: [castle], lengthM: 2000, towns: [], suburbs: [] };
    expect(nextHighlight(p, 250, 300)!.distM).toBeCloseTo(270, 0); // 270 m voraus, 170 m seitlich: gut sichtbar
    expect(nextHighlight(p, 420, 300)).toBeNull(); // 100 m voraus, 170 m seitlich: schon aus dem Bild
  });
});

describe("Umgebung: erfundenes Dorf entlang einer kurvigen Strecke", () => {
  const pts = courseFromLegs([{ len: 600, grade: 0, turn: 30 }, { len: 800, grade: 0.03, turn: -60 }, { len: 900, grade: -0.02, turn: 40 }]);
  const route = makeUserRoute({ id: "demo-1234", name: "Dorfrunde", origin: "file", points: pts, now: 1 });
  it("Kirche, Brücke, Windräder, Wald, See – auch nach dem Platzieren auf Hin & zurück", () => {
    const s = buildSurroundings(route.id, route.track, demoOsmFeatures(route.track), 1);
    const kinds = new Set(s.items.map((i) => i.kind));
    for (const k of ["building", "church", "fountain", "maypole", "statue", "bridge", "windturbine", "castle", "chapel", "tower", "tree", "sign"]) expect(kinds.has(k as never), k).toBe(true);
    expect(s.items.filter((i) => i.kind === "building").length).toBeGreaterThan(25);
    expect(s.coverL).toContain(code("forest"));
    expect(s.coverR).toContain(code("water"));
    expect(s.trackSig).toBe(trackSig(route.track));
    const v = virtualFromUserRoute(route);
    const p = placeSurroundings(v, s);
    expect(p.items.filter((i) => i.kind !== "townsign").length).toBe(s.items.length * 2); // dazu Ortsschilder je Richtung
    expect(p.highlights.some((i) => i.name === "St. Martin")).toBe(true);
    expect(Math.max(...p.items.map((i) => i.x1))).toBeLessThanOrEqual(v.lengthM + 1);
  });
  it("Abfragelinie ohne Start/Ziel", () => {
    const line = surroundingsQueryLine(routePoints(route));
    const f = new TrackFrame(route.track);
    const [x, y] = f.xy(...line[0]!);
    expect(f.passes(x, y, 30)[0]!.s).toBeGreaterThanOrEqual(499);
  });
});

describe("Umgebung: Tempo", () => {
  it("30 km mit 6000 Gebäuden und großen Wäldern in unter 3 s", () => {
    const track = straight(30_000);
    const h = helpers(track);
    const feats: OsmFeature[] = [];
    for (let s = 50; s < 29_900; s += 10) feats.push(h.way({ building: "house" }, h.rect(s, s + 8, (s % 20 ? 1 : -1) * 12, (s % 20 ? 1 : -1) * 22)));
    for (let k = 0; k < 30; k++) {
      const ring: LatLon[] = [];
      for (let a = 0; a <= 400; a++) { const ang = (a / 400) * Math.PI * 2; ring.push(h.at(k * 1000 + 500 + Math.cos(ang) * 400, Math.sin(ang) * 400)); }
      feats.push(h.way({ landuse: "forest" }, ring));
    }
    const t0 = performance.now();
    const s: RouteSurroundings = buildSurroundings("big", track, feats, 1);
    const ms = performance.now() - t0;
    expect(s.items.length).toBeGreaterThan(2900);
    expect(s.coverL).toContain(code("forest"));
    expect(ms).toBeLessThan(3000);
  });
});

describe("Orte und Ortsschilder", () => {
  const track = straight(2300);
  const s = buildSurroundings("o", track, demoOsmFeatures(track), 1);
  it("bebaute Abschnitte dem naechsten Ort zugeordnet; ferne Stadt ohne Schild", () => {
    expect(placeKind({ place: "village" })).toBe("village");
    expect(placeKind({ place: "isolated_dwelling" })).toBeNull();
    expect(s.v).toBe(2);
    const t = s.towns!;
    expect(t.map((z) => z.name)).toEqual(["Lindenau", "Seehausen"]);
    expect(t[0]).toMatchObject({ s0: 0, openStart: true }); // Dorf beginnt praktisch am Start: dort kein Eingangsschild
    expect(t[0]!.s1).toBeGreaterThan(440); expect(t[0]!.s1).toBeLessThan(520);
    expect(t[1]!.s0).toBeGreaterThan(1950); expect(t[1]!.s1).toBeLessThan(2260);
    expect(surroundingsInfo(s).towns).toEqual(["Lindenau", "Seehausen"]);
  });
  it("Rundkurs: Ortseingang, Ortsende mit naechstem Ort; wo bin ich", () => {
    const p = placeSurroundings({ lengthM: 2300 }, s);
    const signs = p.items.filter((i) => i.kind === "townsign");
    expect(signs.map((i) => `${i.exit ? "Ende" : "Eingang"} ${i.name}`)).toEqual(["Ende Lindenau", "Eingang Seehausen", "Ende Seehausen"]);
    expect(signs.every((i) => i.d0 > 0)).toBe(true); // immer rechts
    expect(signs[0]!.next).toBe("Seehausen");
    expect(signs[0]!.nextKm).toBeGreaterThan(1.3); expect(signs[0]!.nextKm).toBeLessThan(1.8);
    expect(signs[2]!.next).toBe("Lindenau"); // naechste Runde
    expect(townAt(p, 200)).toEqual({ in: "Lindenau" });
    const between = townAt(p, 1000) as { next: string; distM: number };
    expect(between.next).toBe("Seehausen"); expect(between.distM).toBeGreaterThan(900);
    expect((townAt(p, 2300 + 200) as { in: string }).in).toBe("Lindenau"); // zweite Runde
  });
  it("Hin & zurueck: Rueckweg mit eigenen Schildern in Gegenrichtung", () => {
    const p = placeSurroundings({ lengthM: 4600, turnaroundM: 2300 }, s);
    const signs = p.items.filter((i) => i.kind === "townsign").map((i) => `${i.exit ? "Ende" : "Eingang"} ${i.name}`);
    expect(signs).toEqual(["Ende Lindenau", "Eingang Seehausen", "Ende Seehausen", "Eingang Seehausen", "Ende Seehausen", "Eingang Lindenau"]);
    expect(townAt(p, 4600 - 200)).toEqual({ in: "Lindenau" });
  });
  it("Ort reicht in den privaten Bereich: bis zum Start, dort kein Schild", () => {
    const { way, rect, node } = helpers(track);
    const feats = [way({ landuse: "residential" }, rect(510, 900, 6, 120)), node({ place: "village", name: "Heimdorf" }, 700, 80)];
    const z = buildSurroundings("p", track, feats, 1, 500).towns!;
    expect(z).toEqual([{ s0: 0, s1: 900, name: "Heimdorf", kind: "village", openStart: true }]);
    const p = placeSurroundings({ lengthM: 2300 }, buildSurroundings("p", track, feats, 1, 500));
    expect(p.items.filter((i) => i.kind === "townsign").map((i) => i.exit)).toEqual([true]);
    expect(townAt(p, 10)).toEqual({ in: "Heimdorf" });
  });
  it("zwei Orte aneinander: Wechsel an der Grenze, Ortsende ohne km", () => {
    const { way, rect, node } = helpers(track);
    const feats = [way({ landuse: "residential" }, rect(300, 1500, 6, 120)), node({ place: "village", name: "Ostheim" }, 600, 100), node({ place: "village", name: "Westheim" }, 1300, 100)];
    const z = buildSurroundings("a", track, feats, 1).towns!;
    expect(z.map((t) => t.name)).toEqual(["Ostheim", "Westheim"]);
    expect(Math.abs(z[0]!.s1 - 950)).toBeLessThan(40);
    const p = placeSurroundings({ lengthM: 2300 }, buildSurroundings("a", track, feats, 1));
    const end = p.items.find((i) => i.kind === "townsign" && i.exit && i.name === "Ostheim")!;
    expect(end.next).toBe("Westheim"); expect(end.nextKm).toBeUndefined();
  });
  it("alte Daten (v1) ohne Orte: keine Schilder, keine Anzeige", () => {
    const old = { ...s, v: 1 as const, towns: undefined, suburbs: undefined };
    const p = placeSurroundings({ lengthM: 2300 }, old);
    expect(p.items.some((i) => i.kind === "townsign")).toBe(false);
    expect(townAt(p, 100)).toBeNull();
    expect(surroundingsInfo(old).towns).toBeUndefined();
  });
});
