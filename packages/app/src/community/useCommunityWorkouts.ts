import { useEffect, useState } from "react";
import { communityWorkouts, type Workout } from "@rideapp/core";
import { desktopApi, isDesktop } from "../desktop/api";
import { COMMUNITY_EVENT } from "./sync";

/** Zuletzt geladene Trainings der Verbundenen (damit sie nach dem Start sofort da sind und eine gewaehlte Einheit erhalten bleibt) */
const CACHE_KEY = "rideapp.communityWorkouts.v1";
const REFRESH_MS = 30 * 60_000;

function cached(): Workout[] {
  try { return communityWorkouts(JSON.parse(localStorage.getItem(CACHE_KEY) ?? "[]")); } catch { return []; }
}

/**
 * Trainings gegenseitig verbundener Mitglieder (nur lesen: fahren oder als Vorlage anpassen). Geprueft wie eigene Trainings
 * (`communityWorkouts`), Autor als Anzeigename. Ohne Community/Desktop: leer.
 */
export function useCommunityWorkouts(): Workout[] {
  const [list, setList] = useState<Workout[]>(() => (isDesktop() ? cached() : []));
  useEffect(() => {
    if (!isDesktop()) return;
    let alive = true;
    const load = async () => {
      try {
        const st = await desktopApi.communityStatus();
        const raw = st.joined ? (await desktopApi.communityWorkouts()).connected : [];
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(raw)); } catch { /* egal */ }
        if (alive) setList(communityWorkouts(raw));
      } catch { /* offline: letzter Stand bleibt */ }
    };
    void load();
    const t = setInterval(() => void load(), REFRESH_MS);
    window.addEventListener(COMMUNITY_EVENT, load);
    return () => { alive = false; clearInterval(t); window.removeEventListener(COMMUNITY_EVENT, load); };
  }, []);
  return list;
}
