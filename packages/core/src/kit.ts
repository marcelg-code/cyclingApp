/**
 * Brillen und Socken fuer die Umkleide. Freischaltung nur ueber das Level; die Grundausstattung ist sofort da.
 * Die Farben sind fest (kein Farbrad) – so bleibt jedes Teil wiedererkennbar.
 */
export type GlassesShape = "wrap" | "shield" | "round" | "pilot" | "pixel";
export interface Glasses { id: string; label: string; hint: string; shape: GlassesShape; frame: string; lens: string; glint: string; level: number }
export const GLASSES: readonly Glasses[] = [
  { id: "classic", label: "Klassik", hint: "Schwarz, passt zu allem", shape: "wrap", frame: "#111827", lens: "#111827", glint: "#8d99b3", level: 1 },
  { id: "clear", label: "Klarglas", hint: "Für Regen und Nachtfahrten", shape: "wrap", frame: "#3a4152", lens: "#cfe0ff", glint: "#ffffff", level: 1 },
  { id: "fire", label: "Visier Feuer", hint: "Großes Glas, orange verspiegelt", shape: "shield", frame: "#1f2937", lens: "#ff6a00", glint: "#f6d32d", level: 3 },
  { id: "ice", label: "Visier Eis", hint: "Großes Glas, blau verspiegelt", shape: "shield", frame: "#f5f7fb", lens: "#1d7fe0", glint: "#b9e0ff", level: 5 },
  { id: "round", label: "Retro rund", hint: "Wie in den Zwanzigern", shape: "round", frame: "#d4a017", lens: "#5b3a1e", glint: "#e8d9b0", level: 7 },
  { id: "pink", label: "Visier Pink", hint: "Laut und schnell", shape: "shield", frame: "#1f2937", lens: "#ec4899", glint: "#ffd0e8", level: 11 },
  { id: "pilot", label: "Pilotenbrille", hint: "Für Kapitäne", shape: "pilot", frame: "#d4a017", lens: "#14532d", glint: "#6ee7a8", level: 14 },
  { id: "pixel", label: "Pixelbrille", hint: "8 Bit, 0 Mitleid", shape: "pixel", frame: "#0b0f19", lens: "#0b0f19", glint: "#ffffff", level: 18 },
  { id: "aurora", label: "Visier Nordlicht", hint: "Violett mit grünem Schimmer", shape: "shield", frame: "#0b0f19", lens: "#7c3aed", glint: "#33d17a", level: 24 },
  { id: "gold", label: "Gold-Visier", hint: "Premium für Legenden", shape: "shield", frame: "#b8860b", lens: "#f6d32d", glint: "#fff7cc", level: 35 },
];

export type SockPattern = "plain" | "rings" | "dots" | "check" | "flames" | "bolt" | "pretzel" | "rainbow";
export interface Socks {
  id: string; label: string; hint: string; pattern: SockPattern; base: string; accent: string; level: number;
  /** ungleiches Paar: rechter Socken anders */
  right?: { base: string; accent: string };
}
export const SOCKS: readonly Socks[] = [
  { id: "white", label: "Weiß", hint: "Der Klassiker", pattern: "plain", base: "#f5f7fb", accent: "#c9d1e1", level: 1 },
  { id: "black", label: "Schwarz", hint: "Sieht nie schmutzig aus", pattern: "plain", base: "#1f2937", accent: "#3a4152", level: 1 },
  { id: "rings", label: "Rennringel", hint: "Weiß mit blauen Ringen", pattern: "rings", base: "#f5f7fb", accent: "#3da5ff", level: 2 },
  { id: "bee", label: "Biene", hint: "Gelb-schwarz geringelt", pattern: "rings", base: "#f6d32d", accent: "#1f2937", level: 4 },
  { id: "dots", label: "Bergziege", hint: "Rote Punkte für Kletterer", pattern: "dots", base: "#f5f7fb", accent: "#e5304a", level: 6 },
  { id: "check", label: "Zielflagge", hint: "Kariert bis zum letzten Meter", pattern: "check", base: "#f5f7fb", accent: "#1f2937", level: 9 },
  { id: "flames", label: "Heiße Waden", hint: "Flammen von unten", pattern: "flames", base: "#1f2937", accent: "#ff6a00", level: 12 },
  { id: "bolt", label: "Wattblitz", hint: "Für alle über Schwelle", pattern: "bolt", base: "#3b1d8f", accent: "#f6d32d", level: 16 },
  { id: "odd", label: "Ungleiches Paar", hint: "Links Pink, rechts Türkis", pattern: "rings", base: "#ec4899", accent: "#f5f7fb", right: { base: "#0ea5a4", accent: "#f6d32d" }, level: 19 },
  { id: "pretzel", label: "Brezn", hint: "Die offizielle Energieeinheit", pattern: "pretzel", base: "#3da5ff", accent: "#c8813a", level: 21 },
  { id: "rainbow", label: "Regenbogen", hint: "Wie ein Weltmeister", pattern: "rainbow", base: "#f5f7fb", accent: "#3da5ff", level: 27 },
  { id: "gold", label: "Goldsocken", hint: "Premium für Legenden", pattern: "rings", base: "#d4a017", accent: "#fff1a8", level: 45 },
];
export const DEFAULT_GLASSES = "classic", DEFAULT_SOCKS = "white";
export const glassesById = (id: string | undefined): Glasses => GLASSES.find((g) => g.id === id) ?? GLASSES[0]!;
export const socksById = (id: string | undefined): Socks => SOCKS.find((s) => s.id === id) ?? SOCKS[0]!;
/** Farben eines Sockens (side −1 = linker im Bild, 1 = rechter) */
export const sockColors = (s: Socks, side: -1 | 1) => (side === 1 && s.right ? s.right : { base: s.base, accent: s.accent });
export const RAINBOW_COLORS = ["#3da5ff", "#e5304a", "#1f2937", "#f6d32d", "#22c55e"] as const;
