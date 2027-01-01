import { WORKOUT_LIBRARY, activeWeeklyGoal, isValidPlan, planWeekTarget, sanitizeWorkouts, type ActiveGoal, type PlanWeekTarget, type RideRecord, type UserProfile } from "@rideapp/core";

/**
 * Ein roter Faden: Laeuft ein Trainingsplan, kommen Wochenziel und Challenges aus dem Plan (auch in Entlastungswochen);
 * das eigene Wochenziel ruht so lange. Ueberall dieselbe Rechnung: Home, Bilanz nach der Fahrt, Track Record, Erfolge, Handy.
 */
export function weekTarget(profile: UserProfile, rides: RideRecord[], at = Date.now()): PlanWeekTarget | null {
  if (!isValidPlan(profile.plan)) return null;
  const own = sanitizeWorkouts(profile.customWorkouts);
  return planWeekTarget(profile.plan, rides.filter((r) => r.startedAt <= at), own.length ? [...WORKOUT_LIBRARY, ...own] : WORKOUT_LIBRARY, at);
}
/** Gueltiges Wochenziel samt Herkunft und Vorgabe des Plans */
export function weekGoal(profile: UserProfile, rides: RideRecord[], at = Date.now()): ActiveGoal & { target: PlanWeekTarget | null } {
  const target = weekTarget(profile, rides, at);
  return { ...activeWeeklyGoal(profile.weeklyGoal, target), target };
}
/** Aendert sich, sobald der Plan Ziele der Woche aendert (Start, Anpassung, Pause, Verschieben) */
export const planSignature = (p: UserProfile["plan"]): string => (p ? JSON.stringify([p.id, p.startDate, p.evaluated, p.shift, p.pauses ?? [], p.moves?.length ?? 0]) : "");
