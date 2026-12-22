import { useMemo, useState } from "react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  BIKE_LEVEL, BIKE_TYPES, BIKE_VISUALS, DRIVETRAINS, FRAME_COLORS, bikeLook, bikeUnlocked, POSITIONS, TYRES, WHEELSETS, activeBike, bikePerformance, bikeSetup, garage, newBike, powerCurve,
  type Bike, type BikeType, type UserProfile,
} from "@rideapp/core";
import { Kpi } from "../components/ui";
import { BikeArt, BikeTypeArt } from "../components/BikeArt";
import { ChartTip, axisProps, gridProps } from "../components/chartTheme";
import { fmtNum } from "../theme";

interface Props { profile: UserProfile; onChange: (p: UserProfile) => void; /** aktuelles Level – Radtypen werden mit Fahrpraxis freigeschaltet */ level?: number }

const TYPES = (Object.keys(BIKE_TYPES) as BikeType[]).sort((a, b) => BIKE_LEVEL[a] - BIKE_LEVEL[b]);

export function GarageScreen({ profile, onChange, level = 1 }: Props) {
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

  const setup = useMemo(() => bikeSetup(sel, profile.weightKg), [sel, profile.weightKg]);
  const perf = useMemo(() => bikePerformance(setup), [setup]);
  const curve = useMemo(() => powerCurve(setup, 10, 50, 2).map((p) => ({ ...p, total: Math.round(p.total), aero: Math.round(p.aero), rolling: Math.round(p.rolling) })), [setup]);
  const compare = useMemo(() => bikes.map((b) => ({ b, p: bikePerformance(bikeSetup(b, profile.weightKg)) })), [bikes, profile.weightKg]);

  return (
    <div className="garage">
      <div className="toolbar">
        <h2>Garage</h2>
        <span className="muted">Das aktive Rad bestimmt Tempo und Trägheit in der virtuellen Welt.</span>
        <span className="spacer" />
        <select value={newType} onChange={(e) => setNewType(e.target.value as BikeType)} aria-label="Radtyp für neues Rad">
          {TYPES.map((t) => typeOption(t))}
        </select>
        <button className="btn primary" onClick={add} disabled={!ok(newType)}>+ Rad hinzufügen</button>
      </div>

      <div className="bike-unlocks" aria-label="Radtypen nach Level">
        {TYPES.map((t) => (
          <span key={t} className={`bu ${ok(t) ? "on" : "off"}`} title={ok(t) ? `${BIKE_TYPES[t].label} – freigeschaltet` : `${BIKE_TYPES[t].label} – ab Level ${BIKE_LEVEL[t]}`}>
            <BikeTypeArt type={t} width={44} className="bu-art" title={BIKE_TYPES[t].label} />{!ok(t) && <i aria-hidden>🔒</i>}{BIKE_TYPES[t].label}<small>{ok(t) ? "frei" : `Level ${BIKE_LEVEL[t]}`}</small>
          </span>
        ))}
      </div>

      <div className="bike-list">
        {compare.map(({ b, p }) => (
          <button key={b.id} className={`bike-card ${b.id === sel.id ? "sel" : ""}`} onClick={() => setSelId(b.id)}>
            <BikeArt bike={b} width={84} className="bike-ico" />
            <span className="bike-txt"><b>{b.name}</b><small>{BIKE_TYPES[b.type].label} · {fmtNum(b.weightKg, 1)} kg</small></span>
            <span className="bike-perf"><b>{fmtNum(p.flat200, 1)}</b><small>km/h @200 W</small></span>
            {b.id === active.id && <span className="chip ok">Aktiv</span>}
          </button>
        ))}
      </div>

      <section className="panel bike-hero" aria-label="Vorschau">
        <BikeArt bike={sel} width={420} className="bike-hero-art" />
        <div className="bike-hero-txt">
          <h3>{sel.name}</h3>
          <p className="muted small">{BIKE_TYPES[sel.type]?.label ?? sel.type} · {fmtNum(sel.weightKg, 1)} kg · {WHEELSETS[sel.wheels]?.label} · {TYRES[sel.tyres]?.label}</p>
          <p className="muted small">So fährst du in der virtuellen Welt{sel.id === active.id ? "" : " (wenn du dieses Rad aktiv setzt)"}: Laufräder, Reifen, Lenker und Sitzposition sind im Fahrbild zu sehen.</p>
          <div className="frame-colors" role="group" aria-label="Rahmenfarbe">
            <button type="button" className={`fc auto ${!sel.color ? "on" : ""}`} aria-pressed={!sel.color} title="Farbe der Vorlage" aria-label="Rahmenfarbe: Vorlage"
              style={{ background: BIKE_VISUALS[bikeLook(sel).type].frame }} onClick={() => update({ color: undefined })}>A</button>
            {FRAME_COLORS.map((c) => (
              <button key={c} type="button" className={`fc ${sel.color === c ? "on" : ""}`} aria-pressed={sel.color === c} aria-label={`Rahmenfarbe ${c}`} title={c}
                style={{ background: c }} onClick={() => update({ color: c })} />
            ))}
          </div>
        </div>
      </section>

      <div className="garage-grid">
        <section className="panel form">
          <h3>Einstellungen: {sel.name}</h3>
          <label>Name<input value={sel.name} onChange={(e) => update({ name: e.target.value })} /></label>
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
          <details>
            <summary className="small muted">Eigene Messwerte (Windkanal, Rolltest)</summary>
            <div className="row2">
              <label>CdA (m²)<input type="number" step={0.005} min={0.15} max={0.6} value={sel.cdaOverride ?? ""} placeholder={fmtNum(setup.cda, 3)}
                onChange={(e) => update({ cdaOverride: e.target.value ? Number(e.target.value) : undefined })} /></label>
              <label>Crr<input type="number" step={0.0005} min={0.002} max={0.02} value={sel.crrOverride ?? ""} placeholder={fmtNum(TYRES[sel.tyres].crr, 4)}
                onChange={(e) => update({ crrOverride: e.target.value ? Number(e.target.value) : undefined })} /></label>
            </div>
          </details>
          <div className="row-btns">
            {sel.id !== active.id && <button className="btn primary" onClick={() => save(bikes, sel.id)}>Als aktives Rad verwenden</button>}
            {bikes.length > 1 && <button className="btn danger" onClick={remove}>Rad entfernen</button>}
          </div>
        </section>

        <section className="panel">
          <h3>Was bewirkt das?</h3>
          <p className="muted small">Mit dir ({fmtNum(profile.weightKg, 1)} kg) + 1,5 kg Kleidung/Flaschen · Systemgewicht {fmtNum(setup.massKg, 1)} kg · CdA {fmtNum(setup.cda, 3)} m² · Crr {fmtNum(setup.crr, 4)} · drehende Masse {fmtNum(setup.rotatingKg ?? 0, 1)} kg · η {fmtNum(setup.eta * 100, 1)} %</p>
          <div className="kpis">
            <Kpi label="Ebene, 200 W" value={fmtNum(perf.flat200, 1)} unit="km/h" />
            <Kpi label="Ebene, 300 W" value={fmtNum(perf.flat300, 1)} unit="km/h" />
            <Kpi label="7 % Steigung, 250 W" value={fmtNum(perf.climb7, 1)} unit="km/h" />
            <Kpi label="0 → 30 km/h mit 400 W" value={fmtNum(perf.accel0to30, 1)} unit="s" />
            <Kpi label="Ausrollen 35 → 20 km/h" value={Math.round(perf.coast35to20)} unit="m" />
            <Kpi label="Für 30 km/h nötig" value={Math.round(perf.at30.total)} unit="W" sub={`Luft ${Math.round(perf.at30.aero)} W · Rollen ${Math.round(perf.at30.rolling)} W`} />
          </div>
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
          {bikes.length > 1 && (
            <table className="mini">
              <thead><tr><th>Rad</th><th className="num">200 W</th><th className="num">300 W</th><th className="num">7 %</th><th className="num">0→30</th></tr></thead>
              <tbody>{compare.map(({ b, p }) => (
                <tr key={b.id}><td>{b.name}</td><td className="num">{fmtNum(p.flat200, 1)}</td><td className="num">{fmtNum(p.flat300, 1)}</td><td className="num">{fmtNum(p.climb7, 1)}</td><td className="num">{fmtNum(p.accel0to30, 1)} s</td></tr>
              ))}</tbody>
            </table>
          )}
        </section>
      </div>

      <PhysicsExplainer />
    </div>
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
