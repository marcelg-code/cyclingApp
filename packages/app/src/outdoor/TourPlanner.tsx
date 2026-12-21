import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  activeBike, bikeSetup, buildProfile, currentFtp, defaultStrategy, detectClimbs, parseGpx, simulateRoute,
  type TrackPoint, type UserProfile, type UserRoute, type Weather,
} from "@rideapp/core";
import { desktopApi, isDesktop, tileUrlTemplate, type WahooStatus } from "../desktop/api";
import { exportRouteFit, exportRouteGpx, saveAsRoute, sendRouteToWahoo } from "./routeActions";
import { fmtHours, fmtNum } from "../theme";

type Pin = [number, number];
const VIEW_KEY = "rideapp.map.view";
const CALM: Weather = { temperatureC: 15, windSpeedMs: 0, windFromDeg: 0, seaLevelHpa: 1013, relHumidity: 0.6, windFactor: 0.5 };
const PROFILES = [
  { id: "fastbike", label: "Rennrad – Straße, kein Schotter" },
  { id: "trekking", label: "Ruhiger – mehr Radwege (asphaltiert bevorzugt)" },
] as const;

function loadView(): { lat: number; lon: number; z: number } {
  try { const v = JSON.parse(localStorage.getItem(VIEW_KEY) ?? "null"); if (v && Number.isFinite(v.lat) && Number.isFinite(v.lon) && Number.isFinite(v.z)) return v; } catch { /* egal */ }
  return { lat: 51.16, lon: 10.45, z: 6 }; // Deutschland
}

/**
 * Tour planen: Pins auf der Karte setzen (Klick), verschieben (ziehen), entfernen (Rechtsklick oder ×).
 * Die Route berechnet BRouter mit Rennrad-Profil ueber den lokalen Dienst; Karte = OpenStreetMap (zwischengespeichert).
 */
export function TourPlanner({ profile, editing, onRide, onSaved }: { profile: UserProfile; editing?: UserRoute | null; onRide: (routeId: string) => void; onSaved?: (r: UserRoute) => void }) {
  const desktop = isDesktop();
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const pinLayer = useRef<L.LayerGroup | null>(null);
  const lineLayer = useRef<L.LayerGroup | null>(null);
  const [pins, setPins] = useState<Pin[]>(editing?.waypoints ?? []);
  const [roundTrip, setRoundTrip] = useState(!!editing?.roundTrip);
  const [routing, setRouting] = useState<(typeof PROFILES)[number]["id"]>("fastbike");
  const [points, setPoints] = useState<TrackPoint[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [name, setName] = useState(editing?.name ?? `Tour vom ${new Date().toLocaleDateString("de-DE")}`);
  const [saved, setSaved] = useState<UserRoute | null>(editing ?? null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [wahoo, setWahoo] = useState<WahooStatus | null>(null);
  useEffect(() => { if (desktop) void desktopApi.status().then((s) => setWahoo(s.wahoo ?? null)).catch(() => {}); }, [desktop]);
  const wahooReady = !!wahoo?.connected && !!wahoo.settings.routes && !!wahoo.routesAllowed;

  // Karte einmal aufbauen
  useEffect(() => {
    const url = tileUrlTemplate();
    if (!mapEl.current || !url) return;
    const v = loadView();
    let map: L.Map;
    try {
      map = L.map(mapEl.current, { zoomControl: true, attributionControl: true }).setView([v.lat, v.lon], v.z);
    } catch { return; }
    map.attributionControl.setPrefix(false);
    L.tileLayer(url, { maxZoom: 18, minZoom: 3, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>-Mitwirkende · Routing: BRouter' }).addTo(map);
    lineLayer.current = L.layerGroup().addTo(map);
    pinLayer.current = L.layerGroup().addTo(map);
    map.on("click", (e: L.LeafletMouseEvent) => setPins((p) => (p.length >= 30 ? p : [...p, [round6(e.latlng.lat), round6(e.latlng.lng)]])));
    map.on("moveend", () => { try { const c = map.getCenter(); localStorage.setItem(VIEW_KEY, JSON.stringify({ lat: c.lat, lon: c.lng, z: map.getZoom() })); } catch { /* egal */ } });
    mapRef.current = map;
    if (editing?.track.length) map.fitBounds(L.latLngBounds(editing.track.map((t) => [t[0], t[1]] as [number, number])), { padding: [30, 30] });
    return () => { map.remove(); mapRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pins zeichnen (nummeriert, verschiebbar, Rechtsklick entfernt)
  useEffect(() => {
    const layer = pinLayer.current;
    if (!layer) return;
    layer.clearLayers();
    pins.forEach(([lat, lon], i) => {
      const label = i === 0 ? "S" : i === pins.length - 1 && !roundTrip ? "Z" : String(i);
      const m = L.marker([lat, lon], { draggable: true, icon: L.divIcon({ className: `pin ${i === 0 ? "start" : ""}`, html: `<span>${label}</span>`, iconSize: [26, 26], iconAnchor: [13, 13] }) });
      m.on("dragend", () => { const ll = m.getLatLng(); setPins((p) => p.map((q, j) => (j === i ? [round6(ll.lat), round6(ll.lng)] : q))); });
      m.on("contextmenu", () => setPins((p) => p.filter((_, j) => j !== i)));
      m.addTo(layer);
    });
  }, [pins, roundTrip]);

  // Route berechnen (verzoegert, nur das neueste Ergebnis zaehlt)
  const req = useRef(0);
  useEffect(() => {
    const wp: Pin[] = roundTrip && pins.length >= 2 ? [...pins, pins[0]!] : pins;
    if (wp.length < 2 || !desktop) { setPoints(null); setErr(null); return; }
    const id = ++req.current;
    setLoading(true); setErr(null);
    const t = setTimeout(() => {
      void desktopApi.planRoute(wp, routing).then(({ gpx }) => {
        if (id !== req.current) return;
        const pts = parseGpx(gpx).points;
        setPoints(pts.length >= 2 ? pts : null);
        if (pts.length < 2) setErr("Keine Route gefunden");
      }).catch((e) => { if (id === req.current) { setErr((e as Error).message); setPoints(null); } })
        .finally(() => { if (id === req.current) setLoading(false); });
    }, 500);
    return () => clearTimeout(t);
  }, [pins, roundTrip, routing, desktop]);

  // Route auf der Karte
  useEffect(() => {
    const layer = lineLayer.current;
    if (!layer) return;
    layer.clearLayers();
    if (points) L.polyline(points.map((p) => [p.lat, p.lon] as [number, number]), { color: "#3da5ff", weight: 5, opacity: 0.9 }).addTo(layer);
  }, [points]);

  const ftp = currentFtp(profile);
  const rider = useMemo(() => bikeSetup(activeBike(profile), profile.weightKg), [profile]);
  const stats = useMemo(() => {
    if (!points) return null;
    try {
      const prof = buildProfile(points, 10);
      const sim = simulateRoute(points, rider, CALM, defaultStrategy(ftp));
      return { km: prof.totalDist / 1000, gain: prof.gain, loss: prof.loss, time: sim.summary.durationS, avgW: sim.summary.avgPower, climbs: detectClimbs(prof).length, ele: prof.ele, maxEle: Math.max(...prof.ele) };
    } catch { return null; }
  }, [points, rider, ftp]);

  const save = async () => {
    if (!points) return null;
    setMsg(null);
    try {
      const r = await saveAsRoute({ id: saved?.id, name, origin: "planned", points, waypoints: pins, roundTrip });
      setSaved(r); onSaved?.(r);
      setMsg({ ok: true, text: `„${r.name}“ gespeichert – unter „Meine Strecken“ und beim Fahren auswählbar.` });
      return r;
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); return null; }
  };
  const dirty = !saved || saved.track.length === 0 || JSON.stringify(saved.waypoints ?? []) !== JSON.stringify(pins) || !!saved.roundTrip !== roundTrip || saved.name !== name;

  if (!desktop) {
    return (
      <section className="panel">
        <h3>Tour planen</h3>
        <p className="muted">Karte und Routenberechnung gibt es in der Desktop-App (<code>RideApp.exe</code> bzw. <code>pnpm desktop</code>) – dort laufen die Anfragen
          sicher über den lokalen Dienst. Alternativ eine Tour in Komoot o. ä. planen, unter „Analyse“ als GPX laden und „Als Strecke speichern“.</p>
      </section>
    );
  }

  return (
    <div className="planner">
      <div className="planner-map panel">
        <div ref={mapEl} className="map" role="application" aria-label="Karte: Klick setzt einen Pin, Ziehen verschiebt, Rechtsklick entfernt" />
        {loading && <div className="map-status" role="status">Route wird berechnet …</div>}
      </div>
      <aside className="planner-side panel">
        <h3>Tour planen</h3>
        <p className="muted small">Klick in die Karte setzt Pins (S = Start, Z = Ziel). Ziehen verschiebt, Rechtsklick entfernt. Die Route folgt Straßen – Schotter und Feldwege werden gemieden.</p>
        <label>Routing
          <select value={routing} onChange={(e) => setRouting(e.target.value as typeof routing)}>{PROFILES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
        </label>
        <label className="inline-field small"><input type="checkbox" checked={roundTrip} onChange={(e) => setRoundTrip(e.target.checked)} /> Rundkurs (zurück zum Start)</label>
        <div className="row-btns">
          <button className="btn sm" disabled={!pins.length} onClick={() => setPins((p) => p.slice(0, -1))}>Letzten Pin entfernen</button>
          <button className="btn sm" disabled={pins.length < 2} onClick={() => setPins((p) => [...p].reverse())}>Richtung umkehren</button>
          <button className="btn sm" disabled={!pins.length} onClick={() => { setPins([]); setSaved(null); setMsg(null); }}>Neu</button>
        </div>
        {pins.length > 0 && (
          <ol className="pin-list">
            {pins.map((p, i) => <li key={`${p[0]},${p[1]},${i}`}><span>{i === 0 ? "Start" : i === pins.length - 1 && !roundTrip ? "Ziel" : `Pin ${i}`}</span><small>{p[0].toFixed(4)}, {p[1].toFixed(4)}</small>
              <button className="icon-btn" aria-label={`Pin ${i + 1} entfernen`} onClick={() => setPins((q) => q.filter((_, j) => j !== i))}>×</button></li>)}
          </ol>
        )}
        {err && <div className="notice bad">{err}</div>}
        {stats && (
          <>
            <div className="planner-stats" aria-label="Tourdaten">
              <div><b>{fmtNum(stats.km, 1)}</b><small>km</small></div>
              <div><b>{Math.round(stats.gain)}</b><small>Hm ↑</small></div>
              <div><b>{fmtHours(stats.time)}</b><small>Fahrzeit*</small></div>
              <div><b>{stats.climbs}</b><small>Anstiege</small></div>
            </div>
            <ElevationMini ele={stats.ele} />
            <p className="muted small">* bei Ø {Math.round(stats.avgW)} W ({Math.round((stats.avgW / ftp) * 100)} % FTP) mit deinem Rad aus der Garage, ohne Wind und Pausen.</p>
            <label>Name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></label>
            <div className="row-btns">
              <button className="btn primary" disabled={!dirty} onClick={() => void save()}>{saved && !dirty ? "Gespeichert ✓" : saved ? "Änderungen speichern" : "Speichern"}</button>
              <button className="btn" onClick={async () => { const r = dirty ? await save() : saved; if (r) onRide(`user:${r.id}`); }}>Indoor fahren</button>
            </div>
            {saved && !dirty && (
              <div className="row-btns">
                <button className="btn sm" onClick={() => exportRouteGpx(saved)}>GPX ⬇</button>
                <button className="btn sm" onClick={() => exportRouteFit(saved)}>FIT ⬇</button>
                {wahooReady
                  ? <button className="btn sm" onClick={() => void sendRouteToWahoo(saved).then(() => setMsg({ ok: true, text: "An Wahoo gesendet – erscheint in der Wahoo-App und auf dem ELEMNT." })).catch((e) => setMsg({ ok: false, text: (e as Error).message }))}>An Wahoo senden</button>
                  : <span className="muted small">{wahoo?.connected ? "An Wahoo senden: in den Wahoo-Einstellungen „Routen senden“ erlauben." : "Radcomputer: GPX/FIT per USB oder ELEMNT-App übertragen."}</span>}
              </div>
            )}
          </>
        )}
        {msg && <div className={`notice ${msg.ok ? "ok" : "bad"}`} role="status">{msg.text}</div>}
        {!points && !err && pins.length < 2 && <p className="muted small">Mindestens zwei Pins setzen.</p>}
      </aside>
    </div>
  );
}

const round6 = (v: number) => Math.round(v * 1e6) / 1e6;

function ElevationMini({ ele }: { ele: number[] }) {
  const W = 300, H = 70;
  const step = Math.max(1, Math.floor(ele.length / 300));
  const e = ele.filter((_, i) => i % step === 0);
  const min = Math.min(...e), max = Math.max(...e), span = Math.max(20, max - min);
  const d = e.map((v, i) => `${i ? "L" : "M"}${((i / Math.max(1, e.length - 1)) * W).toFixed(1)},${(H - 4 - ((v - min) / span) * (H - 10)).toFixed(1)}`).join("");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="ele-mini" role="img" aria-label={`Höhenprofil ${Math.round(min)}–${Math.round(max)} m`}>
      <path d={`${d}L${W},${H}L0,${H}Z`} fill="#3da5ff22" stroke="none" />
      <path d={d} fill="none" stroke="#3da5ff" strokeWidth={1.5} />
      <text x={4} y={12} fontSize={10} fill="#8d99b3">{Math.round(max)} m</text>
      <text x={4} y={H - 4} fontSize={10} fill="#8d99b3">{Math.round(min)} m</text>
    </svg>
  );
}
