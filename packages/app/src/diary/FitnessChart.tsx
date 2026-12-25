import { useMemo, useState } from "react";
import { Area, CartesianGrid, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { FORM_LABELS, formState, pmcSeries, type RideRecord, fmtForm, fmtPmc } from "@rideapp/core";
import { Kpi, Segmented } from "../components/ui";
import { ChartTip, axisProps, gridProps } from "../components/chartTheme";
import { fmtNum } from "../theme";
import { InfoLink } from "../knowledge/InfoLink";

type Span = "42" | "90" | "180" | "365";
const SPANS: { id: Span; label: string }[] = [{ id: "42", label: "6 Wochen" }, { id: "90", label: "3 Monate" }, { id: "180", label: "6 Monate" }, { id: "365", label: "1 Jahr" }];

/** Performance Management Chart: Fitness (CTL), Ermuedung (ATL), Form (TSB) ueber die Zeit. */
export function FitnessChart({ rides }: { rides: RideRecord[] }) {
  const [span, setSpan] = useState<Span>("90");
  const data = useMemo(() => pmcSeries(rides, Number(span)).map((p) => ({
    label: new Date(p.day).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }),
    ctl: Math.round(p.ctl * 10) / 10, atl: Math.round(p.atl * 10) / 10, tsb: Math.round(p.tsb * 10) / 10,
  })), [rides, span]);
  const today = data[data.length - 1];
  if (!today) return null;
  const st = formState(today.tsb);
  return (
    <section className="panel fitness">
      <div className="toolbar">
        <h3>Fitness & Form <InfoLink topic="tsb" label="Fitness & Form" /></h3>
        <Segmented label="Zeitraum Fitness" value={span} options={SPANS} onChange={setSpan} />
      </div>
      <div className="kpis">
        <Kpi label="Fitness (CTL)" value={fmtPmc(today.ctl)} sub="TSS/Tag, 42-Tage-Mittel" info="ctl" />
        <Kpi label="Ermüdung (ATL)" value={fmtPmc(today.atl)} sub="TSS/Tag, 7-Tage-Mittel" info="atl" />
        <Kpi label="Form (TSB)" value={fmtForm(today.tsb)} sub={FORM_LABELS[st]} info="tsb" />
      </div>
      <div className="chart-box" style={{ height: 260 }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="label" {...axisProps} interval={Math.max(0, Math.floor(data.length / 9))} />
            <YAxis {...axisProps} width={44} />
            <Tooltip content={<ChartTip fmt={(v) => fmtNum(v, 1)} />} cursor={{ stroke: "#8d99b3" }} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <ReferenceLine y={0} stroke="#8d99b3" strokeOpacity={0.5} />
            <Area dataKey="tsb" name="Form (TSB)" stroke="#33d17a" fill="#33d17a" fillOpacity={0.15} strokeWidth={1.5} isAnimationActive={false} />
            <Line dataKey="ctl" name="Fitness (CTL)" stroke="#3da5ff" strokeWidth={2} dot={false} isAnimationActive={false} />
            <Line dataKey="atl" name="Ermüdung (ATL)" stroke="#ff8519" strokeWidth={2} dot={false} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <p className="muted small">Fitness steigt langsam mit regelmäßigem Training, Ermüdung reagiert schnell. Form = Fitness − Ermüdung (Vortag):
        zwischen −10 und −30 trainierst du produktiv, darunter droht Übertraining; +5 bis +25 bist du frisch für Tests und Wettkämpfe (Bereiche nach Joe Friel, wie bei TrainingPeaks und intervals.icu).</p>
    </section>
  );
}
