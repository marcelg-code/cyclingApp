import { escapeXml } from "./tcx";

/** Ein GPS-Punkt einer Outdoor-Fahrt oder Route. Optionale Sensorwerte wie vom Radcomputer. */
export interface TrackPoint {
  lat: number;
  lon: number;
  /** Hoehe m */
  ele?: number;
  /** ms seit Epoch */
  time?: number;
  power?: number;
  hr?: number;
  cadence?: number;
  /** Lufttemperatur °C (vom Radcomputer) */
  temp?: number;
  /** Geschwindigkeit m/s, falls vom Geraet geliefert */
  speed?: number;
  /** zurueckgelegte Strecke m, falls vom Geraet geliefert */
  distance?: number;
}

export interface Track { name?: string; points: TrackPoint[] }

const num = (s: string | undefined) => {
  if (s === undefined) return undefined;
  const v = Number(s.trim());
  return Number.isFinite(v) ? v : undefined;
};
const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** Inhalt des ersten Elements mit lokalem Namen `tag` (Namensraum-Praefix egal). */
function child(xml: string, tag: string): string | undefined {
  const m = new RegExp(`<(?:[\\w.-]+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?${tag}>`, "i").exec(xml);
  return m?.[1];
}
const attr = (tagOpen: string, name: string) => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, "i").exec(tagOpen)?.[1];

/**
 * Liest GPX 1.0/1.1 (Tracks <trkpt> und Routen <rtept>) inkl. gaengiger Erweiterungen:
 * Garmin TrackPointExtension (hr, cad, atemp), <power> (Wahoo/Strava-Export), Speed.
 * Rein textbasiert – keine Browser-APIs, damit core testbar und seiteneffektfrei bleibt.
 */
export function parseGpx(xml: string): Track {
  if (!/<gpx[\s>]/i.test(xml)) throw new Error("Keine GPX-Datei");
  const points: TrackPoint[] = [];
  const re = /<(trkpt|rtept)(\s[^>]*?)(\/>|>([\s\S]*?)<\/\1>)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const lat = num(attr(m[2]!, "lat")), lon = num(attr(m[2]!, "lon"));
    if (lat === undefined || lon === undefined || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const body = m[4] ?? "";
    const p: TrackPoint = { lat, lon };
    const ele = num(child(body, "ele"));
    if (ele !== undefined) p.ele = ele;
    const time = child(body, "time");
    if (time) { const t = Date.parse(time.trim()); if (Number.isFinite(t)) p.time = t; }
    const power = num(child(body, "power")) ?? num(child(body, "watts")) ?? num(child(body, "PowerInWatts"));
    if (power !== undefined) p.power = power;
    const hr = num(child(body, "hr"));
    if (hr !== undefined) p.hr = hr;
    const cad = num(child(body, "cad")) ?? num(child(body, "cadence"));
    if (cad !== undefined) p.cadence = cad;
    const temp = num(child(body, "atemp")) ?? num(child(body, "temp"));
    if (temp !== undefined) p.temp = temp;
    const speed = num(child(body, "speed"));
    if (speed !== undefined) p.speed = speed;
    points.push(p);
  }
  const trk = child(xml, "trk") ?? child(xml, "rte") ?? "";
  const name = child(trk, "name") ?? child(child(xml, "metadata") ?? "", "name");
  return { name: name ? decode(name.trim()) : undefined, points };
}

/** Schreibt GPX 1.1 mit Garmin-TrackPointExtension (hr, cad, atemp) und <power>. */
export function toGpx(t: Track, creator = "RideApp"): string {
  const pts = t.points.map((p) => {
    const ext: string[] = [];
    if (p.hr !== undefined) ext.push(`<gpxtpx:hr>${Math.round(p.hr)}</gpxtpx:hr>`);
    if (p.cadence !== undefined) ext.push(`<gpxtpx:cad>${Math.round(p.cadence)}</gpxtpx:cad>`);
    if (p.temp !== undefined) ext.push(`<gpxtpx:atemp>${p.temp.toFixed(1)}</gpxtpx:atemp>`);
    const tpx = ext.length ? `<gpxtpx:TrackPointExtension>${ext.join("")}</gpxtpx:TrackPointExtension>` : "";
    const pw = p.power !== undefined ? `<power>${Math.round(p.power)}</power>` : "";
    return `<trkpt lat="${p.lat.toFixed(7)}" lon="${p.lon.toFixed(7)}">` +
      (p.ele !== undefined ? `<ele>${p.ele.toFixed(1)}</ele>` : "") +
      (p.time !== undefined ? `<time>${new Date(p.time).toISOString().replace(/\.\d{3}Z$/, "Z")}</time>` : "") +
      (pw || tpx ? `<extensions>${pw}${tpx}</extensions>` : "") + `</trkpt>`;
  });
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<gpx version="1.1" creator="${escapeXml(creator)}" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">`,
    `<trk><name>${escapeXml(t.name ?? "Fahrt")}</name><trkseg>`,
    ...pts,
    `</trkseg></trk></gpx>`,
  ].join("\n");
}
