import { liveQuery } from "dexie";
import { useEffect, useState } from "react";
import { db } from "./db";
import type { RideRecord, UserRoute } from "@rideapp/core";

/** Reaktive Dexie-Abfrage: aktualisiert sich, sobald sich die Tabellen aendern. */
export function useLiveQuery<T>(query: () => Promise<T>, deps: unknown[], initial: T): T {
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    const sub = liveQuery(query).subscribe({ next: setValue, error: (e) => console.error(e) });
    return () => sub.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return value;
}

/** Alle Fahrten, neueste zuerst. */
export const useRides = () => useLiveQuery<RideRecord[]>(() => db.rides.orderBy("startedAt").reverse().toArray(), [], []);

/** Eigene Strecken, zuletzt geaenderte zuerst. */
export const useUserRoutes = () => useLiveQuery<UserRoute[]>(() => db.routes.orderBy("updatedAt").reverse().toArray(), [], []);
