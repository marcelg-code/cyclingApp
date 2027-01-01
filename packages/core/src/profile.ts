import type { Workout } from "./workout";
import type { TrainingPlan } from "./plans";
import type { Avatar } from "./avatar";
import { newBike, type Bike } from "./bike";
import type { FuelPrefs } from "./fueling";
export interface FtpEntry {
  date: string; // ISO
  watts: number;
  /** Startwert der App, noch nie getestet oder selbst eingetragen */
  assumed?: boolean;
}

export interface UserProfile {
  id: string; // fuer spaeteren Multiplayer von Anfang an
  name: string;
  weightKg: number;
  heightCm?: number;
  bikeWeightKg: number;
  maxHr?: number;
  restHr?: number;
  ftpHistory: FtpEntry[];
  cda: number; // m^2
  crr: number;
  // Personalisierung (alle optional, damit alte Profile gueltig bleiben)
  avatar?: Avatar;
  bio?: string;
  homeTown?: string;
  birthYear?: number;
  /** id aus FUN_UNITS, Standard "brezn" */
  funUnit?: string;
  /** zweite Spass-Einheit, Standard "phone" */
  funUnit2?: string;
  /** Berg als Hoehen-Einheit (id aus MOUNTAINS), Standard "zugspitze" */
  mountain?: string;
  /** Energie-Anzeige im Fahrmodus: "kcal" (Flamme, Standard) oder eine Spass-Einheit */
  rideEnergyUnit?: string;
  /** Verpflegung: Kohlenhydratquelle, Schweissrate, vertraegliche g/h */
  fuel?: FuelPrefs;
  /** Garage: Raeder und das aktive Rad */
  bikes?: Bike[];
  activeBikeId?: string;
  /** Wochenziel (Stunden, km oder TSS) – fuer den Erfolg „Wochenziel erreicht“ */
  weeklyGoal?: { metric: "hours" | "km" | "tss"; value: number };
  /** Community-ID: vergibt der Community-Server beim Beitritt, bleibt fuer immer gleich; nur fuer dich sichtbar */
  communityId?: string;
  /** Eigene Workouts aus dem Baukasten (in % FTP) */
  customWorkouts?: Workout[];
  /** Aktiver Trainingsplan */
  plan?: TrainingPlan;
}

export const defaultProfile = (): UserProfile => ({
  id: crypto.randomUUID(),
  name: "Fahrer",
  weightKg: 75,
  bikeWeightKg: 9,
  ftpHistory: [{ date: localYmd(), watts: 200, assumed: true }],
  cda: 0.32,
  crr: 0.004,
  avatar: { emoji: "🚴", color: "#3da5ff" },
  funUnit: "brezn",
  funUnit2: "phone",
});

/** Maximale HF: Profilwert, sonst Schaetzung 208 − 0,7 · Alter, sonst 190. */
export function effectiveMaxHr(p: UserProfile, year = new Date().getFullYear()): number {
  if (p.maxHr) return p.maxHr;
  if (p.birthYear) return Math.round(208 - 0.7 * (year - p.birthYear));
  return 190;
}

export function bmi(p: UserProfile): number | null {
  return p.heightCm ? p.weightKg / (p.heightCm / 100) ** 2 : null;
}

export function currentFtp(p: UserProfile): number {
  const sorted = [...p.ftpHistory].sort((a, b) => a.date.localeCompare(b.date));
  return sorted[sorted.length - 1]?.watts ?? 0;
}

/**
 * FTP, die an einem Tag galt (letzter Eintrag bis einschliesslich dieses Datums). Liegt der Tag vor dem ersten Eintrag,
 * gilt der erste Eintrag – beste Schaetzung fuer nachtraeglich importierte Fahrten.
 */
/** Lokales Datum YYYY-MM-DD (nicht UTC – sonst landet eine FTP nach Mitternacht am Vortag). */
export const localYmd = (at: number | Date = Date.now()) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function ftpAt(p: UserProfile, at: number | Date): number {
  const day = localYmd(at);
  const sorted = [...p.ftpHistory].sort((a, b) => a.date.localeCompare(b.date));
  return [...sorted].reverse().find((e) => e.date <= day)?.watts ?? sorted[0]?.watts ?? 0;
}

export function wattsPerKg(watts: number, weightKg: number): number {
  return weightKg > 0 ? watts / weightKg : 0;
}

/** Alter in Jahren aus dem Geburtsjahr (null, wenn unbekannt). */
export const ageOf = (p: UserProfile, year = new Date().getFullYear()): number | null => (p.birthYear ? year - p.birthYear : null);

/** Raeder der Garage; aeltere Profile bekommen ein Rennrad mit ihrem bisherigen Radgewicht. */
export function garage(p: UserProfile): Bike[] {
  if (p.bikes?.length) return p.bikes;
  return [{ ...newBike("road", "bike-1", "Mein Rennrad"), weightKg: p.bikeWeightKg || 8.2 }];
}

export function activeBike(p: UserProfile): Bike {
  const g = garage(p);
  return g.find((b) => b.id === p.activeBikeId) ?? g[0]!;
}

/** Rad einer neuen Outdoor-Fahrt: nur eindeutig, wenn die Datei gemessene Leistung enthaelt und genau ein Rad (oder das aktive) einen Leistungsmesser hat. */
export function outdoorBike(p: UserProfile, powerMeasured: boolean): Bike | null {
  if (!powerMeasured) return null;
  const list = garage(p).filter((b) => b.powerMeter);
  return list.find((b) => b.id === p.activeBikeId) ?? (list.length === 1 ? list[0]! : null);
}
