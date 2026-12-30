import { useEffect, useState } from "react";
import { COVER_LABEL, SCENERY_LABEL, isExactRoute, isLoop, routeSourceLabel, type Scenery, type UserRoute } from "@rideapp/core";
import { backfillRouteSources, deleteRoute, renameRoute, setRouteScenery } from "../db";
import { useUserRoutes } from "../useLive";
import { desktopApi, isDesktop, type WahooStatus } from "../desktop/api";
import { exportRouteFit, exportRouteGpx, sendRouteToWahoo } from "./routeActions";
import { fmtNum } from "../theme";
import { loadSurroundings, useSurroundingsState } from "./surroundings";

const ORIGIN: Record<UserRoute["origin"], string> = { planned: "Geplant", ride: "Outdoor-Fahrt", file: "Datei" };

/** Kleine Vorschau der Strecke (SVG, ohne Karte). */
export function TrackPreview({ track, w = 120, h = 72 }: { track: UserRoute["track"]; w?: number; h?: number }) {
  const step = Math.max(1, Math.floor(track.length / 200));
  const pts = track.filter((_, i) => i % step === 0);
  const lat0 = pts[0]?.[0] ?? 0, k = Math.cos((lat0 * Math.PI) / 180);
  const xs = pts.map((p) => p[1] * k), ys = pts.map((p) => p[0]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const s = Math.min((w - 8) / (maxX - minX || 1), (h - 8) / (maxY - minY || 1));
  const ox = (w - (maxX - minX) * s) / 2, oy = (h - (maxY - minY) * s) / 2;
  const d = pts.map((p, i) => `${i ? "L" : "M"}${(ox + (p[1] * k - minX) * s).toFixed(1)},${(h - oy - (p[0] - minY) * s).toFixed(1)}`).join("");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} className="track-preview" aria-hidden>
      <path d={d} fill="none" stroke="#3da5ff" strokeWidth={2} strokeLinejoin="round" />
      {pts[0] && <circle cx={ox + (pts[0][1] * k - minX) * s} cy={h - oy - (pts[0][0] - minY) * s} r={3} fill="#33d17a" />}
    </svg>
  );
}

/**
 * Echte Umgebung einer Strecke: Stand, Zahlen, bekannteste Orte; Laden/Aktualisieren ueber den lokalen Dienst.
 * Neue Strecken laden sie automatisch; aeltere auf Knopfdruck.
 */
export function SurroundingsLine({ r }: { r: UserRoute }) {
  const st = useSurroundingsState(r.id);
  const info = r.surroundings;
  const desk = isDesktop();
  if (r.synthetic || (!desk && !info)) return null;
  const n = (v: number, one: string, many: string) => `${fmtNum(v, 0)} ${v === 1 ? one : many}`;
  const parts = info ? [
    info.buildings ? `🏠 ${n(info.buildings, "Gebäude", "Gebäude")}` : null,
    info.landmarks ? `⛪ ${n(info.landmarks, "Wahrzeichen", "Wahrzeichen")}` : null,
    info.bridges ? `🌉 ${n(info.bridges, "Brücke", "Brücken")}` : null,
    info.trees ? `🌳 ${n(info.trees, "Baum", "Bäume")}` : null,
    ...info.cover.slice(0, 3).map((c) => `${COVER_LABEL[c.cls]} ${c.pct} %`),
  ].filter(Boolean) : [];
  return (
    <div className="ri-env small" title="Aus OpenStreetMap über den lokalen Dienst. Gesendet wird nur die Streckenlinie ohne Start und Ziel (je 500 m) – dort zeigt die Welt die gewählte Landschaft.">
      <span className="ri-env-label">🏘️ Echte Umgebung:</span>{" "}
      {st?.busy ? <span className="muted">wird geladen …</span>
        : info ? (parts.length ? <span>{parts.join(" · ")}</span> : <span className="muted">nichts gefunden (Start/Ziel je 500 m bleiben privat)</span>)
        : st?.error ? <span className="bad-text">{st.error}</span>
        : <span className="muted">noch nicht geladen</span>}
      {info && info.highlights.length > 0 && !st?.busy && <span className="ri-env-hl"> · unterwegs: {info.highlights.join(", ")}</span>}
      {info?.towns && info.towns.length > 0 && !st?.busy && <span className="ri-env-hl"> · 🪧 Orte: {info.towns.join(" → ")}</span>}
      {desk && !st?.busy && (
        <button className="btn sm link" onClick={() => void loadSurroundings(r).catch(() => {})}>{info ? (info.towns === undefined ? "Ortsschilder laden" : "Aktualisieren") : "Laden"}</button>
      )}
    </div>
  );
}

/** Eigene Strecken: indoor fahren, bearbeiten, exportieren, an Wahoo senden. */
export function MyRoutes({ onRide, onEdit, onAnalyse }: { onRide: (routeId: string) => void; onEdit: (r: UserRoute) => void; onAnalyse: (r: UserRoute) => void }) {
  const routes = useUserRoutes();
  const [wahoo, setWahoo] = useState<WahooStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  useEffect(() => { void backfillRouteSources().catch(() => {}); }, []);
  useEffect(() => { if (isDesktop()) void desktopApi.status().then((s) => setWahoo(s.wahoo ?? null)).catch(() => {}); }, []);
  const wahooReady = !!wahoo?.connected && !!wahoo.settings.routes && !!wahoo.routesAllowed;

  const send = async (r: UserRoute) => {
    setBusy(r.id); setMsg(null);
    try { await sendRouteToWahoo(r); setMsg({ ok: true, text: `„${r.name}“ an Wahoo gesendet – erscheint in der Wahoo-App und nach dem Synchronisieren auf dem ELEMNT.` }); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(null); }
  };

  if (routes.length === 0) {
    return (
      <section className="panel empty">
        <p>Noch keine eigenen Strecken. Plane eine Tour auf der Karte, speichere eine geladene GPX/FIT-Datei als Strecke oder öffne eine Outdoor-Fahrt im Tagebuch → „Indoor nachfahren“.</p>
      </section>
    );
  }
  return (
    <section className="panel my-routes">
      {msg && <div className={`notice ${msg.ok ? "ok" : "bad"}`} role="status">{msg.text}</div>}
      {isDesktop() && wahoo?.connected && !wahooReady && (
        <p className="muted small">An Wahoo senden: in Profil → Einstellungen → Verbindungen → Wahoo „Routen an Wahoo senden“ einschalten und Wahoo neu verbinden.</p>
      )}
      <ul className="route-list">
        {routes.map((r) => (
          <li key={r.id} className="route-item">
            <TrackPreview track={r.track} />
            <div className="ri-main">
              {renaming?.id === r.id ? (
                <form onSubmit={(e) => { e.preventDefault(); void renameRoute(r.id, renaming.name); setRenaming(null); }} className="ri-rename">
                  <input value={renaming.name} onChange={(e) => setRenaming({ id: r.id, name: e.target.value })} aria-label="Neuer Name" autoFocus maxLength={80} />
                  <button className="btn sm primary" type="submit">OK</button>
                </form>
              ) : <b>{r.name}</b>}
              <small>{fmtNum(r.distanceM / 1000, 1)} km · ↑ {r.gainM} Hm · {isLoop(r) ? "Rundkurs" : "A → B (indoor hin & zurück)"}{isExactRoute(r) && <span className="chip" title="Geplante Route: die Welt folgt dem Straßenverlauf ohne Glättung">Straßenverlauf 1:1</span>} · {routeSourceLabel(r)
                  ? <span className="chip src" title="Herkunft der Strecke">{routeSourceLabel(r)}</span>
                  : <span className="chip">{ORIGIN[r.origin]}</span>}
                {r.synthetic && <span className="chip" title="Für diese Fahrt lag keine GPS-Spur vor – Höhenprofil echt, Kurven nachgebildet">Kurven nachgebildet</span>}
                {r.wahoo && <span className="chip ok" title={new Date(r.wahoo.at).toLocaleString("de-DE")}>bei Wahoo</span>}</small>
              <SurroundingsLine r={r} />
              <label className="ri-world small">Welt{" "}
                <select value={r.scenery ?? ""} onChange={(e) => void setRouteScenery(r.id, (e.target.value || undefined) as Scenery | undefined)} aria-label={`Welt für ${r.name}`}>
                  <option value="">Automatisch (passend zum Gelände)</option>
                  {(Object.keys(SCENERY_LABEL) as Scenery[]).map((k) => <option key={k} value={k}>{SCENERY_LABEL[k]}</option>)}
                </select>
              </label>
            </div>
            <div className="ri-actions">
              <button className="btn sm primary" onClick={() => onRide(`user:${r.id}`)}>Indoor fahren</button>
              <button className="btn sm" onClick={() => onAnalyse(r)} title="Fahrzeit, Leistung und Anstiege planen">Analyse</button>
              {r.origin === "planned" && r.waypoints && <button className="btn sm" onClick={() => onEdit(r)}>Bearbeiten</button>}
              <button className="btn sm" onClick={() => exportRouteGpx(r)} title="GPX für Komoot, Garmin & Co.">GPX ⬇</button>
              <button className="btn sm" onClick={() => exportRouteFit(r)} title="FIT-Kurs für den Radcomputer (USB)">FIT ⬇</button>
              {wahooReady && <button className="btn sm" disabled={busy === r.id} onClick={() => void send(r)}>{busy === r.id ? "Sende…" : r.wahoo ? "Erneut an Wahoo" : "An Wahoo senden"}</button>}
              <button className="btn sm" onClick={() => setRenaming({ id: r.id, name: r.name })}>Umbenennen</button>
              {confirmDel === r.id
                ? <span className="confirm">Löschen? <button className="btn sm danger" onClick={() => { void deleteRoute(r.id); setConfirmDel(null); }}>Ja</button><button className="btn sm" onClick={() => setConfirmDel(null)}>Nein</button></span>
                : <button className="btn sm danger" onClick={() => setConfirmDel(r.id)} aria-label={`${r.name} löschen`}>Löschen</button>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
