import { useMemo, useRef, useState } from "react";
import {
  DAY_NAMES, EMPHASIS_KINDS, FOCUS_LABEL, GOAL_ICON, GOAL_LABEL, KIND_LABEL, LEVEL_LABEL, PLAN_TEMPLATES, STYLE_LABEL, currentWeek, findPlans, fitnessLevel, isValidPlan,
  activePause, ftpIsAssumed, hardBackToBack, moveSession, ymdOf,
  matchPlan, matchesPlanText, planProgress, planStatus, planSummary, pmcSeries, sessionDate, templateById, weeksUntil, workoutInfo,
  type FitnessLevel, type PlanGoal, type PlanMatch, type PlanQuery, type PlanStyle, type PlanTemplate, type PlanWeek, type RideRecord, type SessionKind, type SessionState,
  type TrainingPlan, type UserProfile, type Workout,
} from "@rideapp/core";
import { fmtDate, fmtDur } from "../theme";
import { PlanPause } from "./PlanPause";
import { InfoLink } from "../knowledge/InfoLink";

interface Props {
  profile: UserProfile; rides: RideRecord[]; workouts: Workout[]; ftp: number;
  onChange: (p: UserProfile) => void; onRide: (workoutId: string) => void;
}

const KIND_COLORS: Record<SessionKind, string> = {
  recovery: "#6f7787", endurance: "#3da5ff", long: "#2f7fd1", tempo: "#33d17a", sweetspot: "#9bd13a", threshold: "#f6d32d", vo2: "#ff8519",
  anaerobic: "#e5304a", climb: "#c45bff", durability: "#14b8a6", race: "#ff6b6b", test: "#ff4fa3", openers: "#8aa0c0",
};
const STATE_LABEL: Record<SessionState, string> = { done: "erledigt", replaced: "ersetzt", missed: "verpasst", today: "heute", planned: "geplant", paused: "Pause" };
const STATE_ICON: Record<SessionState, string> = { done: "✓", replaced: "≈", missed: "✕", today: "▶", planned: "", paused: "⏸" };

/** Trainingsplaene: auswaehlen, Vorschau, aktiver Plan mit Anpassungen. */
export function PlansPanel({ profile, rides, workouts, ftp, onChange, onRide }: Props) {
  const plan = isValidPlan(profile.plan) ? profile.plan : null;
  const [setup, setSetup] = useState(!plan);
  return setup || !plan
    ? <PlanSetup onRide={onRide} profile={profile} rides={rides} workouts={workouts} ftp={ftp} hasPlan={!!plan} onCancel={() => setSetup(false)}
        onStart={(p) => { onChange({ ...profile, plan: p }); setSetup(false); }} />
    : <ActivePlan plan={plan} onChange={(p) => onChange({ ...profile, plan: p })} rides={rides} workouts={workouts} onRide={onRide} onNew={() => setSetup(true)} onEnd={() => { const { plan: _p, ...rest } = profile; onChange(rest); setSetup(true); }} />;
}

const fmtH = (h: number) => `${h.toFixed(1).replace(".", ",").replace(",0", "")} h`;
const GOALS = Object.keys(GOAL_LABEL) as PlanGoal[];
const HOURS = [2, 3, 4, 5, 6, 7, 8, 10, 12, 14, 16];
const DAY_LONG = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];

function PlanSetup({ onRide, profile, rides, workouts, ftp, hasPlan, onStart, onCancel }: {
  onRide: (workoutId: string) => void; profile: UserProfile; rides: RideRecord[]; workouts: Workout[]; ftp: number; hasPlan: boolean; onStart: (p: TrainingPlan) => void; onCancel: () => void;
}) {
  const ctl = useMemo(() => pmcSeries(rides.filter((r) => r.source !== "demo" || rides.every((x) => x.source === "demo")), 1).at(-1)?.ctl ?? 0, [rides]);
  const detected = fitnessLevel({ ftp, weightKg: profile.weightKg, ctl });
  const last = isValidPlan(profile.plan) ? profile.plan.custom : undefined; // letzte Antworten wiederverwenden
  const [mode, setMode] = useState<"finder" | "library">("finder");
  const [q, setQ] = useState<PlanQuery>({ goal: "ftp", level: detected, days: last?.days ?? [1, 3, 5, 6], hours: last?.hours ?? 5,
    ...(last?.weekdayMax ? { weekdayMax: last.weekdayMax } : {}), ...(last?.weekendMax ? { weekendMax: last.weekendMax } : {}) });
  const set = (p: Partial<PlanQuery>) => setQ((x) => ({ ...x, ...p }));
  const [picked, setPicked] = useState<string | null>(null);
  const detail = useRef<HTMLDivElement>(null);
  const [startNext, setStartNext] = useState(new Date().getDay() >= 4 || new Date().getDay() === 0); // ab Donnerstag: naechste Woche
  const [text, setText] = useState("");
  const [goalFilter, setGoalFilter] = useState<PlanGoal | "pro" | null>(null);

  const eventSoon = !!q.event && weeksUntil(q.event) < 2;
  const opts = { lib: workouts, ftp, ctl, startNext };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const matches = useMemo(() => findPlans(q, { ...opts, limit: 4 }), [q, workouts, ftp, ctl, startNext]);
  const list = useMemo(() => PLAN_TEMPLATES.filter((t) => matchesPlanText(t, text) && (!goalFilter || (goalFilter === "pro" ? !!t.pro : t.goal === goalFilter || t.also?.includes(goalFilter)))), [text, goalFilter]);
  const tpl = (picked && templateById(picked)) || matches[0]?.template || PLAN_TEMPLATES[0]!;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const match = useMemo(() => matchPlan(tpl, q, opts), [tpl, q, workouts, ftp, ctl, startNext]);
  const wkg = ftp / Math.max(30, profile.weightKg);
  const toggleDay = (d: number) => { const next = q.days.includes(d) ? q.days.filter((x) => x !== d) : [...q.days, d].sort((a, b) => a - b); if (next.length >= 2) set({ days: next }); };
  const maxSelect = (label: string, key: "weekdayMax" | "weekendMax", mins: number[]) => (
    <label>{label}
      <select value={q[key] ?? 0} onChange={(e) => set({ [key]: Number(e.target.value) || undefined })}>
        <option value={0}>egal</option>
        {mins.map((m) => <option key={m} value={m}>bis {m < 120 ? `${m} min` : fmtH(m / 60)}</option>)}
      </select>
    </label>
  );

  return (
    <section className="plans" aria-label="Trainingsplan wählen">
      <div className="toolbar">
        <h2>Trainingsplan <InfoLink topic="plans" label="Wie die Pläne aufgebaut sind" /></h2>
        <span className="seg-tabs" role="tablist" aria-label="Ansicht">
          <button role="tab" className={`filter ${mode === "finder" ? "on" : ""}`} aria-selected={mode === "finder"} onClick={() => { setMode("finder"); setPicked(null); }}>🧭 Plan-Finder</button>
          <button role="tab" className={`filter ${mode === "library" ? "on" : ""}`} aria-selected={mode === "library"} onClick={() => setMode("library")}>📚 Alle Pläne ({PLAN_TEMPLATES.length})</button>
        </span>
        <span className="spacer" />
        {hasPlan && <button className="btn" onClick={onCancel}>Zurück zum aktiven Plan</button>}
      </div>

      {mode === "finder" ? (
        <div className="pf-goals" role="group" aria-label="Ziel">
          {GOALS.map((g) => <button key={g} className={`pf-goal ${q.goal === g ? "on" : ""}`} aria-pressed={q.goal === g} onClick={() => { set({ goal: g }); setPicked(null); }}><span>{GOAL_ICON[g]}</span>{GOAL_LABEL[g]}</button>)}
        </div>
      ) : (
        <div className="pf-search">
          <input className="search" type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="z. B. Pogačar, 30/15, Marathon …" aria-label="Pläne durchsuchen" />
          <div className="pf-chips" role="group" aria-label="Nach Ziel filtern">
            <button className={`filter ${!goalFilter ? "on" : ""}`} aria-pressed={!goalFilter} onClick={() => setGoalFilter(null)}>Alle</button>
            <button className={`filter ${goalFilter === "pro" ? "on" : ""}`} aria-pressed={goalFilter === "pro"} onClick={() => setGoalFilter("pro")}>⭐ Von Profis inspiriert</button>
            {GOALS.map((g) => <button key={g} className={`filter ${goalFilter === g ? "on" : ""}`} aria-pressed={goalFilter === g} onClick={() => setGoalFilter(g)}>{GOAL_ICON[g]} {GOAL_LABEL[g]}</button>)}
          </div>
        </div>
      )}

      {mode === "library" && (
        <div className="plan-templates">
          {list.map((t) => <TemplateCard key={t.id} t={t} on={t.id === tpl.id} onPick={() => { setPicked(t.id); detail.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }); }} />)}
          {!list.length && <p className="muted">Kein Plan gefunden. Andere Suche probieren oder den Plan-Finder fragen.</p>}
        </div>
      )}

      {ftpIsAssumed(profile) && <p className="ftp-assumed small" role="note">⚡ Deine FTP ist noch der Startwert ({ftp} W). <button className="link-btn" onClick={() => onRide("ftp-ramp")}>Rampentest fahren</button> – dann passen Level und Wattziele des Plans.</p>}
      <div className="plan-form panel">
        <div className="pf-field pf-wide" role="group" aria-label="Trainingstage"><span>Wann kannst du trainieren? <b className="pf-n">{q.days.length} Tage</b></span>
          <span className="pf-days">{DAY_NAMES.map((d, i) => <button key={d} className={`filter ${q.days.includes(i) ? "on" : ""}`} onClick={() => toggleDay(i)} aria-pressed={q.days.includes(i)} aria-label={DAY_LONG[i]}>{d}</button>)}</span>
        </div>
        <label>Stunden pro Woche
          <select value={q.hours} onChange={(e) => set({ hours: Number(e.target.value) })}>{[...new Set([...HOURS, q.hours])].sort((a, b) => a - b).map((h) => <option key={h} value={h}>{h} h</option>)}</select>
        </label>
        {maxSelect("Längste Einheit werktags", "weekdayMax", [45, 60, 75, 90, 120])}
        {maxSelect("Längste Einheit am Wochenende", "weekendMax", [60, 90, 120, 150, 180, 240])}
        <label>Level
          <select value={q.level} onChange={(e) => set({ level: e.target.value as FitnessLevel })}>
            {(Object.keys(LEVEL_LABEL) as FitnessLevel[]).map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}{l === detected ? " (erkannt)" : ""}</option>)}
          </select>
          <small className="muted">Aus {wkg.toFixed(1).replace(".", ",")} W/kg und Fitness (CTL) {Math.round(ctl)}</small>
        </label>
        <label>Termin (optional)
          <input type="date" value={q.event ?? ""} onChange={(e) => set({ event: e.target.value || undefined })} />
          <small className="muted">{eventSoon ? "Bitte ein Datum ab nächster Woche wählen." : "Der Plan endet frisch erholt vor diesem Tag."}</small>
        </label>
        {(!q.event || eventSoon) && (
          <label>Dauer
            <select value={q.weeks ?? 0} onChange={(e) => set({ weeks: Number(e.target.value) || undefined })}>
              <option value={0}>empfohlen</option>
              {(mode === "finder" ? [4, 6, 8, 10, 12, 16] : tpl.weekOptions).map((w) => <option key={w} value={w}>{w} Wochen</option>)}
            </select>
          </label>
        )}
        {mode === "finder" && (
          <label>Trainingsstil
            <select value={q.style ?? ""} onChange={(e) => { set({ style: (e.target.value || undefined) as PlanStyle | undefined }); setPicked(null); }}>
              <option value="">egal</option>
              {(Object.keys(STYLE_LABEL) as PlanStyle[]).map((x) => <option key={x} value={x}>{STYLE_LABEL[x]}</option>)}
            </select>
          </label>
        )}
        <label>Zusätzlicher Schwerpunkt
          <select value={q.emphasis ?? ""} onChange={(e) => set({ emphasis: (e.target.value || undefined) as SessionKind | undefined })}>
            <option value="">keiner</option>
            {EMPHASIS_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </select>
        </label>
        {(!q.event || eventSoon) && (
          <div className="pf-field" role="group" aria-label="Start"><span>Start</span>
            <span className="pf-days">
              <button className={`filter ${!startNext ? "on" : ""}`} onClick={() => setStartNext(false)} aria-pressed={!startNext}>diese Woche</button>
              <button className={`filter ${startNext ? "on" : ""}`} onClick={() => setStartNext(true)} aria-pressed={startNext}>nächste Woche</button>
            </span>
          </div>
        )}
      </div>

      {mode === "finder" && (
        <div className="pf-results" role="group" aria-label="Vorschläge">
          {matches.map((m, i) => (
            <button key={m.template.id} className={`pf-match ${m.template.id === tpl.id ? "on" : ""}`} aria-pressed={m.template.id === tpl.id} onClick={() => setPicked(m.template.id)}>
              <span className="pf-top"><span className="pt-ico">{m.template.icon}</span><b>{m.template.name}</b><span className="pf-score" title="Übereinstimmung mit deinen Angaben">{m.score} %</span></span>
              {i === 0 && <span className="chip pf-best">Passt am besten</span>}
              <small>{m.template.description}</small>
              <small className="muted">{m.plan.weeks.length} Wochen · Ø {fmtH(m.hoursPerWeek)} pro Woche</small>
            </button>
          ))}
        </div>
      )}

      <div ref={detail} className="pd-anchor"><PlanDetail match={match} workouts={workouts} onStart={() => onStart({ ...match.plan, id: crypto.randomUUID() })} /></div>
    </section>
  );
}

function TemplateCard({ t, on, onPick }: { t: PlanTemplate; on: boolean; onPick: () => void }) {
  return (
    <button className={`plan-tpl ${on ? "on" : ""}`} onClick={onPick} aria-pressed={on}>
      <span className="pf-top"><span className="pt-ico">{t.icon}</span><b>{t.name}</b></span>
      <small>{t.description}</small>
      <small className="muted">{Math.min(...t.weekOptions)}–{Math.max(...t.weekOptions)} Wochen · {String(t.hours[0]).replace(".", ",")}–{String(t.hours[1]).replace(".", ",")} h/Woche · {STYLE_LABEL[t.style]}</small>
    </button>
  );
}

/** Zugeschnittener Plan: Begruendung, Kennzahlen, Wochen zum Durchblaettern, Start. */
function PlanDetail({ match, workouts, onStart }: { match: PlanMatch; workouts: Workout[]; onStart: () => void }) {
  const { template: t, plan, reasons, cautions } = match;
  const sum = useMemo(() => planSummary(plan, workouts), [plan, workouts]);
  const [week, setWeek] = useState(0);
  const shown = Math.min(week, plan.weeks.length - 1);
  const maxTss = Math.max(...plan.weeks.map((w) => w.tss), 1);
  return (
    <section className="plan-detail panel" aria-label="Dein Plan">
      <div className="pd-head">
        <div>
          <h3>{t.icon} {t.name}</h3>
          <p className="muted small">{plan.weeks.length} Wochen ab {fmtDate(sessionDate(plan, 0, 0))}{plan.custom?.event ? ` · Termin ${fmtDate(sessionDate(plan, plan.weeks.length - 1, (new Date(`${plan.custom.event}T12:00`).getDay() + 6) % 7))}` : ""}</p>
        </div>
        <button className="btn primary" onClick={onStart}>▶ Plan starten</button>
      </div>
      <dl className="pd-kpis">
        <div><dt>Ø Umfang</dt><dd>{fmtH(sum.hoursPerWeek)}<small> /Woche</small></dd></div>
        <div><dt>Ø Belastung</dt><dd>{Math.round(sum.tssPerWeek)}<small> TSS/Woche</small></dd></div>
        <div><dt>Harte Einheiten</dt><dd>{fmtH(sum.hardPerWeek).replace(" h", "")}<small> /Woche</small></dd></div>
        <div><dt>Längste Einheit</dt><dd>{fmtDur(sum.longestMin * 60)}</dd></div>
      </dl>
      <ul className="pd-why">
        {reasons.map((r) => <li key={r}>✓ {r}</li>)}
        {cautions.map((c) => <li key={c} className="warn">⚠ {c}</li>)}
      </ul>
      <div className="plan-bars clickable" role="tablist" aria-label="Belastung (TSS) je Woche">
        {plan.weeks.map((w) => (
          <button key={w.index} role="tab" aria-selected={w.index === shown} className={`pb pb-${w.focus} ${w.index === shown ? "sel" : ""}`} onClick={() => setWeek(w.index)}
            title={`Woche ${w.index + 1} · ${w.phase ? `${w.phase} · ` : ""}${FOCUS_LABEL[w.focus]} · ${w.tss} TSS`}>
            <i style={{ height: `${Math.max(6, (w.tss / maxTss) * 100)}%` }} />
            <small>{w.index + 1}</small>
          </button>
        ))}
      </div>
      <WeekView week={plan.weeks[shown]!} plan={plan} workouts={workouts} />
      <PlanScience t={t} />
    </section>
  );
}

function PlanScience({ t }: { t: PlanTemplate }) {
  return (
    <>
      <p className="small wo-science">📚 {t.science}{t.source && <> · Quelle: <a href={t.source.url} target="_blank" rel="noreferrer">{t.source.title}</a></>}</p>
      {t.pro && <p className="muted small">Angelehnt an öffentlich bekannte Trainingsprinzipien ({t.pro}), übertragen auf Hobby-Umfänge. Kein Originalplan und nicht mit der Person abgestimmt.</p>}
    </>
  );
}

function ActivePlan({ onChange, plan, rides, workouts, onRide, onNew, onEnd }: {
  onChange: (p: TrainingPlan) => void; plan: TrainingPlan; rides: RideRecord[]; workouts: Workout[]; onRide: (id: string) => void; onNew: () => void; onEnd: () => void;
}) {
  const tpl = templateById(plan.templateId)!;
  const status = useMemo(() => planStatus(plan, rides, workouts), [plan, rides, workouts]);
  const cur = currentWeek(plan);
  const [shown, setShown] = useState(Math.max(0, Math.min(plan.weeks.length - 1, cur)));
  const prog = planProgress(status);
  const [confirmEnd, setConfirmEnd] = useState(false), [pausing, setPausing] = useState(false);
  const pause = activePause(plan);
  const finished = cur >= plan.weeks.length;
  const week = plan.weeks[shown]!;

  return (
    <section className="plans" aria-label="Aktiver Trainingsplan">
      <div className="toolbar">
        <h2>{tpl.icon} {tpl.name}</h2>
        <span className="muted">{LEVEL_LABEL[plan.level]} · {plan.daysPerWeek} Tage/Woche · {finished ? "abgeschlossen" : cur < 0 ? `startet am ${fmtDate(sessionDate(plan, 0, 0))}` : `Woche ${cur + 1} von ${plan.weeks.length}`}{plan.custom?.event && !finished ? ` · Termin ${fmtDate(new Date(`${plan.custom.event}T12:00`).getTime())}` : ""}</span>
        <span className="spacer" />
        {!finished && !pause && <button className="btn" aria-expanded={pausing} onClick={() => setPausing(!pausing)}>⏸ Pausieren</button>}
        <button className="btn" onClick={onNew}>Neuer Plan</button>
        {confirmEnd
          ? <span className="confirm">Plan beenden? <button className="btn sm danger" onClick={onEnd}>Ja</button><button className="btn sm" onClick={() => setConfirmEnd(false)}>Nein</button></span>
          : <button className="btn danger" onClick={() => setConfirmEnd(true)}>Plan beenden</button>}
      </div>
      {(pause || pausing) && !finished && <div className="panel"><PlanPause plan={plan} workouts={workouts} onChange={onChange} onClose={() => setPausing(false)} /></div>}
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
              onClick={() => setShown(w.index)} title={`Woche ${w.index + 1} · ${w.phase ? `${w.phase} · ` : ""}${FOCUS_LABEL[w.focus]} · ${w.tss} TSS · ${done}/${ws.length}`}>
              <i style={{ height: `${Math.max(6, (w.tss / max) * 100)}%` }} />
              <small>{w.index + 1}</small>
            </button>
          );
        })}
      </div>
      <WeekView week={week} plan={plan} workouts={workouts} status={status} onRide={onRide} onMove={(from, to) => onChange(moveSession(plan, week.index, from, to))} />
      <PlanScience t={tpl} />
      <p className="muted small">Ziele in % FTP: Steigt deine FTP, steigen die Watt automatisch mit.</p>
    </section>
  );
}

function WeekView({ week, plan, workouts, status, onRide, onMove }: { week: PlanWeek; plan: TrainingPlan; workouts: Workout[]; status?: ReturnType<typeof planStatus>; onRide?: (id: string) => void; /** Einheit auf einen anderen Tag der Woche legen (Tage 0–6) */ onMove?: (from: number, to: number) => void }) {
  const today = ymdOf(Date.now()), dayOk = (d: number) => ymdOf(sessionDate(plan, week.index, d)) >= today;
  const hard = onMove && dayOk(6) ? hardBackToBack(week) : null;
  const byId = useMemo(() => new Map(workouts.map((w) => [w.id, w])), [workouts]);
  return (
    <div className="plan-week panel">
      <h3>Woche {week.index + 1} <span className={`chip focus-${week.focus}`}>{FOCUS_LABEL[week.focus]}</span> {week.phase && <span className="chip">{week.phase}</span>} <span className="muted small">{week.tss} TSS</span></h3>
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
              {st && st.state !== "planned" && <span className={`chip st-${st.state}`}>{STATE_ICON[st.state]} {STATE_LABEL[st.state]}{st.share && st.state !== "done" && st.state !== "replaced" ? ` · ${Math.round(st.share * 100)} % gefahren` : ""}</span>}
              {onMove && dayOk(s.day) && (!st || st.state === "today" || st.state === "planned") && (
                <select className="pw-move" aria-label={`${DAY_LONG[s.day]}: auf einen anderen Tag verschieben`} title="Auf einen anderen Tag dieser Woche legen – liegt dort schon eine Einheit, tauschen beide" value={s.day} onChange={(e) => onMove(s.day, Number(e.target.value))}>
                  {DAY_NAMES.map((d, i) => (i === s.day || dayOk(i) ? <option key={d} value={i}>{d}</option> : null))}
                </select>
              )}
              {onRide && w && (!st || st.state === "today" || st.state === "planned" || st.state === "missed") && (
                <button className={`btn sm ${st?.state === "today" ? "primary" : ""}`} onClick={() => onRide(w.id)}>Fahren</button>
              )}
            </li>
          );
        })}
      </ul>
      {hard && <p className="small warn-line" role="status">⚠ {DAY_NAMES[hard[0]]} und {DAY_NAMES[hard[1]]} sind zwei harte Tage hintereinander. Besser ist ein lockerer Tag dazwischen.</p>}
      {plan.weeks.length > 0 && week.focus === "recovery" && <p className="muted small">Entlastungswoche: weniger Umfang, damit sich die Form aufbaut.</p>}
      {week.partial && <p className="muted small">Du startest mitten in der Woche: Die Tage davor gehören nicht zum Plan.</p>}
      {week.focus === "taper" && <p className="muted small">Zuspitzung: deutlich weniger Umfang, kurze Reize bleiben – so kommst du frisch an den Start.</p>}
      {!week.sessions.length && <p className="muted small">Diese Woche steht nur dein Termin an.</p>}
    </div>
  );
}
