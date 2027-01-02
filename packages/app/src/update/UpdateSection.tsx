import { useEffect, useState } from "react";
import { isDesktop } from "../desktop/api";
import { checkUpdate, setAutoUpdate, useUpdate } from "./updateStore";

export const OPEN_UPDATE_EVENT = "rideapp:update";

/** Einstellungen: installierte Version, von Hand nachsehen, automatische Suche an/aus */
export function UpdateSection() {
  const { status, error } = useUpdate();
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!status) void checkUpdate(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!isDesktop()) return null;
  const run = async (f: () => Promise<void>) => { setBusy(true); try { await f(); } catch { /* Stand bleibt */ } finally { setBusy(false); } };
  return (
    <section className="panel" aria-label="Version und Updates">
      <h3>Version & Updates</h3>
      <p>Installiert: <b>RideApp {status?.current ?? "…"}</b>{status?.latest ? <> · <b>{status.latest}</b> ist verfügbar</> : status?.checkedAt ? <span className="muted"> · aktuell (geprüft {new Date(status.checkedAt).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })})</span> : null}</p>
      <div className="row-btns">
        {status?.latest && <button className="btn primary" onClick={() => window.dispatchEvent(new Event(OPEN_UPDATE_EVENT))}>⬆ Was ist neu?</button>}
        <button className="btn" disabled={busy} onClick={() => void run(() => checkUpdate(true))}>{busy ? "Suche …" : "Jetzt nach Updates suchen"}</button>
      </div>
      {error && <div className="notice bad" role="alert">{error}</div>}
      <label className="switch"><input type="checkbox" checked={status?.auto ?? true} disabled={!status || busy} onChange={(e) => { const on = e.target.checked; void run(() => setAutoUpdate(on)); }} /><span className="switch-ui" aria-hidden />
        <span><b>Automatisch nach Updates suchen</b><br /><span className="muted small">Fragt höchstens alle 6 Stunden bei GitHub nach der neuesten Version. Dabei gehen keine Daten von dir mit. Installiert wird nur, wenn du klickst.</span></span></label>
    </section>
  );
}
