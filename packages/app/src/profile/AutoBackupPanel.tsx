import { useCallback, useEffect, useMemo, useState } from "react";
import type { RideRecord, UserProfile } from "@rideapp/core";
import { desktopApi, isDesktop, type BackupIndex, type BackupUser } from "../desktop/api";
import { BACKUP_EVENT, backupProfile, restoreFromBackup, restoreRoutesFromBackup, runBackup, shouldBackup } from "../desktop/autoBackup";

const fmtDate = (t: number) => new Date(t).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const fahrten = (n: number) => `${n} Fahrt${n === 1 ? "" : "en"}`;
const fmtDay = (t: number) => new Date(t).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });

/** Automatische Sicherung im App-Datenordner: Status, Jetzt sichern, geloeschte Fahrten zurueckholen, Profil wieder koppeln. */
export function AutoBackupPanel({ profile, rides, onProfile }: { profile: UserProfile; rides: RideRecord[]; onProfile: (p: UserProfile) => void }) {
  const desktop = isDesktop();
  const [auto, setAuto] = useState<boolean | null>(null);
  const [dir, setDir] = useState("");
  const [idx, setIdx] = useState<BackupIndex | null>(null);
  const [users, setUsers] = useState<BackupUser[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [adopt, setAdopt] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!desktop) return;
    try {
      const [st, i, u] = await Promise.all([desktopApi.status(), desktopApi.backupIndex(profile.id), desktopApi.backupUsers()]);
      setAuto(st?.backup?.settings.auto ?? true); setDir(typeof u?.dir === "string" ? u.dir : "");
      setIdx(i && Array.isArray(i.rides) ? i : null); setUsers(Array.isArray(u?.users) ? u.users : []); // defensiv: Panel darf das Profil nie lahmlegen
      setNotice(typeof i?.notice === "string" ? i.notice : typeof u?.notice === "string" ? u.notice : null);
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
  }, [desktop, profile.id]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const h = () => void load();
    window.addEventListener(BACKUP_EVENT, h);
    return () => window.removeEventListener(BACKUP_EVENT, h);
  }, [load]);

  const localIds = useMemo(() => new Set(rides.map((r) => r.id)), [rides]);
  const missing = useMemo(() => (idx?.rides ?? []).filter((m) => !localIds.has(m.id)), [idx, localIds]);
  const unsaved = useMemo(() => { const k = new Set((idx?.rides ?? []).map((m) => m.id)); return rides.filter((r) => shouldBackup(r) && !k.has(r.id)).length; }, [idx, rides]);
  const others = users.filter((u) => u.userId !== profile.id && u.rides > 0);

  const act = async (fn: () => Promise<string>) => {
    setBusy(true); setMsg(null);
    try { setMsg({ ok: true, text: await fn() }); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(false); void load(); }
  };
  const backupNow = () => act(async () => {
    const r = await runBackup(profile);
    return `Sicherung abgeschlossen: ${r.saved} neu/geändert, ${fahrten(r.total)} gesichert${r.failed ? `, ${r.failed} fehlgeschlagen` : ""}.`;
  });
  const restore = (ids?: string[]) => act(async () => {
    const r = await restoreFromBackup(profile.id, ids);
    return `${r.added} Fahrt${r.added === 1 ? "" : "en"} wiederhergestellt${r.skipped ? `, ${r.skipped} übersprungen` : ""}.`;
  });
  const adoptProfile = (userId: string) => act(async () => {
    const p = await backupProfile(userId);
    if (!p) throw new Error("Profil in der Sicherung nicht lesbar");
    const r = await restoreFromBackup(userId);
    const nRoutes = await restoreRoutesFromBackup(userId);
    onProfile(p);
    setAdopt(null);
    return `Profil „${p.name || userId.slice(0, 8)}“ übernommen, ${fahrten(r.added)}${nRoutes ? ` und ${nRoutes} Strecke${nRoutes === 1 ? "" : "n"}` : ""} wiederhergestellt.`;
  });
  const toggle = (v: boolean) => act(async () => { await desktopApi.backupSettings({ auto: v }); return v ? "Automatische Sicherung eingeschaltet." : "Automatische Sicherung ausgeschaltet."; });

  if (!desktop) {
    return (
      <div className="autobackup">
        <h3>Automatische Sicherung</h3>
        <p className="muted small">Nur in der Desktop-App (<code>RideApp.exe</code> bzw. <code>pnpm desktop</code>): Fahrten werden dort beim Start, nach jeder Fahrt
          und täglich verschlüsselt im App-Datenordner gesichert. Hier bitte regelmäßig „Sicherung herunterladen“ nutzen.</p>
      </div>
    );
  }

  return (
    <div className="autobackup">
      <h3>Automatische Sicherung</h3>
      <label className="inline-field small">
        <input type="checkbox" checked={!!auto} disabled={auto === null || busy} onChange={(e) => void toggle(e.target.checked)} />
        automatisch sichern – beim Start, nach jeder Fahrt und täglich
      </label>
      <div className="backup-state" role="status" aria-label="Sicherungsstand">
        {idx && idx.lastRun > 0
          ? <><b>Zuletzt gesichert: {fmtDate(idx.lastRun)}</b><span>{fahrten(idx.rides.length)} in der Sicherung{unsaved > 0 ? ` · ${unsaved} noch nicht gesichert` : " · alles gesichert"}</span></>
          : <><b>Noch keine Sicherung</b><span>{unsaved === 0 ? "Noch keine eigenen Fahrten" : `${fahrten(unsaved)} warten auf die erste Sicherung`}</span></>}
        <span className="muted small">Ordner: <code>{dir}</code> · verschlüsselt, nur unter diesem Windows-Konto lesbar · gelöschte Fahrten bleiben erhalten</span>
      </div>
      {notice && <div className="notice warn" role="status">{notice}</div>}
      <div className="row-btns">
        <button className="btn" disabled={busy} onClick={() => void backupNow()}>Jetzt sichern</button>
      </div>

      {missing.length > 0 && (
        <div className="notice warn backup-missing">
          <div className="toolbar">
            <span><b>{missing.length} Fahrt{missing.length === 1 ? "" : "en"}</b> nur noch in der Sicherung (in der App gelöscht)</span>
            <button className="btn primary" disabled={busy} onClick={() => void restore()}>Alle wiederherstellen</button>
          </div>
          <ul className="backup-list">
            {missing.slice(0, 50).map((m) => (
              <li key={m.id}>
                <span>{fmtDay(m.startedAt)}</span><span className="name">{m.name}</span><span>{Math.round(m.durationSec / 60)} min</span>
                <button className="btn small" disabled={busy} onClick={() => void restore([m.id])} aria-label={`${m.name} wiederherstellen`}>Wiederherstellen</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {others.length > 0 && (
        <div className="backup-others">
          <h4>Sicherungen anderer Profile auf diesem Rechner</h4>
          <p className="muted small">Nach einem Browser-Reset bekommt die App eine neue Nutzer-ID. Hier koppelst du dich wieder mit deinem alten Profil und seinen Fahrten.</p>
          <ul className="backup-list">
            {others.map((u) => (
              <li key={u.userId}>
                <span className="name">{u.name || "Ohne Namen"} <code>{u.userId.slice(0, 8)}</code></span>
                <span>{fahrten(u.rides)}</span><span>Stand {u.lastRun ? fmtDay(u.lastRun) : "–"}</span>
                {adopt === u.userId
                  ? <span className="confirm">Aktuelles Profil ersetzen?
                      <button className="btn small primary" disabled={busy} onClick={() => void adoptProfile(u.userId)}>Ja, übernehmen</button>
                      <button className="btn small" onClick={() => setAdopt(null)}>Abbrechen</button></span>
                  : <button className="btn small" disabled={busy} onClick={() => setAdopt(u.userId)}>Profil &amp; Fahrten übernehmen</button>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {msg && <div className={`notice ${msg.ok ? "ok" : "bad"}`}>{msg.text}</div>}
    </div>
  );
}
