import { useMemo, useState } from "react";
import {
  DAY_NAMES, FOCUS_LABEL, KIND_LABEL, LEVEL_LABEL, PLAN_TEMPLATES, createPlan, currentWeek, fitnessLevel, isValidPlan, planProgress, planStatus,
  pmcSeries, sessionDate, templateById, workoutInfo,
  type FitnessLevel, type PlanWeek, type RideRecord, type SessionKind, type SessionState, type TrainingPlan, type UserProfile, type Workout,
} from "@rideapp/core";
import { fmtDate, fmtDur } from "../theme";
import { InfoLink } from "../knowledge/InfoLink";

interface Props {
  profile: UserProfile; rides: RideRecord[]; workouts: Workout[]; ftp: number;
  onChange: (p: UserProfile) => void; onRide: (workoutId: string) => void;
}

const KIND_COLORS: Record<SessionKind, string> = {
  recovery: "#6f7787", endurance: "#3da5ff", long: "#2f7fd1", tempo: "#33d17a", sweetspot: "#9bd13a", threshold: "#f6d32d", vo2: "#ff8519",
  anaerobic: "#e5304a", climb: "#c45bff", durability: "#14b8a6", test: "#ff4fa3", openers: "#8aa0c0",
};
const STATE_LABEL: Record<SessionState, string> = { done: "erledigt", replaced: "ersetzt", missed: "verpasst", today: "heute", planned: "geplant" };
const STATE_ICON: Record<SessionState, string> = { done: "✓", replaced: "≈", missed: "✕", today: "▶", planned: "" };

/** Trainingsplaene: auswaehlen, Vorschau, aktiver Plan mit Anpassungen. */
export function PlansPanel({ profile, rides, workouts, ftp, onChange, onRide }: Props) {
  const plan = isValidPlan(profile.plan) ? profile.plan : null;
  const [setup, setSetup] = useState(!plan);
  return setup || !plan
    ? <PlanSetup profile={profile} rides={rides} workouts={workouts} ftp={ftp} hasPlan={!!plan} onCancel={() => setSetup(false)}
        onStart={(p) => { onChange({ ...profile, plan: p }); setSetup(false); }} />
    : <ActivePlan plan={plan} rides={rides} workouts={workouts} onRide={onRide} onNew={() => setSetup(true)} onEnd={() => { const { plan: _p, ...rest } = profile; onChange(rest); setSetup(true); }} />;
}

function PlanSetup({ profile, rides, workouts, ftp, hasPlan, onStart, onCancel }: {
  profile: UserProfile; rides: RideRecord[]; workouts: Workout[]; ftp: number; hasPlan: boolean; onStart: (p: TrainingPlan) => void; onCancel: () => void;
}) {
  const ctl = useMemo(() => pmcSeries(rides.filter((r) => r.source !== "demo" || rides.every((x) => x.source === "demo")), 1).at(-1)?.ctl ?? 0, [rides]);
  const detected = fitnessLevel({ ftp, weightKg: profile.weightKg, ctl });
  const [tplId, setTplId] = useState(PLAN_TEMPLATES[1]!.id);
  const tpl = templateById(tplId)!;
  const [level, setLevel] = useState<FitnessLevel>(detected);
  const [days, setDays] = useState(4);
  const [weeks, setWeeks] = useState(tpl.weeks);
  const [startNext, setStartNext] = useState(new Date().getDay() >= 4 || new Date().getDay() === 0); // ab Donnerstag: naechste Woche
  const start = Date.now() + (startNext ? 7 * 86_400_000 : 0);
  const preview = useMemo(() => createPlan({ id: crypto.randomUUID(), template: tpl, level, daysPerWeek: days, weeks, start, ftp, lib: workouts }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tpl, level, days, weeks, startNext, ftp, workouts]);
  const maxTss = Math.max(...preview.weeks.map((w) => w.tss), 1);
  const wkg = ftp / Math.max(30, profile.weightKg);

  return (
    <section className="plans" aria-label="Trainingsplan wählen">
      <div className="toolbar">
        <h2>Trainingsplan <InfoLink topic="adaptation" label="Belastung, Erholung, Anpassung" /></h2>
        <span className="muted">Mehrwöchig, passend zu deinem Level – passt sich deiner Entwicklung an</span>
        <span className="spacer" />
        {hasPlan && <button className="btn" onClick={onCancel}>Zurück zum aktiven Plan</button>}
      </div>
      <div className="plan-templates">
        {PLAN_TEMPLATES.map((t) => (
          <button key={t.id} className={`plan-tpl ${t.id === tplId ? "on" : ""}`} onClick={() => { setTplId(t.id); setWeeks(t.weeks); }} aria-pressed={t.id === tplId}>
            <span className="pt-icon">{t.icon}</span>
            <b>{t.name}</b>
            <small>{t.description}</small>
            <small className="muted">{t.weeks} Wochen{t.testAtEnd ? " · mit FTP-Test" : ""}</small>
          </button>
        ))}
      </div>
      <p className="small wo-science">📚 {tpl.science}</p>

      <div className="plan-form panel">
        <label>Level
          <select value={level} onChange={(e) => setLevel(e.target.value as FitnessLevel)}>
            {(Object.keys(LEVEL_LABEL) as FitnessLevel[]).map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}{l === detected ? " (erkannt)" : ""}</option>)}
          </select>
          <small className="muted">Erkannt aus {wkg.toFixed(1).replace(".", ",")} W/kg und Fitness (CTL) {Math.round(ctl)}</small>
        </label>
        <div className="pf-field" role="group" aria-label="Trainingstage pro Woche"><span>Trainingstage pro Woche</span>
          <span className="seg">{[2, 3, 4, 5, 6, 7].map((d) => <button key={d} className={`filter ${d === days ? "on" : ""}`} onClick={() => setDays(d)} aria-pressed={d === days} aria-label={`${d} Tage`}>{d}</button>)}</span>
        </div>
        <div className="pf-field" role="group" aria-label="Dauer"><span>Dauer</span>
          <span className="seg">{tpl.weekOptions.map((w) => <button key={w} className={`filter ${w === weeks ? "on" : ""}`} onClick={() => setWeeks(w)} aria-pressed={w === weeks}>{w} Wochen</button>)}</span>
        </div>
        <div className="pf-field" role="group" aria-label="Start"><span>Start</span>
          <span className="seg">
            <button className={`filter ${!startNext ? "on" : ""}`} onClick={() => setStartNext(false)} aria-pressed={!startNext}>diese Woche</button>
            <button className={`filter ${startNext ? "on" : ""}`} onClick={() => setStartNext(true)} aria-pressed={startNext}>nächste Woche</button>
          </span>
        </div>
      </div>

      <h3>Vorschau</h3>
      <div className="plan-bars" role="img" aria-label="Belastung (TSS) je Woche">
        {preview.weeks.map((w) => (
          <div key={w.index} className={`pb pb-${w.focus}`} title={`Woche ${w.index + 1} · ${FOCUS_LABEL[w.focus]} · ${w.tss} TSS`}>
            <i style={{ height: `${Math.max(6, (w.tss / maxTss) * 100)}%` }} />
            <small>{w.index + 1}</small>
          </div>
        ))}
      </div>
      <WeekView week={preview.weeks[0]!} plan={preview} workouts={workouts} />
      <div className="row-btns">
        <button className="btn primary" onClick={() => onStart(preview)}>▶ Plan starten</button>
      </div>
    </section>
  );
}

function ActivePlan({ plan, rides, workouts, onRide, onNew, onEnd }: {
  plan: TrainingPlan; rides: RideRecord[]; workouts: Workout[]; onRide: (id: string) => void; onNew: () => void; onEnd: () => void;
}) {
  const tpl = templateById(plan.templateId)!;
  const status = useMemo(() => planStatus(plan, rides, workouts), [plan, rides, workouts]);
  const cur = currentWeek(plan);
  const [shown, setShown] = useState(Math.max(0, Math.min(plan.weeks.length - 1, cur)));
  const prog = planProgress(status);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const finished = cur >= plan.weeks.length;
  const week = plan.weeks[shown]!;

  return (
    <section className="plans" aria-label="Aktiver Trainingsplan">
      <div className="toolbar">
        <h2>{tpl.icon} {tpl.name}</h2>
        <span className="muted">{LEVEL_LABEL[plan.level]} · {plan.daysPerWeek} Tage/Woche · {finished ? "abgeschlossen" : cur < 0 ? `startet am ${fmtDate(sessionDate(plan, 0, 0))}` : `Woche ${cur + 1} von ${plan.weeks.length}`}</span>
        <span className="spacer" />
        <button className="btn" onClick={onNew}>Neuer Plan</button>
        {confirmEnd
          ? <span className="confirm">Plan beenden? <button className="btn sm danger" onClick={onEnd}>Ja</button><button className="btn sm" onClick={() => setConfirmEnd(false)}>Nein</button></span>
          : <button className="btn danger" onClick={() => setConfirmEnd(true)}>Plan beenden</button>}
      </div>
      <div className="plan-progress">
        <div className="pp-bar"><i style={{ width: `${(prog.done / Math.max(1, prog.total)) * 100}%` }} /></div>
        <span className="small"><b>{prog.done}</b> von {prog.total} Einheiten · {prog.missed} verpasst{plan.shift ? ` · Schwierigkeit ${plan.shift > 0 ? "+" : ""}${plan.shift}` : ""}</span>
      </div>
      {plan.adjustments.length > 0 && (
        <div className="plan-adjust panel" aria-label="Anpassungen">
          <h3>Anpassungen <InfoLink topic="plans" label="Wie sich der Plan anpasst" /></h3>
          <ul>{[...plan.adjustments].reverse().slice(0, 5).map((a, i) => <li key={i} className="small">{a.delta > 0 ? "⬆" : a.delta < 0 ? "⬇" : "ℹ"} {a.note}</li>)}</ul>
        </div>
      )}
      <div className="plan-bars clickable" role="tablist" aria-label="Wochen">
        {plan.weeks.map((w) => {
          const ws = status.filter((s) => s.week === w.index);
          const done = ws.filter((s) => s.state === "done" || s.state === "replaced").length;
          const max = Math.max(...plan.weeks.map((x) => x.tss), 1);
          return (
            <button key={w.index} role="tab" aria-selected={w.index === shown} className={`pb pb-${w.focus} ${w.index === shown ? "sel" : ""} ${w.index === cur ? "cur" : ""}`}
              onClick={() => setShown(w.index)} title={`Woche ${w.index + 1} · ${FOCUS_LABEL[w.focus]} · ${w.tss} TSS · ${done}/${ws.length}`}>
              <i style={{ height: `${Math.max(6, (w.tss / max) * 100)}%` }} />
              <small>{w.index + 1}</small>
            </button>
          );
        })}
      </div>
      <WeekView week={week} plan={plan} workouts={workouts} status={status} onRide={onRide} />
      <p className="small wo-science">📚 {tpl.science} · Ziele in % FTP: steigt deine FTP, steigen die Watt automatisch mit.</p>
    </section>
  );
}

function WeekView({ week, plan, workouts, status, onRide }: { week: PlanWeek; plan: TrainingPlan; workouts: Workout[]; status?: ReturnType<typeof planStatus>; onRide?: (id: string) => void }) {
  const byId = useMemo(() => new Map(workouts.map((w) => [w.id, w])), [workouts]);
  return (
    <div className="plan-week panel">
      <h3>Woche {week.index + 1} <span className={`chip focus-${week.focus}`}>{FOCUS_LABEL[week.focus]}</span> <span className="muted small">{week.tss} TSS</span></h3>
      <ul className="pw-list">
        {week.sessions.map((s) => {
          const w = byId.get(s.workoutId);
          const st = status?.find((x) => x.week === week.index && x.session.day === s.day);
          const date = st?.date;
          return (
            <li key={s.day} className={`pw-item ${st ? `st-${st.state}` : ""}`} style={{ borderLeftColor: KIND_COLORS[s.kind] }}>
              <span className="pw-day"><b>{DAY_NAMES[s.day]}</b>{date !== undefined && <small className="muted">{new Date(date).getDate()}.{new Date(date).getMonth() + 1}.</small>}</span>
              <span className="pw-main">
                <small style={{ color: KIND_COLORS[s.kind] }}>{KIND_LABEL[s.kind]}</small>
                <b>{w?.name ?? s.workoutId}</b>
                {w && <small className="muted">{fmtDur(workoutInfo(w).durationSec)} · {Math.round(workoutInfo(w).tss)} TSS</small>}
              </span>
              {st && st.state !== "planned" && <span className={`chip st-${st.state}`}>{STATE_ICON[st.state]} {STATE_LABEL[st.state]}</span>}
              {onRide && w && (!st || st.state === "today" || st.state === "planned" || st.state === "missed") && (
                <button className={`btn sm ${st?.state === "today" ? "primary" : ""}`} onClick={() => onRide(w.id)}>Fahren</button>
              )}
            </li>
          );
        })}
      </ul>
      {plan.weeks.length > 0 && week.focus === "recovery" && <p className="muted small">Entlastungswoche: weniger Umfang, damit sich die Form aufbaut.</p>}
    </div>
  );
}
