import { useState } from "react";
import type { RideRecord, UserProfile } from "@rideapp/core";
import { createBackup, downloadFile, restoreBackup } from "../backup";
import { DemoDataControls } from "../diary/DemoDataControls";
import { AutoBackupPanel } from "./AutoBackupPanel";

/** Daten: Sicherung herunterladen/einspielen, Demo-Daten. */
export function BackupSection({ profile, rides, onProfile }: { profile: UserProfile; rides: RideRecord[]; onProfile: (p: UserProfile) => void }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [withProfile, setWithProfile] = useState(false);
  const real = rides.filter((r) => r.source !== "demo").length;

  const exportAll = async () => {
    setBusy(true); setMsg(null);
    try {
      const b = await createBackup(profile);
      const json = JSON.stringify(b);
      downloadFile(`RideApp-Sicherung-${new Date().toISOString().slice(0, 10)}.json`, json, "application/json");
      setMsg({ ok: true, text: `Sicherung mit ${b.rides.length} Fahrten erstellt (${(json.length / 1024 / 1024).toFixed(1).replace(".", ",")} MB).` });
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(false); }
  };
  const importFile = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true); setMsg(null);
    try {
      const r = await restoreBackup(await f.text());
      if (withProfile && r.profile) onProfile({ ...r.profile, id: profile.id });
      setMsg({ ok: true, text: `${r.added} Fahrten${r.routes ? ` und ${r.routes} Strecken` : ""} eingespielt${r.skipped ? `, ${r.skipped} übersprungen (schon vorhanden oder ungültig)` : ""}${withProfile && r.profile ? ", Profil & Garage übernommen" : ""}.` });
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(false); }
  };

  return (
    <section className="panel">
      <h3>Daten & Sicherung</h3>
      <p className="muted small">{rides.length} Fahrten ({real} echte) liegen nur lokal im Browser-Speicher dieser Adresse. Nutzer-ID: <code>{profile.id.slice(0, 8)}</code>.
        Erstelle regelmäßig eine Sicherung – z. B. vor einem Browser-Reset oder für den Umzug auf einen anderen Rechner.</p>
      <div className="row-btns">
        <button className="btn primary" disabled={busy || rides.length === 0} onClick={exportAll}>Sicherung herunterladen</button>
        <label className="btn file-btn">Sicherung einspielen<input type="file" accept=".json,application/json" onChange={(e) => { void importFile(e.target.files?.[0]); e.target.value = ""; }} aria-label="Sicherungsdatei wählen" /></label>
        <label className="inline-field small"><input type="checkbox" checked={withProfile} onChange={(e) => setWithProfile(e.target.checked)} /> auch Profil & Garage übernehmen</label>
      </div>
      {msg && <div className={`notice ${msg.ok ? "ok" : "bad"}`} role="status">{msg.text}</div>}
      <AutoBackupPanel profile={profile} rides={rides} onProfile={onProfile} />
      <h3 style={{ marginTop: 16 }}>Demo-Daten</h3>
      <DemoDataControls profile={profile} rides={rides} />
    </section>
  );
}
