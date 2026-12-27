import { isBuiltInRoute } from "./virtualRoutes";

/**
 * Gemeinsam fahren: schlanke Live-Werte fuer verbundene Community-Mitglieder (docs/LIVE-FAHREN-KONZEPT.md).
 * Bewusst grob gerundet und ohne Gesundheitsdaten: HF, Gewicht und GPS kommen hier gar nicht erst hinein.
 */
export type LiveMode = "workout" | "route" | "free";
export const LIVE_MODES: readonly LiveMode[] = ["workout", "route", "free"];

/** Was ein Fahrer alle {@link LIVE_WRITE_MS} sendet (~100 Byte). */
export interface LiveUpdate {
  km: number;
  kmh: number;
  /** Fahrzeit in s (auf 10 s gerundet) */
  sec: number;
  mode: LiveMode;
  paused: boolean;
  /** Workout bzw. Strecke (nur der Name; eigene Strecken nur als „Eigene Strecke“) */
  name?: string;
  /** Kennung der eingebauten Strecke – fuer „Mitfahren“ und die Position auf der Minikarte; eigene GPS-Strecken nie */
  route?: string;
  /** nur mit Freigabe „Leistung live zeigen“ */
  watts?: number;
}

export const LIVE_WRITE_MS = 15_000;
export const LIVE_READ_MS = 20_000;
/** Server verwirft Eintraege ohne Update nach dieser Zeit */
export const LIVE_TTL_MS = 60_000;
export const LIVE_EXTRAPOLATE_MAX_SEC = 30;
export const LIVE_NAME_MAX = 60;

const fin = (x: number) => (Number.isFinite(x) ? x : 0);

export interface LiveInput {
  distM: number; speedMs: number; elapsedSec: number; mode: LiveMode; paused: boolean; power3s: number;
  /** Name des Trainings (fehlt bei freier Fahrt) */
  workoutName?: string;
  routeId: string;
  routeName: string;
}

/** So erscheinen eigene Strecken bei anderen (Name und Verlauf koennen den Wohnort verraten) */
export const OWN_ROUTE_LABEL = "Eigene Strecke";

/** Schnappschuss fuers Netz: gerundet, begrenzt, Watt nur mit Freigabe, eigene Strecken anonym. */
export function liveSnapshot(i: LiveInput, o: { watts: boolean }): LiveUpdate {
  const builtIn = isBuiltInRoute(i.routeId);
  const where = builtIn ? i.routeName : OWN_ROUTE_LABEL;
  const raw = i.workoutName ? `${i.workoutName} · ${where}` : where;
  const name = raw.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, LIVE_NAME_MAX);
  return {
    km: Math.round(Math.max(0, fin(i.distM)) / 100) / 10,
    kmh: i.paused ? 0 : Math.min(150, Math.round(Math.max(0, fin(i.speedMs)) * 3.6)),
    sec: Math.floor(Math.max(0, fin(i.elapsedSec)) / 10) * 10,
    mode: i.mode,
    paused: i.paused,
    ...(name ? { name } : {}),
    ...(builtIn ? { route: i.routeId } : {}),
    ...(o.watts ? { watts: Math.min(2500, Math.round(Math.max(0, fin(i.power3s)) / 5) * 5) } : {}),
  };
}

/** Distanz eines Mitfahrers jetzt: letzter Wert + Tempo × verstrichene Zeit (max. 30 s, nicht in der Pause). */
export function liveKm(r: { km: number; kmh: number; paused: boolean; ageSec: number }, sinceFetchSec: number): number {
  if (r.paused) return r.km;
  const dt = Math.min(LIVE_EXTRAPOLATE_MAX_SEC, Math.max(0, r.ageSec + sinceFetchSec));
  return r.km + (r.kmh / 3600) * dt;
}

/** Position eines Mitfahrers auf der Runde (m): fortgeschriebene Distanz modulo Streckenlaenge */
export function livePosM(r: { km: number; kmh: number; paused: boolean; ageSec: number }, sinceFetchSec: number, lengthM: number): number {
  if (!(lengthM > 0)) return 0;
  const d = liveKm(r, sinceFetchSec) * 1000;
  return ((d % lengthM) + lengthM) % lengthM;
}

/** Mitfahrer auf derselben eingebauten Strecke – nur solche mit Werten (vor der eigenen Fahrt gibt es keine Position) */
export function ridersOnRoute<T extends { route?: string; km?: number }>(riders: readonly T[], routeId: string): T[] {
  return riders.filter((r) => r.route === routeId && typeof r.km === "number");
}

/** „0:52 h“ bzw. „12 min“ */
export function fmtLiveDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")} h`;
}
