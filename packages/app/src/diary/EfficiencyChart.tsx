import { useMemo } from "react";
import { CartesianGrid, ComposedChart, Line, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from "recharts";
import { efficiencyTrend, type RideRecord } from "@rideapp/core";
import { axisProps, gridProps } from "../components/chartTheme";
import { InfoLink } from "../knowledge/InfoLink";
import { fmtNum } from "../theme";

const day = (t: number) => new Date(t).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" });
/** Mittel aus bis zu fuenf Nachbarfahrten */
const smooth = (v: number[], i: number) => { const l = v.slice(Math.max(0, i - 2), i + 3); return l.reduce((a, b) => a + b, 0) / l.length; };

/** Effizienz (Watt je Herzschlag pro Minute) ruhiger Indoor-Fahrten: Wird die Grundlage besser? */
export function EfficiencyChart({ rides, onOpenRide }: { rides: RideRecord[]; onOpenRide: (id: string) => void }) {
  const t = useMemo(() => efficiencyTrend(rides), [rides]);
  const data = useMemo(() => { const v = t.points.map((p) => p.ef); return t.points.map((p, i) => ({ ...p, mean: smooth(v, i) })); }, [t]);
  if (data.length < 3) return null;
  const pct = t.pct;
  return (
    <section className="panel efficiency" aria-label="Effizienz">
      <div className="toolbar"><h3>Effizienz: Watt je Herzschlag <InfoLink topic="hr-drift" label="Effizienz" /></h3>
        {pct !== null && <span className={`chip ${pct >= 1.5 ? "ok" : ""}`}>{pct >= 1.5 ? "▲" : pct <= -1.5 ? "▼" : "≈"} {pct >= 0 ? "+" : "−"}{fmtNum(Math.abs(pct), 1)} % in 6 Monaten</span>}</div>
      <div className="chart-box" style={{ height: 200 }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="at" type="number" scale="time" domain={["dataMin", "dataMax"]} {...axisProps} tickFormatter={day} />
            <YAxis {...axisProps} width={44} domain={["auto", "auto"]} tickFormatter={(v: number) => fmtNum(v, 1)} />
            <Tooltip cursor={{ stroke: "#8d99b3" }} content={({ active, payload }) => { const p = active ? (payload?.[0]?.payload as (typeof data)[number] | undefined) : undefined; return p ? <div className="tip"><div className="tip-label">{new Date(p.at).toLocaleDateString("de-DE")}</div><div>{fmtNum(p.ef, 2)} W je Herzschlag</div><div className="muted">Verlauf {fmtNum(p.mean, 2)}</div></div> : null; }} />
            <Scatter dataKey="ef" name="Fahrt" fill="#3da5ff" fillOpacity={0.55} isAnimationActive={false} onClick={(p: { payload?: { rideId?: string } }) => { if (p.payload?.rideId) onOpenRide(p.payload.rideId); }} style={{ cursor: "pointer" }} />
            <Line dataKey="mean" name="Verlauf" stroke="#3da5ff" strokeWidth={2} dot={false} activeDot={false} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <p className="muted small">Jeder Punkt ist eine ruhige Indoor-Fahrt ab 30 Minuten mit Puls (Linie = Mittel benachbarter Fahrten). Steigt die Linie, leistest du bei gleichem Puls mehr – deine Grundlage wird besser. Ein Punkt öffnet die Fahrt.</p>
    </section>
  );
}
