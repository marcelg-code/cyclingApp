import { useMemo, useRef, useState, type DragEvent } from "react";
import {
  BUILDER_PRESETS, COLLECTIONS, CUSTOM_LIMITS, WORKOUT_LIBRARY, builderSteps, moveItem, powerZone, sanitizeWorkout, stepPercent, workoutInfo,
  type FlatStep, type UserProfile, type Workout, type WorkoutStep,
} from "@rideapp/core";
import { WorkoutProfile } from "../ride/WorkoutProfile";
import { Chillies } from "./TrainingsScreen";
import { ZONE_COLORS, fmtDur, fmtHours, fmtNum } from "../theme";

interface Props {
  profile: UserProfile;
  ftp: number;
  /** id eines eigenen Workouts zum Bearbeiten, "copy:<id>" = eingebautes als Vorlage, null = neu */
  editId: string | null;
  onChange: (p: UserProfile) => void;
  onRide: (id: string) => void;
  onDone: () => void;
  /** alle Trainings (auch die von Verbundenen) – Vorlage fuer „Anpassen“ */
  workouts?: Workout[];
}

interface Item { key: string; step: WorkoutStep }
let keySeq = 0;
const item = (step: WorkoutStep): Item => ({ key: `b${++keySeq}`, step: structuredClone(step) });
const newId = () => `my-${crypto.randomUUID().slice(0, 18)}`;
const pctOf = (s: WorkoutStep) => (s.type === "repeat" ? Math.max(...s.steps.map((x) => stepPercent(x as FlatStep))) : stepPercent(s));
const colorOf = (s: WorkoutStep) => ZONE_COLORS[powerZone(pctOf(s), 100)];
const durOf = (s: WorkoutStep): number => (s.type === "repeat" ? s.times * s.steps.reduce((a, x) => a + durOf(x), 0) : s.durationSec);

/**
 * Workout-Baukasten: Bausteine per Drag & Drop in den Ablauf ziehen und dort umsortieren (oder per Klick/Tasten).
 * Alle Ziele in % FTP; die Watt-Angaben folgen der FTP (Vorschau mit anderer FTP moeglich).
 */
export function WorkoutBuilder({ profile, ftp, editId, onChange, onRide, onDone, workouts }: Props) {
  const source = useMemo<Workout | null>(() => {
    if (!editId) return null;
    if (editId.startsWith("copy:")) { const id = editId.slice(5); return WORKOUT_LIBRARY.find((w) => w.id === id) ?? workouts?.find((w) => w.id === id && !w.custom) ?? null; }
    return (profile.customWorkouts ?? []).find((w) => w.id === editId) ?? null;
  }, [editId, profile.customWorkouts, workouts]);
  const isCopy = !!editId?.startsWith("copy:");
  const [name, setName] = useState(source ? (isCopy ? (source.author ? `${source.name} (von ${source.author})`.slice(0, 60) : `${source.name} (angepasst)`) : source.name) : "Mein Workout");
  const [description, setDescription] = useState(source?.description ?? "");
  const [collection, setCollection] = useState(source?.collections?.[0] ?? "");
  const [items, setItems] = useState<Item[]>(() => (source ? builderSteps(source.steps).map(item) : [item(BUILDER_PRESETS[0]!.step), item(BUILDER_PRESETS.at(-1)!.step)]));
  const [previewFtp, setPreviewFtp] = useState(ftp);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const dragFrom = useRef<number | null>(null);

  const draft = useMemo<Workout>(() => ({
    version: 1, id: !source || isCopy ? "my-draft" : source.id, name, custom: true, steps: items.map((i) => i.step),
    ...(description ? { description } : {}), ...(collection ? { collections: [collection] } : {}),
  }), [items, name, description, collection, source, isCopy]);
  const info = items.length ? workoutInfo(draft) : null;
  const watts = (pct: number) => Math.round((pct / 100) * previewFtp);

  const update = (i: number, step: WorkoutStep) => setItems((cur) => cur.map((x, k) => (k === i ? { ...x, step } : x)));
  const insert = (at: number, step: WorkoutStep) => setItems((cur) => (cur.length >= CUSTOM_LIMITS.maxSteps ? cur : [...cur.slice(0, at), item(step), ...cur.slice(at)]));
  const remove = (i: number) => setItems((cur) => cur.filter((_, k) => k !== i));
  const move = (from: number, to: number) => setItems((cur) => moveItem(cur, from, to));

  // ---- Drag & Drop ----
  const onDragStartPreset = (e: DragEvent, id: string) => { e.dataTransfer.setData("text/plain", `preset:${id}`); e.dataTransfer.effectAllowed = "copy"; };
  const onDragStartItem = (e: DragEvent, i: number) => { dragFrom.current = i; e.dataTransfer.setData("text/plain", `move:${i}`); e.dataTransfer.effectAllowed = "move"; };
  const overRow = (e: DragEvent, i: number) => {
    e.preventDefault();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setDropAt(e.clientY - r.top > r.height / 2 ? i + 1 : i);
  };
  const drop = (e: DragEvent, fallback: number) => {
    e.preventDefault();
    const at = dropAt ?? fallback;
    const data = e.dataTransfer.getData("text/plain");
    if (data.startsWith("preset:")) { const p = BUILDER_PRESETS.find((x) => x.id === data.slice(7)); if (p) insert(at, p.step); }
    else if (data.startsWith("move:")) { const from = Number(data.slice(5)); if (Number.isInteger(from)) move(from, at > from ? at - 1 : at); }
    setDropAt(null); dragFrom.current = null;
  };

  // Einmal gespeichert, wird dieselbe ID weiterverwendet (kein Duplikat bei „Speichern“ + „Speichern & fahren“)
  const savedId = useRef<string | null>(null);
  const save = (ride: boolean) => {
    const id = savedId.current ?? (!source || isCopy ? newId() : source.id);
    const w = sanitizeWorkout({ ...draft, id });
    if (!w) { setMsg({ ok: false, text: "Workout ungültig – bitte Dauer und Werte prüfen (max. 6 h, 60 Bausteine)." }); return; }
    const list = (profile.customWorkouts ?? []).filter((x) => x.id !== id);
    if (list.length >= CUSTOM_LIMITS.maxWorkouts) { setMsg({ ok: false, text: `Höchstens ${CUSTOM_LIMITS.maxWorkouts} eigene Workouts.` }); return; }
    onChange({ ...profile, customWorkouts: [...list, w] });
    savedId.current = id;
    if (ride) onRide(id); else { setMsg({ ok: true, text: `„${w.name}“ gespeichert – zu finden unter Workouts → ⭐ Meine.` }); }
  };

  return (
    <section className="builder" aria-label="Workout-Baukasten">
      <div className="toolbar">
        <h2>{source && !isCopy ? "Workout bearbeiten" : "Workout-Baukasten"}</h2>
        <span className="muted">Bausteine in den Ablauf ziehen · alle Ziele in % FTP</span>
        <span className="spacer" />
        <button className="btn" onClick={onDone}>Zurück</button>
        <button className="btn" onClick={() => save(false)} disabled={!items.length}>Speichern</button>
        <button className="btn primary" onClick={() => save(true)} disabled={!items.length}>Speichern &amp; fahren</button>
      </div>
      {msg && <div className={`notice ${msg.ok ? "ok" : "bad"}`} role="status">{msg.text}</div>}

      <div className="wb-meta">
        <label>Name <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></label>
        <label>Beschreibung <input value={description} maxLength={200} onChange={(e) => setDescription(e.target.value)} placeholder="optional" /></label>
        <label>Trainingsart
          <select value={collection} onChange={(e) => setCollection(e.target.value)}>
            <option value="">–</option>
            {COLLECTIONS.filter((c) => !c.auto).map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
          </select>
        </label>
        <div className="pf-field" title="Nur Vorschau: so sähen die Watt bei einer anderen FTP aus"><span>Watt-Vorschau bei FTP</span>
          <span className="wb-ftp"><input type="number" min={50} max={600} value={previewFtp} aria-label="Watt-Vorschau bei FTP" onChange={(e) => setPreviewFtp(Math.max(50, Math.min(600, Number(e.target.value) || ftp)))} /> W
            {previewFtp !== ftp && <button className="btn sm" onClick={() => setPreviewFtp(ftp)}>meine FTP ({ftp} W)</button>}</span>
        </div>
      </div>

      <div className="wb-preview panel">
        {items.length ? <WorkoutProfile workout={draft} elapsed={0} ftp={previewFtp} height={90} /> : <p className="muted">Noch leer – Bausteine hierher ziehen.</p>}
        {info && (
          <div className="wo-meta">
            <span><b>{fmtHours(info.durationSec)}</b></span><span>TSS <b>{Math.round(info.tss)}</b></span>
            <span>IF <b>{fmtNum(info.intensityFactor, 2)}</b></span><span>NP ≈ <b>{watts(info.intensityFactor * 100)} W</b></span><Chillies n={info.chillies} />
          </div>
        )}
      </div>

      <div className="wb-body">
        <aside className="wb-palette" aria-label="Bausteine">
          <h3>Bausteine</h3>
          {BUILDER_PRESETS.map((p) => (
            <button key={p.id} className="wb-preset" draggable onDragStart={(e) => onDragStartPreset(e, p.id)} onClick={() => insert(items.length, p.step)}
              style={{ borderLeftColor: colorOf(p.step) }} title="Ziehen oder klicken zum Anhängen" aria-label={`Baustein ${p.name} anhängen`}>
              <span>{p.icon} {p.name}</span>
              <small className="muted">{p.step.type === "repeat" ? `${p.step.times} ×` : `${Math.round(pctOf(p.step))} %`}</small>
            </button>
          ))}
        </aside>

        <ol className="wb-list" onDragOver={(e) => { e.preventDefault(); if (!items.length) setDropAt(0); }} onDrop={(e) => drop(e, items.length)} onDragLeave={(e) => { if (e.currentTarget === e.target) setDropAt(null); }} aria-label="Ablauf">
          {items.map((it, i) => (
            <li key={it.key} className={`wb-item ${dropAt === i ? "drop-before" : ""} ${dropAt === i + 1 && i === items.length - 1 ? "drop-after" : ""}`}
              draggable onDragStart={(e) => onDragStartItem(e, i)} onDragOver={(e) => overRow(e, i)} onDragEnd={() => setDropAt(null)}
              style={{ borderLeftColor: colorOf(it.step) }}>
              <span className="wb-grip" aria-hidden="true">⠿</span>
              <StepEditor step={it.step} onChange={(s) => update(i, s)} watts={watts} />
              <span className="wb-dur muted small">{fmtDur(durOf(it.step))}</span>
              <span className="wb-actions">
                <button className="btn sm" onClick={() => move(i, i - 1)} disabled={i === 0} aria-label="Nach oben">↑</button>
                <button className="btn sm" onClick={() => move(i, i + 1)} disabled={i === items.length - 1} aria-label="Nach unten">↓</button>
                <button className="btn sm" onClick={() => insert(i + 1, it.step)} aria-label="Duplizieren">⧉</button>
                <button className="btn sm danger" onClick={() => remove(i)} aria-label="Entfernen">✕</button>
              </span>
            </li>
          ))}
          <li className={`wb-drop ${dropAt === items.length ? "on" : ""}`} onDragOver={(e) => { e.preventDefault(); setDropAt(items.length); }}>
            Baustein hierher ziehen
          </li>
        </ol>
      </div>
    </section>
  );
}

/** Eingabe einer Dauer in Minuten und Sekunden. */
function DurInput({ sec, onChange, label }: { sec: number; onChange: (s: number) => void; label: string }) {
  const m = Math.floor(sec / 60), s = sec % 60;
  const set = (mm: number, ss: number) => onChange(Math.max(CUSTOM_LIMITS.minSec, Math.min(CUSTOM_LIMITS.maxSec, Math.round(mm) * 60 + Math.round(ss))));
  return (
    <span className="wb-dur-in" role="group" aria-label={label}>
      <input type="number" min={0} max={240} value={m} onChange={(e) => set(Number(e.target.value) || 0, s)} aria-label={`${label} Minuten`} /> min
      <input type="number" min={0} max={59} step={5} value={s} onChange={(e) => set(m, Number(e.target.value) || 0)} aria-label={`${label} Sekunden`} /> s
    </span>
  );
}
function PctInput({ pct, onChange, watts, label }: { pct: number; onChange: (p: number) => void; watts: (p: number) => number; label: string }) {
  return (
    <span className="wb-pct">
      <input type="number" min={0} max={CUSTOM_LIMITS.maxPct} step={1} value={pct} onChange={(e) => onChange(Math.max(0, Math.min(CUSTOM_LIMITS.maxPct, Number(e.target.value) || 0)))} aria-label={`${label} in % FTP`} />
      % <span className="muted small">= {watts(pct)} W</span>
    </span>
  );
}

function StepEditor({ step, onChange, watts }: { step: WorkoutStep; onChange: (s: WorkoutStep) => void; watts: (p: number) => number }) {
  if (step.type === "repeat") {
    const [a, b] = step.steps as [FlatStep, FlatStep | undefined];
    const setPart = (k: number, s: FlatStep) => onChange({ ...step, steps: step.steps.map((x, j) => (j === k ? s : x)) });
    return (
      <div className="wb-edit">
        <span className="wb-times"><input type="number" min={1} max={CUSTOM_LIMITS.maxTimes} value={step.times} onChange={(e) => onChange({ ...step, times: Math.max(1, Math.min(CUSTOM_LIMITS.maxTimes, Number(e.target.value) || 1)) })} aria-label="Wiederholungen" /> ×</span>
        {a && a.type === "steady" && <span className="wb-part"><b>{a.label ?? "Belastung"}</b> <DurInput sec={a.durationSec} onChange={(d) => setPart(0, { ...a, durationSec: d })} label="Belastung Dauer" /> <PctInput pct={a.percentFtp} onChange={(p) => setPart(0, { ...a, percentFtp: p })} watts={watts} label="Belastung" /></span>}
        {b && b.type === "steady" && <span className="wb-part"><b>{b.label ?? "Erholung"}</b> <DurInput sec={b.durationSec} onChange={(d) => setPart(1, { ...b, durationSec: d })} label="Erholung Dauer" /> <PctInput pct={b.percentFtp} onChange={(p) => setPart(1, { ...b, percentFtp: p })} watts={watts} label="Erholung" /></span>}
      </div>
    );
  }
  return (
    <div className="wb-edit">
      <input className="wb-label" value={step.label ?? ""} maxLength={40} placeholder="Name" onChange={(e) => onChange({ ...step, label: e.target.value })} aria-label="Name des Abschnitts" />
      <DurInput sec={step.durationSec} onChange={(d) => onChange({ ...step, durationSec: d })} label="Dauer" />
      {step.type === "steady"
        ? <PctInput pct={step.percentFtp} onChange={(p) => onChange({ ...step, percentFtp: p })} watts={watts} label="Ziel" />
        : <span className="wb-ramp"><PctInput pct={step.fromPercent} onChange={(p) => onChange({ ...step, fromPercent: p })} watts={watts} label="Von" /> → <PctInput pct={step.toPercent} onChange={(p) => onChange({ ...step, toPercent: p })} watts={watts} label="Bis" /></span>}
      <span className="wb-cad"><input type="number" min={0} max={150} value={step.cadence ?? ""} placeholder="–" onChange={(e) => { const v = Number(e.target.value); onChange(v >= 40 ? { ...step, cadence: Math.min(150, v) } : (({ cadence: _c, ...rest }) => rest)(step)); }} aria-label="Zielkadenz" /> rpm</span>
    </div>
  );
}
