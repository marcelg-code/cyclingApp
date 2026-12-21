import type { Workout } from "./workout";

/** Mitgelieferte Workouts (in % FTP). Werden auch vom Demo-Generator genutzt. */
export const WORKOUT_LIBRARY: Workout[] = [
  { version: 1, id: "free", name: "Freies Fahren", description: "Zielwatt frei mit ↑ ↓ steuern", steps: [] },
  {
    version: 1, id: "recovery-45", name: "Erholung 45 min", description: "Locker kurbeln, Beine lockern",
    steps: [
      { type: "ramp", durationSec: 300, fromPercent: 40, toPercent: 50, cadence: 90 },
      { type: "steady", durationSec: 2100, percentFtp: 50, cadence: 92, label: "Locker" },
      { type: "ramp", durationSec: 300, fromPercent: 50, toPercent: 40, cadence: 90 },
    ],
  },
  {
    version: 1, id: "z2-60", name: "Grundlage 60 min", description: "Ruhiger Grundlagenblock in Z2",
    steps: [
      { type: "ramp", durationSec: 300, fromPercent: 45, toPercent: 65, cadence: 88, label: "Einfahren" },
      { type: "steady", durationSec: 3000, percentFtp: 66, cadence: 90, label: "Ausdauer" },
      { type: "ramp", durationSec: 300, fromPercent: 65, toPercent: 45, cadence: 88, label: "Ausfahren" },
    ],
  },
  {
    version: 1, id: "z2-90", name: "Grundlage 90 min", description: "Langer Z2-Block",
    steps: [
      { type: "ramp", durationSec: 600, fromPercent: 45, toPercent: 65, cadence: 88, label: "Einfahren" },
      { type: "steady", durationSec: 4500, percentFtp: 68, cadence: 90, label: "Ausdauer" },
      { type: "ramp", durationSec: 300, fromPercent: 65, toPercent: 45, cadence: 88, label: "Ausfahren" },
    ],
  },
  {
    version: 1, id: "tempo-3x12", name: "Tempo 3 × 12 min", description: "Zügige Tempoblöcke in Z3",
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
    version: 1, id: "ss-2x15", name: "Sweet Spot 2 × 15 min", description: "Klassiker knapp unter der Schwelle",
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
    version: 1, id: "thr-2x20", name: "Schwelle 2 × 20 min", description: "Zwei Blöcke an der FTP",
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
    version: 1, id: "vo2-5x3", name: "VO2max 5 × 3 min", description: "Harte Intervalle über der Schwelle",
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
    version: 1, id: "anaerobic-8x30", name: "Anaerob 8 × 30 s", description: "Kurze, sehr harte Sprints",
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
    version: 1, id: "ftp-20", name: "FTP-Test 20 min", description: "20 min Vollgas, FTP ≈ 95 % davon", tags: ["ftptest"],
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
];
