import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { desktopApi, type WebPairing, type WebSessionInfo } from "../desktop/api";

const QrCode = lazy(() => import("./QrCode").then((m) => ({ default: m.QrCode })));

const fmtDate = (t: number) => new Date(t).toLocaleDateString("de-DE", { day: "numeric", month: "short", year: "numeric" });
const isLocal = (url: string | null) => !!url && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url);

/**
 * Community am Handy/im Browser ansehen (nur lesen): einmaliger Kopplungscode (10 min), verbundene Geraete abmelden.
 * QR-Code scannen = Seite oeffnen und anmelden; ohne Kamera Adresse oeffnen und Code eingeben. Das Zugangs-Token des Dienstes verlaesst den Rechner nie.
 */
export function WebAccess({ serverUrl }: { serverUrl: string | null }) {
  const [pair, setPair] = useState<WebPairing | null>(null);
  const [left, setLeft] = useState(0);
  const [sessions, setSessions] = useState<WebSessionInfo[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(() => desktopApi.communityWebSessions().then((r) => setSessions(r.sessions)).catch(() => setSessions(null)), []);
  useEffect(() => { void load(); }, [load]);

  // Countdown; danach Code ausblenden und Geraeteliste neu laden (vielleicht hat das Handy ihn gerade eingeloest)
  useEffect(() => {
    if (!pair) return;
    const tick = () => {
      const s = Math.max(0, Math.round((pair.expiresAt - Date.now()) / 1000));
      setLeft(s);
      if (s === 0) setPair(null);
    };
    tick();
    const id = setInterval(tick, 1000);
    const poll = setInterval(() => void load(), 5000);
    return () => { clearInterval(id); clearInterval(poll); };
  }, [pair, load]);

  // Handy hat den Code eingeloest: Code ausblenden, Erfolg melden
  useEffect(() => {
    if (!pair || !sessions) return;
    const fresh = sessions.find((x) => x.createdAt >= pair.expiresAt - pair.ttlSec * 1000 - 5000);
    if (fresh) { setPair(null); setMsg({ ok: true, text: `Verbunden: ${fresh.label}` }); }
  }, [sessions, pair]);

  const run = async (fn: () => Promise<void>) => { setBusy(true); setMsg(null); try { await fn(); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(false); } };
  const link = pair ? `${pair.url}#code=${pair.code}` : "";

  return (
    <div className="web-access">
      <h4>Am Handy ansehen</h4>
      <p className="muted small">Feed, Woche und Mitglieder im Browser deines Handys – nur lesen. Teilen, Folgen und Einstellungen bleiben hier in RideApp.</p>
      {isLocal(serverUrl) && <div className="notice warn small">Du bist in einer lokalen Test-Community – dein Handy erreicht diesen Rechner nicht. Das klappt nur mit einem Server im Internet.</div>}
      {!pair ? (
        <button className="btn sm primary" disabled={busy} onClick={() => void run(async () => { setPair(await desktopApi.communityWebPair()); })}>📱 Handy verbinden</button>
      ) : (
        <div className="pair-box" role="group" aria-label="Kopplungscode">
          {!isLocal(serverUrl) && (
            <div className="pair-qr">
              <Suspense fallback={<div className="qr" />}><QrCode text={`${pair.url}#qr=${pair.code}`} label="QR-Code zum Verbinden deines Handys" /></Suspense>
              <div><b>Mit der Handy-Kamera scannen</b><span className="muted small block">Die Seite öffnet sich und meldet dein Handy gleich an. Zeig den QR-Code niemandem: Wer ihn scannt, sieht deine Handy-Ansicht.</span></div>
            </div>
          )}
          <details open={isLocal(serverUrl)}>
            <summary className="small">Ohne Kamera: Code eintippen</summary>
            <ol className="small">
              <li>Am Handy öffnen: <code>{pair.url}</code></li>
              <li>Diesen Code eingeben:</li>
            </ol>
            <code className="big-id pair-code" aria-label="Code">{pair.code}</code>
          </details>
          <span className="muted small">Gültig noch {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")} min · nur einmal verwendbar</span>
          <div className="row-btns">
            <button className="btn sm" onClick={() => void navigator.clipboard?.writeText(link).then(() => setMsg({ ok: true, text: "Link mit Code kopiert – z. B. an dich selbst schicken." }), () => setMsg({ ok: false, text: "Kopieren nicht möglich" }))}>Link kopieren</button>
            <button className="btn sm" onClick={() => setPair(null)}>Fertig</button>
          </div>
        </div>
      )}
      {sessions && sessions.length > 0 && (
        <>
          <ul className="web-sessions" aria-label="Verbundene Geräte">
            {sessions.map((s) => (
              <li key={s.id}>
                <span>📱 <b>{s.label}</b><span className="muted small block">verbunden {fmtDate(s.createdAt)} · zuletzt {fmtDate(s.lastUsed)} · bleibt angemeldet, solange genutzt (sonst bis {fmtDate(s.expiresAt)})</span></span>
                <button className="btn sm" disabled={busy} aria-label={`${s.label} abmelden`}
                  onClick={() => void run(async () => { await desktopApi.communityWebRevoke(s.id); await load(); })}>Abmelden</button>
              </li>
            ))}
          </ul>
          {sessions.length > 1 && <button className="btn sm danger" disabled={busy} onClick={() => void run(async () => { await desktopApi.communityWebRevoke(); await load(); setMsg({ ok: true, text: "Alle Geräte abgemeldet." }); })}>Alle Geräte abmelden</button>}
        </>
      )}
      {msg && <div className={`notice ${msg.ok ? "ok" : "bad"} small`} role="status">{msg.text}</div>}
    </div>
  );
}
