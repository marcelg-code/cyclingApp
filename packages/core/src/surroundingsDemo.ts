import { TrackFrame, type OsmFeature } from "./surroundings";
import type { LatLon } from "./waypoints";

/**
 * Erfundene Umgebung entlang einer beliebigen Spur (keine echten Orte) – fuer Tests und Doku-Bilder:
 * Dorf mit Kirche, Rathaus, Brunnen und Maibaum, Kurpark, Bach mit Bruecke, Felder mit Windraedern und Burg,
 * Wald mit Kapelle und Aussichtsturm, See mit Aussichtspunkt, Fernsehturm, Orte Lindenau (Dorf) und Seehausen (Weiler). Teile hinter dem Streckenende fallen weg.
 */
export function demoOsmFeatures(track: readonly (readonly number[])[]): OsmFeature[] {
  const f = new TrackFrame(track);
  const L = f.lengthM;
  const out: OsmFeature[] = [];
  let id = 900_001;
  let rnd = 12345;
  const rand = () => { rnd = (rnd * 1103515245 + 12345) % 2147483648; return rnd / 2147483648; };
  /** Punkt bei s (entlang) und d (seitlich, + rechts) */
  const at = (s: number, d: number): LatLon => { const p = f.at(s); return f.latLon(p.x + p.ty * d, p.y - p.tx * d); };
  const rect = (s0: number, s1: number, d0: number, d1: number): LatLon[] => [at(s0, d0), at(s1, d0), at(s1, d1), at(s0, d1), at(s0, d0)];
  const ok = (s: number) => s < L - 15;
  const way = (tags: Record<string, string>, s0: number, s1: number, d0: number, d1: number) => { if (ok(s0)) out.push({ id: id++, type: "way", tags, geom: rect(s0, Math.min(s1, L - 5), d0, d1) }); };
  const node = (tags: Record<string, string>, s: number, d: number) => { if (ok(s)) out.push({ id: id++, type: "node", tags, pt: at(s, d) }); };

  // Dorf (40–460 m): Haeuser beidseits, Platz mit Brunnen links, Kirche und Rathaus rechts
  way({ landuse: "residential" }, 20, 470, 6, 140);
  way({ landuse: "residential" }, 20, 470, -6, -140);
  const free = (s: number, side: number) => side > 0 ? !(s > 190 && s < 245) && !(s > 290 && s < 330) && !(s > 405 && s < 435) : !(s > 150 && s < 205) && !(s > 315 && s < 345);
  const colours = ["white", "beige", "yellow", "cream", "pink", "lightgrey"];
  for (const side of [-1, 1]) {
    for (let s = 40; s < 450;) {
      const w = 9 + rand() * 6;
      if (free(s, side) && free(s + w, side)) {
        const near = 9 + rand() * 4, dep = 9 + rand() * 4;
        const tall = side < 0 && s > 370;
        const tags: Record<string, string> = tall ? { building: "apartments", "building:levels": "4" } : { building: rand() < 0.8 ? "house" : "yes" };
        if (rand() < 0.5) tags["building:colour"] = colours[Math.floor(rand() * colours.length)]!;
        way(tags, s, s + w, side * near, side * (near + dep));
      }
      s += w + 4 + rand() * 8;
    }
  }
  way({ building: "church", amenity: "place_of_worship", religion: "christian", name: "St. Martin" }, 200, 234, 12, 26);
  way({ building: "government", tourism: "attraction", name: "Altes Rathaus", "building:levels": "3", "building:colour": "#e8c9a0" }, 296, 324, 10, 24);
  node({ amenity: "fountain", name: "Dorfbrunnen" }, 178, -10);
  node({ man_made: "maypole", name: "Maibaum" }, 330, -11);
  node({ tourism: "artwork", artwork_type: "statue", name: "Radler-Denkmal" }, 420, 9);
  for (let s = 60; s < 440; s += 40) node({ natural: "tree" }, s, s % 80 ? -7.5 : 7.5);

  node({ place: "village", name: "Lindenau" }, 250, -60);
  node({ place: "town", name: "Bergstadt" }, 900, 4200); // weit weg: zu weit fuer ein Ortsschild

  // Kurpark links, Bach mit Bruecke
  way({ leisure: "park", name: "Kurpark" }, 470, 625, -6, -160);
  for (let s = 480; s < 615; s += 22) node({ natural: "tree" }, s, -12 - rand() * 20);
  way({ landuse: "meadow" }, 470, 625, 6, 200);
  if (ok(545)) {
    out.push({ id: id++, type: "way", tags: { waterway: "river", name: "Mühlbach" }, geom: [at(545, -260), at(545, 0), at(545, 260)] });
    way({ natural: "water", water: "river" }, 538, 552, -260, 260);
  }

  // Felder und Wiesen mit Windraedern, Wegkreuz, Burg auf der Anhoehe
  way({ landuse: "farmland" }, 625, 1150, 6, 420);
  way({ landuse: "meadow" }, 625, 1150, -6, -420);
  node({ historic: "wayside_cross" }, 660, -8);
  node({ power: "generator", "generator:source": "wind" }, 760, 230);
  node({ power: "generator", "generator:source": "wind" }, 900, 320);
  node({ power: "generator", "generator:source": "wind" }, 1040, 250);
  node({ historic: "castle", name: "Burg Hohenstein" }, 920, -170);

  // Wald mit Kapelle und Aussichtsturm
  way({ landuse: "forest", name: "Stadtwald" }, 1150, 1650, -6, -300);
  way({ natural: "wood" }, 1150, 1650, 6, 300);
  node({ amenity: "place_of_worship", religion: "christian", name: "Waldkapelle" }, 1400, 13);
  node({ man_made: "tower", "tower:type": "observation", name: "Aussichtsturm" }, 1600, -45);

  // See rechts, Aussichtspunkt, Fernsehturm in der Ferne
  way({ natural: "water", name: "Mühlweiher" }, 1700, 2000, 8, 260);
  way({ landuse: "meadow" }, 1650, 2200, -6, -300);
  node({ tourism: "viewpoint", name: "Seeblick" }, 1850, -8);
  // Weiler am Seeende: ein paar Hoefe links
  way({ landuse: "residential" }, 2010, 2190, -6, -120);
  for (let s = 2010; s < 2190; s += 20 + rand() * 8) way({ building: rand() < 0.5 ? "farm" : "house" }, s, s + 13, -10, -22);
  node({ place: "hamlet", name: "Seehausen" }, 2100, -90);
  node({ man_made: "tower", "tower:type": "communication", name: "Fernsehturm", height: "160" }, 2150, 420);
  return out;
}
