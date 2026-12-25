import type { RideRecord } from "./aggregate";
import { workoutInfo, workoutPercentSeries } from "./catalog";
import { CTL_DAYS, ATL_DAYS, fmtForm, formState, pmcSeries, pmcWeight } from "./pmc";
import { suggestWorkout, type SuggestionKind } from "./suggest";
import type { Workout } from "./workout";

/**
 * Trainingsberatung: Was bewirkt ein Training, was richtet es mit der Form an und passt es heute?
 * Nachvollziehbare Regeln (keine Blackbox), dieselben Schwellen wie die Empfehlung (`suggest.ts`)
 * und die Form-Zonen nach Friel (`pmc.ts` `formState`).
 */

/** Schwerpunkt eines Trainings */
export type TrainingFocus = SuggestionKind | "anaerobic" | "ftptest";
/** Passt das Training heute? */
export type AdviceFit = "ideal" | "good" | "caution" | "avoid";

export interface FormContext {
  /** Fitness, Ermüdung (inkl. heutiger Fahrten) und Form heute früh */
  ctl: number; atl: number; tsb: number;
  /** TSS der letzten 24 h */
  tss24: number;
  /** harte Einheit (IF ≥ 0,9 oder Schwelle/VO2max/anaerob/Test) in den letzten 48 h */
  hard48: boolean;
  /** Tage seit der letzten Fahrt (null = noch keine) */
  daysSinceLast: number | null;
  /** Art der heutigen Empfehlung */
  suggested: SuggestionKind;
}

export interface WorkoutImpact {
  tss: number;
  /** Form morgen früh, wenn du das Training heute fährst */
  formTomorrow: number;
  /** Form morgen früh ohne Training */
  formTomorrowRest: number;
  /** Fitness- und Ermüdungszuwachs durch das Training */
  ctlDelta: number; atlDelta: number;
  /** Ruhetage, bis die Form wieder auf dem heutigen Stand ist (höchstens bis „frisch“, +5); 0 = sofort, > 14 = länger */
  recoveryDays: number;
}

export interface WorkoutAdvice {
  focus: TrainingFocus;
  focusLabel: string;
  /** Wirkung im Körper (Anpassung) */
  effect: string;
  /** Wozu das gut ist */
  benefit: string;
  impact: WorkoutImpact;
  fit: AdviceFit;
  /** Warum es heute passt oder nicht */
  fitText: string;
}

export const TRAINING_FOCUS_LABEL: Record<TrainingFocus, string> = {
  recovery: "Erholung", endurance: "Grundlage", "tempo-sweetspot": "Tempo & Sweet Spot", threshold: "Schwelle",
  vo2max: "VO2max", anaerobic: "Anaerob & Sprint", ftptest: "FTP-Test",
};
export const FIT_LABEL: Record<AdviceFit, string> = {
  ideal: "Ideal heute", good: "Passt heute", caution: "Mit Vorsicht", avoid: "Heute eher nicht",
};

const FOCUS_TEXT: Record<TrainingFocus, { effect: string; benefit: string }> = {
  recovery: {
    effect: "Sehr locker (< 55 % FTP): fördert die Durchblutung und den Abtransport von Stoffwechselprodukten, ohne neue Ermüdung zu setzen.",
    benefit: "Beschleunigt die Erholung zwischen harten Tagen – die Anpassung an das vorige Training passiert jetzt.",
  },
  endurance: {
    effect: "Zone 2: mehr Mitochondrien und Kapillaren, besserer Fettstoffwechsel, größeres Schlagvolumen des Herzens.",
    benefit: "Die Basis für alles: längere Ausdauer, schnellere Erholung zwischen Intervallen, sparsamerer Umgang mit Kohlenhydraten.",
  },
  "tempo-sweetspot": {
    effect: "76–94 % FTP: trainiert Muskelausdauer und Glykogenspeicher und schiebt die Schwelle nach oben.",
    benefit: "Viel Reiz pro Minute bei vertretbarer Ermüdung – gut, um die FTP zu heben, wenn die Zeit knapp ist.",
  },
  threshold: {
    effect: "An der FTP: verbessert den Laktatabbau und die Leistung, die du rund eine Stunde halten kannst.",
    benefit: "Hebt die FTP direkt – für lange Anstiege, Zeitfahren und Tempo in der Gruppe.",
  },
  vo2max: {
    effect: "106–120 % FTP: fordert Herz und Sauerstoffaufnahme maximal; hebt die VO2max – die Obergrenze, von der auch die FTP profitiert.",
    benefit: "Mehr Leistung für 3–8 min: kurze Anstiege, Attacken, Löcher zufahren.",
  },
  anaerobic: {
    effect: "Weit über VO2max: trainiert die anaerobe Kapazität und die neuromuskuläre Ansteuerung (schnelle Muskelfasern).",
    benefit: "Antritte, Sprints und kurze Rampen – braucht frische Beine und volle Erholung zwischen den Sprints.",
  },
  ftptest: {
    effect: "Kein Trainingsreiz im eigentlichen Sinn: misst deine aktuelle Leistungsfähigkeit.",
    benefit: "Danach stimmen Zonen und Trainingsziele wieder – aussagekräftig nur, wenn du frisch bist.",
  },
};

/** Wie hart ist der Schwerpunkt (0 = Erholung … 4 = VO2max/anaerob/Test)? */
const RANK: Record<TrainingFocus, number> = { recovery: 0, endurance: 1, "tempo-sweetspot": 2, threshold: 3, vo2max: 4, anaerobic: 4, ftptest: 4 };
const FOCUS_COLLECTIONS: TrainingFocus[] = ["recovery", "endurance", "tempo-sweetspot", "threshold", "vo2max", "anaerobic"];

/** Schwerpunkt: Test-Tag, sonst die erste Trainingsart-Kollektion, sonst aus dem Zonenprofil */
export function trainingFocus(w: Workout): TrainingFocus {
  if (w.tags?.includes("ftptest") || w.collections?.includes("ftp-tests")) return "ftptest";
  const col = (w.collections ?? []).find((c): c is TrainingFocus => (FOCUS_COLLECTIONS as string[]).includes(c));
  if (col) return col;
  const pct = workoutPercentSeries(w);
  let z3 = 0, z4 = 0, z5 = 0, z6 = 0;
  for (const p of pct) { if (p > 120) z6++; else if (p > 105) z5++; else if (p > 90) z4++; else if (p > 75) z3++; }
  if (z6 >= 60) return "anaerobic";
  if (z5 >= 6 * 60) return "vo2max";
  if (z4 >= 10 * 60) return "threshold";
  if (z3 >= 15 * 60) return "tempo-sweetspot";
  return workoutInfo(w).intensityFactor < 0.6 ? "recovery" : "endurance";
}

const DAY = 86_400_000;
const HARD = ["threshold", "vo2max", "anaerobic", "ftptest"];

/** Form heute aus den Fahrten (Demo-Fahrten zählen nur, wenn es keine echten gibt – wie bei der Empfehlung) */
export function formContext(rides: RideRecord[], library: Workout[], now = Date.now()): FormContext {
  const real = rides.filter((r) => r.source !== "demo" || rides.every((x) => x.source === "demo"));
  const last = pmcSeries(real, 1, now).at(-1);
  const past = real.filter((r) => r.startedAt <= now);
  const recent = (ms: number) => past.filter((r) => r.startedAt > now - ms);
  const lastRide = past.reduce((m, r) => Math.max(m, r.startedAt), 0);
  return {
    ctl: last?.ctl ?? 0, atl: last?.atl ?? 0, tsb: last?.tsb ?? 0,
    tss24: recent(DAY).reduce((s, r) => s + r.summary.tss, 0),
    hard48: recent(2 * DAY).some((r) => r.summary.intensityFactor >= 0.9 || HARD.includes(r.category)),
    daysSinceLast: lastRide ? (now - lastRide) / DAY : null,
    suggested: suggestWorkout(real, library, now).kind,
  };
}

/** Folgen für Fitness/Ermüdung/Form – dieselbe Rechnung wie `pmcSeries` (Gewicht 1/τ) */
export function workoutImpact(tss: number, c: Pick<FormContext, "ctl" | "atl" | "tsb">): WorkoutImpact {
  const kC = pmcWeight(CTL_DAYS), kA = pmcWeight(ATL_DAYS);
  const ctlDelta = tss * kC, atlDelta = tss * kA;
  let ctl = c.ctl + ctlDelta, atl = c.atl + atlDelta;
  const formTomorrow = ctl - atl;
  const target = Math.min(c.tsb, 5);
  let recoveryDays = 0;
  for (let tsb = formTomorrow; tsb < target - 1e-9 && recoveryDays <= 14; recoveryDays++) {
    ctl *= 1 - kC; atl *= 1 - kA; tsb = ctl - atl;
  }
  return { tss, formTomorrow, formTomorrowRest: c.ctl - c.atl, ctlDelta, atlDelta, recoveryDays };
}

const RISK = -30;

/** Beratung zu einem Training für die heutige Form */
export function workoutAdvice(w: Workout, c: FormContext): WorkoutAdvice {
  const focus = trainingFocus(w);
  const rank = RANK[focus];
  const impact = workoutImpact(workoutInfo(w).tss, c);
  const form = `Form ${fmtForm(c.tsb)}`;
  const state = formState(c.tsb);
  let fit: AdviceFit, fitText: string;

  if (c.tss24 > 100 || c.tsb < RISK) {
    const why = c.tss24 > 100 ? `Gestern war hart (${Math.round(c.tss24)} TSS)` : `Du bist stark ermüdet (${form}, hohes Risiko)`;
    if (rank === 0) { fit = "good"; fitText = `${why} – genau richtig: locker kurbeln, damit die Form wächst.`; }
    else if (rank === 1) { fit = "caution"; fitText = `${why} – wenn überhaupt, nur kurz und sehr locker; Erholung wäre besser.`; }
    else { fit = "avoid"; fitText = `${why} – harte Reize jetzt bringen wenig und erhöhen das Risiko. Erst erholen.`; }
  } else if (c.tsb < -20 || c.hard48) {
    const why = c.hard48 ? "Harte Einheit in den letzten 48 h" : `Etwas müde (${form})`;
    if (rank <= 1) { fit = "good"; fitText = `${why} – ruhig fahren festigt den Effekt, ohne die Ermüdung hochzutreiben.`; }
    else if (rank === 2) { fit = "caution"; fitText = `${why} – Sweet Spot geht, aber eher kurz; Grundlage wäre schonender.`; }
    else { fit = "avoid"; fitText = `${why} – für Intervalle an oder über der Schwelle fehlt die Frische, die Qualität leidet.`; }
  } else if (c.daysSinceLast === null || c.daysSinceLast > 10) {
    const why = c.daysSinceLast === null ? "Noch keine Fahrten" : "Längere Pause";
    if (rank <= 1) { fit = "good"; fitText = `${why} – locker und gleichmäßig ist der beste Einstieg.`; }
    else if (rank === 2) { fit = "good"; fitText = `${why} – Sweet Spot ist ein guter zweiter Schritt nach ein, zwei lockeren Fahrten.`; }
    else if (focus === "ftptest") { fit = "caution"; fitText = `${why} – ein Test zeigt jetzt den Ist-Stand; besser nach ein paar Einheiten testen.`; }
    else { fit = "caution"; fitText = `${why} – erst ein paar lockere Einheiten, dann wieder harte Intervalle.`; }
  } else if (state === "transition") {
    if (rank === 0) { fit = "caution"; fitText = `Du bist sehr frisch (${form}) – Erholung setzt zu wenig Reiz, die Fitness sinkt.`; }
    else if (rank >= 3) { fit = "good"; fitText = `Sehr frisch (${form}) – Zeit für einen kräftigen Reiz oder einen Test.`; }
    else { fit = "good"; fitText = `Sehr frisch (${form}) – gut, ruhig auch länger oder intensiver.`; }
  } else if (state === "fresh") {
    if (focus === "ftptest") { fit = "ideal"; fitText = `Du bist frisch (${form}) – beste Voraussetzung für einen aussagekräftigen Test.`; }
    else if (rank === 0) { fit = "caution"; fitText = `Du bist frisch (${form}) – Erholung ist heute kaum nötig, ein Reiz würde mehr bringen.`; }
    else if (rank >= 3) { fit = "good"; fitText = `Du bist frisch (${form}) – ideal für harte Intervalle mit hoher Qualität.`; }
    else { fit = "good"; fitText = `Du bist frisch (${form}) – passt gut.`; }
  } else {
    if (focus === "ftptest" && c.tsb < -10) { fit = "caution"; fitText = `Für einen Test bist du zu müde (${form}) – das Ergebnis fällt zu niedrig aus. Besser bei Form über +5.`; }
    else if (rank === 0) { fit = "good"; fitText = `${state === "optimal" ? "Produktive Phase" : "Neutrale Form"} (${form}) – ein lockerer Tag hält die Balance.`; }
    else { fit = "good"; fitText = `${state === "optimal" ? "Produktive Phase" : "Neutrale Form"} (${form}) – passt in den Trainingsrhythmus.`; }
  }

  // Heutige Empfehlung → ideal (sofern keine Bremse greift)
  if (fit === "good" && focus === c.suggested) { fit = "ideal"; fitText = `Heute empfohlen. ${fitText}`; }
  // Training, das ins hohe Risiko führt, nur mit Vorsicht
  if ((fit === "ideal" || fit === "good") && rank >= 1 && impact.formTomorrow < RISK && c.tsb >= RISK) {
    fit = "caution";
    fitText = `Danach liegt deine Form bei ${fmtForm(impact.formTomorrow)} (hohes Risiko) – morgen unbedingt locker einplanen. ${fitText}`;
  }
  return { focus, focusLabel: TRAINING_FOCUS_LABEL[focus], ...FOCUS_TEXT[focus], impact, fit, fitText };
}
