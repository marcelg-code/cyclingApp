import { CUSTOM_LIMITS, type UserProfile, type Workout } from "@rideapp/core";

/** Hoechstens so viele uebernommene geplante Einheiten (my-plan-…) behalten, aelteste zuerst entfernen */
export const MAX_PLANNED_KEPT = 30;

/**
 * Eigenes Workout einfuegen oder ersetzen (gleiche ID). Geplante Einheiten aus intervals.icu/TrainingPeaks
 * (`my-plan-…`) werden begrenzt, damit die Liste nicht volllaeuft; selbst gebaute/importierte bleiben.
 */
export function upsertCustomWorkout(profile: UserProfile, w: Workout): UserProfile {
  let list = (profile.customWorkouts ?? []).filter((x) => x.id !== w.id);
  list = [...list, w];
  const planned = list.filter((x) => x.id.startsWith("my-plan-"));
  if (planned.length > MAX_PLANNED_KEPT) {
    const drop = new Set(planned.slice(0, planned.length - MAX_PLANNED_KEPT).map((x) => x.id));
    list = list.filter((x) => !drop.has(x.id));
  }
  if (list.length > CUSTOM_LIMITS.maxWorkouts) list = list.slice(list.length - CUSTOM_LIMITS.maxWorkouts);
  return { ...profile, customWorkouts: list };
}

/** Lokales Datum YYYY-MM-DD */
export const localIsoDay = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
