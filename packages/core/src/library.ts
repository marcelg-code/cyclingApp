import type { Workout, WorkoutStep } from "./workout";
import { RECOVERY_WORKOUTS, RESEARCH_WORKOUTS } from "./libraryResearch";

// ---- Bausteine (alle Ziele in % FTP) ----
const warm = (min = 10, to = 75): WorkoutStep => ({ type: "ramp", durationSec: min * 60, fromPercent: 45, toPercent: to, cadence: 88, label: "Einfahren" });
const cool = (min = 5, from = 65): WorkoutStep => ({ type: "ramp", durationSec: min * 60, fromPercent: from, toPercent: 40, cadence: 88, label: "Ausfahren" });
const on = (sec: number, pct: number, label: string, cadence?: number): WorkoutStep => ({ type: "steady", durationSec: sec, percentFtp: pct, label, cadence });
const off = (sec: number, pct = 50, cadence = 90): WorkoutStep => ({ type: "steady", durationSec: sec, percentFtp: pct, label: "Erholung", cadence });
const rep = (times: number, ...steps: WorkoutStep[]): WorkoutStep => ({ type: "repeat", times, steps });
const ramp = (sec: number, from: number, to: number, label: string, cadence?: number): WorkoutStep => ({ type: "ramp", durationSec: sec, fromPercent: from, toPercent: to, label, cadence });
const min = (m: number) => m * 60;

/** Mitgelieferte Trainingskollektion (in % FTP). Wird auch vom Demo-Generator genutzt. */
const BASE_LIBRARY: Workout[] = [
  { version: 1, id: "free", name: "Freies Fahren", description: "Strecke mit Gängen (↑ ↓) – Watt-Lock mit L oder ↑+↓ 3 s halten", steps: [] },

  // ---------- Erholung ----------
  {
    version: 1, id: "recovery-45", name: "Erholung 45 min", description: "Locker kurbeln, Beine lockern", collections: ["recovery"],
    steps: [
      { type: "ramp", durationSec: 300, fromPercent: 40, toPercent: 50, cadence: 90 },
      { type: "steady", durationSec: 2100, percentFtp: 50, cadence: 92, label: "Locker" },
      { type: "ramp", durationSec: 300, fromPercent: 50, toPercent: 40, cadence: 90 },
    ],
  },
  {
    version: 1, id: "recovery-30", name: "Ausrollen 30 min", description: "Sehr locker, hohe Trittfrequenz – ideal am Tag nach harten Intervallen", collections: ["recovery"],
    steps: [ramp(min(5), 40, 50, "Anrollen", 90), on(min(20), 50, "Locker", 95), ramp(min(5), 50, 40, "Ausrollen", 90)],
  },
  {
    version: 1, id: "recovery-spin", name: "Spin-Erholung 40 min", description: "Locker mit kurzen Kadenz-Spitzen zum Durchbewegen", collections: ["recovery", "cadence"],
    steps: [ramp(min(5), 40, 52, "Anrollen", 90), rep(6, on(60, 55, "Spin", 110), on(min(4), 50, "Locker", 90)), ramp(min(5), 50, 40, "Ausrollen", 88)],
  },

  // ---------- Grundlage ----------
  {
    version: 1, id: "z2-45", name: "Grundlage kompakt 45 min", description: "Kurzer Z2-Block für volle Tage", collections: ["endurance"],
    steps: [warm(5, 65), on(min(35), 67, "Ausdauer", 90), cool(5)],
  },
  {
    version: 1, id: "z2-60", name: "Grundlage 60 min", description: "Ruhiger Grundlagenblock in Z2", collections: ["endurance"],
    steps: [
      { type: "ramp", durationSec: 300, fromPercent: 45, toPercent: 65, cadence: 88, label: "Einfahren" },
      { type: "steady", durationSec: 3000, percentFtp: 66, cadence: 90, label: "Ausdauer" },
      { type: "ramp", durationSec: 300, fromPercent: 65, toPercent: 45, cadence: 88, label: "Ausfahren" },
    ],
  },
  {
    version: 1, id: "endurance-spikes", name: "Grundlage mit Tempo-Spitzen 75 min", description: "Z2 mit vier kurzen Tempo-Abschnitten gegen Monotonie", collections: ["endurance", "tempo-sweetspot"],
    steps: [warm(10, 65), rep(4, on(min(10), 68, "Ausdauer", 90), on(min(3), 85, "Tempo", 88)), on(min(8), 66, "Ausdauer", 90), cool(5)],
  },
  {
    version: 1, id: "z2-90", name: "Grundlage 90 min", description: "Langer Z2-Block", collections: ["endurance"],
    steps: [
      { type: "ramp", durationSec: 600, fromPercent: 45, toPercent: 65, cadence: 88, label: "Einfahren" },
      { type: "steady", durationSec: 4500, percentFtp: 68, cadence: 90, label: "Ausdauer" },
      { type: "ramp", durationSec: 300, fromPercent: 65, toPercent: 45, cadence: 88, label: "Ausfahren" },
    ],
  },
  {
    version: 1, id: "z2-120", name: "Grundlage 2 h", description: "Die lange Einheit für die Ausdauerbasis", collections: ["endurance"],
    steps: [warm(10, 65), rep(3, on(min(30), 68, "Ausdauer", 90), on(min(5), 62, "Locker", 92)), on(min(10), 68, "Ausdauer", 90), cool(5)],
  },

  {
    version: 1, id: "endurance-tempo-2h", name: "Lange Tempofahrt 2 h", description: "Grundlage mit zwei 20-min-Tempoblöcken – wie eine flotte Gruppenausfahrt", collections: ["endurance", "tempo-sweetspot"],
    steps: [warm(10, 65), on(min(25), 68, "Ausdauer", 90), on(min(20), 82, "Tempo", 88), on(min(20), 68, "Ausdauer", 90), on(min(20), 82, "Tempo", 88), on(min(20), 66, "Ausdauer", 90), cool(5)],
  },

  // ---------- Tempo & Sweet Spot ----------
  {
    version: 1, id: "ss-express", name: "Sweet Spot Express 25 min", description: "Kurz und effektiv: ein 12-min-Block knapp unter der Schwelle", collections: ["tempo-sweetspot"],
    steps: [warm(6, 75), on(min(12), 90, "Sweet Spot", 90), on(min(2), 55, "Locker", 92), cool(5)],
  },
  {
    version: 1, id: "tempo-3x12", name: "Tempo 3 × 12 min", description: "Zügige Tempoblöcke in Z3", collections: ["tempo-sweetspot"],
    steps: [
      { type: "ramp", durationSec: 600, fromPercent: 45, toPercent: 70, cadence: 88, label: "Einfahren" },
      { type: "repeat", times: 3, steps: [
        { type: "steady", durationSec: 720, percentFtp: 82, cadence: 88, label: "Tempo" },
        { type: "steady", durationSec: 240, percentFtp: 55, cadence: 92, label: "Erholung" },
      ] },
      { type: "ramp", durationSec: 300, fromPercent: 65, toPercent: 45, cadence: 88, label: "Ausfahren" },
    ],
  },
  {
    version: 1, id: "tempo-60", name: "Tempo-Block 60 min", description: "Zwei lange Tempo-Abschnitte für Ermüdungsresistenz", collections: ["tempo-sweetspot"],
    steps: [warm(10, 72), on(min(20), 80, "Tempo", 88), off(min(5), 55), on(min(20), 82, "Tempo", 88), cool(5)],
  },
  {
    version: 1, id: "ss-3x10", name: "Sweet Spot 3 × 10 min", description: "Der Einstieg ins Sweet-Spot-Training", collections: ["tempo-sweetspot"],
    steps: [warm(10), rep(3, on(min(10), 89, "Sweet Spot", 90), off(min(4), 55)), cool(5)],
  },
  {
    version: 1, id: "ss-2x15", name: "Sweet Spot 2 × 15 min", description: "Klassiker knapp unter der Schwelle", collections: ["tempo-sweetspot"],
    steps: [
      { type: "ramp", durationSec: 600, fromPercent: 45, toPercent: 70, cadence: 88, label: "Einfahren" },
      { type: "repeat", times: 2, steps: [
        { type: "steady", durationSec: 900, percentFtp: 90, cadence: 90, label: "Sweet Spot" },
        { type: "steady", durationSec: 300, percentFtp: 55, cadence: 92, label: "Erholung" },
      ] },
      { type: "ramp", durationSec: 300, fromPercent: 65, toPercent: 45, cadence: 88, label: "Ausfahren" },
    ],
  },
  {
    version: 1, id: "ss-2x20", name: "Sweet Spot 2 × 20 min", description: "Längere Sweet-Spot-Blöcke für mehr FTP", collections: ["tempo-sweetspot"],
    steps: [warm(10), rep(2, on(min(20), 90, "Sweet Spot", 90), off(min(5), 55)), cool(5)],
  },
  {
    version: 1, id: "ss-pyramid", name: "Sweet-Spot-Pyramide", description: "6 – 10 – 14 – 10 – 6 min, steigend zur Mitte", collections: ["tempo-sweetspot"],
    steps: [warm(10), on(min(6), 88, "Sweet Spot", 90), off(min(3), 55), on(min(10), 90, "Sweet Spot", 90), off(min(3), 55),
      on(min(14), 92, "Sweet Spot", 90), off(min(3), 55), on(min(10), 90, "Sweet Spot", 90), off(min(3), 55), on(min(6), 88, "Sweet Spot", 90), cool(5)],
  },

  // ---------- Schwelle ----------
  {
    version: 1, id: "thr-lunch", name: "Mittagspause 30 min", description: "Vier kurze Schwellen-Blöcke – passt in jede Pause", collections: ["threshold"],
    steps: [warm(5, 75), rep(4, on(min(3), 102, "Schwelle", 92), off(min(1.5), 55)), cool(5)],
  },
  {
    version: 1, id: "thr-3x12", name: "Schwelle 3 × 12 min", description: "Drei Blöcke an der FTP", collections: ["threshold"],
    steps: [warm(10), rep(3, on(min(12), 97, "Schwelle", 90), off(min(5), 55)), cool(5)],
  },
  {
    version: 1, id: "thr-2x20", name: "Schwelle 2 × 20 min", description: "Zwei Blöcke an der FTP", collections: ["threshold"],
    steps: [
      { type: "ramp", durationSec: 600, fromPercent: 45, toPercent: 75, cadence: 88, label: "Einfahren" },
      { type: "repeat", times: 2, steps: [
        { type: "steady", durationSec: 1200, percentFtp: 98, cadence: 90, label: "Schwelle" },
        { type: "steady", durationSec: 300, percentFtp: 50, cadence: 92, label: "Erholung" },
      ] },
      { type: "ramp", durationSec: 300, fromPercent: 60, toPercent: 40, cadence: 88, label: "Ausfahren" },
    ],
  },
  {
    version: 1, id: "thr-over-under", name: "Over-Unders 3 × 9 min", description: "Wechsel 95 % / 105 % – lehrt, Laktat abzubauen", collections: ["threshold"],
    steps: [warm(10), rep(3, rep(3, on(120, 95, "Unter", 90), on(60, 105, "Über", 95)), off(min(5), 55)), cool(5)],
  },
  {
    version: 1, id: "thr-1x30", name: "Schwelle 1 × 30 min", description: "30 Minuten am Stück – mental und körperlich fordernd", collections: ["threshold"],
    steps: [warm(12), on(min(30), 96, "Schwelle", 90), cool(8)],
  },

  // ---------- VO2max ----------
  {
    version: 1, id: "vo2-hiit-20", name: "HIIT 20 min", description: "10 × 30/30 – maximale Wirkung in minimaler Zeit", collections: ["vo2max"],
    steps: [warm(5, 75), rep(10, on(30, 135, "Vollgas", 105), off(30, 50)), cool(5)],
  },
  {
    version: 1, id: "vo2-5x3", name: "VO2max 5 × 3 min", description: "Harte Intervalle über der Schwelle", collections: ["vo2max"],
    steps: [
      { type: "ramp", durationSec: 600, fromPercent: 45, toPercent: 75, cadence: 88, label: "Einfahren" },
      { type: "repeat", times: 5, steps: [
        { type: "steady", durationSec: 180, percentFtp: 115, cadence: 100, label: "Belastung" },
        { type: "steady", durationSec: 180, percentFtp: 50, cadence: 90, label: "Erholung" },
      ] },
      { type: "ramp", durationSec: 300, fromPercent: 60, toPercent: 40, cadence: 88, label: "Ausfahren" },
    ],
  },
  {
    version: 1, id: "vo2-4x4", name: "VO2max 4 × 4 min", description: "Der norwegische Klassiker", collections: ["vo2max"],
    steps: [warm(10), rep(4, on(min(4), 118, "Belastung", 100), off(min(3), 50)), cool(5)],
  },
  {
    version: 1, id: "vo2-6x2", name: "VO2max 6 × 2 min", description: "Kurz und sehr hart", collections: ["vo2max"],
    steps: [warm(10), rep(6, on(min(2), 125, "Belastung", 102), off(min(2), 50)), cool(5)],
  },
  {
    version: 1, id: "vo2-30-30", name: "30/30 2 × 10", description: "Zwei Sätze à 10 × 30 s Vollgas / 30 s locker", collections: ["vo2max"],
    steps: [warm(10), rep(2, rep(10, on(30, 130, "Vollgas", 105), off(30, 50)), off(min(5), 50)), cool(5)],
  },
  {
    version: 1, id: "vo2-40-20", name: "40/20 Tabata-Stil", description: "Drei Sätze à 8 × 40 s / 20 s – brutal", collections: ["vo2max", "anaerobic"],
    steps: [warm(10), rep(3, rep(8, on(40, 125, "Vollgas", 105), off(20, 45)), off(min(4), 50)), cool(5)],
  },

  // ---------- Anaerob & Sprint ----------
  {
    version: 1, id: "sprint-10x15", name: "Sprints 10 × 15 s", description: "Maximalsprints mit voller Erholung", collections: ["anaerobic"],
    steps: [warm(10), rep(10, on(15, 180, "Sprint", 115), off(105, 45)), cool(5)],
  },
  {
    version: 1, id: "anaerobic-8x30", name: "Anaerob 8 × 30 s", description: "Kurze, sehr harte Sprints", collections: ["anaerobic"],
    steps: [
      { type: "ramp", durationSec: 600, fromPercent: 45, toPercent: 75, cadence: 88, label: "Einfahren" },
      { type: "repeat", times: 8, steps: [
        { type: "steady", durationSec: 30, percentFtp: 160, cadence: 110, label: "Sprint" },
        { type: "steady", durationSec: 150, percentFtp: 45, cadence: 85, label: "Erholung" },
      ] },
      { type: "steady", durationSec: 600, percentFtp: 55, cadence: 88, label: "Ausfahren" },
    ],
  },
  {
    version: 1, id: "anaerobic-6x1", name: "Anaerob 6 × 1 min", description: "Eine Minute weit über VO2max", collections: ["anaerobic"],
    steps: [warm(10), rep(6, on(60, 140, "Belastung", 105), off(min(4), 45)), cool(5)],
  },

  // ---------- FTP-Tests ----------
  {
    version: 1, id: "ftp-ramp", name: "Rampentest", description: "Jede Minute +6 % bis zur Erschöpfung. FTP ≈ 75 % der besten Minute", tags: ["ftptest"], collections: ["ftp-tests"], chillies: 5,
    steps: [warm(5, 50), ...Array.from({ length: 18 }, (_, i) => on(60, 50 + i * 6, `Stufe ${i + 1}`, 92)), cool(5, 50)],
  },
  {
    version: 1, id: "ftp-2x8", name: "FTP-Test 2 × 8 min", description: "Zwei 8-min-Vollgasblöcke. FTP ≈ 90 % des Mittels", tags: ["ftptest"], collections: ["ftp-tests"], chillies: 5,
    steps: [warm(12), rep(3, on(60, 110, "Aktivierung", 100), off(60, 50)), off(min(4), 50), on(min(8), 108, "Test 1", 92), off(min(10), 50), on(min(8), 108, "Test 2", 92), cool(10, 55)],
  },
  {
    version: 1, id: "ftp-20", name: "FTP-Test 20 min", description: "20 min Vollgas, FTP ≈ 95 % davon", tags: ["ftptest"], collections: ["ftp-tests"], chillies: 5,
    steps: [
      { type: "ramp", durationSec: 600, fromPercent: 45, toPercent: 75, cadence: 88, label: "Einfahren" },
      { type: "repeat", times: 3, steps: [
        { type: "steady", durationSec: 60, percentFtp: 110, cadence: 100, label: "Aktivierung" },
        { type: "steady", durationSec: 60, percentFtp: 50, cadence: 90, label: "Erholung" },
      ] },
      { type: "steady", durationSec: 300, percentFtp: 50, cadence: 90, label: "Erholung" },
      { type: "steady", durationSec: 1200, percentFtp: 105, cadence: 92, label: "Test" },
      { type: "ramp", durationSec: 600, fromPercent: 55, toPercent: 40, cadence: 88, label: "Ausfahren" },
    ],
  },

  // ---------- Climb Academy ----------
  {
    version: 1, id: "climb-strength", name: "Kraftausdauer 5 × 6 min", description: "Niedrige Trittfrequenz (60 rpm) wie am steilen Berg", collections: ["climb", "tempo-sweetspot"],
    steps: [warm(10), rep(5, on(min(6), 85, "Kraft", 60), off(min(3), 55, 95)), cool(5)],
  },
  {
    version: 1, id: "climb-hairpins", name: "Kehrenkönig 45 min", description: "Drei Anstiege mit flacheren Kehren zum Durchschnaufen", collections: ["climb", "tempo-sweetspot"],
    steps: [warm(8), rep(3, rep(3, on(150, 90, "Rampe", 75), on(30, 78, "Kehre", 85)), off(min(3), 50)), cool(4)],
  },
  {
    version: 1, id: "climb-tt-20", name: "Bergzeitfahren 20 min", description: "20 min am Limit mit 75 rpm – wie ein langer Anstieg", collections: ["climb", "threshold"],
    steps: [warm(10), on(min(5), 60, "Vorbereiten", 85), on(min(20), 100, "Berg", 75), cool(10, 55)],
  },
  {
    version: 1, id: "climb-pass", name: "Pass-Simulation 75 min", description: "Ein langer, gestufter Pass: es wird nach oben immer steiler", collections: ["climb", "threshold"],
    steps: [warm(10), on(min(10), 80, "Anstieg flach", 85), on(min(10), 86, "Anstieg mittel", 80), on(min(10), 91, "Anstieg steil", 75),
      on(min(8), 95, "Schlussrampe", 72), on(min(2), 110, "Passhöhe", 90), on(min(15), 55, "Abfahrt", 92), on(min(5), 100, "Gegenanstieg", 78), cool(5)],
  },
  {
    version: 1, id: "climb-attacks", name: "Attacken am Berg", description: "Tempo am Berg mit 6 Antritten – wer kann folgen?", collections: ["climb", "vo2max"],
    steps: [warm(10), rep(2, rep(6, on(150, 85, "Berg", 80), on(30, 130, "Attacke", 95)), off(min(5), 50)), cool(5)],
  },

  {
    version: 1, id: "climb-granfondo", name: "Bergmarathon 2,5 h", description: "Drei lange Anstiege mit Abfahrten – Ausdauer für die Berge", collections: ["climb", "endurance"],
    steps: [warm(15, 65), rep(3, on(min(25), 82, "Anstieg", 78), on(min(5), 90, "Gipfelrampe", 75), on(min(15), 55, "Abfahrt", 92)), on(min(5), 60, "Ausrollen", 90), cool(5)],
  },

  // ---------- Kadenz & Technik ----------
  {
    version: 1, id: "cadence-pyramid", name: "Kadenzpyramide 60 min", description: "Grundlage mit wechselnder Trittfrequenz 80 – 110 rpm", collections: ["cadence", "endurance"],
    steps: [warm(8, 65), rep(2, on(min(4), 68, "80 rpm", 80), on(min(4), 68, "90 rpm", 90), on(min(4), 66, "100 rpm", 100), on(min(3), 64, "110 rpm", 110), on(min(4), 68, "90 rpm", 90)), on(min(6), 66, "Frei", 90), cool(8)],
  },
  {
    version: 1, id: "cadence-spinups", name: "Spin-Ups 45 min", description: "Steigerungen bis 120 rpm für einen runden Tritt", collections: ["cadence"],
    steps: [warm(10, 65), rep(8, ramp(45, 60, 70, "Spin-Up", 115), off(135, 55, 90)), off(min(6), 60, 90), cool(5)],
  },
];

/** Mitgelieferte Trainingskollektion: Grundbestand + 100 Trainings auf Basis der Trainingswissenschaft + Erholung in allen Zeitrahmen. */
export const WORKOUT_LIBRARY: Workout[] = [...BASE_LIBRARY, ...RESEARCH_WORKOUTS, ...RECOVERY_WORKOUTS];

/** Kollektionen. "auto" = nach Dauer automatisch zugeordnet. */
export interface WorkoutCollection { id: string; name: string; description: string; icon: string; auto?: (minutes: number) => boolean }

export const COLLECTIONS: WorkoutCollection[] = [
  { id: "under30", name: "Unter 30 min – Vollgas", description: "Kurz, knackig, effektiv", icon: "⚡", auto: (m) => m < 31 },
  { id: "30-60", name: "30–60 min", description: "Passt in jeden Abend", icon: "⏱", auto: (m) => m >= 31 && m <= 60 },
  { id: "60-90", name: "60–90 min", description: "Die klassische Trainingseinheit", icon: "⏱", auto: (m) => m > 60 && m <= 90 },
  { id: "90plus", name: "Über 90 min", description: "Lange Einheiten fürs Wochenende", icon: "🛣", auto: (m) => m > 90 },
  { id: "recovery", name: "Erholung", description: "Aktive Regeneration, sehr locker", icon: "🌿" },
  { id: "endurance", name: "Grundlage", description: "Ausdauerbasis in Z2", icon: "🫁" },
  { id: "tempo-sweetspot", name: "Tempo & Sweet Spot", description: "Viel Wirkung pro Minute knapp unter der Schwelle", icon: "🍯" },
  { id: "threshold", name: "Schwelle", description: "FTP anheben – an und um die Schwelle", icon: "📈" },
  { id: "vo2max", name: "VO2max", description: "Maximale Sauerstoffaufnahme, harte Intervalle", icon: "🫀" },
  { id: "anaerobic", name: "Anaerob & Sprint", description: "Kurze Maximalbelastungen", icon: "💥" },
  { id: "ftp-tests", name: "FTP-Tests", description: "Formstand messen und Zonen anpassen", icon: "🎯" },
  { id: "climb", name: "Climb Academy", description: "Kraftausdauer, niedrige Kadenz, Bergsimulationen", icon: "⛰" },
  { id: "durability", name: "Ermüdungsresistenz", description: "Harte Reize nach langer Vorbelastung – entscheidet lange Rennen", icon: "🔋" },
  { id: "race", name: "Rennsimulation", description: "Kriterium, Zeitfahren, Straßenrennen, Gruppenausfahrt", icon: "🏁" },
  { id: "cadence", name: "Kadenz & Technik", description: "Runder Tritt, hohe und niedrige Trittfrequenz", icon: "🔄" },
];
