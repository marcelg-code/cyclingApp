import { powerZone, stepPercent, workoutDuration, workoutSegments, type Segment, type Workout } from "@rideapp/core";
import { ZONE_COLORS, fmtDur } from "../theme";

const VW = 1000, VH = 100;

/** Workout als Blockprofil: Hoehe = % FTP, Farbe = Zone. Vergangenes abgedunkelt, aktueller Abschnitt markiert. */
export function WorkoutProfile({ workout, elapsed, ftp, height = 96 }: { workout: Workout; elapsed: number; ftp: number; height?: number }) {
  const segs = workoutSegments(workout);
  const total = workoutDuration(workout) || 1;
  const maxPct = Math.max(130, ...segs.map((s) => (s.step.type === "ramp" ? Math.max(s.step.fromPercent, s.step.toPercent) : s.step.percentFtp)));
  const x = (t: number) => (t / total) * VW;
  const y = (pct: number) => VH - (pct / maxPct) * VH;
  const progressX = x(Math.min(elapsed, total));

  return (
    <svg viewBox={`0 0 ${VW} ${VH}`} preserveAspectRatio="none" className="wprofile" style={{ height }} role="img" aria-label={`Workout-Profil ${workout.name}`}>
      {segs.map((s) => {
        const from = s.step.type === "ramp" ? s.step.fromPercent : s.step.percentFtp;
        const to = s.step.type === "ramp" ? s.step.toPercent : s.step.percentFtp;
        const x0 = x(s.startSec), x1 = x(s.startSec + s.step.durationSec);
        const z = powerZone(stepPercent(s.step), 100);
        const active = elapsed >= s.startSec && elapsed < s.startSec + s.step.durationSec;
        return (
          <polygon key={s.index}
            points={`${x0 + 0.6},${VH} ${x0 + 0.6},${y(from)} ${x1 - 0.6},${y(to)} ${x1 - 0.6},${VH}`}
            fill={ZONE_COLORS[z]} opacity={active ? 1 : 0.82}
            stroke={active ? "#fff" : "none"} strokeWidth={active ? 2 : 0} vectorEffect="non-scaling-stroke">
            <title>{`${s.step.label ?? "Abschnitt"} · Z${z} · ${Math.round(stepPercent(s.step))} % FTP (${Math.round((stepPercent(s.step) / 100) * ftp)} W) · ${fmtDur(s.step.durationSec)}`}</title>
          </polygon>
        );
      })}
      <line x1={0} x2={VW} y1={y(100)} y2={y(100)} stroke="#fff" strokeOpacity={0.3} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
      {elapsed > 0 && <rect x={0} y={0} width={progressX} height={VH} fill="#0c1220" opacity={0.55} />}
      <line x1={progressX} x2={progressX} y1={0} y2={VH} stroke="#fff" strokeWidth={2} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Die naechsten Abschnitte als Liste (Watt, Dauer, Zone). */
export function UpcomingSegments({ workout, elapsed, ftp, count = 4 }: { workout: Workout; elapsed: number; ftp: number; count?: number }) {
  const segs = workoutSegments(workout);
  const idx = segs.findIndex((s) => elapsed < s.startSec + s.step.durationSec);
  if (idx < 0) return <div className="muted">Workout beendet</div>;
  const list: Segment[] = segs.slice(idx, idx + count);
  return (
    <ol className="upcoming">
      {list.map((s, i) => {
        const pct = stepPercent(s.step);
        const z = powerZone(pct, 100);
        const watts = s.step.type === "ramp"
          ? `${Math.round((s.step.fromPercent / 100) * ftp)}→${Math.round((s.step.toPercent / 100) * ftp)} W`
          : `${Math.round((pct / 100) * ftp)} W`;
        const dur = i === 0 ? s.startSec + s.step.durationSec - elapsed : s.step.durationSec;
        return (
          <li key={s.index} className={i === 0 ? "now" : ""} style={{ ["--zone" as string]: ZONE_COLORS[z] }}>
            <span className="zchip">Z{z}</span>
            <span className="up-label">{s.step.label ?? "Abschnitt"}<small>{i === 0 ? "jetzt" : `in ${fmtDur(s.startSec - elapsed)}`}</small></span>
            <b>{watts}</b>
            <span className="muted">{i === 0 ? `noch ${fmtDur(dur)}` : fmtDur(dur)}</span>
            {s.step.cadence && <span className="muted">{s.step.cadence} rpm</span>}
          </li>
        );
      })}
    </ol>
  );
}
