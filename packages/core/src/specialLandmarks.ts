/**
 * Sondermodelle: bekannte Bauwerke bekommen eine eigene, wiedererkennbare Figur statt des Basis-Objekts (Kirche, Turm, Tor …).
 * Erkannt wird ueber die Lage (fester Punkt, Umkreis) und – wenn vorhanden – den Namen aus OpenStreetMap.
 * Das Repertoire ist bewusst getrennt vom Basis-Setup: der Zeichencode wird in der App nur geladen, wenn eine Strecke
 * eines dieser Bauwerke enthaelt. Neue Eintraege: Punkt, Umkreis, Arten, Masse – und eine Figur in app/ride/specialModels.ts.
 */
export type SpecialModel =
  | "ulm-minster" | "cologne-cathedral" | "freiburg-minster" | "munich-frauenkirche" | "dresden-frauenkirche" | "hamburg-michel"
  | "stuttgart-tvtower" | "berlin-tvtower" | "munich-olympiaturm" | "stuttgart-hbf" | "brandenburg-gate" | "neuschwanstein";

type Kind = "church" | "chapel" | "castle" | "gate" | "tower" | "commtower" | "building";

export interface SpecialLandmark {
  id: SpecialModel;
  name: string;
  lat: number; lon: number;
  /** so weit darf das OSM-Objekt vom Punkt entfernt liegen (m) */
  radiusM: number;
  /** passende Arten in OSM (Basis-Objekt) */
  kinds: readonly Kind[];
  /** Name in OSM (optional, zur Sicherheit bei mehreren Objekten im Umkreis) */
  match?: RegExp;
  /** Hoehe Gebaeude/Schaft und Spitze (m), Laenge × Tiefe (m) */
  h: number; top: number; len: number; depth: number;
  /** so weit seitlich der Strecke ist es noch zu sehen (m) */
  visibleM: number;
}

export const SPECIAL_LANDMARKS: readonly SpecialLandmark[] = [
  { id: "ulm-minster", name: "Ulmer Münster", lat: 48.3985, lon: 9.9925, radiusM: 120, kinds: ["church", "building"], match: /m[üu]nster/i, h: 41, top: 161.5, len: 123, depth: 49, visibleM: 900 },
  { id: "cologne-cathedral", name: "Kölner Dom", lat: 50.9413, lon: 6.9583, radiusM: 130, kinds: ["church", "building"], match: /dom|cathedral|petrus/i, h: 43, top: 157, len: 144, depth: 86, visibleM: 900 },
  { id: "freiburg-minster", name: "Freiburger Münster", lat: 47.9955, lon: 7.8522, radiusM: 100, kinds: ["church", "building"], match: /m[üu]nster/i, h: 30, top: 116, len: 125, depth: 30, visibleM: 700 },
  { id: "munich-frauenkirche", name: "Frauenkirche", lat: 48.1386, lon: 11.5736, radiusM: 90, kinds: ["church", "building"], match: /frauen|lieben frau/i, h: 37, top: 99, len: 109, depth: 40, visibleM: 700 },
  { id: "dresden-frauenkirche", name: "Frauenkirche", lat: 51.0519, lon: 13.7417, radiusM: 80, kinds: ["church", "building"], match: /frauen/i, h: 40, top: 91, len: 50, depth: 42, visibleM: 700 },
  { id: "hamburg-michel", name: "St. Michaelis (Michel)", lat: 53.5484, lon: 9.9788, radiusM: 80, kinds: ["church", "building"], match: /michael/i, h: 27, top: 132, len: 70, depth: 52, visibleM: 800 },
  { id: "stuttgart-tvtower", name: "Fernsehturm Stuttgart", lat: 48.7557, lon: 9.1904, radiusM: 120, kinds: ["commtower", "tower"], h: 217, top: 217, len: 12, depth: 12, visibleM: 2500 },
  { id: "berlin-tvtower", name: "Berliner Fernsehturm", lat: 52.5208, lon: 13.4094, radiusM: 120, kinds: ["commtower", "tower"], h: 368, top: 368, len: 32, depth: 32, visibleM: 3000 },
  { id: "munich-olympiaturm", name: "Olympiaturm", lat: 48.1744, lon: 11.5537, radiusM: 120, kinds: ["commtower", "tower"], h: 291, top: 291, len: 16, depth: 16, visibleM: 2500 },
  { id: "stuttgart-hbf", name: "Hauptbahnhof Stuttgart", lat: 48.7843, lon: 9.1820, radiusM: 200, kinds: ["building", "tower"], match: /hauptbahnhof|bonatz|bahnhofsturm/i, h: 25, top: 58, len: 120, depth: 30, visibleM: 600 },
  { id: "brandenburg-gate", name: "Brandenburger Tor", lat: 52.5163, lon: 13.3777, radiusM: 80, kinds: ["gate", "building"], match: /brandenburger/i, h: 26, top: 26, len: 11, depth: 65, visibleM: 500 },
  { id: "neuschwanstein", name: "Schloss Neuschwanstein", lat: 47.5576, lon: 10.7498, radiusM: 150, kinds: ["castle", "building"], match: /neuschwanstein/i, h: 30, top: 65, len: 110, depth: 40, visibleM: 2500 },
];

/** Sondermodelle in der Naehe einer Spur (grober Vorfilter: Rechteck um die Spur + groesste Sichtweite) */
export function specialsNear(track: readonly (readonly number[])[]): SpecialLandmark[] {
  if (!track.length) return [];
  let la0 = Infinity, la1 = -Infinity, lo0 = Infinity, lo1 = -Infinity;
  for (const p of track) { la0 = Math.min(la0, p[0]!); la1 = Math.max(la1, p[0]!); lo0 = Math.min(lo0, p[1]!); lo1 = Math.max(lo1, p[1]!); }
  const m = 3500 / 111_320, mlo = m / Math.cos((((la0 + la1) / 2) * Math.PI) / 180);
  return SPECIAL_LANDMARKS.filter((s) => s.lat >= la0 - m && s.lat <= la1 + m && s.lon >= lo0 - mlo && s.lon <= lo1 + mlo);
}
