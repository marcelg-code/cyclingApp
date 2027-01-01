import { useEffect, useState } from "react";
import type { RideRecord } from "@rideapp/core";
import { setRideFeeling } from "../db";
import { InfoLink } from "../knowledge/InfoLink";

/** Anstrengungsempfinden (RPE) nach Borg CR10, kurz auf Deutsch */
export const RPE_LABEL: Record<number, string> = {
  1: "sehr leicht", 2: "leicht", 3: "locker", 4: "etwas anstrengend", 5: "anstrengend", 6: "fordernd", 7: "hart", 8: "sehr hart", 9: "extrem hart", 10: "alles gegeben",
};
const rpeColor = (n: number) => (n <= 3 ? "#33d17a" : n <= 5 ? "#9bd13a" : n <= 7 ? "#f6d32d" : n <= 8 ? "#ff8519" : "#e5304a");

/** „Wie hat es sich angefühlt?“ – ein Tipp genuegt; erneutes Tippen nimmt die Angabe zurueck. Bleibt auf diesem Rechner. */
export function RideFeel({ ride, compact }: { ride: RideRecord; compact?: boolean }) {
  const rpe = ride.feel?.rpe ?? null;
  const [note, setNote] = useState(ride.feel?.note ?? "");
  useEffect(() => setNote(ride.feel?.note ?? ""), [ride.id, ride.feel?.note]);
  if (ride.source === "demo") return null;
  const save = (v: number | null, n: string) => void setRideFeeling(ride.id, v === null ? null : { rpe: v, note: n });
  return (
    <section className={compact ? "rs-card ride-feel" : "panel ride-feel"} aria-label="Gefühl nach der Fahrt">
      <header><h3>Wie hat es sich angefühlt? <InfoLink topic="rpe" label="Anstrengungsempfinden" /></h3>{rpe && <span className="chip"><i style={{ background: rpeColor(rpe) }} />{rpe}/10 · {RPE_LABEL[rpe]}</span>}</header>
      <div className="rpe-scale" role="group" aria-label="Anstrengung von 1 bis 10">
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
          <button key={n} aria-pressed={rpe === n} aria-label={`${n} von 10: ${RPE_LABEL[n]}`} title={RPE_LABEL[n]} className={rpe === n ? "on" : ""} style={{ ["--c" as string]: rpeColor(n) }}
            onClick={() => save(rpe === n ? null : n, note)}>{n}</button>
        ))}
      </div>
      <div className="rpe-ends muted small"><span>sehr leicht</span><span>alles gegeben</span></div>
      {rpe !== null && <input className="rpe-note" type="text" maxLength={500} value={note} placeholder="Notiz, z. B. schlecht geschlafen, schwere Beine …" aria-label="Notiz zur Fahrt"
        onChange={(e) => setNote(e.target.value)} onBlur={() => { if (note.trim() !== (ride.feel?.note ?? "")) save(rpe, note); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />}
      <p className="muted small">{rpe === null ? "Ein Tipp genügt. Empfehlung und Trainingsplan berücksichtigen dein Gefühl." : rpe >= 9 ? "Zählt als harter Tag: Morgen schlägt die App etwas Lockeres vor." : "Fließt in Empfehlung und Trainingsplan ein."} Bleibt auf diesem Rechner.</p>
    </section>
  );
}
