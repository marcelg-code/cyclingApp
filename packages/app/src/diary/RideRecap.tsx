import { useMemo } from "react";
import { levelFor, totals, weeklyChallenges, weeklyGoalLabel, weeklyGoalValue, isoWeek, type RideRecord, type UserProfile } from "@rideapp/core";
import { weekGoal } from "../trainings/planWeek";
import { useLiveQuery } from "../useLive";
import { db, type StoredAchievement } from "../db";
import { fmtNum } from "../theme";

/** Bilanz einer frischen Fahrt (bis 12 h danach): Tropfen, Level-Fortschritt, Erfolge, Wochenziel, Challenges. */
export function RideRecap({ ride, rides, profile }: { ride: RideRecord; rides: RideRecord[]; profile: UserProfile }) {
  const ach = useLiveQuery<StoredAchievement[]>(() => db.achievements.where("rideId").equals(ride.id).toArray(), [ride.id], []);
  const data = useMemo(() => {
    const before = rides.filter((r) => r.startedAt < ride.startedAt);
    const dropsBefore = totals(before).drops;
    const lvBefore = levelFor(dropsBefore), lvAfter = levelFor(dropsBefore + ride.drops);
    const wk = isoWeek(ride.startedAt);
    const { goal, source, target } = weekGoal(profile, rides, ride.startedAt);
    const week = rides.filter((r) => isoWeek(r.startedAt) === wk && r.startedAt <= ride.startedAt);
    const goalDone = goal ? week.reduce((s, r) => s + weeklyGoalValue(r, goal), 0) : 0;
    const ch = weeklyChallenges(rides.filter((r) => r.startedAt <= ride.startedAt), ride.startedAt, target);
    return { lvBefore, lvAfter, goal, goalDone, ch, source };
  }, [rides, ride, profile]);
  if (ride.source === "demo" || Date.now() - ride.startedAt > 12 * 3600_000) return null;
  const { lvBefore, lvAfter, goal, goalDone, ch, source } = data;
  const up = lvAfter.level > lvBefore.level;
  return (
    <section className="panel recap" aria-label="Bilanz dieser Fahrt">
      <div className="rc-drops"><span className="rc-big">+{fmtNum(ride.drops)}</span><small>💧 Schweißtropfen verdient</small></div>
      <div className="rc-level">
        <b>{up ? `Level ${lvAfter.level} erreicht! 🎉` : `Level ${lvAfter.level} · ${lvAfter.title}`}</b>
        <span className="rc-bar"><i className="before" style={{ width: `${up ? 0 : lvBefore.progress * 100}%` }} /><i className="gain" style={{ width: `${(lvAfter.progress - (up ? 0 : lvBefore.progress)) * 100}%` }} /></span>
        <small className="muted">noch 💧 {fmtNum(lvAfter.toNext)} bis Level {lvAfter.level + 1}</small>
      </div>
      {goal && (
        <div className="rc-goal"><b>Wochenziel {goalDone >= goal.value ? "erreicht 🎯" : ""}</b>
          <span className="mini-bar wide"><i style={{ width: `${Math.min(100, (goalDone / goal.value) * 100)}%`, background: goalDone >= goal.value ? "#33d17a" : "#3da5ff" }} /></span>
          <small className="muted">{fmtNum(goalDone, goal.metric === "hours" ? 1 : 0)} / {weeklyGoalLabel(goal)}{source === "plan" ? " laut Plan" : ""}</small></div>
      )}
      {ch.length > 0 && <div className="rc-ch"><b>Challenges {ch.filter((c) => c.done).length}/{ch.length}</b>
        <span className="rc-dots">{ch.map((c) => <i key={c.id} className={c.done ? "on" : ""} title={`${c.title}: ${fmtNum(Math.min(c.progress, c.target))} / ${c.target} ${c.unit}`}>{c.done ? "✓" : c.icon}</i>)}</span></div>}
      {ach.length > 0 && (
        <ul className="rc-ach">{ach.map((a) => <li key={a.key}><span aria-hidden>{a.icon}</span> {a.title}{a.detail ? <small> · {a.detail}</small> : null}</li>)}</ul>
      )}
    </section>
  );
}
