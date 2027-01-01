import { useMemo, useRef, useState, type CSSProperties } from "react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  BIKE_LEVEL, BIKE_TYPES, BIKE_VISUALS, DRIVETRAINS, FRAME_COLORS, FRAME_FINISHES, SERVICE_ITEMS, STAT_LABELS, VIRTUAL_ROUTES, bikeLook, bikeUnlocked, POSITIONS, TYRES, WHEELSETS,
  activeBike, bikeDuel, bikeOdometer, bikePerformance, bikeSetup, bikeStats, currentFtp, garage, markServiced, newBike, powerCurve, serviceStatus, upgradeSuggestions,
  type Bike, type BikeType, type FrameFinish, type RideRecord, type StatId, type UserProfile,
} from "@rideapp/core";
import { Kpi } from "../components/ui";
import { BikeArt, BikeSvg, BikeTypeArt } from "../components/BikeArt";
import { ChartTip, axisProps, gridProps } from "../components/chartTheme";
import { fmtNum, fmtTime } from "../theme";
import { UnassignedRides } from "./UnassignedRides";
import { Wardrobe } from "./Wardrobe";

export type GarageView = "bikes" | "wardrobe";

interface Props {
  profile: UserProfile;
  onChange: (p: UserProfile) => void;
  /** aktuelles Level – Radtypen werden mit Fahrpraxis freigeschaltet */
  level?: number;
  /** Fahrten fuer Kilometerzaehler und Wartung */
  rides?: readonly RideRecord[];
}

const TYPES = (Object.keys(BIKE_TYPES) as BikeType[]).sort((a, b) => BIKE_LEVEL[a] - BIKE_LEVEL[b]);
const STATS: StatId[] = ["aero", "climb", "rolling", "accel"];
const fmtKm = (km: number) => (km >= 1000 ? fmtNum(km, 0) : fmtNum(km, km >= 100 ? 0 : 1));
const signed = (v: number) => `${v >= 0 ? "+" : "−"}${fmtNum(Math.abs(v), 1)}`;

/** Wertung als Wort – fuer das Abzeichen im Showroom */
const tier = (v: number) => (v >= 85 ? "Elite" : v >= 70 ? "Pro" : v >= 50 ? "Sport" : v >= 30 ? "Touring" : "Alltag");

/** Garage: Radstall und Umkleide */
export function GarageScreen({ view: given, onView, ...props }: Props & { /** Bereich von aussen (Verlauf, Sprung aus Home); ohne Angabe merkt ihn sich die Garage selbst */ view?: GarageView; onView?: (v: GarageView) => void }) {
  const [own, setOwn] = useState<GarageView>(given ?? "bikes");
  const view = onView ? given ?? "bikes" : own, set = onView ?? setOwn;
  return (
    <div className="garage-wrap">
      <nav className="subtabs" role="tablist" aria-label="Garage-Bereiche">
        <button role="tab" aria-selected={view === "bikes"} className={`subtab ${view === "bikes" ? "on" : ""}`} onClick={() => set("bikes")}>🚲 Räder</button>
        <button role="tab" aria-selected={view === "wardrobe"} className={`subtab ${view === "wardrobe" ? "on" : ""}`} onClick={() => set("wardrobe")}>👕 Umkleide</button>
      </nav>
      {view === "bikes" ? <BikeGarage {...props} /> : <Wardrobe profile={props.profile} rides={[...(props.rides ?? [])]} onChange={props.onChange} />}
    </div>
  );
}

function BikeGarage({ profile, onChange, level = 1, rides = [] }: Props) {
  const ok = (t: BikeType) => bikeUnlocked(t, level);
  const typeOption = (t: BikeType, current?: BikeType) => (
    <option key={t} value={t} disabled={!ok(t) && t !== current}>{ok(t) || t === current ? BIKE_TYPES[t].label : `🔒 ${BIKE_TYPES[t].label} · ab Level ${BIKE_LEVEL[t]}`}</option>
  );
  const bikes = garage(profile);
  const active = activeBike(profile);
  const [selId, setSelId] = useState(active.id);
  const [newType, setNewType] = useState<BikeType>("road");
  const sel = bikes.find((b) => b.id === selId) ?? active;

  const save = (list: Bike[], activeId = profile.activeBikeId ?? active.id) => {
    const act = list.find((b) => b.id === activeId) ?? list[0]!;
    onChange({ ...profile, bikes: list, activeBikeId: act.id, bikeWeightKg: act.weightKg });
  };
  const update = (patch: Partial<Bike>) => save(bikes.map((b) => (b.id === sel.id ? { ...b, ...patch } : b)));
  const replace = (b: Bike) => save(bikes.map((x) => (x.id === b.id ? b : x)));
  const changeType = (type: BikeType) => { if (ok(type)) update({ type, ...BIKE_TYPES[type].defaults }); };
  const add = () => {
    if (!ok(newType)) return;
    const b = newBike(newType, `bike-${Date.now().toString(36)}`);
    save([...bikes, b]);
    setSelId(b.id);
  };
  const remove = () => {
    if (bikes.length < 2) return;
    const rest = bikes.filter((b) => b.id !== sel.id);
    save(rest, sel.id === active.id ? rest[0]!.id : active.id);
    setSelId(rest[0]!.id);
  };

  const kg = profile.weightKg;
  const setup = useMemo(() => bikeSetup(sel, kg), [sel, kg]);
  const perf = useMemo(() => bikePerformance(setup), [setup]);
  const stats = useMemo(() => bikeStats(sel, kg), [sel, kg]);
  const tips = useMemo(() => upgradeSuggestions(sel, kg), [sel, kg]);
  const curve = useMemo(() => powerCurve(setup, 10, 50, 2).map((p) => ({ ...p, total: Math.round(p.total), aero: Math.round(p.aero), rolling: Math.round(p.rolling) })), [setup]);
  const compare = useMemo(() => bikes.map((b) => ({ b, p: bikePerformance(bikeSetup(b, kg)), s: bikeStats(b, kg), o: bikeOdometer(b, rides) })), [bikes, kg, rides]);
  const odo = useMemo(() => bikeOdometer(sel, rides), [sel, rides]);
  const service = useMemo(() => serviceStatus(sel, odo), [sel, odo]);
  const due = service.filter((x) => x.state === "due").length;
  const look = bikeLook(sel);
  // kein Sprunglink (#…): der wuerde als „Zurueck“ gewertet und aus der Garage fuehren
  const serviceRef = useRef<HTMLElement>(null);
  const showService = () => { serviceRef.current?.scrollIntoView?.({ behavior: "smooth", block: "center" }); serviceRef.current?.focus({ preventScroll: true }); };
  const nextUnlock = TYPES.find((t) => !ok(t));

  return (
    <div className="garage" style={{ ["--bk" as string]: look.frame, ["--bk2" as string]: look.accent } as CSSProperties}>
      <div className="toolbar gx-head">
        <div className="gx-title">
          <h2>Garage</h2>
          <span className="muted">Das aktive Rad bestimmt Tempo und Trägheit in der virtuellen Welt.</span>
        </div>
        <span className="spacer" />
        <select value={newType} onChange={(e) => setNewType(e.target.value as BikeType)} aria-label="Radtyp für neues Rad">
          {TYPES.map((t) => typeOption(t))}
        </select>
        <button className="btn primary" onClick={add} disabled={!ok(newType)}>+ Rad hinzufügen</button>
      </div>

      {/* Radstall */}
      <div className="bike-list" aria-label="Deine Räder">
        {compare.map(({ b, p, s, o }) => (
          <button key={b.id} className={`bike-card ${b.id === sel.id ? "sel" : ""}`} onClick={() => setSelId(b.id)} aria-pressed={b.id === sel.id}
            style={{ ["--bk" as string]: bikeLook(b).frame } as CSSProperties}>
            <BikeArt bike={b} width={96} className="bike-ico" />
            <span className="bike-txt">
              <b>{b.name}</b>
              <small>{BIKE_TYPES[b.type].label} · {fmtNum(b.weightKg, 1)} kg</small>
              <small className="bike-odo">{fmtKm(o.km)} km · {fmtNum(p.flat200, 1)} km/h @200 W</small>
            </span>
            <span className="bike-score" title="Gesamtwertung"><b>{s.overall}</b><small>{tier(s.overall)}</small></span>
            {b.id === active.id && <span className="chip ok bike-active">Aktiv</span>}
          </button>
        ))}
      </div>

      {/* Showroom */}
      <section className="panel bike-hero gx-show" aria-label="Vorschau">
        <div className="gx-stage">
          <span className="gx-badge" aria-label={`Gesamtwertung ${stats.overall}`}><b>{stats.overall}</b><small>{tier(stats.overall)}</small></span>
          <BikeArt key={sel.id} bike={sel} width={520} className="bike-hero-art" />
          <div className="gx-reflect-wrap" aria-hidden><BikeSvg look={look} width={520} className="gx-reflect" title="" /></div>
          <div className="gx-floor" aria-hidden />
        </div>
        <div className="bike-hero-txt">
          <div className="gx-kicker">{BIKE_TYPES[sel.type]?.label ?? sel.type}{sel.id === active.id ? " · aktiv" : ""}</div>
          <h3>{sel.name}</h3>
          <p className="muted small">{fmtNum(sel.weightKg, 1)} kg · {WHEELSETS[sel.wheels]?.label} · {TYRES[sel.tyres]?.label} · {POSITIONS[sel.position]?.label}</p>

          <dl className="gx-stats">
            {STATS.map((id) => (
              <div key={id} title={STAT_LABELS[id].hint}>
                <dt>{STAT_LABELS[id].label}</dt>
                <dd>
                  <span className="gx-bar" role="meter" aria-label={STAT_LABELS[id].label} aria-valuenow={stats[id]} aria-valuemin={0} aria-valuemax={100}>
                    <i style={{ width: `${stats[id]}%` }} />
                  </span>
                  <b>{stats[id]}</b>
                </dd>
              </div>
            ))}
          </dl>

          <dl className="gx-odo" aria-label="Kilometerzähler">
            <div><dt>Kilometer</dt><dd>{fmtKm(odo.km)}<small>km</small></dd></div>
            <div><dt>Fahrzeit</dt><dd>{fmtNum(odo.hours, odo.hours >= 100 ? 0 : 1)}<small>h</small></dd></div>
            <div><dt>Fahrten</dt><dd>{odo.rides}</dd></div>
            <div><dt>Längste</dt><dd>{fmtKm(odo.longestKm)}<small>km</small></dd></div>
          </dl>
          <UnassignedRides rides={rides} bike={sel} />

          <div className="row-btns gx-actions">
            {sel.id !== active.id
              ? <button className="btn primary" onClick={() => save(bikes, sel.id)}>Als aktives Rad verwenden</button>
              : <span className="chip ok">✓ Damit fährst du</span>}
            {due > 0 && <button className="chip warn" onClick={showService}>🔧 {due} Wartung{due > 1 ? "en" : ""} fällig ↓</button>}
          </div>
        </div>
      </section>

      <div className="garage-grid">
        {/* Werkstatt */}
        <section className="panel form gx-shop">
          <h3>Werkstatt: {sel.name}</h3>
          <label>Name<input value={sel.name} onChange={(e) => update({ name: e.target.value })} /></label>

          <fieldset className="gx-paint">
            <legend>Lackierung</legend>
            <div className="gx-finish" role="group" aria-label="Lack-Stil">
              {(Object.keys(FRAME_FINISHES) as FrameFinish[]).map((f) => (
                <button key={f} type="button" className={look.finish === f ? "on" : ""} aria-pressed={look.finish === f} onClick={() => update({ finish: f === "solid" ? undefined : f })}>
                  <BikeSvg look={{ ...look, finish: f }} width={64} title={FRAME_FINISHES[f]} />{FRAME_FINISHES[f]}
                </button>
              ))}
            </div>
            <span className="small muted">Rahmen</span>
            <div className="frame-colors" role="group" aria-label="Rahmenfarbe">
              <button type="button" className={`fc auto ${!sel.color ? "on" : ""}`} aria-pressed={!sel.color} title="Farbe der Vorlage" aria-label="Rahmenfarbe: Vorlage"
                style={{ background: BIKE_VISUALS[look.type].frame }} onClick={() => update({ color: undefined })}>A</button>
              {FRAME_COLORS.map((c) => (
                <button key={c} type="button" className={`fc ${sel.color === c ? "on" : ""}`} aria-pressed={sel.color === c} aria-label={`Rahmenfarbe ${c}`} title={c}
                  style={{ background: c }} onClick={() => update({ color: c })} />
              ))}
            </div>
            <span className="small muted">Akzent (Schriftzug, Verlauf, Streifen)</span>
            <div className="frame-colors" role="group" aria-label="Akzentfarbe">
              <button type="button" className={`fc auto ${!sel.accent ? "on" : ""}`} aria-pressed={!sel.accent} title="Akzent der Vorlage" aria-label="Akzentfarbe: Vorlage"
                style={{ background: BIKE_VISUALS[look.type].accent }} onClick={() => update({ accent: undefined })}>A</button>
              {FRAME_COLORS.map((c) => (
                <button key={c} type="button" className={`fc ${sel.accent === c ? "on" : ""}`} aria-pressed={sel.accent === c} aria-label={`Akzentfarbe ${c}`} title={c}
                  style={{ background: c }} onClick={() => update({ accent: c })} />
              ))}
            </div>
          </fieldset>

          <div className="row2">
            <label>Radtyp
              <select value={sel.type} onChange={(e) => changeType(e.target.value as BikeType)}>
                {TYPES.map((t) => typeOption(t, sel.type))}
              </select>
            </label>
            <label>Gewicht Rad (kg)<input type="number" min={4} max={35} step={0.1} value={sel.weightKg} onChange={(e) => update({ weightKg: Number(e.target.value) || sel.weightKg })} /></label>
          </div>
          <p className="muted small">Typ ändern setzt Laufräder, Reifen, Position, Antrieb und Gewicht auf die Vorlage.</p>
          <label>Laufräder
            <select value={sel.wheels} onChange={(e) => update({ wheels: e.target.value as Bike["wheels"] })}>
              {Object.entries(WHEELSETS).map(([k, w]) => <option key={k} value={k}>{w.label} · drehende Masse {fmtNum(w.rotatingKg, 1)} kg</option>)}
            </select>
          </label>
          <label>Reifen
            <select value={sel.tyres} onChange={(e) => update({ tyres: e.target.value as Bike["tyres"] })}>
              {Object.entries(TYRES).map(([k, t]) => <option key={k} value={k}>{t.label} · Crr {fmtNum(t.crr, 4)}</option>)}
            </select>
          </label>
          <label>Sitzposition
            <select value={sel.position} onChange={(e) => update({ position: e.target.value as Bike["position"] })}>
              {Object.entries(POSITIONS).map(([k, p]) => <option key={k} value={k}>{p.label} · CdA {fmtNum(p.cda, 3)} m²</option>)}
            </select>
          </label>
          <label>Antrieb
            <select value={sel.drivetrain} onChange={(e) => update({ drivetrain: e.target.value as Bike["drivetrain"] })}>
              {Object.entries(DRIVETRAINS).map(([k, d]) => <option key={k} value={k}>{d.label} · η {fmtNum(d.eta * 100, 1)} %</option>)}
            </select>
            <span className="muted small">Wirkt draußen (Leistung an der Kurbel). Auf dem Trainer nicht – der KICKR misst schon hinter der Kette.</span>
          </label>
          <label className="gx-check">
            <input type="checkbox" checked={!!sel.powerMeter} onChange={(e) => update({ powerMeter: e.target.checked || undefined })} /> Leistungsmesser am Rad
            <span className="muted small">Für Outdoor-Fahrten: Steht gemessene Leistung in der FIT-Datei, zählt sie dann für deine Bestwerte. Indoor misst immer der Trainer.</span>
          </label>
          <label>Kilometerstand bei Übernahme (km)
            <input type="number" min={0} max={500000} step={1} value={sel.startKm ?? ""} placeholder="0"
              onChange={(e) => { const v = Number(e.target.value); update({ startKm: e.target.value && Number.isFinite(v) && v > 0 ? Math.min(500000, v) : undefined }); }} />
            <span className="muted small">Was das Rad schon gelaufen ist – zählt für Kilometerzähler und Wartung mit.</span>
          </label>
          <details>
            <summary className="small muted">Eigene Messwerte (Windkanal, Rolltest)</summary>
            <div className="row2">
              <label>CdA (m²)<input type="number" step={0.005} min={0.15} max={0.6} value={sel.cdaOverride ?? ""} placeholder={fmtNum(setup.cda, 3)}
                onChange={(e) => update({ cdaOverride: e.target.value ? Number(e.target.value) : undefined })} /></label>
              <label>Crr<input type="number" step={0.0005} min={0.002} max={0.02} value={sel.crrOverride ?? ""} placeholder={fmtNum(TYRES[sel.tyres].crr, 4)}
                onChange={(e) => update({ crrOverride: e.target.value ? Number(e.target.value) : undefined })} /></label>
            </div>
          </details>
          {bikes.length > 1 && <div className="row-btns"><button className="btn danger" onClick={remove}>Rad entfernen</button></div>}
        </section>

        <div className="gx-side">
          {/* Upgrade-Tipps */}
          <section className="panel gx-tips" aria-label="Upgrade-Tipps">
            <h3>⚡ Upgrade-Tipps</h3>
            {tips.length === 0
              ? <p className="muted small">Dein Setup ist ausgereizt – schneller wirst du nur noch mit den Beinen. 💪</p>
              : (
                <ul>
                  {tips.map((u) => (
                    <li key={u.label}>
                      <div>
                        <b>{u.label}</b>
                        <small>
                          {u.flatGain >= 0.05 && <span className="gx-gain">{signed(u.flatGain)} km/h Ebene</span>}
                          {u.climbGain >= 0.05 && <span className="gx-gain">{signed(u.climbGain)} km/h am Berg</span>}
                          {u.outdoorOnly && <span className="muted">nur draußen</span>}
                        </small>
                      </div>
                      <button className="btn small" onClick={() => update(u.patch)} aria-label={`Einbauen: ${u.label}`}>Einbauen</button>
                    </li>
                  ))}
                </ul>
              )}
            <p className="muted small">Ebene: 200 W · Berg: 7 % mit 250 W · mit dir ({fmtNum(kg, 1)} kg).</p>
          </section>

          {/* Wartung */}
          <section className="panel gx-service" ref={serviceRef} tabIndex={-1} aria-label="Wartung">
            <h3>🔧 Wartung</h3>
            <ul>
              {service.map((x) => {
                const it = SERVICE_ITEMS[x.id];
                return (
                  <li key={x.id} className={x.state} title={it.tip}>
                    <span className="gx-sv-icon" aria-hidden>{it.icon}</span>
                    <div>
                      <b>{it.label}</b>
                      <span className="gx-bar" role="meter" aria-label={it.label} aria-valuenow={Math.round(Math.min(1, x.share) * 100)} aria-valuemin={0} aria-valuemax={100}>
                        <i style={{ width: `${Math.min(100, x.share * 100)}%` }} />
                      </span>
                      <small>{x.state === "due" ? "fällig" : `noch ${x.unit === "km" ? fmtKm(x.left) : fmtNum(x.left, 1)} ${x.unit}`} · alle {fmtKm(x.every)} {x.unit}</small>
                    </div>
                    <button className="btn small" onClick={() => replace(markServiced(sel, x.id, odo))} aria-label={`Erledigt: ${it.label}`}>Erledigt</button>
                  </li>
                );
              })}
            </ul>
            <p className="muted small">Zählt die Fahrten mit diesem Rad. Auf dem KICKR Core verschleißt kein Hinterreifen.</p>
          </section>
        </div>
      </div>

      <BikeDuel bikes={bikes} sel={sel} kg={kg} ftp={currentFtp(profile)} level={level} />

      {/* Freischaltungen */}
      <section className="panel gx-unlocks" aria-label="Freischaltungen">
        <div className="gx-unlock-head">
          <h3>Freischaltungen</h3>
          <span className="muted small">{nextUnlock ? `Nächstes Rad: ${BIKE_TYPES[nextUnlock].label} ab Level ${BIKE_LEVEL[nextUnlock]} – noch ${BIKE_LEVEL[nextUnlock] - level} Level` : "Alle Räder freigeschaltet 🏆"}</span>
        </div>
        <div className="bike-unlocks" aria-label="Radtypen nach Level">
          {TYPES.map((t) => (
            <span key={t} className={`bu ${ok(t) ? "on" : "off"}`} title={ok(t) ? `${BIKE_TYPES[t].label} – freigeschaltet` : `${BIKE_TYPES[t].label} – ab Level ${BIKE_LEVEL[t]}`}>
              <BikeTypeArt type={t} width={92} className="bu-art" title={BIKE_TYPES[t].label} />
              <b>{!ok(t) && <i aria-hidden>🔒 </i>}{BIKE_TYPES[t].label}</b>
              <small>{ok(t) ? "frei" : `Level ${BIKE_LEVEL[t]}`}</small>
            </span>
          ))}
        </div>
      </section>

      <section className="panel">
        <h3>Was bewirkt das?</h3>
        <p className="muted small">Mit dir ({fmtNum(kg, 1)} kg) + 1,5 kg Kleidung/Flaschen · Systemgewicht {fmtNum(setup.massKg, 1)} kg · CdA {fmtNum(setup.cda, 3)} m² · Crr {fmtNum(setup.crr, 4)} · drehende Masse {fmtNum(setup.rotatingKg ?? 0, 1)} kg · η {fmtNum(setup.eta * 100, 1)} %</p>
        <div className="kpis">
          <Kpi label="Ebene, 200 W" value={fmtNum(perf.flat200, 1)} unit="km/h" />
          <Kpi label="Ebene, 300 W" value={fmtNum(perf.flat300, 1)} unit="km/h" />
          <Kpi label="7 % Steigung, 250 W" value={fmtNum(perf.climb7, 1)} unit="km/h" />
          <Kpi label="0 → 30 km/h mit 400 W" value={fmtNum(perf.accel0to30, 1)} unit="s" />
          <Kpi label="Ausrollen 35 → 20 km/h" value={Math.round(perf.coast35to20)} unit="m" />
          <Kpi label="Für 30 km/h nötig" value={Math.round(perf.at30.total)} unit="W" sub={`Luft ${Math.round(perf.at30.aero)} W · Rollen ${Math.round(perf.at30.rolling)} W`} />
        </div>
        <div className="gx-chart-grid">
          <div>
            <h3 style={{ marginTop: 14 }}>Leistungsbedarf in der Ebene</h3>
            <div className="chart-box" style={{ height: 240 }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={curve} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="kmh" {...axisProps} unit=" km/h" />
                  <YAxis {...axisProps} unit=" W" width={60} />
                  <Tooltip content={<ChartTip fmt={(v) => `${Math.round(v)} W`} />} labelFormatter={(v) => `${v} km/h`} cursor={{ stroke: "#8d99b3" }} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line dataKey="total" name="Gesamt" stroke="#eef2fb" strokeWidth={2} dot={false} />
                  <Line dataKey="aero" name="Luftwiderstand" stroke="#3da5ff" strokeWidth={2} dot={false} />
                  <Line dataKey="rolling" name="Roll- & Lagerwiderstand" stroke="#ff8519" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
          {bikes.length > 1 && (
            <div>
              <h3 style={{ marginTop: 14 }}>Deine Räder im Vergleich</h3>
              <table className="mini">
                <thead><tr><th>Rad</th><th className="num">200 W</th><th className="num">300 W</th><th className="num">7 %</th><th className="num">0→30</th></tr></thead>
                <tbody>{compare.map(({ b, p }) => (
                  <tr key={b.id}><td>{b.name}</td><td className="num">{fmtNum(p.flat200, 1)}</td><td className="num">{fmtNum(p.flat300, 1)}</td><td className="num">{fmtNum(p.climb7, 1)}</td><td className="num">{fmtNum(p.accel0to30, 1)} s</td></tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <PhysicsExplainer />
    </div>
  );
}

/** Rad-Duell: zwei Raeder, gleiche Strecke, gleiche Leistung – wer ist zuerst im Ziel? */
function BikeDuel({ bikes, sel, kg, ftp, level }: { bikes: Bike[]; sel: Bike; kg: number; ftp: number; level: number }) {
  const [rivalKey, setRivalKey] = useState<string>("");
  const [routeId, setRouteId] = useState("seenrunde");
  const [watts, setWatts] = useState(() => Math.max(100, Math.round((ftp * 0.75) / 10) * 10));
  const others = bikes.filter((b) => b.id !== sel.id);
  const key = rivalKey && (rivalKey.startsWith("type:") || others.some((b) => b.id === rivalKey)) ? rivalKey : others[0]?.id ?? (sel.type === "tt" ? "type:road" : "type:tt");
  const rival: Bike = key.startsWith("type:") ? newBike(key.slice(5) as BikeType, "rival", `Vorlage: ${BIKE_TYPES[key.slice(5) as BikeType].label}`) : others.find((b) => b.id === key)!;
  const route = VIRTUAL_ROUTES.find((r) => r.id === routeId) ?? VIRTUAL_ROUTES[0]!;
  const rivalSig = JSON.stringify(rival);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- rival ist je Render ein neues Objekt, die Signatur reicht
  const res = useMemo(() => bikeDuel(sel, rival, route, watts, kg), [sel, rivalSig, route, watts, kg]);
  const max = Math.max(res.timeA, res.timeB);
  const win = res.winner === "a" ? sel : res.winner === "b" ? rival : null;
  return (
    <section className="panel gx-duel" aria-label="Rad-Duell">
      <div className="gx-duel-head">
        <h3>⚔️ Rad-Duell</h3>
        <span className="muted small">Gleiche Strecke, gleiche Leistung – wer ist zuerst im Ziel?</span>
      </div>
      <div className="gx-duel-ctrl">
        <label>Gegner
          <select value={key} onChange={(e) => setRivalKey(e.target.value)} aria-label="Gegner im Duell">
            {others.length > 0 && <optgroup label="Deine Räder">{others.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</optgroup>}
            <optgroup label="Vorlagen">{TYPES.map((t) => <option key={t} value={`type:${t}`}>{bikeUnlocked(t, level) ? "" : "🔒 "}{BIKE_TYPES[t].label}</option>)}</optgroup>
          </select>
        </label>
        <label>Strecke
          <select value={route.id} onChange={(e) => setRouteId(e.target.value)} aria-label="Strecke im Duell">
            {VIRTUAL_ROUTES.map((r) => <option key={r.id} value={r.id}>{r.name} · {fmtNum(r.lengthM / 1000, 1)} km · {Math.round(r.gainM)} hm</option>)}
          </select>
        </label>
        <label>Leistung: <b>{watts} W</b>
          <input type="range" min={100} max={400} step={10} value={watts} onChange={(e) => setWatts(Number(e.target.value))} aria-label="Leistung im Duell" />
        </label>
      </div>
      <div className="gx-lanes">
        {([[sel, res.timeA, res.winner === "a"], [rival, res.timeB, res.winner === "b"]] as const).map(([b, t, won], i) => (
          <div key={i} className={`gx-lane ${won ? "won" : ""}`} style={{ ["--bk" as string]: bikeLook(b).frame } as CSSProperties}>
            <span className="gx-lane-name">{won && "🏆 "}{b.name}</span>
            <span className="gx-track"><i style={{ width: `${(t / max) * 100}%` }}><BikeArt bike={b} width={58} className="gx-lane-bike" /></i></span>
            <b className="gx-lane-time">{fmtTime(t)}</b>
          </div>
        ))}
      </div>
      <p className="gx-verdict" role="status">
        {win ? <><b>{win.name}</b> gewinnt mit <b>{fmtTime(res.gapSec)}</b> Vorsprung – im Ziel rund <b>{fmtNum(res.gapM, 0)} m</b> vorne.</> : "Unentschieden – beide Räder kommen praktisch gleichzeitig an."}
      </p>
    </section>
  );
}

/** Erklaerung des Fahrmodells mit Formeln. */
export function PhysicsExplainer() {
  return (
    <section className="panel physics">
      <h3>So rechnet RideApp: das Fahrmodell</h3>
      <p>Der Trainer liefert nur die Leistung <var>P</var> – gemessen an der Kassette, also schon hinter der Kette. Wie schnell du in der virtuellen Welt fährst, ergibt sich aus dem
        Kräftegleichgewicht am Rad – wie draußen. Vier Kräfte bremsen, die Kurbel treibt an, und die Differenz beschleunigt dich (oder bremst dich ab).</p>
      <div className="formula">
        <div><span className="fl">Hangabtrieb</span><code>F<sub>H</sub> = m · g · sin θ</code><span className="fd">θ = arctan(Steigung)</span></div>
        <div><span className="fl">Rollwiderstand</span><code>F<sub>R</sub> = m · g · cos θ · (C<sub>rr</sub> + C<sub>rr,v</sub> · v)</code><span className="fd">steigt leicht mit dem Tempo (Reifenwalkung)</span></div>
        <div><span className="fl">Lagerreibung</span><code>F<sub>B</sub> = (91 + 8,7 · v) · 10<sup>−3</sup> N</code><span className="fd">Radnaben (Dahn et al.)</span></div>
        <div><span className="fl">Luftwiderstand</span><code>F<sub>L</sub> = ½ · ρ · C<sub>d</sub>A · v<sup>2</sup></code><span className="fd">quadratisch: doppeltes Tempo = vierfacher Widerstand</span></div>
        <div><span className="fl">Antrieb</span><code>F<sub>A</sub> = η · P / v</code><span className="fd">η = Wirkungsgrad Kette/Schaltung (draußen; auf dem Trainer η = 1, weil er hinter der Kette misst); beim Anfahren begrenzt (v ≥ 1 m/s, ≤ ½·m·g)</span></div>
        <div className="main"><span className="fl">Bewegung</span><code>(m + m<sub>rot</sub>) · a = F<sub>A</sub> − F<sub>H</sub> − F<sub>R</sub> − F<sub>B</sub> − F<sub>L</sub></code><span className="fd">m<sub>rot</sub> = Σ I/r² – drehende Laufräder machen dich beim Beschleunigen „schwerer“</span></div>
        <div><span className="fl">Integration</span><code>v<sub>t+Δt</sub> = v<sub>t</sub> + ½(a(v<sub>t</sub>) + a(v<sub>t</sub> + a·Δt)) · Δt,&nbsp; s<sub>t+Δt</sub> = s<sub>t</sub> + ½(v<sub>t</sub> + v<sub>t+Δt</sub>) · Δt</code><span className="fd">Heun-Verfahren, Δt = 0,25 s, Steigung θ an der aktuellen Position der Strecke</span></div>
      </div>
      <ul className="small">
        <li><b>Trägheit:</b> Hörst du auf zu treten, rollst du mit Schwung weiter und wirst durch Luft- und Rollwiderstand langsamer – bergab wirst du schneller. Nach einem Antritt dauert es, bis das Tempo steht.</li>
        <li><b>Masse</b> m = du + Rad + 1,5 kg. Wichtig bergauf (F<sub>H</sub>) und beim Beschleunigen; in der Ebene kaum.</li>
        <li><b>C<sub>d</sub>A</b> (Luftwiderstandsfläche) aus Sitzposition und Laufrädern – der größte Hebel in der Ebene: ab ~25 km/h kostet die Luft mehr als alles andere.</li>
        <li><b>Luftdichte</b> ρ in der virtuellen Welt aus der Höhe der Strecke (20 °C; Meereshöhe ≈ 1,2 kg/m³, 2000 m ≈ 0,94 kg/m³); draußen (Outdoor-Analyse) aus Temperatur, Höhe und Luftdruck: ρ = p / (R · T).</li>
        <li>Beispiel: 75 kg + Rennrad, 200 W in der Ebene → ca. 33 km/h; bei 7 % mit 250 W → ca. 14 km/h.</li>
      </ul>
    </section>
  );
}
