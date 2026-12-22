import { useMemo } from "react";
import { levelFor, totals, type AvatarProgress, type RideRecord } from "@rideapp/core";
import { useLiveQuery } from "../useLive";
import { db } from "../db";

/** Fortschritt fuer freischaltbare Trikots und Gegenstaende: Level, Fahrten, km, Hm, neue Bestwerte. */
export function useAvatarProgress(rides: RideRecord[]): AvatarProgress {
  const prs = useLiveQuery<number>(() => db.achievements.where("key").startsWith("pr:").count(), [], 0);
  return useMemo(() => {
    const t = totals(rides);
    return { level: levelFor(t.drops).level, rides: t.rides, km: t.distanceKm, gainM: t.gainM, prs };
  }, [rides, prs]);
}
