import type { Workout } from "@rideapp/core";

export const WORKOUTS: Workout[] = [
  { version: 1, id: "free", name: "Freies Fahren", steps: [] },
  {
    version: 1, id: "ss-2x15", name: "Sweet Spot 2 × 15 min",
    steps: [
      { type: "ramp", durationSec: 600, fromPercent: 45, toPercent: 70, label: "Einfahren" },
      { type: "repeat", times: 2, steps: [
        { type: "steady", durationSec: 900, percentFtp: 90, label: "Sweet Spot" },
        { type: "steady", durationSec: 300, percentFtp: 55, label: "Erholung" },
      ] },
      { type: "ramp", durationSec: 300, fromPercent: 65, toPercent: 45, label: "Ausfahren" },
    ],
  },
  {
    version: 1, id: "vo2-5x3", name: "VO2max 5 × 3 min",
    steps: [
      { type: "ramp", durationSec: 600, fromPercent: 45, toPercent: 75, label: "Einfahren" },
      { type: "repeat", times: 5, steps: [
        { type: "steady", durationSec: 180, percentFtp: 115, label: "Belastung" },
        { type: "steady", durationSec: 180, percentFtp: 50, label: "Erholung" },
      ] },
      { type: "ramp", durationSec: 300, fromPercent: 60, toPercent: 40, label: "Ausfahren" },
    ],
  },
  {
    version: 1, id: "z2-60", name: "Grundlage 60 min",
    steps: [
      { type: "ramp", durationSec: 300, fromPercent: 45, toPercent: 65 },
      { type: "steady", durationSec: 3000, percentFtp: 65, label: "Ausdauer" },
      { type: "ramp", durationSec: 300, fromPercent: 65, toPercent: 45 },
    ],
  },
];
