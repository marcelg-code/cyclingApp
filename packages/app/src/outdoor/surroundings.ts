import { useEffect, useMemo, useSyncExternalStore } from "react";
import {
  PRIVACY_TRIM_M, buildSurroundings, demoOsmFeatures, placeSurroundings, routePoints, surroundingsInfo, surroundingsQueryLine, trackSig,
  type PlacedSurroundings, type RouteSurroundings, type UserRoute, type VirtualRoute,
} from "@rideapp/core";
import { db } from "../db";
import { desktopApi, isDesktop } from "../desktop/api";
import { useLiveQuery } from "../useLive";

/**
 * Echte Umgebung eigener Strecken: Der lokale Dienst holt OpenStreetMap-Objekte entlang der Strecke (ohne Start/Ziel, je 500 m),
 * core rechnet sie in Strecken-Koordinaten um, gespeichert wird lokal (Dexie `surroundings`). Nichts davon verlaesst den Rechner.
 */

type LoadState = { busy: boolean; error?: string };
const states = new Map<string, LoadState>();
const listeners = new Set<() => void>();
const running = new Map<string, Promise<void>>();
const setState = (id: string, s: LoadState | null) => {
  if (s) states.set(id, s); else states.delete(id);
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** Ladezustand einer Strecke (fuer „Meine Strecken“) */
export function useSurroundingsState(routeId: string): LoadState | null {
  return useSyncExternalStore(subscribe, () => states.get(routeId) ?? null, () => null);
}

/** Ergebnis speichern – nur, wenn die Strecke noch existiert und dieselbe Spur hat */
export async function saveSurroundings(r: Pick<UserRoute, "id" | "track">, s: RouteSurroundings): Promise<boolean> {
  return db.transaction("rw", db.routes, db.surroundings, async () => {
    const cur = await db.routes.get(r.id);
    if (!cur || trackSig(cur.track) !== s.trackSig) return false;
    await db.surroundings.put(s);
    await db.routes.update(r.id, { surroundings: surroundingsInfo(s) });
    return true;
  });
}

/** Umgebung laden (lokaler Dienst → Overpass) und speichern. Mehrfachaufrufe je Strecke laufen nur einmal. */
export function loadSurroundings(r: UserRoute): Promise<void> {
  const prev = running.get(r.id);
  if (prev) return prev;
  // ohne echte GPS-Spur (Kurven nachgebildet) gibt es keine echte Umgebung
  if (r.synthetic) return Promise.reject(new Error("Für diese Strecke gibt es keine GPS-Spur – keine echte Umgebung möglich"));
  const job = (async () => {
    setState(r.id, { busy: true });
    try {
      const line = surroundingsQueryLine(routePoints(r));
      // sehr kurze Strecken: alles liegt im privaten Bereich um Start/Ziel – nichts abfragen
      const features = line.length >= 2 ? (await desktopApi.outdoorSurroundings(line)).features : [];
      // Umrechnen dauert bei langen Strecken einen Moment: erst das Bild weiterlaufen lassen
      await new Promise((res) => setTimeout(res, 0));
      await saveSurroundings(r, buildSurroundings(r.id, r.track, features, Date.now(), PRIVACY_TRIM_M));
      setState(r.id, null);
    } catch (e) {
      setState(r.id, { busy: false, error: (e as Error).message || "Umgebung konnte nicht geladen werden" });
      throw e;
    } finally { running.delete(r.id); }
  })();
  running.set(r.id, job);
  return job;
}

/** Umgebung fehlt oder ist aelter (ohne Orte/Ortsschilder) → neu laden */
export const needsSurroundings = (r: Pick<UserRoute, "surroundings" | "synthetic">) => !r.synthetic && (!r.surroundings || r.surroundings.towns === undefined);

/** Neue Strecken (und aeltere Daten ohne Orte): Umgebung im Hintergrund laden (nur mit lokalem Dienst; Fehler zeigt „Meine Strecken“) */
export function autoLoadSurroundings(r: UserRoute) {
  if (!isDesktop() || !needsSurroundings(r) || states.get(r.id)?.error) return;
  void loadSurroundings(r).catch(() => {});
}

/** Erfundene Umgebung (Dorf, Kirche, Bach, Windraeder …) – nur fuer Doku-Bilder und Tests, keine echten Orte */
export async function installDemoSurroundings(routeId: string): Promise<boolean> {
  const r = await db.routes.get(routeId);
  if (!r) return false;
  return saveSurroundings(r, buildSurroundings(r.id, r.track, demoOsmFeatures(r.track)));
}

/** Umgebung fuer die gefahrene Strecke, auf die virtuelle Runde gelegt (null = keine/andere Spur) */
export function usePlacedSurroundings(route: VirtualRoute): PlacedSurroundings | null {
  const id = route.id.startsWith("user:") ? route.id.slice(5) : null;
  const rec = useLiveQuery<RouteSurroundings | null>(async () => {
    if (!id) return null;
    const [r, s] = await Promise.all([db.routes.get(id), db.surroundings.get(id)]);
    return r && s && s.trackSig === trackSig(r.track) ? s : null;
  }, [id], null);
  // gewaehlte Strecke ohne (aktuelle) Umgebung: im Hintergrund nachladen – die Welt aktualisiert sich von selbst
  useEffect(() => {
    if (!id || !isDesktop()) return;
    void db.routes.get(id).then((r) => { if (r) autoLoadSurroundings(r); }).catch(() => {});
  }, [id]);
  return useMemo(() => (rec && rec.routeId === id ? placeSurroundings(route, rec) : null), [rec, route, id]);
}
