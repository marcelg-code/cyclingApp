/** Farben fuer das Fahrbild: einmal geparst/gemischt und gecacht (werden pro Bild hundertfach gebraucht). */
export type RGB = [number, number, number];

const hexCache = new Map<string, RGB>();
export const hex = (h: string): RGB => {
  let c = hexCache.get(h);
  if (!c) { c = [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; hexCache.set(h, c); }
  return c;
};
// Cache je Farbobjekt (hex() liefert immer dasselbe Array) – keine Schluessel-Strings pro Aufruf; Nebel in 64 Stufen
const mixCache = new WeakMap<RGB, WeakMap<RGB, string[]>>();
export const mix = (a: RGB, b: RGB, t: number) => {
  const q = Math.round(Math.max(0, Math.min(1, t)) * 64);
  let byB = mixCache.get(a);
  if (!byB) { byB = new WeakMap(); mixCache.set(a, byB); }
  let arr = byB.get(b);
  if (!arr) { arr = []; byB.set(b, arr); }
  let c = arr[q];
  if (!c) {
    const u = q / 64;
    c = arr[q] = `rgb(${Math.round(a[0] + (b[0] - a[0]) * u)},${Math.round(a[1] + (b[1] - a[1]) * u)},${Math.round(a[2] + (b[2] - a[2]) * u)})`;
  }
  return c;
};
/** Abgedunkelte Farbe (k = 0 … 1 Richtung Schwarz), stabiles Array (fuer den mix-Cache) */
const shadeCache = new Map<string, RGB>();
export const shade = (h: string, k: number): RGB => {
  const key = `${h}|${k}`;
  let c = shadeCache.get(key);
  if (!c) { const b = hex(h); c = [Math.round(b[0] * (1 - k)), Math.round(b[1] * (1 - k)), Math.round(b[2] * (1 - k))]; shadeCache.set(key, c); }
  return c;
};
export const hash = (k: number) => { let x = (k * 2654435761) >>> 0; x ^= x >>> 13; x = Math.imul(x, 1274126177) >>> 0; return (x >>> 0) / 4294967296; };
