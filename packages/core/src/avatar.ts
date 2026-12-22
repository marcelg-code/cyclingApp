/**
 * Avatar: Emoji, Initialen, selbst gebauter Fahrer oder eigenes Foto (nur lokal).
 * Trikots lassen sich durch Fortschritt freischalten – angelehnt an die Wertungstrikots im Radsport.
 */
export type AvatarStyle = "emoji" | "initials" | "rider" | "image";
export type JerseyPattern = "plain" | "stripes" | "dots" | "chevron" | "band" | "rainbow";

export interface RiderLook {
  helmet: string;
  jersey: string;
  /** zweite Trikotfarbe (Muster) */
  accent: string;
  pattern: JerseyPattern;
  skin: string;
  glasses: boolean;
  /** freigeschaltetes Sondertrikot (id aus SPECIAL_JERSEYS) – ersetzt Farben/Muster */
  special?: string;
}

export interface Avatar {
  /** Standard: emoji (aeltere Profile) */
  style?: AvatarStyle;
  emoji?: string;
  /** Hintergrundfarbe */
  color: string;
  rider?: RiderLook;
  /** eigenes Foto als kleines JPEG (data:-URL) – bleibt lokal, wird nie geteilt */
  image?: string;
}

export const SKIN_TONES = ["#f6d7c3", "#eac0a2", "#d49a73", "#b07650", "#8a5636", "#5c3a24"];
export const KIT_COLORS = ["#3da5ff", "#33d17a", "#f6d32d", "#ff8519", "#e5304a", "#c45bff", "#1f2937", "#f5f7fb", "#0ea5a4", "#ec4899"];
export const PATTERNS: { id: JerseyPattern; label: string }[] = [
  { id: "plain", label: "Uni" }, { id: "stripes", label: "Streifen" }, { id: "band", label: "Brustband" },
  { id: "chevron", label: "Winkel" }, { id: "dots", label: "Punkte" },
];

export interface AvatarProgress { level: number; rides: number; km: number; gainM: number; prs: number }

export interface SpecialJersey {
  id: string;
  name: string;
  /** wie man es bekommt */
  hint: string;
  look: Pick<RiderLook, "jersey" | "accent" | "pattern">;
  unlocked: (p: AvatarProgress) => boolean;
  /** Fortschritt 0..1 bis zur Freischaltung */
  progress: (p: AvatarProgress) => number;
}

const ratio = (v: number, goal: number) => Math.max(0, Math.min(1, v / goal));

/** Sondertrikots: Belohnungen fuer Fortschritt (sichtbar im Profil und – als Fahrer-Avatar – in der Community). */
export const SPECIAL_JERSEYS: SpecialJersey[] = [
  { id: "white", name: "Weißes Trikot", hint: "Nachwuchswertung: 10 Fahrten", look: { jersey: "#f5f7fb", accent: "#c9d1e1", pattern: "plain" },
    unlocked: (p) => p.rides >= 10, progress: (p) => ratio(p.rides, 10) },
  { id: "green", name: "Grünes Trikot", hint: "Punktewertung: 10 neue Bestwerte", look: { jersey: "#22c55e", accent: "#15803d", pattern: "plain" },
    unlocked: (p) => p.prs >= 10, progress: (p) => ratio(p.prs, 10) },
  { id: "polka", name: "Bergtrikot", hint: "Bergwertung: 10.000 Höhenmeter", look: { jersey: "#f5f7fb", accent: "#e5304a", pattern: "dots" },
    unlocked: (p) => p.gainM >= 10_000, progress: (p) => ratio(p.gainM, 10_000) },
  { id: "yellow", name: "Gelbes Trikot", hint: "Gesamtwertung: Level 10", look: { jersey: "#f6d32d", accent: "#b8860b", pattern: "plain" },
    unlocked: (p) => p.level >= 10, progress: (p) => ratio(p.level, 10) },
  { id: "pink", name: "Rosa Trikot", hint: "Grand Tour: 3.500 km", look: { jersey: "#ec4899", accent: "#9d174d", pattern: "plain" },
    unlocked: (p) => p.km >= 3500, progress: (p) => ratio(p.km, 3500) },
  { id: "champion", name: "Meistertrikot", hint: "Level 20", look: { jersey: "#1f2937", accent: "#e5304a", pattern: "band" },
    unlocked: (p) => p.level >= 20, progress: (p) => ratio(p.level, 20) },
  { id: "rainbow", name: "Regenbogentrikot", hint: "Weltmeister: Level 30", look: { jersey: "#f5f7fb", accent: "#3da5ff", pattern: "rainbow" },
    unlocked: (p) => p.level >= 30, progress: (p) => ratio(p.level, 30) },
];

export const DEFAULT_RIDER: RiderLook = { helmet: "#1f2937", jersey: "#3da5ff", accent: "#f5f7fb", pattern: "stripes", skin: SKIN_TONES[1]!, glasses: true };

/** Zufaelliger Fahrer (nur freie Farben/Muster). `rand` fuer Tests. */
export function randomRider(rand: () => number = Math.random): RiderLook {
  const pick = <T>(a: readonly T[]) => a[Math.floor(rand() * a.length)]!;
  const jersey = pick(KIT_COLORS);
  let accent = pick(KIT_COLORS);
  if (accent === jersey) accent = jersey === "#f5f7fb" ? "#1f2937" : "#f5f7fb";
  return { helmet: pick(KIT_COLORS), jersey, accent, pattern: pick(PATTERNS).id, skin: pick(SKIN_TONES), glasses: rand() > 0.4 };
}

/** Effektives Aussehen: Sondertrikot nur, wenn freigeschaltet. */
export function effectiveLook(look: RiderLook, p: AvatarProgress | null): RiderLook {
  const sp = look.special ? SPECIAL_JERSEYS.find((j) => j.id === look.special) : undefined;
  if (!sp || (p && !sp.unlocked(p))) return { ...look, special: undefined };
  return { ...look, ...sp.look };
}

/** Initialen aus dem Namen (max. 2 Buchstaben). */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  const first = [...parts[0]!][0] ?? "";
  const last = parts.length > 1 ? [...parts[parts.length - 1]!][0] ?? "" : [...parts[0]!][1] ?? "";
  return (first + last).toUpperCase();
}

const HEX = /^#[0-9a-fA-F]{6}$/;
/** Avatar fuer die Community: ohne Foto (bleibt lokal), nur gepruefte Felder. */
export function shareableAvatar(a: Avatar | undefined, p: AvatarProgress | null): { style: "emoji" | "initials" | "rider"; emoji?: string; color: string; rider?: RiderLook } {
  const color = a?.color && HEX.test(a.color) ? a.color : "#3da5ff";
  const style = a?.style ?? "emoji";
  if (style === "rider" && a?.rider) return { style: "rider", color, rider: effectiveLook(a.rider, p) };
  if (style === "initials" || style === "image") return { style: "initials", color };
  return { style: "emoji", color, ...(a?.emoji ? { emoji: a.emoji } : {}) };
}
