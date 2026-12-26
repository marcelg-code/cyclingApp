import { Suspense, memo, useCallback, useMemo, useRef, useState } from "react";
import { COLLECTIONS, COLLECTION_TOPIC, TRAINING_FOCUS_LABEL, MAX_WORKOUT_FILE_CHARS, formContext, parseWorkoutFile, filterWorkouts, fuelPlanForWorkout, workoutAdvice, workoutInfo, type FuelPrefs, type RideRecord, type UserProfile, type VirtualRoute, type Workout, type WorkoutAdvice } from "@rideapp/core";
import { lazyScreen } from "../lazyScreen";
import { WorkoutProfile } from "../ride/WorkoutProfile";
import { fmtHours, fmtNum } from "../theme";
import { IconChili } from "../components/icons";
import { InfoLink } from "../knowledge/InfoLink";
import { upsertCustomWorkout } from "./workoutImport";
import { FitBadge, FormLine } from "./Advice";

interface Props {
  workouts: Workout[]; ftp: number; weightKg: number; fuelPrefs?: FuelPrefs; selectedId: string; onRide: (id: string) => void;
  profile: UserProfile; rides: RideRecord[]; onChange: (p: UserProfile) => void;
  routes: { builtIn: VirtualRoute[]; mine: VirtualRoute[] }; routeId: string; onRideRoute: (id: string) => void;
}

// Plaene, Strecken und Baukasten erst bei Bedarf laden (nicht im Start-Bundle)
const PlansPanel = lazyScreen(() => import("./PlansPanel").then((m) => m.PlansPanel));
const RoutesPanel = lazyScreen(() => import("./RoutesPanel").then((m) => m.RoutesPanel));
const WorkoutPreviewDialog = lazyScreen(() => import("./WorkoutPreviewDialog").then((m) => m.WorkoutPreviewDialog));
const WorkoutBuilder = lazyScreen(() => import("./WorkoutBuilder").then((m) => m.WorkoutBuilder));
export const preloadTrainingPanels = () => Promise.all([PlansPanel, RoutesPanel, WorkoutBuilder].map((c) => c.preload())).then(() => {});

type View = "workouts" | "plans" | "routes" | "builder";
const VIEWS: { id: View; label: string }[] = [
  { id: "workouts", label: "Workouts" }, { id: "plans", label: "Pläne" }, { id: "routes", label: "Strecken" }, { id: "builder", label: "Baukasten" },
];

export function Chillies({ n, size = "1em" }: { n: number; size?: string }) {
  return (
    <span className="chillies" style={{ fontSize: size }} aria-label={`${n} von 5 Chilis`} title={`Anstrengung ${n}/5`}>
      {[1, 2, 3, 4, 5].map((i) => <IconChili key={i} on={i <= n} />)}
    </span>
  );
}

/** Trainings: Kollektion, Plaene, Strecken und Baukasten. */
export function TrainingsScreen(props: Props) {
  const [view, setView] = useState<View>("workouts");
  const [editId, setEditId] = useState<string | null>(null);
  const { profile, onChange, workouts, ftp } = props;
  const openBuilder = (id: string | null) => { setEditId(id); setView("builder"); };
  return (
    <div className="trainings">
      <nav className="subtabs" role="tablist" aria-label="Trainings-Bereiche">
        {VIEWS.map((v) => <button key={v.id} role="tab" aria-selected={view === v.id} className={view === v.id ? "subtab on" : "subtab"} onClick={() => { setView(v.id); if (v.id === "builder") setEditId(null); }}>{v.label}</button>)}
      </nav>
      <Suspense fallback={<p className="muted">Lade…</p>}>
        {view === "workouts" && <WorkoutList {...props} onEdit={openBuilder} />}
        {view === "plans" && <PlansPanel profile={profile} rides={props.rides} workouts={workouts} ftp={ftp} onChange={onChange} onRide={props.onRide} />}
        {view === "routes" && <RoutesPanel routes={props.routes} routeId={props.routeId} onRide={props.onRideRoute} />}
        {view === "builder" && <WorkoutBuilder key={editId ?? "new"} profile={profile} ftp={ftp} editId={editId} onChange={onChange}
          onRide={props.onRide} onDone={() => setView("workouts")} />}
      </Suspense>
    </div>
  );
}

function WorkoutList({ workouts, ftp, weightKg, fuelPrefs, selectedId, onRide, onEdit, profile, onChange, rides }: Props & { onEdit: (id: string | null) => void }) {
  // Zwei unabhaengige Filter: Dauer UND Trainingsart (kombinierbar), dazu Anstrengung und Suche
  const [dur, setDur] = useState<string>("all");
  const [type, setType] = useState<string>("all");
  const [chili, setChili] = useState<Set<number>>(new Set());
  const [q, setQ] = useState("");
  const all = useMemo(() => workouts.filter((w) => w.steps.length > 0), [workouts]);

  // Beratung: passt das Training zur heutigen Form, was bewirkt es? (alles lokal aus den eigenen Fahrten)
  const form = useMemo(() => formContext(rides, all), [rides, all]);
  const advice = useMemo(() => new Map(all.map((w) => [w.id, workoutAdvice(w, form)])), [all, form]);
  const [fitting, setFitting] = useState(false);
  const isFitting = (w: Workout) => { const f = advice.get(w.id)?.fit; return f === "ideal" || f === "good"; };
  const list = useMemo(() => {
    const l = filterWorkouts(all, { duration: dur, type, chillies: chili, query: q });
    if (!fitting) return l;
    const order = { ideal: 0, good: 1, caution: 2, avoid: 3 };
    return l.filter(isFitting).sort((a, b) => order[advice.get(a.id)!.fit] - order[advice.get(b.id)!.fit]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, dur, type, chili, q, fitting, advice]);

  const typeCols = COLLECTIONS.filter((c) => !c.auto);
  const durCols = COLLECTIONS.filter((c) => c.auto);
  // Zaehler je Knopf: wie viele Trainings mit der jeweils anderen Auswahl uebrig bleiben
  const countDur = (id: string) => filterWorkouts(all, { duration: id, type }).length;
  const countType = (id: string) => filterWorkouts(all, { duration: dur, type: id }).length;
  const toggleChili = (n: number) => setChili((s) => { const x = new Set(s); x.has(n) ? x.delete(n) : x.add(n); return x; });
  const free = workouts.find((w) => w.steps.length === 0);
  const mineCount = all.filter((w) => w.custom).length;
  const filtered = dur !== "all" || type !== "all" || chili.size > 0 || q.trim() !== "" || fitting;
  const resetFilters = () => { setDur("all"); setType("all"); setChili(new Set()); setQ(""); setFitting(false); };
  const label = (id: string) => { const c = COLLECTIONS.find((x) => x.id === id); return c ? `${c.icon} ${c.name}` : id === "mine" ? "⭐ Meine" : id; };
  const removeCustom = (id: string) => onChange({ ...profile, customWorkouts: (profile.customWorkouts ?? []).filter((w) => w.id !== id) });
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const previewW = preview ? all.find((w) => w.id === preview) : undefined;
  // Karten sind memoisiert: Aktionen ueber einen stabilen Rueckruf, der immer die aktuellen Handler nutzt
  const handlers = useRef({ onRide, onEdit, removeCustom });
  handlers.current = { onRide, onEdit, removeCustom };
  const act = useCallback((kind: CardAction, id: string) => {
    const h = handlers.current;
    if (kind === "preview") setPreview(id);
    else if (kind === "ride") h.onRide(id);
    else if (kind === "edit") h.onEdit(id);
    else if (kind === "copy") h.onEdit(`copy:${id}`);
    else if (kind === "askDel") setConfirmDel(id);
    else if (kind === "cancelDel") setConfirmDel(null);
    else { h.removeCustom(id); setConfirmDel(null); }
  }, []);
  const [importNote, setImportNote] = useState<{ ok: boolean; text: string } | null>(null);
  /** Trainingsdateien (ZWO/MRC/ERG) als eigene Workouts uebernehmen – alles lokal, nichts wird gesendet */
  const importFiles = async (files: File[]) => {
    let p = profile;
    const done: Workout[] = [], failed: string[] = [], notes = new Set<string>();
    for (const f of files.slice(0, 20)) {
      if (f.size > MAX_WORKOUT_FILE_CHARS) { failed.push(`${f.name}: zu groß`); continue; }
      const r = parseWorkoutFile(await f.text(), f.name, { ftp, source: "Datei" });
      if (r.ok) { p = upsertCustomWorkout(p, r.workout); done.push(r.workout); r.warnings.forEach((w) => notes.add(w)); }
      else failed.push(`${f.name}: ${r.error}`);
    }
    if (done.length) onChange(p);
    const parts = [
      done.length ? `${done.length === 1 ? `„${done[0]!.name}“` : `${done.length} Trainings`} übernommen (unter ⭐ Meine).` : "",
      ...notes, ...failed,
    ].filter(Boolean);
    setImportNote({ ok: failed.length === 0, text: parts.join(" ") });
    if (done.length === 1) setPreview(done[0]!.id);
  };

  return (
    <>
      <div className="toolbar">
        <h2>Trainings</h2>
        <span className="muted">{all.length} Workouts · in % deiner FTP ({ftp} W)</span>
        <span className="spacer" />
        <input className="search" type="search" placeholder="Suchen…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Trainings durchsuchen" />
        {free && <button className="btn" onClick={() => onRide(free.id)}>Freies Fahren</button>}
        <button className="btn" onClick={() => onEdit(null)}>＋ Eigenes Workout</button>
        <label className="btn" title="Trainingsdatei aus TrainingPeaks, intervals.icu, Zwift oder TrainerRoad (ZWO, MRC, ERG)">
          📄 Datei importieren
          <input type="file" accept=".zwo,.mrc,.erg,.xml,.txt" multiple hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) void importFiles(f); }} aria-label="Trainingsdatei importieren (ZWO, MRC, ERG)" />
        </label>
      </div>
      {importNote && (
        <p className={`notice ${importNote.ok ? "ok" : "warn"}`} role="status">
          {importNote.text} <button className="btn sm" onClick={() => setImportNote(null)}>OK</button>
        </p>
      )}

      <div className="form-advice" role="group" aria-label="Passend zur Form">
        <FormLine form={form} />
        <span className="muted small">· empfohlen: <b>{TRAINING_FOCUS_LABEL[form.suggested]}</b></span>
        <span className="spacer" />
        <button className={`filter ${fitting ? "on" : ""}`} aria-pressed={fitting} onClick={() => setFitting(!fitting)}
          title="Nur Trainings, die heute zu deiner Form passen – die besten zuerst">✓ Passend zu meiner Form <span className="muted">{all.filter(isFitting).length}</span></button>
      </div>

      <div className="col-groups">
        <div className="filters" role="group" aria-label="Dauer">
          <span className="muted small filter-label">Dauer:</span>
          <button className={`filter ${dur === "all" ? "on" : ""}`} aria-pressed={dur === "all"} onClick={() => setDur("all")}>Alle <span className="muted">{countDur("all")}</span></button>
          {durCols.map((c) => <button key={c.id} className={`filter ${dur === c.id ? "on" : ""}`} aria-pressed={dur === c.id} onClick={() => setDur(c.id)}>{c.icon} {c.name} <span className="muted">{countDur(c.id)}</span></button>)}
          <button className={`filter ${dur === "mine" ? "on" : ""}`} aria-pressed={dur === "mine"} onClick={() => setDur("mine")}>⭐ Meine <span className="muted">{countDur("mine")}</span></button>
        </div>
        <div className="filters" role="group" aria-label="Trainingsart">
          <span className="muted small filter-label">Art:</span>
          <button className={`filter ${type === "all" ? "on" : ""}`} aria-pressed={type === "all"} onClick={() => setType("all")}>Alle Arten <span className="muted">{countType("all")}</span></button>
          {typeCols.map((c) => { const n = countType(c.id); return <button key={c.id} className={`filter ${type === c.id ? "on" : ""} ${n === 0 && type !== c.id ? "empty" : ""}`} aria-pressed={type === c.id} onClick={() => setType(c.id)} title={c.description}>{c.icon} {c.name} <span className="muted">{n}</span></button>; })}
        </div>
        <div className="filters" role="group" aria-label="Anstrengung">
          <span className="muted small">Anstrengung <InfoLink topic="chillies" label="Anstrengung in Chilis" />:</span>
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} className={`filter chili-f ${chili.has(n) ? "on" : ""}`} onClick={() => toggleChili(n)} aria-pressed={chili.has(n)}><Chillies n={n} size=".8em" /></button>
          ))}
        </div>
      </div>

      {filtered && (
        <p className="filter-summary" role="status">
          <b>{list.length}</b> {list.length === 1 ? "Training" : "Trainings"}
          {dur !== "all" && <> · {label(dur)}</>}
          {type !== "all" && <> · {label(type)} <span className="muted">– {COLLECTIONS.find((c) => c.id === type)?.description}</span>{COLLECTION_TOPIC[type] && <> <InfoLink topic={COLLECTION_TOPIC[type]!} label={`Theorie zu ${label(type)}`} /></>}</>}
          {chili.size > 0 && <> · Anstrengung {[...chili].sort().join(", ")}</>}
          {q.trim() && <> · „{q.trim()}“</>}
          {fitting && <> · passend zur Form</>}
          <button className="btn sm" onClick={resetFilters}>Filter zurücksetzen</button>
        </p>
      )}
      {dur === "mine" && mineCount === 0 && <p className="muted">Noch keine eigenen Workouts – im Baukasten per Drag &amp; Drop zusammenstellen.</p>}

      <div className="wo-grid">
        {list.map((w) => (
          <WorkoutCard key={w.id} w={w} selected={w.id === selectedId} ftp={ftp} weightKg={weightKg} fuelPrefs={fuelPrefs}
            advice={advice.get(w.id)} confirming={confirmDel === w.id} act={act} />
        ))}
        {previewW && (
          <Suspense fallback={null}>
            <WorkoutPreviewDialog workout={previewW} ftp={ftp} weightKg={weightKg} fuelPrefs={fuelPrefs} form={form} chillies={<Chillies n={workoutInfo(previewW).chillies} />}
              onClose={() => setPreview(null)} onRide={(id) => { setPreview(null); onRide(id); }} onEdit={(id) => { setPreview(null); onEdit(id); }} />
          </Suspense>
        )}
        {list.length === 0 && !(dur === "mine" && mineCount === 0) && (
          <p className="muted">Keine Trainings für diese Kombination. <button className="btn sm" onClick={resetFilters}>Filter zurücksetzen</button></p>
        )}
      </div>
    </>
  );
}

type CardAction = "preview" | "ride" | "edit" | "copy" | "askDel" | "del" | "cancelDel";
interface CardProps { w: Workout; selected: boolean; ftp: number; weightKg: number; fuelPrefs?: FuelPrefs; advice?: WorkoutAdvice; confirming: boolean; act: (kind: CardAction, id: string) => void }

/** Eine Trainings-Karte – memoisiert, damit Vorschau, Hinweise und Filter-Eingaben nicht alle ~150 Karten neu zeichnen */
const WorkoutCard = memo(function WorkoutCard({ w, selected, ftp, weightKg, fuelPrefs, advice, confirming, act }: CardProps) {
  const i = workoutInfo(w);
  return (
    <article className={`wo-card ${selected ? "selected" : ""}`}>
      <button className="wo-open" onClick={() => act("preview", w.id)} aria-label={`Vorschau: ${w.name}`} title="Vorschau öffnen">
        <header>
          <strong>{w.name}</strong>
          <Chillies n={i.chillies} />
        </header>
        <WorkoutProfile workout={w} elapsed={0} ftp={ftp} height={52} />
      </button>
      {advice && <FitBadge advice={advice} />}
      <div className="wo-meta">
        <span><b>{fmtHours(i.durationSec)}</b></span>
        <span>TSS <b>{Math.round(i.tss)}</b></span>
        <span>IF <b>{fmtNum(i.intensityFactor, 2)}</b></span>
      </div>
      {w.description && <p className="small muted">{w.description}</p>}
      {w.science && <p className="small wo-science" title="Wissenschaftliche Einordnung">📚 {w.science}</p>}
      <p className="small wo-fuel" title="Verpflegung während des Trainings">🍌 {fuelPlanForWorkout(w, { ftp, weightKg, prefs: fuelPrefs }).headline}</p>
      <div className="wo-tags">
        {i.collections.map((c) => { const cc = COLLECTIONS.find((x) => x.id === c); return cc ? <span key={c} className="chip">{cc.icon} {cc.name}</span> : null; })}
      </div>
      <div className="row-btns">
        <button className="btn primary" onClick={() => act("ride", w.id)}>{selected ? "Ausgewählt – fahren" : "Fahren"}</button>
        {w.custom && <button className="btn" onClick={() => act("edit", w.id)}>Bearbeiten</button>}
        {w.custom && (confirming
          ? <span className="confirm">Löschen? <button className="btn sm danger" onClick={() => act("del", w.id)}>Ja</button><button className="btn sm" onClick={() => act("cancelDel", w.id)}>Nein</button></span>
          : <button className="btn danger" onClick={() => act("askDel", w.id)} aria-label={`${w.name} löschen`}>Löschen</button>)}
        {!w.custom && <button className="btn" onClick={() => act("copy", w.id)} title="Als Vorlage im Baukasten öffnen">Anpassen</button>}
        <button className="btn ghost" onClick={() => act("preview", w.id)}>Vorschau</button>
      </div>
    </article>
  );
}, (a, b) => a.w === b.w && a.selected === b.selected && a.ftp === b.ftp && a.weightKg === b.weightKg && a.fuelPrefs === b.fuelPrefs
  && a.confirming === b.confirming && a.act === b.act && a.advice?.fit === b.advice?.fit && a.advice?.fitText === b.advice?.fitText);
