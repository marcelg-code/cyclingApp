import { WORKOUT_LIBRARY } from "./library";
import { VIRTUAL_ROUTES, advanceVirtual, routeAt, type VirtualRoute } from "./virtualRoutes";
import type { RiderSetup } from "./physics";
import { stepAt, stepPercentAt, workoutDuration, type Workout } from "./workout";

/** Deterministischer Zufallsgenerator (mulberry32), damit Demo-Daten reproduzierbar sind. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Grobe Geschwindigkeit in der Ebene aus der Leistung (km/h). */
export const speedFromPower = (watts: number) => (watts <= 0 ? 0 : 3.6 * Math.cbrt(watts / 0.24));

export interface DemoStreams { power: number[]; hr: number[]; cadence: number[]; speed: number[]; target: (number | null)[]; ele?: number[]; grade?: number[] }

export interface SimulateOpts { ftp: number; maxHr: number; restHr?: number; rand: () => number; durationSec?: number; fitness?: number }

/** Simuliert eine gefahrene Workout-Session inkl. HF-Verzoegerung, Drift und Rauschen. */
export function simulateWorkout(w: Workout, o: SimulateOpts): DemoStreams {
  const n = o.durationSec ?? (workoutDuration(w) || 3600);
  const rest = o.restHr ?? 55;
  const fitness = o.fitness ?? 1;
  const out: DemoStreams = { power: [], hr: [], cadence: [], speed: [], target: [] };
  let hr = rest + 25;
  let wander = 0;
  for (let t = 0; t < n; t++) {
    const pos = stepAt(w, t);
    const isFree = !pos;
    wander = wander * 0.98 + (o.rand() - 0.5) * 0.04; // langsam wandernde Abweichung im Free Ride
    const pct = pos ? stepPercentAt(pos.segment.step, pos.inStep) : 66 + wander * 100;
    const target = Math.round((pct / 100) * o.ftp);
    const noise = (o.rand() - 0.5) * 2 * Math.max(4, target * 0.04);
    const power = Math.max(0, Math.round(target * fitness + noise));
    // HF folgt der Leistung mit Zeitkonstante ~35 s plus Drift ueber die Zeit
    const rel = Math.min(1.4, power / o.ftp);
    const hrTarget = rest + (o.maxHr - rest) * (0.3 + 0.52 * rel) + (t / 3600) * 6;
    hr += (Math.min(o.maxHr, hrTarget) - hr) / 35;
    const cadTarget = pos?.segment.step.cadence ?? 88;
    out.power.push(power);
    out.hr.push(Math.round(hr + (o.rand() - 0.5) * 2));
    out.cadence.push(Math.max(0, Math.round(cadTarget + (o.rand() - 0.5) * 6)));
    out.speed.push(Math.round(speedFromPower(power) * 10) / 10);
    out.target.push(isFree ? null : target);
  }
  return out;
}

export interface DemoRide { startedAt: number; workout: Workout; ftp: number; streams: DemoStreams; route: { id: string; name: string } }

export interface DemoHistoryOpts { endDate: Date; days: number; ftpStart: number; ftpEnd: number; maxHr: number; seed?: number }

/** Wahrscheinlichkeiten fuer die Workout-Wahl, grob polarisiert (viel Grundlage, etwas Intensitaet). */
const PLAN: [string, number][] = [
  ["z2-60", 0.22], ["z2-90", 0.12], ["recovery-45", 0.12], ["free", 0.12], ["tempo-3x12", 0.1],
  ["ss-2x15", 0.12], ["thr-2x20", 0.07], ["vo2-5x3", 0.07], ["anaerobic-8x30", 0.04], ["ftp-20", 0.02],
];

function pick(rand: () => number): Workout {
  let r = rand();
  for (const [id, p] of PLAN) {
    if ((r -= p) <= 0) return WORKOUT_LIBRARY.find((w) => w.id === id)!;
  }
  return WORKOUT_LIBRARY[1]!;
}

/** Erzeugt eine Trainingshistorie ueber `days` Tage bis `endDate` (ca. 3–5 Fahrten pro Woche). */
export function generateDemoHistory(o: DemoHistoryOpts): DemoRide[] {
  const rand = seededRandom(o.seed ?? 42);
  const rides: DemoRide[] = [];
  const end = new Date(o.endDate.getFullYear(), o.endDate.getMonth(), o.endDate.getDate());
  for (let d = o.days; d >= 1; d--) {
    const day = new Date(end.getFullYear(), end.getMonth(), end.getDate() - d);
    const weekend = day.getDay() === 0 || day.getDay() === 6;
    if (rand() > (weekend ? 0.75 : 0.5)) continue;
    const progress = 1 - d / o.days;
    const ftp = Math.round(o.ftpStart + (o.ftpEnd - o.ftpStart) * progress);
    const workout = pick(rand);
    const durationSec = workout.steps.length ? undefined : Math.round((45 + rand() * 60) * 60);
    const hour = weekend ? 9 + Math.floor(rand() * 4) : 17 + Math.floor(rand() * 3);
    const startedAt = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, Math.floor(rand() * 60)).getTime();
    const streams = simulateWorkout(workout, { ftp, maxHr: o.maxHr, rand, durationSec, fitness: 0.97 + rand() * 0.06 });
    const route = VIRTUAL_ROUTES[Math.floor(rand() * VIRTUAL_ROUTES.length)]!;
    rideVirtual(streams, route);
    rides.push({ startedAt, workout, ftp, streams, route: { id: route.id, name: route.name } });
  }
  return rides;
}

const DEMO_RIDER: RiderSetup = { massKg: 85, cda: 0.32, crr: 0.0042, crrV: 0.00008, eta: 0.977, rotatingKg: 1.5, bearings: true };

/** Faehrt die Leistungsdaten auf einer virtuellen Strecke: Tempo, Hoehe und Steigung wie in der App. */
export function rideVirtual(s: DemoStreams, route: VirtualRoute, rider: RiderSetup = DEMO_RIDER): void {
  let st = { distM: 0, speedMs: 0 };
  s.ele = []; s.grade = [];
  for (let i = 0; i < s.power.length; i++) {
    st = advanceVirtual(st, s.power[i]!, 1, route, rider);
    s.speed[i] = Math.round(st.speedMs * 36) / 10;
    s.ele.push(Math.round(routeAt(route, route.profile.ele, st.distM) * 10) / 10);
    s.grade.push(Math.round(routeAt(route, route.profile.grade, st.distM) * 1000) / 10);
  }
}
