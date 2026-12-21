import { useEffect, useRef, useState } from "react";
import { nextKmMark, nextMilestone } from "@rideapp/core";
import { fmtNum } from "../theme";

interface Props {
  distanceKm: number;
  speedKmh: number;
  cadence: number;
  running: boolean;
  color: string;
}

const W = 800, H = 240;
const RIDER_X = 230, ROAD_Y = 196;
const PX_PER_M = 4; // Strasse und Schilder
const WHEEL_R = 23;

const reducedMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Interpoliert die 1-Hz-Distanz fluessig ueber requestAnimationFrame. */
function useSmoothDistance(distanceKm: number, speedKmh: number, cadence: number, running: boolean) {
  const base = useRef({ km: distanceKm, at: performance.now() });
  const crank = useRef(0);
  const [, setFrame] = useState(0);
  useEffect(() => { base.current = { km: distanceKm, at: performance.now() }; }, [distanceKm]);
  useEffect(() => {
    if (!running || reducedMotion()) return;
    let id = 0, last = performance.now();
    const loop = (now: number) => {
      crank.current = (crank.current + ((cadence / 60) * 360 * (now - last)) / 1000) % 360;
      last = now;
      setFrame((f) => (f + 1) % 1_000_000);
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, [running, cadence]);
  const ahead = running ? Math.min(1.2, (performance.now() - base.current.at) / 1000) : 0;
  return { km: base.current.km + (speedKmh / 3600) * ahead, crank: crank.current };
}

/** Wiederholt ein Element periodisch ueber die Breite und verschiebt es mit der Distanz (Parallax). */
function Strip({ offsetPx, period, children }: { offsetPx: number; period: number; children: (x: number) => JSX.Element }) {
  const shift = -(((offsetPx % period) + period) % period);
  const xs: number[] = [];
  for (let x = 0; x <= W + period; x += period) xs.push(x);
  return <g transform={`translate(${shift.toFixed(1)},0)`}>{xs.map((x) => <g key={x}>{children(x)}</g>)}</g>;
}

export function RideScene({ distanceKm, speedKmh, cadence, running, color }: Props) {
  const { km, crank } = useSmoothDistance(distanceKm, speedKmh, cadence, running);
  const m = km * 1000;
  const mark = nextKmMark(km);
  const goal = nextMilestone(km);

  // kurzer Jubel beim Passieren einer Kilometermarke
  const [cheer, setCheer] = useState<string | null>(null);
  const lastKm = useRef(Math.floor(distanceKm));
  useEffect(() => {
    const k = Math.floor(distanceKm);
    if (k > lastKm.current && k > 0) {
      setCheer(`km ${k} geschafft!`);
      const t = setTimeout(() => setCheer(null), 2500);
      lastKm.current = k;
      return () => clearTimeout(t);
    }
    lastKm.current = k;
  }, [distanceKm]);

  const wheelRot = ((m / (2 * Math.PI * 0.34)) * 360) % 360;
  const signX = RIDER_X + mark.remainingM * PX_PER_M;
  const goalX = RIDER_X + goal.remainingM * PX_PER_M;

  // Pedale und Beine
  const bb = { x: 0, y: -WHEEL_R + 2 };
  const crankLen = 9;
  const a = (crank * Math.PI) / 180;
  const pedal1 = { x: bb.x + Math.cos(a) * crankLen, y: bb.y + Math.sin(a) * crankLen };
  const pedal2 = { x: bb.x - Math.cos(a) * crankLen, y: bb.y - Math.sin(a) * crankLen };
  const hip = { x: -10, y: -60 };
  const knee = (p: { x: number; y: number }) => ({ x: (hip.x + p.x) / 2 + 9, y: (hip.y + p.y) / 2 - 4 });

  return (
    <div className="scene">
      <svg viewBox={`0 0 ${W} ${H}`} className="scene-svg" role="img"
        aria-label={`Noch ${Math.round(mark.remainingM)} Meter bis Kilometer ${mark.atKm}`}>
        <defs>
          <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#0b1630" />
            <stop offset="1" stopColor="#24365c" />
          </linearGradient>
          <linearGradient id="glow" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity="0.0" />
            <stop offset="1" stopColor={color} stopOpacity="0.22" />
          </linearGradient>
        </defs>
        <rect width={W} height={H} fill="url(#sky)" />
        <circle cx={520} cy={112} r={24} fill="#f6e7b0" opacity={0.8} />
        <rect width={W} height={H} fill="url(#glow)" />

        {/* ferne Berge */}
        <Strip offsetPx={m * 0.06} period={400}>
          {(x) => <path d={`M${x} 160 L${x + 70} 92 L${x + 120} 128 L${x + 200} 70 L${x + 290} 140 L${x + 340} 112 L${x + 400} 160 Z`} fill="#1a2a4a" />}
        </Strip>
        {/* Huegel */}
        <Strip offsetPx={m * 0.35} period={320}>
          {(x) => <path d={`M${x} 196 Q${x + 80} 140 ${x + 160} 178 T${x + 320} 196 Z`} fill="#16324a" />}
        </Strip>
        {/* Baeume */}
        <Strip offsetPx={m * PX_PER_M * 0.7} period={150}>
          {(x) => (
            <g transform={`translate(${x + 40},${ROAD_Y - 2})`}>
              <rect x={-2} y={-18} width={4} height={18} fill="#3b2f2a" />
              <path d="M0 -58 L16 -18 L-16 -18 Z" fill="#1f5a45" />
              <path d="M0 -70 L12 -38 L-12 -38 Z" fill="#257055" />
            </g>
          )}
        </Strip>

        {/* Strasse */}
        <rect x={0} y={ROAD_Y} width={W} height={H - ROAD_Y} fill="#1f2636" />
        <rect x={0} y={ROAD_Y} width={W} height={3} fill="#3a4560" />
        <Strip offsetPx={m * PX_PER_M} period={48}>
          {(x) => <rect x={x} y={ROAD_Y + 22} width={24} height={4} rx={2} fill="#c9cfdc" opacity={0.6} />}
        </Strip>

        {/* Meilenstein-Bogen */}
        {goalX < W + 60 && (
          <g transform={`translate(${goalX},${ROAD_Y})`}>
            <rect x={-3} y={-110} width={6} height={110} fill="#d8dde8" />
            <rect x={60} y={-110} width={6} height={110} fill="#d8dde8" opacity={0.5} />
            <rect x={-6} y={-126} width={78} height={22} rx={4} fill={color} />
            <text x={33} y={-110} textAnchor="middle" fontSize={11} fontWeight={700} fill="#07101f">{goal.name.slice(0, 14)}</text>
          </g>
        )}
        {/* Kilometerschild */}
        {signX < W + 40 && (
          <g transform={`translate(${signX},${ROAD_Y})`}>
            <rect x={-1.5} y={-46} width={3} height={46} fill="#cfd5e2" />
            <rect x={-18} y={-66} width={36} height={22} rx={4} fill="#f4f6fb" stroke="#1d2a44" strokeWidth={2} />
            <text x={0} y={-50} textAnchor="middle" fontSize={13} fontWeight={700} fill="#1d2a44">{mark.atKm}</text>
          </g>
        )}

        {/* Fahrer */}
        <g transform={`translate(${RIDER_X},${ROAD_Y})`}>
          <ellipse cx={0} cy={2} rx={56} ry={4} fill="#000" opacity={0.3} />
          {[-34, 34].map((wx) => (
            <g key={wx} transform={`translate(${wx},${-WHEEL_R}) rotate(${wheelRot})`}>
              <circle r={WHEEL_R} fill="none" stroke="#e8ecf5" strokeWidth={3} />
              {[0, 45, 90, 135].map((s) => <line key={s} x1={-WHEEL_R} x2={WHEEL_R} transform={`rotate(${s})`} stroke="#e8ecf5" strokeOpacity={0.35} strokeWidth={1} />)}
            </g>
          ))}
          {/* Rahmen */}
          <path d={`M-34 ${-WHEEL_R} L0 ${bb.y} L22 -52 L-14 -52 Z M0 ${bb.y} L-14 -52 M22 -52 L34 ${-WHEEL_R} M22 -52 L26 -60`} fill="none" stroke={color} strokeWidth={4} strokeLinejoin="round" strokeLinecap="round" />
          <rect x={-22} y={-58} width={16} height={4} rx={2} fill="#e8ecf5" />
          {/* hinteres Bein */}
          <polyline points={`${hip.x},${hip.y} ${knee(pedal2).x},${knee(pedal2).y} ${pedal2.x},${pedal2.y}`} fill="none" stroke="#9aa6c2" strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" />
          {/* Oberkoerper, Arm, Kopf */}
          <path d={`M${hip.x} ${hip.y} L16 -84`} stroke="#e8ecf5" strokeWidth={9} strokeLinecap="round" />
          <path d="M16 -84 L26 -62" stroke="#e8ecf5" strokeWidth={5} strokeLinecap="round" />
          <circle cx={24} cy={-95} r={8} fill="#e8ecf5" />
          <path d="M14 -98 Q24 -110 34 -97 Z" fill={color} />
          {/* vorderes Bein + Kurbel */}
          <polyline points={`${hip.x},${hip.y} ${knee(pedal1).x},${knee(pedal1).y} ${pedal1.x},${pedal1.y}`} fill="none" stroke="#e8ecf5" strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" />
          <line x1={pedal1.x} y1={pedal1.y} x2={pedal2.x} y2={pedal2.y} stroke="#cfd5e2" strokeWidth={2} />
        </g>
      </svg>

      <div className="scene-overlay">
        <div className="scene-main">
          <b>{fmtNum(Math.max(0, Math.round(mark.remainingM)))}</b> m <span>bis km {mark.atKm}</span>
        </div>
        <div className="scene-goal">
          <span>{goal.name}</span>
          <div className="scene-progress"><i style={{ width: `${Math.max(0, Math.min(1, goal.progress)) * 100}%`, background: color }} /></div>
          <span className="muted">noch {fmtNum(goal.remainingM / 1000, 1)} km</span>
        </div>
      </div>
      {cheer && <div className="scene-cheer" role="status">{cheer} 🎉</div>}
    </div>
  );
}
