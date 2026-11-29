import { useEffect } from "react";
import { flattenSteps, hrZone, powerZone, powerZoneRanges, wattsPerKg, type PowerZone, type UserProfile, type Workout } from "@rideapp/core";
import { HR_COLORS, ZONE_COLORS, ZONE_NAMES, fmtTime } from "./theme";
import { stepPercent, type Ride, type Sample } from "./useRide";

const STEP = 10;

interface Props { ride: Ride; profile: UserProfile; workout: Workout; workouts: Workout[]; onSelect: (id: string) => void }

export function RideScreen({ ride, profile, workout, workouts, onSelect }: Props) {
  const { ftp, live, running, elapsed, stats, target, power3s, isFree, total, current, finished } = ride;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === "SELECT" || (e.target as HTMLElement).tagName === "INPUT") return;
      if (e.code === "Space") { e.preventDefault(); ride.toggle(); }
      if (e.key === "ArrowUp") { e.preventDefault(); void ride.adjust(STEP); }
      if (e.key === "ArrowDown") { e.preventDefault(); void ride.adjust(-STEP); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ride]);

  const zone = powerZone(power3s, ftp);
  const color = ZONE_COLORS[zone];
  const wkg = wattsPerKg(power3s, profile.weightKg);
  const hrMax = profile.maxHr ?? 190;
  const hrColor = live.hr > 0 ? HR_COLORS[hrZone(live.hr, hrMax) - 1] : undefined;
  const shownTarget = target ?? live.targetPower ?? null;
  const diff = shownTarget !== null ? Math.round(power3s - shownTarget) : null;

  return (
    <div className="ride" style={{ ["--zone" as string]: color }}>
      <section className="hud">
        <div className="tile power">
          <div className="tile-value">{Math.round(power3s)}<span className="unit">W</span></div>
          <div className="tile-label">Leistung (3 s) · Zone {zone} {ZONE_NAMES[zone]}</div>
          <div className="tile-sub">
            {wkg.toFixed(2)} W/kg
            {shownTarget !== null && (
              <span className={`target ${diff !== null && Math.abs(diff) > 10 ? "off" : "on"}`}>
                Ziel {shownTarget} W{diff !== null && ` (${diff > 0 ? "+" : ""}${diff})`}
              </span>
            )}
          </div>
          <ZoneBar zone={zone} />
        </div>
        <Tile value={live.hr > 0 ? String(Math.round(live.hr)) : "–"} unit="bpm" label={live.hasHr ? "Herzfrequenz" : "Herzfrequenz (kein Sensor)"} color={hrColor} />
        <Tile value={String(Math.round(live.cadence))} unit="rpm" label="Trittfrequenz" />
        <Tile value={live.speed.toFixed(1)} unit="km/h" label="Geschwindigkeit" />
        <Tile value={fmtTime(elapsed)} label={isFree ? "Fahrzeit" : `von ${fmtTime(total)}`} />
      </section>

      <section className="panel chart-panel">
        <PowerChart samples={ride.samples} ftp={ftp} />
      </section>

      <section className="panel workout-panel">
        <div className="workout-head">
          <strong>{workout.name}</strong>
          <span className="muted">
            {finished ? "Workout beendet" : isFree ? "Zielwatt mit ↑ ↓ steuern"
              : current ? `${current.step.label ?? "Intervall"}: ${Math.round(stepPercent(current.step))} % FTP, noch ${fmtTime(current.remaining)}${current.next ? ` · danach ${Math.round(stepPercent(current.next))} %` : ""}`
              : "Bereit"}
          </span>
        </div>
        {!isFree && <WorkoutBar workout={workout} elapsed={elapsed} total={total} />}
      </section>

      <section className="stats">
        <Stat label="Ø Leistung" value={`${Math.round(stats.avgPower)} W`} />
        <Stat label="Normalized Power" value={`${Math.round(stats.np)} W`} />
        <Stat label="Arbeit" value={`${Math.round(stats.kj)} kJ`} />
        <Stat label="Distanz" value={`${stats.km.toFixed(1)} km`} />
        <Stat label="Ø Herzfrequenz" value={stats.avgHr ? `${Math.round(stats.avgHr)} bpm` : "–"} />
        <Stat label="Max. Leistung" value={`${Math.round(stats.maxPower)} W`} />
      </section>

      <footer className="controls">
        <button className="btn primary" onClick={ride.toggle} disabled={finished || !live.hasTrainer}>
          {running ? "Pause" : elapsed > 0 ? "Fortsetzen" : "Fahrt starten"}
        </button>
        <button className="btn" onClick={ride.reset} disabled={elapsed === 0}>Fahrt beenden</button>
        <span className="spacer" />
        <button className="btn" onClick={() => ride.adjust(-STEP)} disabled={!live.hasTrainer}>− {STEP} W</button>
        <button className="btn" onClick={() => ride.adjust(STEP)} disabled={!live.hasTrainer}>+ {STEP} W</button>
        {!isFree && ride.offset !== 0 && <span className="muted">Anpassung {ride.offset > 0 ? "+" : ""}{ride.offset} W</span>}
        <select value={workout.id} onChange={(e) => onSelect(e.target.value)} disabled={elapsed > 0} aria-label="Workout wählen">
          {workouts.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
      </footer>
      {!live.hasTrainer && <p className="hint">Kein Trainer verbunden. Verbinde den KICKR oder den simulierten Trainer unter „Geräte".</p>}
    </div>
  );
}

function Tile({ value, unit, label, color }: { value: string; unit?: string; label: string; color?: string }) {
  return (
    <div className="tile" style={color ? { ["--zone" as string]: color } : undefined}>
      <div className="tile-value">{value}{unit && <span className="unit">{unit}</span>}</div>
      <div className="tile-label">{label}</div>
    </div>
  );
}

const Stat = ({ label, value }: { label: string; value: string }) => (
  <div className="stat"><div className="stat-value">{value}</div><div className="tile-label">{label}</div></div>
);

function ZoneBar({ zone }: { zone: PowerZone }) {
  return (
    <div className="zonebar" aria-hidden>
      {([1, 2, 3, 4, 5, 6, 7] as PowerZone[]).map((z) => (
        <div key={z} className={z === zone ? "seg active" : "seg"} style={{ background: ZONE_COLORS[z] }} />
      ))}
    </div>
  );
}

function WorkoutBar({ workout, elapsed, total }: { workout: Workout; elapsed: number; total: number }) {
  const steps = flattenSteps(workout.steps);
  return (
    <div className="wbar">
      {steps.map((s, i) => {
        const pct = stepPercent(s);
        return <div key={i} className="wblock" style={{ flex: s.durationSec, height: `${Math.min(100, pct / 1.3)}%`, background: ZONE_COLORS[powerZone(pct, 100)], opacity: elapsed > 0 ? 0.95 : 0.8 }} />;
      })}
      <div className="wprog" style={{ left: `${total ? (elapsed / total) * 100 : 0}%` }} />
    </div>
  );
}

function PowerChart({ samples, ftp }: { samples: Sample[]; ftp: number }) {
  const W = 600, H = 170, N = 300;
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
        return bottom > top ? <rect key={z.zone} x={0} y={top} width={W} height={bottom - top} fill={ZONE_COLORS[z.zone]} opacity={0.11} /> : null;
      })}
      <line x1={0} x2={W} y1={y(ftp)} y2={y(ftp)} stroke="#fff" strokeOpacity={0.35} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
      {data.length > 1 && <polyline points={line((s) => s.target)} fill="none" stroke="#fff" strokeOpacity={0.55} strokeWidth={2} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />}
      {data.length > 1 && <polyline points={line((s) => s.power)} fill="none" stroke="var(--zone)" strokeWidth={3} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
      {data.length < 2 && <text x={W / 2} y={H / 2} textAnchor="middle" fill="#8b97b0" fontSize={14}>Starte die Fahrt mit der Leertaste</text>}
    </svg>
  );
}
