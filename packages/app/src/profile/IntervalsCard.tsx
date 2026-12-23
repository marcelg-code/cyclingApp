import { useCallback, useEffect, useState } from "react";
import { desktopApi, isDesktop, type DesktopStatus } from "../desktop/api";

/** Schluessel-Formular fuer intervals.icu – gemeinsam fuer Verbindungen (Profil) und den Import-Dialog. */
export function IntervalsKeyForm({ onConnected, onError, disabled }: { onConnected: (s: DesktopStatus) => void; onError: (msg: string | null) => void; disabled?: boolean }) {
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form className="row-btns" onSubmit={(e) => {
      e.preventDefault(); setBusy(true); onError(null);
      desktopApi.intervalsConnect(apiKey.trim()).then((s) => { setApiKey(""); onConnected(s); })
        .catch((x) => onError((x as Error).message)).finally(() => setBusy(false));
    }}>
      <input type="password" autoComplete="off" spellCheck={false} value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="API-Schlüssel" aria-label="intervals.icu API-Schlüssel" />
      <button className="btn" disabled={disabled || busy || apiKey.trim().length < 16}>{busy ? "Prüfe…" : "Verbinden"}</button>
    </form>
  );
}

/** intervals.icu: Indoor-Fahrten (Zwift, Rouvy, Garmin …) abholen – Verbindung hier, Abholen im Import-Dialog des Tagebuchs. */
export function IntervalsCard({ onOpenImport }: { onOpenImport?: () => void }) {
  const desktop = isDesktop();
  const [st, setSt] = useState<DesktopStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => { try { setSt(await desktopApi.status()); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } }, []);
  useEffect(() => { if (desktop) void load(); }, [desktop, load]);

  const i = st?.intervals;
  const header = (
    <header className="conn-head">
      <span className="conn-logo intervals" aria-hidden>i</span>
      <div><strong>intervals.icu</strong><div className="muted small">Indoor-Fahrten aus Zwift, Rouvy, Garmin … ins Tagebuch</div></div>
      <span className={`chip ${i?.connected ? "ok" : ""}`}>{i?.connected ? "Verbunden" : desktop ? "Nicht verbunden" : "Desktop-App nötig"}</span>
    </header>
  );

  if (!desktop) {
    return (
      <article className="conn-card">
        {header}
        <p className="small">Die Verbindung zu intervals.icu gibt es – wie Strava und Wahoo – nur in der Desktop-App (<code>RideApp.exe</code>), damit der
          API-Schlüssel verschlüsselt auf deinem Rechner bleibt. Ohne Verbindung: FIT-Dateien unter Tagebuch → „Zwift-Fahrten importieren“ wählen.</p>
      </article>
    );
  }
  if (!st) return <article className="conn-card">{header}<p className="muted">{msg?.text ?? "Lade Status…"}</p></article>;
  if (!i) return <article className="conn-card">{header}<p className="muted small">Der lokale Dienst kennt intervals.icu noch nicht – bitte RideApp.exe aktualisieren.</p></article>;

  return (
    <article className="conn-card">
      {header}
      {msg && <div className={`notice ${msg.ok ? "ok" : "bad"}`} role={msg.ok ? "status" : "alert"}>{msg.text}</div>}
      {i.connected ? (
        <div className="conn-body">
          <p className="small">Verbunden{i.athlete ? ` als ${i.athlete}` : ""}. RideApp holt nur <b>Indoor-Fahrten</b> (nur lesen) – mit Vorschau und ohne Duplikate.</p>
          <div className="row-btns">
            {onOpenImport && <button className="btn primary" onClick={onOpenImport}>Fahrten holen</button>}
            <button className="btn" disabled={busy} onClick={() => {
              setBusy(true); setMsg(null);
              desktopApi.intervalsDisconnect().then((s) => { setSt(s); setMsg({ ok: true, text: "Getrennt – der Schlüssel wurde gelöscht." }); })
                .catch((e) => setMsg({ ok: false, text: (e as Error).message })).finally(() => setBusy(false));
            }}>Trennen</button>
          </div>
        </div>
      ) : (
        <ol className="steps">
          <li className="small">Zwift und Rouvy haben keine offene Schnittstelle, synchronisieren aber auf Wunsch zu
            {" "}<a href="https://intervals.icu" target="_blank" rel="noopener noreferrer">intervals.icu</a> (kostenlos).</li>
          <li className="small">Dort unter <i>Settings → Developer Settings</i> einen <b>API-Schlüssel</b> erzeugen und hier einfügen.
            Er wird geprüft, nur im lokalen Dienst verschlüsselt gespeichert und nie wieder angezeigt.
            <IntervalsKeyForm disabled={busy} onConnected={(s) => { setSt(s); setMsg({ ok: true, text: "intervals.icu ist verbunden." }); }}
              onError={(m) => setMsg(m ? { ok: false, text: m } : null)} />
          </li>
          <li className={`small ${i.connected ? "" : "muted"}`}>Fahrten holen: Tagebuch → „Zwift-Fahrten importieren“ (oder hier nach dem Verbinden).</li>
        </ol>
      )}
    </article>
  );
}
