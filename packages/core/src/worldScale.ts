/** Massstab des Fahrbilds (klein und ohne Abhaengigkeiten – auch fuer Wissen/Web-Ansicht). */

/** Ueberhoehung der Hoehenunterschiede im Bild: Steigungen sollen auf einen Blick erkennbar sein. */
export const ELEVATION_EXAGGERATION = 2.5;
/** Hoechste scheinbare Steigung im Bild (begrenzt die Ueberhoehung bei sehr steilen Rampen). */
export const MAX_VISUAL_SLOPE = 0.22;

/**
 * Sichtbare Hoehe eines Punkts s Meter vor dem Fahrer: Unterschied ueberhoeht, aber weich begrenzt (tanh),
 * damit lange Anstiege nicht in den Himmel wachsen. Stetig und streng monoton im echten Hoehenunterschied.
 */
export function visualRise(dEle: number, s: number): number {
  const cap = MAX_VISUAL_SLOPE * Math.max(20, Math.abs(s));
  return cap * Math.tanh((dEle * ELEVATION_EXAGGERATION) / cap);
}

/** Hoechste gezeichnete Schraeglage (rad, ≈ 29°). */
export const MAX_LEAN = 0.5;

