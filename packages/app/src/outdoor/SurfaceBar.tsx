import { SURFACE_CLASSES, SURFACE_INFO, type SurfaceClass } from "@rideapp/core";
import { fmtNum } from "../theme";

/** Untergrund-Anteile als Balken mit Legende (Prozent, optional km). */
export function SurfaceBar({ shares, distanceM, compact }: { shares: Record<SurfaceClass, number>; distanceM: number; compact?: boolean }) {
  const parts = SURFACE_CLASSES.filter((c) => shares[c] > 0.0005);
  return (
    <div className="energy surface" aria-label="Untergrund-Anteile">
      <div className="energy-bar">
        {parts.map((c) => <i key={c} style={{ flex: shares[c], background: SURFACE_INFO[c].color }} title={`${SURFACE_INFO[c].label}: ${Math.round(shares[c] * 100)} %`} />)}
      </div>
      <div className="legend">
        {parts.map((c) => (
          <span key={c}><i className="sw" style={{ background: SURFACE_INFO[c].color }} />{SURFACE_INFO[c].label} <b>{fmtNum(shares[c] * 100, shares[c] < 0.1 ? 1 : 0)} %</b>
            {!compact && <small className="muted"> · {fmtNum((shares[c] * distanceM) / 1000, 1)} km</small>}</span>
        ))}
      </div>
    </div>
  );
}
