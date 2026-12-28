import { isoWeek } from "./calendar";

/**
 * Wochen-Streak: Wochen (Mo–So, Ortszeit) in Folge mit mindestens einer Fahrt.
 * Die laufende Woche bricht die Serie nicht, solange sie nicht vorbei ist – sie zaehlt mit, sobald eine Fahrt drin ist.
 */
export interface StreakWeek {
  /** Montag 00:00 (Ortszeit), ms */
  start: number;
  /** ISO-Kalenderwoche, z. B. "2026-W52" */
  week: string;
  /** Fahrten je Tag Mo–So */
  days: number[];
  /** mindestens eine Fahrt */
  active: boolean;
  /** Teil der aktuellen Serie */
  inStreak: boolean;
  /** die laufende Woche */
  current: boolean;
}
export interface WeekStreakInfo {
  /** Wochen in Folge (inkl. dieser, falls schon gefahren) */
  current: number;
  /** laengste Serie aller Zeiten */
  best: number;
  /** diese Woche schon gefahren (Serie fuer diese Woche gesichert) */
  thisWeekDone: boolean;
  /** Tage bis Wochenende inkl. heute (1 = Sonntag) */
  daysLeft: number;
  /** die letzten `count` Wochen, aelteste zuerst */
  weeks: StreakWeek[];
}

const mondayOf = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; };
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

export function weekStreakInfo(startedAt: readonly number[], now: number, count = 12): WeekStreakInfo {
  const active = new Set(startedAt.filter((t) => t <= now).map(isoWeek));
  const mon = mondayOf(now);
  const thisWeek = isoWeek(now);
  const thisWeekDone = active.has(thisWeek);
  // aktuelle Serie: ab dieser (falls gefahren) bzw. letzter Woche rueckwaerts
  let current = 0;
  for (let d = thisWeekDone ? mon : addDays(mon, -7); active.has(isoWeek(d.getTime())); d = addDays(d, -7)) current++;
  // Rekord: laengste Folge aufeinanderfolgender aktiver Wochen
  let best = 0;
  for (const w of active) {
    // nur am Anfang einer Folge zaehlen
    const t = mondayOf(Math.min(...startedAt.filter((x) => isoWeek(x) === w)));
    if (active.has(isoWeek(addDays(t, -7).getTime()))) continue;
    let n = 0;
    for (let d = t; active.has(isoWeek(d.getTime())); d = addDays(d, 7)) n++;
    best = Math.max(best, n);
  }
  const weeks: StreakWeek[] = [];
  const streakFrom = addDays(thisWeekDone ? mon : addDays(mon, -7), -7 * (current - 1));
  for (let i = count - 1; i >= 0; i--) {
    const s = addDays(mon, -7 * i);
    const e = addDays(s, 7).getTime();
    const days = [0, 0, 0, 0, 0, 0, 0];
    for (const t of startedAt) if (t >= s.getTime() && t < e && t <= now) days[(new Date(t).getDay() + 6) % 7]!++;
    const isActive = days.some((x) => x > 0);
    weeks.push({ start: s.getTime(), week: isoWeek(s.getTime()), days, active: isActive, inStreak: isActive && current > 0 && s.getTime() >= streakFrom.getTime(), current: i === 0 });
  }
  return { current, best: Math.max(best, current), thisWeekDone, daysLeft: 7 - ((new Date(now).getDay() + 6) % 7), weeks };
}
