import { useLayoutEffect, useMemo, useRef } from "react";
import { weekStreakInfo, type RideRecord } from "@rideapp/core";

const DAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const DAYS_LONG = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
const DAY = 86_400_000;
/** Wochen in der Liste (sichtbar sind 4, aeltere per Scrollen) */
export const STREAK_WEEKS = 12;

/** Fahrten, die fuer die Serie zaehlen: Demo-Fahrten nur, wenn es nur Demo-Daten gibt (zum Ausprobieren) */
export function streakRides(rides: RideRecord[]): RideRecord[] {
  return rides.every((r) => r.source === "demo") ? rides : rides.filter((r) => r.source !== "demo");
}

const weeksWord = (n: number) => `${n} Woche${n === 1 ? "" : "n"}`;

/** Home: Wochen-Streak – Serie oben, darunter die Wochen als Punkte (weiß = gefahren), 🔥 = Teil der Serie. */
export function WeekStreak({ rides, now, onOpenRide }: { rides: RideRecord[]; now: number; onOpenRide: (id: string) => void }) {
  const list = useMemo(() => streakRides(rides), [rides]);
  const s = useMemo(() => weekStreakInfo(list.map((r) => r.startedAt), now, STREAK_WEEKS), [list, now]);
  const scroller = useRef<HTMLDivElement>(null);
  // neueste Woche unten sichtbar; aeltere per Scrollen nach oben
  useLayoutEffect(() => { const el = scroller.current; if (el) el.scrollTop = el.scrollHeight; }, [s]);
  const todayIdx = (new Date(now).getDay() + 6) % 7;
  const status = s.thisWeekDone
    ? { cls: "ok", text: "Diese Woche gesichert ✓" }
    : s.current > 0
      ? { cls: "warn", text: s.daysLeft === 1 ? "Heute noch fahren, sonst endet die Serie" : `Noch ${s.daysLeft} Tage: eine Fahrt hält die Serie` }
      : { cls: "", text: "Eine Fahrt diese Woche startet eine neue Serie" };
  /** Fahrten an Tag i der Woche ab `start` (Kalendertag, robust bei Sommerzeit) */
  const ridesOn = (start: number, i: number) => {
    const day = new Date(start + i * DAY + 12 * 3600_000).toDateString();
    return list.filter((r) => new Date(r.startedAt).toDateString() === day).sort((a, b) => a.startedAt - b.startedAt);
  };

  return (
    <section className="panel home-streak" aria-label="Wochen-Streak">
      <div className="hs-head"><span className="dev-sub">Wochen-Streak</span>{s.best > 0 && <small className="muted">Rekord {weeksWord(s.best)}</small>}</div>
      <div className="st-hero">
        <span className={`st-flame${s.current > 0 ? " on" : ""}`} aria-hidden>🔥</span>
        <div>
          <b className="st-num">{s.current}</b> <span className="st-unit">{s.current === 1 ? "Woche" : "Wochen"} in Folge</span>
          <small className={`st-status ${status.cls}`} role="status">{status.text}</small>
        </div>
      </div>
      <div className="st-grid" role="table" aria-label={`Fahrten der letzten ${STREAK_WEEKS} Wochen – neueste unten`}>
        <div className="st-row st-headrow" role="row"><span role="columnheader" className="st-fl"><span className="sr-only">Serie</span></span>
          {DAYS.map((d, i) => <span key={d} role="columnheader" className={`st-day${i === todayIdx ? " today" : ""}`}>{d}</span>)}</div>
        <div className="st-scroll" ref={scroller} tabIndex={0} aria-label="Wochen, nach oben scrollen für ältere">
          {s.weeks.map((w) => {
            const n = w.days.reduce((a, b) => a + b, 0);
            const kw = Number(w.week.slice(-2));
            return (
              <div key={w.week} className={`st-row${w.current ? " cur" : ""}`} role="row"
                aria-label={`${w.current ? "Diese Woche" : `KW ${kw}`}: ${n ? `${n} Fahrt${n === 1 ? "" : "en"}` : "keine Fahrt"}${w.inStreak ? " – Teil der Serie" : ""}`}>
                <span role="rowheader" className={`st-fl${w.inStreak ? " on" : w.active ? " past" : ""}`} title={w.inStreak ? "Teil der aktuellen Serie" : w.active ? "gefahren (frühere Serie)" : `KW ${kw}: keine Fahrt`}>
                  {w.active ? "🔥" : <small>{kw}</small>}
                </span>
                {w.days.map((c, i) => {
                  const future = w.current && i > todayIdx;
                  const label = `${DAYS_LONG[i]}, ${new Date(w.start + i * DAY + 12 * 3600_000).toLocaleDateString("de-DE", { day: "numeric", month: "short" })}: ${c ? `${c} Fahrt${c === 1 ? "" : "en"}` : future ? "kommt noch" : "keine Fahrt"}`;
                  const cls = `st-dot${c ? " done" : ""}${future ? " future" : ""}${w.current && i === todayIdx ? " today" : ""}`;
                  if (!c) return <span key={i} role="cell" className={cls} title={label} aria-label={label} />;
                  return (
                    <span key={i} role="cell" className="st-cell">
                      <button type="button" className={cls} title={`${label} – klicken öffnet die Fahrt`} aria-label={`${label} – Fahrt öffnen`}
                        onClick={() => { const r = ridesOn(w.start, i)[0]; if (r) onOpenRide(r.id); }} />
                    </span>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
