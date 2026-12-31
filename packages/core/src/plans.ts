import { isRealRide, type RideRecord } from "./aggregate";
import { workoutInfo } from "./catalog";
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
 *  - alles geschafft, Form ok (TSB > −20) und Intervalle im Ziel → eine Stufe anspruchsvoller
 *  - FTP gestiegen → Hinweis (Watt-Ziele steigen automatisch)
 */
export type FitnessLevel = "beginner" | "intermediate" | "advanced";
export type SessionKind =
  | "recovery" | "endurance" | "long" | "tempo" | "sweetspot" | "threshold" | "vo2" | "anaerobic" | "climb" | "durability" | "race" | "test" | "openers";
export type WeekFocus = "build" | "recovery" | "test" | "taper";

export const LEVEL_LABEL: Record<FitnessLevel, string> = { beginner: "Einsteiger", intermediate: "Fortgeschritten", advanced: "Ambitioniert" };
export const KIND_LABEL: Record<SessionKind, string> = {
  recovery: "Erholung", endurance: "Grundlage", long: "Lange Ausfahrt", tempo: "Tempo", sweetspot: "Sweet Spot", threshold: "Schwelle",
  vo2: "VO2max", anaerobic: "Sprint", climb: "Berg", durability: "Ermüdungsresistenz", race: "Rennsimulation", test: "FTP-Test", openers: "Vorbelastung",
};
export const FOCUS_LABEL: Record<WeekFocus, string> = { build: "Aufbau", recovery: "Entlastung", test: "Test", taper: "Zuspitzung" };
const HARD: SessionKind[] = ["tempo", "sweetspot", "threshold", "vo2", "anaerobic", "climb", "durability", "race"];
export const isHardKind = (k: SessionKind) => HARD.includes(k);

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
/** Datum (Tagesbeginn, lokal) einer Einheit. */
export const sessionDate = (p: Pick<TrainingPlan, "startDate">, week: number, day: number) => {
  const s = new Date(parseYmd(p.startDate));
  return new Date(s.getFullYear(), s.getMonth(), s.getDate() + week * 7 + day).getTime();
};

export function createPlan(o: { id: string; template: PlanTemplate; level: FitnessLevel; daysPerWeek: number; weeks: number; start: number; ftp: number; lib: Workout[]; now?: number; custom?: PlanCustom }): TrainingPlan {
  const total = clamp(Math.round(o.weeks), 2, 16);
  const days = clamp(Math.round(o.custom?.days?.length ?? o.daysPerWeek), 2, 7);
  const startDate = mondayOf(o.start), n = new Date(o.now ?? Date.now()), today = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
  const info = planWorkoutInfo(o.lib);
  const weeks = Array.from({ length: total }, (_, i) => buildWeek(o.template, o.level, days, i, total, 0, [], o.lib, o.custom));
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
/** Index der aktuellen Woche (kann < 0 vor dem Start oder ≥ Laenge nach dem Ende sein). */
export const currentWeek = (p: TrainingPlan, now = Date.now()) => {
  // ueber Kalendertage rechnen (Sommer-/Winterzeit: Tage haben 23 bzw. 25 h)
  const d = new Date(now);
  const days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - parseYmd(p.startDate)) / DAY);
  return Math.floor(days / 7);
};

export type SessionState = "done" | "replaced" | "missed" | "today" | "planned";
export interface SessionStatus { week: number; session: PlanSession; date: number; state: SessionState; rideId?: string }

/**
 * Status aller Einheiten: erledigt, wenn am Tag (oder am Folgetag) das geplante Workout gefahren wurde;
 * „ersetzt“, wenn stattdessen eine andere Fahrt mit mindestens 60 % der geplanten Belastung (TSS) stattfand.
 */
export function planStatus(p: TrainingPlan, rides: RideRecord[], lib: Workout[], now = Date.now()): SessionStatus[] {
  const today = new Date(now); const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const start = parseYmd(p.startDate);
  const end = start + p.weeks.length * 7 * DAY + DAY;
  const pool = rides.filter((r) => r.startedAt >= start && r.startedAt < end && isRealRide(r)).sort((a, b) => a.startedAt - b.startedAt);
  const used = new Set<string>();
  const byId = new Map(lib.map((w) => [w.id, w]));
  const out: SessionStatus[] = [];
  for (const w of p.weeks) {
    for (const s of w.sessions) {
      const date = sessionDate(p, w.index, s.day);
      const inWindow = (r: RideRecord) => !used.has(r.id) && r.startedAt >= date && r.startedAt < date + 2 * DAY && r.startedAt < now + DAY;
      let ride = pool.find((r) => inWindow(r) && r.workoutId === s.workoutId);
      let state: SessionState | null = ride ? "done" : null;
      if (!ride) {
        const planned = byId.get(s.workoutId);
        const need = planned ? workoutInfo(planned).tss * 0.6 : 20;
        ride = pool.find((r) => inWindow(r) && r.startedAt < date + DAY && r.summary.tss >= need);
        if (ride) state = "replaced";
      }
      if (ride) used.add(ride.id);
      if (!state) state = date === todayStart ? "today" : date < todayStart ? "missed" : "planned";
      out.push({ week: w.index, session: s, date, state, ...(ride ? { rideId: ride.id } : {}) });
    }
  }
  return out;
}

/** Heutige Einheit (falls geplant und noch offen) oder null. */
export function planToday(p: TrainingPlan, rides: RideRecord[], lib: Workout[], now = Date.now()): SessionStatus | null {
  return planStatus(p, rides, lib, now).find((s) => s.state === "today") ?? null;
}

/**
 * Plan nach abgeschlossenen Wochen anpassen (rein: liefert einen neuen Plan, Vergangenes bleibt unveraendert).
 * Die Regeln stehen oben in der Datei.
 */
export function adaptPlan(p: TrainingPlan, rides: RideRecord[], lib: Workout[], ftpNow: number, now = Date.now()): TrainingPlan {
  const t = templateById(p.templateId);
  if (!t) return p;
  const cur = currentWeek(p, now);
  if (Math.min(cur, p.weeks.length) <= p.evaluated) return p; // nichts Neues abgeschlossen
  const status = planStatus(p, rides, lib, now);
  let plan: TrainingPlan = { ...p, adjustments: [...p.adjustments], forcedRecovery: [...p.forcedRecovery] };
  const byId = new Map(lib.map((w) => [w.id, w]));
  for (let wk = p.evaluated; wk < Math.min(cur, p.weeks.length); wk++) {
    const ws = status.filter((s) => s.week === wk);
    const done = ws.filter((s) => s.state === "done" || s.state === "replaced");
    const compliance = ws.length ? done.length / ws.length : 1;
    const hard = ws.filter((s) => isHardKind(s.session.kind));
    // Intervalle „im Ziel“: geplantes Workout gefahren und mindestens 90 % der geplanten Intensitaet (IF) erreicht
    const hardOk = hard.every((s) => {
      if (s.state !== "done" || !s.rideId) return false;
      const r = rides.find((x) => x.id === s.rideId);
      const w = byId.get(s.session.workoutId);
      return !!r && !!w && r.summary.intensityFactor >= workoutInfo(w).intensityFactor * 0.9;
    });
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
  // Zukuenftige Wochen (ab der aktuellen) neu erzeugen; Vergangenes bleibt.
  // In der laufenden Woche bleiben die Einheiten bis einschliesslich heute stehen (schon gefahren oder heute geplant).
  const from = Math.max(0, cur);
  const d = new Date(now), todayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  plan.weeks = plan.weeks.map((w) => {
    if (w.index < from) return w;
    const fresh = buildWeek(t, plan.level, plan.daysPerWeek, w.index, plan.weeks.length, plan.shift, plan.forcedRecovery, lib, plan.custom);
    if (w.index !== cur) return fresh;
    const keep = w.sessions.filter((s) => sessionDate(plan, w.index, s.day) <= todayStart);
    const kept = new Set(keep.map((s) => s.day));
    return { ...fresh, sessions: [...keep, ...fresh.sessions.filter((s) => !kept.has(s.day) && sessionDate(plan, w.index, s.day) > todayStart)].sort((a, b) => a.day - b.day) };
  });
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

/** Plan aus fremder Quelle (Sicherung, Speicher) grob pruefen. */
export function isValidPlan(v: unknown): v is TrainingPlan {
  if (!v || typeof v !== "object") return false;
  const p = v as TrainingPlan;
  return p.version === 1 && typeof p.id === "string" && !!templateById(p.templateId) && typeof p.startDate === "string" && YMD.test(p.startDate) && isValidCustom(p.custom)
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
  const past = status.filter((s) => s.state !== "planned" && s.state !== "today");
  const done = status.filter((s) => s.state === "done" || s.state === "replaced").length;
  return { total: status.length, done, missed: past.filter((s) => s.state === "missed").length };
}
