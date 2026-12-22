import { adaptPlan, currentFtp, isValidPlan, type RideRecord, type TrainingPlan, type UserProfile, type Workout } from "@rideapp/core";

/** Angepasster Plan oder null, wenn sich nichts aendert (separat geladen – nicht im Start-Bundle). */
export function syncPlan(p: UserProfile, rides: RideRecord[], workouts: Workout[]): TrainingPlan | null {
  if (!isValidPlan(p.plan)) return null;
  const next = adaptPlan(p.plan, rides, workouts, currentFtp(p));
  return next === p.plan ? null : next;
}
