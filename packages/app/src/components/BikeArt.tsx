import { memo, useId } from "react";
import { bikeLook, newBike, type Bike, type BikeLook, type BikeType, type FrameShape } from "@rideapp/core";

type P = readonly [number, number];
interface Geo { st: P; ht: P; hb: P }

const R = 32;
const RA: P = [42, 84];
const FA: P = [158, 84];
const BB: P = [92, 88];
const GEO: Record<FrameShape, Geo> = {
  compact: { st: [82, 41], ht: [140, 38], hb: [144, 57] },
  classic: { st: [80, 38], ht: [140, 38], hb: [143, 58] },
  aero: { st: [83, 43], ht: [141, 41], hb: [145, 59] },
  tt: { st: [85, 44], ht: [142, 50], hb: [145, 63] },
  sloping: { st: [84, 50], ht: [140, 36], hb: [145, 58] },
  step: { st: [80, 40], ht: [138, 34], hb: [143, 56] },
};

const add = (a: P, b: P, k = 1): P => [a[0] + b[0] * k, a[1] + b[1] * k];
const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]];
const unit = (v: P): P => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
const lerp = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const pt = (p: P) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
const SPOKES = Array.from({ length: 16 }, (_, i) => (i / 16) * Math.PI * 2);

function Wheel({ c, look, disc }: { c: P; look: BikeLook; disc: boolean }) {
  const tyreR = R - look.tyre / 2;
  const rimW = Math.max(2, look.rim * R);
  const rimR = R - look.tyre - rimW / 2;
  const deep = look.rim > 0.2;
  return (
    <g>
      {disc ? (
        <circle cx={c[0]} cy={c[1]} r={R - look.tyre} fill="#2a2f3a" />
      ) : (
        <g stroke="#9aa3b5" strokeWidth={0.6} opacity={0.85}>
          {SPOKES.map((a) => <line key={a} x1={c[0]} y1={c[1]} x2={c[0] + Math.cos(a) * (rimR - rimW / 2)} y2={c[1] + Math.sin(a) * (rimR - rimW / 2)} />)}
        </g>
      )}
      <circle cx={c[0]} cy={c[1]} r={rimR} fill="none" stroke={deep || disc ? "#1b1f27" : "#aeb6c6"} strokeWidth={rimW} />
      {(deep || disc) && <circle cx={c[0]} cy={c[1]} r={rimR} fill="none" stroke={look.accent} strokeWidth={0.9} strokeDasharray="10 18" opacity={0.9} />}
      <circle cx={c[0]} cy={c[1]} r={tyreR} fill="none" stroke="#14171e" strokeWidth={look.tyre} />
      {look.tyre > 4 && <circle cx={c[0]} cy={c[1]} r={R - 0.4} fill="none" stroke="#2c313c" strokeWidth={0.9} strokeDasharray="1.4 1.6" />}
      <circle cx={c[0]} cy={c[1]} r={2.6} fill="#c8d0e0" />
    </g>
  );
}

function Bar({ bp, look }: { bp: P; look: BikeLook }) {
  const s = { stroke: "#1c2230", strokeWidth: 2.6, fill: "none", strokeLinecap: "round" as const };
  const ext = look.clipOns && <g>
    <path d={`M${pt(add(bp, [0, -2]))} l17 -1.5`} {...s} strokeWidth={2.2} />
    <rect x={bp[0] + 1} y={bp[1] - 6} width={8} height={2.4} rx={1.2} fill="#2c313c" />
  </g>;
  switch (look.bar) {
    case "aero":
      return <g>{ext}<path d={`M${pt(bp)} l6 1 q4 1 4 6`} {...s} /></g>;
    case "flat":
      return <g><path d={`M${pt(bp)} l4 0`} {...s} /><rect x={bp[0] + 1} y={bp[1] - 2} width={7} height={4} rx={2} fill="#2c313c" /></g>;
    case "riser":
      return <g><path d={`M${pt(bp)} q6 -2 3 -9`} {...s} /><rect x={bp[0]} y={bp[1] - 11} width={6} height={4} rx={2} fill="#2c313c" /></g>;
    case "flare":
      return <g>{ext}<path d={`M${pt(bp)} l5 0 c9 0 11 16 1 16 l-6 1`} {...s} /><path d={`M${pt(add(bp, [5, 0]))} l3 -3`} {...s} strokeWidth={3.2} /></g>;
    default:
      return <g>{ext}<path d={`M${pt(bp)} l5 0 c8 0 8 14 0 14 l-5 0`} {...s} /><path d={`M${pt(add(bp, [5, 0]))} l3 -3`} {...s} strokeWidth={3.2} /></g>;
  }
}

/** Seitenansicht eines Rads (nach rechts fahrend) – Typ, Laufraeder, Reifen, Lenker und Rahmenfarbe sichtbar. */
export const BikeSvg = memo(function BikeSvg({ look, width = 160, title, className }: { look: BikeLook; width?: number; title?: string; className?: string }) {
  const g = GEO[look.frameShape];
  const gid = `bk${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const paint = look.finish === "fade" ? `url(#${gid})` : look.frame;
  const tw = 3.2 * look.tube, sw = 2.1 * Math.max(0.8, look.tube * 0.8);
  const frame = { stroke: paint, fill: "none", strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  const seatDir = unit(sub(g.st, BB));
  const saddle = add(g.st, seatDir, look.frameShape === "sloping" ? 16 : 11);
  const headDir = unit(sub(g.ht, g.hb));
  const stemTop = add(g.ht, headDir, look.bar === "riser" ? 6 : 4);
  const bp = add(stemTop, [look.frameShape === "tt" ? 9 : 8, look.frameShape === "tt" ? 1 : 0]);
  const stayTop = lerp(g.st, BB, 0.08);
  const forkMid: P = [FA[0] - 1, (g.hb[1] + FA[1]) / 2];
  const crank: P = add(BB, [6, 8]);
  const dtA = lerp(BB, g.hb, 0.32), dtB = lerp(BB, g.hb, 0.7);
  return (
    <svg className={className} viewBox="0 0 200 122" width={width} height={(width * 122) / 200} role="img" aria-label={title ?? "Fahrrad"}>
      <title>{title ?? "Fahrrad"}</title>
      {look.finish === "fade" && (
        <defs>
          {/* userSpaceOnUse: waagrechte Rohre haben keine Hoehe – mit objectBoundingBox wuerden sie unsichtbar */}
          <linearGradient id={gid} gradientUnits="userSpaceOnUse" x1={RA[0]} y1={40} x2={FA[0]} y2={90}>
            <stop offset="0.15" stopColor={look.frame} /><stop offset="0.95" stopColor={look.accent} />
          </linearGradient>
        </defs>
      )}
      <ellipse cx={100} cy={117} rx={82} ry={3.2} fill="rgba(0,0,0,0.28)" />
      {look.fenders && <g stroke="#3a4152" strokeWidth={2.2} fill="none" strokeLinecap="round">
        <path d={`M${pt(add(RA, [-R - 2, 6]))} A${R + 3} ${R + 3} 0 0 1 ${pt(add(RA, [R * 0.6, -R * 0.85]))}`} />
        <path d={`M${pt(add(FA, [-R * 0.7, -R * 0.78]))} A${R + 3} ${R + 3} 0 0 1 ${pt(add(FA, [R + 2, 8]))}`} />
      </g>}
      <Wheel c={RA} look={look} disc={look.discRear} />
      <Wheel c={FA} look={look} disc={false} />
      {look.rack && <g stroke="#3a4152" strokeWidth={1.8} fill="none" strokeLinecap="round">
        <path d={`M${pt(add(RA, [-24, -42]))} L${pt(add(g.st, [-4, 6]))} M${pt(add(RA, [-10, -42]))} L${pt(RA)} M${pt(add(RA, [-22, -42]))} L${pt(add(RA, [-4, 0]))}`} />
        <rect x={RA[0] - 26} y={RA[1] - 52} width={24} height={10} rx={2.5} fill={look.accent} stroke="none" opacity={0.85} />
      </g>}
      {/* Kettenstrebe, Sitzstrebe */}
      <path d={`M${pt(BB)} L${pt(RA)} L${pt(stayTop)}`} {...frame} strokeWidth={sw} />
      {/* Hauptrahmen */}
      {look.frameShape === "step"
        ? <path d={`M${pt(BB)} L${pt(g.hb)} M${pt(lerp(g.hb, g.ht, 0.45))} Q 104 62 ${pt(lerp(BB, g.st, 0.42))} M${pt(BB)} L${pt(g.st)} M${pt(g.hb)} L${pt(g.ht)}`} {...frame} strokeWidth={tw} />
        : <path d={`M${pt(g.st)} L${pt(g.ht)} L${pt(g.hb)} L${pt(BB)} Z`} {...frame} strokeWidth={tw} />}
      {look.frameShape !== "step" && <path d={`M${pt(BB)} L${pt(g.st)}`} {...frame} strokeWidth={tw * 0.95} />}
      {/* Streifen: Band auf Oberrohr und Sitzrohr in der Akzentfarbe */}
      {look.finish === "stripes" && look.frameShape !== "step" && (
        <g stroke={look.accent} strokeLinecap="round" strokeWidth={Math.max(0.9, tw * 0.42)}>
          <path d={`M${pt(lerp(g.st, g.ht, 0.18))} L${pt(lerp(g.st, g.ht, 0.82))}`} />
          <path d={`M${pt(lerp(BB, g.st, 0.45))} L${pt(lerp(BB, g.st, 0.7))}`} />
          <path d={`M${pt(lerp(g.hb, g.ht, 0.2))} L${pt(lerp(g.hb, g.ht, 0.8))}`} />
        </g>
      )}
      {/* Schriftzug auf dem Unterrohr */}
      <path d={`M${pt(dtA)} L${pt(dtB)}`} stroke={look.accent} strokeWidth={Math.max(0.9, tw * 0.32)} strokeLinecap="round" opacity={0.9} />
      {look.lugs && [g.st, g.ht, g.hb, BB].map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={tw * 1.05} fill="#d7dbe3" />)}
      {/* Gabel */}
      {look.suspension
        ? <g><path d={`M${pt(g.hb)} L${pt(lerp(g.hb, FA, 0.45))}`} stroke="#2c313c" strokeWidth={5} strokeLinecap="round" /><path d={`M${pt(lerp(g.hb, FA, 0.4))} L${pt(FA)}`} stroke="#c8d0e0" strokeWidth={3} strokeLinecap="round" /></g>
        : <path d={`M${pt(g.hb)} Q ${pt(forkMid)} ${pt(FA)}`} {...frame} strokeWidth={tw * 0.8} />}
      {/* Sattelstuetze, Sattel, Vorbau, Lenker */}
      <path d={`M${pt(g.st)} L${pt(saddle)}`} stroke="#9aa3b5" strokeWidth={2} />
      <path d={`M${pt(add(saddle, [-8, 0]))} q 8 -3.5 15 0 q -7 2.4 -15 0 Z`} fill="#1c2230" stroke="#1c2230" strokeWidth={1.6} strokeLinejoin="round" />
      <path d={`M${pt(g.ht)} L${pt(stemTop)} L${pt(bp)}`} stroke="#2c313c" strokeWidth={2.6} fill="none" strokeLinecap="round" />
      <Bar bp={bp} look={look} />
      {/* Antrieb */}
      <circle cx={BB[0]} cy={BB[1]} r={9} fill="none" stroke="#aeb6c6" strokeWidth={1.8} />
      <path d={`M${pt(add(BB, [0, -9]))} L${pt(add(RA, [0, -4]))} M${pt(add(BB, [0, 9]))} L${pt(add(RA, [0, 4]))}`} stroke="#6b7385" strokeWidth={0.9} />
      <path d={`M${pt(BB)} L${pt(crank)}`} stroke="#c8d0e0" strokeWidth={2.4} strokeLinecap="round" />
      <rect x={crank[0] - 3.5} y={crank[1] - 1} width={7} height={2.2} rx={1} fill="#1c2230" />
    </svg>
  );
});

/** Rad aus der Garage */
export function BikeArt({ bike, width, title, className }: { bike: Bike; width?: number; title?: string; className?: string }) {
  return <BikeSvg look={bikeLook(bike)} width={width} title={title ?? bike.name} className={className} />;
}

/** Vorlage eines Radtyps (z. B. fuer Freischaltungen) */
export function BikeTypeArt({ type, width, title, className }: { type: BikeType; width?: number; title?: string; className?: string }) {
  return <BikeSvg look={bikeLook(newBike(type, "preview"))} width={width} title={title} className={className} />;
}
