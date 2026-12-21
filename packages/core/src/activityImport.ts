import { decodeFit } from "./fit";
import { parseGpx, type TrackPoint } from "./gpx";

/**
 * Gemeinsames Format fuer Outdoor-Aktivitaeten – egal ob aus Datei, Wahoo-Cloud, Strava oder spaeter
 * weiteren Radcomputern. Alles Weitere (Profil, Leistungsschaetzung, Speicherung) arbeitet nur hiermit.
 */
export interface OutdoorActivity {
  name: string;
  /** Wo kommt sie her? (fuer Anzeige und Duplikat-Erkennung) */
  source: { kind: ActivitySourceKind; device?: string; externalId?: string; fileName?: string };
  /** ms seit Epoch, falls bekannt */
  startedAt?: number;
  points: TrackPoint[];
  /** true = gefahrene Tour mit Zeitstempeln, false = geplante Route */
  recorded: boolean;
  hasPower: boolean;
}

export type ActivitySourceKind = "file" | "wahoo" | "strava" | "garmin" | "karoo";

/**
 * Schnittstelle fuer Quellen, die Aktivitaeten liefern (Radcomputer, Cloud-Dienste).
 * Umsetzung folgt im naechsten Schritt (z.B. Wahoo Cloud API ueber den lokalen Dienst) – die App kennt nur dieses Interface.
 */
export interface ActivitySource {
  readonly kind: ActivitySourceKind;
  readonly label: string;
  /** Neue Aktivitaeten seit `since` (ms) auflisten */
  listSince(since: number): Promise<{ id: string; name: string; startedAt: number }[]>;
  /** Rohdatei (FIT/GPX) einer Aktivitaet holen */
  fetchFile(id: string): Promise<{ fileName: string; bytes: Uint8Array }>;
}

export type FileKind = "fit" | "gpx";

/** Dateityp anhand des Inhalts (nicht nur der Endung) erkennen. */
export function detectFileKind(bytes: Uint8Array): FileKind | null {
  if (bytes.length >= 12 && String.fromCharCode(bytes[8]!, bytes[9]!, bytes[10]!, bytes[11]!) === ".FIT") return "fit";
  const head = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 2048)));
  if (/<gpx[\s>]/i.test(head)) return "gpx";
  return null;
}

/** Datei (FIT oder GPX) in eine OutdoorActivity umwandeln. Reine Funktion – kein Netz, keine Speicherung. */
export function importActivityFile(fileName: string, bytes: Uint8Array, kind: ActivitySourceKind = "file"): OutdoorActivity {
  const type = detectFileKind(bytes);
  if (!type) throw new Error("Unbekanntes Dateiformat – erwartet wird FIT oder GPX");
  let name = fileName.replace(/\.[^.]+$/, "");
  let points: TrackPoint[];
  let device: string | undefined;
  if (type === "fit") {
    const fit = decodeFit(bytes);
    points = fit.points;
    device = fit.manufacturer;
  } else {
    const gpx = parseGpx(new TextDecoder().decode(bytes));
    points = gpx.points;
    if (gpx.name) name = gpx.name;
  }
  if (points.length < 2) throw new Error("Die Datei enthält keine GPS-Punkte");
  const timed = points.filter((p) => p.time !== undefined).length;
  return {
    name,
    source: { kind, device, fileName },
    startedAt: points.find((p) => p.time !== undefined)?.time,
    points,
    recorded: timed > points.length * 0.9,
    hasPower: points.some((p) => (p.power ?? 0) > 0),
  };
}
