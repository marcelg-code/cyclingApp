/** Wegpunkte einer geplanten Tour: ordnen, einfuegen, Klick auf die Route zuordnen (rein, ohne IO). */

export type LatLon = [number, number];

/** Hoechstzahl der Wegpunkte (wie der Routenplaner im lokalen Dienst). */
export const MAX_PINS = 30;

/** Verschiebt den Punkt `from` an Position `to` (Liste: ↑/↓ oder Drag & Drop). Ungueltig → unveraendert. */
export function moveWaypoint<T>(pins: readonly T[], from: number, to: number): T[] {
  const n = pins.length;
  if (from === to || from < 0 || to < 0 || from >= n || to >= n) return [...pins];
  const out = [...pins];
  const [p] = out.splice(from, 1);
  out.splice(to, 0, p!);
  return out;
}

/** Fuegt `p` an Position `index` ein (begrenzt auf 0..n). Bei MAX_PINS bleibt die Liste gleich (selbes Objekt). */
export function insertWaypoint<T>(pins: T[], index: number, p: T): T[] {
  if (pins.length >= MAX_PINS) return pins;
  const i = Math.max(0, Math.min(pins.length, Math.round(index)));
  return [...pins.slice(0, i), p, ...pins.slice(i)];
}

/** Mittelpunkt zweier Punkte (fuer „Punkt dazwischen einfuegen“), auf 6 Nachkommastellen. */
export const midpoint = (a: LatLon, b: LatLon): LatLon => [r6((a[0] + b[0]) / 2), r6((a[1] + b[1]) / 2)];
const r6 = (v: number) => Math.round(v * 1e6) / 1e6;

/** Quadrat des Abstands (Plattkarte, fuer Vergleiche genuegt das). */
function d2(a: LatLon, b: LatLon): number {
  const k = Math.cos(((a[0] + b[0]) / 2) * (Math.PI / 180));
  const dx = (a[1] - b[1]) * k, dy = a[0] - b[0];
  return dx * dx + dy * dy;
}

/** Index des naechsten Trackpunkts ab `from` (bei Gleichstand der erste). */
function nearest(track: readonly LatLon[], p: LatLon, from = 0): number {
  let best = from, bd = Infinity;
  for (let i = from; i < track.length; i++) {
    const d = d2(track[i]!, p);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

/**
 * Wo wird ein Punkt eingefuegt, der auf die berechnete Route geklickt wurde?
 * Jeder Pin wird – vorwaerts laufend – seinem Trackpunkt zugeordnet; der Klick landet hinter allen Pins,
 * die auf der Route davor liegen. Nie vor dem Start, beim Rundkurs darf er hinter den letzten Pin (Rueckweg).
 */
export function insertIndexOnTrack(pins: readonly LatLon[], track: readonly LatLon[], p: LatLon, roundTrip = false): number {
  const n = pins.length;
  if (n < 2 || track.length < 2) return n;
  const idx: number[] = [];
  let from = 0;
  for (const q of pins) { from = nearest(track, q, from); idx.push(from); }
  const k = nearest(track, p);
  let count = 0;
  for (const i of idx) if (i <= k) count++;
  return Math.max(1, Math.min(roundTrip ? n : n - 1, count));
}
