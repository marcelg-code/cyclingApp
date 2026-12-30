import { COLLECTIONS } from "./library";
import { flattenSteps, type Workout, type WorkoutStep } from "./workout";

/**
 * Workout-Baukasten: eigene Trainings aus Bausteinen (alle Ziele in % FTP – aendert sich die FTP,
 * passen sich die Watt automatisch an). Hier liegen die Bausteine und die Pruefung fremder/gespeicherter Daten.
 */
export interface BuilderPreset { id: string; name: string; icon: string; step: WorkoutStep }

const st = (sec: number, pct: number, label: string, cadence?: number): WorkoutStep => ({ type: "steady", durationSec: sec, percentFtp: pct, label, ...(cadence ? { cadence } : {}) });
const rp = (sec: number, from: number, to: number, label: string): WorkoutStep => ({ type: "ramp", durationSec: sec, fromPercent: from, toPercent: to, label });

export const BUILDER_PRESETS: BuilderPreset[] = [
  { id: "warm", name: "Einfahren", icon: "🌅", step: rp(600, 45, 75, "Einfahren") },
  { id: "recovery", name: "Erholung", icon: "🌿", step: st(300, 50, "Erholung") },
  { id: "endurance", name: "Grundlage", icon: "🫁", step: st(1200, 67, "Ausdauer") },
  { id: "tempo", name: "Tempo", icon: "🚴", step: st(600, 82, "Tempo") },
  { id: "sweetspot", name: "Sweet Spot", icon: "🍯", step: st(600, 90, "Sweet Spot") },
  { id: "threshold", name: "Schwelle", icon: "📈", step: st(480, 100, "Schwelle") },
  { id: "vo2", name: "VO2max", icon: "🫀", step: st(180, 115, "VO2max") },
  { id: "anaerobic", name: "Anaerob", icon: "💥", step: st(60, 140, "Anaerob") },
  { id: "sprint", name: "Sprint", icon: "⚡", step: st(15, 180, "Sprint", 110) },
  { id: "ramp", name: "Rampe", icon: "📐", step: rp(300, 70, 100, "Rampe") },
  { id: "intervals", name: "Intervalle", icon: "🔁", step: { type: "repeat", times: 5, steps: [st(180, 115, "Belastung"), st(180, 50, "Erholung")] } },
  { id: "3015", name: "30/15", icon: "⏱", step: { type: "repeat", times: 13, steps: [st(30, 120, "Hart"), st(15, 50, "Locker")] } },
  { id: "cool", name: "Ausfahren", icon: "🌇", step: rp(300, 65, 40, "Ausfahren") },
];

/** Grenzen fuer eigene Workouts */
export const CUSTOM_LIMITS = { maxSteps: 60, minSec: 5, maxSec: 4 * 3600, maxTotalSec: 6 * 3600, maxPct: 300, maxTimes: 50, maxWorkouts: 200 } as const;

/** Element von Position `from` nach `to` verschieben (fuer Drag & Drop), neues Array. */
export function moveItem<T>(arr: readonly T[], from: number, to: number): T[] {
  if (from < 0 || from >= arr.length) return [...arr];
  const out = [...arr];
  const [x] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, x!);
  return out;
}

/**
 * Schritte fuer den Baukasten aufbereiten: Wiederholungen mit genau 1–2 einfachen Abschnitten bleiben als Block,
 * verschachtelte oder laengere Wiederholungen werden aufgefaltet (z. B. 3 × [13 × 30/15, Pause] → 3 Bloecke + Pausen).
 * Die Belastung bleibt identisch.
 */
export function builderSteps(steps: WorkoutStep[]): WorkoutStep[] {
  return steps.flatMap((s): WorkoutStep[] => {
    if (s.type !== "repeat") return [s];
    if (s.steps.length <= 2 && s.steps.every((x) => x.type === "steady")) return [s];
    const inner = builderSteps(s.steps);
    return Array.from({ length: s.times }, () => inner).flat();
  });
}

const num = (v: unknown, lo: number, hi: number): number | null => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : null);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max) : "");

function sanitizeStep(v: unknown, depth: number): WorkoutStep | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const L = CUSTOM_LIMITS;
  const label = text(o.label, 40);
  const cadence = num(o.cadence, 40, 150);
  const extra = { ...(label ? { label } : {}), ...(cadence ? { cadence } : {}) };
  if (o.type === "steady") {
    const d = num(o.durationSec, L.minSec, L.maxSec), p = num(o.percentFtp, 0, L.maxPct);
    return d !== null && p !== null ? { type: "steady", durationSec: d, percentFtp: p, ...extra } : null;
  }
  if (o.type === "ramp") {
    const d = num(o.durationSec, L.minSec, L.maxSec), a = num(o.fromPercent, 0, L.maxPct), b = num(o.toPercent, 0, L.maxPct);
    return d !== null && a !== null && b !== null ? { type: "ramp", durationSec: d, fromPercent: a, toPercent: b, ...extra } : null;
  }
  if (o.type === "repeat" && depth === 0 && Array.isArray(o.steps) && o.steps.length >= 1 && o.steps.length <= 6) {
    const times = num(o.times, 1, L.maxTimes);
    const steps = o.steps.map((s) => sanitizeStep(s, 1));
    return times !== null && steps.every((s): s is WorkoutStep => !!s) ? { type: "repeat", times, steps } : null;
  }
  return null;
}

/**
 * Eigenes Workout pruefen (aus Speicher/Sicherung): nur bekannte Felder, begrenzte Werte, keine tiefe Verschachtelung.
 * Ungueltiges → null.
 */
export function sanitizeWorkout(v: unknown): Workout | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== "string" || !/^my-[A-Za-z0-9-]{4,64}$/.test(o.id)) return null;
  if (!Array.isArray(o.steps) || o.steps.length === 0 || o.steps.length > CUSTOM_LIMITS.maxSteps) return null;
  const steps = o.steps.map((s) => sanitizeStep(s, 0));
  if (!steps.every((s): s is WorkoutStep => !!s)) return null;
  const total = flattenSteps(steps).reduce((a, s) => a + s.durationSec, 0);
  if (total > CUSTOM_LIMITS.maxTotalSec) return null;
  const known = new Set(COLLECTIONS.filter((c) => !c.auto).map((c) => c.id));
  const collections = Array.isArray(o.collections) ? o.collections.filter((c): c is string => typeof c === "string" && known.has(c)).slice(0, 3) : [];
  const description = text(o.description, 200);
  return {
    version: 1, id: o.id, name: text(o.name, 60) || "Mein Workout", custom: true, steps,
    ...(description ? { description } : {}), ...(collections.length ? { collections } : {}), ...(o.shared === true ? { shared: true } : {}),
  };
}

/** Hoechstens so viele eigene Trainings teilt ein Mitglied */
export const MAX_SHARED_WORKOUTS = 30;

/** Fuer die Community: nur eigene, zum Teilen markierte Trainings – nur Name, Beschreibung, Kollektionen und Schritte (% FTP). */
export function shareableWorkouts(list: readonly Workout[]): Pick<Workout, "id" | "name" | "description" | "collections" | "steps">[] {
  return list.filter((w) => w.custom && w.shared && /^my-/.test(w.id)).slice(0, MAX_SHARED_WORKOUTS).map((w) => ({
    id: w.id, name: w.name, steps: w.steps, ...(w.description ? { description: w.description } : {}), ...(w.collections?.length ? { collections: w.collections } : {}),
  }));
}

const PUBLIC_ID = /^[A-Za-z0-9_-]{4,40}$/;
/** ID eines Trainings aus der Community (stabil je Mitglied und Training) */
export const communityWorkoutId = (publicId: string, id: string) => `c-${publicId}-${id.replace(/^my-/, "")}`;

/**
 * Trainings verbundener Mitglieder (vom Server) pruefen und als nur-lesbare Trainings aufbereiten: gleiche Grenzen wie eigene,
 * Autor als Anzeigename. Ungueltiges faellt weg.
 */
export function communityWorkouts(entries: unknown): Workout[] {
  if (!Array.isArray(entries)) return [];
  const out: Workout[] = [];
  const seen = new Set<string>();
  for (const e of entries.slice(0, 200)) {
    if (!e || typeof e !== "object") continue;
    const { author, workouts } = e as { author?: { publicId?: unknown; displayName?: unknown }; workouts?: unknown };
    const pid = typeof author?.publicId === "string" && PUBLIC_ID.test(author.publicId) ? author.publicId : null;
    if (!pid || !Array.isArray(workouts)) continue;
    const name = text(author?.displayName, 40) || "Mitglied";
    for (const x of workouts.slice(0, MAX_SHARED_WORKOUTS)) {
      const w = sanitizeWorkout(x);
      if (!w) continue;
      const id = communityWorkoutId(pid, w.id);
      if (seen.has(id)) continue;
      seen.add(id);
      const { custom: _c, shared: _s, ...rest } = w;
      out.push({ ...rest, id, author: name });
    }
  }
  return out;
}

/** Liste eigener Workouts pruefen (Doppelte IDs und Ueberzaehliges verwerfen). */
export function sanitizeWorkouts(v: unknown): Workout[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: Workout[] = [];
  for (const x of v.slice(0, CUSTOM_LIMITS.maxWorkouts)) {
    const w = sanitizeWorkout(x);
    if (w && !seen.has(w.id)) { seen.add(w.id); out.push(w); }
  }
  return out;
}
