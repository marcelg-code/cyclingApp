import { useCallback, useEffect, useState } from "react";
import type { UserProfile } from "@rideapp/core";
import { DesktopApiError, desktopApi, isDesktop, type DesktopStatus } from "../desktop/api";
import { OPEN_INBOX_KEY, acceptWahoo, checkWahoo, dismissWahoo, markWahooSeen, restoreDismissedWahoo, type WahooInbox } from "../desktop/wahooSync";
import { fmtNum } from "../theme";

const NOTICES: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "Wahoo ist verbunden – deine Fahrten können jetzt importiert werden." },
  denied: { ok: false, text: "Zugriff bei Wahoo abgelehnt – es wurde nichts gespeichert." },
  state: { ok: false, text: "Die Anmeldung ist abgelaufen oder stammt nicht von dieser App. Bitte erneut verbinden." },
  error: { ok: false, text: "Verbindung fehlgeschlagen. Stimmen Client-ID und Weiterleitungs-URL (Redirect)? Details im RideApp-Fenster." },
};

/** Wahoo ELEMNT BOLT (und andere Wahoo-Geraete) ueber die Wahoo Cloud API: Fahrten ins Tagebuch uebernehmen. */
export function WahooCard({ profile, notice }: { profile: UserProfile; notice?: string | null }) {
  const desktop = isDesktop();
  const [st, setSt] = useState<DesktopStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(notice ? NOTICES[notice] ?? null : null);
  const [clientId, setClientId] = useState("");
  const [inbox, setInbox] = useState<WahooInbox | null>(null);
  const [pages, setPages] = useState(1);
  const [picked, setPicked] = useState<Set<number>>(new Set());

  const load = useCallback(async () => { try { setSt(await desktopApi.status()); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } }, []);
  useEffect(() => { if (desktop) void load(); }, [desktop, load]);
  // Sprung aus dem Start-Hinweis („Ansehen“): Posteingang gleich oeffnen
  const [autoOpen] = useState(() => { try { const v = sessionStorage.getItem(OPEN_INBOX_KEY); sessionStorage.removeItem(OPEN_INBOX_KEY); return !!v; } catch { return false; } });
  useEffect(() => {
    if (autoOpen && st?.wahoo?.connected && !inbox) void run(() => loadInbox(1)).then(() => document.getElementById("wahoo-inbox")?.scrollIntoView?.({ block: "center" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpen, st?.wahoo?.connected]);

  const run = async (fn: () => Promise<DesktopStatus | void>, ok?: string) => {
    setBusy(true); setMsg(null);
    try { const r = await fn(); if (r) setSt(r); if (ok) setMsg({ ok: true, text: ok }); }
    catch (e) { setMsg({ ok: false, text: e instanceof DesktopApiError || e instanceof Error ? e.message : String(e) }); }
    finally { setBusy(false); }
  };
  /** Posteingang laden: nur die Liste, keine Dateien; neue Fahrten sind vorausgewaehlt. */
  const loadInbox = async (n = pages) => {
    const box = await checkWahoo(n);
    setInbox(box); setPages(n);
    setPicked(new Set(box.pending.map((x) => x.id)));
    await markWahooSeen(box.pending);
  };

  const header = (
    <header className="conn-head">
      <span className="conn-logo wahoo" aria-hidden>W</span>
      <div><strong>Wahoo ELEMNT BOLT</strong><div className="muted small">Outdoor-Fahrten automatisch ins Tagebuch</div></div>
      <span className={`chip ${st?.wahoo?.connected ? "ok" : ""}`}>{st?.wahoo?.connected ? "Verbunden" : desktop ? "Nicht verbunden" : "Desktop-App nötig"}</span>
    </header>
  );

  if (!desktop) {
    return (
      <article className="conn-card">
        {header}
        <p className="small">Die Wahoo-Verbindung läuft – wie Strava – nur in der Desktop-App (<code>RideApp.exe</code>), damit die Zugangsdaten verschlüsselt auf deinem Rechner bleiben.</p>
        <p className="small">Ohne Verbindung: FIT-Datei vom BOLT (USB oder ELEMNT-App „Teilen“) unter <b>Outdoor</b> öffnen und ins Tagebuch übernehmen.</p>
      </article>
    );
  }
  if (!st) return <article className="conn-card">{header}<p className="muted">Lade Status…</p></article>;
  const w = st.wahoo;
  if (!w) return <article className="conn-card">{header}<p className="muted small">Der lokale Dienst ist älter und kennt Wahoo noch nicht – bitte RideApp.exe aktualisieren.</p></article>;

  return (
    <article className="conn-card">
      {header}
      {msg && <div className={`notice ${msg.ok ? "ok" : "bad"}`} role="status">{msg.text}</div>}
      {!w.configured && (
        <ol className="steps">
          <li>Auf <a href="https://developers.wahooligan.com" target="_blank" rel="noopener noreferrer">developers.wahooligan.com</a> eine App anlegen:
            <ul className="small">
              <li>„Confidential?“: <b>No</b> (dann ist kein Secret nötig – PKCE)</li>
              <li>Redirect-URI: <code>{w.redirectUri}</code>
                {w.settings.bridge
                  ? <span className="muted small block">Wahoo verlangt eine https-Adresse. Diese Brückenseite reicht die Anmeldung nur an RideApp auf diesem Rechner (127.0.0.1) weiter – ohne den geheimen PKCE-Schlüssel in RideApp ist der Code wertlos.</span>
                  : <span className="muted small block">Direkte lokale Adresse (nur, wenn dein Wahoo-Portal http erlaubt).</span>}
              </li>
              <li>Scopes: <code>user_read</code>, <code>workouts_read</code> (optional <code>routes_write</code> zum Senden von Routen)</li>
            </ul>
          </li>
          <li className="small">
            <label className="inline-field"><input type="checkbox" checked={!!w.settings.bridge} disabled={busy}
              onChange={(e) => void run(() => desktopApi.wahooSettings({ bridge: e.target.checked ? (w.defaultBridge ?? "") : "" }))} />
              HTTPS-Brücke als Redirect-URI verwenden (empfohlen – Wahoo verlangt https)</label>
          </li>
          <li>Client-ID eintragen:
            <form className="cred-form one" onSubmit={(e) => { e.preventDefault(); void run(() => desktopApi.wahooSetClient(clientId.trim()), "Client-ID gespeichert."); }}>
              <label>Wahoo Client-ID<input autoComplete="off" spellCheck={false} value={clientId} onChange={(e) => setClientId(e.target.value)} required /></label>
              <div className="row-btns"><button className="btn primary" disabled={busy}>Speichern</button></div>
            </form>
          </li>
          <li className="muted">Mit Wahoo verbinden (nur Lesezugriff).</li>
        </ol>
      )}
      {w.configured && !w.connected && (
        <div className="conn-body">
          <p className="small">Client-ID hinterlegt. Jetzt bei Wahoo anmelden. RideApp fragt nur <b>Lesen</b> an (Profil, Workouts) – es wird nichts bei Wahoo geändert.</p>
          <div className="row-btns">
            <button className="btn primary" disabled={busy} onClick={() => run(async () => { const { url } = await desktopApi.wahooAuthorizeUrl(); window.location.assign(url); })}>Mit Wahoo verbinden</button>
            <button className="btn danger" disabled={busy} onClick={() => run(() => desktopApi.wahooForget(), "Wahoo-Daten gelöscht.")}>Client-ID löschen</button>
          </div>
        </div>
      )}
      {w.connected && (
        <div className="conn-body">
          <label className="switch">
            <input type="checkbox" role="switch" checked={w.settings.autoImport} disabled={busy} onChange={() => run(() => desktopApi.wahooSettings({ autoImport: !w.settings.autoImport }))} />
            <span className="switch-ui" aria-hidden />
            <span><span>Beim Start nach neuen Fahrten schauen</span><span className="muted small block">
              Zeigt nur einen Hinweis – ins Tagebuch kommt eine Fahrt erst, wenn du sie übernimmst.</span></span>
          </label>
          <label className="switch">
            <input type="checkbox" role="switch" checked={!!w.settings.routes} disabled={busy} onChange={() => run(() => desktopApi.wahooSettings({ routes: !w.settings.routes }))} />
            <span className="switch-ui" aria-hidden />
            <span><span>Routen an Wahoo senden erlauben</span><span className="muted small block">
              Geplante Touren (Outdoor → Meine Strecken → „An Wahoo senden“) landen in deinem Wahoo-Konto. Auf den Radcomputer: am Gerät
              „Routen“ → synchronisieren (ältere ELEMNT/BOLT zeigen sie nicht in der ELEMNT-App an, holen sie aber so). Braucht die Berechtigung „routes_write“ (im Wahoo-Entwicklerportal für deine App aktivieren)
              und danach einmal neu verbinden.</span></span>
          </label>
          {w.settings.routes && !w.routesAllowed && (
            <div className="notice warn small">Noch keine Berechtigung zum Senden von Routen.
              <button className="btn sm" style={{ marginLeft: 8 }} disabled={busy} onClick={() => run(async () => { const { url } = await desktopApi.wahooAuthorizeUrl(); window.location.assign(url); })}>Neu verbinden</button>
            </div>
          )}
          <div className="row-btns">
            <button className="btn primary" disabled={busy} onClick={() => run(() => loadInbox(1))}>Neue Fahrten prüfen</button>
            <button className="btn" disabled={busy} onClick={() => run(async () => { const r = await desktopApi.wahooDisconnect(); setInbox(null); setMsg({ ok: r.revoked, text: r.revoked ? "Getrennt – Zugriff bei Wahoo entzogen." : "Lokal getrennt; Widerruf bei Wahoo nicht bestätigt." }); return r; })}>Trennen</button>
          </div>
          {inbox && (
            <div className="wahoo-inbox" id="wahoo-inbox" aria-label="Neue Wahoo-Fahrten">
              {inbox.pending.length === 0 ? (
                <p className="muted small">Keine neuen Fahrten – alles ist im Tagebuch oder abgelehnt.</p>
              ) : (
                <>
                  <p className="small">{inbox.pending.length} neue Fahrt{inbox.pending.length > 1 ? "en" : ""} bei Wahoo. Ins Tagebuch kommen nur die, die du übernimmst.</p>
                  <ul className="wahoo-list">
                    {inbox.pending.map((x) => (
                      <li key={x.id}>
                        <label className="inline-field">
                          <input type="checkbox" checked={picked.has(x.id)} disabled={busy} aria-label={`${x.name} auswählen`}
                            onChange={() => setPicked((p) => { const n = new Set(p); if (n.has(x.id)) n.delete(x.id); else n.add(x.id); return n; })} />
                          <span><b>{x.name}</b><small>{new Date(x.starts).toLocaleString("de-DE")} · {x.minutes} min{x.distanceM ? ` · ${fmtNum(x.distanceM / 1000, 1)} km` : ""}</small></span>
                        </label>
                      </li>
                    ))}
                  </ul>
                  <div className="row-btns">
                    <button className="btn primary" disabled={busy || picked.size === 0} onClick={() => run(async () => {
                      const chosen = inbox.pending.filter((x) => picked.has(x.id));
                      const r = await acceptWahoo(chosen, profile);
                      await loadInbox();
                      setMsg({ ok: r.errors.length === 0, text: `${r.imported.length} Fahrt${r.imported.length === 1 ? "" : "en"} ins Tagebuch übernommen${r.errors.length ? ` · Fehler: ${r.errors.join("; ")}` : ""}` });
                    })}>Übernehmen ({picked.size})</button>
                    <button className="btn" disabled={busy || picked.size === 0} onClick={() => run(async () => {
                      const n = picked.size;
                      dismissWahoo([...picked]);
                      await loadInbox();
                      setMsg({ ok: true, text: `${n} Fahrt${n === 1 ? "" : "en"} abgelehnt – wird nicht mehr angeboten.` });
                    })}>Ablehnen ({picked.size})</button>
                  </div>
                </>
              )}
              <div className="row-btns">
                {inbox.more && <button className="btn sm" disabled={busy} onClick={() => run(() => loadInbox(pages + 1))}>Ältere Fahrten laden</button>}
                {inbox.dismissed > 0 && <button className="btn sm" disabled={busy} onClick={() => run(async () => { restoreDismissedWahoo(); await loadInbox(); })}>Abgelehnte ({inbox.dismissed}) wieder anzeigen</button>}
              </div>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
