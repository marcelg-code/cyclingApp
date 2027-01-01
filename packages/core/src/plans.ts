import { isRealRide, type RideRecord } from "./aggregate";
import { workoutInfo } from "./catalog";
import { DONE_SHARE, REDUCED_INTENSITY, completedShare, rideExecution } from "./effort";
import { KIND_LABEL, isHardKind } from "./planAgenda";
import { templateById, type PlanTemplate, type Slot } from "./planTemplates";
import { fmtForm, pmcSeries } from "./pmc";
import type { Workout } from "./workout";

/**
 * Trainingsplaene ueber mehrere Wochen – rein und nachvollziehbar (keine Blackbox).
 *
 * Die Vorlagen (Datenbank) stehen in planTemplates.ts, die Suche nach dem passenden Plan in planFinder.ts.
 * Aufbau: Vorlage (Ziel) × Fitnesslevel × Trainingstage. Wochen laufen im Mesozyklus 3:1 (Einsteiger 2:1):
 * Aufbauwochen werden schrittweise anspruchsvoller, die Entlastungswoche reduziert Umfang und Intensitaet
 * (Superkompensation; Issurin 2010). Ziele bleiben in % FTP – steigt die FTP, steigen die Watt automatisch mit.
 *
 * Anpassung (adaptPlan) nach jeder abgeschlossenen Woche:
 *  - weniger als die Haelfte geschafft → naechste Wochen eine Stufe leichter
 *  - stark ermuedet (TSB < −30) → naechste Woche wird Entlastungswoche
 *  - Intensitaet deutlich reduziert (Ø < 90 %) oder mehrere Einheiten fuehlten sich viel haerter an als gedacht (RPE) → eine Stufe leichter
 *  - alles geschafft, Form ok (TSB > −20) und Intervalle im Ziel (Intensitaet ≥ 95 %, Gefuehl passt) → eine Stufe anspruchsvoller
 *  - FTP gestiegen → Hinweis (Watt-Ziele steigen automatisch)
 * Aufbauwochen wachsen hoechstens um MAX_RAMP gegenueber der bisher haertesten Aufbauwoche.
 *
 * Pause (krank, Urlaub, keine Zeit): Einheiten im Zeitraum gelten nicht als verpasst; ab einer Kalenderwoche rueckt der Plan nach hinten
 * (nicht bei Plaenen auf einen Termin). Nach Krankheit oder laengerer Pause beginnt er mit einer Entlastungswoche.
 */
export type FitnessLevel = "beginner" | "intermediate" | "advanced";
export type SessionKind =
  | "recovery" | "endurance" | "long" | "tempo" | "sweetspot" | "threshold" | "vo2" | "anaerobic" | "climb" | "durability" | "race" | "test" | "openers";
export type WeekFocus = "build" | "recovery" | "test" | "taper";

export const LEVEL_LABEL: Record<FitnessLevel, string> = { beginner: "Einsteiger", intermediate: "Fortgeschritten", advanced: "Ambitioniert" };
export { FOCUS_LABEL, KIND_LABEL, isHardKind } from "./planAgenda";

/** Progressionen je Einheitstyp: von leicht/kurz nach schwer/lang (IDs aus der Trainingskollektion). */
export const PROGRESSIONS: Record<Exclude<SessionKind, "test" | "openers">, string[]> = {
  recovery: ["recovery-30", "r-rec-flush", "r-rec-legs", "recovery-45", "r-rec-60"],
  endurance: ["r-z2-30", "z2-45", "z2-60", "r-z2-75", "r-z2-spin", "z2-90", "r-z2-torque", "r-z2-sprints"],
  long: ["z2-90", "r-z2-double", "z2-120", "r-z2-steps", "r-z2-150", "r-z2-180", "r-z2-240"],
  tempo: ["tempo-3x12", "r-tempo-2x20", "endurance-spikes", "tempo-60", "r-tempo-blocks-2h", "r-tempo-90"],
  sweetspot: ["ss-express", "r-ss-5x6", "ss-3x10", "r-ss-4x8", "ss-2x15", "r-ss-progression", "r-ss-3x15", "ss-2x20", "r-ss-1x45", "r-ss-2x30"],
  threshold: ["thr-lunch", "r-thr-5x6", "r-thr-lunch-2", "thr-3x12", "r-thr-cruise", "r-thr-4x10", "thr-over-under", "r-thr-ou-4x10", "r-thr-3x15", "thr-2x20", "r-thr-2x25", "r-thr-1x40"],
  vo2: ["vo2-hiit-20", "r-vo2-2x13-3015", "vo2-5x3", "vo2-4x4", "r-vo2-billat-3x8", "r-vo2-3x13-3015", "r-vo2-5x4", "r-vo2-hardstart-5x5", "r-vo2-seiler-4x8", "r-vo2-4x10-3015"],
  anaerobic: ["sprint-10x15", "r-sit-short", "r-sit-4x30", "anaerobic-8x30", "r-sit-6x30", "r-anaerobic-capacity"],
  climb: ["climb-strength", "r-climb-10x1", "climb-hairpins", "r-climb-3x15", "r-climb-seated-standing", "r-climb-double", "climb-pass", "r-climb-alpe"],
  durability: ["r-dur-long-finish", "r-dur-vo2-late", "r-dur-thr-late", "r-dur-ss-end", "r-dur-granfondo"],
  race: ["r-race-crit", "r-race-breakaway", "r-race-group", "r-race-road"],
};
/** weitere ruhige Einheiten, wenn mehr Umfang gewuenscht ist */
const EASY_EXTRA = ["r-z2-progressive", "r-z2-double", "r-z2-steps", "z2-120"];
const TEST_ID = "ftp-ramp";
const OPENERS_ID = "r-rec-openers";

/** Wochentage (0 = Montag) fuer 2–7 Trainingstage. */
const DAYS: Record<number, number[]> = { 2: [2, 5], 3: [1, 3, 5], 4: [1, 3, 5, 6], 5: [1, 2, 3, 5, 6], 6: [0, 1, 2, 3, 5, 6], 7: [0, 1, 2, 3, 4, 5, 6] };
export const DAY_NAMES = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

export interface PlanSession { day: number; kind: SessionKind; workoutId: string }
export interface PlanWeek { index: number; focus: WeekFocus; sessions: PlanSession[]; tss: number; /** Name der Phase, falls der Plan Phasen hat */ phase?: string; /** mitten in der Woche gestartet: Tage davor fehlen */ partial?: true }
/** Persoenlicher Zuschnitt (Plan-Finder): alles optional, ohne Angabe gilt das Standardmuster der Vorlage. */
export interface PlanCustom {
  /** feste Wochentage, 0 = Montag */
  days?: number[];
  /** laengste Einheit in Minuten, werktags bzw. am Wochenende */
  weekdayMax?: number; weekendMax?: number;
  /** gewuenschter Umfang einer Aufbauwoche in Stunden */
  hours?: number;
  /** zusaetzlicher Schwerpunkt */
  emphasis?: SessionKind;
  /** Tag des Events, YYYY-MM-DD: der Plan spitzt darauf zu und endet davor */
  event?: string;
}
export type PauseReason = "ill" | "holiday" | "time";
export const PAUSE_LABEL: Record<PauseReason, string> = { ill: "Krank", holiday: "Urlaub", time: "Keine Zeit" };
export interface PlanPause {
  /** erster und letzter Tag (YYYY-MM-DD); ohne `to` laeuft die Pause, bis man sie beendet */
  from: string; to?: string;
  reason: PauseReason;
  /** Kalenderwochen, um die der Plan ab Planwoche `week` nach hinten rueckt */
  gap?: { week: number; weeks: number };
  /** Folgen der Pause (zum Zuruecknehmen): Stufe und Woche zum Wiedereinstieg */
  delta?: number; easyWeek?: number;
}
/** Verschobene Einheiten: in Planwoche `week` wurden die Tage `a` und `b` getauscht (der Reihe nach angewendet). */
export interface PlanMove { week: number; a: number; b: number }
export interface PlanAdjustment { at: number; week: number; note: string; delta: number }
export interface TrainingPlan {
  version: 1;
  id: string;
  templateId: string;
  level: FitnessLevel;
  daysPerWeek: number;
  /** Montag der ersten Woche, YYYY-MM-DD (lokal) */
  startDate: string;
  weeks: PlanWeek[];
  /** Feinabstimmung der Schwierigkeit (−3 … +3), wird durch die Anpassung veraendert */
  shift: number;
  /** Wochen, die zur Entlastung umgewandelt wurden */
  forcedRecovery: number[];
  /** Anzahl bereits ausgewerteter Wochen */
  evaluated: number;
  ftpAtStart: number;
  ftpAtEval: number;
  adjustments: PlanAdjustment[];
  custom?: PlanCustom;
  pauses?: PlanPause[];
  moves?: PlanMove[];
  createdAt: number;
}

/**
 * Fitnesslevel aus W/kg (FTP) und Fitness (CTL). Einsteiger: < 2,5 W/kg oder kaum Training;
 * ambitioniert: ≥ 3,6 W/kg und CTL ≥ 50.
 */
export function fitnessLevel(o: { ftp: number; weightKg: number; ctl: number }): FitnessLevel {
  const wkg = o.ftp / Math.max(30, o.weightKg);
  if (wkg < 2.5 || o.ctl < 20) return "beginner";
  if (wkg >= 3.6 && o.ctl >= 50) return "advanced";
  return "intermediate";
}

const LEVEL_POS: Record<FitnessLevel, number> = { beginner: 0, intermediate: 2, advanced: 4 };
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

const infoCache = new WeakMap<Workout[], Map<string, { min: number; tss: number }>>();
/** Dauer (min) und TSS je Workout; einmal je Liste berechnet (die Suche baut viele Plaene). */
export function planWorkoutInfo(lib: Workout[]): Map<string, { min: number; tss: number }> {
  let m = infoCache.get(lib);
  if (!m) {
    m = new Map(lib.map((w) => { const i = workoutInfo(w); return [w.id, { min: i.durationSec / 60, tss: i.tss }]; }));
    infoCache.set(lib, m);
  }
  return m;
}

const progression = (t: PlanTemplate, kind: SessionKind): string[] =>
  kind === "test" ? [TEST_ID] : kind === "openers" ? [OPENERS_ID] : t.progressions?.[kind] ?? PROGRESSIONS[kind];

/** Workout an der Position; ist es zu lang, das naechstleichtere, das in die Zeit passt (sonst das kuerzeste). */
function pick(t: PlanTemplate, kind: SessionKind, pos: number, maxMin: number, info: ReturnType<typeof planWorkoutInfo>): string {
  const list = progression(t, kind);
  const min = (id: string) => info.get(id)?.min ?? 0;
  for (let i = clamp(Math.round(pos), 0, list.length - 1); i >= 0; i--) if (min(list[i]!) <= maxMin) return list[i]!;
  return list.reduce((a, b) => (min(b) < min(a) ? b : a));
}

/** Wochen der Zuspitzung am Ende: zwei ab 8 Wochen, sonst eine (Bosquet et al. 2007). */
const taperWeeks = (t: PlanTemplate, total: number, event?: string) => (!t.taper && !event ? 0 : total >= 8 ? 2 : 1);
const cycleOf = (t: PlanTemplate, level: FitnessLevel) => Math.max(t.cycle ?? 4, 2) - (level === "beginner" && !t.cycle ? 1 : 0);

function scheduledRecovery(t: PlanTemplate, level: FitnessLevel, index: number, total: number, event?: string): boolean {
  const cycle = cycleOf(t, level), taper = taperWeeks(t, total, event);
  // mit Event vom Ende her zaehlen: die Zuspitzung folgt immer auf Aufbauwochen, nie auf eine Entlastungswoche
  if (taper) return index > 0 && index < total - taper && (total - taper - index) % cycle === 0;
  return index % cycle === cycle - 1 && index < total - 1;
}

/** Fokus einer Woche: Mesozyklus 3:1 (Einsteiger 2:1), am Ende Test oder Zuspitzung (falls vorgesehen). */
export function weekFocus(t: PlanTemplate, level: FitnessLevel, index: number, total: number, forced: number[] = [], event?: string): WeekFocus {
  if (index >= total - taperWeeks(t, total, event)) return "taper";
  if (t.testAtEnd && !event && index === total - 1) return "test";
  if (forced.includes(index)) return "recovery";
  return scheduledRecovery(t, level, index, total, event) ? "recovery" : "build";
}

/** Phase einer Woche (Anteile gelten fuer die Wochen vor Zuspitzung bzw. Test). */
function phaseOf(t: PlanTemplate, index: number, total: number, event?: string) {
  if (!t.phases?.length) return null;
  const n = Math.max(1, total - (taperWeeks(t, total, event) || (t.testAtEnd ? 1 : 0)));
  const sum = t.phases.reduce((a, p) => a + p.share, 0);
  let end = 0;
  for (const p of t.phases) { end += p.share / sum; if ((index + 0.5) / n < end) return p; }
  return t.phases.at(-1)!;
}

/** Zusaetzlicher Schwerpunkt: ersetzt die unwichtigste passende Einheit, die wichtigste bleibt immer. */
function withEmphasis(slots: Slot[], kind: SessionKind | undefined): Slot[] {
  if (!kind || slots.some((x) => x.kind === kind)) return slots;
  const hard = slots.filter((x) => x.kind !== "longdur" && isHardKind(x.kind)).sort((a, b) => b.prio - a.prio);
  const easy = slots.filter((x) => x.kind === "endurance").sort((a, b) => b.prio - a.prio);
  const target = isHardKind(kind) ? (hard.length > 1 ? hard[0] : slots.length >= 4 || !hard.length ? easy[0] : undefined) : easy[0];
  return target ? slots.map((x) => (x === target ? { ...x, kind } : x)) : slots;
}

const isLong = (k: Slot["kind"]) => k === "long" || k === "longdur" || k === "durability";
const placeCache = new Map<string, number[]>();
/**
 * Einheiten auf feste Wochentage verteilen: harte Tage nicht nebeneinander (auch So → Mo), die lange Einheit moeglichst am Wochenende,
 * nach harten oder langen Tagen gern locker. Liefert je Einheit den Tag; die Reihenfolge der Vorlage entscheidet bei Gleichstand.
 */
function placeDays(kinds: Slot["kind"][], days: number[]): number[] {
  const key = `${kinds.join()}|${days.join()}`;
  const hit = placeCache.get(key);
  if (hit) return hit;
  const hard = kinds.map((k) => k !== "longdur" && k !== "durability" && isHardKind(k)), n = kinds.length;
  let best: number[] = days, bestScore = -Infinity;
  const perm: number[] = [], used = new Array<boolean>(n).fill(false);
  const visit = () => {
    if (perm.length === n) {
      let score = 0;
      for (let i = 0; i < n; i++) { // perm[i] = Einheit am i-ten Trainingstag
        const u = perm[i]!, next = (i + 1) % n, v = perm[next]!;
        const adjacent = n > 1 && (days[next]! - days[i]! + 7) % 7 === 1;
        if (adjacent && hard[u] && hard[v]) score -= 20;
        if (adjacent && isLong(kinds[u]!) && hard[v]) score -= 4;
        if (adjacent && (hard[u] || isLong(kinds[u]!)) && kinds[v] === "recovery") score += 2;
        if (isLong(kinds[u]!)) score += days[i]! === 6 ? 8 : days[i]! === 5 ? 7 : 0;
        score -= Math.abs(u - i) * 0.1;
      }
      if (score > bestScore) { bestScore = score; best = []; perm.forEach((u, i) => { best[u] = days[i]!; }); }
      return;
    }
    for (let u = 0; u < n; u++) if (!used[u]) { used[u] = true; perm.push(u); visit(); perm.pop(); used[u] = false; }
  };
  visit();
  if (placeCache.size > 500) placeCache.clear();
  placeCache.set(key, best);
  return best;
}

/** Eine Woche des Plans erzeugen (deterministisch). */
export function buildWeek(t: PlanTemplate, level: FitnessLevel, days: number, index: number, total: number, shift: number, forced: number[], lib: Workout[], custom: PlanCustom = {}): PlanWeek {
  const own = custom.days?.length ? [...new Set(custom.days)].sort((a, b) => a - b) : null;
  const n = own ? own.length : clamp(Math.round(days), 2, 7);
  const focus = weekFocus(t, level, index, total, forced, custom.event);
  const info = planWorkoutInfo(lib);
  // Progression: pro Aufbauwoche eine Stufe, pro abgeschlossenem Zyklus eine weitere
  let cycles = 0, inCycle = 0;
  for (let i = 0; i < index; i++) { if (scheduledRecovery(t, level, i, total, custom.event)) { cycles++; inCycle = 0; } else inCycle++; }
  const base = LEVEL_POS[level] + (t.levelOffset ?? 0) + cycles + shift;
  const pos = base + inCycle;
  const phase = phaseOf(t, index, total, custom.event);
  // die n wichtigsten Einheiten in der Reihenfolge der Woche; fuer 7 Tage kommt freitags Grundlage dazu
  const slots = phase?.slots ?? t.slots;
  const chosen = new Set([...slots].sort((a, b) => a.prio - b.prio).slice(0, n));
  let ordered = slots.filter((x) => chosen.has(x));
  while (ordered.length < n) ordered.splice(4, 0, { kind: "endurance", prio: 9 });
  ordered = withEmphasis(ordered, custom.emphasis);
  const dayList = own ? placeDays(ordered.map((x) => x.kind), own) : DAYS[n]!;
  const limit = (day: number) => (day >= 5 ? custom.weekendMax : custom.weekdayMax) ?? Infinity;
  let hardKept = 0;
  const plannedKinds = ordered.map((x, i) => {
    let kind: SessionKind = x.kind === "longdur" ? (index % 2 ? "durability" : "long") : x.kind;
    let p = pos;
    if (t.blockFirstWeek && index === 0 && kind === "endurance") kind = "vo2";
    if (focus === "recovery") {
      // Entlastung: ~60 % des Umfangs – eine kurze Intensitaet bleibt, sonst locker
      p = base - 2;
      if (isHardKind(kind)) { if (hardKept++ > 0 || kind === "durability") kind = i % 2 ? "recovery" : "endurance"; }
      else if (kind === "endurance" && i % 2) kind = "recovery";
    } else if (focus === "test") {
      p = base - 1;
      if (isHardKind(kind) || kind === "long") kind = hardKept++ === 0 ? "test" : i % 2 ? "recovery" : "endurance";
    } else if (focus === "taper") {
      // Zuspitzung: Umfang runter, ein bis zwei kurze intensive Reize bleiben, keine langen Fahrten
      p = Math.min(base, LEVEL_POS[level]) - 2;
      const keep = index === total - 1 ? 1 : 2;
      if (kind === "long" || kind === "durability" || kind === "race") kind = "endurance";
      else if (isHardKind(kind) && hardKept++ >= keep) kind = "recovery";
    }
    return { kind, p, day: dayList[i]! };
  });
  let sessions: PlanSession[] = plannedKinds.map(({ kind, p, day }) => {
    const workoutId = pick(t, kind, p, limit(day), info);
    if ((info.get(workoutId)?.min ?? 0) <= limit(day) || kind === "test") return { day, kind, workoutId };
    // nichts Passendes kurz genug: gleicher Zweck mit kuerzeren Einheiten
    const short: SessionKind = isHardKind(kind) ? "sweetspot" : "endurance";
    const list = PROGRESSIONS[short].filter((id) => (info.get(id)?.min ?? 0) <= limit(day));
    return { day, kind: short, workoutId: list[clamp(Math.round(p), 0, list.length - 1)] ?? PROGRESSIONS[short][0]! };
  }).sort((a, b) => a.day - b.day);
  if (custom.hours) sessions = fitHours(t, sessions, custom.hours * 60 * (focus === "build" ? 0.92 + 0.05 * Math.min(3, inCycle) : focus === "taper" && index < total - 1 ? 0.7 : 0.55), { index, progress: index / Math.max(1, total - 1) }, limit, info);
  // Test-Woche: Tag vor dem Test → Vorbelastung statt Grundlage
  if (focus === "test") {
    const ti = sessions.findIndex((x) => x.kind === "test");
    if (ti > 0 && sessions[ti - 1]!.day === sessions[ti]!.day - 1) sessions[ti - 1] = { ...sessions[ti - 1]!, kind: "openers", workoutId: OPENERS_ID };
  }
  // Event-Woche: Vorbelastung am Tag davor, am Eventtag und danach nichts mehr
  if (custom.event && index === total - 1) {
    const ev = (new Date(parseYmd(custom.event)).getDay() + 6) % 7;
    sessions = sessions.filter((x) => x.day < ev).map((x) => (x.day === ev - 1 ? { ...x, kind: "openers" as const, workoutId: OPENERS_ID } : x.day === ev - 2 && isHardKind(x.kind) ? { ...x, kind: "recovery" as const, workoutId: pick(t, "recovery", 0, limit(x.day), info) } : x));
  }
  const tss = sessions.reduce((a, x) => a + (info.get(x.workoutId)?.tss ?? 0), 0);
  const name = focus === "taper" || focus === "test" ? undefined : phase?.name;
  return { index, focus, sessions, tss: Math.round(tss), ...(name ? { phase: name } : {}) };
}

/**
 * Umfang annaehern. Die lange Fahrt waechst ueber den Plan (`progress` 0…1) von ~30 auf ~45 % der Wochenzeit (Langstrecken-Plaene ~55 %); den Rest gleichen die
 * ruhigen Einheiten aus. Harte Einheiten werden nur gekuerzt, wenn es sonst nicht passt. Zeitlimits je Tag gelten immer.
 */
function fitHours(t: PlanTemplate, sessions: PlanSession[], targetMin: number, week: { index: number; progress: number }, limit: (day: number) => number, info: ReturnType<typeof planWorkoutInfo>): PlanSession[] {
  const min = (id: string) => info.get(id)?.min ?? 0;
  const out = sessions.map((x) => ({ ...x }));
  const total = () => out.reduce((a, x) => a + min(x.workoutId), 0);
  const options = (x: PlanSession) => [...new Set([...progression(t, x.kind), ...(isHardKind(x.kind) ? [] : PROGRESSIONS[x.kind as keyof typeof PROGRESSIONS] ?? []), ...(x.kind === "endurance" ? EASY_EXTRA : [])])]
    .filter((id) => min(id) <= limit(x.day)).sort((a, b) => min(a) - min(b));
  /** Einheit so waehlen, dass sie moeglichst nah an `want` liegt */
  const closest = (x: PlanSession, want: number, max = Infinity) => {
    const opts = options(x).filter((id) => min(id) <= max);
    if (!opts.length) return;
    const off = (id: string) => Math.abs(min(id) - want);
    const best = Math.min(...opts.map(off));
    // Abwechslung: unter fast gleich langen Einheiten die nehmen, die diese Woche noch nicht vorkommt
    const near = opts.filter((id) => off(id) <= best + 5);
    const fresh = near.filter((id) => !out.some((y) => y !== x && y.workoutId === id));
    const pool = fresh.length ? fresh : near;
    x.workoutId = pool[week.index % pool.length]!;
  };
  const longs = out.filter((x) => x.kind === "long"), easy = out.filter((x) => x.kind === "endurance");
  const share = Math.max(0.3 + (t.goal === "endurance" ? 0.25 : 0.15) * week.progress, (1.5 / out.length) * (0.75 + 0.25 * week.progress));
  for (const x of longs) closest(x, targetMin * share);
  const longMin = longs.length ? min(longs[0]!.workoutId) : Infinity;
  // Rest gleichmaessig auf die ruhigen Einheiten verteilen (nicht laenger als die lange Fahrt)
  easy.forEach((x, i) => { const rest = targetMin - (total() - easy.slice(i).reduce((a, y) => a + min(y.workoutId), 0)); closest(x, rest / (easy.length - i), Math.max(30, longMin)); });
  // Noch zu viel: Erholung, dann harte Einheiten schrittweise kuerzer
  for (const x of [...out.filter((y) => y.kind === "recovery"), ...out.filter((y) => isHardKind(y.kind)).reverse()]) {
    const over = total() - targetMin;
    if (over <= targetMin * 0.1) break;
    closest(x, Math.max(0, min(x.workoutId) - over), min(x.workoutId));
  }
  return out;
}

/** Montag (lokal) der Woche, in der `t` liegt, als YYYY-MM-DD. */
export function mondayOf(t: number): string {
  const d = new Date(t);
  const day = (d.getDay() + 6) % 7;
  const m = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day);
  return ymd(m.getTime());
}
const ymd = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const parseYmd = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(y!, m! - 1, d!).getTime(); };
const dayStart = (t: number) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
const addYmd = (d: string, n: number) => { const t = new Date(parseYmd(d)); return ymd(new Date(t.getFullYear(), t.getMonth(), t.getDate() + n).getTime()); };
const diffDays = (a: string, b: string) => Math.round((parseYmd(b) - parseYmd(a)) / 86_400_000);
type Dated = Pick<TrainingPlan, "startDate" | "pauses">;
/** Um wie viele Kalenderwochen Pausen die Planwoche nach hinten geschoben haben */
const gapWeeks = (p: Dated, week: number) => (p.pauses ?? []).reduce((a, x) => a + (x.gap && x.gap.week <= week ? x.gap.weeks : 0), 0);
/** Datum (Tagesbeginn, lokal) einer Einheit. */
export const sessionDate = (p: Dated, week: number, day: number) => {
  const s = new Date(parseYmd(p.startDate));
  return new Date(s.getFullYear(), s.getMonth(), s.getDate() + (week + gapWeeks(p, week)) * 7 + day).getTime();
};
/** Letzter Tag des Plans (Sonntag der letzten Woche), YYYY-MM-DD */
export const planEnd = (p: TrainingPlan) => ymd(sessionDate(p, p.weeks.length - 1, 6));

/** Hoechste Steigerung einer Aufbauwoche gegenueber der bisher haertesten (TSS) */
export const MAX_RAMP = 1.2;
type BuildArgs = { t: PlanTemplate; level: FitnessLevel; days: number; total: number; shift: number; forced: number[]; lib: Workout[]; custom?: PlanCustom };
/** Woche bauen und einen zu grossen Sprung daempfen: einzelne Einheiten bleiben eine Stufe leichter, bis die Steigerung passt. */
function rampedWeek(a: BuildArgs, index: number, before: readonly PlanWeek[]): PlanWeek {
  const make = (shift: number) => buildWeek(a.t, a.level, a.days, index, a.total, shift, a.forced, a.lib, a.custom);
  const week = make(a.shift);
  const ref = Math.max(0, ...before.filter((w) => w.focus === "build" && !w.partial).map((w) => w.tss));
  if (week.focus !== "build" || !ref || week.tss <= ref * MAX_RAMP) return week;
  const tss = (id: string) => planWorkoutInfo(a.lib).get(id)?.tss ?? 0;
  const sum = (list: PlanSession[]) => list.reduce((x, y) => x + tss(y.workoutId), 0);
  let sessions = week.sessions;
  for (let k = 1; k <= 4 && sum(sessions) > ref * MAX_RAMP; k++) {
    const easier = make(a.shift - k).sessions;
    const swaps = sessions.map((x, i) => ({ i, y: easier.find((e) => e.day === x.day && e.kind === x.kind) }))
      .filter((x) => x.y && tss(x.y.workoutId) < tss(sessions[x.i]!.workoutId))
      .sort((p, q) => (tss(sessions[q.i]!.workoutId) - tss(q.y!.workoutId)) - (tss(sessions[p.i]!.workoutId) - tss(p.y!.workoutId)));
    for (const { i, y } of swaps) {
      if (sum(sessions) <= ref * MAX_RAMP) break;
      sessions = sessions.map((x, j) => (j === i ? y! : x));
    }
  }
  return { ...week, sessions, tss: Math.round(sum(sessions)) };
}

export function createPlan(o: { id: string; template: PlanTemplate; level: FitnessLevel; daysPerWeek: number; weeks: number; start: number; ftp: number; lib: Workout[]; now?: number; custom?: PlanCustom }): TrainingPlan {
  const total = clamp(Math.round(o.weeks), 2, 16);
  const days = clamp(Math.round(o.custom?.days?.length ?? o.daysPerWeek), 2, 7);
  const startDate = mondayOf(o.start), n = new Date(o.now ?? Date.now()), today = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
  const info = planWorkoutInfo(o.lib);
  const args: BuildArgs = { t: o.template, level: o.level, days, total, shift: 0, forced: [], lib: o.lib, custom: o.custom };
  const weeks: PlanWeek[] = [];
  for (let i = 0; i < total; i++) weeks.push(rampedWeek(args, i, weeks));
  // Start mitten in der Woche: vergangene Tage gehoeren nicht zum Plan (sonst gelten sie als verpasst und der Plan wird leichter)
  const first = weeks[0]!, open = first.sessions.filter((x) => sessionDate({ startDate }, 0, x.day) >= today);
  if (open.length < first.sessions.length) weeks[0] = { ...first, sessions: open, tss: Math.round(open.reduce((a, x) => a + (info.get(x.workoutId)?.tss ?? 0), 0)), partial: true };
  return {
    version: 1, id: o.id, templateId: o.template.id, level: o.level, daysPerWeek: days, startDate,
    weeks,
    shift: 0, forcedRecovery: [], evaluated: 0, ftpAtStart: o.ftp, ftpAtEval: o.ftp, adjustments: [], ...(o.custom && Object.keys(o.custom).length ? { custom: o.custom } : {}), createdAt: o.now ?? Date.now(),
  };
}

const DAY = 86_400_000;
/** Index der aktuellen Woche (< 0 vor dem Start, ≥ Laenge nach dem Ende). Steht der Plan wegen einer Pause still: die naechste Woche. */
export const currentWeek = (p: TrainingPlan, now = Date.now()) => {
  // ueber Kalendertage rechnen (Sommer-/Winterzeit: Tage haben 23 bzw. 25 h)
  const days = diffDays(p.startDate, ymd(now));
  if (days < 0) return Math.floor(days / 7);
  for (let i = 0; i < p.weeks.length; i++) if (days < (i + gapWeeks(p, i) + 1) * 7) return i;
  return Math.floor(days / 7) - gapWeeks(p, p.weeks.length - 1);
};

/** Pause, in der `now` liegt (oder null) */
export function activePause(p: TrainingPlan, now = Date.now()): PlanPause | null {
  const d = ymd(now);
  return (p.pauses ?? []).find((x) => x.from <= d && (!x.to || x.to >= d)) ?? null;
}
const isPausedDay = (p: TrainingPlan, d: string) => (p.pauses ?? []).some((x) => x.from <= d && (!x.to || x.to >= d));

/** paused = faellt in eine Pause, zaehlt nicht als verpasst */
export type SessionState = "done" | "replaced" | "missed" | "today" | "planned" | "paused";
export interface SessionStatus {
  week: number; session: PlanSession; date: number; state: SessionState; rideId?: string;
  /** angefangen, aber unter 80 % geschafft: Anteil 0..1 */
  share?: number;
}

/**
 * Status aller Einheiten: erledigt, wenn das geplante Workout am Tag, am Folgetag (nachgeholt) oder am Vortag (vorgezogen)
 * zu mindestens 80 % (Dauer oder TSS) gefahren wurde; „ersetzt“, wenn am Tag stattdessen eine andere Fahrt mit mindestens 60 % der
 * geplanten Belastung (TSS) stattfand. Abgebrochene Einheiten bleiben offen bzw. verpasst, ihr Anteil steht in `share`.
 * Jede Fahrt zaehlt nur einmal: genaue Treffer am Tag selbst zuerst, dann nachgeholt, vorgezogen, zuletzt ersetzt.
 */
export function planStatus(p: TrainingPlan, rides: RideRecord[], lib: Workout[], now = Date.now()): SessionStatus[] {
  const todayStart = dayStart(now);
  const start = parseYmd(p.startDate);
  const end = sessionDate(p, p.weeks.length, 0) + DAY;
  const pool = rides.filter((r) => r.startedAt >= start && r.startedAt < end && r.startedAt < now + DAY && isRealRide(r)).sort((a, b) => a.startedAt - b.startedAt)
    .map((r) => ({ r, day: dayStart(r.startedAt) }));
  const byId = new Map(lib.map((w) => [w.id, w]));
  const all = p.weeks.flatMap((w) => w.sessions.map((s) => ({ week: w.index, session: s, date: sessionDate(p, w.index, s.day), hit: null as null | { state: "done" | "replaced"; rideId: string }, share: 0 })));
  const used = new Set<string>();
  const pass = (state: "done" | "replaced", offset: number, fits: (r: RideRecord, s: PlanSession) => boolean) => {
    for (const x of all) {
      if (x.hit) continue;
      const day = sessionDate(p, x.week, x.session.day + offset);
      const m = pool.find((q) => q.day === day && !used.has(q.r.id) && fits(q.r, x.session));
      if (m) { used.add(m.r.id); x.hit = { state, rideId: m.r.id }; }
    }
  };
  const shareOf = (r: RideRecord, s: PlanSession) => { const w = byId.get(s.workoutId); return r.workoutId !== s.workoutId ? 0 : w ? completedShare(r, w) : 1; };
  const exact = (r: RideRecord, s: PlanSession) => shareOf(r, s) >= DONE_SHARE;
  pass("done", 0, exact); pass("done", 1, exact); pass("done", -1, exact);
  pass("replaced", 0, (r, s) => { const w = byId.get(s.workoutId); return r.workoutId !== s.workoutId && r.summary.tss >= (w ? workoutInfo(w).tss * 0.6 : 20); });
  for (const x of all) if (!x.hit) x.share = Math.max(0, ...pool.filter((q) => q.day === x.date).map((q) => shareOf(q.r, x.session)));
  return all.map(({ hit, share, ...x }) => ({
    ...x,
    state: hit?.state ?? (isPausedDay(p, ymd(x.date)) ? "paused" : x.date === todayStart ? "today" : x.date < todayStart ? "missed" : "planned"),
    ...(hit ? { rideId: hit.rideId } : {}), ...(share > 0 ? { share } : {}),
  }));
}

/** Was der Plan in der Kalenderwoche von `at` vorsieht (fuer Wochenziel und Challenges). null = kein Plan in dieser Woche. */
export interface PlanWeekTarget {
  focus: WeekFocus;
  /** Einheiten ohne pausierte, davon erledigt (auch ersetzt) */
  sessions: number; done: number;
  minutes: number; tss: number;
  /** ruhige Einheiten und laengste Einheit (min) */
  easy: number; longestMin: number;
  /** ab Tempo */
  intense: number;
  /** Plan ruht diese Woche */
  paused: boolean;
}
export function planWeekTarget(p: TrainingPlan, rides: RideRecord[], lib: Workout[], at = Date.now(), known?: SessionStatus[]): PlanWeekTarget | null {
  const monday = mondayOf(at), sunday = addYmd(monday, 6);
  if (sunday < p.startDate || monday > planEnd(p)) return null;
  const status = known ?? planStatus(p, rides, lib, at);
  const all = status.filter((s) => { const d = ymd(s.date); return d >= monday && d <= sunday; });
  const list = all.filter((s) => s.state !== "paused");
  const info = planWorkoutInfo(lib), min = (s: SessionStatus) => info.get(s.session.workoutId)?.min ?? 0;
  const week = all[0]?.week ?? currentWeek(p, at);
  return {
    focus: p.weeks[Math.max(0, Math.min(p.weeks.length - 1, week))]!.focus,
    sessions: list.length, done: list.filter((s) => s.state === "done" || s.state === "replaced").length,
    minutes: list.reduce((a, s) => a + min(s), 0), tss: list.reduce((a, s) => a + (info.get(s.session.workoutId)?.tss ?? 0), 0),
    easy: list.filter((s) => !isHardKind(s.session.kind) && s.session.kind !== "test").length,
    longestMin: Math.max(0, ...list.map(min)), intense: list.filter((s) => isHardKind(s.session.kind) || s.session.kind === "test").length,
    paused: !list.length && (all.length > 0 || Array.from({ length: 7 }, (_, i) => addYmd(monday, i)).some((d) => isPausedDay(p, d))),
  };
}

/** Heutige Einheit (falls geplant und noch offen) oder null. */
export function planToday(p: TrainingPlan, rides: RideRecord[], lib: Workout[], now = Date.now()): SessionStatus | null {
  return planStatus(p, rides, lib, now).find((s) => s.state === "today") ?? null;
}

/**
 * Uebliches Anstrengungsempfinden (RPE 1–10) je Art der Einheit. Zwei Punkte darueber = deutlich haerter als gedacht.
 */
export const EXPECTED_RPE: Record<SessionKind, number> = {
  recovery: 2, endurance: 3, long: 4, tempo: 5, sweetspot: 6, threshold: 7, vo2: 8, anaerobic: 8, climb: 7, durability: 7, race: 8, test: 9, openers: 3,
};

/** Wochen ab `from` neu erzeugen. Einheiten bis einschliesslich `keepUntil` (YYYY-MM-DD) bleiben stehen (gefahren oder heute geplant). */
function rebuild(plan: TrainingPlan, t: PlanTemplate, lib: Workout[], from: number, keepUntil: string): PlanWeek[] {
  const args: BuildArgs = { t, level: plan.level, days: plan.daysPerWeek, total: plan.weeks.length, shift: plan.shift, forced: plan.forcedRecovery, lib, custom: plan.custom };
  const info = planWorkoutInfo(lib), out: PlanWeek[] = [];
  for (const w of plan.weeks) {
    if (w.index < from) { out.push(w); continue; }
    const fresh = moved(rampedWeek(args, w.index, out), plan.moves);
    const late = (s: PlanSession) => ymd(sessionDate(plan, w.index, s.day)) > keepUntil;
    const keep = w.sessions.filter((s) => !late(s)), kept = new Set(keep.map((s) => s.day));
    if (!keep.length && fresh.sessions.every(late)) { out.push(fresh); continue; }
    const sessions = [...keep, ...fresh.sessions.filter((s) => !kept.has(s.day) && late(s))].sort((a, b) => a.day - b.day);
    out.push({ ...fresh, sessions, tss: Math.round(sessions.reduce((a, s) => a + (info.get(s.workoutId)?.tss ?? 0), 0)), ...(w.partial ? { partial: true as const } : {}) });
  }
  return out;
}

/** Verschiebungen auf eine frisch gebaute Woche anwenden */
function moved(w: PlanWeek, moves: readonly PlanMove[] = []): PlanWeek {
  let sessions = w.sessions;
  for (const m of moves) if (m.week === w.index) sessions = sessions.map((s) => (s.day === m.a ? { ...s, day: m.b } : s.day === m.b ? { ...s, day: m.a } : s));
  return sessions === w.sessions ? w : { ...w, sessions: [...sessions].sort((a, b) => a.day - b.day) };
}

/** Einheit auf einen anderen Tag derselben Woche legen; liegt dort schon eine, tauschen beide. Nur heute und spaeter. */
export function moveSession(p: TrainingPlan, week: number, from: number, to: number, now = Date.now()): TrainingPlan {
  const w = p.weeks[week], today = ymd(now);
  if (!w || from === to || !Number.isInteger(to) || to < 0 || to > 6 || !w.sessions.some((s) => s.day === from)) return p;
  if (ymd(sessionDate(p, week, from)) < today || ymd(sessionDate(p, week, to)) < today) return p;
  const move = { week, a: from, b: to };
  return { ...p, moves: [...(p.moves ?? []), move].slice(-200), weeks: p.weeks.map((x) => (x.index === week ? moved(x, [move]) : x)) };
}
/** Harte Einheiten an zwei Tagen hintereinander in dieser Woche (Tage 0–6) – oder null */
export function hardBackToBack(w: PlanWeek): [number, number] | null {
  const hard = w.sessions.filter((s) => isHardKind(s.kind) || s.kind === "test").map((s) => s.day).sort((a, b) => a - b);
  for (let i = 1; i < hard.length; i++) if (hard[i]! - hard[i - 1]! === 1) return [hard[i - 1]!, hard[i]!];
  return null;
}

/** Plan pausieren: ab `from` (Standard heute), mit `to` bis zu einem Datum, sonst bis zum Fortsetzen. */
export function pausePlan(p: TrainingPlan, o: { reason: PauseReason; from?: string; to?: string }, lib: Workout[], now = Date.now()): TrainingPlan {
  const from = o.from ?? ymd(now);
  if (activePause(p, now) || (o.to !== undefined && o.to < from) || from > planEnd(p)) return p;
  const next: TrainingPlan = { ...p, pauses: [...(p.pauses ?? []), { from, reason: o.reason }] };
  return o.to ? closePause(next, o.to, lib, now) : next;
}
/** Pause beenden: heute geht es weiter. Am selben Tag wieder beendet = als waere nichts gewesen. */
export function resumePlan(p: TrainingPlan, lib: Workout[], now = Date.now()): TrainingPlan {
  const pause = activePause(p, now);
  if (!pause) return p;
  const others = p.pauses!.filter((x) => x !== pause), yesterday = addYmd(ymd(now), -1), open: PlanPause = { from: pause.from, reason: pause.reason };
  const undone: TrainingPlan = {
    ...p, pauses: [...others, open], shift: p.shift - (pause.delta ?? 0),
    forcedRecovery: pause.easyWeek === undefined ? p.forcedRecovery : p.forcedRecovery.filter((x) => x !== pause.easyWeek),
  };
  if (yesterday < pause.from) { const t = templateById(p.templateId), q = { ...undone, pauses: others }; return t && pause.to ? { ...q, weeks: rebuild(q, t, lib, Math.max(0, currentWeek(q, now)), ymd(now)) } : q; }
  return closePause(undone, yesterday, lib, now);
}

/** Folgen einer Pause (letzter Eintrag in `pauses`) festlegen: nachruecken, Wiedereinstieg, neu bauen. */
function closePause(p: TrainingPlan, to: string, lib: Workout[], now: number): TrainingPlan {
  const t = templateById(p.templateId), pause = p.pauses!.at(-1)!, earlier = p.pauses!.slice(0, -1);
  if (!t) return p;
  const base = { ...p, pauses: earlier };
  const days = diffDays(pause.from, to) + 1, resume = addYmd(to, 1);
  const w = Math.max(0, currentWeek(base, parseYmd(pause.from))), last = p.weeks.length - 1;
  const lost = Math.max(0, Math.round(diffDays(ymd(sessionDate(base, w, 0)), mondayOf(parseYmd(resume))) / 7));
  let first = w, gap: PlanPause["gap"];
  if (lost > 0 && !p.custom?.event) {
    // weniger als die Haelfte der angefangenen Woche lag vor der Pause → Woche noch einmal, sonst mit der naechsten weiter
    const s = p.weeks[w]!.sessions, before = s.filter((x) => ymd(sessionDate(base, w, x.day)) < pause.from).length;
    first = before * 2 < s.length || w === last ? w : w + 1;
    const weeks = first === w ? lost : lost - 1;
    if (weeks > 0) gap = { week: first, weeks };
  } else if (lost > 0) first = Math.min(last, w + lost);
  const easy = (pause.reason === "ill" && days >= 4) || days >= 10;
  const plan: TrainingPlan = { ...base, forcedRecovery: [...p.forcedRecovery], adjustments: [...p.adjustments] };
  const closed: PlanPause = { from: pause.from, to, reason: pause.reason, ...(gap ? { gap } : {}) };
  if (easy && p.weeks[first]?.focus === "build" && !plan.forcedRecovery.includes(first)) { plan.forcedRecovery.push(first); closed.easyWeek = first; }
  const shift = clamp(p.shift - (days >= 28 ? 2 : days >= 14 ? 1 : 0), -3, 3);
  if (shift !== p.shift) { closed.delta = shift - p.shift; plan.shift = shift; }
  plan.pauses = [...earlier, closed];
  const shiftText = gap ? `der Plan rückt ${gap.weeks === 1 ? "eine Woche" : `${gap.weeks} Wochen`} nach hinten` : p.custom?.event && lost > 0 ? "der Termin bleibt, die ausgefallenen Einheiten entfallen" : "";
  const parts = [shiftText, closed.easyWeek !== undefined ? "Wiedereinstieg mit einer Entlastungswoche" : "", closed.delta ? "danach etwas leichter" : ""].filter(Boolean);
  plan.adjustments.push({ at: now, week: first, delta: closed.delta ?? 0, note: `${PAUSE_LABEL[pause.reason]}: ${days} Tag${days === 1 ? "" : "e"} Pause${parts.length ? ` – ${parts.join(", ")}` : ""}.` });
  plan.weeks = rebuild(plan, t, lib, first, resume > ymd(now) ? to : addYmd(ymd(now), -1));
  return plan;
}

/**
 * Plan nach abgeschlossenen Wochen anpassen (rein: liefert einen neuen Plan, Vergangenes bleibt unveraendert).
 * Die Regeln stehen oben in der Datei.
 */
export function adaptPlan(p: TrainingPlan, rides: RideRecord[], lib: Workout[], ftpNow: number, now = Date.now()): TrainingPlan {
  const t = templateById(p.templateId);
  if (!t) return p;
  if (activePause(p, now)) return p; // waehrend der Pause wird nichts bewertet
  const cur = currentWeek(p, now);
  if (Math.min(cur, p.weeks.length) <= p.evaluated) return p; // nichts Neues abgeschlossen
  const status = planStatus(p, rides, lib, now);
  let plan: TrainingPlan = { ...p, adjustments: [...p.adjustments], forcedRecovery: [...p.forcedRecovery] };
  const byId = new Map(lib.map((w) => [w.id, w]));
  for (let wk = p.evaluated; wk < Math.min(cur, p.weeks.length); wk++) {
    const ws = status.filter((s) => s.week === wk && s.state !== "paused");
    const done = ws.filter((s) => s.state === "done" || s.state === "replaced");
    // angefangene Einheiten zaehlen mit ihrem Anteil
    const compliance = ws.length ? (done.length + ws.reduce((a, s) => a + (s.state === "missed" ? s.share ?? 0 : 0), 0)) / ws.length : 1;
    const hard = ws.filter((s) => isHardKind(s.session.kind));
    // Intervalle „im Ziel“: geplantes Workout gefahren und mindestens 90 % der geplanten Intensitaet (IF) erreicht
    const hardOk = hard.every((s) => {
      if (s.state !== "done" || !s.rideId) return false;
      const r = rides.find((x) => x.id === s.rideId);
      const w = byId.get(s.session.workoutId);
      return !!r && !!w && r.summary.intensityFactor >= workoutInfo(w).intensityFactor * 0.9;
    });
    // Warnzeichen: Intensitaet heruntergestellt oder deutlich haerter empfunden als fuer die Art ueblich
    const ridden = done.flatMap((s) => { const r = rides.find((x) => x.id === s.rideId); return r ? [{ s, r }] : []; });
    const ints = ridden.flatMap(({ s, r }) => { const x = s.state === "done" && isHardKind(s.session.kind) ? rideExecution(r, byId.get(s.session.workoutId)) : null; return x && !x.estimated ? [x.intensity] : []; });
    const intensity = ints.length ? ints.reduce((a, b) => a + b, 0) / ints.length : 100;
    const tough = ridden.filter(({ s, r }) => s.state === "done" && r.feel && r.feel.rpe >= EXPECTED_RPE[s.session.kind] + 2).length;
    const weekEnd = sessionDate(plan, wk, 6) + DAY - 1;
    const tsb = pmcSeries(rides.filter((r) => isRealRide(r)), 1, weekEnd).at(-1)?.tsb ?? 0;
    const focus = plan.weeks[wk]?.focus;
    let delta = 0, note = "";
    if (tsb < -30 && wk + 1 < plan.weeks.length && focus !== "recovery") {
      plan.forcedRecovery.push(wk + 1);
      note = `Woche ${wk + 1}: stark ermüdet (Form ${fmtForm(tsb)}) – Woche ${wk + 2} wird zur Entlastungswoche.`;
    } else if (compliance < 0.5) {
      delta = -1;
      note = `Woche ${wk + 1}: ${done.length} von ${ws.length} Einheiten – die nächsten Wochen werden etwas leichter.`;
    } else if (intensity < 90) {
      delta = -1;
      note = `Woche ${wk + 1}: Intervalle im Schnitt auf ${Math.round(intensity)} % reduziert – die nächsten Wochen werden etwas leichter.`;
    } else if (tough >= 2) {
      delta = -1;
      note = `Woche ${wk + 1}: ${tough} Einheiten fühlten sich deutlich härter an als gedacht – die nächsten Wochen werden etwas leichter.`;
    } else if (intensity < REDUCED_INTENSITY || tough === 1) {
      note = `Woche ${wk + 1}: ${tough ? "eine Einheit fühlte sich deutlich härter an als gedacht" : `Intervalle mit ${Math.round(intensity)} % gefahren`} – die Stufe bleibt, bis es sich gut anfühlt.`;
    } else if (compliance >= 0.99 && tsb > -20 && hard.length > 0 && hardOk && focus === "build") {
      delta = 1;
      note = `Woche ${wk + 1}: alles geschafft und Intervalle im Ziel – die nächsten Wochen werden anspruchsvoller.`;
    }
    if (ftpNow >= plan.ftpAtEval * 1.03) {
      note = `${note ? `${note} ` : ""}FTP gestiegen (${plan.ftpAtEval} → ${ftpNow} W) – alle Watt-Ziele steigen automatisch mit.`;
      plan.ftpAtEval = ftpNow;
    }
    plan.shift = clamp(plan.shift + delta, -3, 3);
    if (note) plan.adjustments.push({ at: now, week: wk, note, delta });
    plan.evaluated = wk + 1;
  }
  // Zukuenftige Wochen (ab der aktuellen) neu erzeugen; Vergangenes bleibt, ebenso Einheiten bis einschliesslich heute.
  plan.weeks = rebuild(plan, t, lib, Math.max(0, cur), ymd(now));
  return plan;
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;
function isValidCustom(c: unknown): c is PlanCustom {
  if (c === undefined) return true;
  if (!c || typeof c !== "object") return false;
  const x = c as PlanCustom, num = (v: unknown, lo: number, hi: number) => v === undefined || (typeof v === "number" && v >= lo && v <= hi);
  return (x.days === undefined || (Array.isArray(x.days) && x.days.length >= 2 && x.days.length <= 7 && new Set(x.days).size === x.days.length && x.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)))
    && num(x.weekdayMax, 15, 600) && num(x.weekendMax, 15, 600) && num(x.hours, 1, 30)
    && (x.emphasis === undefined || (typeof x.emphasis === "string" && Object.hasOwn(KIND_LABEL, x.emphasis))) && (x.event === undefined || (typeof x.event === "string" && YMD.test(x.event)));
}

const isInt = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const isValidPauses = (v: unknown) => v === undefined || (Array.isArray(v) && v.length <= 100 && v.every((x: PlanPause) => !!x && typeof x.from === "string" && YMD.test(x.from)
  && (x.to === undefined || (typeof x.to === "string" && YMD.test(x.to))) && typeof x.reason === "string" && Object.hasOwn(PAUSE_LABEL, x.reason)
  && (x.gap === undefined || (!!x.gap && isInt(x.gap.week, 0, 15) && isInt(x.gap.weeks, 1, 104))) && (x.delta === undefined || isInt(x.delta, -3, 3)) && (x.easyWeek === undefined || isInt(x.easyWeek, 0, 15))));
const isValidMoves = (v: unknown) => v === undefined || (Array.isArray(v) && v.length <= 200 && v.every((x: PlanMove) => !!x && isInt(x.week, 0, 15) && isInt(x.a, 0, 6) && isInt(x.b, 0, 6)));

/** Plan aus fremder Quelle (Sicherung, Speicher) grob pruefen. */
export function isValidPlan(v: unknown): v is TrainingPlan {
  if (!v || typeof v !== "object") return false;
  const p = v as TrainingPlan;
  return p.version === 1 && typeof p.id === "string" && !!templateById(p.templateId) && typeof p.startDate === "string" && YMD.test(p.startDate) && isValidCustom(p.custom) && isValidPauses(p.pauses) && isValidMoves(p.moves)
    && Array.isArray(p.weeks) && p.weeks.length > 0 && p.weeks.length <= 16
    && p.level in LEVEL_LABEL && Number.isInteger(p.daysPerWeek) && p.daysPerWeek >= 2 && p.daysPerWeek <= 7
    && p.weeks.every((w, i) => w && w.index === i && Array.isArray(w.sessions) && w.sessions.length <= 7 && (w.phase === undefined || (typeof w.phase === "string" && w.phase.length <= 60))
      && w.sessions.every((s) => s && typeof s.workoutId === "string" && s.workoutId.length <= 80 && Number.isInteger(s.day) && s.day >= 0 && s.day <= 6 && s.kind in KIND_LABEL))
    && Array.isArray(p.adjustments) && Array.isArray(p.forcedRecovery) && p.forcedRecovery.every((x) => Number.isInteger(x))
    && Number.isFinite(p.shift) && Number.isInteger(p.evaluated) && p.evaluated >= 0;
}

/** Kennzahlen eines Plans fuer Vorschau und Suche (nur Aufbauwochen, laengste Einheit aus allen). */
export function planSummary(p: Pick<TrainingPlan, "weeks">, lib: Workout[]) {
  const info = planWorkoutInfo(lib), min = (x: PlanSession) => info.get(x.workoutId)?.min ?? 0;
  const build = p.weeks.filter((w) => w.focus === "build" && !w.partial), n = Math.max(1, build.length);
  return {
    hoursPerWeek: build.reduce((a, w) => a + w.sessions.reduce((b, x) => b + min(x), 0), 0) / 60 / n,
    tssPerWeek: build.reduce((a, w) => a + w.tss, 0) / n,
    hardPerWeek: build.reduce((a, w) => a + w.sessions.filter((x) => isHardKind(x.kind)).length, 0) / n,
    longestMin: Math.max(0, ...p.weeks.flatMap((w) => w.sessions.map(min))),
  };
}

/** Fortschritt fuer die Anzeige. */
export function planProgress(status: SessionStatus[]) {
  const past = status.filter((s) => s.state !== "planned" && s.state !== "today" && s.state !== "paused");
  const done = status.filter((s) => s.state === "done" || s.state === "replaced").length;
  return { total: status.length, done, missed: past.filter((s) => s.state === "missed").length };
}
