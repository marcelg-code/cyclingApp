/**
 * Reine Hilfen der Web-Ansicht (ohne DOM, per Unit-Test geprueft): Navigation, Wischgesten, Fahrten je Tag.
 */

export type View = "home" | "me" | "feed" | "week" | "members";
/** Eine Seite der Web-Ansicht – liegt im Browser-Verlauf (history.state), damit Zurueck-Taste/-Geste funktionieren */
export interface Route { view: View; detail: { publicId: string; clientId: string } | null; info?: string | null }
export interface NavState { r: Route; depth: number; y?: number }

/**
 * Kopplungscode aus der Adresse: `#qr=…` (gescannter QR-Code) meldet sofort an, `#code=…` (verschickter Link) fuellt nur vor.
 * Er steht hinter dem #, damit ihn der Browser nie an den Server sendet (kein Eintrag in Zugriffsprotokollen).
 */
export function pairingFromHash(hash: string): { code: string; auto: boolean } | null {
  const m = /^#(qr|code)=([0-9A-Za-z]{4}-?[0-9A-Za-z]{4})$/.exec(hash);
  return m ? { code: m[2]!.toUpperCase(), auto: m[1] === "qr" } : null;
}

/** Start: Home (Dashboard); „Ich“ = deine Fahrten */
export const HOME: Route = { view: "home", detail: null };
const infoKey = (i: string | null | undefined) => (i === undefined ? "§zu" : i === null ? "§offen" : i);
export const isRoot =(r: Route) => !r.detail && r.info === undefined;
export const sameRoute = (a: Route, b: Route) =>
  a.view === b.view && infoKey(a.info) === infoKey(b.info) &&a.detail?.publicId === b.detail?.publicId && a.detail?.clientId === b.detail?.clientId;

/** Eine Ebene hoeher: Wissen/Details schliessen, sonst zurueck zum Start (Home); null = schon ganz oben */
export function parentRoute(r: Route): Route | null {
  if (r.info !== undefined) return { view: r.view, detail: r.detail };
  if (r.detail) return { view: r.view, detail: null };
  if (r.view !== HOME.view) return HOME;
  return null;
}
/** Zurueck moeglich (Wischen, Esc)? Auf dem Start-Bereich nicht – dort verlaesst der Browser die Seite selbst. */
export const canGoBack = (r: Route) => parentRoute(r) !== null;

/** Wie ein Reiter-Wechsel in den Verlauf kommt: vom Start aus neu (Zurueck fuehrt zum Start), sonst ersetzen (der Verlauf waechst nicht) */
export function tabMode(from: Route, to: View): "push" | "replace" | "root" | "top" {
  if (isRoot(from) && from.view === to) return "top";
  if (to === HOME.view) return "root";
  return isRoot(from) && from.view === HOME.view ? "push" : "replace";
}

/** Prueft einen Verlaufs-Eintrag (kommt aus dem Browser, kann alt oder fremd sein) */
export function readNav(x: unknown): NavState | null {
  const s = x as NavState | null;
  const views: View[] = ["home", "me", "feed", "week", "members"];
  if (!s || typeof s !== "object" || !s.r || !views.includes(s.r.view) || typeof s.depth !== "number" || s.depth < 0) return null;
  const d = s.r.detail;
  if (d !== null && (typeof d !== "object" || typeof d.publicId !== "string" || typeof d.clientId !== "string")) return null;
  if (s.r.info !== undefined && s.r.info !== null && typeof s.r.info !== "string") return null;
  return { r: { view: s.r.view, detail: d ? { publicId: d.publicId, clientId: d.clientId } : null, ...(s.r.info !== undefined ? { info: s.r.info } : {}) },
    depth: Math.floor(s.depth), ...(typeof s.y === "number" && s.y >= 0 ? { y: s.y } : {}) };
}

// ---------- Wischgeste ----------
/** Ab dieser Bewegung (px) ist die Richtung entschieden */
export const AXIS_LOCK_PX = 10;
/** So weit (px) oder so schnell (px/ms) muss gewischt werden, damit es zurueck geht */
export const SWIPE_BACK_PX = 80;
export const SWIPE_BACK_SPEED = 0.5;

/** Richtung der Geste festlegen: waagrecht nur bei klar waagrechter Bewegung (sonst scrollt die Seite) */
export function lockAxis(dx: number, dy: number): "x" | "y" | null {
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (Math.max(ax, ay) < AXIS_LOCK_PX) return null;
  return ax > ay * 1.4 ? "x" : "y";
}
/** Waagrechtes Wischen in beide Richtungen fuehrt zurueck, wenn weit oder schnell genug */
export function swipeCommits(dx: number, ms: number): boolean {
  const ax = Math.abs(dx);
  return ax >= SWIPE_BACK_PX || (ax >= 40 && ax / Math.max(1, ms) >= SWIPE_BACK_SPEED);
}
/** Seite folgt dem Finger, gebremst und begrenzt */
export const swipeOffset = (dx: number, width: number) => Math.sign(dx) * Math.min(width * 0.6, Math.abs(dx) * 0.85);

// ---------- Fahrten je Tag ----------
/** lokales Datum JJJJ-MM-TT eines Zeitpunkts (wie die Tage der Statistik) */
export function localDay(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
/** Fahrten nach Tag gruppiert, je Tag nach Startzeit sortiert */
export function ridesByDay<T extends { startedAt: number }>(rides: T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rides) {
    const k = localDay(r.startedAt);
    const list = m.get(k);
    if (list) list.push(r); else m.set(k, [r]);
  }
  for (const list of m.values()) list.sort((a, b) => a.startedAt - b.startedAt);
  return m;
}

/** Bester Wert ab Datum (JJJJ-MM-TT) aus den Kandidaten – so bleibt „90 Tage“ richtig, auch wenn RideApp am Rechner laenger nicht lief. */
export function bestSince<T extends { w: number; d: string }>(list: readonly T[], from: string): T | null {
  return list.reduce<T | null>((best, x) => (x.d >= from && (!best || x.w > best.w) ? x : best), null);
}
