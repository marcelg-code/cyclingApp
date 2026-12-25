import { CUSTOM_LIMITS, sanitizeWorkout } from "./customWorkout";
import { flattenSteps, type Workout, type WorkoutStep } from "./workout";

/**
 * Trainingsdateien anderer Apps einlesen (TrainingPeaks, intervals.icu, Zwift, TrainerRoad …):
 * - ZWO (Zwift-Workout, XML; Leistung als Anteil der FTP, z. B. 0.9 = 90 %)
 * - MRC (Zeit in Minuten + % FTP)
 * - ERG (Zeit in Minuten + Watt; umgerechnet mit der FTP aus der Datei, sonst mit der eigenen FTP)
 * Ergebnis ist ein normales eigenes Workout in % FTP (gleiche Grenzen wie der Baukasten, `sanitizeWorkout`).
 * Rein, ohne Browser-APIs: XML wird hier mit einfachen Mustern gelesen (keine Entitaeten-Erweiterung, kein DTD).
 */
export type WorkoutFileKind = "zwo" | "mrc" | "erg";

export type WorkoutFileResult =
  | { ok: true; workout: Workout; kind: WorkoutFileKind; warnings: string[] }
  | { ok: false; error: string };

/** Groesste Datei, die eingelesen wird (Zeichen) */
export const MAX_WORKOUT_FILE_CHARS = 512 * 1024;

/** Ersatzwerte fuer Abschnitte ohne festes Ziel (Workout-Modus braucht immer ein Ziel in % FTP) */
export const FREE_RIDE_PERCENT = 60;
export const MAX_EFFORT_PERCENT = 150;

/** Dateiart aus Name oder Inhalt erkennen */
export function detectWorkoutFile(fileName: string, text: string): WorkoutFileKind | null {
  const ext = /\.([a-z0-9]+)$/i.exec(fileName)?.[1]?.toLowerCase();
  if (ext === "zwo" || /<workout_file[\s>]/i.test(text)) return "zwo";
  if (/\[COURSE HEADER\]/i.test(text) || ext === "mrc" || ext === "erg") {
    const unit = /^\s*MINUTES\s+(PERCENT|WATTS)\b/im.exec(text)?.[1]?.toUpperCase();
    if (unit === "PERCENT") return "mrc";
    if (unit === "WATTS") return "erg";
    return ext === "mrc" ? "mrc" : ext === "erg" ? "erg" : null;
  }
  return null;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) && n >= 32 && n < 0x110000 ? String.fromCodePoint(n) : "";
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    });
}
const clean = (s: string, max: number) => decode(s).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

function tagText(xml: string, tag: string): string {
  const m = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i").exec(xml);
  return m ? m[1]! : "";
}

function attrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of s.matchAll(/([A-Za-z_][\w.-]*)\s*=\s*("([^"]*)"|'([^']*)')/g)) out[m[1]!.toLowerCase()] = m[3] ?? m[4] ?? "";
  return out;
}

const pct = (v: string | undefined): number | null => {
  if (v === undefined || v.trim() === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return null;
  // ZWO: Anteil der FTP (0.9). Werte > 5 sind offensichtlich schon Prozent (manche Exporte) – dann so lassen.
  return Math.round(n > 5 ? n : n * 100);
};
const secs = (v: string | undefined): number | null => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
};
const cad = (v: string | undefined) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 40 && n <= 150 ? Math.round(n) : undefined;
};

function steady(durationSec: number, percentFtp: number, label?: string, cadence?: number): WorkoutStep {
  return { type: "steady", durationSec, percentFtp, ...(label ? { label } : {}), ...(cadence ? { cadence } : {}) };
}
function ramp(durationSec: number, fromPercent: number, toPercent: number, label?: string, cadence?: number): WorkoutStep {
  if (fromPercent === toPercent) return steady(durationSec, fromPercent, label, cadence);
  return { type: "ramp", durationSec, fromPercent, toPercent, ...(label ? { label } : {}), ...(cadence ? { cadence } : {}) };
}

/** ZWO-Abschnitte lesen */
export function parseZwo(xml: string): { name: string; description: string; steps: WorkoutStep[]; warnings: string[] } {
  const body = tagText(xml, "workout");
  const steps: WorkoutStep[] = [];
  const warnings = new Set<string>();
  for (const m of body.matchAll(/<([A-Za-z]+)\b([^>]*?)\/?>/g)) {
    const tag = m[1]!.toLowerCase();
    const a = attrs(m[2]!);
    const d = secs(a.duration);
    const c = cad(a.cadence);
    // Bereich (PowerLow/PowerHigh) oder fester Wert (Power)
    const p = pct(a.power), lo = pct(a.powerlow), hi = pct(a.powerhigh);
    switch (tag) {
      case "steadystate": {
        const v = p ?? (lo !== null && hi !== null ? Math.round((lo + hi) / 2) : lo ?? hi);
        if (d && v !== null) steps.push(steady(d, v, undefined, c));
        break;
      }
      case "warmup":
        if (d && lo !== null && hi !== null) steps.push(ramp(d, Math.min(lo, hi), Math.max(lo, hi), "Einfahren", c));
        else if (d && p !== null) steps.push(steady(d, p, "Einfahren", c));
        break;
      case "cooldown":
        // Ausfahren wird immer leichter – manche Apps schreiben PowerLow/PowerHigh vertauscht
        if (d && lo !== null && hi !== null) steps.push(ramp(d, Math.max(lo, hi), Math.min(lo, hi), "Ausfahren", c));
        else if (d && p !== null) steps.push(steady(d, p, "Ausfahren", c));
        break;
      case "ramp":
        if (d && lo !== null && hi !== null) steps.push(ramp(d, lo, hi, undefined, c));
        else if (d && p !== null) steps.push(steady(d, p, undefined, c));
        break;
      case "intervalst": {
        const times = Math.round(Number(a.repeat));
        const on = secs(a.onduration), off = secs(a.offduration);
        const onP = pct(a.onpower) ?? pct(a.powerontop) ?? pct(a.poweronhigh), offP = pct(a.offpower) ?? pct(a.powerofflow);
        if (times >= 1 && on && onP !== null) {
          const inner = [steady(on, onP, "Belastung", c)];
          if (off && offP !== null) inner.push(steady(off, offP, "Erholung", cad(a.cadenceresting)));
          steps.push(times === 1 ? inner[0]! : { type: "repeat", times, steps: inner });
          if (times === 1 && inner[1]) steps.push(inner[1]);
        }
        break;
      }
      case "freeride":
        if (d) { steps.push(steady(d, FREE_RIDE_PERCENT, "Frei fahren", c)); warnings.add(`„Frei fahren“ wird mit ${FREE_RIDE_PERCENT} % FTP gefahren.`); }
        break;
      case "maxeffort":
        if (d) { steps.push(steady(d, MAX_EFFORT_PERCENT, "Maximal", c)); warnings.add(`„Maximal“ wird mit ${MAX_EFFORT_PERCENT} % FTP gefahren.`); }
        break;
      default:
        break; // textevent, Kommentare usw.
    }
  }
  return { name: clean(tagText(xml, "name"), 60), description: clean(tagText(xml, "description"), 200), steps, warnings: [...warnings] };
}

/** MRC/ERG: Punkte (Minute, Wert) → Abschnitte; Werte in % FTP (ERG: Watt / FTP) */
export function parseErgMrc(text: string, ftp: number | null): { name: string; description: string; steps: WorkoutStep[]; ftpUsed: number | null; error?: string } {
  const header = /\[COURSE HEADER\]([\s\S]*?)\[END COURSE HEADER\]/i.exec(text)?.[1] ?? "";
  const field = (k: string) => new RegExp(`^\\s*${k}\\s*=\\s*(.*)$`, "im").exec(header)?.[1]?.trim() ?? "";
  const unit = /^\s*MINUTES\s+(PERCENT|WATTS)\b/im.exec(header)?.[1]?.toUpperCase() ?? "PERCENT";
  const fileFtp = Number(field("FTP"));
  const ftpUsed = unit === "WATTS" ? (Number.isFinite(fileFtp) && fileFtp >= 50 && fileFtp <= 600 ? fileFtp : ftp) : null;
  const name = clean(field("FILE NAME").replace(/\.(erg|mrc)$/i, ""), 60);
  const description = clean(field("DESCRIPTION"), 200);
  if (unit === "WATTS" && !(ftpUsed && ftpUsed > 0)) return { name, description, steps: [], ftpUsed: null, error: "Für eine ERG-Datei (Watt) wird eine FTP gebraucht." };
  const data = /\[COURSE DATA\]([\s\S]*?)(\[END COURSE DATA\]|$)/i.exec(text)?.[1] ?? "";
  const pts: Array<[number, number]> = [];
  for (const line of data.split(/\r?\n/)) {
    const m = /^\s*(-?[\d.]+)\s+(-?[\d.]+)/.exec(line);
    if (!m) continue;
    const t = Number(m[1]), v = Number(m[2]);
    if (!Number.isFinite(t) || !Number.isFinite(v) || t < 0 || v < 0) continue;
    pts.push([t * 60, unit === "WATTS" ? (v / ftpUsed!) * 100 : v]);
  }
  const steps: WorkoutStep[] = [];
  let carry = 0; // Reste kurzer Abschnitte (<1 s) aufsummieren, damit die Gesamtdauer stimmt
  for (let i = 1; i < pts.length; i++) {
    const [t0, a] = pts[i - 1]!, [t1, b] = pts[i]!;
    const dt = t1 - t0 + carry;
    if (dt < 1) { carry = Math.max(0, dt); continue; }
    carry = 0;
    steps.push(ramp(Math.round(dt), Math.round(a), Math.round(b)));
  }
  return { name, description, steps, ftpUsed };
}

const sameStep = (x: WorkoutStep, y: WorkoutStep) => JSON.stringify(x) === JSON.stringify(y);

/** Gleiche aufeinanderfolgende Dauer-Abschnitte zusammenlegen, sehr kurze an den Nachbarn haengen */
export function mergeSteps(steps: WorkoutStep[]): WorkoutStep[] {
  const out: WorkoutStep[] = [];
  for (const s of steps) {
    const prev = out[out.length - 1];
    if (prev && prev.type === "steady" && s.type === "steady" && prev.percentFtp === s.percentFtp && prev.cadence === s.cadence && prev.label === s.label) {
      out[out.length - 1] = { ...prev, durationSec: prev.durationSec + s.durationSec };
    } else out.push(s);
  }
  // Abschnitte unter der Mindestdauer: an den vorigen (sonst naechsten) Abschnitt anhaengen
  const min = CUSTOM_LIMITS.minSec;
  for (let i = 0; i < out.length; i++) {
    const s = out[i]!;
    if (s.type === "repeat" || s.durationSec >= min) continue;
    const j = i > 0 ? i - 1 : i + 1;
    const n = out[j];
    if (n && n.type !== "repeat") { out[j] = { ...n, durationSec: n.durationSec + s.durationSec }; out.splice(i, 1); i--; }
  }
  return out;
}

/**
 * Wiederholungen erkennen (A B A B A B → 3 × [A B]), damit lange Dateien unter die Abschnitt-Grenze passen
 * und im Fahrbild als Bloecke erscheinen. Periode 1–4 Abschnitte, mindestens 2 Wiederholungen.
 */
export function compressRepeats(steps: WorkoutStep[]): WorkoutStep[] {
  const out: WorkoutStep[] = [];
  let i = 0;
  while (i < steps.length) {
    let best: { p: number; n: number } | null = null;
    for (let p = 1; p <= 4; p++) {
      if (steps.slice(i, i + p).some((s) => s.type === "repeat")) break;
      let n = 1;
      while (i + (n + 1) * p <= steps.length && steps.slice(i + n * p, i + (n + 1) * p).every((s, k) => sameStep(s, steps[i + k]!))) n++;
      // nur lohnend, wenn mindestens 2 Wiederholungen und p > 1 (p = 1 wurde schon zusammengelegt) oder Rampen
      if (n >= 2 && (!best || n * p > best.n * best.p)) best = { p, n };
    }
    if (best && best.p * best.n >= 3) {
      out.push({ type: "repeat", times: best.n, steps: steps.slice(i, i + best.p) });
      i += best.p * best.n;
    } else { out.push(steps[i]!); i++; }
  }
  return out;
}

const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
};

/**
 * Trainingsdatei → eigenes Workout. `id` vorgeben (z. B. "my-plan-123" fuer geplante Einheiten),
 * sonst stabile ID aus dem Inhalt (gleiche Datei zweimal = gleiches Workout).
 */
export function parseWorkoutFile(text: string, fileName: string, opts: { ftp?: number | null; id?: string; source?: string } = {}): WorkoutFileResult {
  if (typeof text !== "string" || !text.trim()) return { ok: false, error: "Die Datei ist leer." };
  if (text.length > MAX_WORKOUT_FILE_CHARS) return { ok: false, error: "Die Datei ist zu groß." };
  const kind = detectWorkoutFile(fileName, text);
  if (!kind) return { ok: false, error: "Unbekanntes Format – unterstützt werden ZWO, MRC und ERG." };
  let name = "", description = "", steps: WorkoutStep[] = [];
  const warnings: string[] = [];
  if (kind === "zwo") {
    if (!/<workout_file[\s>]/i.test(text)) return { ok: false, error: "Keine gültige ZWO-Datei." };
    const sport = clean(tagText(text, "sportType"), 20).toLowerCase();
    if (sport && sport !== "bike") return { ok: false, error: "Das ist kein Rad-Training." };
    const z = parseZwo(text);
    ({ name, description, steps } = z);
    warnings.push(...z.warnings);
  } else {
    const r = parseErgMrc(text, opts.ftp ?? null);
    if (r.error) return { ok: false, error: r.error };
    ({ name, description, steps } = r);
    if (kind === "erg" && r.ftpUsed) warnings.push(`Watt umgerechnet mit FTP ${Math.round(r.ftpUsed)} W.`);
  }
  steps = compressRepeats(mergeSteps(steps));
  if (!steps.length) return { ok: false, error: "Die Datei enthält keine Abschnitte." };
  if (steps.length > CUSTOM_LIMITS.maxSteps) return { ok: false, error: `Zu viele Abschnitte (${steps.length}, höchstens ${CUSTOM_LIMITS.maxSteps}).` };
  const total = flattenSteps(steps).reduce((s, x) => s + x.durationSec, 0);
  if (total > CUSTOM_LIMITS.maxTotalSec) return { ok: false, error: "Das Training ist länger als 6 Stunden." };
  const high = flattenSteps(steps).some((s) => (s.type === "steady" ? s.percentFtp : Math.max(s.fromPercent, s.toPercent)) > CUSTOM_LIMITS.maxPct);
  if (high) warnings.push(`Ziele über ${CUSTOM_LIMITS.maxPct} % FTP werden begrenzt.`);
  const base = fileName.replace(/^.*[\\/]/, "").replace(/\.[a-z0-9]+$/i, "");
  const id = opts.id ?? `my-file-${hash(text)}`;
  const desc = [description, opts.source ? `Importiert aus ${opts.source}.` : ""].filter(Boolean).join(" ").slice(0, 200);
  const w = sanitizeWorkout({ version: 1, id, name: name || clean(base, 60) || "Importiertes Training", description: desc, steps });
  if (!w) return { ok: false, error: "Die Datei enthält ungültige Werte." };
  return { ok: true, workout: w, kind, warnings };
}
