import { DEFAULT_GLASSES, DEFAULT_SOCKS, GLASSES, SOCKS } from "./kit";
import { ALL_BASIC_UNLOCKED_AT, JERSEY_LEVEL, colorUnlocked, patternUnlocked } from "./unlocks";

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
  /** Modell aus GLASSES (ohne Angabe: Klassik) und Socken aus SOCKS (ohne Angabe: weiss) */
  glassesStyle?: string;
  socks?: string;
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

/**
 * Sondertrikot: Bedingung (z. B. 10 Fahrten) UND Mindestlevel (JERSEY_LEVEL). Ab Level 30 sind alle klassischen
 * Trikots frei, die Premium-Trikots (Retro, Gold) gibt es nur ueber ihr Level.
 */
function jersey(id: string, name: string, cond: string, look: SpecialJersey["look"], need?: { value: (p: AvatarProgress) => number; goal: number }): SpecialJersey {
  const lvl = JERSEY_LEVEL[id] ?? 1;
  const basic = lvl <= ALL_BASIC_UNLOCKED_AT;
  const hint = need ? `${cond} · ab Level ${lvl}` : cond;
  return {
    id, name, hint, look,
    unlocked: (p) => (basic && p.level >= ALL_BASIC_UNLOCKED_AT) || (p.level >= lvl && (!need || need.value(p) >= need.goal)),
    progress: (p) => {
      if (basic && p.level >= ALL_BASIC_UNLOCKED_AT) return 1;
      const l = ratio(p.level, lvl);
      return need ? Math.min(l, ratio(need.value(p), need.goal)) : l;
    },
  };
}

/** Sondertrikots: Belohnungen fuer Fortschritt (sichtbar im Profil, in der Simulation und – als Fahrer-Avatar – in der Community). */
export const SPECIAL_JERSEYS: SpecialJersey[] = [
  jersey("white", "Weißes Trikot", "Nachwuchswertung: 10 Fahrten", { jersey: "#f5f7fb", accent: "#c9d1e1", pattern: "plain" }, { value: (p) => p.rides, goal: 10 }),
  jersey("green", "Grünes Trikot", "Punktewertung: 10 neue Bestwerte", { jersey: "#22c55e", accent: "#15803d", pattern: "plain" }, { value: (p) => p.prs, goal: 10 }),
  jersey("yellow", "Gelbes Trikot", "Gesamtwertung: Level 10", { jersey: "#f6d32d", accent: "#b8860b", pattern: "plain" }),
  jersey("polka", "Bergtrikot", "Bergwertung: 10.000 Höhenmeter", { jersey: "#f5f7fb", accent: "#e5304a", pattern: "dots" }, { value: (p) => p.gainM, goal: 10_000 }),
  jersey("pink", "Rosa Trikot", "Grand Tour: 3.500 km", { jersey: "#ec4899", accent: "#9d174d", pattern: "plain" }, { value: (p) => p.km, goal: 3500 }),
  jersey("champion", "Meistertrikot", "Level 20", { jersey: "#1f2937", accent: "#e5304a", pattern: "band" }),
  jersey("rainbow", "Regenbogentrikot", "Weltmeister: Level 30", { jersey: "#f5f7fb", accent: "#3da5ff", pattern: "rainbow" }),
  jersey("retro", "Retro-Wolltrikot", "Premium: Level 40", { jersey: "#7a1f2b", accent: "#e8d9b0", pattern: "band" }),
  jersey("gold", "Goldenes Trikot", "Legende: Level 50", { jersey: "#d4a017", accent: "#fff1a8", pattern: "chevron" }),
];

export const DEFAULT_RIDER: RiderLook = { helmet: "#1f2937", jersey: "#3da5ff", accent: "#f5f7fb", pattern: "stripes", skin: SKIN_TONES[1]!, glasses: true };

/** Zufaelliger Fahrer aus den fuer `level` freigeschalteten Farben/Mustern. `rand` fuer Tests. */
export function randomRider(rand: () => number = Math.random, level = Infinity): RiderLook {
  const pick = <T>(a: readonly T[]) => a[Math.floor(rand() * a.length)]!;
  const colors = KIT_COLORS.filter((c) => colorUnlocked(c, level));
  const patterns = PATTERNS.filter((p) => patternUnlocked(p.id, level));
  const jersey = pick(colors);
  let accent = pick(colors);
  if (accent === jersey) accent = colors.find((c) => c !== jersey) ?? jersey;
  return { helmet: pick(colors), jersey, accent, pattern: pick(patterns).id, skin: pick(SKIN_TONES), glasses: rand() > 0.3,
    glassesStyle: pick(GLASSES.filter((g) => g.level <= level)).id, socks: pick(SOCKS.filter((s) => s.level <= level)).id };
}

/** Effektives Aussehen: Sondertrikot, Brille und Socken nur, wenn freigeschaltet (sonst Grundausstattung). */
export function effectiveLook(raw: RiderLook, p: AvatarProgress | null): RiderLook {
  const has = (list: readonly { id: string; level: number }[], id: string) => list.some((x) => x.id === id && (!p || x.level <= p.level));
  const look: RiderLook = { ...raw };
  if (look.glassesStyle !== undefined && !has(GLASSES, look.glassesStyle)) look.glassesStyle = DEFAULT_GLASSES;
  if (look.socks !== undefined && !has(SOCKS, look.socks)) look.socks = DEFAULT_SOCKS;
  const sp = look.special ? SPECIAL_JERSEYS.find((j) => j.id === look.special) : undefined;
  if (!sp || (p && !sp.unlocked(p))) return { ...look, special: undefined };
  return { ...look, ...sp.look };
}

/** So wird der Avatar ueberall gezeigt: mit dem, was wirklich getragen wird (Sondertrikot, Brille, Socken). */
export const shownAvatar = <A extends Partial<Avatar>>(a: A, p: AvatarProgress | null): A => (a.style === "rider" ? { ...a, rider: effectiveLook(a.rider ?? DEFAULT_RIDER, p) } : a);

/**
 * In der Umkleide etwas anziehen. Ein Emoji-Avatar wird dabei zum gezeichneten Fahrer (sonst saehe man nichts davon);
 * Foto und Initialen bleiben das Profilbild, der Fahrer traegt die Sachen trotzdem im Fahrbild.
 */
export function dress(a: Avatar | undefined, patch: Partial<RiderLook>): Avatar {
  const cur: Avatar = a ?? { color: "#3da5ff" };
  return { ...cur, style: cur.style === "image" || cur.style === "initials" ? cur.style : "rider", rider: { ...(cur.rider ?? DEFAULT_RIDER), ...patch } };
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
