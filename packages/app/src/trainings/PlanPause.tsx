import { useState } from "react";
import { PAUSE_LABEL, activePause, pausePlan, resumePlan, ymdOf, type PauseReason, type TrainingPlan, type Workout } from "@rideapp/core";
import { InfoLink } from "../knowledge/InfoLink";

const HINT: Record<PauseReason, string> = {
  ill: "Erst wieder einsteigen, wenn du symptomfrei bist. Nach vier oder mehr Tagen beginnt der Plan mit einer leichten Woche.",
  holiday: "Nichts gilt als verpasst. Nach zehn oder mehr Tagen beginnt der Plan mit einer leichten Woche.",
  time: "Nichts gilt als verpasst. Danach geht es dort weiter, wo du aufgehört hast.",
};
const de = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "long" });

/** Plan pausieren (Grund, auf Wunsch bis zu einem Datum) oder fortsetzen. */
export function PlanPause({ now = Date.now(), plan, workouts, onChange, onClose }: { now?: number; plan: TrainingPlan; workouts: Workout[]; onChange: (p: TrainingPlan) => void; onClose?: () => void }) {
  const pause = activePause(plan, now), today = ymdOf(now);
  const [reason, setReason] = useState<PauseReason>("ill");
  const [to, setTo] = useState("");
  if (pause) {
    return (
      <div className="plan-pause" role="status">
        <p><b>⏸ Pause: {PAUSE_LABEL[pause.reason]}</b> seit {de(pause.from)}{pause.to ? ` bis ${de(pause.to)}` : ""}. <span className="muted">{pause.reason === "ill" ? "Gute Besserung! " : ""}{HINT[pause.reason]}</span></p>
        <button className="btn primary" onClick={() => onChange(resumePlan(plan, workouts, now))}>▶ Plan ab heute fortsetzen</button>
      </div>
    );
  }
  return (
    <div className="plan-pause" role="group" aria-label="Plan pausieren">
      <div className="pf-days" role="group" aria-label="Grund">
        {(Object.keys(PAUSE_LABEL) as PauseReason[]).map((r) => <button key={r} className={`filter ${reason === r ? "on" : ""}`} aria-pressed={reason === r} onClick={() => setReason(r)}>{PAUSE_LABEL[r]}</button>)}
      </div>
      <label>Letzter Pausentag (optional) <input type="date" value={to} min={today} onChange={(e) => setTo(e.target.value)} /></label>
      <p className="muted small">{HINT[reason]} {plan.custom?.event ? "Dein Termin bleibt stehen." : "Ab einer ausgefallenen Woche rückt der Plan nach hinten."} {to ? "" : "Ohne Datum läuft die Pause, bis du sie beendest."} <InfoLink topic="plans" label="Pausieren" /></p>
      <div className="row-btns">
        <button className="btn primary" disabled={!!to && to < today} onClick={() => { onChange(pausePlan(plan, { reason, ...(to ? { to } : {}) }, workouts, now)); onClose?.(); }}>⏸ Ab heute pausieren</button>
        {onClose && <button className="btn" onClick={onClose}>Abbrechen</button>}
      </div>
    </div>
  );
}
