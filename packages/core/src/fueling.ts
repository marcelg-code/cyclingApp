import type { RideRecord } from "./aggregate";
import { workoutInfo, workoutPercentSeries } from "./catalog";
import type { Workout } from "./workout";
import { pmcSeries } from "./pmc";

/**
 * Verpflegung waehrend des Trainings – Richtwerte nach gaengigen sportwissenschaftlichen Empfehlungen
 * (z.B. ACSM/ISSN-Positionspapiere): Kohlenhydrate je Stunde abhaengig von Dauer und Intensitaet,
 * Fluessigkeit/Natrium nach Schweissrate (indoor ohne Fahrtwind hoeher). Keine medizinische Beratung.
 */

export type CarbSource = "gel" | "bar" | "drink" | "banana" | "brezn";
export type SweatLevel = "low" | "normal" | "high";

export interface FuelPrefs {
  /** bevorzugte Kohlenhydratquelle */
  source: CarbSource;
  /** wie stark du schwitzt */
  sweat: SweatLevel;
  /** wie viel g/h dein Darm gewohnt ist (trainierbar: 60 → 90 → 120) */
  maxCarbsPerHour: number;
}

export const DEFAULT_FUEL_PREFS: FuelPrefs = { source: "gel", sweat: "normal", maxCarbsPerHour: 90 };

export const CARB_SOURCES: Record<CarbSource, { label: string; icon: string; gramsPerUnit: number; unit: string }> = {
  gel: { label: "Gel", icon: "🧪", gramsPerUnit: 25, unit: "Gel" },
  bar: { label: "Riegel", icon: "🍫", gramsPerUnit: 40, unit: "Riegel" },
  drink: { label: "Iso-Getränk", icon: "🥤", gramsPerUnit: 30, unit: "500 ml Iso" },
  banana: { label: "Banane", icon: "🍌", gramsPerUnit: 25, unit: "Banane" },
  brezn: { label: "Brezn", icon: "🥨", gramsPerUnit: 45, unit: "Brezn" },
};

/** Trainingsstand aus den letzten Fahrten (Belastung = Summe TSS). */
export interface TrainingState {
  /** Ermuedung: TSS-Mittel mit 7-Tage-Zeitkonstante ("akute Belastung") */
  atl: number;
  /** Fitness: TSS-Mittel mit 42-Tage-Zeitkonstante ("chronische Belastung") */
  ctl: number;
  /** Form = CTL − ATL; negativ = muede */
  tsb: number;
  /** Stunden seit der letzten harten Einheit (TSS ≥ 70), null wenn keine in 48 h */
  hoursSinceHard: number | null;
}

export function trainingState(rides: RideRecord[], now = Date.now()): TrainingState {
  const DAY = 86_400_000;
  // gleiche Berechnung wie das Performance Management Chart (exponentiell gewichtet, 42/7 Tage)
  const last = pmcSeries(rides, 1, now)[0];
  const hard = rides.filter((r) => r.summary.tss >= 70 && r.startedAt <= now && r.startedAt >= now - 2 * DAY).sort((a, b) => b.startedAt - a.startedAt)[0];
  const ctl = last?.ctl ?? 0, atl = last?.atl ?? 0;
  return { atl, ctl, tsb: ctl - atl, hoursSinceHard: hard ? (now - hard.startedAt) / 3_600_000 : null };
}

/** Anteil der Energie aus Kohlenhydraten je nach Intensitaet (IF): ~40 % locker bis ~95 % an der Schwelle. */
export const carbShare = (intensityFactor: number) => Math.max(0.35, Math.min(0.95, 0.4 + (intensityFactor - 0.55) * 1.25));

export interface FuelEvent {
  /** Sekunden ab Start */
  atSec: number;
  carbsG: number;
  fluidMl: number;
  /** z.B. "1 Gel" */
  label: string;
  /** in eine Erholungsphase verschoben */
  shifted: boolean;
}

export interface FuelPlan {
  durationSec: number;
  intensityFactor: number;
  /** geschaetzter Energieverbrauch (kcal ≈ mechanische kJ) */
  kcal: number;
  carbsBurnedG: number;
  /** Empfehlung waehrend der Fahrt */
  carbsPerHour: number;
  carbsTotalG: number;
  fluidPerHourMl: number;
  fluidTotalMl: number;
  sodiumPerHourMg: number;
  /** Anteil des Kohlenhydratverbrauchs, der waehrend der Fahrt ersetzt wird */
  coverage: number;
  /** Hinweise vorher / waehrend / nachher */
  before: string[];
  during: string[];
  after: string[];
  /** Kurzfassung fuer Karten */
  headline: string;
  events: FuelEvent[];
  /** 0 = nichts noetig, 1 = etwas, 2 = wichtig */
  importance: 0 | 1 | 2;
}

/** Basisrate g/h nach Dauer und Intensitaet. */
export function baseCarbRate(durationSec: number, IF: number): number {
  const h = durationSec / 3600;
  if (h < 0.75) return IF >= 0.9 ? 15 : 0;
  if (h < 1.25) return IF >= 0.85 ? 40 : IF >= 0.7 ? 30 : 15;
  if (h < 2) return IF >= 0.8 ? 60 : IF >= 0.65 ? 45 : 30;
  if (h < 3) return IF >= 0.75 ? 80 : 60;
  return 90;
}

export interface FuelInput {
  durationSec: number;
  intensityFactor: number;
  ftp: number;
  weightKg: number;
  /** Zielverlauf in % FTP (fuer die Verschiebung in Erholungsphasen), optional */
  percentSeries?: number[];
  state?: TrainingState;
  prefs?: FuelPrefs;
  indoor?: boolean;
}

export function fuelPlan(i: FuelInput): FuelPlan {
  const prefs = i.prefs ?? DEFAULT_FUEL_PREFS;
  const src = CARB_SOURCES[prefs.source];
  const h = i.durationSec / 3600;
  const IF = i.intensityFactor;
  const kcal = i.ftp * IF * 0.95 * i.durationSec / 1000; // Ø-Leistung ≈ 95 % von NP
  const carbsBurned = (kcal * carbShare(IF)) / 4;

  let rate = baseCarbRate(i.durationSec, IF);
  const st = i.state;
  const tired = !!st && st.tsb < -20;
  const recentHard = !!st && st.hoursSinceHard !== null && st.hoursSinceHard < 24;
  if (rate > 0 && (tired || recentHard)) rate += 10; // Speicher womoeglich nicht voll
  if (rate === 0 && h >= 0.6 && (tired || recentHard)) rate = 20;
  rate = Math.min(rate, prefs.maxCarbsPerHour);

  const sweatBase = { low: 450, normal: 650, high: 900 }[prefs.sweat];
  const fluidPerHour = Math.round((sweatBase * (0.75 + 0.5 * Math.min(1.1, IF)) * (i.indoor === false ? 0.85 : 1)) / 50) * 50;
  const sodiumPerHour = Math.round((fluidPerHour * (prefs.sweat === "high" ? 1.0 : 0.7)) / 50) * 50;

  // Zeitplan: Trinken alle 15 min, Kohlenhydrate alle 20 min (erste Gabe nach 20 min), in Erholungsphasen verschoben
  const events: FuelEvent[] = [];
  if (h >= 0.5) {
    // Abstand an die Rate anpassen, damit Portionen alltagstauglich bleiben (≥ ~15 g)
    const carbEvery = (rate >= 45 ? 20 : rate >= 25 ? 30 : 60) * 60, drinkEvery = 15 * 60;
    const carbPortion = rate > 0 ? Math.round(rate * carbEvery / 3600) : 0;
    const times = new Set<number>();
    for (let t = drinkEvery; t < i.durationSec - 5 * 60; t += drinkEvery) times.add(t);
    if (rate > 0) for (let t = carbEvery; t < i.durationSec - 5 * 60; t += carbEvery) times.add(t);
    for (const t0 of [...times].sort((a, b) => a - b)) {
      const { at, shifted } = shiftToEasy(t0, i.percentSeries);
      const carbs = rate > 0 && t0 % carbEvery === 0 ? carbPortion : 0;
      const fluid = t0 % drinkEvery === 0 ? Math.round(fluidPerHour / 4 / 10) * 10 : 0;
      const units = carbs / src.gramsPerUnit;
      const label = [
        carbs > 0 ? `${carbs} g KH (≈ ${units >= 0.9 && units <= 1.1 ? "1" : (Math.round(units * 10) / 10).toString().replace(".", ",")} ${src.unit})` : "",
        fluid > 0 ? `${fluid} ml trinken` : "",
      ].filter(Boolean).join(" · ");
      if (label) events.push({ atSec: at, carbsG: carbs, fluidMl: fluid, label, shifted });
    }
  }

  const carbsTotal = Math.round(rate * h);
  const before: string[] = [], during: string[] = [], after: string[] = [];
  if (h >= 1 || IF >= 0.8) before.push(`2–3 h vorher eine kohlenhydratreiche Mahlzeit (~${Math.round(i.weightKg * 1.5)} g KH) oder 30–60 min vorher ein Snack (~30 g).`);
  else before.push("Normal essen – für diese Einheit ist keine besondere Vorbereitung nötig.");
  if (tired) before.push("Du bist gerade ermüdet (hohe Belastung der letzten 7 Tage) – Speicher vorher gut auffüllen.");
  if (recentHard) before.push("Die letzte harte Einheit ist weniger als 24 h her – zusätzlich ~30–50 g KH vorher.");
  if (rate === 0) during.push("Wasser reicht. Bei sehr harten Intervallen hilft eine Mundspülung mit Iso-Getränk.");
  else during.push(`${rate} g Kohlenhydrate pro Stunde (${src.label}), verteilt alle ${rate >= 45 ? 20 : rate >= 25 ? 30 : 60} min – möglichst in den Erholungsphasen.`);
  during.push(`${(fluidPerHour / 1000).toFixed(2).replace(".", ",")} l pro Stunde trinken${sodiumPerHour >= 400 ? `, mit ~${sodiumPerHour} mg Natrium (Elektrolyte)` : ""}. Indoor schwitzt man mehr – Ventilator hilft.`);
  if (h >= 1.25 || IF >= 0.85) after.push(`Innerhalb von 1–2 h: ~${Math.round(i.weightKg * 1)} g Kohlenhydrate und ~${Math.round(i.weightKg * 0.3)} g Eiweiß.`);
  else after.push("Normale Mahlzeit reicht.");
  if (h >= 1) after.push(`Flüssigkeit auffüllen: etwa ${(Math.round(fluidPerHour * h * 0.5 / 100) / 10).toString().replace(".", ",")} l zusätzlich.`);

  const importance: 0 | 1 | 2 = rate >= 45 || h >= 1.5 ? 2 : rate > 0 || h >= 0.75 ? 1 : 0;
  return {
    durationSec: i.durationSec, intensityFactor: IF, kcal, carbsBurnedG: carbsBurned,
    carbsPerHour: rate, carbsTotalG: carbsTotal, fluidPerHourMl: fluidPerHour, fluidTotalMl: Math.round(fluidPerHour * h / 50) * 50,
    sodiumPerHourMg: sodiumPerHour, coverage: carbsBurned > 0 ? Math.min(1, carbsTotal / carbsBurned) : 0,
    before, during, after,
    headline: rate > 0 ? `${rate} g KH/h · ${(fluidPerHour / 1000).toFixed(1).replace(".", ",")} l/h` : `nur Wasser · ${(fluidPerHour / 1000).toFixed(1).replace(".", ",")} l/h`,
    events, importance,
  };
}

/** Verschiebt eine Einnahme aus einer harten Phase (≥ 100 % FTP) an den Beginn der naechsten lockeren Phase (< 80 %), max. 6 min. */
function shiftToEasy(t: number, pct?: number[]): { at: number; shifted: boolean } {
  if (!pct || (pct[t] ?? 0) < 100) return { at: t, shifted: false };
  for (let k = t; k < Math.min(pct.length, t + 360); k++) if (pct[k]! < 80) return { at: k + 10, shifted: true };
  return { at: t, shifted: false };
}

/** Plan fuer ein geplantes Workout. Freie Fahrt: angenommene Dauer und Intensitaet. */
export function fuelPlanForWorkout(w: Workout, o: Omit<FuelInput, "durationSec" | "intensityFactor" | "percentSeries"> & { freeRideSec?: number; freeRideIF?: number }): FuelPlan {
  if (w.steps.length === 0) return fuelPlan({ ...o, durationSec: o.freeRideSec ?? 3600, intensityFactor: o.freeRideIF ?? 0.7 });
  const info = workoutInfo(w);
  return fuelPlan({ ...o, durationSec: info.durationSec, intensityFactor: info.intensityFactor, percentSeries: workoutPercentSeries(w) });
}
