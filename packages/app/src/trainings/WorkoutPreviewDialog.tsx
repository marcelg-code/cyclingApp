import { useEffect, useMemo, useRef } from "react";
import { COLLECTIONS, fuelPlanForWorkout, workoutAdvice, workoutInfo, workoutPreview, type FormContext, type FuelPrefs, type PowerZone, type PreviewPart, type Workout } from "@rideapp/core";
import { WorkoutProfile } from "../ride/WorkoutProfile";
import { ZONE_COLORS, ZONE_NAMES, ZONES, fmtDur, fmtHours, fmtNum } from "../theme";
import { InfoLink } from "../knowledge/InfoLink";
import { AdvicePanel } from "./Advice";

interface Props {
  workout: Workout;
  ftp: number;
  weightKg: number;
  fuelPrefs?: FuelPrefs;
  onClose: () => void;
  onRide: (id: string) => void;
  onEdit: (id: string) => void;
  chillies: React.ReactNode;
  /** Form heute: zeigt „Für dich heute“ (passt es, Wirkung, Auswirkung) */
  form?: FormContext;
}

const pctText = (p: PreviewPart) => (p.fromPct === p.toPct ? `${Math.round(p.fromPct)} %` : `${Math.round(p.fromPct)} → ${Math.round(p.toPct)} %`);
const wattText = (p: PreviewPart, ftp: number) => {
  const a = Math.round((p.fromPct / 100) * ftp), b = Math.round((p.toPct / 100) * ftp);
  return a === b ? `${a} W` : `${a}–${b} W`;
};

/** Vorschau eines Trainings: Profil, Kennzahlen, Zonen, Bloecke (in % FTP und Watt fuer die aktuelle FTP), Verpflegung. */
export function WorkoutPreviewDialog({ workout: w, ftp, weightKg, fuelPrefs, onClose, onRide, onEdit, chillies, form }: Props) {
  const advice = useMemo(() => (form ? workoutAdvice(w, form) : null), [w, form]);
  const info = workoutInfo(w);
  const pv = useMemo(() => workoutPreview(w, ftp), [w, ftp]);
  const fuel = useMemo(() => fuelPlanForWorkout(w, { ftp, weightKg, prefs: fuelPrefs }), [w, ftp, weightKg, fuelPrefs]);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", onKey, true);
    return () => { window.removeEventListener("keydown", onKey, true); prev?.focus?.(); };
  }, [onClose]);
  const total = info.durationSec || 1;

  return (
    <div className="wo-preview-backdrop" onClick={onClose}>
      <div className="wo-preview panel" role="dialog" aria-modal="true" aria-label={`Vorschau: ${w.name}`} onClick={(e) => e.stopPropagation()}>
        <header className="wo-preview-head">
          <div>
            <h2>{w.name}</h2>
            <div className="wo-preview-sub">{chillies}{info.collections.map((c) => { const cc = COLLECTIONS.find((x) => x.id === c); return cc ? <span key={c} className="chip">{cc.icon} {cc.name}</span> : null; })}</div>
          </div>
          <button ref={closeRef} className="icon-btn" aria-label="Vorschau schließen" onClick={onClose}>×</button>
        </header>

        <WorkoutProfile workout={w} elapsed={0} ftp={ftp} height={150} />

        <dl className="wo-preview-facts">
          <div><dt>Dauer</dt><dd>{fmtHours(info.durationSec)}</dd></div>
          <div><dt>TSS <InfoLink topic="tss" label="TSS" /></dt><dd>{Math.round(info.tss)}</dd></div>
          <div><dt>IF <InfoLink topic="if" label="IF" /></dt><dd>{fmtNum(info.intensityFactor, 2)}</dd></div>
          <div><dt>Ø Ziel</dt><dd>{Math.round((pv.avgPct / 100) * ftp)} W</dd></div>
          <div><dt>Spitze</dt><dd>{Math.round((info.peakPct / 100) * ftp)} W</dd></div>
          <div><dt>Arbeit <InfoLink topic="work" label="Arbeit" /></dt><dd>{Math.round(pv.workKj)} kJ</dd></div>
          {pv.efforts > 0 && <div><dt>Belastungen</dt><dd>{pv.efforts}</dd></div>}
        </dl>

        {w.description && <p className="wo-preview-desc">{w.description}</p>}
        {w.science && <p className="small wo-science">📚 {w.science}</p>}

        {advice && form && <AdvicePanel advice={advice} form={form} />}

        <section aria-label="Zeit in Leistungszonen">
          <h3>Zeit in Leistungszonen</h3>
          <div className="zone-stack" aria-hidden="true">
            {ZONES.map((z) => pv.zoneSec[z - 1]! > 0 && <span key={z} style={{ width: `${(pv.zoneSec[z - 1]! / total) * 100}%`, background: ZONE_COLORS[z] }} />)}
          </div>
          <ul className="zone-legend">
            {ZONES.filter((z) => pv.zoneSec[z - 1]! > 0).map((z) => (
              <li key={z}><span className="zchip" style={{ ["--zone" as string]: ZONE_COLORS[z] }}>Z{z}</span> {ZONE_NAMES[z]} <b>{fmtDur(pv.zoneSec[z - 1]!)}</b> <span className="muted">{Math.round((pv.zoneSec[z - 1]! / total) * 100)} %</span></li>
            ))}
          </ul>
        </section>

        <section aria-label="Ablauf">
          <h3>Ablauf <span className="muted small">· Watt bei {ftp} W FTP</span></h3>
          <ol className="wo-blocks">
            {pv.blocks.map((b, i) => (
              <li key={i} className={b.times > 1 ? "rep" : ""}>
                {b.times > 1 && <div className="rep-head"><b>{b.times} ×</b> <span className="muted">{fmtDur(b.durationSec)} gesamt</span></div>}
                {b.parts.map((p, j) => (
                  <div key={j} className="wo-step" style={{ ["--zone" as string]: ZONE_COLORS[p.zone as PowerZone] }}>
                    <span className="dur">{fmtDur(p.durationSec)}</span>
                    <span className="pct">{pctText(p)}</span>
                    <span className="w">{wattText(p, ftp)}</span>
                    <span className="zchip">Z{p.zone}</span>
                    <span className="note muted">{[p.label, p.cadence ? `${p.cadence} U/min` : ""].filter(Boolean).join(" · ")}</span>
                  </div>
                ))}
              </li>
            ))}
          </ol>
        </section>

        <p className="small wo-fuel">🍌 {fuel.headline}</p>

        <div className="row-btns wo-preview-actions">
          <button className="btn primary" onClick={() => onRide(w.id)}>Fahren</button>
          <button className="btn" onClick={() => onEdit(w.custom ? w.id : `copy:${w.id}`)}>{w.custom ? "Bearbeiten" : "Anpassen"}</button>
          <button className="btn ghost" onClick={onClose}>Schließen</button>
        </div>
      </div>
    </div>
  );
}
