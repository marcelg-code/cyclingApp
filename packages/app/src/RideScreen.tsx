import { useEffect, useState } from "react";
import {
  funUnit, hrZone, inFunUnit, levelFor, powerZone, powerZoneRanges, stepPercent, wattsPerKg,
  type PowerZone, type RideRecord, type UserProfile, type Workout,
} from "@rideapp/core";
import { HR_COLORS, HR_ZONE_NAMES, ZONES, ZONE_COLORS, ZONE_NAMES, fmtNum, fmtTime, windowLabel } from "./theme";
import type { Ride, Sample } from "./useRide";
import { RideScene } from "./ride/RideScene";
import { UpcomingSegments, WorkoutProfile } from "./ride/WorkoutProfile";
import { ZoneDistribution } from "./components/ui";

const STEP = 10;

interface Props {
  ride: Ride;
  profile: UserProfile;
  workout: Workout;
  workouts: Workout[];
  totalDrops: number;
  onSelect: (id: string) => void;
  onFinished: (rec: RideRecord) => void;
}

export function RideScreen({ ride, profile, workout, workouts, totalDrops, onSelect, onFinished }: Props) {
  const { ftp, live, running, elapsed, analysis, target, power3s, isFree, total, current, finished, targetCadence } = ride;
  const [confirmEnd, setConfirmEnd] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "SELECT" || tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.code === "Space") { e.preventDefault(); ride.toggle(); }
      if (e.key === "ArrowUp") { e.preventDefault(); void ride.adjust(STEP); }
      if (e.key === "ArrowDown") { e.preventDefault(); void ride.adjust(-STEP); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ride]);

  const end = async () => {
    setConfirmEnd(false);
    const rec = await ride.finish();
    if (rec) onFinished(rec);
  };

  const s = analysis.summary;
  const zone = powerZone(power3s, ftp);
  const color = ZONE_COLORS[zone];
  const wkg = wattsPerKg(power3s, profile.weightKg);
  const hrZ = live.hr > 0 ? hrZone(live.hr, ride.maxHr) : null;
  const shownTarget = target ?? live.targetPower ?? null;
  const targetZone = shownTarget !== null ? powerZone(shownTarget, ftp) : null;
  const diff = shownTarget !== null ? Math.round(power3s - shownTarget) : null;
  const onTarget = diff !== null && Math.abs(diff) <= Math.max(10, (shownTarget ?? 0) * 0.05);
  const unit = funUnit(profile.funUnit ?? "brezn");
  const lvl = levelFor(totalDrops + analysis.drops);
  const countdown = current && current.remaining <= 5 && current.next ? current.remaining : null;

  return (
    <div className="ride2" style={{ ["--zone" as string]: color }}>
      {/* Links: aktuelle Leistung + Durchschnitte */}
      <aside className="ride-left">
        <div className="tile power">
          <div className="tile-value">{Math.round(power3s)}<span className="unit">W</span></div>
          <div className="power-meta">
            <span className="zchip big" style={{ ["--zone" as string]: color }}>Z{zone}</span>
            <span>{ZONE_NAMES[zone]}</span>
          </div>
          <div className="wkg"><b>{fmtNum(wkg, 2)}</b> W/kg</div>
          <ZoneBar zone={zone} />
        </div>
        <div className="panel averages">
          <div className="avg-head"><span>Ø Leistung</span><span>W</span><span>W/kg</span></div>
          {analysis.averages.map((a) => {
            const v = a.window === 3 ? power3s : a.value;
            const z = powerZone(v, ftp);
            const has = elapsed > 0 || a.window === 3;
            return (
              <div key={a.window} className={`avg-row ${a.complete || a.window === 3 ? "" : "partial"}`} title={a.complete ? undefined : `noch nicht ${windowLabel(a.window)} gefahren – Wert über ${fmtTime(elapsed)}`}>
                <span>{windowLabel(a.window)}</span>
                <b style={{ boxShadow: has ? `inset 3px 0 0 ${ZONE_COLORS[z]}` : undefined }}>{has ? Math.round(v) : "–"}</b>
                <span>{has ? fmtNum(wattsPerKg(v, profile.weightKg), 2) : "–"}</span>
              </div>
            );
          })}
          <div className="avg-row np"><span>NP</span><b>{elapsed ? Math.round(s.np) : "–"}</b><span>IF {elapsed ? fmtNum(s.intensityFactor, 2) : "–"}</span></div>
        </div>
      </aside>

      {/* Mitte: Ziel oben, Animation */}
      <section className="ride-center">
        <div className={`target-box ${countdown !== null ? "countdown" : ""}`} style={{ ["--tz" as string]: targetZone ? ZONE_COLORS[targetZone] : "var(--line)" }}>
          <div className="target-main">
            <div>
              <div className="target-label">Zielleistung</div>
              <div className="target-value">{shownTarget ?? "–"}<span className="unit">W</span></div>
            </div>
            <div>
              <div className="target-label">Zielkadenz</div>
              <div className="target-value small">{targetCadence ?? "frei"}{targetCadence && <span className="unit">rpm</span>}</div>
            </div>
            <div>
              <div className="target-label">{isFree ? "Modus" : "Abschnitt"}</div>
              <div className="target-step">
                {finished ? "Beendet" : isFree ? "Freie Fahrt · ERG" : current ? (current.segment.step.label ?? "Intervall") : "Bereit"}
                {targetZone && <span className="zchip" style={{ ["--zone" as string]: ZONE_COLORS[targetZone] }}>Z{targetZone}</span>}
              </div>
              {current && <div className="target-remaining">{fmtTime(current.remaining)}</div>}
            </div>
          </div>
          {shownTarget !== null && elapsed > 0 && (
            <div className={`target-diff ${onTarget ? "on" : "off"}`}>
              {onTarget ? "✓ im Ziel" : diff! > 0 ? `${diff} W zu viel` : `${-diff!} W zu wenig`}
              {analysis.compliance !== null && <span className="muted"> · Ziel-Treue {Math.round(analysis.compliance * 100)} %</span>}
              {!isFree && ride.offset !== 0 && <span className="muted"> · Anpassung {ride.offset > 0 ? "+" : ""}{ride.offset} W</span>}
            </div>
          )}
          {countdown !== null && current?.next && (
            <div className="countdown-overlay" role="status">
              <b>{countdown}</b>
              <span>gleich {current.next.step.label ?? "nächster Abschnitt"} · {Math.round((stepPercent(current.next.step) / 100) * ftp)} W</span>
            </div>
          )}
        </div>
        <RideScene distanceKm={s.distanceKm} speedKmh={live.speed} cadence={running ? live.cadence : 0} running={running} color={color} />
        <section className="panel live-zones">
          <div className="chart-head"><span>Zeit in Zonen</span><span className="muted">{fmtTime(elapsed)}</span></div>
          <ZoneDistribution seconds={s.powerZoneSec} />
        </section>
      </section>

      {/* Rechts: weitere Live-Werte */}
      <aside className="ride-right">
        <Tile value={live.hr > 0 ? String(Math.round(live.hr)) : "–"} unit="bpm"
          label={hrZ ? `Herzfrequenz · Z${hrZ} ${HR_ZONE_NAMES[hrZ - 1]}` : live.hasHr ? "Herzfrequenz" : "Herzfrequenz (kein Sensor)"}
          color={hrZ ? HR_COLORS[hrZ - 1] : undefined} />
        <Tile value={String(Math.round(live.cadence))} unit="rpm"
          label={targetCadence ? `Trittfrequenz · Ziel ${targetCadence}` : "Trittfrequenz"}
          warn={!!targetCadence && running && Math.abs(live.cadence - targetCadence) > 8} />
        <Tile value={fmtNum(live.speed, 1)} unit="km/h" label={`Geschwindigkeit · ${fmtNum(s.distanceKm, 2)} km`} />
        <Tile value={fmtTime(elapsed)} label={isFree ? "Fahrzeit" : `von ${fmtTime(total)} · noch ${fmtTime(Math.max(0, total - elapsed))}`} />
        <Tile value={fmtNum(s.workKj)} unit="kJ" label={`${unit.icon} ${fmtNum(inFunUnit(unit, s.workKj), 1)} ${unit.plural}`} />
        <div className="tile drops-tile">
          <div className="tile-value">💧{analysis.drops}</div>
          <div className="tile-label">Schweißtropfen · Level {lvl.level} {lvl.title}</div>
          <div className="lvlbar"><i style={{ width: `${lvl.progress * 100}%` }} /></div>
        </div>
      </aside>

      {/* Unten: Workout-Profil + kommende Abschnitte */}
      <section className="panel workout-panel">
        <div className="workout-head">
          <strong>{workout.name}</strong>
          <span className="muted">{workout.description}</span>
        </div>
        {isFree ? (
          <div className="muted">Freie Fahrt: Zielwatt mit ↑ ↓ (±{STEP} W) steuern, Leertaste startet/pausiert.</div>
        ) : (
          <div className="workout-grid">
            <WorkoutProfile workout={workout} elapsed={elapsed} ftp={ftp} />
            <UpcomingSegments workout={workout} elapsed={elapsed} ftp={ftp} />
          </div>
        )}
      </section>

      <section className="panel chart-panel">
        <div className="chart-head"><span>Leistung · letzte 5 min</span><span className="muted">gestrichelt: Ziel · Linie: FTP {ftp} W</span></div>
        <PowerChart samples={ride.samples} ftp={ftp} />
        <div className="chart-head"><span>Herzfrequenz</span>{s.avgHr && <span className="muted">Ø {Math.round(s.avgHr)} bpm</span>}</div>
        <HrChart samples={ride.samples} maxHr={ride.maxHr} />
      </section>

      <footer className="controls">
        <button className="btn primary" onClick={ride.toggle} disabled={finished || !live.hasTrainer}>
          {running ? "Pause" : elapsed > 0 ? "Fortsetzen" : "Fahrt starten"}
        </button>
        {!confirmEnd ? (
          <button className="btn" onClick={() => (elapsed < 30 ? ride.reset() : setConfirmEnd(true))} disabled={elapsed === 0 || ride.saving}>Fahrt beenden</button>
        ) : (
          <span className="confirm">
            <button className="btn primary" onClick={end} disabled={ride.saving}>{ride.saving ? "Speichere…" : "Speichern & analysieren"}</button>
            <button className="btn danger" onClick={() => { setConfirmEnd(false); ride.reset(); }}>Verwerfen</button>
            <button className="btn" onClick={() => setConfirmEnd(false)}>Weiterfahren</button>
          </span>
        )}
        <span className="spacer" />
        <button className="btn" onClick={() => ride.adjust(-STEP)} disabled={!live.hasTrainer}>− {STEP} W</button>
        <button className="btn" onClick={() => ride.adjust(STEP)} disabled={!live.hasTrainer}>+ {STEP} W</button>
        <select value={workout.id} onChange={(e) => onSelect(e.target.value)} disabled={elapsed > 0} aria-label="Workout wählen">
          {workouts.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
      </footer>
      {!live.hasTrainer && <p className="hint">Kein Trainer verbunden. Verbinde den KICKR oder den simulierten Trainer unter „Geräte".</p>}
      {elapsed > 0 && elapsed < 30 && !running && <p className="hint">Fahrten unter 30 s werden nicht gespeichert.</p>}
    </div>
  );
}

function Tile({ value, unit, label, color, warn }: { value: string; unit?: string; label: string; color?: string; warn?: boolean }) {
  return (
    <div className={`tile ${warn ? "warn" : ""}`} style={color ? { ["--zone" as string]: color } : undefined}>
      <div className="tile-value">{value}{unit && <span className="unit">{unit}</span>}</div>
      <div className="tile-label">{label}</div>
    </div>
  );
}

function ZoneBar({ zone }: { zone: PowerZone }) {
  return (
    <div className="zonebar" aria-hidden>
      {ZONES.map((z) => <div key={z} className={z === zone ? "seg active" : "seg"} style={{ background: ZONE_COLORS[z] }} />)}
    </div>
  );
}

function PowerChart({ samples, ftp }: { samples: Sample[]; ftp: number }) {
  const W = 600, H = 150, N = 300;
  const data = samples.slice(-N);
  const maxP = Math.max(ftp * 1.5, ...data.map((s) => Math.max(s.power, s.target ?? 0))) * 1.05;
  const y = (w: number) => H - (Math.min(w, maxP) / maxP) * H;
  const x = (i: number) => W - (data.length - 1 - i) * (W / (N - 1));
  const line = (pick: (s: Sample) => number | null) =>
    data.map((s, i) => { const v = pick(s); return v === null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`; }).filter(Boolean).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="chart" role="img" aria-label="Leistung der letzten 5 Minuten">
      {powerZoneRanges(ftp).map((z) => {
        const top = y(z.to ?? maxP), bottom = y(z.from);
        return bottom > top ? <rect key={z.zone} x={0} y={top} width={W} height={bottom - top} fill={ZONE_COLORS[z.zone]} opacity={0.1} /> : null;
      })}
      <line x1={0} x2={W} y1={y(ftp)} y2={y(ftp)} stroke="#fff" strokeOpacity={0.35} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
      {data.length > 1 && <polyline points={line((s) => s.target)} fill="none" stroke="#fff" strokeOpacity={0.55} strokeWidth={2} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />}
      {data.length > 1 && <polyline points={line((s) => s.power)} fill="none" stroke="var(--zone)" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
      {data.length < 2 && <text x={W / 2} y={H / 2} textAnchor="middle" fill="#8b97b0" fontSize={14}>Starte die Fahrt mit der Leertaste</text>}
    </svg>
  );
}

function HrChart({ samples, maxHr }: { samples: Sample[]; maxHr: number }) {
  const W = 600, H = 70, N = 300;
  const data = samples.slice(-N);
  const lo = 60, hi = maxHr;
  const y = (v: number) => H - ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * H;
  const x = (i: number) => W - (data.length - 1 - i) * (W / (N - 1));
  const pts = data.map((s, i) => (s.hr > 0 ? `${x(i).toFixed(1)},${y(s.hr).toFixed(1)}` : null)).filter(Boolean).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="chart hr" role="img" aria-label="Herzfrequenz der letzten 5 Minuten">
      {pts && <polyline points={pts} fill="none" stroke="#ff6b8b" strokeWidth={2} vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}
