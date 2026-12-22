import { CATEGORY_LABELS, rideToTcx, type RideRecord, type UploadState } from "@rideapp/core";
import { db, getStreams } from "../db";
import { DesktopApiError, desktopApi, isDesktop, type DesktopStatus } from "./api";

const setState = (id: string, strava: UploadState) =>
  db.rides.where("id").equals(id).modify((r) => { r.uploads = { ...(r.uploads ?? {}), strava }; });

/** Kurze Beschreibung fuer Strava – nur Trainingskennzahlen, keine persoenlichen Profildaten. */
export function stravaDescription(r: RideRecord): string {
  const s = r.summary;
  return [
    `${CATEGORY_LABELS[r.category]} · Indoor mit RideApp`,
    `NP ${Math.round(s.np)} W · Ø ${Math.round(s.avgPower)} W · IF ${s.intensityFactor.toFixed(2)} · TSS ${Math.round(s.tss)}`,
  ].join("\n");
}

/** Darf diese Fahrt hochgeladen werden? Demo-Daten nie. */
/** Nur echte, in RideApp gefahrene Fahrten – nie Demo, Simulator oder Importe (CLAUDE.md). */
export const canUpload = (r: RideRecord) => r.source === "live" && !r.simulated;

/**
 * Laedt eine Fahrt als TCX ueber den lokalen Dienst zu Strava hoch und speichert den Status an der Fahrt.
 * Herzfrequenz nur, wenn in den Einstellungen freigegeben.
 */
export async function uploadToStrava(r: RideRecord, includeHr: boolean): Promise<UploadState> {
  if (!canUpload(r)) throw new Error("Demo-, Simulator- und importierte Fahrten werden nicht hochgeladen");
  const streams = await getStreams(r.id);
  if (!streams) throw new Error("Rohdaten der Fahrt fehlen");
  await setState(r.id, { status: "uploading", at: Date.now() });
  let state: UploadState;
  try {
    const res = await desktopApi.upload({
      externalId: `rideapp-${r.id}`.slice(0, 64),
      name: r.name,
      description: stravaDescription(r),
      trainer: true,
      tcx: rideToTcx({ streams, startedAt: r.startedAt, includeHr }),
    });
    state = res.activityId
      ? { status: "done", at: Date.now(), activityId: res.activityId }
      : res.duplicate
        ? { status: "duplicate", at: Date.now(), error: res.error ?? "Bereits auf Strava vorhanden" }
        : { status: "error", at: Date.now(), error: res.error ?? (res.status || "Strava verarbeitet die Datei noch – später erneut prüfen") };
  } catch (e) {
    state = { status: "error", at: Date.now(), error: e instanceof DesktopApiError || e instanceof Error ? e.message : "Unbekannter Fehler" };
  }
  await setState(r.id, state);
  return state;
}

/** Nach dem Speichern einer Fahrt: automatisch hochladen, falls verbunden und eingeschaltet. */
export async function autoUploadIfEnabled(r: RideRecord): Promise<UploadState | null> {
  if (!isDesktop() || !canUpload(r)) return null;
  let st: DesktopStatus;
  try { st = await desktopApi.status(); } catch { return null; }
  if (!st.strava.connected || !st.strava.settings.autoUpload) return null;
  return uploadToStrava(r, st.strava.settings.includeHr);
}

export const stravaActivityUrl = (id: string) => `https://www.strava.com/activities/${encodeURIComponent(id)}`;
