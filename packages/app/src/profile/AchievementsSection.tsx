import { useMemo, useState } from "react";
import { isoWeek, weeklyGoalLabel, weeklyGoalValue, type AchievementKind, type RideRecord, type UserProfile, isRealRide } from "@rideapp/core";
import { weekGoal } from "../trainings/planWeek";
import { useLiveQuery } from "../useLive";
import { db, type StoredAchievement } from "../db";
import { fmtNum } from "../theme";

const FILTERS: { id: "all" | AchievementKind | "milestone"; label: string }[] = [
  { id: "all", label: "Alle" }, { id: "pr", label: "Bestwerte" }, { id: "level", label: "Level" }, { id: "weeklyGoal", label: "Wochenziel" }, { id: "milestone", label: "Meilensteine" },
];

/** Wochenfortschritt fuer den Track Record. */
export function WeeklyProgress({ profile, rides }: { profile: UserProfile; rides: RideRecord[] }) {
  const { goal: g, source } = weekGoal(profile, rides);
  if (!g) return null;
  const wk = isoWeek(Date.now());
  const done = rides.filter((r) => isRealRide(r) && isoWeek(r.startedAt) === wk).reduce((s, r) => s + weeklyGoalValue(r, g), 0);
  const p = Math.min(1, done / g.value);
  return (
    <div className="pc-goal weekly" aria-label="Wochenziel">
      <span>{source === "plan" ? "Wochenziel laut Plan" : "Wochenziel"}: <strong>{fmtNum(done, g.metric === "hours" ? 1 : 0)} / {weeklyGoalLabel(g)}</strong>{p >= 1 && " 🎯"}</span>
      <div className="scene-progress wide"><i style={{ width: `${p * 100}%`, background: p >= 1 ? "#33d17a" : "#3da5ff" }} /></div>
      <span className="muted">{p >= 1 ? "geschafft!" : `noch ${fmtNum(g.value - done, g.metric === "hours" ? 1 : 0)} ${g.metric === "hours" ? "h" : g.metric === "km" ? "km" : "TSS"}`}</span>
    </div>
  );
}

/** Erfolge (lokal berechnet), neueste zuerst. Geteilte sind markiert. */
export function AchievementsSection({ onOpenRide }: { onOpenRide: (id: string) => void }) {
  const list = useLiveQuery<StoredAchievement[]>(() => db.achievements.orderBy("at").reverse().toArray(), [], []);
  const [f, setF] = useState<(typeof FILTERS)[number]["id"]>("all");
  const [limit, setLimit] = useState(12);
  const shown = useMemo(() => list.filter((a) => f === "all" || a.kind === f || (f === "milestone" && (a.kind.startsWith("milestone") || a.kind === "firstRide" || a.kind === "longestRide"))), [list, f]);
  return (
    <section className="panel achievements">
      <div className="toolbar">
        <h3>Erfolge</h3>
        <span className="muted small">{list.length} insgesamt</span>
        <span className="spacer" />
        <div className="filters">
          {FILTERS.map((x) => <button key={x.id} className={`filter ${f === x.id ? "on" : ""}`} aria-pressed={f === x.id} onClick={() => { setF(x.id); setLimit(12); }}>{x.label}</button>)}
        </div>
      </div>
      {shown.length === 0 ? <p className="muted">Noch keine Erfolge{f !== "all" ? " in dieser Kategorie" : ""} – fahr los!</p> : (
        <ul className="ach-list">
          {shown.slice(0, limit).map((a) => (
            <li key={a.key}>
              <span aria-hidden>{a.icon}</span>
              <div><b>{a.title}</b><small>{new Date(a.at).toLocaleDateString("de-DE")}{a.detail ? ` · ${a.detail}` : ""}{a.sharedAt ? " · in der Community geteilt" : ""}</small></div>
              <button className="btn sm" onClick={() => onOpenRide(a.rideId)}>Fahrt</button>
            </li>
          ))}
        </ul>
      )}
      {shown.length > limit && (
        <button className="btn sm" onClick={() => setLimit((l) => l + 24)}>{Math.min(24, shown.length - limit)} weitere anzeigen ({shown.length - limit} ältere)</button>
      )}
    </section>
  );
}
