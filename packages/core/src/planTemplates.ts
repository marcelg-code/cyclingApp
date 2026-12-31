import type { FitnessLevel, SessionKind } from "./plans";

/**
 * Datenbank der Trainingsplaene. Jeder Plan ist eine Vorlage: Wochenmuster (Slots), optional Phasen, eigene Progressionen und eine
 * nachpruefbare Grundlage. Den Kalender daraus baut plans.ts; den passenden Plan sucht planFinder.ts.
 *
 * Profi-Plaene sind „inspiriert von“: Sie uebertragen oeffentlich belegte Prinzipien auf Hobby-Umfaenge (Quelle in `source`).
 * Es sind keine Originalplaene und keine Empfehlungen der genannten Personen.
 */
export type PlanGoal = "fitness" | "base" | "ftp" | "vo2" | "climb" | "endurance" | "race" | "tt" | "sprint" | "comeback";
export const GOAL_LABEL: Record<PlanGoal, string> = {
  fitness: "Fit & gesund", base: "Grundlage", ftp: "FTP steigern", vo2: "VO2max", climb: "Berge", endurance: "Lange Strecken",
  race: "Rennen", tt: "Zeitfahren & Triathlon", sprint: "Sprint", comeback: "Wiedereinstieg & Formerhalt",
};
export const GOAL_ICON: Record<PlanGoal, string> = {
  fitness: "💚", base: "🫁", ftp: "📈", vo2: "🫀", climb: "⛰", endurance: "🛣", race: "🏁", tt: "⏱", sprint: "⚡", comeback: "🌱",
};
/** Wie viel Intensitaet der Plan enthaelt: ueberwiegend locker, gemischt, viele harte Intervalle */
export type PlanStyle = "easy" | "mixed" | "hard";
export const STYLE_LABEL: Record<PlanStyle, string> = { easy: "überwiegend locker", mixed: "ausgewogen", hard: "viele Intervalle" };

export interface Slot { kind: SessionKind | "longdur"; prio: number }
export interface PlanPhase { name: string; /** Anteil an den Wochen vor Zuspitzung/Test */ share: number; slots: Slot[] }
export type Progressions = Partial<Record<SessionKind, string[]>>;

export interface PlanTemplate {
  id: string; name: string; description: string; icon: string; science: string;
  /** Hauptziel und weitere Ziele, zu denen der Plan passt */
  goal: PlanGoal; also?: PlanGoal[];
  levels: FitnessLevel[];
  style: PlanStyle;
  /** sinnvoller Umfang in Stunden pro Woche und kleinste sinnvolle Zahl an Trainingstagen */
  hours: [number, number]; minDays: number;
  /** Standard- und erlaubte Dauer in Wochen */
  weeks: number; weekOptions: number[];
  /** Woche mit Einheitstypen fuer 6 Trainingstage; bei weniger Tagen bleiben die wichtigsten (prio 1 = wichtigste) */
  slots: Slot[];
  /** Phasen mit eigenem Wochenmuster (sonst gilt `slots` fuer alle Wochen) */
  phases?: PlanPhase[];
  /** eigene Workout-Reihenfolge je Einheitstyp, von leicht nach schwer */
  progressions?: Progressions;
  /** letzte Woche = FTP-Test */
  testAtEnd?: boolean;
  /** letzte Woche(n) = Zuspitzung auf einen Wettkampf/ein Event */
  taper?: boolean;
  /** erste Woche als VO2max-Block (Blockperiodisierung) */
  blockFirstWeek?: boolean;
  /** jede n-te Woche Entlastung (Standard: 4, Einsteiger 3) */
  cycle?: number;
  /** Startniveau verschieben (Wiedereinstieg: leichter) */
  levelOffset?: number;
  /** Profi oder Fallstudie, deren oeffentlich bekannte Prinzipien der Plan uebertraegt */
  pro?: string;
  source?: { title: string; url: string };
}

/** Wochenmuster aus Text: "threshold:1 endurance:3 …" – Reihenfolge Mo, Di, Mi, Do, Sa, So; Zahl = Wichtigkeit. */
const s = (text: string): Slot[] => text.split(" ").map((x) => { const [kind, prio] = x.split(":"); return { kind: kind as Slot["kind"], prio: Number(prio) }; });

const ALL: FitnessLevel[] = ["beginner", "intermediate", "advanced"];
const UP: FitnessLevel[] = ["intermediate", "advanced"];
const LOW: FitnessLevel[] = ["beginner", "intermediate"];

const BASE = s("recovery:6 endurance:2 tempo:3 endurance:5 endurance:4 long:1");
const EVENT_BASE = s("recovery:6 sweetspot:2 endurance:3 tempo:5 endurance:4 long:1");

export const PLAN_TEMPLATES: PlanTemplate[] = [
  // ---- Grundlage & Fitness ----
  { id: "base", name: "Grundlage aufbauen", icon: "🫁", goal: "base", also: ["fitness", "endurance"], levels: ALL, style: "easy", hours: [4, 12], minDays: 3, weeks: 8, weekOptions: [6, 8, 10, 12],
    description: "Viel ruhige Ausdauer, etwas Tempo – das Fundament für jede Saison",
    science: "Pyramidale Verteilung mit hohem Z2-Anteil (Stöggl & Sperlich 2014)", slots: BASE },
  { id: "ftp", name: "FTP steigern", icon: "📈", goal: "ftp", also: ["tt", "climb"], levels: ALL, style: "mixed", hours: [4, 10], minDays: 3, weeks: 8, weekOptions: [6, 8, 10, 12], testAtEnd: true,
    description: "Sweet Spot und Schwelle im 3:1-Rhythmus, am Ende ein FTP-Test",
    science: "Schwellen- und Sweet-Spot-Intervalle verschieben die Laktatschwelle (Laursen & Jenkins 2002)",
    slots: s("recovery:6 threshold:1 endurance:4 sweetspot:2 vo2:5 long:3") },
  { id: "polarized", name: "Polarisiert 80/20", icon: "⚖️", goal: "vo2", also: ["ftp", "base"], levels: UP, style: "mixed", hours: [5, 14], minDays: 3, weeks: 8, weekOptions: [6, 8, 10, 12], testAtEnd: true,
    description: "Locker oder richtig hart – kaum Mittelbereich. Bewährt bei gut trainierten Fahrern",
    science: "~80 % locker, ~20 % hart (Seiler 2010; Stöggl & Sperlich 2014). Vorteil für die VO2max vor allem unter 12 Wochen (Oliveira et al. 2024)",
    slots: s("recovery:6 vo2:1 endurance:3 vo2:4 endurance:5 long:2") },
  { id: "vo2block", name: "VO2max-Block", icon: "🫀", goal: "vo2", also: ["race"], levels: UP, style: "hard", hours: [5, 10], minDays: 4, weeks: 4, weekOptions: [4, 6, 8], testAtEnd: true, blockFirstWeek: true,
    description: "Eine Woche mit vielen harten Intervallen, danach je eine Intervall-Einheit pro Woche",
    science: "Blockperiodisierung: 5 HIT-Einheiten in einer Woche (Rønnestad et al. 2014)",
    slots: s("recovery:6 vo2:1 endurance:3 anaerobic:5 endurance:4 long:2") },
  { id: "climb", name: "Berge & Gran Fondo", icon: "⛰", goal: "climb", also: ["endurance"], levels: UP, style: "mixed", hours: [5, 12], minDays: 3, weeks: 10, weekOptions: [8, 10, 12],
    description: "Kraftausdauer am Berg, Sweet Spot und lange Ausfahrten mit hartem Finale",
    science: "Ermüdungsresistenz entscheidet lange Rennen (Maunder et al. 2021)",
    slots: s("recovery:6 climb:1 endurance:4 sweetspot:3 endurance:5 longdur:2") },
  { id: "comeback", name: "Wiedereinstieg", icon: "🌱", goal: "comeback", also: ["fitness"], levels: ALL, style: "easy", hours: [2, 6], minDays: 2, weeks: 4, weekOptions: [4, 6], levelOffset: -2,
    description: "Nach Pause oder Krankheit: sanft zurück, ohne Überlastung",
    science: "Schrittweise steigern statt springen: abrupte Belastungssprünge vermeiden (Gabbett 2016)",
    slots: s("recovery:5 endurance:1 endurance:3 tempo:4 recovery:6 long:2") },
  { id: "health", name: "Fit & gesund", icon: "💚", goal: "fitness", also: ["comeback"], levels: LOW, style: "easy", hours: [2, 5], minDays: 2, weeks: 8, weekOptions: [6, 8, 12], cycle: 3, levelOffset: -1,
    description: "2–3 überschaubare Einheiten pro Woche für Herz, Kreislauf und Alltag",
    science: "150–300 min moderate oder 75–150 min intensive Bewegung pro Woche (WHO-Leitlinie 2020)",
    slots: s("recovery:5 endurance:1 recovery:6 tempo:3 endurance:4 long:2"),
    progressions: { long: ["z2-60", "r-z2-75", "z2-90", "r-z2-progressive"], tempo: ["r-cad-switch", "tempo-3x12", "r-tempo-2x20", "tempo-60"] } },
  { id: "first100", name: "Meine ersten 100 km", icon: "💯", goal: "endurance", also: ["fitness", "base"], levels: LOW, style: "easy", hours: [3, 7], minDays: 3, weeks: 10, weekOptions: [8, 10, 12], cycle: 3, taper: true,
    description: "Die lange Fahrt wächst Schritt für Schritt, dazu zwei kurze Einheiten unter der Woche",
    science: "Spezifität und Progression: lange Dauer trainiert man mit langer Dauer; Zuspitzung nach Bosquet et al. (2007)",
    slots: s("recovery:6 endurance:3 recovery:5 tempo:2 endurance:4 long:1"),
    progressions: { long: ["z2-60", "r-z2-75", "z2-90", "r-z2-double", "z2-120", "r-z2-150", "r-z2-180"] } },
  { id: "timecrunched", name: "Wenig Zeit, viel Wirkung", icon: "⏳", goal: "fitness", also: ["ftp", "vo2"], levels: ALL, style: "hard", hours: [2, 4.5], minDays: 3, weeks: 6, weekOptions: [6, 8], testAtEnd: true,
    description: "Drei bis vier kurze Einheiten unter einer Stunde, dafür mit klarem Reiz",
    science: "Kurze intensive Intervalle erzielen ähnliche Anpassungen wie deutlich mehr moderater Umfang (Gibala et al. 2006)",
    slots: s("recovery:6 vo2:1 endurance:5 sweetspot:2 endurance:4 threshold:3"),
    progressions: { vo2: ["vo2-hiit-20", "vo2-6x2", "vo2-5x3", "vo2-4x4", "r-vo2-descending", "r-vo2-pyramid", "r-vo2-8x2"], sweetspot: ["ss-express", "r-ss-5x6", "ss-3x10", "ss-2x15", "r-ss-4x8", "r-ss-progression"],
      threshold: ["thr-lunch", "r-thr-lunch-2", "r-thr-cruise", "thr-over-under", "r-thr-crisscross", "r-thr-5x6"], endurance: ["r-z2-30", "z2-45", "z2-60"] } },
  { id: "ssbase", name: "Sweet-Spot-Basis", icon: "🍯", goal: "base", also: ["ftp"], levels: ALL, style: "mixed", hours: [3.5, 8], minDays: 3, weeks: 8, weekOptions: [6, 8, 10, 12], testAtEnd: true,
    description: "Aerobe Basis mit wenig Zeit: Sweet Spot statt vieler ruhiger Stunden",
    science: "Praxismodell: hoher Reiz je Stunde bei tragbarer Ermüdung. Direkte Vergleichsstudien zu mehr Z2-Umfang sind rar",
    slots: s("recovery:6 sweetspot:1 endurance:4 sweetspot:2 tempo:5 long:3") },
  { id: "winter", name: "Winter auf der Rolle", icon: "❄️", goal: "base", also: ["ftp", "fitness"], levels: ALL, style: "mixed", hours: [3.5, 9], minDays: 3, weeks: 12, weekOptions: [10, 12, 14, 16], testAtEnd: true,
    description: "Drei Phasen von Trittfrequenz und Grundlage bis zur Schwelle – abwechslungsreich, ohne Monsterfahrten",
    science: "Pyramidaler Aufbau: erst Umfang, dann Intensität (Stöggl & Sperlich 2015)",
    slots: BASE,
    phases: [{ name: "Grundlage & Technik", share: 1, slots: s("recovery:6 tempo:2 endurance:3 endurance:5 endurance:4 long:1") },
      { name: "Kraftausdauer", share: 1, slots: s("recovery:6 climb:2 endurance:4 sweetspot:1 endurance:5 long:3") },
      { name: "Schwelle", share: 1, slots: s("recovery:6 threshold:1 endurance:4 sweetspot:3 endurance:5 long:2") }],
    progressions: { tempo: ["r-cad-switch", "tempo-3x12", "r-cad-low", "r-tempo-2x20", "r-tempo-bursts", "tempo-60"], endurance: ["cadence-spinups", "r-cad-120", "z2-60", "cadence-pyramid", "r-z2-spin", "r-z2-75", "r-z2-surges"], long: ["r-z2-75", "z2-90", "r-z2-progressive", "r-z2-double", "r-z2-steps", "z2-120"] } },
  { id: "masters", name: "Stark ab 50", icon: "🎖", goal: "fitness", also: ["ftp", "base"], levels: ALL, style: "mixed", hours: [3, 8], minDays: 3, weeks: 9, weekOptions: [6, 9, 12], cycle: 3,
    description: "Zwei Aufbauwochen, dann Entlastung: Intensität bleibt, die Erholung bekommt mehr Platz",
    science: "Regelmäßige Intensität bremst den Rückgang der Ausdauerleistung im Alter (Reaburn & Dascombe 2008); längere Erholung ist eine Praxisempfehlung",
    slots: s("recovery:4 vo2:2 recovery:5 endurance:3 sweetspot:6 long:1") },

  // ---- FTP & VO2max ----
  { id: "pyr2pol", name: "Pyramidal, dann polarisiert", icon: "🔺", goal: "ftp", also: ["vo2", "race", "base"], levels: UP, style: "mixed", hours: [6, 14], minDays: 4, weeks: 12, weekOptions: [8, 12, 16], testAtEnd: true,
    description: "Erste Hälfte Umfang und Schwelle, zweite Hälfte locker oder sehr hart",
    science: "Diese Reihenfolge brachte bei gut trainierten Läufern über 16 Wochen die größten Zuwächse (Filipas et al. 2022)",
    slots: s("recovery:6 threshold:1 endurance:3 tempo:5 endurance:4 long:2"),
    phases: [{ name: "Pyramidal", share: 1, slots: s("recovery:6 threshold:1 endurance:3 tempo:5 endurance:4 long:2") }, { name: "Polarisiert", share: 1, slots: s("recovery:6 vo2:1 endurance:3 vo2:4 endurance:5 long:2") }] },
  { id: "tte", name: "Schwelle verlängern", icon: "⏲", goal: "ftp", also: ["tt", "climb"], levels: UP, style: "mixed", hours: [5, 10], minDays: 3, weeks: 6, weekOptions: [4, 6, 8],
    description: "Nicht höher, sondern länger: von 3 × 12 auf 40 min am Stück nahe FTP",
    science: "Die Zeit bis zur Erschöpfung an der Schwelle ist trainierbar und unterscheidet Fahrer mit gleicher FTP (Coyle et al. 1988)",
    slots: s("recovery:6 threshold:1 endurance:4 threshold:3 endurance:5 long:2"),
    progressions: { threshold: ["thr-3x12", "r-thr-cruise", "thr-1x30", "thr-2x20", "r-thr-3x15", "r-thr-1x40", "r-thr-2x25"] } },
  { id: "short3015", name: "30/15-Intervalle", icon: "⚙️", goal: "vo2", also: ["race", "ftp"], levels: UP, style: "hard", hours: [4.5, 10], minDays: 3, weeks: 6, weekOptions: [4, 6, 8], testAtEnd: true,
    description: "Zweimal pro Woche 30 s hart, 15 s locker – viel Zeit nahe der VO2max",
    science: "30/15 s brachten mehr als aufwandsgleiche 5-min-Intervalle (Rønnestad et al. 2015; Elite 2020)",
    slots: s("recovery:6 vo2:1 endurance:4 vo2:3 endurance:5 long:2"),
    progressions: { vo2: ["r-vo2-1515", "r-vo2-2x13-3015", "vo2-30-30", "r-vo2-4020-2x10", "r-vo2-3x13-3015", "r-vo2-4x10-3015"] } },
  { id: "long4x8", name: "4 × 8 Minuten", icon: "🎯", goal: "vo2", also: ["ftp", "tt"], levels: UP, style: "hard", hours: [5, 12], minDays: 3, weeks: 7, weekOptions: [5, 7, 9], testAtEnd: true,
    description: "Lange, sehr harte Intervalle bei ~105–108 % FTP, dazwischen konsequent locker",
    science: "4 × 8 min war 4 × 4 min und 4 × 16 min überlegen, bei Freizeitfahrern über 7 Wochen (Seiler et al. 2013)",
    slots: s("recovery:6 vo2:1 endurance:3 vo2:4 endurance:5 long:2"),
    progressions: { vo2: ["vo2-4x4", "r-vo2-4x5", "r-vo2-5x4", "r-vo2-hardstart-5x5", "r-vo2-seiler-4x8"] } },
  { id: "breakplateau", name: "Plateau durchbrechen", icon: "🧱", goal: "ftp", also: ["vo2"], levels: UP, style: "hard", hours: [5, 11], minDays: 4, weeks: 9, weekOptions: [7, 9, 11], testAtEnd: true,
    description: "Steht die FTP? Erst den Deckel anheben (VO2max), dann die Schwelle nachziehen",
    science: "Die VO2max begrenzt, wie hoch die Schwelle steigen kann (Joyner & Coyle 2008)",
    slots: s("recovery:6 vo2:1 endurance:3 vo2:4 endurance:5 long:2"),
    phases: [{ name: "VO2max", share: 1, slots: s("recovery:6 vo2:1 endurance:3 vo2:4 endurance:5 long:2") }, { name: "Schwelle", share: 1, slots: s("recovery:6 threshold:1 endurance:4 sweetspot:3 endurance:5 long:2") }] },

  // ---- Berge & lange Strecken ----
  { id: "alpine", name: "Alpenpass bezwingen", icon: "🏔", goal: "climb", also: ["endurance", "fitness"], levels: LOW, style: "mixed", hours: [3, 8], minDays: 3, weeks: 8, weekOptions: [6, 8, 10], taper: true,
    description: "Für den ersten großen Anstieg: gleichmäßig fahren, 60–90 min Dauerdruck aushalten",
    science: "Lange Anstiege liegen knapp unter der Schwelle – genau dort setzt der Plan an (Spezifität)",
    slots: s("recovery:6 sweetspot:2 endurance:4 climb:1 endurance:5 long:3"),
    progressions: { climb: ["climb-strength", "climb-hairpins", "r-climb-3x15", "r-climb-seated-standing", "climb-pass", "r-climb-alpe"] } },
  { id: "granfondo", name: "Radmarathon 150–250 km", icon: "🛣", goal: "endurance", also: ["climb"], levels: UP, style: "mixed", hours: [6, 14], minDays: 4, weeks: 12, weekOptions: [10, 12, 14, 16], taper: true,
    description: "Grundlage, Kraftausdauer und späte Belastung, dann zwei Wochen zuspitzen",
    science: "Ermüdungsresistenz (Maunder et al. 2021) und Zuspitzung mit 41–60 % weniger Umfang (Bosquet et al. 2007)",
    slots: EVENT_BASE,
    phases: [{ name: "Grundlage", share: 1, slots: EVENT_BASE }, { name: "Kraftausdauer", share: 1, slots: s("recovery:6 climb:2 endurance:4 sweetspot:3 endurance:5 long:1") },
      { name: "Event-spezifisch", share: 1, slots: s("recovery:6 threshold:3 endurance:4 climb:2 endurance:5 durability:1") }] },
  { id: "transalp", name: "Etappenfahrt & Transalp", icon: "🗺", goal: "endurance", also: ["climb"], levels: UP, style: "mixed", hours: [7, 15], minDays: 4, weeks: 10, weekOptions: [8, 10, 12], taper: true,
    description: "Zwei fordernde Tage am Stück am Wochenende – so wie später auf der Tour",
    science: "Spezifität: aufeinanderfolgende Belastungstage schulen Verpflegung und Erholung zwischen den Etappen",
    slots: s("recovery:6 sweetspot:3 endurance:4 endurance:5 climb:2 long:1") },
  { id: "ultra", name: "Ultra & Bikepacking", icon: "🌙", goal: "endurance", levels: UP, style: "easy", hours: [7, 18], minDays: 3, weeks: 12, weekOptions: [10, 12, 14, 16], taper: true,
    description: "Lange ruhige Fahrten, stabile Sitzposition, ein Tempo-Reiz pro Woche",
    science: "Hoher Anteil lockeren Umfangs; Leistungserhalt nach Stunden als eigene Fähigkeit (Maunder et al. 2021)",
    slots: s("recovery:6 endurance:3 tempo:2 endurance:5 endurance:4 long:1"),
    progressions: { long: ["z2-120", "r-z2-steps", "r-z2-150", "r-z2-180", "r-z2-180", "r-z2-240"], endurance: ["z2-60", "r-z2-75", "z2-90", "r-z2-double", "z2-120"] } },
  { id: "durable", name: "Stark im Finale", icon: "🔋", goal: "endurance", also: ["race", "climb"], levels: UP, style: "mixed", hours: [7, 14], minDays: 4, weeks: 8, weekOptions: [6, 8, 10],
    description: "Intervalle erst nach langer Vorbelastung: Leistung halten, wenn andere einbrechen",
    science: "Der Leistungsabfall nach 2–3 h unterscheidet Fahrer mit gleicher frischer Leistung (Maunder et al. 2021)",
    slots: s("recovery:6 vo2:3 endurance:2 sweetspot:5 endurance:4 durability:1") },

  // ---- Rennen, Zeitfahren, Sprint ----
  { id: "roadrace", name: "Straßenrennen", icon: "🏁", goal: "race", levels: UP, style: "mixed", hours: [6, 14], minDays: 4, weeks: 12, weekOptions: [8, 10, 12, 16], taper: true,
    description: "Von der Grundlage zur Rennhärte: Schwelle, VO2max, Rennsimulation, Zuspitzung",
    science: "Klassische Periodisierung mit Zuspitzung (Mujika & Padilla 2003; Bosquet et al. 2007)",
    slots: EVENT_BASE,
    phases: [{ name: "Grundlage", share: 1, slots: EVENT_BASE }, { name: "Aufbau", share: 1, slots: s("recovery:6 vo2:2 endurance:4 threshold:1 endurance:5 long:3") },
      { name: "Rennhärte", share: 1, slots: s("recovery:6 vo2:2 endurance:4 anaerobic:5 race:1 long:3") }] },
  { id: "crit", name: "Kriterium & Cyclocross", icon: "🌀", goal: "race", also: ["sprint", "vo2"], levels: UP, style: "hard", hours: [4.5, 10], minDays: 3, weeks: 8, weekOptions: [6, 8, 10], taper: true,
    description: "Ständige Antritte: anaerobe Kapazität, 30/15 und Rennsimulation",
    science: "Kurze Rennen bestehen aus wiederholten Spitzen; Sprint-Intervalle verbessern Kapazität und Erholung dazwischen (Burgomaster et al. 2005)",
    slots: s("recovery:6 anaerobic:1 endurance:4 vo2:2 race:5 long:3"),
    progressions: { vo2: ["r-vo2-2x13-3015", "vo2-40-20", "r-vo2-3x13-3015", "r-vo2-hardstart-5x5"], race: ["r-race-crit", "r-race-breakaway", "r-race-group"] } },
  { id: "tt", name: "Zeitfahren 20–40 km", icon: "⏱", goal: "tt", also: ["ftp"], levels: UP, style: "mixed", hours: [5, 11], minDays: 3, weeks: 8, weekOptions: [6, 8, 10], taper: true,
    description: "Lange Schwellenblöcke und Rennsimulation in Zeitfahrposition",
    science: "40-km-Zeitfahrleistung hängt eng mit der Leistung an der Laktatschwelle zusammen (Coyle et al. 1991)",
    slots: s("recovery:6 threshold:1 endurance:4 vo2:3 race:5 long:2"),
    progressions: { race: ["climb-tt-20", "thr-1x30", "r-climb-tt-30", "r-race-tt"], threshold: ["thr-3x12", "thr-over-under", "thr-2x20", "r-thr-hardstart", "r-thr-3x15", "r-thr-2x25"] } },
  { id: "triathlon", name: "Triathlon-Radsplit", icon: "🏊", goal: "tt", also: ["endurance"], levels: ALL, style: "mixed", hours: [3, 8], minDays: 2, weeks: 10, weekOptions: [8, 10, 12, 16], taper: true,
    description: "Zwei bis vier Radeinheiten für Mittel- und Langdistanz, damit Platz für Laufen und Schwimmen bleibt",
    science: "Spezifität: gleichmäßiger Druck im Bereich 70–85 % FTP, so wie im Wettkampf",
    slots: s("recovery:6 sweetspot:2 endurance:4 tempo:3 endurance:5 long:1"),
    progressions: { long: ["z2-90", "r-dur-double", "endurance-tempo-2h", "r-tempo-blocks-2h", "r-dur-long-finish", "r-dur-ss-end"], tempo: ["tempo-3x12", "r-tempo-2x20", "tempo-60", "r-tempo-90"] } },
  { id: "sprint", name: "Sprint & Antritt", icon: "⚡", goal: "sprint", also: ["race"], levels: ALL, style: "hard", hours: [3.5, 9], minDays: 3, weeks: 6, weekOptions: [4, 6, 8],
    description: "Maximale Antritte mit voller Pause, dazu Kraft im Tritt und genug Grundlage",
    science: "Kurze maximale Sprints verbessern Spitzenleistung und Sprint-Ausdauer (Burgomaster et al. 2005)",
    slots: s("recovery:6 anaerobic:1 endurance:3 anaerobic:4 endurance:5 long:2"),
    progressions: { anaerobic: ["sprint-10x15", "r-sprint-torque", "r-sprint-standing", "r-sprint-pyramid", "r-sit-short", "r-sprint-leadout", "r-sit-4x30", "r-sit-6x30"] } },

  // ---- Formerhalt & Zuspitzung ----
  { id: "maintain", name: "Form halten", icon: "🧊", goal: "comeback", also: ["fitness"], levels: ALL, style: "mixed", hours: [1.5, 5], minDays: 2, weeks: 6, weekOptions: [4, 6, 8],
    description: "Urlaub, Stress, Saisonpause: mit zwei bis drei Einheiten kaum etwas verlieren",
    science: "Weniger Umfang ist verkraftbar, solange die Intensität bleibt (Hickson et al. 1985; Rønnestad et al. 2014)",
    slots: s("recovery:5 vo2:1 recovery:6 endurance:3 endurance:4 sweetspot:2"),
    progressions: { vo2: ["vo2-hiit-20", "vo2-6x2", "vo2-5x3", "vo2-4x4"], sweetspot: ["ss-express", "ss-3x10", "ss-2x15"] } },
  { id: "peak", name: "Letzter Schliff vor dem Event", icon: "✨", goal: "race", also: ["endurance", "tt", "climb"], levels: ALL, style: "mixed", hours: [3, 10], minDays: 3, weeks: 4, weekOptions: [3, 4], taper: true,
    description: "Du bist schon fit? Ein letzter Reiz, dann frisch an den Start",
    science: "Umfang 41–60 % senken, Intensität halten – bis etwa zwei Wochen vor dem Start (Bosquet et al. 2007)",
    slots: s("recovery:6 vo2:1 endurance:4 threshold:2 endurance:5 long:3") },

  // ---- Inspiriert von Profis und Fallstudien ----
  { id: "pro-pogacar", name: "Viel Zone 2 – nach Pogačar", icon: "💛", goal: "base", also: ["endurance", "climb", "fitness"], levels: ALL, style: "easy", hours: [5, 16], minDays: 3, weeks: 10, weekOptions: [6, 8, 10, 12], pro: "Tadej Pogačar",
    description: "Mehrere ruhige Zone-2-Tage und eine Einheit mit 20-min-Blöcken",
    science: "Pogačar fährt gern bis zu fünf Stunden in Zone 2; UAE-Trainer warnen, dass Amateure sein Pensum nicht kopieren sollten",
    source: { title: "Cycling Weekly 2025", url: "https://cyclingweekly.com/fitness/11-ways-to-train-more-like-tadej-pogacar" },
    slots: s("recovery:6 endurance:2 sweetspot:3 endurance:4 endurance:5 long:1"),
    progressions: { sweetspot: ["ss-2x15", "ss-2x20", "r-ss-3x15", "thr-2x20", "r-ss-2x30"], endurance: ["z2-60", "r-z2-75", "z2-90", "r-z2-double", "z2-120"] } },
  { id: "pro-wiggins", name: "Schwelle am Berg – nach Wiggins 2012", icon: "🇬🇧", goal: "climb", also: ["tt", "ftp", "race"], levels: UP, style: "mixed", hours: [6, 14], minDays: 4, weeks: 12, weekOptions: [8, 10, 12, 16], taper: true, pro: "Bradley Wiggins",
    description: "Erst ruhige Basis, dann lange Anstiege an der Schwelle, zuletzt schwere Bergtage",
    science: "Winter mit viel lockerem Umfang, im Frühjahr bis zu 3 × 25 min an der Schwelle bergauf, danach lange Bergtage",
    source: { title: "Cycling Weekly 2012", url: "https://www.cyclingweekly.com/fitness/training/bradley-wigginss-tour-de-france-training-40924" },
    slots: BASE,
    phases: [{ name: "Ruhige Basis", share: 1, slots: BASE }, { name: "Schwelle am Berg", share: 1.2, slots: s("recovery:6 threshold:1 endurance:4 climb:3 endurance:5 long:2") },
      { name: "Bergtage", share: .8, slots: s("recovery:6 threshold:2 endurance:4 endurance:5 climb:3 durability:1") }],
    progressions: { threshold: ["thr-3x12", "r-thr-4x10", "thr-2x20", "r-thr-3x15", "r-thr-1x40", "r-thr-2x25"] } },
  { id: "pro-vanvleuten", name: "Umfang in Blöcken – nach van Vleuten", icon: "🌈", goal: "endurance", also: ["climb"], levels: UP, style: "easy", hours: [7, 18], minDays: 4, weeks: 10, weekOptions: [6, 10, 12, 15], cycle: 5, pro: "Annemiek van Vleuten",
    description: "Wiederkehrende Umfangsblöcke mit langen Bergfahrten, dazwischen deutlich entlasten",
    science: "Belegt sind sehr lange Fahrten im Trainingslager und ein Höhenblock alle fünf bis sechs Wochen. Hier als Umfangsblock ohne Höhe",
    source: { title: "NOS 2019", url: "https://nos.nl/artikel/2293276-mentale-hardheid-en-herhaalde-hoogtestages-maken-van-vleuten-superieur-op-de-fiets" },
    slots: s("recovery:6 endurance:3 climb:2 endurance:5 endurance:4 long:1"),
    progressions: { long: ["r-z2-double", "z2-120", "r-z2-150", "r-z2-180", "r-dur-ss-end", "r-z2-240"] } },
  { id: "pro-vdp", name: "Intervall-Blöcke – nach van der Poel", icon: "🌪", goal: "race", also: ["vo2", "sprint"], levels: ["advanced"], style: "hard", hours: [7, 15], minDays: 5, weeks: 6, weekOptions: [4, 6, 8], taper: true, blockFirstWeek: true, pro: "Mathieu van der Poel",
    description: "Einstieg mit einem harten Intervall-Block, danach Antritte, Rennsimulation und lange Fahrten",
    science: "Berichtet sind drei Intervall-Tage in Folge, eingebettet in 4–6 h lange Fahrten. Nur mit guter Grundlage sinnvoll",
    source: { title: "Velo (Outside)", url: "https://velo.outsideonline.com/road/road-training/how-mathieu-van-der-poel-came-back-from-season-ending-injuries-to-win-the-tour-of-flanders/" },
    slots: s("recovery:6 vo2:1 endurance:4 anaerobic:3 race:5 long:2") },
  { id: "pro-pinot", name: "Jahr für Jahr mehr – nach Pinot", icon: "🌲", goal: "base", also: ["endurance", "climb", "ftp"], levels: ALL, style: "easy", hours: [4, 12], minDays: 3, weeks: 16, weekOptions: [12, 16], levelOffset: -1, pro: "Thibaut Pinot (Fallstudie)",
    description: "Geduldiger Aufbau: Der Umfang wächst langsam, die Intensität kommt dosiert dazu",
    science: "Über sechs Jahre stiegen Umfang (+79 %) und Leistung gemeinsam, am deutlichsten von 5 min bis 4 h (Pinot & Grappe 2015). Das Wochenmuster ist abgeleitet",
    source: { title: "Pinot & Grappe 2015", url: "https://doi.org/10.1080/02640414.2014.969296" },
    slots: BASE,
    phases: [{ name: "Umfang", share: 1, slots: BASE }, { name: "Umfang + Schwelle", share: 1, slots: s("recovery:6 sweetspot:2 endurance:3 endurance:5 endurance:4 long:1") },
      { name: "Umfang + VO2max", share: 1, slots: s("recovery:6 vo2:2 endurance:3 tempo:5 endurance:4 long:1") }] },
  { id: "pro-giro", name: "Grand-Tour-Muster (Giro-Fallstudie)", icon: "🌸", goal: "endurance", also: ["climb", "race"], levels: UP, style: "easy", hours: [8, 18], minDays: 5, weeks: 16, weekOptions: [12, 16], taper: true, pro: "Drei Top-5-Fahrer des Giro",
    description: "Sehr viel locker, wenig Schwelle, noch weniger VO2max – pyramidal bis zum Höhepunkt",
    science: "22 Wochen vor dem Giro: 84–91 % locker, 7–11 % mittel, 2–6 % hart bei 15–20 h pro Woche (Gallo et al. 2022)",
    source: { title: "Gallo et al. 2022", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC9796663" },
    slots: s("recovery:6 endurance:2 tempo:3 endurance:4 endurance:5 long:1"),
    phases: [{ name: "Umfang", share: 1, slots: s("recovery:6 endurance:2 tempo:3 endurance:4 endurance:5 long:1") }, { name: "Schwelle", share: 1, slots: s("recovery:6 threshold:2 endurance:3 endurance:4 endurance:5 long:1") },
      { name: "Rennnah", share: .8, slots: s("recovery:6 vo2:2 endurance:3 endurance:5 climb:4 long:1") }] },
];

export const templateById = (id: string) => PLAN_TEMPLATES.find((t) => t.id === id);

/** Freitextsuche ueber Name, Ziel, Beschreibung, Profi und Grundlage (alle Woerter muessen vorkommen). */
export function matchesPlanText(t: PlanTemplate, query: string): boolean {
  const norm = (x: string) => x.toLocaleLowerCase("de").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ø/g, "o");
  const hay = norm([t.name, t.description, t.science, t.pro ?? "", GOAL_LABEL[t.goal], ...(t.also ?? []).map((g) => GOAL_LABEL[g]), STYLE_LABEL[t.style], t.pro ? "Profi" : ""].join(" "));
  return norm(query).split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}
