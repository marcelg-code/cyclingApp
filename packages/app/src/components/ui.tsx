import { CATEGORY_LABELS, type RideCategory } from "@rideapp/core";
import type { ReactNode } from "react";
import { CATEGORY_COLORS, HR_COLORS, HR_ZONE_NAMES, ZONES, ZONE_COLORS, ZONE_NAMES, fmtDur } from "../theme";
import { InfoLink } from "../knowledge/InfoLink";

export function CategoryBadge({ category, title }: { category: RideCategory; title?: string }) {
  return (
    <span className="cat" title={title} style={{ ["--cat" as string]: CATEGORY_COLORS[category] }}>
      <i />{CATEGORY_LABELS[category]}
    </span>
  );
}

/** Kennzahl-Kachel; `info` = Thema im Bereich „Wissen“ (zeigt ein ⓘ neben der Bezeichnung). */
export function Kpi({ label, value, unit, sub, info }: { label: string; value: ReactNode; unit?: string; sub?: ReactNode; info?: string }) {
  return (
    <div className="kpi">
      <div className="kpi-value">{value}{unit && <span className="unit">{unit}</span>}</div>
      <div className="kpi-label">{label}{info && <InfoLink topic={info} label={label} />}</div>
      {sub && <div className="kpi-sub">{sub}</div>}
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} role="radio" aria-checked={value === o.id} className={value === o.id ? "on" : ""} onClick={() => onChange(o.id)}>{o.label}</button>
      ))}
    </div>
  );
}

/** Kompakter gestapelter Balken der Zonenzeit (100 %), 2px Abstand zwischen Segmenten. */
export function ZoneMiniBar({ seconds, height = 8 }: { seconds: number[]; height?: number }) {
  const sum = seconds.reduce((a, b) => a + b, 0) || 1;
  return (
    <div className="zmini" style={{ height }} aria-hidden>
      {ZONES.map((z, i) => {
        const v = seconds[i] ?? 0;
        return v > 0 ? <i key={z} style={{ flex: v / sum, background: ZONE_COLORS[z] }} title={`Z${z} ${ZONE_NAMES[z]}: ${fmtDur(v)}`} /> : null;
      })}
    </div>
  );
}

/** Zeit pro Zone als Balken mit Zx-Label, Name, Dauer und Anteil. */
export function ZoneDistribution({ seconds, kind = "power" }: { seconds: number[]; kind?: "power" | "hr" }) {
  const sum = seconds.reduce((a, b) => a + b, 0);
  const max = Math.max(1, ...seconds);
  const rows = kind === "power"
    ? ZONES.map((z, i) => ({ key: z, chip: `Z${z}`, name: ZONE_NAMES[z], color: ZONE_COLORS[z], v: seconds[i] ?? 0 }))
    : HR_COLORS.map((c, i) => ({ key: i, chip: `Z${i + 1}`, name: HR_ZONE_NAMES[i]!, color: c, v: seconds[i] ?? 0 }));
  return (
    <div className="zdist">
      {rows.map((r) => (
        <div key={r.key} className="zdist-row" title={`${r.chip} ${r.name}: ${fmtDur(r.v)}`}>
          <span className="zchip" style={{ ["--zone" as string]: r.color }}>{r.chip}</span>
          <span className="zdist-name">{r.name}</span>
          <div className="zdist-track"><i style={{ width: `${(r.v / max) * 100}%`, background: r.color }} /></div>
          <span className="zdist-val">{fmtDur(r.v)}</span>
          <span className="zdist-pct">{sum ? Math.round((r.v / sum) * 100) : 0} %</span>
        </div>
      ))}
    </div>
  );
}

/** Bestaetigung inline statt confirm()-Dialog. */
export function ConfirmButton({ label, confirmLabel, onConfirm, className = "btn danger" }: { label: string; confirmLabel: string; onConfirm: () => void; className?: string }) {
  return (
    <details className="confirm-btn">
      <summary className="btn">{label}</summary>
      <div className="confirm-pop">
        <button className={className} onClick={(e) => { (e.currentTarget.closest("details") as HTMLDetailsElement).open = false; onConfirm(); }}>{confirmLabel}</button>
      </div>
    </details>
  );
}
