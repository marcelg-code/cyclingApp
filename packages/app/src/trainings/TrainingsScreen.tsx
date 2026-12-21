import { useMemo, useState } from "react";
import { COLLECTIONS, fuelPlanForWorkout, workoutInfo, workoutsInCollection, type FuelPrefs, type Workout } from "@rideapp/core";
import { WorkoutProfile } from "../ride/WorkoutProfile";
import { fmtHours, fmtNum } from "../theme";
import { IconChili } from "../components/icons";

interface Props { workouts: Workout[]; ftp: number; weightKg: number; fuelPrefs?: FuelPrefs; selectedId: string; onRide: (id: string) => void }

export function Chillies({ n, size = "1em" }: { n: number; size?: string }) {
  return (
    <span className="chillies" style={{ fontSize: size }} aria-label={`${n} von 5 Chilis`} title={`Anstrengung ${n}/5`}>
      {[1, 2, 3, 4, 5].map((i) => <IconChili key={i} on={i <= n} />)}
    </span>
  );
}

/** Trainingskollektion: Kategorien, Dauer, Anstrengung (Chilis). */
export function TrainingsScreen({ workouts, ftp, weightKg, fuelPrefs, selectedId, onRide }: Props) {
  const [col, setCol] = useState<string>("all");
  const [chili, setChili] = useState<Set<number>>(new Set());
  const [q, setQ] = useState("");
  const all = useMemo(() => workouts.filter((w) => w.steps.length > 0), [workouts]);

  const list = useMemo(() => {
    const base = col === "all" ? all : workoutsInCollection(col, all);
    const term = q.trim().toLowerCase();
    return base.filter((w) => (chili.size === 0 || chili.has(workoutInfo(w).chillies))
      && (!term || w.name.toLowerCase().includes(term) || (w.description ?? "").toLowerCase().includes(term)));
  }, [all, col, chili, q]);

  const typeCols = COLLECTIONS.filter((c) => !c.auto);
  const durCols = COLLECTIONS.filter((c) => c.auto);
  const count = (id: string) => workoutsInCollection(id, all).length;
  const toggleChili = (n: number) => setChili((s) => { const x = new Set(s); x.has(n) ? x.delete(n) : x.add(n); return x; });
  const free = workouts.find((w) => w.steps.length === 0);

  return (
    <div className="trainings">
      <div className="toolbar">
        <h2>Trainings</h2>
        <span className="muted">{all.length} Workouts · in % deiner FTP ({ftp} W)</span>
        <span className="spacer" />
        <input className="search" type="search" placeholder="Suchen…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Trainings durchsuchen" />
        {free && <button className="btn" onClick={() => onRide(free.id)}>Freies Fahren</button>}
      </div>

      <div className="col-groups">
        <div className="filters" role="group" aria-label="Dauer">
          <button className={`filter ${col === "all" ? "on" : ""}`} onClick={() => setCol("all")}>Alle <span className="muted">{all.length}</span></button>
          {durCols.map((c) => <button key={c.id} className={`filter ${col === c.id ? "on" : ""}`} onClick={() => setCol(c.id)}>{c.icon} {c.name} <span className="muted">{count(c.id)}</span></button>)}
        </div>
        <div className="filters" role="group" aria-label="Trainingsart">
          {typeCols.map((c) => <button key={c.id} className={`filter ${col === c.id ? "on" : ""}`} onClick={() => setCol(c.id)} title={c.description}>{c.icon} {c.name} <span className="muted">{count(c.id)}</span></button>)}
        </div>
        <div className="filters" role="group" aria-label="Anstrengung">
          <span className="muted small">Anstrengung:</span>
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} className={`filter chili-f ${chili.has(n) ? "on" : ""}`} onClick={() => toggleChili(n)} aria-pressed={chili.has(n)}><Chillies n={n} size=".8em" /></button>
          ))}
        </div>
      </div>

      {col !== "all" && <p className="muted">{COLLECTIONS.find((c) => c.id === col)?.description}</p>}

      <div className="wo-grid">
        {list.map((w) => {
          const i = workoutInfo(w);
          return (
            <article key={w.id} className={`wo-card ${w.id === selectedId ? "selected" : ""}`}>
              <header>
                <strong>{w.name}</strong>
                <Chillies n={i.chillies} />
              </header>
              <WorkoutProfile workout={w} elapsed={0} ftp={ftp} height={52} />
              <div className="wo-meta">
                <span><b>{fmtHours(i.durationSec)}</b></span>
                <span>TSS <b>{Math.round(i.tss)}</b></span>
                <span>IF <b>{fmtNum(i.intensityFactor, 2)}</b></span>
              </div>
              {w.description && <p className="small muted">{w.description}</p>}
              <p className="small wo-fuel" title="Verpflegung während des Trainings">🍌 {fuelPlanForWorkout(w, { ftp, weightKg, prefs: fuelPrefs }).headline}</p>
              <div className="wo-tags">
                {i.collections.map((c) => { const cc = COLLECTIONS.find((x) => x.id === c); return cc ? <span key={c} className="chip">{cc.icon} {cc.name}</span> : null; })}
              </div>
              <button className="btn primary" onClick={() => onRide(w.id)}>{w.id === selectedId ? "Ausgewählt – fahren" : "Fahren"}</button>
            </article>
          );
        })}
        {list.length === 0 && <p className="muted">Keine Trainings für diese Auswahl.</p>}
      </div>
    </div>
  );
}
