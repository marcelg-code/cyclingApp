import { encodeFitCourse, makeUserRoute, routePoints, toGpx, type RouteOrigin, type RouteSource, type SurfaceClass, type TrackPoint, type UserRoute } from "@rideapp/core";
import { db, newId, saveRoute } from "../db";
import { downloadFile } from "../backup";
import { bytesToB64 } from "../fileBytes";
import { desktopApi } from "../desktop/api";
import { autoLoadSurroundings } from "./surroundings";

const fileName = (r: UserRoute, ext: string) => `${r.name.replace(/[^A-Za-z0-9ÄÖÜäöüß _-]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "Strecke"}.${ext}`;

/** Punkte (Datei, Planung) als eigene Strecke speichern – danach indoor fahrbar. */
export async function saveAsRoute(o: { name: string; origin: RouteOrigin; points: TrackPoint[]; waypoints?: [number, number][]; roundTrip?: boolean; surfaces?: SurfaceClass[]; id?: string; source?: RouteSource }): Promise<UserRoute> {
  const prev = o.id ? await db.routes.get(o.id) : undefined;
  const r = makeUserRoute({ id: o.id ?? newId(), name: o.name, origin: o.origin, points: o.points, waypoints: o.waypoints, roundTrip: o.roundTrip, surfaces: o.surfaces, source: o.source });
  const merged: UserRoute = prev ? { ...r, createdAt: prev.createdAt } : r; // beim Bearbeiten: Wahoo-Verknuepfung verfaellt (Strecke geaendert)
  await saveRoute(merged);
  autoLoadSurroundings(merged); // neue/geaenderte Spur: echte Umgebung im Hintergrund laden
  return merged;
}

export function exportRouteGpx(r: UserRoute) {
  downloadFile(fileName(r, "gpx"), toGpx({ name: r.name, points: routePoints(r) }), "application/gpx+xml");
}

export function exportRouteFit(r: UserRoute) {
  downloadFile(fileName(r, "fit"), encodeFitCourse(routePoints(r), r.name), "application/vnd.ant.fit");
}

/** Abstieg aus der Spur (Anstieg ist gespeichert). */
function descentOf(r: UserRoute): number {
  let d = 0;
  for (let i = 1; i < r.track.length; i++) { const de = r.track[i]![2] - r.track[i - 1]![2]; if (de < 0) d -= de; }
  return d;
}

/** Strecke als FIT-Kurs an Wahoo senden (erscheint in der Wahoo-App und auf dem ELEMNT). */
export async function sendRouteToWahoo(r: UserRoute): Promise<string> {
  const fit = encodeFitCourse(routePoints(r), r.name);
  const res = await desktopApi.wahooUploadRoute({
    name: r.name, externalId: `rideapp-route-${r.id}`.slice(0, 64), fitBase64: bytesToB64(fit),
    distance: r.distanceM, ascent: r.gainM, descent: Math.round(descentOf(r)), startLat: r.track[0]![0], startLng: r.track[0]![1],
  });
  await db.routes.update(r.id, { wahoo: { id: res.id, at: Date.now() } });
  return res.id;
}
