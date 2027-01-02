import { powerZone, type PowerZone, type RideCategory } from "@rideapp/core";

/** Zonenfarben (Konvention grau-blau-gruen-gelb-orange-rot-lila), gegen die dunkle Oberflaeche validiert. Immer mit "Zx"-Label nutzen. */
export const ZONE_COLORS: Record<PowerZone, string> = {
  1: "#6f7787", 2: "#3da5ff", 3: "#33d17a", 4: "#f6d32d", 5: "#ff8519", 6: "#e5304a", 7: "#c45bff",
};
export const ZONE_NAMES: Record<PowerZone, string> = {
  1: "Erholung", 2: "Ausdauer", 3: "Tempo", 4: "Schwelle", 5: "VO2max", 6: "Anaerob", 7: "Sprint",
};
export const ZONES: PowerZone[] = [1, 2, 3, 4, 5, 6, 7];
export const HR_COLORS = ["#6f7787", "#3da5ff", "#33d17a", "#ff8519", "#e5304a"];
export const HR_ZONE_NAMES = ["Sehr leicht", "Leicht", "Moderat", "Hart", "Maximal"];

export const CATEGORY_COLORS: Record<RideCategory, string> = {
  recovery: ZONE_COLORS[1], endurance: ZONE_COLORS[2], tempo: ZONE_COLORS[3], sweetspot: "#a8d936",
  threshold: ZONE_COLORS[4], vo2max: ZONE_COLORS[5], anaerobic: ZONE_COLORS[6], ftptest: ZONE_COLORS[7], mixed: "#8d99b3",
};

/** Farben fuer Vergleichsserien (Fahrt A–D), feste Reihenfolge. */
export const SERIES_COLORS = ["#3da5ff", "#ff8519", "#c45bff", "#33d17a"];
/** Bis zu acht Fahrten im Vergleich: auf dunklem Grund auch bei Farbfehlsichtigkeit unterscheidbar (geprueft) */
export const COMPARE_COLORS = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#008300", "#9085e9", "#e66767"];

export const zoneOf = (watts: number, ftp: number) => powerZone(watts, ftp);
export const zoneColor = (watts: number, ftp: number) => ZONE_COLORS[powerZone(watts, ftp)];

export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const mm = String(m).padStart(2, "0"), ss = String(r).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** "31 h 12 min", "45 min" */
export function fmtHours(sec: number): string {
  const m = Math.round(sec / 60);
  const h = Math.floor(m / 60);
  return h > 0 ? `${h} h ${String(m % 60).padStart(2, "0")} min` : `${m} min`;
}

/** Kurze Dauer fuer Intervalle: "3 min", "30 s", "1:30 min" */
export function fmtDur(sec: number): string {
  if (sec < 60) return `${Math.round(sec)} s`;
  const m = Math.floor(sec / 60), s = Math.round(sec % 60);
  if (sec >= 3600) return fmtHours(sec);
  return s ? `${m}:${String(s).padStart(2, "0")} min` : `${m} min`;
}

/** Fensterlabel fuer Bestwerte: 5 s, 1 min, 20 min, 90 min */
export const windowLabel = (w: number) => (w < 60 ? `${w} s` : `${w / 60} min`);

// Intl.NumberFormat ist teuer anzulegen – je Nachkommastellen nur einmal (Tabellen formatieren hunderte Werte)
const nfCache = new Map<number, Intl.NumberFormat>();
const nf = (d: number) => {
  let f = nfCache.get(d);
  if (!f) { f = new Intl.NumberFormat("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d }); nfCache.set(d, f); }
  return f;
};
export const fmtNum = (v: number, d = 0) => nf(d).format(v);

export const fmtDate = (t: number) =>
  new Date(t).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" });
export const fmtDateTime = (t: number) =>
  new Date(t).toLocaleString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Vielfaches fuer Berge & Co.: unter 10 mit einer Nachkommastelle („2,4×“), darueber ganzzahlig („17×“). */
export const fmtTimes = (x: number) => `${fmtNum(x, x < 10 ? 1 : 0)}×`;
