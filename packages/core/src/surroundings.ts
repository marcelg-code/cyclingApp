/**
 * Echte Umgebung fuer eigene Strecken (rein, ohne IO).
 * Der lokale Dienst holt OpenStreetMap-Objekte entlang der Strecke (Overpass, ohne die ersten/letzten 500 m).
 * Hier werden sie klassifiziert und in Strecken-Koordinaten umgerechnet: s = Meter entlang der Spur (Hinweg),
 * d = seitlicher Abstand (m, + = rechts in Fahrtrichtung). Daraus zeichnet die Welt vereinfachte Gebaeude,
 * Wahrzeichen (Kirchen, Burgen, Tuerme, Windraeder, Denkmaeler, Brunnen …), Baeume, Bruecken und Flaechen
 * (Wald, Park, Wasser, Felder …) links und rechts der Strasse.
 */
import { specialsNear, type SpecialModel } from "./specialLandmarks";
import type { TrackPoint } from "./gpx";
import { surfaceQueryLine } from "./surface";
import type { VirtualRoute } from "./virtualRoutes";
import type { LatLon } from "./waypoints";

// ---------------------------------------------------------------- Klassen

/** Bodenbedeckung neben der Strasse (Reihenfolge = gespeicherter Code, nur hinten anfuegen). */
export const COVER_CLASSES = [
  "none", "water", "forest", "park", "meadow", "farmland", "orchard", "vineyard", "cemetery", "scrub", "sand", "wetland", "sports", "residential", "industrial",
] as const;
export type CoverClass = (typeof COVER_CLASSES)[number];
const COVER_CODE = Object.fromEntries(COVER_CLASSES.map((c, i) => [c, i])) as Record<CoverClass, number>;
/** Welche Flaeche gewinnt, wenn sich mehrere ueberlappen (Park in Wohngebiet → Park). */
const COVER_PRIO: Record<CoverClass, number> = {
  none: 0, residential: 1, industrial: 2, farmland: 3, meadow: 3, scrub: 4, sand: 5, wetland: 5, orchard: 5, vineyard: 5, park: 6, sports: 7, cemetery: 7, forest: 8, water: 10,
};
export const COVER_LABEL: Record<CoverClass, string> = {
  none: "Unbekannt", water: "Wasser", forest: "Wald", park: "Park", meadow: "Wiese", farmland: "Feld", orchard: "Obstwiese", vineyard: "Weinberg",
  cemetery: "Friedhof", scrub: "Gebüsch", sand: "Sand/Strand", wetland: "Feuchtgebiet", sports: "Sportplatz", residential: "Wohngebiet", industrial: "Gewerbe",
};

export type LandmarkKind =
  | "church" | "chapel" | "castle" | "gate" | "ruins" | "tower" | "commtower" | "watertower" | "chimney" | "lighthouse"
  | "windmill" | "windturbine" | "monument" | "obelisk" | "statue" | "sculpture" | "fountain" | "cross" | "shrine"
  | "viewpoint" | "attraction" | "maypole";
export type ItemKind = "building" | LandmarkKind | "tree" | "bridge" | "sign" | "townsign";
/** Orte aus OSM (`place`): Ortsschilder fuer Stadt/Kleinstadt/Dorf/Weiler, Stadtteile nur fuer die Anzeige „wo bin ich“ */
export type PlaceKind = "city" | "town" | "village" | "hamlet" | "suburb";
export type BuildingStyle = "house" | "apartments" | "commercial" | "industrial" | "farm" | "public" | "shed";

/** Bezeichnung und Symbol (Hinweis im Fahrbild, Minikarte, Liste) */
export const LANDMARK_INFO: Record<Exclude<ItemKind, "building" | "tree">, { label: string; icon: string }> = {
  church: { label: "Kirche", icon: "⛪" }, chapel: { label: "Kapelle", icon: "⛪" }, castle: { label: "Burg/Schloss", icon: "🏰" },
  gate: { label: "Stadttor", icon: "🏰" }, ruins: { label: "Ruine", icon: "🏚️" }, tower: { label: "Turm", icon: "🗼" },
  commtower: { label: "Funkturm", icon: "📡" }, watertower: { label: "Wasserturm", icon: "🗼" }, chimney: { label: "Schornstein", icon: "🏭" },
  lighthouse: { label: "Leuchtturm", icon: "🗼" }, windmill: { label: "Windmühle", icon: "🌬️" }, windturbine: { label: "Windrad", icon: "🌬️" },
  monument: { label: "Denkmal", icon: "🗿" }, obelisk: { label: "Obelisk", icon: "🗿" }, statue: { label: "Statue", icon: "🗽" },
  sculpture: { label: "Skulptur", icon: "🎨" }, fountain: { label: "Brunnen", icon: "⛲" }, cross: { label: "Wegkreuz", icon: "✝️" },
  shrine: { label: "Bildstock", icon: "✝️" }, viewpoint: { label: "Aussichtspunkt", icon: "🔭" }, attraction: { label: "Sehenswürdigkeit", icon: "⭐" },
  maypole: { label: "Maibaum", icon: "🎏" }, bridge: { label: "Brücke", icon: "🌉" }, sign: { label: "Ort", icon: "📍" },
  townsign: { label: "Ortsschild", icon: "🪧" },
};
/** Symbol fuer Flaechen-Schilder */
export const COVER_ICON: Partial<Record<CoverClass, string>> = { water: "🌊", forest: "🌲", park: "🌳", cemetery: "🕊️", sports: "🏟️", vineyard: "🍇", orchard: "🍎" };

/** OSM-Objekt, wie es der lokale Dienst liefert (Tags gefiltert, Koordinaten geprueft). */
export interface OsmFeature {
  id: number;
  type: "node" | "way" | "relation";
  tags: Record<string, string>;
  /** Knoten */
  pt?: LatLon;
  /** Weg (Linie oder geschlossene Flaeche) */
  geom?: LatLon[];
  /** Relation: Linien aller Mitglieder (Aussen- und Innenringe, ungeordnet – fuer gerade/ungerade genuegt das) */
  rings?: LatLon[][];
}

type Class =
  | { t: "building"; style: BuildingStyle; landmark?: LandmarkKind }
  | { t: "landmark"; kind: LandmarkKind }
  | { t: "cover"; cover: CoverClass }
  | { t: "waterway"; width: number }
  | { t: "tree" }
  | { t: "treeRow" };

const SKIP_BUILDING = new Set(["no", "roof", "carport", "construction", "ruins_no", "bridge", "canopy", "elevator", "parking", "transformer_tower", "grandstand"]);
const NO_MEMORIAL = new Set(["stolperstein", "plaque", "blue_plaque", "ghost_bike", "bench", "tree", "board", "memorial_room", "memorial room", "cemetery", "grave"]);
const NO_ARTWORK = new Set(["mural", "graffiti", "painting", "street_art", "mosaic", "relief", "vertical_garden"]);

/** Wahrzeichen-Art aus den Tags (null = keins). */
export function landmarkKind(t: Readonly<Record<string, string>>): LandmarkKind | null {
  const h = t.historic, mm = t.man_made, am = t.amenity, tour = t.tourism, b = t.building;
  if (t["generator:source"] === "wind") return "windturbine";
  const christian = !t.religion || t.religion === "christian";
  if (am === "place_of_worship" || b === "church" || b === "cathedral" || b === "chapel" || b === "basilica" || h === "church" || h === "chapel") {
    if (!christian) return null;
    return b === "chapel" || h === "chapel" || /kapelle/i.test(t.name ?? "") ? "chapel" : "church";
  }
  if (h === "castle" || h === "fort" || h === "palace" || h === "manor" || h === "castle_wall") return "castle";
  if (h === "city_gate") return "gate";
  if (h === "ruins") return "ruins";
  if (h === "tower") return "tower";
  if (mm === "tower" || mm === "mast") {
    if (t.location === "roof" || t.location === "rooftop") return null; // Antennen auf Daechern
    const h = num(t.height, 0, 700);
    if (h !== null && h < 15) return null;
    return mm === "mast" || t["tower:type"] === "communication" ? "commtower" : "tower";
  }
  if (mm === "water_tower") return "watertower";
  if (mm === "chimney") return "chimney";
  if (mm === "lighthouse") return "lighthouse";
  if (mm === "windmill") return "windmill";
  if (mm === "obelisk") return "obelisk";
  if (mm === "maypole") return "maypole";
  if (mm === "cross" || h === "wayside_cross") return "cross";
  if (h === "wayside_shrine") return "shrine";
  if (h === "memorial" || h === "monument") {
    const m = t.memorial;
    if (m && NO_MEMORIAL.has(m)) return null;
    if (m === "statue" || m === "bust") return "statue";
    if (m === "obelisk") return "obelisk";
    if (m === "cross") return "cross";
    if (h === "memorial" && !t.name && !m) return null; // namenlose Gedenkzeichen: meist Tafeln
    return "monument";
  }
  if (am === "fountain" || h === "fountain") return "fountain";
  if (tour === "artwork") {
    const a = t.artwork_type;
    if (a && NO_ARTWORK.has(a)) return null;
    return a === "statue" || a === "bust" ? "statue" : "sculpture";
  }
  if (tour === "viewpoint") return "viewpoint";
  if (tour === "attraction" && t.name) return "attraction";
  return null;
}

/** Wahrzeichen, deren Grundriss als Gebaeude gezeichnet wird (Rest: eigene Figur an einem Punkt). */
const FOOTPRINT_LANDMARKS = new Set<LandmarkKind>(["church", "chapel", "castle", "gate", "ruins"]);

function buildingStyle(t: Readonly<Record<string, string>>, levels: number | null): BuildingStyle {
  const b = t.building ?? "yes";
  if (["house", "detached", "semidetached_house", "terrace", "bungalow", "cabin", "villa", "farm", "static_caravan"].includes(b)) return "house";
  if (b === "residential") return (levels ?? 0) >= 4 ? "apartments" : "house";
  if (["apartments", "dormitory", "hotel"].includes(b)) return "apartments";
  if (["commercial", "retail", "office", "supermarket", "kiosk", "bank"].includes(b)) return "commercial";
  if (["industrial", "warehouse", "manufacture", "hangar", "storage_tank", "silo", "service", "factory"].includes(b)) return "industrial";
  if (["barn", "farm_auxiliary", "stable", "cowshed", "sty", "shed_farm"].includes(b)) return "farm";
  if (["school", "university", "college", "public", "civic", "government", "hospital", "kindergarten", "train_station", "transportation",
    "sports_hall", "fire_station", "townhall", "museum", "religious", "church", "cathedral", "chapel", "castle"].includes(b)) return "public";
  if (["garage", "garages", "shed", "hut", "greenhouse", "allotment_house", "toilets"].includes(b)) return "shed";
  if ((levels ?? 0) >= 4) return "apartments";
  return "house"; // building=yes: unten nach Groesse verfeinert
}

/** Flaechenklasse aus landuse/natural/leisure/water. */
export function coverClass(t: Readonly<Record<string, string>>): CoverClass | null {
  const l = t.landuse, n = t.natural, le = t.leisure;
  if (n === "water" || t.water || t.waterway === "riverbank" || l === "reservoir" || l === "basin") return "water";
  if (l === "forest" || n === "wood") return "forest";
  if (l === "cemetery" || t.amenity === "grave_yard") return "cemetery";
  if (le === "pitch" || le === "stadium" || le === "sports_centre" || le === "track" || le === "golf_course") return "sports";
  if (le === "park" || le === "garden" || le === "playground" || l === "recreation_ground" || l === "allotments" || l === "village_green") return "park";
  if (l === "orchard") return "orchard";
  if (l === "vineyard") return "vineyard";
  if (n === "wetland") return "wetland";
  if (n === "beach" || n === "sand") return "sand";
  if (n === "scrub" || n === "heath") return "scrub";
  if (l === "meadow" || l === "grass" || n === "grassland" || l === "greenfield") return "meadow";
  if (l === "farmland" || l === "farmyard" || l === "plant_nursery") return "farmland";
  if (l === "residential") return "residential";
  if (l === "industrial" || l === "commercial" || l === "retail" || l === "railway" || l === "construction" || l === "quarry") return "industrial";
  return null;
}

/** Ort aus `place` (null = kein Ort fuer Ortsschilder, z. B. Einzelhof) */
export function placeKind(t: Readonly<Record<string, string>>): PlaceKind | null {
  switch (t.place) {
    case "city": return "city";
    case "town": return "town";
    case "village": return "village";
    case "hamlet": return "hamlet";
    case "suburb": case "quarter": case "borough": return "suburb";
    default: return null;
  }
}

/** Einordnung eines OSM-Objekts (null = fuer die Welt ohne Bedeutung). */
export function classifyOsm(t: Readonly<Record<string, string>>): Class | null {
  const lm = landmarkKind(t);
  const b = t.building;
  const building = !!b && !SKIP_BUILDING.has(b) && t.location !== "underground" && !(Number(t.layer) < 0);
  if (building) return { t: "building", style: buildingStyle(t, num(t["building:levels"], 1, 80)), ...(lm && FOOTPRINT_LANDMARKS.has(lm) ? { landmark: lm } : {}) };
  if (b && !building && !lm) return null;
  if (lm) return { t: "landmark", kind: lm };
  const c = coverClass(t);
  if (c) return { t: "cover", cover: c };
  const w = t.waterway;
  if ((w === "river" || w === "canal" || w === "stream") && !t.tunnel) return { t: "waterway", width: w === "river" ? 16 : w === "canal" ? 12 : 3 };
  if (t.natural === "tree") return { t: "tree" };
  if (t.natural === "tree_row") return { t: "treeRow" };
  return null;
}

function num(v: string | undefined, lo: number, hi: number): number | null {
  if (!v) return null;
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(m)?\s*$/.exec(v);
  if (!m) return null;
  const x = Number(m[1]!.replace(",", "."));
  return Number.isFinite(x) && x >= lo && x <= hi ? x : null;
}

const COLOUR_NAMES: Record<string, string> = {
  white: "#efeee8", beige: "#e6d9bb", cream: "#f1e6c8", yellow: "#ecd57f", lightyellow: "#f2e6a6", grey: "#b7babd", gray: "#b7babd", lightgrey: "#d0d2d4",
  darkgrey: "#7d8186", red: "#b4553f", darkred: "#8a3a2c", brown: "#8a6248", pink: "#e3b2aa", orange: "#df9557", green: "#9dbb92", blue: "#8ea8c6",
  black: "#3b3b3e", tan: "#d2b48c", maroon: "#7a3530", ochre: "#cc9a45", salmon: "#e59a83", silver: "#c4c7cb",
};
/** building:colour / roof:colour → #rrggbb (unbekannt = undefined) */
export function osmColour(v: string | undefined): string | undefined {
  if (!v) return undefined;
  const s = v.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  return COLOUR_NAMES[s.replace(/[\s_-]/g, "")];
}

// ---------------------------------------------------------------- Ergebnis

export interface SurroundItem {
  kind: ItemKind;
  /** Anfang/Ende entlang der Spur (m, Hinweg) */
  s0: number; s1: number;
  /** seitliche Kanten (m, + = rechts): d0 = Kante zur Strasse, d1 = aussen; gleiches Vorzeichen (Bruecke: 0/0) */
  d0: number; d1: number;
  /** Hoehe der Waende bzw. des Objekts (m) */
  h: number;
  /** Dachhoehe bei Satteldach (m); fehlt = Flachdach */
  roof?: number;
  /** Kirche: Hoehe der Turmspitze (m) */
  top?: number;
  style?: BuildingStyle;
  /** Farben aus OSM (building:colour/roof:colour) */
  wall?: string;
  roofColor?: string;
  name?: string;
  /** Flaechen-Schild: Art der Flaeche */
  cover?: CoverClass;
  /** Baum: Nadelbaum */
  conifer?: boolean;
  /** Sondermodell (bekanntes Bauwerk mit eigener Figur, siehe specialLandmarks.ts) */
  special?: SpecialModel;
  /** Ortsschild: Ortsende (durchgestrichen) statt Ortseingang; darueber der naechste Ort mit Entfernung */
  exit?: boolean;
  next?: string;
  nextKm?: number;
  /** fester Zufallswert 0..1 (Farbe, Fenster) aus der OSM-ID */
  seed: number;
  /** Bedeutung: 3 = Wahrzeichen (Hinweis, Minikarte), 2 = sehenswert, 1 = klein, 0 = Kulisse */
  rank: number;
}

/** Ortsbereich entlang der Spur (bebaut, dem naechsten Ort zugeordnet) */
export interface TownZone {
  s0: number; s1: number;
  name: string; kind: Exclude<PlaceKind, "suburb">;
  /** reicht bis zum Start bzw. Ziel (dort fehlen Daten, privat) – dort kein Schild */
  openStart?: boolean; openEnd?: boolean;
}
/** Stadtteil (fuer „wo bin ich“ in grossen Orten), s = naechste Stelle der Spur */
export interface SuburbPoint { s: number; name: string }

export interface RouteSurroundings {
  /** 2 = mit Orten (Ortsschilder); 1 = aeltere Daten ohne Orte */
  v: 1 | 2;
  routeId: string;
  /** Kennung der Spur, fuer die gerechnet wurde (andere Spur → neu laden) */
  trackSig: string;
  /** Laenge der Spur (m), auf die sich s bezieht */
  lengthM: number;
  /** Rasterschritt der Flaechen (m) */
  step: number;
  /** Flaechen je Rasterschritt links/rechts (ein Zeichen je Schritt, 'a' + Code) */
  coverL: string;
  coverR: string;
  /** nach s0 sortiert */
  items: SurroundItem[];
  /** Ortsbereiche (nach s0 sortiert) und Stadtteile – fehlen bei v1 */
  towns?: TownZone[];
  suburbs?: SuburbPoint[];
  fetchedAt: number;
}

/** Kurzfassung fuer Listen (am Streckeneintrag gespeichert) */
export interface SurroundingsInfo {
  at: number;
  buildings: number;
  landmarks: number;
  trees: number;
  bridges: number;
  /** Anteile der Flaechen in % (ohne „unbekannt“), groesste zuerst */
  cover: { cls: CoverClass; pct: number }[];
  /** bekannteste Namen unterwegs (max. 6) */
  highlights: string[];
  /** Orte unterwegs in Fahrtrichtung (max. 12); fehlt = alte Daten ohne Orte */
  towns?: string[];
}

export const SURROUND_STEP = 10;
/** Gebaeude werden bis zu dieser Entfernung von der Strasse abgefragt und gezeichnet (m). */
export const BUILDING_RADIUS_M = 60;
/** Linie fuer die Abfrage: ohne Start/Ziel (je 500 m), etwas groeber vereinfacht als beim Untergrund. */
export const surroundingsQueryLine = (points: readonly TrackPoint[]) => surfaceQueryLine(points, undefined, 12);
export const trackSig = (track: readonly (readonly number[])[]) => {
  const a = track[0], b = track[track.length - 1];
  return a && b ? `${track.length}|${a[0]},${a[1]}|${b[0]},${b[1]}` : "";
};

/** Maximaler seitlicher Abstand (Mitte, m) je Wahrzeichen – kleine Dinge nur nah an der Strasse (Abfrage im Dienst: 300 m, Windraeder/Funktuerme 650 m). */
const LM_RADIUS: Record<LandmarkKind, number> = {
  church: 300, chapel: 160, castle: 300, gate: 160, ruins: 260, tower: 300, commtower: 650, watertower: 300, chimney: 300, lighthouse: 300,
  windmill: 300, windturbine: 650, monument: 60, obelisk: 80, statue: 60, sculpture: 60, fountain: 60, cross: 35, shrine: 35, viewpoint: 60, attraction: 80, maypole: 120,
};
/** Standardmasse (entlang, quer, Hoehe in m) fuer Punkt-Wahrzeichen */
const LM_SIZE: Record<LandmarkKind, [number, number, number]> = {
  church: [30, 14, 12], chapel: [10, 7, 6], castle: [40, 30, 12], gate: [10, 9, 18], ruins: [20, 14, 8], tower: [7, 7, 30], commtower: [10, 10, 140],
  watertower: [12, 12, 30], chimney: [5, 5, 60], lighthouse: [8, 8, 30], windmill: [10, 10, 18], windturbine: [8, 8, 100], monument: [3, 3, 4],
  obelisk: [2, 2, 9], statue: [2.4, 2.4, 4], sculpture: [2.6, 2.6, 3.6], fountain: [6, 6, 2.5], cross: [1, 1, 3.5], shrine: [2, 2, 3], viewpoint: [1.6, 1, 2.6],
  attraction: [2, 1, 2.8], maypole: [1, 1, 28],
};
const LM_RANK: Record<LandmarkKind, number> = {
  church: 3, chapel: 2, castle: 3, gate: 3, ruins: 3, tower: 3, commtower: 3, watertower: 3, chimney: 2, lighthouse: 3, windmill: 3, windturbine: 2,
  monument: 2, obelisk: 2, statue: 2, sculpture: 2, fountain: 2, cross: 1, shrine: 1, viewpoint: 2, attraction: 2, maypole: 3,
};
const MINOR_NAME = /aussegnung|leichenhalle|trauerhalle|friedhofs(kapelle|halle)|totenkapelle/i;
const SMALL = new Set<LandmarkKind>(["monument", "obelisk", "statue", "sculpture", "fountain", "cross", "shrine", "viewpoint", "attraction"]);
const MAX_ITEMS = 60_000;
const MAX_TREES = 20_000;

const seedOf = (id: number) => { let x = (Math.abs(Math.round(id)) * 2654435761) >>> 0; x ^= x >>> 13; x = Math.imul(x, 1274126177) >>> 0; x ^= x >>> 16; return (x >>> 0) / 4294967296; };
const r1 = (v: number) => Math.round(v * 10) / 10;
const cleanName = (v: string | undefined) => {
  if (!v) return undefined;
  const s = v.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "").trim().slice(0, 48);
  return s || undefined;
};

// ---------------------------------------------------------------- Spur als Bezugssystem

interface Pass { s: number; d: number; dist: number; tx: number; ty: number; ox: number; oy: number }

/** Spur in lokalen Metern (x Ost, y Nord) mit Raster zum schnellen Suchen naher Abschnitte. */
export class TrackFrame {
  readonly x: Float64Array; readonly y: Float64Array; readonly s: Float64Array;
  readonly n: number; readonly lengthM: number;
  private readonly lat0: number; private readonly lon0: number; private readonly kx: number; private readonly ky = 110_540;
  private readonly grid = new Map<number, number[]>();
  private readonly stamp: Int32Array; private gen = 0;
  static readonly CELL = 100;

  constructor(track: readonly (readonly number[])[]) {
    const n = track.length;
    this.n = n;
    this.lat0 = track[0]![0]!; this.lon0 = track[0]![1]!;
    this.kx = 111_320 * Math.cos((this.lat0 * Math.PI) / 180);
    this.x = new Float64Array(n); this.y = new Float64Array(n); this.s = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      this.x[i] = (track[i]![1]! - this.lon0) * this.kx; this.y[i] = (track[i]![0]! - this.lat0) * this.ky;
      if (i) this.s[i] = this.s[i - 1]! + Math.hypot(this.x[i]! - this.x[i - 1]!, this.y[i]! - this.y[i - 1]!);
    }
    this.lengthM = this.s[n - 1] ?? 0;
    this.stamp = new Int32Array(Math.max(1, n));
    const C = TrackFrame.CELL;
    for (let i = 0; i < n - 1; i++) {
      const x0 = Math.floor(Math.min(this.x[i]!, this.x[i + 1]!) / C), x1 = Math.floor(Math.max(this.x[i]!, this.x[i + 1]!) / C);
      const y0 = Math.floor(Math.min(this.y[i]!, this.y[i + 1]!) / C), y1 = Math.floor(Math.max(this.y[i]!, this.y[i + 1]!) / C);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > 400) continue;
      for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
        const k = cellKey(cx, cy), l = this.grid.get(k);
        if (l) l.push(i); else this.grid.set(k, [i]);
      }
    }
  }
  xy(lat: number, lon: number): [number, number] { return [(lon - this.lon0) * this.kx, (lat - this.lat0) * this.ky]; }
  latLon(x: number, y: number): LatLon { return [this.lat0 + y / this.ky, this.lon0 + x / this.kx]; }

  /** Position und Richtung (Einheitsvektor) bei s */
  at(s: number): { x: number; y: number; tx: number; ty: number } {
    const n = this.n;
    if (n < 2) return { x: this.x[0] ?? 0, y: this.y[0] ?? 0, tx: 1, ty: 0 };
    const c = Math.max(0, Math.min(this.lengthM, s));
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.s[m]! <= c) lo = m; else hi = m; }
    const len = this.s[hi]! - this.s[lo]! || 1, u = (c - this.s[lo]!) / len;
    const dx = this.x[hi]! - this.x[lo]!, dy = this.y[hi]! - this.y[lo]!, l = Math.hypot(dx, dy) || 1;
    return { x: this.x[lo]! + dx * u, y: this.y[lo]! + dy * u, tx: dx / l, ty: dy / l };
  }

  /** Segmente nahe einem Rechteck (je einmal) */
  private near(xa: number, ya: number, xb: number, yb: number, f: (i: number) => void) {
    const C = TrackFrame.CELL;
    const gen = ++this.gen;
    for (let cx = Math.floor(xa / C); cx <= Math.floor(xb / C); cx++) for (let cy = Math.floor(ya / C); cy <= Math.floor(yb / C); cy++) {
      const l = this.grid.get(cellKey(cx, cy));
      if (!l) continue;
      for (const i of l) { if (this.stamp[i] === gen) continue; this.stamp[i] = gen; f(i); }
    }
  }

  /**
   * Naechste Stelle der Spur je Vorbeifahrt (faehrt die Spur zweimal an einem Ort vorbei, gibt es zwei Treffer).
   * d = seitlicher Abstand (+ rechts), nur Treffer bis maxD.
   */
  passes(px: number, py: number, maxD: number): Pass[] {
    const c: Pass[] = [];
    this.near(px - maxD, py - maxD, px + maxD, py + maxD, (i) => {
      const ax = this.x[i]!, ay = this.y[i]!, dx = this.x[i + 1]! - ax, dy = this.y[i + 1]! - ay, l2 = dx * dx + dy * dy;
      if (l2 <= 0) return;
      const u = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
      const ox = ax + dx * u, oy = ay + dy * u, dist = Math.hypot(px - ox, py - oy);
      if (dist > maxD) return;
      const l = Math.sqrt(l2), tx = dx / l, ty = dy / l;
      c.push({ s: this.s[i]! + u * l, d: -(tx * (py - oy) - ty * (px - ox)), dist, tx, ty, ox, oy });
    });
    if (c.length <= 1) return c;
    c.sort((a, b) => a.s - b.s);
    const out: Pass[] = [];
    let best = c[0]!, prev = c[0]!.s;
    for (let k = 1; k < c.length; k++) {
      const p = c[k]!;
      if (p.s - prev > 2 * maxD + 40) { out.push(best); best = p; } else if (p.dist < best.dist) best = p;
      prev = p.s;
    }
    out.push(best);
    return out;
  }

  /** Schnittpunkte einer Linie (x/y) mit der Spur → s */
  crossings(line: readonly (readonly [number, number])[]): number[] {
    const out: number[] = [];
    for (let j = 0; j < line.length - 1; j++) {
      const [px, py] = line[j]!, [qx, qy] = line[j + 1]!;
      const ex = qx - px, ey = qy - py;
      if (ex * ex + ey * ey > 4e6) continue; // > 2 km: unplausibel
      this.near(Math.min(px, qx), Math.min(py, qy), Math.max(px, qx), Math.max(py, qy), (i) => {
        const ax = this.x[i]!, ay = this.y[i]!, dx = this.x[i + 1]! - ax, dy = this.y[i + 1]! - ay;
        const den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-9) return;
        const u = ((px - ax) * ey - (py - ay) * ex) / den, v = ((px - ax) * dy - (py - ay) * dx) / den;
        if (u >= 0 && u <= 1 && v >= 0 && v <= 1) out.push(this.s[i]! + u * Math.hypot(dx, dy));
      });
    }
    return out.sort((a, b) => a - b);
  }
}
const cellKey = (cx: number, cy: number) => (cx + 1_000_000) * 2_000_003 + (cy + 1_000_000);

// ---------------------------------------------------------------- Flaechen (Punkt in Polygon)

interface CoverPoly { code: number; prio: number; name?: string; minx: number; miny: number; maxx: number; maxy: number; edges: Float64Array; bands: number[][]; bandH: number }

function makePoly(frame: TrackFrame, rings: LatLon[][], cls: CoverClass, name?: string): CoverPoly | null {
  const e: number[] = [];
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const ring of rings) {
    if (ring.length < 2) continue;
    let [ax, ay] = frame.xy(ring[0]![0], ring[0]![1]);
    for (let i = 1; i < ring.length; i++) {
      const [bx, by] = frame.xy(ring[i]![0], ring[i]![1]);
      e.push(ax, ay, bx, by);
      if (bx < minx) minx = bx; if (bx > maxx) maxx = bx; if (by < miny) miny = by; if (by > maxy) maxy = by;
      ax = bx; ay = by;
    }
  }
  if (e.length < 12 || !(maxx > minx) || !(maxy > miny)) return null;
  const edges = Float64Array.from(e), m = edges.length / 4;
  const nb = Math.max(1, Math.min(256, Math.ceil(m / 8))), bandH = (maxy - miny) / nb + 1e-9;
  const bands: number[][] = Array.from({ length: nb }, () => []);
  for (let k = 0; k < m; k++) {
    const y1 = edges[k * 4 + 1]!, y2 = edges[k * 4 + 3]!;
    const b0 = Math.max(0, Math.floor((Math.min(y1, y2) - miny) / bandH)), b1 = Math.min(nb - 1, Math.floor((Math.max(y1, y2) - miny) / bandH));
    for (let b = b0; b <= b1; b++) bands[b]!.push(k);
  }
  return { code: COVER_CODE[cls], prio: COVER_PRIO[cls], name, minx, miny, maxx, maxy, edges, bands, bandH };
}
/** gerade/ungerade Regel: Mitglieder einer Relation muessen nicht geordnet sein */
function inside(p: CoverPoly, px: number, py: number): boolean {
  if (px < p.minx || px > p.maxx || py < p.miny || py > p.maxy) return false;
  const band = p.bands[Math.min(p.bands.length - 1, Math.floor((py - p.miny) / p.bandH))]!;
  let c = false;
  const e = p.edges;
  for (const k of band) {
    const x1 = e[k * 4]!, y1 = e[k * 4 + 1]!, x2 = e[k * 4 + 2]!, y2 = e[k * 4 + 3]!;
    if ((y1 > py) !== (y2 > py) && x1 + ((py - y1) * (x2 - x1)) / (y2 - y1) > px) c = !c;
  }
  return c;
}

class PolyIndex {
  private grid = new Map<number, number[]>();
  private big: number[] = [];
  constructor(readonly polys: CoverPoly[], private cell = 200) {
    polys.forEach((p, i) => {
      const x0 = Math.floor(p.minx / cell), x1 = Math.floor(p.maxx / cell), y0 = Math.floor(p.miny / cell), y1 = Math.floor(p.maxy / cell);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > 2500) { this.big.push(i); return; }
      for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
        const k = cellKey(cx, cy), l = this.grid.get(k);
        if (l) l.push(i); else this.grid.set(k, [i]);
      }
    });
  }
  /** hoechstrangige Flaeche am Punkt (−1 = keine) */
  best(px: number, py: number): number {
    let best = -1, prio = 0;
    const test = (i: number) => { const p = this.polys[i]!; if (p.prio > prio && inside(p, px, py)) { best = i; prio = p.prio; } };
    for (const i of this.grid.get(cellKey(Math.floor(px / this.cell), Math.floor(py / this.cell))) ?? []) test(i);
    for (const i of this.big) test(i);
    return best;
  }
}

// ---------------------------------------------------------------- Aufbau

const featurePoints = (f: OsmFeature): LatLon[] => f.pt ? [f.pt] : f.geom ? f.geom : f.rings ? f.rings.flat() : [];
const closed = (g: LatLon[]) => g.length >= 4 && Math.abs(g[0]![0] - g[g.length - 1]![0]) < 1e-7 && Math.abs(g[0]![1] - g[g.length - 1]![1]) < 1e-7;
/** Flaeche eines Rings (m², Gauss) */
function ringArea(xy: [number, number][]): number {
  let a = 0;
  for (let i = 0, j = xy.length - 1; i < xy.length; j = i++) a += (xy[j]![0] + xy[i]![0]) * (xy[j]![1] - xy[i]![1]);
  return Math.abs(a / 2);
}

/** Hoehe (Waende) und Dach eines Gebaeudes */
function buildingShape(t: Readonly<Record<string, string>>, style: BuildingStyle, depth: number, landmark?: LandmarkKind): { h: number; roof?: number; top?: number } {
  if (landmark === "church" || landmark === "chapel") return churchShape(num(t.height, 3, 200), num(t["building:levels"], 1, 30), landmark, depth);
  const levels = num(t["building:levels"], 1, 80);
  const height = num(t.height, 2, 350);
  const shape = t["roof:shape"];
  const pitchedDefault = style === "house" || style === "farm" || (style === "shed" && t.building !== "garages" && t.building !== "garage");
  const pitched = shape ? shape !== "flat" : pitchedDefault && !(landmark === "castle" || landmark === "ruins" || landmark === "gate");
  const roofLv = num(t["roof:levels"], 0, 6);
  let roof = pitched ? Math.max(1.2, Math.min(roofLv !== null ? roofLv * 2.6 : 7, depth * 0.45)) : 0;
  const DEF: Record<BuildingStyle, number> = { house: 5.8, apartments: 14.5, commercial: 9, industrial: 8, farm: 5.5, public: 11, shed: 2.6 };
  let h: number;
  if (height !== null) { h = Math.max(2, height - roof); if (h < 2.5 && roof) { roof = Math.max(1, height / 2); h = height - roof; } }
  else if (levels !== null) h = levels * 3 + (style === "commercial" ? 1 : 0.4);
  else h = landmark === "castle" ? 12 : landmark === "gate" ? 16 : landmark === "ruins" ? 7 : DEF[style];
  return roof ? { h: r1(h), roof: r1(roof) } : { h: r1(h) };
}

/**
 * Kirche: Schiff + Turm. OSM-`height` ist mal die Hoehe des Schiffs, mal die des Turms (St. Peter, München: 91 m) –
 * ueber 40 m gilt sie als Turm. Ohne Angabe: Schiff 13 m, Turm 45 m; Kapelle mit Dachreiter.
 */
function churchShape(height: number | null, levels: number | null, kind: "church" | "chapel", depth = 14): { h: number; roof: number; top: number } {
  const roof = Math.max(2, Math.min(kind === "chapel" ? 4 : 8, depth * 0.45));
  if (kind === "chapel") { const h = height !== null ? Math.max(3, Math.min(10, height - roof)) : 5.5; return { h: r1(h), roof: r1(roof), top: r1(h + roof + 4) }; }
  if (height !== null && height > 40) return { h: 14, roof: r1(roof), top: r1(height) };
  const h = height !== null ? Math.max(5, height - roof) : levels !== null ? levels * 3 : 13;
  return { h: r1(h), roof: r1(roof), top: r1(height !== null ? Math.min(110, Math.max(h + roof + 15, (h + roof) * 1.9)) : 45) };
}

/** Stadttor ueber der Strasse: als Torbogen zeichnen (die Strasse fuehrt hindurch) */
const gateOverRoad = (dmin: number, dmax: number) => (dmin < -1 && dmax > 1) || Math.min(Math.abs(dmin), Math.abs(dmax)) < 6;

/**
 * OSM-Objekte → Umgebung der Strecke. track = gespeicherte Spur [lat, lon, ele] (Hinweg).
 * Deterministisch (gleiche Eingabe → gleiches Ergebnis), ohne Zufall.
 */
export function buildSurroundings(routeId: string, track: readonly (readonly number[])[], features: readonly OsmFeature[], now = Date.now(), privateM = 0): RouteSurroundings {
  const frame = new TrackFrame(track);
  const L = frame.lengthM;
  const step = SURROUND_STEP;
  const items: SurroundItem[] = [];
  const polys: CoverPoly[] = [];
  const waters: { line: [number, number][]; width: number; name?: string }[] = [];
  let trees = 0;
  const fromPoint = new Set<SurroundItem>();

  const addTree = (x: number, y: number, seed: number, conifer: boolean) => {
    if (trees >= MAX_TREES) return;
    for (const p of frame.passes(x, y, 40)) {
      const side = p.d >= 0 ? 1 : -1, near = Math.max(6.5, Math.abs(p.d) - 1.5);
      items.push({ kind: "tree", s0: r1(p.s - 2), s1: r1(p.s + 2), d0: r1(side * near), d1: r1(side * (near + 3)), h: r1(7 + seed * 7), seed, rank: 0, ...(conifer ? { conifer: true } : {}) });
      trees++;
    }
  };

  const places: { kind: PlaceKind; name: string; x: number; y: number }[] = [];
  for (const f of features) {
    if (items.length >= MAX_ITEMS) break;
    const pk = f.pt ? placeKind(f.tags) : null;
    if (pk) {
      const nm = cleanName(f.tags.name);
      if (nm && places.length < 2000) { const [x, y] = frame.xy(f.pt![0], f.pt![1]); places.push({ kind: pk, name: nm, x, y }); }
      continue;
    }
    const c = classifyOsm(f.tags);
    if (!c) continue;
    const seed = seedOf(f.id);
    const name = cleanName(f.tags.name);
    if (c.t === "cover") {
      const rings = f.rings ?? (f.geom && closed(f.geom) ? [f.geom] : null);
      if (!rings) continue;
      const p = makePoly(frame, rings, c.cover, name);
      if (p) polys.push(p);
      continue;
    }
    if (c.t === "waterway") {
      if (f.geom && f.geom.length >= 2) waters.push({ line: f.geom.map(([la, lo]) => frame.xy(la, lo)), width: c.width, name });
      continue;
    }
    if (c.t === "tree") { if (f.pt) { const [x, y] = frame.xy(f.pt[0], f.pt[1]); addTree(x, y, seed, f.tags.leaf_type === "needleleaved"); } continue; }
    if (c.t === "treeRow") {
      const g = (f.geom ?? []).map(([la, lo]) => frame.xy(la, lo));
      let k = 0;
      for (let i = 1; i < g.length; i++) {
        const [ax, ay] = g[i - 1]!, [bx, by] = g[i]!, len = Math.hypot(bx - ax, by - ay);
        for (let u = 0; u < len; u += 9) addTree(ax + ((bx - ax) * u) / len, ay + ((by - ay) * u) / len, seedOf(f.id * 31 + k++), f.tags.leaf_type === "needleleaved");
      }
      continue;
    }

    const pts = featurePoints(f);
    if (!pts.length) continue;
    const xy = pts.map(([la, lo]) => frame.xy(la, lo));
    let cx = 0, cy = 0;
    for (const [x, y] of xy) { cx += x; cy += y; }
    cx /= xy.length; cy /= xy.length;
    let rad = 0;
    for (const [x, y] of xy) rad = Math.max(rad, Math.hypot(x - cx, y - cy));

    if (c.t === "building" && xy.length >= 3) {
      if (rad > 400) continue; // unplausibel gross
      const area = ringArea(xy);
      if (area < 18) continue;
      const lm = c.landmark;
      let style = c.style;
      if (!lm && f.tags.building === "yes") style = area < 30 ? "shed" : area > 1800 ? "industrial" : style;
      const maxD = lm ? LM_RADIUS[lm] : BUILDING_RADIUS_M;
      for (const p of frame.passes(cx, cy, maxD + rad)) {
        let s0 = Infinity, s1 = -Infinity, dmin = Infinity, dmax = -Infinity;
        for (const [x, y] of xy) {
          const vx = x - p.ox, vy = y - p.oy;
          const ds = vx * p.tx + vy * p.ty, dd = -(p.tx * vy - p.ty * vx);
          if (ds < s0) s0 = ds; if (ds > s1) s1 = ds; if (dd < dmin) dmin = dd; if (dd > dmax) dmax = dd;
        }
        if (lm === "gate" && gateOverRoad(dmin, dmax)) {
          const mid = p.s + (s0 + s1) / 2, half = Math.max(4, Math.min(12, (s1 - s0) / 2));
          items.push({ kind: "gate", s0: r1(mid - half), s1: r1(mid + half), d0: 0, d1: 0, h: r1(num(f.tags.height, 6, 80) ?? 18), ...(name ? { name } : {}), seed, rank: 3 });
          continue;
        }
        if (dmin < -1 && dmax > 1) continue; // Spur fuehrt durch den Grundriss (Durchfahrt/GPS-Fehler)
        const side = dmin + dmax >= 0 ? 1 : -1;
        let near = Math.min(Math.abs(dmin), Math.abs(dmax)), far = Math.max(Math.abs(dmin), Math.abs(dmax));
        if (near > maxD) continue;
        const shift = Math.max(0, 7.5 - near);
        near += shift; far = Math.max(near + 3, Math.min(near + 80, far + shift));
        const len = s1 - s0, mid = p.s + (s0 + s1) / 2, half = Math.max(2, Math.min(300, len / 2));
        const shape = buildingShape(f.tags, style, far - near, lm);
        const wall = osmColour(f.tags["building:colour"]), roofColor = osmColour(f.tags["roof:colour"]);
        const notable = !lm && !!name && (f.tags.tourism === "attraction" || !!f.tags.historic || f.tags.amenity === "townhall");
        items.push({
          kind: lm ?? "building", s0: r1(mid - half), s1: r1(mid + half), d0: r1(side * near), d1: r1(side * far), ...shape,
          ...(lm ? {} : { style: notable ? "public" : style }), ...(wall ? { wall } : {}), ...(roofColor ? { roofColor } : {}),
          ...(name && (lm || notable) ? { name } : {}), seed, rank: lm ? Math.max(LM_RANK[lm], name ? 3 : 0) : notable ? 2 : 0,
        });
      }
      continue;
    }
    if (c.t === "landmark" || c.t === "building") {
      const kind = c.t === "landmark" ? c.kind : c.landmark;
      if (!kind) continue;
      const [w, dep, h0] = LM_SIZE[kind];
      const height = num(f.tags.height, 1, 350);
      for (const p of frame.passes(cx, cy, LM_RADIUS[kind])) {
        if (kind === "gate" && Math.abs(p.d) < 10) {
          const it: SurroundItem = { kind, s0: r1(p.s - 6), s1: r1(p.s + 6), d0: 0, d1: 0, h: r1(height ?? 18), ...(name ? { name } : {}), seed, rank: 3 };
          items.push(it); fromPoint.add(it);
          continue;
        }
        const side = p.d >= 0 ? 1 : -1, minNear = SMALL.has(kind) || kind === "maypole" ? 6.5 : 9;
        const near = Math.max(minNear, Math.abs(p.d) - dep / 2);
        const big = kind === "windturbine" || kind === "commtower";
        // Funkmast ohne Hoehe und Namen: Gittermast (~35 m) statt Fernsehturm
        const plainMast = kind === "commtower" && height === null && !name;
        const shape = kind === "church" || kind === "chapel" ? churchShape(height, null, kind) : { h: r1(height ?? (plainMast ? 30 + seed * 15 : h0 * (big ? 0.85 + seed * 0.3 : 1))) };
        const it: SurroundItem = {
          kind, s0: r1(p.s - w / 2), s1: r1(p.s + w / 2), d0: r1(side * near), d1: r1(side * (near + dep)),
          ...shape, ...(name ? { name } : {}), seed,
          rank: name ? Math.max(LM_RANK[kind], SMALL.has(kind) ? 2 : 3) : SMALL.has(kind) || plainMast ? 1 : LM_RANK[kind],
        };
        items.push(it); fromPoint.add(it);
      }
    }
  }

  // Wahrzeichen als Punkt, wenn derselbe Ort schon mit Grundriss da ist (Kirche als Gebaeude + Knoten) → Punkt weg
  const footprints = items.filter((i) => FOOTPRINT_LANDMARKS.has(i.kind as LandmarkKind) && !fromPoint.has(i));
  let out = items.filter((i) => !(fromPoint.has(i) && FOOTPRINT_LANDMARKS.has(i.kind as LandmarkKind)
    && footprints.some((fp) => fp.kind === i.kind && Math.sign(fp.d0) === Math.sign(i.d0) && fp.s0 - 30 < i.s1 && fp.s1 + 30 > i.s0)));
  // kleine Wahrzeichen ausduennen: je Seite hoechstens eins auf 25 m (wichtigste zuerst) – sonst Gedenktafel-Wald in Altstaedten
  const small = out.filter((i) => SMALL.has(i.kind as LandmarkKind)).sort((a, b) => b.rank - a.rank || (b.name ? 1 : 0) - (a.name ? 1 : 0) || a.s0 - b.s0);
  const keep = new Set<SurroundItem>();
  const taken: { s: number; side: number }[] = [];
  for (const it of small) {
    const s = (it.s0 + it.s1) / 2, side = Math.sign(it.d0);
    if (taken.some((t) => t.side === side && Math.abs(t.s - s) < 25)) continue;
    taken.push({ s, side }); keep.add(it);
  }
  out = out.filter((i) => !SMALL.has(i.kind as LandmarkKind) || keep.has(i));
  applySpecials(frame, track, out);
  // Friedhofs-/Aussegnungshallen sind als Kapelle eingetragen, aber kein Wahrzeichen (kein Hinweis, kein Namensschild)
  for (const i of out) if (i.name && MINOR_NAME.test(i.name)) i.rank = Math.min(i.rank, 1);

  // Bruecken: Gewaesser kreuzt die Spur (gleiche Stelle nur einmal)
  const bridgeAt: number[] = [];
  for (const w of waters) {
    for (const s of frame.crossings(w.line)) {
      if (bridgeAt.some((b) => Math.abs(b - s) < 30)) continue;
      bridgeAt.push(s);
      const half = w.width / 2 + 3;
      out.push({ kind: "bridge", s0: r1(s - half), s1: r1(s + half), d0: 0, d1: 0, h: 0, ...(w.name ? { name: w.name } : {}), seed: seedOf(Math.round(s)), rank: w.name ? 2 : 1 });
    }
  }

  // Flaechen links/rechts je Rasterschritt (12 m neben der Strasse, sonst 30 m) + Schilder fuer benannte Flaechen
  const index = new PolyIndex(polys);
  const n = Math.max(1, Math.ceil(Math.round(L * 10) / 10 / step - 1e-9)); // passend zur gespeicherten (gerundeten) Laenge
  const coverL: string[] = new Array(n), coverR: string[] = new Array(n);
  const signed = new Map<number, number>();
  const lastPoly = [-1, -1];
  for (let i = 0; i < n; i++) {
    const s = (i + 0.5) * step, P = frame.at(s), nx = P.ty, ny = -P.tx; // Normale nach rechts
    for (const side of [-1, 1] as const) {
      let pi = -1;
      for (const off of [12, 30]) { pi = index.best(P.x + side * nx * off, P.y + side * ny * off); if (pi >= 0) break; }
      const code = pi >= 0 ? polys[pi]!.code : 0;
      (side < 0 ? coverL : coverR)[i] = String.fromCharCode(97 + code);
      const k = side < 0 ? 0 : 1;
      if (pi >= 0 && pi !== lastPoly[k]) {
        const poly = polys[pi]!, cls = COVER_CLASSES[poly.code]!;
        if (poly.name && COVER_ICON[cls] && (signed.get(pi) ?? -Infinity) < s - 1500) {
          signed.set(pi, s);
          out.push({ kind: "sign", s0: r1(s), s1: r1(s + 1), d0: side * 7.2, d1: side * 8, h: 2.6, name: poly.name, cover: cls, seed: seedOf(pi + 7), rank: 2 });
        }
      }
      lastPoly[k] = pi;
    }
  }
  // unter Bruecken ist Wasser
  for (const b of out) {
    if (b.kind !== "bridge") continue;
    for (let i = Math.max(0, Math.floor(b.s0 / step)); i <= Math.min(n - 1, Math.floor(b.s1 / step)); i++) { coverL[i] = "b"; coverR[i] = "b"; }
  }

  out.sort((a, b) => a.s0 - b.s0);
  const towns = townZones(frame, out, coverL, coverR, places, step, n, privateM);
  const suburbs: SuburbPoint[] = [];
  for (const pl of places) {
    if (pl.kind !== "suburb") continue;
    const best = frame.passes(pl.x, pl.y, 1500).sort((a, b) => a.dist - b.dist)[0];
    if (best) suburbs.push({ s: r1(best.s), name: pl.name });
  }
  suburbs.sort((a, b) => a.s - b.s);
  return {
    v: 2, routeId, trackSig: trackSig(track), lengthM: Math.round(L * 10) / 10, step, coverL: coverL.join(""), coverR: coverR.join(""), items: out,
    towns, suburbs, fetchedAt: now,
  };
}

/**
 * Bekannte Bauwerke als Sondermodell: das naechste passende OSM-Objekt im Umkreis bekommt die Figur (Masse aus dem Repertoire);
 * fehlt es in den Daten (z. B. ausserhalb der Abfrage), wird es ergaenzt, solange es von der Strecke aus zu sehen ist.
 */
function applySpecials(frame: TrackFrame, track: readonly (readonly number[])[], items: SurroundItem[]) {
  for (const sp of specialsNear(track)) {
    const [px, py] = frame.xy(sp.lat, sp.lon);
    for (const p of frame.passes(px, py, sp.visibleM)) {
      let best: SurroundItem | null = null, bestD = Infinity;
      for (const it of items) {
        if (it.special || it.s1 < p.s - sp.radiusM - 150 || it.s0 > p.s + sp.radiusM + 150) continue;
        const kindOk = (sp.kinds as readonly string[]).includes(it.kind) && (it.kind !== "building" || !sp.match || (!!it.name && sp.match.test(it.name)));
        if (!kindOk) continue;
        const dd = Math.hypot((it.s0 + it.s1) / 2 - p.s, (it.d0 + it.d1) / 2 - p.d);
        if (dd <= sp.radiusM + Math.abs(it.s1 - it.s0) / 2 && dd < bestD) { bestD = dd; best = it; }
      }
      const kind: ItemKind = sp.kinds[0] === "building" ? "tower" : sp.kinds[0]!;
      const side = p.d >= 0 ? 1 : -1;
      if (best) {
        const mid = (best.s0 + best.s1) / 2, near = Math.max(9, Math.min(Math.abs(best.d0), Math.abs(best.d1)));
        Object.assign(best, { kind: best.kind === "building" ? kind : best.kind, special: sp.id, name: sp.name, h: sp.h, top: sp.top, rank: 3,
          s0: r1(mid - sp.len / 2), s1: r1(mid + sp.len / 2), d0: r1(Math.sign(best.d0 || side) * near), d1: r1(Math.sign(best.d0 || side) * (near + sp.depth)) });
      } else {
        const near = Math.max(9, Math.abs(p.d) - sp.depth / 2);
        items.push({ kind, special: sp.id, name: sp.name, s0: r1(p.s - sp.len / 2), s1: r1(p.s + sp.len / 2), d0: r1(side * near), d1: r1(side * (near + sp.depth)), h: sp.h, top: sp.top, seed: 0.5, rank: 3 });
      }
    }
  }
  items.sort((a, b) => a.s0 - b.s0);
}

/** Gewicht (groessere Orte reichen weiter) und groesste Entfernung vom Ortspunkt (m) */
const PLACE_REACH: Record<Exclude<PlaceKind, "suburb">, { w: number; max: number }> = {
  city: { w: 3, max: 9000 }, town: { w: 2, max: 5000 }, village: { w: 1.2, max: 2500 }, hamlet: { w: 0.7, max: 900 },
};
/** Bebaut: so viele Gebaeude im Umkreis von ±60 m entlang der Strasse (oder Wohngebiet daneben) */
const BUILT_MIN_BUILDINGS = 4;
/** Luecken bis hierhin gehoeren noch zum Ort, kuerzere Stuecke zaehlen nicht als Ort (Raster-Schritte a 10 m) */
const BUILT_GAP = 20, BUILT_MIN_RUN = 12, TOWN_MIN_PART = 15;

/**
 * Ortsbereiche wie bei echten Ortstafeln: wo die Strasse durch bebautes Gebiet fuehrt, beginnt ein Ort. Jeder bebaute
 * Abschnitt gehoert zum naechsten Ort (gewichtet: eine Stadt reicht weiter als ein Weiler); grenzen zwei Orte aneinander,
 * wechselt dort das Schild. Bereiche, die bis in den privaten Start/Ziel-Bereich reichen, gehen bis zum Start/Ziel.
 */
function townZones(frame: TrackFrame, items: readonly SurroundItem[], coverL: readonly string[], coverR: readonly string[], places: readonly { kind: PlaceKind; name: string; x: number; y: number }[], step: number, n: number, privateM: number): TownZone[] {
  const towns = places.filter((p): p is typeof p & { kind: Exclude<PlaceKind, "suburb"> } => p.kind !== "suburb");
  if (!towns.length || n < 2) return [];
  // Gebaeude je Rasterschritt → gleitende Summe ±60 m
  const per = new Int32Array(n);
  for (const it of items) {
    if (it.kind !== "building" && it.kind !== "church" && it.kind !== "chapel") continue;
    const i = Math.floor((it.s0 + it.s1) / 2 / step);
    if (i >= 0 && i < n) per[i]!++;
  }
  const W = Math.round(60 / step);
  const pre = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) pre[i + 1] = pre[i]! + per[i]!;
  const residential = String.fromCharCode(97 + COVER_CLASSES.indexOf("residential"));
  const built = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const cnt = pre[Math.min(n, i + W + 1)]! - pre[Math.max(0, i - W)]!;
    built[i] = cnt >= BUILT_MIN_BUILDINGS || coverL[i] === residential || coverR[i] === residential ? 1 : 0;
  }
  // kurze Luecken fuellen, kurze Stuecke verwerfen
  const runs = (val: number) => { const r: [number, number][] = []; for (let i = 0; i < n;) { if (built[i] !== val) { i++; continue; } let j = i; while (j + 1 < n && built[j + 1] === val) j++; r.push([i, j]); i = j + 1; } return r; };
  for (const [a, b] of runs(0)) if (a > 0 && b < n - 1 && b - a + 1 <= BUILT_GAP) built.fill(1, a, b + 1);
  for (const [a, b] of runs(1)) if (b - a + 1 < BUILT_MIN_RUN) built.fill(0, a, b + 1);
  // je bebautem Schritt: naechster Ort (gewichtet)
  const owner = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    if (!built[i]) continue;
    const P = frame.at((i + 0.5) * step);
    let best = -1, bestV = Infinity;
    for (let k = 0; k < towns.length; k++) {
      const t = towns[k]!, r = PLACE_REACH[t.kind], dd = Math.hypot(t.x - P.x, t.y - P.y);
      if (dd > r.max) continue;
      const v = dd / r.w;
      if (v < bestV) { bestV = v; best = k; }
    }
    owner[i] = best;
  }
  // Abschnitte gleichen Orts; zu kurze Stuecke dem laengeren Nachbarn geben
  type Part = { a: number; b: number; o: number };
  let parts: Part[] = [];
  for (let i = 0; i < n;) {
    if (!built[i]) { i++; continue; }
    let j = i; while (j + 1 < n && built[j + 1] && owner[j + 1] === owner[i]) j++;
    parts.push({ a: i, b: j, o: owner[i]! }); i = j + 1;
  }
  for (let k = 0; k < parts.length; k++) {
    const p = parts[k]!;
    if (p.b - p.a + 1 >= TOWN_MIN_PART) continue;
    const prev = parts[k - 1], next = parts[k + 1];
    const adjPrev = prev && prev.b + 1 === p.a ? prev : undefined, adjNext = next && next.a === p.b + 1 ? next : undefined;
    const to = adjPrev && adjNext ? (adjPrev.b - adjPrev.a >= adjNext.b - adjNext.a ? adjPrev : adjNext) : adjPrev ?? adjNext;
    if (to) p.o = to.o;
  }
  // gleiche Orte zusammenfassen (direkt anschliessend oder mit Luecke bis 500 m)
  const merged: Part[] = [];
  for (const p of parts) {
    if (p.o < 0) continue;
    const last = merged[merged.length - 1];
    if (last && last.o === p.o && p.a - last.b <= 50) last.b = p.b; else merged.push({ ...p });
  }
  parts = merged;
  // ohne privaten Bereich (Daten bis zum Start) beginnt ein Ort am Start nur, wenn er wirklich dort beginnt
  const L = frame.lengthM, edge = privateM > 0 ? privateM + 3 * step : step;
  return parts.map((p) => {
    const t = towns[p.o]!;
    let s0 = p.a * step, s1 = Math.min(L, (p.b + 1) * step);
    const openStart = s0 <= edge, openEnd = s1 >= L - edge;
    if (openStart) s0 = 0;
    if (openEnd) s1 = Math.round(L * 10) / 10;
    return { s0: r1(s0), s1: r1(s1), name: t.name, kind: t.kind, ...(openStart ? { openStart: true } : {}), ...(openEnd ? { openEnd: true } : {}) };
  });
}

/** Zusammenfassung fuer die Streckenliste */
export function surroundingsInfo(s: RouteSurroundings): SurroundingsInfo {
  let buildings = 0, landmarks = 0, trees = 0, bridges = 0;
  for (const i of s.items) {
    if (i.kind === "building") buildings++;
    else if (i.kind === "tree") trees++;
    else if (i.kind === "bridge") bridges++;
    else if (i.kind !== "sign" && i.kind !== "townsign") landmarks++;
  }
  const counts = new Map<CoverClass, number>();
  let total = 0;
  for (const str of [s.coverL, s.coverR]) for (let i = 0; i < str.length; i++) {
    const c = COVER_CLASSES[str.charCodeAt(i) - 97];
    if (!c || c === "none") continue;
    counts.set(c, (counts.get(c) ?? 0) + 1); total++;
  }
  const all = s.coverL.length + s.coverR.length || 1;
  const cover = [...counts].map(([cls, k]) => ({ cls, pct: Math.round((k / all) * 100) })).filter((c) => c.pct > 0).sort((a, b) => b.pct - a.pct);
  const names: string[] = [];
  for (const i of [...s.items].filter((x) => x.name && x.rank >= 2).sort((a, b) => b.rank - a.rank || (b.top ?? b.h) - (a.top ?? a.h) || a.s0 - b.s0)) {
    if (names.length >= 6) break;
    if (!names.includes(i.name!)) names.push(i.name!);
  }
  const towns: string[] = [];
  for (const t of s.towns ?? []) if (towns.length < 12 && towns[towns.length - 1] !== t.name) towns.push(t.name);
  return { at: s.fetchedAt, buildings, landmarks, trees, bridges, cover: total ? cover : [], highlights: names, ...(s.v >= 2 ? { towns } : {}) };
}

// ---------------------------------------------------------------- Auf die virtuelle Strecke legen

export interface PlacedItem extends Omit<SurroundItem, "s0" | "s1"> {
  /** Weltdistanz der Runde (m), x0 < x1 */
  x0: number; x1: number;
}
export interface PlacedSurroundings {
  /** nach x0 sortiert */
  items: PlacedItem[];
  /** laengstes Objekt (fuer die Fenstersuche) */
  maxSpan: number;
  step: number;
  coverL: Uint8Array; coverR: Uint8Array;
  /** benannte Wahrzeichen (Rang ≥ 2) und Bruecken mit Namen – Hinweis im Fahrbild, Minikarte */
  highlights: PlacedItem[];
  lengthM: number;
  /** Ortsbereiche in Fahrtrichtung (Weltdistanz einer Runde, nach x0 sortiert) */
  towns: PlacedTown[];
  /** Stadtteile (Weltdistanz) */
  suburbs: { x: number; name: string }[];
}
export interface PlacedTown { x0: number; x1: number; name: string; kind: TownZone["kind"] }

/** Ortsschilder stehen rechts, knapp neben der Strasse (m) */
export const TOWN_SIGN_D = 7.5;

/**
 * Umgebung auf die virtuelle Runde legen. Rundkurs: s → x proportional. Hin & zurueck: Hinweg wie Rundkurs bis zum
 * Wendepunkt, auf dem Rueckweg kommt alles in umgekehrter Reihenfolge und auf der anderen Seite.
 */
export function placeSurroundings(v: Pick<VirtualRoute, "lengthM" | "turnaroundM">, s: RouteSurroundings): PlacedSurroundings {
  const L = Math.max(1, s.lengthM), V = v.lengthM, T = v.turnaroundM;
  const items: PlacedItem[] = [];
  const put = (it: SurroundItem, x0: number, x1: number, flip: boolean) => {
    const { s0: _a, s1: _b, ...rest } = it;
    items.push(flip ? { ...rest, x0, x1, d0: -it.d0 || 0, d1: -it.d1 || 0 } : { ...rest, x0, x1 });
  };
  if (T === undefined) {
    const k = V / L;
    for (const it of s.items) put(it, it.s0 * k, it.s1 * k, false);
  } else {
    const ko = T / L, kb = (V - T) / L;
    for (const it of s.items) {
      put(it, it.s0 * ko, it.s1 * ko, false);
      put(it, T + (L - it.s1) * kb, T + (L - it.s0) * kb, true);
    }
  }
  items.sort((a, b) => a.x0 - b.x0);
  let maxSpan = 0;
  for (const it of items) maxSpan = Math.max(maxSpan, it.x1 - it.x0);
  const step = s.step, n = Math.max(1, Math.ceil(V / step));
  const coverL = new Uint8Array(n), coverR = new Uint8Array(n);
  const code = (str: string, i: number) => Math.max(0, Math.min(COVER_CLASSES.length - 1, (str.charCodeAt(Math.max(0, Math.min(str.length - 1, i))) || 97) - 97));
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * step;
    let sv: number, flip = false;
    if (T === undefined) sv = (x * L) / V;
    else if (x < T) sv = (x * L) / T;
    else { sv = L - ((x - T) * L) / (V - T); flip = true; }
    const j = Math.floor(sv / step);
    coverL[i] = code(flip ? s.coverR : s.coverL, j);
    coverR[i] = code(flip ? s.coverL : s.coverR, j);
  }
  // Orte in Fahrtrichtung: Rueckweg gespiegelt; was durch den Wendepunkt bzw. ueber Start/Ziel weitergeht, ist ein Ort
  const towns: (PlacedTown & { open0: boolean; open1: boolean })[] = [];
  const zones = s.towns ?? [];
  if (T === undefined) {
    const k = V / L;
    for (const z of zones) towns.push({ x0: z.s0 * k, x1: z.s1 * k, name: z.name, kind: z.kind, open0: !!z.openStart, open1: !!z.openEnd });
  } else {
    const ko = T / L, kb = (V - T) / L;
    for (const z of zones) towns.push({ x0: z.s0 * ko, x1: z.s1 * ko, name: z.name, kind: z.kind, open0: !!z.openStart, open1: !!z.openEnd });
    for (const z of [...zones].reverse()) towns.push({ x0: T + (L - z.s1) * kb, x1: T + (L - z.s0) * kb, name: z.name, kind: z.kind, open0: !!z.openEnd, open1: !!z.openStart });
    // Ort am Wendepunkt: Hin- und Rueckweg zu einem Bereich verbinden
    const iOut = zones.length - 1, iBack = zones.length;
    const a = towns[iOut], b = towns[iBack];
    if (a && b && a.open1 && b.open0 && a.name === b.name) { a.x1 = b.x1; a.open1 = b.open1; towns.splice(iBack, 1); }
  }
  // Schilder: Ortseingang am Anfang, Ortsende (mit naechstem Ort) am Ende – nicht im privaten Bereich um Start/Ziel
  const signs: PlacedItem[] = [];
  towns.forEach((t, i) => {
    const seed = ((i * 7919) % 1000) / 1000;
    if (!t.open0) signs.push({ kind: "townsign", x0: t.x0, x1: t.x0 + 1, d0: TOWN_SIGN_D, d1: TOWN_SIGN_D + 1, h: 2.4, name: t.name, seed, rank: 1 });
    if (!t.open1) {
      // naechster Ort in Fahrtrichtung (bei Rundkursen ggf. in der naechsten Runde)
      const nx = towns[i + 1] ?? (T === undefined && towns[0] !== t ? towns[0] : undefined);
      const dist = nx ? (nx.x0 >= t.x1 ? nx.x0 - t.x1 : nx.x0 + V - t.x1) : 0;
      // direkt anschliessender Ort: Name ohne km (wie zwei Ortstafeln Ruecken an Ruecken)
      const next = nx && nx.name !== t.name ? { next: nx.name, ...(dist >= 100 ? { nextKm: Math.round(dist / 100) / 10 } : {}) } : {};
      signs.push({ kind: "townsign", x0: t.x1, x1: t.x1 + 1, d0: TOWN_SIGN_D, d1: TOWN_SIGN_D + 1, h: 2.4, name: t.name, exit: true, ...next, seed, rank: 1 });
    }
  });
  if (signs.length) { items.push(...signs); items.sort((a, b) => a.x0 - b.x0); }
  const suburbs: { x: number; name: string }[] = [];
  for (const b of s.suburbs ?? []) {
    if (T === undefined) suburbs.push({ x: b.s * (V / L), name: b.name });
    else { suburbs.push({ x: b.s * (T / L), name: b.name }); suburbs.push({ x: T + (L - b.s) * ((V - T) / L), name: b.name }); }
  }
  suburbs.sort((a, b) => a.x - b.x);
  const highlights = items.filter((i) => i.name && i.rank >= 2);
  return { items, maxSpan, step, coverL, coverR, highlights, lengthM: V, towns: towns.map(({ open0: _a, open1: _b, ...t }) => t), suburbs };
}

/**
 * Wo bin ich? Im Ort: Name (in Staedten mit Stadtteil); sonst der naechste Ort voraus mit Entfernung.
 * null = keine Orte bekannt.
 */
export function townAt(p: PlacedSurroundings, D: number): { in: string; part?: string } | { next: string; distM: number } | null {
  const V = p.lengthM, ts = p.towns;
  if (!ts.length || !(V > 0)) return null;
  const x = ((D % V) + V) % V;
  const here = ts.find((t) => t.x0 <= x && x < t.x1);
  if (here) {
    let part: string | undefined, bd = 1200;
    if (here.kind === "city" || here.kind === "town") for (const b of p.suburbs) { const dd = Math.abs(b.x - x); if (dd < bd && b.name !== here.name) { bd = dd; part = b.name; } }
    return part ? { in: here.name, part } : { in: here.name };
  }
  const ahead = ts.find((t) => t.x0 > x) ?? ts[0]!;
  const dist = ahead.x0 > x ? ahead.x0 - x : ahead.x0 + V - x;
  return { next: ahead.name, distM: dist };
}

/** Objekte, die zwischen from und to (Weltdistanz, auch ueber Rundengrenzen) liegen; x0/x1 bereits verschoben. */
export function itemsInWindow(p: PlacedSurroundings, from: number, to: number): { it: PlacedItem; x0: number; x1: number }[] {
  const out: { it: PlacedItem; x0: number; x1: number }[] = [];
  const V = p.lengthM, its = p.items;
  if (!(V > 0) || !its.length) return out;
  for (let lap = Math.floor(from / V); lap <= Math.floor(to / V); lap++) {
    const base = lap * V, lo = from - base - p.maxSpan;
    let a = 0, b = its.length;
    while (a < b) { const m = (a + b) >> 1; if (its[m]!.x0 < lo) a = m + 1; else b = m; }
    for (let i = a; i < its.length; i++) {
      const it = its[i]!;
      if (it.x0 + base > to) break;
      if (it.x1 + base >= from) out.push({ it, x0: it.x0 + base, x1: it.x1 + base });
    }
  }
  return out;
}

/** Flaeche links (−1) bzw. rechts (+1) bei Weltdistanz x */
export function coverAt(p: PlacedSurroundings, x: number, side: -1 | 1): CoverClass {
  const V = p.lengthM;
  const i = Math.floor((((x % V) + V) % V) / p.step);
  const arr = side < 0 ? p.coverL : p.coverR;
  return COVER_CLASSES[arr[Math.max(0, Math.min(arr.length - 1, i))] ?? 0] ?? "none";
}

/** Naechstes benanntes Wahrzeichen voraus (bis `ahead` m) – fuer den Hinweis im Fahrbild */
export function nextHighlight(p: PlacedSurroundings, D: number, ahead = 300): { it: PlacedItem; distM: number; side: "links" | "rechts" | null } | null {
  let best: { it: PlacedItem; distM: number } | null = null;
  // Sondermodelle (Münster, Fernsehturm …) sieht man von weit her → doppelt so früh ankündigen
  for (const { it, x0, x1 } of itemsInWindow(p, D, D + ahead * 2)) {
    if (!it.name || it.rank < 2) continue;
    const dist = (x0 + x1) / 2 - D;
    if (dist < 15 || dist > (it.special ? ahead * 2 : ahead)) continue;
    // schon seitlich aus dem Blickfeld (weit abseits, z. B. Burg 170 m neben der Strasse) → kein Hinweis mehr
    const side = it.d0 * it.d1 > 0 ? Math.min(Math.abs(it.d0), Math.abs(it.d1)) : 0;
    if (side > dist * 1.4) continue;
    // naeher gewinnt, ein Wahrzeichen (Rang 3) darf bis 100 m weiter weg sein als etwas Kleineres
    if (!best || dist - it.rank * 100 < best.distM - best.it.rank * 100) best = { it, distM: dist };
  }
  return best ? { ...best, side: best.it.kind === "bridge" ? null : best.it.d0 >= 0 ? "rechts" : "links" } : null;
}
