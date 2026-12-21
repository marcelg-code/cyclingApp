import { powerZone, type Climb, type CourseResult, type TrackPoint } from "@rideapp/core";
import { ZONE_COLORS, ZONE_NAMES } from "../theme";

interface Props { points: TrackPoint[]; result: CourseResult; ftp: number; climbs: Climb[]; windFromDeg: number; windKmh: number }

/**
 * Streckenverlauf als SVG (ohne Kartenkacheln – keine Netzanfragen). Farbe = geschaetzte Leistungszone (30 s Mittel).
 */
export function RouteMap({ points, result, ftp, climbs, windFromDeg, windKmh }: Props) {
  const W = 560, H = 380, PAD = 18;
  const lat0 = points.reduce((a, p) => a + p.lat, 0) / points.length;
  const kx = Math.cos((lat0 * Math.PI) / 180);
  const xs = points.map((p) => p.lon * kx), ys = points.map((p) => p.lat);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const scale = Math.min((W - 2 * PAD) / (maxX - minX || 1), (H - 2 * PAD) / (maxY - minY || 1));
  const ox = (W - (maxX - minX) * scale) / 2, oy = (H - (maxY - minY) * scale) / 2;
  const px = (lon: number) => ox + (lon * kx - minX) * scale;
  const py = (lat: number) => H - (oy + (lat - minY) * scale);

  // Punkte entlang der Distanz den Ergebnis-Samples zuordnen
  const cum = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!;
    cum.push(cum[i - 1]! + Math.hypot((b.lat - a.lat) * 111_195, (b.lon - a.lon) * 111_195 * kx));
  }
  const total = cum[cum.length - 1] || 1;
  const rTotal = result.dist[result.dist.length - 1] || 1;
  let j = 0;
  const p30: number[] = [];
  { let s = 0; for (let i = 0; i < result.power.length; i++) { s += result.power[i]!; if (i >= 30) s -= result.power[i - 30]!; p30.push(s / Math.min(i + 1, 30)); } }
  const powerAtDist = (d: number) => {
    const target = (d / total) * rTotal;
    while (j < result.dist.length - 1 && result.dist[j + 1]! < target) j++;
    return p30[j] ?? 0;
  };

  // Segmente gleicher Zone zusammenfassen
  const segs: { zone: number; pts: string[] }[] = [];
  const stepPts = Math.max(1, Math.floor(points.length / 1500));
  for (let i = 0; i < points.length; i += stepPts) {
    const p = points[i]!;
    const z = powerZone(powerAtDist(cum[i]!), ftp);
    const xy = `${px(p.lon).toFixed(1)},${py(p.lat).toFixed(1)}`;
    const last = segs[segs.length - 1];
    if (!last || last.zone !== z) { if (last) last.pts.push(xy); segs.push({ zone: z, pts: [xy] }); }
    else last.pts.push(xy);
  }
  const start = points[0]!, end = points[points.length - 1]!;
  const ptAtDist = (d: number) => { const i = cum.findIndex((c) => c >= (d / rTotal) * total); return points[i < 0 ? points.length - 1 : i]!; };

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="route-map" role="img" aria-label="Streckenverlauf, gefärbt nach geschätzter Leistungszone">
      <rect width={W} height={H} rx={12} fill="#0f1729" />
      {segs.map((s, i) => (
        <polyline key={i} points={s.pts.join(" ")} fill="none" stroke={ZONE_COLORS[s.zone as 1]} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round">
          <title>{`Z${s.zone} ${ZONE_NAMES[s.zone as 1]}`}</title>
        </polyline>
      ))}
      {climbs.map((c, i) => {
        const top = ptAtDist(c.endDist);
        return (
          <g key={i} transform={`translate(${px(top.lon)},${py(top.lat)})`}>
            <circle r={9} fill="#0f1729" stroke="#eef2fb" strokeWidth={1.5} />
            <text textAnchor="middle" dy={4} fontSize={10} fill="#eef2fb" fontWeight={700}>{i + 1}</text>
            <title>{`Anstieg ${i + 1}: ${(c.lengthM / 1000).toFixed(1)} km, ${Math.round(c.gainM)} Hm`}</title>
          </g>
        );
      })}
      <circle cx={px(start.lon)} cy={py(start.lat)} r={6} fill="#33d17a" stroke="#0f1729" strokeWidth={2}><title>Start</title></circle>
      <rect x={px(end.lon) - 5} y={py(end.lat) - 5} width={10} height={10} fill="#eef2fb" stroke="#0f1729" strokeWidth={2}><title>Ziel</title></rect>
      {windKmh > 0 && (
        <g transform={`translate(${W - 46},46)`}>
          <circle r={30} fill="#141c2e" stroke="#26324d" />
          {/* Pfeil zeigt, wohin der Wind weht */}
          <g transform={`rotate(${windFromDeg + 180})`}>
            <line x1={0} y1={18} x2={0} y2={-14} stroke="#7cc8ff" strokeWidth={3} />
            <path d="M0 -22 L7 -10 L-7 -10 Z" fill="#7cc8ff" />
          </g>
          <text y={44} textAnchor="middle" fontSize={11} fill="#8d99b3">{Math.round(windKmh)} km/h</text>
          <text y={-34} textAnchor="middle" fontSize={10} fill="#8d99b3">N</text>
        </g>
      )}
    </svg>
  );
}
