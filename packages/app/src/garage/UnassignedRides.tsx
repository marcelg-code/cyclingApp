import { useMemo, useState } from "react";
import type { Bike, RideRecord } from "@rideapp/core";
import { setRidesBike } from "../db";
import { fmtNum } from "../theme";

const origin = (r: RideRecord) => (r.source === "outdoor" ? (r.outdoor?.powerEstimated === false ? "🌍 Outdoor · ⚡ gemessen" : "🌍 Outdoor") : r.source === "import" ? (r.external?.kind === "zwift" ? "Zwift" : "Import") : "Indoor");

/** Fahrten ohne Rad direkt in der Garage dem gewaehlten Rad zuordnen (statt einzeln im Tagebuch). */
export function UnassignedRides({ rides, bike }: { rides: readonly RideRecord[]; bike: Bike }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [msg, setMsg] = useState("");
  const list = useMemo(() => rides.filter((r) => !r.bike && r.source !== "demo").sort((a, b) => b.startedAt - a.startedAt), [rides]);
  const chosen = list.filter((r) => picked.has(r.id));
  const km = chosen.reduce((a, r) => a + r.summary.distanceKm, 0);
  if (!list.length) return msg ? <p className="muted small" role="status">{msg}</p> : null;

  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (!n.delete(id)) n.add(id); return n; });
  const assign = async () => {
    try {
      await setRidesBike(chosen.map((r) => r.id), bike);
      setPicked(new Set());
      setMsg(`${chosen.length} Fahrt${chosen.length > 1 ? "en" : ""} (${fmtNum(km, 1)} km) zählen jetzt für „${bike.name}“.`);
    } catch (e) { setMsg(`Zuordnen fehlgeschlagen: ${(e as Error).message}`); }
  };
  return (
    <div className="gx-unassigned">
      <button className="btn small" aria-expanded={open} onClick={() => setOpen(!open)}>🚲 {list.length} Fahrt{list.length > 1 ? "en" : ""} ohne Rad {open ? "▾" : "zuordnen ▸"}</button>
      {open && (
        <div className="gx-un-body">
          <ul aria-label="Fahrten ohne Rad">
            {list.map((r) => (
              <li key={r.id}>
                <label>
                  <input type="checkbox" checked={picked.has(r.id)} onChange={() => toggle(r.id)} />
                  <span className="muted">{new Date(r.startedAt).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit" })}</span>
                  <span className="gx-un-name">{r.name}</span>
                  <small className="muted">{origin(r)}</small>
                  <b>{fmtNum(r.summary.distanceKm, 1)} km</b>
                </label>
              </li>
            ))}
          </ul>
          {!!bike.startKm && <p className="muted small">„{bike.name}“ startet mit {fmtNum(bike.startKm, 0)} km. Fahrten, die darin schon enthalten sind, bitte nicht zuordnen – sie zählen sonst doppelt.</p>}
          <div className="row-btns">
            <button className="btn primary" disabled={!chosen.length} onClick={() => void assign()}>{chosen.length ? `${chosen.length} Fahrt${chosen.length > 1 ? "en" : ""} (${fmtNum(km, 1)} km) „${bike.name}“ zuordnen` : "Fahrten auswählen"}</button>
            <button className="btn" onClick={() => setPicked(chosen.length === list.length ? new Set() : new Set(list.map((r) => r.id)))}>{chosen.length === list.length ? "Keine" : "Alle"} auswählen</button>
          </div>
        </div>
      )}
      {msg && <p className="muted small" role="status">{msg}</p>}
    </div>
  );
}
