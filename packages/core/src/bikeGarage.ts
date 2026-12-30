import { DRIVETRAINS, POSITIONS, TYRES, WHEELSETS, bikePerformance, bikeSetup, type Bike, type BikePerformance } from "./bike";
import { wheelPowerSetup } from "./physics";
import { lapTimeEstimate, type VirtualRoute } from "./virtualRoutes";
import type { RideRecord } from "./aggregate";

/**
 * Garage: Spielwerte, Upgrade-Tipps, Duell auf einer Strecke, Kilometerzaehler und Wartung je Rad.
 * Alles aus dem Fahrmodell abgeleitet (bike.ts / physics.ts), keine erfundenen Werte.
 */

// ---------- Spielwerte 0–100 ----------

export type StatId = "aero" | "climb" | "rolling" | "accel";
export const STAT_LABELS: Record<StatId, { label: string; hint: string }> = {
  aero: { label: "Aero", hint: "Luftwiderstandsfläche CdA – der größte Hebel in der Ebene" },
  climb: { label: "Klettern", hint: "Tempo bei 7 % und 250 W – Gewicht zählt" },
  rolling: { label: "Rollen", hint: "Rollwiderstand der Reifen (Crr)" },
  accel: { label: "Antritt", hint: "0 → 30 km/h mit 400 W – Gewicht und drehende Masse" },
};

/** Wertebereiche: vom schwersten Stadtrad mit Stollenreifen bis zum leichtesten Zeitfahr-Setup (geeicht an bikePerformance). */
const RANGE: Record<StatId, [worst: number, best: number]> = {
  aero: [0.43, 0.21],
  climb: [11.3, 14.4],
  rolling: [0.0095, 0.0032],
  accel: [13.5, 8.5],
};

const scale = (v: number, [w, b]: [number, number]) => Math.round(Math.max(0, Math.min(100, ((v - w) / (b - w)) * 100)));

export interface BikeStats { aero: number; climb: number; rolling: number; accel: number; /** Mittel der vier Werte */ overall: number }

export function bikeStats(bike: Bike, riderKg: number): BikeStats {
  const setup = bikeSetup(bike, riderKg);
  const p = bikePerformance(setup);
  const s = {
    aero: scale(setup.cda, RANGE.aero),
    climb: scale(p.climb7, RANGE.climb),
    rolling: scale(setup.crr, RANGE.rolling),
    accel: scale(p.accel0to30, RANGE.accel),
  };
  return { ...s, overall: Math.round((s.aero + s.climb + s.rolling + s.accel) / 4) };
}

// ---------- Upgrade-Tipps ----------

export interface Upgrade {
  /** Teil, das sich aendert */
  part: "wheels" | "tyres" | "position" | "drivetrain" | "weight";
  /** Aenderung am Rad (zum direkten Uebernehmen) */
  patch: Partial<Bike>;
  label: string;
  /** km/h mehr in der Ebene bei 200 W */
  flatGain: number;
  /** km/h mehr bei 7 % und 250 W */
  climbGain: number;
  /** Nur draussen wirksam (Kette: auf dem Trainer misst der KICKR hinter der Kette) */
  outdoorOnly?: boolean;
}

/**
 * Einzelne Aenderungen mit dem groessten Nutzen (Ebene oder Berg), bestes zuerst. Nur echte Verbesserungen
 * (≥ 0,1 km/h); Sitzposition nur eine Stufe sportlicher, damit die Tipps fahrbar bleiben.
 */
export function upgradeSuggestions(bike: Bike, riderKg: number, max = 4): Upgrade[] {
  const base = bikePerformance(bikeSetup(bike, riderKg));
  const out: Upgrade[] = [];
  const consider = (part: Upgrade["part"], patch: Partial<Bike>, label: string, outdoorOnly = false) => {
    const p: BikePerformance = bikePerformance(bikeSetup({ ...bike, ...patch }, riderKg));
    const flatGain = p.flat200 - base.flat200, climbGain = p.climb7 - base.climb7;
    if (flatGain >= 0.1 || climbGain >= 0.1) out.push({ part, patch, label, flatGain, climbGain, ...(outdoorOnly ? { outdoorOnly } : {}) });
  };
  if (bike.cdaOverride === undefined) {
    for (const [k, w] of Object.entries(WHEELSETS)) if (k !== bike.wheels) consider("wheels", { wheels: k as Bike["wheels"] }, `Laufräder: ${w.label}`);
    const order = Object.keys(POSITIONS) as Bike["position"][];
    const next = order[order.indexOf(bike.position) + 1];
    if (next) consider("position", { position: next }, `Sitzposition: ${POSITIONS[next].label}`);
  }
  if (bike.crrOverride === undefined) for (const [k, t] of Object.entries(TYRES)) if (k !== bike.tyres) consider("tyres", { tyres: k as Bike["tyres"] }, `Reifen: ${t.label}`);
  if (bike.drivetrain !== "clean") consider("drivetrain", { drivetrain: "clean" }, `Antrieb: ${DRIVETRAINS.clean.label}`, true);
  if (bike.weightKg > 6.8) {
    const w = Math.max(6.8, Math.round((bike.weightKg - 1) * 10) / 10);
    consider("weight", { weightKg: w }, `${String(Math.round((bike.weightKg - w) * 10) / 10).replace(".", ",")} kg leichter`);
  }
  // Auf dem Trainer wirkt die Kette nicht: diese Tipps ans Ende
  const score = (u: Upgrade) => Math.max(u.flatGain, u.climbGain * 2) - (u.outdoorOnly ? 10 : 0);
  // je Teil nur der beste Vorschlag
  const best = new Map<Upgrade["part"], Upgrade>();
  for (const u of out) { const b = best.get(u.part); if (!b || score(u) > score(b)) best.set(u.part, u); }
  return [...best.values()].sort((a, b) => score(b) - score(a)).slice(0, max);
}

// ---------- Duell ----------

export interface DuelResult {
  /** Rundenzeit in s je Rad */
  timeA: number;
  timeB: number;
  /** Vorsprung des schnelleren Rads in s und in Metern im Ziel */
  gapSec: number;
  gapM: number;
  winner: "a" | "b" | "tie";
}

/**
 * Zwei Raeder auf derselben Strecke mit gleicher Leistung (Trainerleistung, η = 1 wie in der virtuellen Welt).
 * Vorsprung in Metern = Rueckstand des Langsameren bei der Zielzeit des Schnelleren (Durchschnittstempo).
 */
export function bikeDuel(a: Bike, b: Bike, route: VirtualRoute, watts: number, riderKg: number): DuelResult {
  const timeA = lapTimeEstimate(route, watts, wheelPowerSetup(bikeSetup(a, riderKg)));
  const timeB = lapTimeEstimate(route, watts, wheelPowerSetup(bikeSetup(b, riderKg)));
  const gapSec = Math.abs(timeA - timeB);
  const slow = Math.max(timeA, timeB);
  const gapM = slow > 0 ? (route.lengthM / slow) * gapSec : 0;
  return { timeA, timeB, gapSec, gapM, winner: gapSec < 1 ? "tie" : timeA < timeB ? "a" : "b" };
}

// ---------- Kilometerzaehler ----------

export interface BikeOdometer {
  km: number;
  hours: number;
  rides: number;
  /** Startzeit der letzten Fahrt (ms) */
  lastRideAt?: number;
  /** groesste Distanz einer Fahrt (km) */
  longestKm: number;
}

/** Fahrten eines Rads (nur gespeicherte Rad-Zuordnung, keine Demo-Fahrten) plus Kilometerstand bei Uebernahme. */
export function bikeOdometer(bike: Pick<Bike, "id" | "startKm">, rides: readonly RideRecord[]): BikeOdometer {
  let km = 0, sec = 0, n = 0, last: number | undefined, longest = 0;
  for (const r of rides) {
    if (r.bike?.id !== bike.id || r.source === "demo") continue;
    km += r.summary.distanceKm; sec += r.summary.durationSec; n++;
    longest = Math.max(longest, r.summary.distanceKm);
    if (last === undefined || r.startedAt > last) last = r.startedAt;
  }
  return { km: km + Math.max(0, bike.startKm ?? 0), hours: sec / 3600, rides: n, longestKm: longest, ...(last !== undefined ? { lastRideAt: last } : {}) };
}

// ---------- Wartung ----------

export type ServiceId = "chainLube" | "chain" | "cassette" | "sweat";
/**
 * Wartungsintervalle fuers Indoor-Training (Direktantrieb wie KICKR Core: kein Hinterreifen-Verschleiss).
 * Kette oelen ~300 km, Kette ~3000 km (Verschleisslehre 0,5 %), Kassette ~ jede dritte Kette;
 * Schweiss greift Steuersatz, Schrauben und Lenkerband an → nach Fahrstunden abwischen/pruefen.
 */
export const SERVICE_ITEMS: Record<ServiceId, { label: string; icon: string; every: number; unit: "km" | "h"; tip: string }> = {
  chainLube: { label: "Kette reinigen & ölen", icon: "🛢️", every: 300, unit: "km", tip: "Saubere Kette läuft leiser und hält länger." },
  sweat: { label: "Schweiß abwischen, Schrauben prüfen", icon: "💧", every: 15, unit: "h", tip: "Schweiß ist salzig: Steuersatz, Vorbau und Lenkerband leiden indoor am meisten." },
  chain: { label: "Kette messen / tauschen", icon: "⛓️", every: 3000, unit: "km", tip: "Ab 0,5 % Längung tauschen – sonst verschleißt die Kassette mit." },
  cassette: { label: "Kassette prüfen", icon: "⚙️", every: 9000, unit: "km", tip: "Etwa jede dritte Kette; springt die neue Kette, ist die Kassette dran." },
};
export const SERVICE_ORDER: ServiceId[] = ["chainLube", "sweat", "chain", "cassette"];

export type ServiceState = "ok" | "soon" | "due";
export interface ServiceStatus { id: ServiceId; used: number; every: number; unit: "km" | "h"; /** 0..1+ */ share: number; left: number; state: ServiceState }

/** Stand je Wartungspunkt: seit dem letzten „Erledigt“ (gespeichert als Zaehlerstand km/h) gefahren. Ab 80 % „bald“, ab 100 % „fällig“. */
export function serviceStatus(bike: Pick<Bike, "service">, odo: Pick<BikeOdometer, "km" | "hours">): ServiceStatus[] {
  return SERVICE_ORDER.map((id) => {
    const it = SERVICE_ITEMS[id];
    const now = it.unit === "km" ? odo.km : odo.hours;
    const at = Math.min(now, Math.max(0, bike.service?.[id] ?? 0));
    const used = now - at;
    const share = used / it.every;
    return { id, used, every: it.every, unit: it.unit, share, left: Math.max(0, it.every - used), state: share >= 1 ? "due" : share >= 0.8 ? "soon" : "ok" };
  });
}

/** „Erledigt“: aktuellen Zaehlerstand als letzte Wartung merken. */
export function markServiced(bike: Bike, id: ServiceId, odo: Pick<BikeOdometer, "km" | "hours">): Bike {
  const now = SERVICE_ITEMS[id].unit === "km" ? odo.km : odo.hours;
  return { ...bike, service: { ...bike.service, [id]: Math.round(now * 10) / 10 } };
}
