import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildProfile, fillPrivateEnds, matchSurfaces, surfaceQueryLine, surfaceShares, weatherDays, weatherForWindow,
  type SurfaceClass, type TrackPoint, type WeatherHour, type WindowWeather,
} from "@rideapp/core";
import { desktopApi, isDesktop } from "../desktop/api";

/** Raster der Untergrund-Zuordnung – gleich dem Standard-Raster von buildProfile/simulateRoute/estimateRidePower. */
export const SURFACE_STEP = 10;

export type LoadState = "off" | "idle" | "loading" | "ok" | "error";

export interface SurfaceData {
  status: LoadState;
  cls: SurfaceClass[] | null;
  shares: Record<SurfaceClass, number> | null;
  distanceM: number;
  error: string | null;
}

/**
 * Untergrund automatisch aus OpenStreetMap: vereinfachte Linie ohne Start/Ziel (500 m) → lokaler Dienst → Overpass.
 * Nur in der Desktop-App; `delayMs` entprellt (Tourplaner).
 */
export function useSurface(points: TrackPoint[] | null, delayMs = 0): SurfaceData {
  const desktop = isDesktop();
  const prof = useMemo(() => { try { return points && points.length >= 2 ? buildProfile(points, SURFACE_STEP) : null; } catch { return null; } }, [points]);
  const [st, setSt] = useState<Omit<SurfaceData, "distanceM">>({ status: desktop ? "idle" : "off", cls: null, shares: null, error: null });
  const req = useRef(0);
  useEffect(() => {
    const id = ++req.current;
    if (!desktop || !points || !prof) { setSt({ status: desktop ? "idle" : "off", cls: null, shares: null, error: null }); return; }
    const line = surfaceQueryLine(points);
    if (line.length < 2) { setSt({ status: "error", cls: null, shares: null, error: "Strecke zu kurz für die Untergrund-Auswertung (Start und Ziel bleiben privat)." }); return; }
    setSt((s) => ({ ...s, status: "loading", error: null }));
    const t = setTimeout(() => {
      void desktopApi.outdoorSurface(line).then(({ ways }) => {
        if (id !== req.current) return;
        const cls = fillPrivateEnds(matchSurfaces(prof.lat, prof.lon, ways), prof.dist);
        setSt({ status: "ok", cls, shares: surfaceShares(cls, prof.dist), error: null });
      }).catch((e) => { if (id === req.current) setSt({ status: "error", cls: null, shares: null, error: (e as Error).message }); });
    }, delayMs);
    return () => clearTimeout(t);
  }, [points, prof, desktop, delayMs]);
  return { ...st, distanceM: prof?.totalDist ?? 0 };
}

export interface WeatherData {
  status: LoadState;
  source: "forecast" | "archive" | null;
  window: WindowWeather | null;
  error: string | null;
}

/** Wetter (Open-Meteo) am Ort der Strecke fuer Start + Dauer. `enabled` = false → nichts laden. */
export function useWeather(o: { lat: number; lon: number; startMs: number | null; durationS: number; enabled: boolean; windFactor: number }): WeatherData {
  const desktop = isDesktop();
  const [st, setSt] = useState<{ status: LoadState; source: WeatherData["source"]; hours: WeatherHour[]; error: string | null }>({ status: desktop ? "idle" : "off", source: null, hours: [], error: null });
  const days = o.startMs !== null && Number.isFinite(o.startMs) ? weatherDays(o.startMs, o.durationS) : null;
  const lat = Math.round(o.lat * 100) / 100, lon = Math.round(o.lon * 100) / 100;
  const key = days && o.enabled && desktop && Number.isFinite(lat) && Number.isFinite(lon) ? `${lat}|${lon}|${days.start}|${days.end}` : null;
  const req = useRef(0);
  useEffect(() => {
    const id = ++req.current;
    if (!key || !days) { setSt((s) => ({ ...s, status: desktop ? "idle" : "off", error: null })); return; }
    setSt((s) => ({ ...s, status: "loading", error: null }));
    const t = setTimeout(() => {
      void desktopApi.outdoorWeather({ lat, lon, start: days.start, end: days.end }).then((r) => {
        if (id === req.current) setSt({ status: "ok", source: r.source, hours: r.hours, error: null });
      }).catch((e) => { if (id === req.current) setSt({ status: "error", source: null, hours: [], error: (e as Error).message }); });
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const window = useMemo(
    () => (st.status === "ok" && o.startMs !== null ? weatherForWindow(st.hours, o.startMs, o.durationS, o.windFactor) : null),
    [st.status, st.hours, o.startMs, o.durationS, o.windFactor],
  );
  return { status: st.status, source: st.source, window, error: st.status === "ok" && !window ? "Keine Wetterdaten für diese Uhrzeit" : st.error };
}
