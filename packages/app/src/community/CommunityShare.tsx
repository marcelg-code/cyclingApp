import { useEffect, useState } from "react";
import { shareableActivity, type RideRecord } from "@rideapp/core";
import { desktopApi, isDesktop, type CommunityStatus } from "../desktop/api";
import { shareRide, unshareRide } from "./sync";

/** Fahrt-Detail: in die Community teilen bzw. zuruecknehmen (nur fuer Mitglieder mit freigegebenem Teilen). */
export function CommunityShare({ ride }: { ride: RideRecord }) {
  const [st, setSt] = useState<CommunityStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (isDesktop()) void desktopApi.communityStatus().then(setSt).catch(() => {}); }, []);
  if (!st?.joined || !st.settings.shareRides) return null;
  const shared = !!ride.uploads?.community;
  if (!shared && !shareableActivity(ride, st.settings)) return null;
  return (
    <>
      <button className={`btn ${shared ? "" : "primary"}`} disabled={busy} title={shared ? "Aus der Community entfernen" : "Zusammenfassung in der Community teilen (ohne GPS, HF/W/kg nur falls freigegeben)"}
        onClick={async () => {
          setBusy(true); setErr(null);
          try { if (shared) await unshareRide(ride); else if (!(await shareRide(ride, st))) setErr("Teilen fehlgeschlagen"); } finally { setBusy(false); }
        }}>{shared ? "In der Community ✓" : "In Community teilen"}</button>
      {err && <span className="chip bad">{err}</span>}
    </>
  );
}
