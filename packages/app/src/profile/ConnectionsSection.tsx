import { useCallback, useEffect, useState } from "react";
import { DesktopApiError, desktopApi, isDesktop, type DesktopStatus, type StravaSettings } from "../desktop/api";

const NOTICES: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "Strava ist verbunden." },
  denied: { ok: false, text: "Zugriff bei Strava abgelehnt – es wurde nichts gespeichert." },
  scope: { ok: false, text: "Bitte bei Strava „Aktivitäten hochladen“ erlauben – ohne diese Berechtigung ist kein Upload möglich." },
  state: { ok: false, text: "Die Anmeldung ist abgelaufen oder stammt nicht von dieser App. Bitte erneut verbinden." },
  error: { ok: false, text: "Verbindung fehlgeschlagen. Stimmen Client-ID und Secret? Details im RideApp-Fenster." },
};

export function ConnectionsSection({ notice }: { notice?: string | null }) {
  return (
    <section className="panel connections">
      <h3>Verbindungen</h3>
      <div className="conn-grid">
        <StravaCard notice={notice} />
        <WahooCard />
      </div>
    </section>
  );
}

function StravaCard({ notice }: { notice?: string | null }) {
  const desktop = isDesktop();
  const [st, setSt] = useState<DesktopStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(notice ? NOTICES[notice] ?? null : null);
  const [clientId, setClientId] = useState("");
  const [secret, setSecret] = useState("");
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    try { setSt(await desktopApi.status()); setErr(null); } catch (e) { setErr((e as Error).message); }
  }, []);
  useEffect(() => { if (desktop) void load(); }, [desktop, load]);

  const act = async (fn: () => Promise<DesktopStatus | void>, ok?: string) => {
    setBusy(true); setErr(null); setMsg(null);
    try {
      const r = await fn();
      if (r) setSt(r);
      if (ok) setMsg({ ok: true, text: ok });
    } catch (e) { setErr(e instanceof DesktopApiError ? e.message : (e as Error).message); } finally { setBusy(false); }
  };

  const header = (
    <header className="conn-head">
      <span className="conn-logo strava" aria-hidden>S</span>
      <div><strong>Strava</strong><div className="muted small">Fahrten nach dem Training automatisch hochladen</div></div>
      <span className={`chip ${st?.strava.connected ? "ok" : ""}`}>{st?.strava.connected ? "Verbunden" : desktop ? "Nicht verbunden" : "Desktop-App nötig"}</span>
    </header>
  );

  if (!desktop) {
    return (
      <article className="conn-card">
        {header}
        <p className="small">Die Strava-Verbindung gibt es nur in der Desktop-App (<code>RideApp.exe</code> oder <code>pnpm desktop</code>).
          Grund: Strava verlangt ein geheimes Client-Secret. Das darf nie im Browser liegen – in der Desktop-App bleibt es verschlüsselt auf deinem Rechner.</p>
        <SecurityNotes />
      </article>
    );
  }
  if (!st) return <article className="conn-card">{header}<p className="muted">{err ?? "Lade Status…"}</p></article>;

  const s = st.strava;
  const toggle = (k: keyof StravaSettings) => act(() => desktopApi.saveSettings({ [k]: !s.settings[k] }));

  return (
    <article className="conn-card">
      {header}
      {msg && <div className={`notice ${msg.ok ? "ok" : "bad"}`} role="status">{msg.text}</div>}
      {err && <div className="notice bad" role="alert">{err}</div>}

      {(!s.configured || editing) && (
        <ol className="steps">
          <li>
            Öffne <a href="https://www.strava.com/settings/api" target="_blank" rel="noopener noreferrer">strava.com/settings/api</a> und lege eine eigene API-Anwendung an:
            <ul className="small">
              <li>Name: z. B. „RideApp privat“ · Kategorie: „Training“ · Website: <code>http://127.0.0.1</code></li>
              <li>Autorisierungs-Callback-Domain: <code>127.0.0.1</code></li>
            </ul>
          </li>
          <li>
            Client-ID und Client-Secret hier eintragen. Das Secret wird nur im lokalen Dienst gespeichert (unter Windows mit DPAPI an dein Benutzerkonto gebunden verschlüsselt) und nie wieder angezeigt.
            <form className="cred-form" onSubmit={(e) => { e.preventDefault(); void act(async () => { const r = await desktopApi.saveCredentials(clientId.trim(), secret.trim()); setSecret(""); setEditing(false); return r; }, "Zugangsdaten verschlüsselt gespeichert."); }}>
              <label>Client-ID<input inputMode="numeric" autoComplete="off" value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="123456" required /></label>
              <label>Client-Secret<input type="password" autoComplete="new-password" spellCheck={false} value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="40 Zeichen" required /></label>
              <div className="row-btns">
                <button className="btn primary" disabled={busy}>{busy ? "Verschlüssele…" : "Speichern"}</button>
                {editing && <button type="button" className="btn" onClick={() => setEditing(false)}>Abbrechen</button>}
              </div>
            </form>
          </li>
          <li className={s.configured ? "" : "muted"}>Mit Strava verbinden und „Aktivitäten hochladen“ erlauben.</li>
        </ol>
      )}

      {s.configured && !editing && !s.connected && (
        <div className="conn-body">
          <p className="small">App-Zugang hinterlegt (Client-ID {s.clientId}). Jetzt bei Strava anmelden und das Hochladen erlauben. Angefragt wird nur <code>activity:write</code> – RideApp kann deine Aktivitäten nicht lesen.</p>
          <div className="row-btns">
            <button className="btn primary" disabled={busy} onClick={() => act(async () => { const { url } = await desktopApi.authorizeUrl(); window.location.assign(url); })}>Mit Strava verbinden</button>
            <button className="btn" onClick={() => { setEditing(true); setClientId(s.clientId ?? ""); }}>Zugangsdaten ändern</button>
          </div>
        </div>
      )}

      {s.connected && !editing && (
        <div className="conn-body">
          <p>Verbunden{s.athlete ? ` als ${s.athlete}` : ""}. {s.scopeOk ? "Hochladen erlaubt." : "⚠ Berechtigung zum Hochladen fehlt – bitte neu verbinden."}</p>
          <div className="switches">
            <Switch checked={s.settings.autoUpload} disabled={busy} onChange={() => toggle("autoUpload")}
              label="Nach jedem Training automatisch hochladen" hint="Nur echte Fahrten, nie Demo-Daten. Manuell geht immer über die Fahrt-Details." />
            <Switch checked={s.settings.includeHr} disabled={busy} onChange={() => toggle("includeHr")}
              label="Herzfrequenz mitsenden" hint="Gesundheitsdaten – standardmäßig aus. Leistung, Kadenz und Tempo werden immer gesendet." />
            <Switch checked={s.settings.hideFromHome} disabled={busy} onChange={() => toggle("hideFromHome")}
              label="Im Strava-Feed ausblenden" hint="Die Aktivität erscheint nicht im Feed deiner Follower. Sichtbarkeit selbst folgt deiner Strava-Privatsphäre-Einstellung." />
          </div>
          <div className="row-btns">
            <button className="btn" disabled={busy} onClick={() => act(async () => { const r = await desktopApi.disconnect(); setMsg({ ok: r.revoked, text: r.revoked ? "Getrennt – Zugriff bei Strava widerrufen, Tokens gelöscht." : "Lokal getrennt. Widerruf bei Strava nicht bestätigt – ggf. unter strava.com/settings/apps entfernen." }); return r; })}>Trennen</button>
          </div>
        </div>
      )}

      {s.configured && !editing && (
        <details className="danger-zone">
          <summary className="small muted">Alle Strava-Daten löschen</summary>
          <p className="small">Widerruft den Zugriff und löscht Client-ID, Secret und Tokens von diesem Rechner.</p>
          <button className="btn danger" disabled={busy} onClick={() => act(() => desktopApi.forgetStrava(), "Alle Strava-Daten gelöscht.")}>Endgültig löschen</button>
        </details>
      )}
      <SecurityNotes />
    </article>
  );
}

function SecurityNotes() {
  return (
    <details className="security-notes">
      <summary className="small">Wie werden deine Daten geschützt?</summary>
      <ul className="small">
        <li>Fahrten, Profil und Rohdaten liegen nur lokal im Browser-Speicher dieses Rechners.</li>
        <li>Die App-Seite darf technisch nur mit dem lokalen Dienst auf 127.0.0.1 sprechen (Content-Security-Policy) – keine Tracker, keine CDNs, keine Fremd-Server.</li>
        <li>Der lokale Dienst ist nur von diesem Rechner erreichbar, prüft Herkunft, Host und ein Sitzungs-Token bei jeder Anfrage (Schutz vor fremden Webseiten).</li>
        <li>Nach außen spricht ausschließlich der Dienst – und nur per HTTPS mit www.strava.com, nur bei Upload, Anmeldung oder Trennen.</li>
        <li>Strava-Secret und Tokens werden verschlüsselt gespeichert (Windows: DPAPI) und nie an die App-Seite oder in Logs gegeben.</li>
        <li>Minimaler Zugriff: nur „Aktivitäten hochladen“. Hochgeladen werden Zeit, Leistung, Kadenz, Tempo, Distanz – Herzfrequenz nur nach Freigabe. Gewicht, Größe, Alter, Bio nie.</li>
      </ul>
    </details>
  );
}

function WahooCard() {
  return (
    <article className="conn-card">
      <header className="conn-head">
        <span className="conn-logo wahoo" aria-hidden>W</span>
        <div><strong>Wahoo ELEMNT BOLT</strong><div className="muted small">Outdoor-Fahrten übernehmen</div></div>
        <span className="chip">In Vorbereitung</span>
      </header>
      <p className="small">Die Grundlagen sind gebaut: FIT- und GPX-Dateien werden eingelesen, und die Leistungsschätzung entlang der Strecke steht (siehe „Outdoor“).</p>
      <ul className="small plan">
        <li><b>Jetzt:</b> FIT-Datei vom BOLT (USB oder Export aus der ELEMNT-App) oder GPX unter „Outdoor“ öffnen – alles lokal.</li>
        <li><b>Nächster Schritt:</b> Wahoo Cloud API (OAuth mit PKCE) – neue Fahrten automatisch abholen. Braucht einen freigeschalteten Wahoo-Entwicklerzugang.</li>
        <li><b>Erweiterbar:</b> weitere Radcomputer (Garmin Edge, Hammerhead Karoo) über dieselbe Import-Schnittstelle.</li>
      </ul>
    </article>
  );
}

function Switch({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: () => void; label: string; hint?: string; disabled?: boolean }) {
  return (
    <label className="switch">
      <input type="checkbox" role="switch" checked={checked} onChange={onChange} disabled={disabled} />
      <span className="switch-ui" aria-hidden />
      <span><span>{label}</span>{hint && <span className="muted small block">{hint}</span>}</span>
    </label>
  );
}
