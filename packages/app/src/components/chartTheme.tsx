import type { ReactNode } from "react";

/** Gemeinsame Recharts-Einstellungen fuer das dunkle Theme: zurueckhaltende Achsen und Raster. */
export const axisProps = {
  stroke: "#26324d",
  tick: { fill: "#8d99b3", fontSize: 12 },
  tickLine: false,
} as const;
export const gridProps = { stroke: "#26324d", strokeDasharray: "0", vertical: false } as const;

interface TipProps { active?: boolean; label?: ReactNode; payload?: { name?: string; value?: number; color?: string; dataKey?: string | number }[] }

/** Tooltip-Inhalt: Label oben, dann Werte mit Farbmarke. Text in Textfarbe, nicht Serienfarbe. */
export function ChartTip({ active, label, payload, fmt }: TipProps & { fmt: (v: number, key?: string | number) => string }) {
  if (!active || !payload?.length) return null;
  const rows = payload.filter((p) => p.value !== undefined && p.value !== null && p.value !== 0);
  return (
    <div className="tip">
      <div className="tip-label">{label}</div>
      {rows.map((p) => (
        <div key={String(p.dataKey)} className="tip-row">
          <i style={{ background: p.color }} /><span>{p.name}</span><b>{fmt(p.value!, p.dataKey)}</b>
        </div>
      ))}
    </div>
  );
}
