import { useEffect, useState } from "react";
import type { RideRecord } from "@rideapp/core";
import { desktopApi, isDesktop, type DesktopStatus } from "../desktop/api";
import { canUpload, stravaActivityUrl, uploadToStrava } from "../desktop/stravaSync";

/** Strava-Status einer Fahrt plus Upload-Knopf (nur Desktop-App, nur echte Fahrten). */
export function StravaStatus({ ride }: { ride: RideRecord }) {
  const [st, setSt] = useState<DesktopStatus | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (isDesktop()) desktopApi.status().then(setSt).catch(() => setSt(null)); }, []);
  const u = ride.uploads?.strava;

  if (u?.status === "done" && u.activityId) {
    return <a className="chip ok strava-link" href={stravaActivityUrl(u.activityId)} target="_blank" rel="noopener noreferrer">Auf Strava ansehen ↗</a>;
  }
  if (!isDesktop() || !canUpload(ride) || !st?.strava.connected) {
    return u ? <span className="chip" title={u.error}>{label(u.status)}</span> : null;
  }
  return (
    <span className="strava-status">
      {u && u.status !== "uploading" && <span className={`chip ${u.status === "error" ? "bad" : ""}`} title={u.error}>{label(u.status)}</span>}
      <button className="btn" disabled={busy || u?.status === "uploading"} onClick={async () => { setBusy(true); try { await uploadToStrava(ride, st.strava.settings.includeHr); } finally { setBusy(false); } }}>
        {busy || u?.status === "uploading" ? "Lade hoch…" : u ? "Erneut zu Strava" : "Zu Strava hochladen"}
      </button>
    </span>
  );
}

const label = (s: string) => ({ done: "Auf Strava", duplicate: "Schon auf Strava", error: "Strava-Upload fehlgeschlagen", uploading: "Lädt hoch…" } as Record<string, string>)[s] ?? s;
