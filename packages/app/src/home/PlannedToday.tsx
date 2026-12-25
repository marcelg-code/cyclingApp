import { useEffect, useMemo, useState } from "react";
import { parseWorkoutFile, workoutInfo, type Workout } from "@rideapp/core";
import { desktopApi, isDesktop, type IntervalsPlanned } from "../desktop/api";
import { fmtDur } from "../theme";
import { localIsoDay } from "../trainings/workoutImport";

/** So weit voraus nach der naechsten geplanten Einheit suchen (Tage, inkl. heute) */
const LOOKAHEAD_DAYS = 7;

interface Item { p: IntervalsPlanned; workout: Workout | null }

/** Geplante Einheit → eigenes Workout (ID je Kalender-Eintrag, damit Wiederholen dieselbe Einheit trifft) */
export function plannedWorkout(p: IntervalsPlanned): Workout | null {
  if (!p.zwo) return null;
  const r = parseWorkoutFile(p.zwo, `${p.name}.zwo`, { id: `my-plan-${p.id}`, source: "intervals.icu" });
  if (!r.ok) return null;
  return { ...r.workout, name: p.name.slice(0, 60) || r.workout.name };
}

const dayLabel = (iso: string, today: string) => {
  if (iso === today) return "Heute";
  const d = new Date(`${iso}T12:00:00`);
  const tomorrow = localIsoDay(Date.now() + 86_400_000);
  return iso === tomorrow ? "Morgen" : d.toLocaleDateString("de-DE", { weekday: "long", day: "2-digit", month: "2-digit" });
};

/**
 * „Heute geplant“: Einheiten aus dem intervals.icu-Kalender – dort landen auch Trainings aus TrainingPeaks,
 * wenn der Kalender verbunden ist. Nur Desktop-App und nur, wenn intervals.icu verbunden ist; der Schluessel bleibt im Dienst.
 */
export function PlannedToday({ ftp, onPreview, onRide, onFree }: { ftp: number; onPreview: (w: Workout) => void; onRide: (w: Workout) => void; onFree: () => void }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const today = localIsoDay(Date.now());
  useEffect(() => {
    if (!isDesktop()) return;
    let off = false;
    void (async () => {
      try {
        const st = await desktopApi.status();
        if (!st.intervals?.connected) return;
        const { planned } = await desktopApi.intervalsPlanned(today, localIsoDay(Date.now() + (LOOKAHEAD_DAYS - 1) * 86_400_000));
        if (!off) setItems(planned.map((p) => ({ p, workout: plannedWorkout(p) })));
      } catch (e) {
        if (!off) setErr((e as Error).message || "intervals.icu nicht erreichbar");
      }
    })();
    return () => { off = true; };
  }, [today]);

  const shown = useMemo(() => {
    if (!items?.length) return [];
    const todays = items.filter((i) => i.p.date === today);
    return todays.length ? todays : items.filter((i) => i.p.date > today).slice(0, 1);
  }, [items, today]);

  if (err) return <section className="panel home-planned" aria-label="Geplante Einheiten"><p className="muted small">Geplante Einheiten von intervals.icu konnten nicht geladen werden: {err}</p></section>;
  if (!items) return null;
  return (
    <section className="panel home-planned" aria-label="Geplante Einheiten">
      <div className="hs-head"><span className="dev-sub">📅 Geplant · intervals.icu / TrainingPeaks</span><span className="muted small">{shown[0] ? dayLabel(shown[0].p.date, today) : `nächste ${LOOKAHEAD_DAYS} Tage`}</span></div>
      {shown.length === 0 && <p className="muted small">In den nächsten {LOOKAHEAD_DAYS} Tagen ist nichts geplant.</p>}
      {shown.map(({ p, workout }) => {
        const info = workout ? workoutInfo(workout) : null;
        const dur = info?.durationSec ?? p.durationSec;
        return (
          <div key={p.id} className="hp-item">
            {workout ? (
              <button className="hs-workout hs-preview" onClick={() => onPreview(workout)} title="Aufbau des Trainings ansehen">
                <b>{p.name}</b><span className="muted"> · {fmtDur(dur)}{p.load ? ` · ${p.load} TSS` : info ? ` · ${Math.round(info.tss)} TSS` : ""}</span><span className="hs-more">Aufbau ›</span>
              </button>
            ) : (
              <p className="hs-workout"><b>{p.name}</b>{dur > 0 && <span className="muted"> · {fmtDur(dur)}</span>}</p>
            )}
            {p.description && <p className="muted small hp-desc">{p.description}</p>}
            <div className="row-btns">
              {workout
                ? <button className="btn primary" onClick={() => onRide(workout)} title={`Ziele in % deiner FTP (${ftp} W)`}>▶ Geplante Einheit fahren</button>
                : <><span className="muted small">Ohne Intervall-Schritte – frei fahren?</span><button className="btn" onClick={onFree}>Freies Fahren</button></>}
            </div>
          </div>
        );
      })}
    </section>
  );
}
