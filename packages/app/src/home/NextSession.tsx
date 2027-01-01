import { useMemo, useState } from "react";
import {
  DAY_NAMES, FOCUS_LABEL, KIND_LABEL, hardBackToBack, moveSession, STATE_ICON, STATE_LABEL, agendaHeadline, agendaNote, planAgenda, planDigest, planIcs, sessionDate, ymdOf,
  type AgendaItem, type PlanDigest, type RideRecord, type TrainingPlan, type Workout,
} from "@rideapp/core";
import { WorkoutProfile } from "../ride/WorkoutProfile";
import { PlanPause } from "../trainings/PlanPause";
import { fmtDur } from "../theme";

interface Props {
  plan: TrainingPlan; rides: RideRecord[]; workouts: Workout[]; now: number; ftp: number;
  onPreview: (workoutId: string) => void; onRide: (workoutId: string) => void; onPlan: () => void;
  /** Plan pausieren, fortsetzen oder Einheit verschieben */
  onChange: (p: TrainingPlan) => void;
}
const WD = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const dateOf = (d: string) => new Date(`${d}T12:00:00`);
const longDate = (d: string) => dateOf(d).toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });
const shortDay = (d: string) => dateOf(d).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" });

/** Home: naechste Einheit des Trainingsplans, die Woche auf einen Blick, Erinnerung im Kalender. */
export function NextSession({ plan, rides, workouts, now, ftp, onPreview, onRide, onPlan, onChange }: Props) {
  const digest = useMemo(() => planDigest(plan, rides, workouts, now), [plan, rides, workouts, now]);
  const today = ymdOf(now);
  const a = useMemo(() => (digest ? planAgenda(digest, today) : null), [digest, today]);
  const [cal, setCal] = useState(false), [pausing, setPausing] = useState(false);
  const [moved, setMoved] = useState<string | null>(null);
  if (!digest || !a) return null;
  // Der Auszug kennt nur Datum und Name – das Training dazu steht im Plan
  const workoutAt = (d: string) => {
    for (const w of plan.weeks) for (const s of w.sessions) if (ymdOf(sessionDate(plan, w.index, s.day)) === d) return workouts.find((x) => x.id === s.workoutId);
    return undefined;
  };
  const next = a.next, w = next && workoutAt(next.d), missed = a.catchUp && workoutAt(a.catchUp.d);
  const over = a.status === "finished", paused = a.status === "paused";
  /** heutige Einheit auf morgen (gleiche Planwoche; liegt dort schon eine, tauschen beide) */
  const at = (() => { if (a.status !== "today") return null; for (const x of plan.weeks) for (const s of x.sessions) if (ymdOf(sessionDate(plan, x.index, s.day)) === today) return s.day < 6 ? { week: x.index, day: s.day } : null; return null; })();
  const postpone = () => {
    if (!at) return;
    const p = moveSession(plan, at.week, at.day, at.day + 1, now), hard = hardBackToBack(p.weeks[at.week]!);
    onChange(p);
    setMoved(hard ? `Verschoben. Achtung: Am ${DAY_NAMES[hard[0]]} und ${DAY_NAMES[hard[1]]} liegen jetzt zwei harte Tage hintereinander.` : "Verschoben – die Einheit steht jetzt morgen an.");
  };
  return (
    <section className={`panel home-plan np-${a.status}`} aria-label="Trainingsplan">
      <div className="hs-head"><span className="dev-sub">{digest.icon} {digest.name}</span>
        <span className="muted small">{over ? `${a.weeks} Wochen` : `Woche ${a.week} von ${a.weeks} · ${FOCUS_LABEL[a.focus]}`}</span></div>
      <h3>{agendaHeadline(a, today)}</h3>
      <p className="muted small np-note">{agendaNote(a, today)}</p>
      {next && w && (
        <button className="np-next" onClick={() => onPreview(w.id)} title="Aufbau des Trainings ansehen">
          <span className="np-line"><b>{next.n}</b><span className="muted">{fmtDur(next.min * 60)} · {next.tss} TSS</span><span className="hs-more">Aufbau ›</span></span>
          <WorkoutProfile workout={w} elapsed={-1} ftp={ftp} height={44} />
          <span className="muted small">{longDate(next.d)}</span>
        </button>
      )}
      {a.catchUp && missed && (
        <div className="np-catch"><span>Gestern verpasst: <b>{a.catchUp.n}</b> – heute noch nachholbar.</span>
          <button className="btn sm" onClick={() => onRide(missed.id)}>Nachholen</button></div>
      )}
      {!over && (
        <ol className="np-week" aria-label={`Planwoche ${a.week}: ${a.weekDone} von ${a.weekTotal} Einheiten geschafft`}>
          {a.days.map((x, i) => {
            const it = x.item, text = it ? `${WD[i]}: ${KIND_LABEL[it.k]} „${it.n}“, ${it.min} min – ${STATE_LABEL[it.state]}` : `${WD[i]}: Ruhetag`;
            const inner = <><small>{WD[i]}</small><i aria-hidden>{it ? STATE_ICON[it.state] : ""}</i><span aria-hidden>{it ? KIND_LABEL[it.k] : "frei"}</span></>;
            const wo = it && workoutAt(it.d), cls = `np-day ${it ? `s-${it.state}` : "s-free"}${x.today ? " now" : ""}`;
            return <li key={x.d}>{wo ? <button className={cls} title={text} aria-label={text} onClick={() => onPreview(wo.id)}>{inner}</button> : <div className={cls} title={text} aria-label={text} role="img">{inner}</div>}</li>;
          })}
        </ol>
      )}
      {a.after.length > 0 && <p className="muted small np-after">Danach: {a.after.slice(0, 2).map((x) => `${shortDay(x.d)} ${KIND_LABEL[x.k]} (${x.min} min)`).join(" · ")}</p>}
      <div className="row-btns">
        {a.status === "today" && w && <button className="btn primary" onClick={() => onRide(w.id)}>▶ Plan-Einheit fahren</button>}
        {a.early && w && <button className="btn" onClick={() => onRide(w.id)} title="Am Vortag gefahren zählt die Einheit als erledigt">Schon heute fahren</button>}
        <button className={`btn ${over ? "primary" : ""}`} onClick={onPlan}>{over ? "Neuen Plan finden" : "Zum Plan"}</button>
        {at && <button className="btn" onClick={postpone} title="Liegt morgen schon eine Einheit, tauschen beide">Auf morgen verschieben</button>}
        {!over && !paused && <button className="btn" aria-expanded={pausing} onClick={() => setPausing(!pausing)}>⏸ Pausieren</button>}
        {next && <button className="btn" aria-expanded={cal} onClick={() => setCal(!cal)}>📅 Erinnern</button>}
      </div>
      {moved && <p className="small np-note" role="status">{moved}</p>}
      {(paused || pausing) && !over && <PlanPause now={now} plan={plan} workouts={workouts} onChange={(p) => { setMoved(null); onChange(p); }} onClose={() => setPausing(false)} />}
      {cal && next && <CalendarExport digest={digest} items={[next, ...a.after]} />}
    </section>
  );
}

const CAL_KEY = "rideapp.planReminder.v1";
function CalendarExport({ digest, items }: { digest: PlanDigest; items: AgendaItem[] }) {
  const [o, setO] = useState<{ time: string; remindMin: number }>(() => {
    try { const v = JSON.parse(localStorage.getItem(CAL_KEY) ?? "null"); if (v && typeof v.time === "string" && typeof v.remindMin === "number") return { time: v.time, remindMin: v.remindMin }; } catch { /* Standard */ }
    return { time: "18:00", remindMin: 60 };
  });
  const set = (n: typeof o) => { setO(n); try { localStorage.setItem(CAL_KEY, JSON.stringify(n)); } catch { /* egal */ } };
  return (
    <div className="np-cal">
      <label>Uhrzeit <input type="time" value={o.time} onChange={(e) => set({ ...o, time: e.target.value })} /></label>
      <label>Erinnerung <select value={o.remindMin} onChange={(e) => set({ ...o, remindMin: Number(e.target.value) })}>
        <option value={0}>zum Start</option><option value={30}>30 min vorher</option><option value={60}>1 h vorher</option><option value={180}>3 h vorher</option><option value={720}>12 h vorher</option></select></label>
      <button className="btn sm" onClick={() => void import("../backup").then((m) => m.downloadFile("RideApp-Trainingsplan.ics", planIcs(digest, items, o), "text/calendar;charset=utf-8"))}>{items.length} Termin{items.length === 1 ? "" : "e"} laden</button>
      <p className="muted small">Kalenderdatei (.ics) bis {dateOf(items.at(-1)!.d).toLocaleDateString("de-DE", { day: "numeric", month: "long" })} – in Outlook, Google oder Apple Kalender öffnen. Ändert sich der Plan, die Datei neu laden.</p>
    </div>
  );
}
