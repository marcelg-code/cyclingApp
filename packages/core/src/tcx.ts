import type { RideStreams } from "./ride";

/** Optionale GPS-Spuren (Outdoor). Gleich lang wie die Streams, NaN = kein Wert. */
export interface PositionStreams { lat: ArrayLike<number>; lon: ArrayLike<number>; ele?: ArrayLike<number> }

export interface TcxOptions {
  streams: RideStreams;
  /** ms seit Epoch */
  startedAt: number;
  /** Herzfrequenz mitsenden? (Gesundheitsdaten – standardmaessig aus) */
  includeHr: boolean;
  position?: PositionStreams;
  notes?: string;
}

export const escapeXml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

const iso = (t: number) => new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z");
const r1 = (v: number) => Math.round(v * 10) / 10;

/**
 * Erzeugt eine TCX-Datei (Garmin Training Center v2) mit Leistung (ns3:Watts), Kadenz, Geschwindigkeit,
 * Distanz und optional Herzfrequenz und Position. Jeder Trackpoint hat eine Zeit (Strava-Pflicht).
 */
export function rideToTcx(o: TcxOptions): string {
  const s = o.streams;
  const n = s.power.length;
  let dist = 0, hrSum = 0, hrN = 0, hrMax = 0, cadSum = 0, cadN = 0, work = 0;
  const pts: string[] = [];
  for (let i = 0; i < n; i++) {
    const speedMs = (s.speed[i] ?? 0) / 3.6;
    dist += speedMs; // 1 Hz
    const hr = s.hr[i] ?? 0, cad = s.cadence[i] ?? 0, p = s.power[i] ?? 0;
    work += p;
    if (hr > 0) { hrSum += hr; hrN++; hrMax = Math.max(hrMax, hr); }
    if (cad > 0) { cadSum += cad; cadN++; }
    let pos = "";
    const alt = s.ele?.[i];
    if (!o.position?.ele && alt !== undefined && Number.isFinite(alt)) pos = `<AltitudeMeters>${r1(alt)}</AltitudeMeters>`;
    if (o.position) {
      const la = o.position.lat[i], lo = o.position.lon[i];
      if (la !== undefined && lo !== undefined && Number.isFinite(la) && Number.isFinite(lo)) {
        pos = `<Position><LatitudeDegrees>${la.toFixed(7)}</LatitudeDegrees><LongitudeDegrees>${lo.toFixed(7)}</LongitudeDegrees></Position>`;
      }
      const el = o.position.ele?.[i];
      if (el !== undefined && Number.isFinite(el)) pos += `<AltitudeMeters>${r1(el)}</AltitudeMeters>`;
    }
    pts.push(
      `<Trackpoint><Time>${iso(o.startedAt + i * 1000)}</Time>${pos}<DistanceMeters>${r1(dist)}</DistanceMeters>` +
      (o.includeHr && hr > 0 ? `<HeartRateBpm><Value>${Math.round(hr)}</Value></HeartRateBpm>` : "") +
      (cad > 0 ? `<Cadence>${Math.min(254, Math.round(cad))}</Cadence>` : "") +
      `<Extensions><ns3:TPX><ns3:Speed>${speedMs.toFixed(2)}</ns3:Speed><ns3:Watts>${Math.round(p)}</ns3:Watts></ns3:TPX></Extensions></Trackpoint>`,
    );
  }
  const hrLap = o.includeHr && hrN
    ? `<AverageHeartRateBpm><Value>${Math.round(hrSum / hrN)}</Value></AverageHeartRateBpm><MaximumHeartRateBpm><Value>${Math.round(hrMax)}</Value></MaximumHeartRateBpm>`
    : "";
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">`,
    `<Activities><Activity Sport="Biking"><Id>${iso(o.startedAt)}</Id>`,
    `<Lap StartTime="${iso(o.startedAt)}"><TotalTimeSeconds>${n}</TotalTimeSeconds><DistanceMeters>${r1(dist)}</DistanceMeters>`,
    `<Calories>${Math.round(work / 1000)}</Calories>${hrLap}<Intensity>Active</Intensity>`,
    cadN ? `<Cadence>${Math.round(cadSum / cadN)}</Cadence>` : "",
    `<TriggerMethod>Manual</TriggerMethod><Track>`,
    pts.join("\n"),
    `</Track></Lap>`,
    o.notes ? `<Notes>${escapeXml(o.notes)}</Notes>` : "",
    `</Activity></Activities></TrainingCenterDatabase>`,
  ].join("\n");
}
