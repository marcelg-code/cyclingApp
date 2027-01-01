import type { BikeType } from "./bike";
import type { JerseyPattern } from "./avatar";
import { GLASSES, SOCKS } from "./kit";

/**
 * Freischaltungen nach Level: Muster, Trikotfarben, Sondertrikots und Raeder.
 * Grundsatz: Alles, was es bis Level 30 gibt, ist spaetestens mit Level 30 frei; danach folgen Premium-Belohnungen.
 * Bereits angelegte Raeder bleiben nutzbar – gesperrt ist nur das Neu-Anlegen bzw. Auswaehlen.
 */
export type UnlockKind = "pattern" | "color" | "jersey" | "bike" | "glasses" | "socks";

export interface Unlock { kind: UnlockKind; id: string; level: number; label: string; icon: string }

/** Level, ab dem alle bisherigen Gegenstaende frei sind. */
export const ALL_BASIC_UNLOCKED_AT = 30;

export const PATTERN_LEVEL: Record<JerseyPattern, number> = { plain: 1, stripes: 1, band: 3, chevron: 5, dots: 8, rainbow: 30 };

/** Trikot-/Helmfarben: die ersten sechs sofort, Sonderfarben spaeter. */
export const COLOR_LEVEL: Record<string, number> = { "#1f2937": 4, "#f5f7fb": 6, "#0ea5a4": 9, "#ec4899": 12 };
/** Freie Farbwahl (Farbrad) fuer Helm/Trikot/Akzent. */
export const CUSTOM_COLOR_LEVEL = 6;

/** Mindestlevel der Sondertrikots (zusaetzlich zur jeweiligen Bedingung; ab Level 30 alle frei). */
export const JERSEY_LEVEL: Record<string, number> = { white: 3, green: 8, yellow: 10, polka: 15, pink: 18, champion: 20, rainbow: 30, retro: 40, gold: 50 };

export const BIKE_LEVEL: Record<BikeType, number> = { road: 1, city: 1, mtb: 1, gravel: 3, aero: 8, tt: 15, superbike: 35, retro: 40 };

const BIKE_LABEL: Record<BikeType, string> = {
  road: "Rennrad", city: "Stadtrad", mtb: "Mountainbike", gravel: "Gravelbike", aero: "Aero-Rennrad", tt: "Zeitfahrrad",
  superbike: "Superbike (Premium)", retro: "Stahl-Klassiker (Retro)",
};
const PATTERN_LABEL: Record<JerseyPattern, string> = { plain: "Uni", stripes: "Streifen", band: "Brustband", chevron: "Winkel", dots: "Punkte", rainbow: "Regenbogen" };
const JERSEY_LABEL: Record<string, string> = {
  white: "Weißes Trikot", green: "Grünes Trikot", yellow: "Gelbes Trikot", polka: "Bergtrikot", pink: "Rosa Trikot",
  champion: "Meistertrikot", rainbow: "Regenbogentrikot", retro: "Retro-Wolltrikot", gold: "Goldenes Trikot",
};

export const UNLOCKS: Unlock[] = [
  ...(Object.keys(BIKE_LEVEL) as BikeType[]).map((id) => ({ kind: "bike" as const, id, level: BIKE_LEVEL[id], label: BIKE_LABEL[id], icon: "🚲" })),
  ...(Object.keys(PATTERN_LEVEL) as JerseyPattern[]).filter((id) => id !== "rainbow").map((id) => ({ kind: "pattern" as const, id, level: PATTERN_LEVEL[id], label: `Muster „${PATTERN_LABEL[id]}“`, icon: "🎨" })),
  ...Object.entries(COLOR_LEVEL).map(([id, level]) => ({ kind: "color" as const, id, level, label: "Neue Trikotfarbe", icon: "🎨" })),
  { kind: "color" as const, id: "custom", level: CUSTOM_COLOR_LEVEL, label: "Eigene Farben (Farbrad)", icon: "🎨" },
  ...Object.entries(JERSEY_LEVEL).map(([id, level]) => ({ kind: "jersey" as const, id, level, label: JERSEY_LABEL[id] ?? id, icon: "👕" })),
  ...GLASSES.map((g) => ({ kind: "glasses" as const, id: g.id, level: g.level, label: `Brille „${g.label}“`, icon: "🕶️" })),
  ...SOCKS.map((s) => ({ kind: "socks" as const, id: s.id, level: s.level, label: `Socken „${s.label}“`, icon: "🧦" })),
].sort((a, b) => a.level - b.level || a.kind.localeCompare(b.kind));

export const bikeUnlocked = (type: BikeType, level: number) => level >= (BIKE_LEVEL[type] ?? 1);
export const patternUnlocked = (p: JerseyPattern, level: number) => level >= (PATTERN_LEVEL[p] ?? 1);
export const colorUnlocked = (c: string, level: number) => level >= (COLOR_LEVEL[c] ?? 1);

/** Was mit genau diesem Level neu frei wird (fuer die Feier beim Aufstieg). */
export function unlocksAtLevel(level: number): Unlock[] {
  return UNLOCKS.filter((u) => u.level === level && u.level > 1);
}

/** Die naechsten Freischaltungen oberhalb des aktuellen Levels (gruppiert nach Level, aufsteigend). */
export function nextUnlocks(level: number, n = 3): Unlock[] {
  return UNLOCKS.filter((u) => u.level > level).slice(0, n);
}
