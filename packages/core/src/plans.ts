import { isRealRide, type RideRecord } from "./aggregate";
import { workoutInfo } from "./catalog";
import { fmtForm, pmcSeries } from "./pmc";
import type { Workout } from "./workout";

/**
 * Trainingsplaene ueber mehrere Wochen – rein und nachvollziehbar (keine Blackbox).
 *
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
  | "recovery" | "endurance" | "long" | "tempo" | "sweetspot" | "threshold" | "vo2" | "anaerobic" | "climb" | "durability" | "test" | "openers";
export type WeekFocus = "build" | "recovery" | "test";

export const LEVEL_LABEL: Record<FitnessLevel, string> = { beginner: "Einsteiger", intermediate: "Fortgeschritten", advanced: "Ambitioniert" };
export const KIND_LABEL: Record<SessionKind, string> = {
  recovery: "Erholung", endurance: "Grundlage", long: "Lange Ausfahrt", tempo: "Tempo", sweetspot: "Sweet Spot", threshold: "Schwelle",
  vo2: "VO2max", anaerobic: "Sprint", climb: "Berg", durability: "Ermüdungsresistenz", test: "FTP-Test", openers: "Vorbelastung",
};
export const FOCUS_LABEL: Record<WeekFocus, string> = { build: "Aufbau", recovery: "Entlastung", test: "Test" };
const HARD: SessionKind[] = ["tempo", "sweetspot", "threshold", "vo2", "anaerobic", "climb", "durability"];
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
};
const TEST_ID = "ftp-ramp";
const OPENERS_ID = "r-rec-openers";

interface Slot { kind: SessionKind | "longdur"; prio: number }
export interface PlanTemplate {
  id: string; name: string; description: string; icon: string; science: string;
  /** Standard- und erlaubte Dauer in Wochen */
  weeks: number; weekOptions: number[];
  /** Woche mit Einheitstypen fuer 6 Trainingstage; bei weniger Tagen bleiben die wichtigsten (prio 1 = wichtigste) */
  slots: Slot[];
  /** letzte Woche = FTP-Test */
  testAtEnd?: boolean;
  /** erste Woche als VO2max-Block (Blockperiodisierung) */
  blockFirstWeek?: boolean;
  /** Startniveau verschieben (Wiedereinstieg: leichter) */
  levelOffset?: number;
}

export const PLAN_TEMPLATES: PlanTemplate[] = [
  { id: "base", name: "Grundlage aufbauen", icon: "🫁", weeks: 8, weekOptions: [6, 8, 10, 12],
    description: "Viel ruhige Ausdauer, etwas Tempo – das Fundament für jede Saison",
    science: "Pyramidale Verteilung mit hohem Z2-Anteil (Stöggl & Sperlich 2014)",
    slots: [{ kind: "recovery", prio: 6 }, { kind: "endurance", prio: 2 }, { kind: "tempo", prio: 3 }, { kind: "endurance", prio: 5 }, { kind: "endurance", prio: 4 }, { kind: "long", prio: 1 }] },
  { id: "ftp", name: "FTP steigern", icon: "📈", weeks: 8, weekOptions: [6, 8, 10, 12], testAtEnd: true,
    description: "Sweet Spot und Schwelle im 3:1-Rhythmus, am Ende ein FTP-Test",
    science: "Schwellen- und Sweet-Spot-Intervalle verschieben die Laktatschwelle (Laursen & Jenkins 2002)",
    slots: [{ kind: "recovery", prio: 6 }, { kind: "threshold", prio: 1 }, { kind: "endurance", prio: 4 }, { kind: "sweetspot", prio: 2 }, { kind: "vo2", prio: 5 }, { kind: "long", prio: 3 }] },
  { id: "polarized", name: "Polarisiert 80/20", icon: "⚖️", weeks: 8, weekOptions: [6, 8, 10, 12], testAtEnd: true,
    description: "Locker oder richtig hart – kaum Mittelbereich. Bewährt bei gut trainierten Fahrern",
    science: "Polarisiertes Training: ~80 % locker, ~20 % hart (Seiler 2010; Stöggl & Sperlich 2014)",
    slots: [{ kind: "recovery", prio: 6 }, { kind: "vo2", prio: 1 }, { kind: "endurance", prio: 3 }, { kind: "vo2", prio: 4 }, { kind: "endurance", prio: 5 }, { kind: "long", prio: 2 }] },
  { id: "vo2block", name: "VO2max-Block", icon: "🫀", weeks: 4, weekOptions: [4, 6, 8], testAtEnd: true, blockFirstWeek: true,
    description: "Eine Woche mit vielen harten Intervallen, danach je eine Intervall-Einheit pro Woche",
    science: "Blockperiodisierung: 5 HIT-Einheiten in einer Woche (Rønnestad et al. 2014)",
    slots: [{ kind: "recovery", prio: 6 }, { kind: "vo2", prio: 1 }, { kind: "endurance", prio: 3 }, { kind: "anaerobic", prio: 5 }, { kind: "endurance", prio: 4 }, { kind: "long", prio: 2 }] },
  { id: "climb", name: "Berge & Gran Fondo", icon: "⛰", weeks: 10, weekOptions: [8, 10, 12],
    description: "Kraftausdauer am Berg, Sweet Spot und lange Ausfahrten mit hartem Finale",
    science: "Ermüdungsresistenz entscheidet lange Rennen (Maunder et al. 2021)",
    slots: [{ kind: "recovery", prio: 6 }, { kind: "climb", prio: 1 }, { kind: "endurance", prio: 4 }, { kind: "sweetspot", prio: 3 }, { kind: "endurance", prio: 5 }, { kind: "longdur", prio: 2 }] },
  { id: "comeback", name: "Wiedereinstieg", icon: "🌱", weeks: 4, weekOptions: [4, 6], levelOffset: -2,
    description: "Nach Pause oder Krankheit: sanft zurück, ohne Überlastung",
    science: "Schrittweise Belastungssteigerung senkt das Verletzungs- und Infektrisiko (Gabbett 2016)",
    slots: [{ kind: "recovery", prio: 5 }, { kind: "endurance", prio: 1 }, { kind: "endurance", prio: 3 }, { kind: "tempo", prio: 4 }, { kind: "recovery", prio: 6 }, { kind: "long", prio: 2 }] },
];

/** Wochentage (0 = Montag) fuer 2–7 Trainingstage. */
const DAYS: Record<number, number[]> = { 2: [2, 5], 3: [1, 3, 5], 4: [1, 3, 5, 6], 5: [1, 2, 3, 5, 6], 6: [0, 1, 2, 3, 5, 6], 7: [0, 1, 2, 3, 4, 5, 6] };
export const DAY_NAMES = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

export interface PlanSession { day: number; kind: SessionKind; workoutId: string }
export interface PlanWeek { index: number; focus: WeekFocus; sessions: PlanSession[]; tss: number }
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

function pick(kind: SessionKind, pos: number): string {
  if (kind === "test") return TEST_ID;
  if (kind === "openers") return OPENERS_ID;
  const list = PROGRESSIONS[kind];
  return list[clamp(Math.round(pos), 0, list.length - 1)]!;
}

export const templateById = (id: string) => PLAN_TEMPLATES.find((t) => t.id === id);

/** Fokus einer Woche: Mesozyklus 3:1 (Einsteiger 2:1), letzte Woche Test (falls vorgesehen). */
export function weekFocus(t: PlanTemplate, level: FitnessLevel, index: number, total: number, forced: number[] = []): WeekFocus {
  if (t.testAtEnd && index === total - 1) return "test";
  if (forced.includes(index)) return "recovery";
  const cycle = level === "beginner" ? 3 : 4;
  return index % cycle === cycle - 1 && index < total - 1 ? "recovery" : "build";
}

/** Eine Woche des Plans erzeugen (deterministisch). */
export function buildWeek(t: PlanTemplate, level: FitnessLevel, days: number, index: number, total: number, shift: number, forced: number[], lib: Workout[]): PlanWeek {
  const n = clamp(Math.round(days), 2, 7);
  const focus = weekFocus(t, level, index, total, forced);
  const cycle = level === "beginner" ? 3 : 4;
  // Progression: pro Aufbauwoche eine Stufe, pro abgeschlossenem Zyklus eine weitere
  const base = LEVEL_POS[level] + (t.levelOffset ?? 0) + Math.floor(index / cycle) + shift;
  const pos = base + (index % cycle);
  // die n wichtigsten Einheiten in der Reihenfolge der Woche; fuer 7 Tage kommt freitags Grundlage dazu
  const chosen = new Set([...t.slots].sort((a, b) => a.prio - b.prio).slice(0, n));
  const ordered = t.slots.filter((s) => chosen.has(s));
  while (ordered.length < n) ordered.splice(4, 0, { kind: "endurance", prio: 9 });
  const dayList = DAYS[n]!;
  let hardKept = 0;
  const sessions: PlanSession[] = ordered.map((s, i) => {
    let kind: SessionKind = s.kind === "longdur" ? (index % 2 ? "durability" : "long") : s.kind;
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
    }
    return { day: dayList[i]!, kind, workoutId: pick(kind, p) };
  });
  // Test-Woche: Tag vor dem Test → Vorbelastung statt Grundlage
  if (focus === "test") {
    const ti = sessions.findIndex((s) => s.kind === "test");
    if (ti > 0 && sessions[ti - 1]!.day === sessions[ti]!.day - 1) sessions[ti - 1] = { ...sessions[ti - 1]!, kind: "openers", workoutId: OPENERS_ID };
  }
  const byId = new Map(lib.map((w) => [w.id, w]));
  const tss = sessions.reduce((a, s) => { const w = byId.get(s.workoutId); return a + (w ? workoutInfo(w).tss : 0); }, 0);
  return { index, focus, sessions, tss: Math.round(tss) };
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

export function createPlan(o: { id: string; template: PlanTemplate; level: FitnessLevel; daysPerWeek: number; weeks: number; start: number; ftp: number; lib: Workout[]; now?: number }): TrainingPlan {
  const total = clamp(Math.round(o.weeks), 2, 16);
  const days = clamp(Math.round(o.daysPerWeek), 2, 7);
  return {
    version: 1, id: o.id, templateId: o.template.id, level: o.level, daysPerWeek: days, startDate: mondayOf(o.start),
    weeks: Array.from({ length: total }, (_, i) => buildWeek(o.template, o.level, days, i, total, 0, [], o.lib)),
    shift: 0, forcedRecovery: [], evaluated: 0, ftpAtStart: o.ftp, ftpAtEval: o.ftp, adjustments: [], createdAt: o.now ?? Date.now(),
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
    const fresh = buildWeek(t, plan.level, plan.daysPerWeek, w.index, plan.weeks.length, plan.shift, plan.forcedRecovery, lib);
    if (w.index !== cur) return fresh;
    const keep = w.sessions.filter((s) => sessionDate(plan, w.index, s.day) <= todayStart);
    const kept = new Set(keep.map((s) => s.day));
    return { ...fresh, sessions: [...keep, ...fresh.sessions.filter((s) => !kept.has(s.day) && sessionDate(plan, w.index, s.day) > todayStart)].sort((a, b) => a.day - b.day) };
  });
  return plan;
}

/** Plan aus fremder Quelle (Sicherung, Speicher) grob pruefen. */
export function isValidPlan(v: unknown): v is TrainingPlan {
  if (!v || typeof v !== "object") return false;
  const p = v as TrainingPlan;
  return p.version === 1 && typeof p.id === "string" && !!templateById(p.templateId) && typeof p.startDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.startDate)
    && Array.isArray(p.weeks) && p.weeks.length > 0 && p.weeks.length <= 16
    && p.level in LEVEL_LABEL && Number.isInteger(p.daysPerWeek) && p.daysPerWeek >= 2 && p.daysPerWeek <= 7
    && p.weeks.every((w, i) => w && w.index === i && Array.isArray(w.sessions) && w.sessions.length <= 7
      && w.sessions.every((s) => s && typeof s.workoutId === "string" && s.workoutId.length <= 80 && Number.isInteger(s.day) && s.day >= 0 && s.day <= 6 && s.kind in KIND_LABEL))
    && Array.isArray(p.adjustments) && Array.isArray(p.forcedRecovery) && p.forcedRecovery.every((x) => Number.isInteger(x))
    && Number.isFinite(p.shift) && Number.isInteger(p.evaluated) && p.evaluated >= 0;
}

/** Fortschritt fuer die Anzeige. */
export function planProgress(status: SessionStatus[]) {
  const past = status.filter((s) => s.state !== "planned" && s.state !== "today");
  const done = status.filter((s) => s.state === "done" || s.state === "replaced").length;
  return { total: status.length, done, missed: past.filter((s) => s.state === "missed").length };
}
