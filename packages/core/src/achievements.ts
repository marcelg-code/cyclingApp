import { countsForBests, isRealRide, type RideRecord } from "./aggregate";
import { levelFor } from "./gamification";
import { isoWeek } from "./calendar";
export { isoWeek };
import { allChallengesDone, planMinutes, weeklyChallenges } from "./challenges";
import type { PlanWeekTarget } from "./plans";

/**
 * Erfolge: werden lokal aus den Fahrten berechnet (rein, ohne IO) und koennen optional in die Community geteilt werden.
 * Jede Fahrt wird in zeitlicher Reihenfolge bewertet – so lassen sich Erfolge auch rueckwirkend aus der Historie bestimmen.
 * Jeder Erfolg hat einen stabilen Schluessel (key), damit er nie doppelt entsteht.
 */
export type AchievementKind = "pr" | "level" | "weeklyGoal" | "challenge" | "milestoneKm" | "milestoneHours" | "milestoneRides" | "firstRide" | "longestRide";

export interface Achievement {
  key: string;
  kind: AchievementKind;
  /** Zeitpunkt (Start der ausloesenden Fahrt) */
  at: number;
  rideId: string;
  icon: string;
  title: string;
  detail?: string;
  /** zum Vergleichen/Anzeigen, z. B. Watt, km, Level */
  value?: number;
  /** nur bei pr: Fenster in s und Bezugszeitraum */
  window?: number;
  scope?: "90d" | "all";
}

export interface WeeklyGoal { metric: "hours" | "km" | "tss"; value: number }

/** Fenster, fuer die Bestwerte als Erfolg zaehlen (5 s Sprint … 60 min). */
export const PR_WINDOWS = [5, 60, 300, 1200, 3600] as const;
/** Erst ab so vielen frueheren Werten ist ein Bestwert ein „Rekord“ (sonst waere jede der ersten Fahrten einer). */
export const PR_MIN_HISTORY = 3;
export const KM_MILESTONES = [100, 250, 500, 1000, 2500, 5000, 7500, 10_000, 15_000, 20_000, 30_000, 40_075];
export const HOUR_MILESTONES = [10, 25, 50, 100, 250, 500, 750, 1000, 1500, 2000];
export const RIDE_COUNT_MILESTONES = [10, 25, 50, 100, 200, 300, 500, 750, 1000];

const DAY = 86_400_000;
export const prWindowLabel = (s: number) => (s < 60 ? `${s} s` : s < 3600 ? `${s / 60} min` : `${s / 3600} h`);
const fmtDur = (sec: number) => { const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60); return h ? `${h} h ${String(m).padStart(2, "0")} min` : `${m} min`; };
const fmtInt = (n: number) => Math.round(n).toLocaleString("de-DE");

/** ISO-Kalenderwoche (Montag–Sonntag, Ortszeit) als "2026-W51". */

export const weeklyGoalValue = (r: RideRecord, g: WeeklyGoal) =>
  g.metric === "hours" ? r.summary.durationSec / 3600 : g.metric === "km" ? r.summary.distanceKm : r.summary.tss;
/** Wochenziel auf eine Nachkommastelle (7,5 h); ganze Zahlen ohne „,0“ */
export const roundGoal = (v: number) => Math.round(v * 10) / 10;
const fmtGoal = (v: number) => { const r = roundGoal(v); return r.toLocaleString("de-DE", { minimumFractionDigits: Number.isInteger(r) ? 0 : 1, maximumFractionDigits: 1 }); };
export const weeklyGoalLabel = (g: WeeklyGoal) => (g.metric === "hours" ? `${fmtGoal(g.value)} h` : g.metric === "km" ? `${fmtGoal(g.value)} km` : `${fmtGoal(g.value)} TSS`);

/**
 * Wochenziel, das gerade gilt: Mit Trainingsplan gibt der Plan den Umfang vor (auch in Entlastungswochen), das eigene Ziel ruht so lange.
 * In einer Pausenwoche gibt es kein Ziel.
 */
export interface ActiveGoal { goal: WeeklyGoal | null; source: "plan" | "own" | "paused" }
export function activeWeeklyGoal(own: WeeklyGoal | null | undefined, plan: PlanWeekTarget | null): ActiveGoal {
  if (plan?.paused) return { goal: null, source: "paused" };
  if (plan && plan.sessions > 0) return { goal: { metric: "hours", value: planMinutes(plan) / 60 }, source: "plan" };
  return { goal: own && own.value > 0 ? own : null, source: "own" };
}

/** Fahrten, die fuer Erfolge zaehlen: alles ausser Demo-Daten. */
export const countsForAchievements = (r: RideRecord) => isRealRide(r);

/** `planWeek`: Vorgabe des Trainingsplans zum Zeitpunkt einer Fahrt (Wochenziel und Challenges folgen dem Plan) */
export interface TimelineOptions { weeklyGoal?: WeeklyGoal | null; planWeek?: (at: number) => PlanWeekTarget | null }

/**
 * Alle Erfolge aus einer Fahrtenliste (beliebige Reihenfolge), chronologisch.
 * Inkrementell: je Fahrt nur Vergleich mit dem bisherigen Stand (Bestwerte, Summen, Level, Woche).
 */
export function achievementTimeline(rides: RideRecord[], o: TimelineOptions = {}): Achievement[] {
  const list = rides.filter(countsForAchievements).sort((a, b) => a.startedAt - b.startedAt);
  const out: Achievement[] = [];
  const allBest = new Map<number, number>(), histCount = new Map<number, number>();
  const recent: RideRecord[] = []; // fuer 90-Tage-Bestwerte
  let km = 0, sec = 0, drops = 0, count = 0, longest = 0;
  const weekSum = new Map<string, number>();
  const seen: RideRecord[] = [];
  const challengeWeeks = new Set<string>();

  for (const r of list) {
    const s = r.summary;
    const base = { at: r.startedAt, rideId: r.id };
    // 90-Tage-Fenster nachfuehren
    while (recent.length && recent[0]!.startedAt < r.startedAt - 90 * DAY) recent.shift();

    if (count === 0) out.push({ ...base, key: "first", kind: "firstRide", icon: "🚲", title: "Erste Fahrt", detail: `${fmtDur(s.durationSec)} · ${s.distanceKm.toFixed(1).replace(".", ",")} km` });

    // Bestwerte: Allzeit vor 90 Tage (pro Fenster hoechstens ein Erfolg je Fahrt)
    for (const w of countsForBests(r) ? PR_WINDOWS : []) {
      const v = s.bestEfforts[w];
      if (v == null || v <= 0) continue;
      const prevAll = allBest.get(w);
      const enough = (histCount.get(w) ?? 0) >= PR_MIN_HISTORY;
      if (enough && prevAll !== undefined && Math.round(v) > Math.round(prevAll)) { // sichtbar besser (mind. +1 W), nicht nur Nachkommastellen
        out.push({ ...base, key: `pr:all:${w}:${r.id}`, kind: "pr", scope: "all", window: w, value: v, icon: "🏆",
          title: `Neuer Allzeit-Bestwert ${prWindowLabel(w)}`, detail: `${fmtInt(v)} W (vorher ${fmtInt(prevAll)} W)` });
      } else if (enough) {
        let prev90 = 0, n90 = 0;
        for (const q of recent) { if (!countsForBests(q)) continue; const x = q.summary.bestEfforts[w]; if (x != null) { prev90 = Math.max(prev90, x); n90++; } }
        if (n90 >= PR_MIN_HISTORY && Math.round(v) > Math.round(prev90)) {
          out.push({ ...base, key: `pr:90d:${w}:${r.id}`, kind: "pr", scope: "90d", window: w, value: v, icon: "🥇",
            title: `Neuer 90-Tage-Bestwert ${prWindowLabel(w)}`, detail: `${fmtInt(v)} W (vorher ${fmtInt(prev90)} W)` });
        }
      }
      allBest.set(w, Math.max(prevAll ?? 0, v));
      histCount.set(w, (histCount.get(w) ?? 0) + 1);
    }

    // Laengste Fahrt (erst nach einigen Fahrten und ab 1 h)
    if (count >= 5 && s.durationSec >= 3600 && s.durationSec > longest) {
      out.push({ ...base, key: `longest:${r.id}`, kind: "longestRide", icon: "⏱️", value: s.durationSec, title: "Längste Fahrt bisher", detail: fmtDur(s.durationSec) });
    }
    longest = Math.max(longest, s.durationSec);

    // Wochenziel
    const planWeek = o.planWeek?.(r.startedAt) ?? null, { goal, source } = activeWeeklyGoal(o.weeklyGoal, planWeek);
    if (goal) {
      const wk = isoWeek(r.startedAt);
      const before = weekSum.get(wk) ?? 0, after = before + weeklyGoalValue(r, goal);
      if (before < goal.value && after >= goal.value) {
        out.push({ ...base, key: `weekly:${wk}`, kind: "weeklyGoal", icon: "🎯", value: goal.value, title: "Wochenziel erreicht", detail: `${source === "plan" ? `${planMinutes(planWeek!)} min laut Plan` : weeklyGoalLabel(goal)} in ${wk.replace("-W", " · KW ")}` });
      }
      weekSum.set(wk, after);
    }

    // Level und Meilensteine (Summen vorher → nachher)
    const lvBefore = levelFor(drops).level;
    const kmB = km, hB = sec / 3600, nB = count;
    drops += r.drops; km += s.distanceKm; sec += s.durationSec; count++;
    const lv = levelFor(drops);
    if (lv.level > lvBefore) out.push({ ...base, key: `level:${lv.level}`, kind: "level", icon: "⬆️", value: lv.level, title: `Level ${lv.level} erreicht`, detail: lv.title });
    for (const m of KM_MILESTONES) if (kmB < m && km >= m) out.push({ ...base, key: `km:${m}`, kind: "milestoneKm", icon: "🛣️", value: m, title: `${fmtInt(m)} km gesamt`, detail: m === 40_075 ? "Einmal um die Erde" : undefined });
    for (const m of HOUR_MILESTONES) if (hB < m && sec / 3600 >= m) out.push({ ...base, key: `hours:${m}`, kind: "milestoneHours", icon: "⌛", value: m, title: `${fmtInt(m)} Stunden auf dem Rad` });
    for (const m of RIDE_COUNT_MILESTONES) if (nB < m && count >= m) out.push({ ...base, key: `rides:${m}`, kind: "milestoneRides", icon: "🎉", value: m, title: `${fmtInt(m)}. Fahrt` });

    // Wochen-Challenges: alle drei geschafft?
    seen.push(r);
    const cw = isoWeek(r.startedAt);
    if (!challengeWeeks.has(cw)) {
      const ch = weeklyChallenges(seen, r.startedAt, planWeek);
      if (allChallengesDone(ch)) {
        challengeWeeks.add(cw);
        out.push({ ...base, key: `challenge:${cw}`, kind: "challenge", icon: "🏅", title: "Wochen-Challenges gemeistert", detail: ch.map((c) => c.title).join(" · ") });
      }
    }

    recent.push(r);
  }
  return out;
}

/** Erfolge, die eine bestimmte (neue) Fahrt ausloest – im Kontext aller bisherigen Fahrten. */
export function achievementsForRide(rides: RideRecord[], ride: RideRecord, o: TimelineOptions = {}): Achievement[] {
  const all = rides.some((r) => r.id === ride.id) ? rides : [...rides, ride];
  return achievementTimeline(all.filter((r) => r.startedAt <= ride.startedAt), o).filter((a) => a.rideId === ride.id);
}
