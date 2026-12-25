/** Massstab des Fahrbilds (klein und ohne Abhaengigkeiten – auch fuer Wissen/Web-Ansicht). */

/** Ueberhoehung der Steigungen im Bild: Anstiege sollen auf einen Blick erkennbar sein (bei sanften Steigungen genau dieser Faktor). */
export const ELEVATION_EXAGGERATION = 2.5;
/** Hoechste scheinbare Steigung im Bild (begrenzt die Ueberhoehung sehr steiler Rampen weich). */
export const MAX_VISUAL_SLOPE = 0.32;

/**
 * Scheinbare Steigung im Bild zur echten Steigung g: ueberhoeht, weich begrenzt (tanh), ungerade und streng monoton –
 * steiler bleibt sichtbar steiler (12 % → ≈ 23 %, 18 % → ≈ 28 % im Bild), flach bleibt flach.
 */
export function visualSlope(g: number): number {
  return MAX_VISUAL_SLOPE * Math.tanh((g * ELEVATION_EXAGGERATION) / MAX_VISUAL_SLOPE);
}

/** Hoechste gezeichnete Schraeglage (rad, ≈ 29°). */
export const MAX_LEAN = 0.5;

