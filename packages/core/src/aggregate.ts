import type { Bike } from "./bike";
import { classifyRide, type RideCategory } from "./classify";
import { plannedCategory, type RideExecution } from "./effort";
import type { Workout } from "./workout";
import { fatigueBests, type FatigueBests } from "./fatigue";
import { DROP_RULE, sweatDrops } from "./gamification";
import { summarizeRide, targetCompliance, type RideSnapshot, type RideStreams, type RideSummary } from "./ride";

/** Gespeicherte Fahrt ohne Rohdaten (die liegen separat). */
export interface RideRecord {
  id: string;
  userId: string;
  /** Startzeit, ms seit Epoch */
  startedAt: number;
  name: string;
  workoutId?: string;
  snapshot: RideSnapshot;
  summary: RideSummary;
  category: RideCategory;
  categoryReason: string;
  /** Regelstand der Einordnung (`CATEGORY_RULE`); aeltere Fahrten werden einmalig neu eingeordnet */
  categoryRule?: number;
  /** Art von Hand gewaehlt: wird nie automatisch ueberschrieben */
  categoryManual?: boolean;
  /** Schweisstropfen fuer diese Fahrt */
  drops: number;
  /** Regel, nach der `drops` berechnet wurde (fehlt: bis v1.15) und darin enthaltener Bonus fuer eine Plan-Einheit */
  dropRule?: number;
  planBonus?: number;
  /** Anteil der Sekunden im Zielkorridor (0..1), null ohne Ziel */
  compliance: number | null;
  /** live = in RideApp gefahren, import = aus einer anderen App (z. B. Zwift, siehe external.kind) */
  source: "live" | "demo" | "outdoor" | "import";
  /** Mit dem simulierten Trainer gefahren (Test ohne Rad): nie hochladen/teilen, keine Erfolge */
  simulated?: boolean;
  /** Herkunft ausserhalb der App (z.B. Wahoo-Workout-ID) – verhindert doppelte Importe */
  external?: { kind: string; id: string };
  /** Outdoor: Geraet und ob die Leistung geschaetzt wurde */
  /** powerEstimated = keine Leistung in der Datei; powerMeter = gemessen und Rad mit Leistungsmesser (zaehlt fuer Bestwerte) */
  outdoor?: { device?: string; powerEstimated: boolean; powerMeter?: boolean };
  /** Virtuelle Strecke, auf der gefahren wurde */
  route?: { id: string; name: string };
  /** Rad aus der Garage, mit dem gefahren wurde (Kilometerzaehler, Wartung) */
  bike?: { id: string; name: string };
  /** Wie viel des geplanten Trainings mit welcher Intensitaet gefahren wurde */
  execution?: RideExecution;
  /** Bestwerte nach Vorbelastung (ab 1.000 kJ), siehe fatigue.ts */
  fatigue?: FatigueBests;
  /** Gefuehl nach der Fahrt: Anstrengung 1–10 (RPE) und Notiz. Bleibt auf diesem Rechner (und in der Sicherung). */
  feel?: RideFeel;
  /** Status der Uploads zu externen Diensten (z.B. Strava) */
  uploads?: { strava?: UploadState; /** in die Community geteilt */ community?: { at: number }; /** Fahrt-Details fuers Handy: Pruefsumme des zuletzt gesendeten Stands */ details?: { at: number; sig: string }; /** Verlaeufe fuers Handy: Stand der Freigaben beim letzten Upload */ curves?: { at: number; sig: string } };
}

export interface RideFeel { rpe: number; note?: string; at: number }

export interface UploadState {
  status: "uploading" | "done" | "duplicate" | "error";
  /** ms seit Epoch */
  at: number;
  activityId?: string;
  error?: string;
}

/** Echte Fahrt: weder Demo-Daten noch mit dem Simulator gefahren (zaehlt fuer Erfolge, Teilen, Upload, Plan). */
export const isRealRide = (r: Pick<RideRecord, "source" | "simulated">) => r.source !== "demo" && !r.simulated;

/**
 * Zaehlt fuer Bestwerte (Mean-Max): Indoor-Fahrten (dort misst der Trainer, auch Zwift-Importe) und Outdoor-Fahrten mit gemessener
 * Leistung, wenn das Rad der Fahrt in der Garage als „mit Leistungsmesser“ markiert ist. Geschaetzte Leistung zaehlt nie.
 */
export const countsForBests = (r: Pick<RideRecord, "source" | "outdoor">) =>
  r.source !== "outdoor" || (r.outdoor?.powerMeter === true && r.outdoor.powerEstimated === false);

/** Soll-Zustand von outdoor.powerMeter: gemessene Leistung in der Datei + Rad mit Leistungsmesser. Geloeschtes Rad: bleibt wie gespeichert. */
export function hasPowerMeter(r: Pick<RideRecord, "source" | "outdoor" | "bike">, bikes: readonly Pick<Bike, "id" | "powerMeter">[]): boolean {
  if (r.source !== "outdoor" || r.outdoor?.powerEstimated !== false || !r.bike) return false;
  const b = bikes.find((x) => x.id === r.bike!.id);
  return b ? b.powerMeter === true : r.outdoor.powerMeter === true;
}

/** "all" = Gesamt (erste Fahrt bis heute), siehe allTimeRange */
export type Period = "week" | "month" | "year" | "all";

export interface PeriodRange { start: Date; end: Date; period: Period }

/** Zeitraum, der `anchor` enthaelt. Wochen beginnen montags. Lokale Zeit. */
export function periodRange(period: Period, anchor: Date): PeriodRange {
  const d = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());
  if (period === "week") {
    const dow = (d.getDay() + 6) % 7; // Mo = 0
    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow);
    return { start, end: new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7), period };
  }
  if (period === "month") {
    return { start: new Date(d.getFullYear(), d.getMonth(), 1), end: new Date(d.getFullYear(), d.getMonth() + 1, 1), period };
  }
  return { start: new Date(d.getFullYear(), 0, 1), end: new Date(d.getFullYear() + 1, 0, 1), period };
}

/** Gesamtzeitraum: vom Monat der ersten Fahrt bis einschliesslich des aktuellen Monats. */
export function allTimeRange(rides: { startedAt: number }[], now = Date.now()): PeriodRange {
  const first = rides.reduce((m, r) => Math.min(m, r.startedAt), now);
  const f = new Date(first), n = new Date(now);
  return { start: new Date(f.getFullYear(), f.getMonth(), 1), end: new Date(n.getFullYear(), n.getMonth() + 1, 1), period: "all" };
}
/** Gesamtzeitraum: bis 36 Monate monatliche Balken, darueber jaehrliche. */
export const allTimeByYear = (r: PeriodRange) =>
  (r.end.getFullYear() - r.start.getFullYear()) * 12 + r.end.getMonth() - r.start.getMonth() > 36;

/** Verschiebt einen Zeitraum um `delta` Einheiten (z.B. -1 = vorherige Woche). Gesamt hat keinen Vorzeitraum. */
export function shiftPeriod(r: PeriodRange, delta: number): PeriodRange {
  if (r.period === "all") return r;
  const s = r.start;
  const anchor = r.period === "week" ? new Date(s.getFullYear(), s.getMonth(), s.getDate() + 7 * delta)
    : r.period === "month" ? new Date(s.getFullYear(), s.getMonth() + delta, 1)
    : new Date(s.getFullYear() + delta, 0, 1);
  return periodRange(r.period, anchor);
}

export interface Bucket {
  start: Date;
  durationSec: number;
  distanceKm: number;
  workKj: number;
  tss: number;
  rides: number;
  gainM: number;
  powerZoneSec: number[];
}

export interface PeriodSummary {
  range: PeriodRange;
  rides: number;
  durationSec: number;
  distanceKm: number;
  workKj: number;
  kwh: number;
  tss: number;
  drops: number;
  /** Hoehenmeter im Zeitraum */
  gainM: number;
  powerZoneSec: number[];
  hrZoneSec: number[];
  categories: Partial<Record<RideCategory, { rides: number; durationSec: number }>>;
  /** beste Mean-Max-Werte im Zeitraum */
  bestEfforts: Record<number, number | null>;
  /** Woche: 7 Tage · Monat: Tage · Jahr: 12 Monate */
  buckets: Bucket[];
}

function bucketStarts(r: PeriodRange): Date[] {
  const out: Date[] = [];
  if (r.period === "all") {
    const byYear = allTimeByYear(r);
    for (let d = new Date(r.start.getFullYear(), byYear ? 0 : r.start.getMonth(), 1); d < r.end;
      d = byYear ? new Date(d.getFullYear() + 1, 0, 1) : new Date(d.getFullYear(), d.getMonth() + 1, 1)) out.push(d);
  } else if (r.period === "year") {
    for (let m = 0; m < 12; m++) out.push(new Date(r.start.getFullYear(), m, 1));
  } else {
    for (let d = new Date(r.start); d < r.end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) out.push(d);
  }
  return out;
}

const emptyBucket = (start: Date): Bucket =>
  ({ start, durationSec: 0, distanceKm: 0, workKj: 0, tss: 0, rides: 0, gainM: 0, powerZoneSec: [0, 0, 0, 0, 0, 0, 0] });

export function aggregateRides(rides: RideRecord[], range: PeriodRange): PeriodSummary {
  const inRange = rides.filter((r) => r.startedAt >= range.start.getTime() && r.startedAt < range.end.getTime());
  const buckets = bucketStarts(range).map(emptyBucket);
  const bucketOf = (t: number) => {
    const d = new Date(t);
    if (range.period === "all") { let i = buckets.length - 1; while (i > 0 && buckets[i]!.start.getTime() > t) i--; return buckets[i]; }
    const idx = range.period === "year" ? d.getMonth()
      : Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - range.start.getTime()) / 86_400_000);
    return buckets[idx];
  };

  const res: PeriodSummary = {
    range, rides: inRange.length, durationSec: 0, distanceKm: 0, workKj: 0, kwh: 0, tss: 0, drops: 0, gainM: 0,
    powerZoneSec: [0, 0, 0, 0, 0, 0, 0], hrZoneSec: [0, 0, 0, 0, 0], categories: {}, bestEfforts: {}, buckets,
  };
  for (const r of inRange) {
    const s = r.summary;
    res.durationSec += s.durationSec;
    res.distanceKm += s.distanceKm;
    res.workKj += s.workKj;
    res.kwh += s.kwh;
    res.tss += s.tss;
    res.drops += r.drops;
    res.gainM += s.elevation?.gainM ?? 0;
    s.powerZoneSec.forEach((v, i) => (res.powerZoneSec[i]! += v));
    s.hrZoneSec.forEach((v, i) => (res.hrZoneSec[i]! += v));
    const c = (res.categories[r.category] ??= { rides: 0, durationSec: 0 });
    c.rides++;
    c.durationSec += s.durationSec;
    for (const [w, v] of Object.entries(s.bestEfforts)) {
      const k = Number(w);
      if (v !== null && countsForBests(r) && (res.bestEfforts[k] ?? 0) < v) res.bestEfforts[k] = v;
    }
    const b = bucketOf(r.startedAt);
    if (b) {
      b.durationSec += s.durationSec;
      b.distanceKm += s.distanceKm;
      b.workKj += s.workKj;
      b.tss += s.tss;
      b.rides++;
      b.gainM += s.elevation?.gainM ?? 0;
      s.powerZoneSec.forEach((v, i) => (b.powerZoneSec[i]! += v));
    }
  }
  return res;
}

export interface Totals { rides: number; durationSec: number; distanceKm: number; kwh: number; workKj: number; drops: number; gainM: number }

export function totals(rides: RideRecord[]): Totals {
  return rides.reduce<Totals>((t, r) => ({
    rides: t.rides + 1,
    durationSec: t.durationSec + r.summary.durationSec,
    distanceKm: t.distanceKm + r.summary.distanceKm,
    kwh: t.kwh + r.summary.kwh,
    workKj: t.workKj + r.summary.workKj,
    drops: t.drops + r.drops,
    gainM: t.gainM + (r.summary.elevation?.gainM ?? 0),
  }), { rides: 0, durationSec: 0, distanceKm: 0, kwh: 0, workKj: 0, drops: 0, gainM: 0 });
}

export interface NewRideInput {
  id: string;
  userId: string;
  startedAt: number;
  name: string;
  workoutId?: string;
  tags?: string[];
  /** gefahrenes Workout und Ausfuehrung: bestimmen die Art der Fahrt, wenn es wie geplant gefahren wurde */
  workout?: Workout;
  execution?: RideExecution | null;
  snapshot: RideSnapshot;
  streams: RideStreams;
  source: RideRecord["source"];
  route?: RideRecord["route"];
  bike?: RideRecord["bike"];
  external?: RideRecord["external"];
  outdoor?: RideRecord["outdoor"];
  simulated?: boolean;
}

export const CATEGORY_RULE = 3;
/** Art der Fahrt: wie geplant gefahrenes Training → dessen Schwerpunkt, sonst aus dem Leistungsverlauf. */
export function judgeRide(power: ArrayLike<number>, summary: RideSummary, ftp: number, o: { tags?: string[]; workout?: Workout; execution?: RideExecution | null; estimated?: boolean } = {}) {
  const measured = classifyRide(power, summary, ftp, o.tags, { estimated: o.estimated });
  return (o.workout && o.execution && plannedCategory(o.workout, o.execution, measured.category)) || measured;
}

/** Baut den vollstaendigen Datensatz (Zusammenfassung, Kategorie, Tropfen) aus den Rohdaten. */
export function createRideRecord(i: NewRideInput): RideRecord {
  const summary = summarizeRide(i.streams, i.snapshot);
  const fatigue = fatigueBests(i.streams.power);
  const c = judgeRide(i.streams.power, summary, i.snapshot.ftp, { ...i, estimated: i.outdoor?.powerEstimated });
  return {
    id: i.id, userId: i.userId, startedAt: i.startedAt, name: i.name, workoutId: i.workoutId,
    snapshot: i.snapshot, summary, category: c.category, categoryReason: c.reason, categoryRule: CATEGORY_RULE,
    drops: sweatDrops(summary), dropRule: DROP_RULE, compliance: targetCompliance(i.streams.power, i.streams.target), source: i.source,
    ...(fatigue ? { fatigue } : {}),
    ...(i.execution ? { execution: i.execution } : {}),
    ...(i.route ? { route: i.route } : {}),
    ...(i.bike ? { bike: i.bike } : {}),
    ...(i.external ? { external: i.external } : {}),
    ...(i.outdoor ? { outdoor: i.outdoor } : {}),
    ...(i.simulated ? { simulated: true } : {}),
  };
}
