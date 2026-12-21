import { useState } from "react";
import type { RideRecord, UserProfile } from "@rideapp/core";
import { clearDemo, seedDemo } from "../db";

/** Demo-Daten (6 Monate) laden oder entfernen. Echte Fahrten bleiben unberuehrt. */
export function DemoDataControls({ profile, rides }: { profile: UserProfile; rides: RideRecord[] }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const demoCount = rides.filter((r) => r.source === "demo").length;

  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    setMsg(null);
    try { setMsg(await fn()); } catch (e) { setMsg(`Fehler: ${(e as Error).message}`); } finally { setBusy(false); }
  };

  return (
    <div className="demo-controls">
      <button className="btn primary" disabled={busy} onClick={() => run(async () => `${await seedDemo(profile)} Demo-Fahrten erzeugt.`)}>
        {busy ? "Arbeite…" : "6 Monate Demo-Daten laden"}
      </button>
      <button className="btn" disabled={busy || demoCount === 0} onClick={() => run(async () => `${await clearDemo()} Demo-Fahrten gelöscht.`)}>
        Demo-Daten löschen ({demoCount})
      </button>
      {msg && <span className="muted" role="status">{msg}</span>}
    </div>
  );
}
