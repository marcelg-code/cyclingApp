import { powerZone, type PowerZone } from "@rideapp/core";

export const ZONE_COLORS: Record<PowerZone, string> = {
  1: "#8c97ad", 2: "#3da5ff", 3: "#33d17a", 4: "#f6d32d", 5: "#ff9f1a", 6: "#ff4d4f", 7: "#c45bff",
};
export const ZONE_NAMES: Record<PowerZone, string> = {
  1: "Erholung", 2: "Ausdauer", 3: "Tempo", 4: "Schwelle", 5: "VO2max", 6: "Anaerob", 7: "Sprint",
};
export const HR_COLORS = ["#8c97ad", "#3da5ff", "#33d17a", "#ff9f1a", "#ff4d4f"];

export const zoneOf = (watts: number, ftp: number) => powerZone(watts, ftp);
export const zoneColor = (watts: number, ftp: number) => ZONE_COLORS[powerZone(watts, ftp)];

export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const mm = String(m).padStart(2, "0"), ss = String(r).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
