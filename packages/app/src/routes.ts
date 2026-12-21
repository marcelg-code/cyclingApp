import { useMemo } from "react";
import { VIRTUAL_ROUTES, virtualFromUserRoute, type UserRoute, type VirtualRoute } from "@rideapp/core";

/** Virtuelle Welten eigener Strecken – je Strecke einmal gebaut (Cache nach Aenderungszeit). */
const cache = new Map<string, { at: number; v: VirtualRoute }>();
function virtualOf(r: UserRoute): VirtualRoute | null {
  const c = cache.get(r.id);
  if (c && c.at === r.updatedAt) return c.v;
  try {
    const v = virtualFromUserRoute(r);
    cache.set(r.id, { at: r.updatedAt, v });
    return v;
  } catch { return null; }
}

/** Eingebaute Strecken + eigene Strecken (id "user:<id>"). */
export function useAllRoutes(userRoutes: UserRoute[]) {
  return useMemo(() => {
    const mine = userRoutes.map(virtualOf).filter((v): v is VirtualRoute => !!v);
    return { builtIn: VIRTUAL_ROUTES, mine, all: [...VIRTUAL_ROUTES, ...mine] };
  }, [userRoutes]);
}
