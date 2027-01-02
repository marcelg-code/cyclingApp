import Dexie, { type Table } from "dexie";
import {
  CATEGORY_RULE, PLAN_BONUS, RIDE_CATEGORIES, executionOf, fatigueBests, isValidPlan, judgeRide, placeholderFtpFix, planStatus, summarizeRide, rideExecution, sweatDropsV1,
  sanitizeWorkouts,
  WORKOUT_LIBRARY, activeBike, bikeSetup, garage, hasPowerMeter, longEffortWindows, meanMaxPower, outdoorBike, createRideRecord, outdoorToStreams, currentFtp, effectiveMaxHr, generateDemoHistory, ftpAt, makeUserRoute, simplifyTrack, trackFromElevation,
  type Achievement, type IndoorRideFile, type RouteSurroundings, type Scenery, type UserRoute, type OutdoorActivity, type RideCategory, type RideExecution, type RideRecord, type RideSnapshot, type RideStreams, type UserProfile, type Weather, type Workout, makeRouteSource } from "@rideapp/core";

/** Rohdaten kompakt als Typed Arrays. speed in 0,1 km/h, target -1 = kein Ziel. */
export interface StoredStreams {
  rideId: string;
  power: Uint16Array;
  hr: Uint8Array;
  cadence: Uint8Array;
  speed: Uint16Array;
  target: Int16Array;
  /** Hoehe m (optional, ab v0.4) */
  ele?: Float32Array;
  /** Steigung in 0,1 % (optional, ab v0.4) */
  grade?: Int16Array;
}

/** Erfolg mit lokalem Zustand: wann in die Community geteilt. */
export type StoredAchievement = Achievement & { sharedAt?: number };

/** Vereinfachte GPS-Spur einer Outdoor-Fahrt (zum Nachfahren als virtuelle Strecke). */
export interface StoredTrack { rideId: string; track: UserRoute["track"] }

class RideDb extends Dexie {
  rides!: Table<RideRecord, string>;
  streams!: Table<StoredStreams, string>;
  routes!: Table<UserRoute, string>;
  tracks!: Table<StoredTrack, string>;
  achievements!: Table<StoredAchievement, string>;
  /** Echte Umgebung je eigener Strecke (aus OpenStreetMap, jederzeit neu ladbar – nicht in der Sicherung) */
  surroundings!: Table<RouteSurroundings, string>;
  constructor() {
    super("rideapp");
    this.version(1).stores({ rides: "id, startedAt, category, source", streams: "rideId" });
    // v2: Schweisstropfen in feinerer Skala (×100) – aus den gespeicherten Kennzahlen neu berechnen
    this.version(2).stores({ rides: "id, startedAt, category, source", streams: "rideId" }).upgrade((tx) =>
      tx.table("rides").toCollection().modify((r: RideRecord) => { r.drops = sweatDropsV1(r.summary); }));
    // v3: eigene Strecken (Planung, Outdoor nachfahren) und GPS-Spuren von Outdoor-Fahrten
    this.version(3).stores({ rides: "id, startedAt, category, source", streams: "rideId", routes: "id, updatedAt", tracks: "rideId" });
    // v4: Erfolge (lokal berechnet, optional geteilt)
    this.version(4).stores({ rides: "id, startedAt, category, source", streams: "rideId", routes: "id, updatedAt", tracks: "rideId", achievements: "key, at" });
    // v5: Erfolge je Fahrt abfragbar (Bilanz nach der Fahrt)
    this.version(5).stores({ rides: "id, startedAt, category, source", streams: "rideId", routes: "id, updatedAt", tracks: "rideId", achievements: "key, at, rideId" });
    // v6: echte Umgebung eigener Strecken (Gebaeude, Wahrzeichen, Flaechen)
    this.version(6).stores({ rides: "id, startedAt, category, source", streams: "rideId", routes: "id, updatedAt", tracks: "rideId", achievements: "key, at, rideId", surroundings: "routeId" });
  }
}

export const db = new RideDb();

const clamp = (v: number, max: number) => Math.max(0, Math.min(max, Math.round(v)));

export function packStreams(rideId: string, s: RideStreams): StoredStreams {
  const n = s.power.length;
  const out: StoredStreams = {
    rideId, power: new Uint16Array(n), hr: new Uint8Array(n), cadence: new Uint8Array(n),
    speed: new Uint16Array(n), target: new Int16Array(n),
  };
  for (let i = 0; i < n; i++) {
    out.power[i] = clamp(s.power[i]!, 65535);
    out.hr[i] = clamp(s.hr[i] ?? 0, 255);
    out.cadence[i] = clamp(s.cadence[i] ?? 0, 255);
    out.speed[i] = clamp((s.speed[i] ?? 0) * 10, 65535);
    const t = s.target[i];
    out.target[i] = t === null || t === undefined ? -1 : clamp(t, 32767);
  }
  if (s.ele && s.ele.length === n) out.ele = Float32Array.from(s.ele as ArrayLike<number>);
  if (s.grade && s.grade.length === n) out.grade = Int16Array.from(Array.from(s.grade as ArrayLike<number>, (g) => Math.max(-3000, Math.min(3000, Math.round(g * 10)))));
  return out;
}

export interface UnpackedStreams { power: number[]; hr: number[]; cadence: number[]; speed: number[]; target: (number | null)[]; ele?: number[]; grade?: number[] }

export function unpackStreams(s: StoredStreams): UnpackedStreams {
  return {
    power: Array.from(s.power), hr: Array.from(s.hr), cadence: Array.from(s.cadence),
    speed: Array.from(s.speed, (v) => v / 10), target: Array.from(s.target, (v) => (v < 0 ? null : v)),
    ...(s.ele ? { ele: Array.from(s.ele, (v) => Math.round(v * 10) / 10) } : {}),
    ...(s.grade ? { grade: Array.from(s.grade, (v) => v / 10) } : {}),
  };
}

export function snapshotOf(p: UserProfile): RideSnapshot {
  return { ftp: currentFtp(p), weightKg: p.weightKg, maxHr: effectiveMaxHr(p) };
}

export const newId = () => crypto.randomUUID();

export async function saveRide(i: { streams: RideStreams; startedAt: number; profile: UserProfile; workout: Workout; route?: RideRecord["route"]; simulated?: boolean; execution?: RideExecution | null }): Promise<RideRecord> {
  const id = newId();
  const rec = createRideRecord({
    id, userId: i.profile.id, startedAt: i.startedAt,
    name: i.workout.steps.length ? i.workout.name : "Freie Fahrt",
    workoutId: i.workout.id, tags: i.workout.tags, snapshot: snapshotOf(i.profile), streams: i.streams, source: "live", route: i.route, simulated: i.simulated,
    bike: (() => { const b = activeBike(i.profile); return { id: b.id, name: b.name }; })(),
    workout: i.workout, execution: i.execution,
  });
  if (await completesPlanSession(rec, i.profile)) { rec.planBonus = PLAN_BONUS; rec.drops += PLAN_BONUS; }
  await db.transaction("rw", db.rides, db.streams, async () => {
    await db.rides.put(rec);
    await db.streams.put(packStreams(id, i.streams));
  });
  return rec;
}

/** Erledigt diese Fahrt eine Einheit des laufenden Trainingsplans (wie geplant, nicht nur ersetzt)? */
async function completesPlanSession(rec: RideRecord, profile: UserProfile): Promise<boolean> {
  if (!isValidPlan(profile.plan) || rec.simulated) return false;
  const since = rec.startedAt - 3 * 86_400_000;
  const near = await db.rides.where("startedAt").above(since).toArray();
  const lib = [...WORKOUT_LIBRARY, ...sanitizeWorkouts(profile.customWorkouts)];
  return planStatus(profile.plan, [...near, rec], lib, rec.startedAt).some((s) => s.rideId === rec.id && s.state === "done");
}

/** Gefuehl nach der Fahrt speichern (null = entfernen). Bleibt lokal. */
export async function setRideFeeling(rideId: string, feel: { rpe: number; note?: string } | null): Promise<void> {
  await db.rides.where("id").equals(rideId).modify((r) => {
    if (!feel) { delete r.feel; return; }
    const note = feel.note?.trim().slice(0, 500);
    r.feel = { rpe: Math.max(1, Math.min(10, Math.round(feel.rpe))), ...(note ? { note } : {}), at: Date.now() };
  });
}

/**
 * Fahrten aus aelteren Versionen einmalig nachrechnen: Art der Fahrt nach der heutigen Regel und Bestwerte nach Vorbelastung.
 * Tropfen und Level bleiben unveraendert.
 */
export async function backfillJudgement(customWorkouts?: Workout[], profile?: UserProfile): Promise<number> {
  const todo = await db.rides.filter((r) => r.categoryRule !== CATEGORY_RULE || (!!profile && placeholderFtpFix(r, profile) !== null)).toArray();
  for (const r of todo) await rejudge(r, customWorkouts, profile);
  return todo.length;
}

async function rejudge(r: RideRecord, customWorkouts?: Workout[], profile?: UserProfile): Promise<void> {
  const s = await getStreams(r.id);
  const ftp = (s && profile && placeholderFtpFix(r, profile)) || null;
  // nur mit der angenommenen Start-FTP gespeichert: alles, was von der FTP abhaengt, mit der echten neu rechnen
  const snapshot = ftp ? { ...r.snapshot, ftp } : r.snapshot;
  const fresh = ftp && s ? summarizeRide(s, snapshot) : null;
  const summary = fresh ? { ...r.summary, intensityFactor: fresh.intensityFactor, tss: fresh.tss, powerZoneSec: fresh.powerZoneSec, longestAtOrAboveZone: fresh.longestAtOrAboveZone } : r.summary;
  const w = workoutById(r.workoutId, customWorkouts);
  const c = s ? judgeRide(s.power, summary, snapshot.ftp, { tags: w?.tags, workout: w, execution: w ? rideExecution(r, w) : null, estimated: r.outdoor?.powerEstimated }) : null;
  const fatigue = s ? fatigueBests(s.power) : undefined;
  await db.rides.where("id").equals(r.id).modify((x) => {
    x.categoryRule = CATEGORY_RULE;
    if (fresh) { x.snapshot = snapshot; x.summary = summary; }
    if (c && !x.categoryManual) { x.category = c.category; x.categoryReason = c.reason; }
    if (fatigue) x.fatigue = fatigue;
  });
}

/** Art der Fahrt von Hand festlegen; null = wieder automatisch bestimmen. */
export async function setRideCategory(rideId: string, category: RideCategory | null, customWorkouts?: Workout[]): Promise<void> {
  if (category && !RIDE_CATEGORIES.includes(category)) return;
  await db.rides.where("id").equals(rideId).modify((r) => {
    if (category) { r.category = category; r.categoryManual = true; r.categoryReason = "Von dir festgelegt"; }
    else delete r.categoryManual;
  });
  const r = category ? null : await db.rides.get(rideId);
  if (r) await rejudge(r, customWorkouts);
}

/** Rad einer Fahrt nachtragen oder aendern (Kilometerzaehler und Wartung der Garage). null = keinem Rad zugeordnet. */
export const setRideBike = (rideId: string, bike: { id: string; name: string } | null) => setRidesBike([rideId], bike);
export async function setRidesBike(rideIds: string[], bike: { id: string; name: string } | null): Promise<void> {
  await db.rides.where("id").anyOf(rideIds).modify((r) => { if (bike) r.bike = { id: bike.id, name: bike.name }; else delete r.bike; });
}

/** Outdoor-Fahrten an die Garage angleichen: Leistungsmesser am Rad ein/aus bzw. anderes Rad zugeordnet → zaehlt (nicht) fuer Bestwerte. */
export async function syncPowerMeters(rides: readonly RideRecord[], profile: UserProfile): Promise<number> {
  const bikes = garage(profile);
  const todo = rides.filter((r) => r.outdoor && (r.outdoor.powerMeter === true) !== hasPowerMeter(r, bikes)).map((r) => r.id);
  if (todo.length) await db.rides.where("id").anyOf(todo).modify((r) => {
    if (!r.outdoor) return;
    if (hasPowerMeter(r, bikes)) r.outdoor.powerMeter = true; else delete r.outdoor.powerMeter;
  });
  return todo.length;
}

/** Fahrten ab 120 min aus aelteren Versionen: lange Bestwerte einmalig aus den Rohdaten nachrechnen. */
export async function backfillLongEfforts(): Promise<number> {
  const todo = await db.rides.filter((r) => longEffortWindows(r.summary.durationSec).some((w) => r.summary.bestEfforts[w] === undefined)).primaryKeys() as string[];
  let n = 0;
  for (const id of todo) {
    const s = await getStreams(id);
    if (!s) continue;
    await db.rides.where("id").equals(id).modify((r) => { r.summary.bestEfforts = { ...r.summary.bestEfforts, ...meanMaxPower(s.power, longEffortWindows(r.summary.durationSec)) }; });
    n++;
  }
  return n;
}

export async function listRides(): Promise<RideRecord[]> {
  return db.rides.orderBy("startedAt").reverse().toArray();
}

export async function getStreams(rideId: string): Promise<UnpackedStreams | null> {
  const s = await db.streams.get(rideId);
  return s ? unpackStreams(s) : null;
}

export async function deleteRide(id: string) {
  await db.transaction("rw", db.rides, db.streams, db.tracks, async () => {
    await db.rides.delete(id);
    await db.streams.delete(id);
    await db.tracks.delete(id);
  });
}

// ---------- Eigene Strecken ----------
export const saveRoute = (r: UserRoute) => db.routes.put({ ...r, updatedAt: Date.now() });
export const deleteRoute = (id: string) => db.transaction("rw", db.routes, db.surroundings, async () => { await db.routes.delete(id); await db.surroundings.delete(id); });
/** Welt einer eigenen Strecke waehlen (leer = automatisch passend zum Gelaende). */
export const setRouteScenery = (id: string, scenery: Scenery | undefined) => db.routes.update(id, { scenery, updatedAt: Date.now() });
export const renameRoute = (id: string, name: string) => db.routes.update(id, { name: name.trim().slice(0, 80) || "Meine Strecke", updatedAt: Date.now() });

/**
 * Outdoor-Fahrt → eigene Strecke. Mit gespeicherter GPS-Spur exakt; bei aelteren Fahrten ohne Spur aus Strecke und
 * Hoehenprofil (Kurven werden nachgebildet). Existiert sie schon, wird die vorhandene Strecke zurueckgegeben.
 */
/** Herkunft einer Strecke aus einer Outdoor-Fahrt: Dienst (Wahoo, intervals.icu …), Geraet, Dateiformat */
export const rideRouteSource = (ride: RideRecord) =>
  makeRouteSource({ kind: ride.external?.kind, device: ride.outdoor?.device, fileName: ride.external?.kind === "file" ? ride.external.id : undefined });

/** Aeltere Strecken aus Fahrten: Herkunft einmalig nachtragen */
export async function backfillRouteSources(): Promise<number> {
  const todo = await db.routes.filter((r) => !!r.rideId && !r.source).toArray();
  let n = 0;
  for (const r of todo) {
    const ride = await db.rides.get(r.rideId!);
    const source = ride ? rideRouteSource(ride) : undefined;
    if (source) { await db.routes.update(r.id, { source }); n++; }
  }
  return n;
}

export async function routeFromRide(ride: RideRecord): Promise<UserRoute> {
  const existing = await db.routes.filter((r) => r.rideId === ride.id).first();
  if (existing) return existing;
  const source = rideRouteSource(ride);
  const t = await db.tracks.get(ride.id);
  let route: UserRoute;
  if (t && t.track.length >= 2) {
    route = makeUserRoute({ id: newId(), name: ride.name, origin: "ride", rideId: ride.id, source, points: t.track.map(([lat, lon, ele]) => ({ lat, lon, ele })) });
  } else {
    const s = await getStreams(ride.id);
    if (!s?.ele || !s.speed.length) throw new Error("Für diese Fahrt fehlen Strecken- und Höhendaten");
    const dist: number[] = [];
    let d = 0;
    for (let i = 0; i < s.speed.length; i++) { d += (s.speed[i]! / 3.6); dist.push(d); }
    route = makeUserRoute({ id: newId(), name: ride.name, origin: "ride", rideId: ride.id, source, synthetic: true, points: trackFromElevation(dist, s.ele) });
  }
  await db.routes.put(route);
  return route;
}

/** Erzeugt ~6 Monate Demo-Fahrten. FTP steigt von 90 % auf die aktuelle FTP. */
export async function seedDemo(p: UserProfile, days = 182, endDate = new Date()): Promise<number> {
  const ftp = currentFtp(p);
  const maxHr = effectiveMaxHr(p);
  const demo = generateDemoHistory({ endDate, days, ftpStart: Math.round(ftp * 0.9), ftpEnd: ftp, maxHr, seed: Date.now() % 100000 });
  const recs: RideRecord[] = [];
  const streams: StoredStreams[] = [];
  for (const d of demo) {
    const id = newId();
    recs.push(createRideRecord({
      id, userId: p.id, startedAt: d.startedAt, name: d.workout.steps.length ? d.workout.name : "Freie Fahrt",
      workoutId: d.workout.id, tags: d.workout.tags, snapshot: { ftp: d.ftp, weightKg: p.weightKg, maxHr },
      streams: d.streams, source: "demo", route: d.route, workout: d.workout,
      execution: executionOf(d.workout, d.ftp, Array.from(d.streams.power, (_, i) => ({ planT: i, target: d.streams.target[i] ?? null }))),
    }));
    streams.push(packStreams(id, d.streams));
  }
  await db.transaction("rw", db.rides, db.streams, async () => {
    await db.rides.bulkPut(recs);
    await db.streams.bulkPut(streams);
  });
  return recs.length;
}

export async function clearDemo(): Promise<number> {
  return db.transaction("rw", db.rides, db.streams, async () => {
    const ids = (await db.rides.where("source").equals("demo").primaryKeys()) as string[];
    await db.rides.bulkDelete(ids);
    await db.streams.bulkDelete(ids);
    return ids.length;
  });
}

/** Workout zur Fahrt: Bibliothek und eigene Workouts aus dem Profil */
export const workoutById = (id?: string, custom?: Workout[]) => WORKOUT_LIBRARY.find((w) => w.id === id) ?? sanitizeWorkouts(custom).find((w) => w.id === id);

/** Standardwetter fuer die Leistungsschaetzung importierter Fahrten ohne Leistungsmesser. */
export const DEFAULT_OUTDOOR_WEATHER: Weather = { temperatureC: 15, windSpeedMs: 0, windFromDeg: 0 };

/** Bereits importiert? (gleiche externe ID) */
export async function hasExternal(kind: string, id: string): Promise<boolean> {
  return (await db.rides.filter((r) => r.external?.kind === kind && r.external.id === id).count()) > 0;
}

/**
 * Speichert eine gefahrene Outdoor-Aktivitaet (FIT/GPX, Wahoo) im Tagebuch. Leistung gemessen oder geschaetzt.
 * Gibt null zurueck, wenn sie schon importiert war.
 */
export async function saveOutdoorRide(a: OutdoorActivity, profile: UserProfile, external: { kind: string; id: string }, weather = DEFAULT_OUTDOOR_WEATHER): Promise<RideRecord | null> {
  if (await hasExternal(external.kind, external.id)) return null;
  const o = outdoorToStreams(a, bikeSetup(activeBike(profile), profile.weightKg), weather);
  const id = newId();
  const bike = outdoorBike(profile, !o.powerEstimated);
  const rec = createRideRecord({
    id, userId: profile.id, startedAt: o.startedAt, name: a.name, ...(bike ? { bike: { id: bike.id, name: bike.name } } : {}), snapshot: snapshotOf(profile), streams: o.streams, source: "outdoor",
    external, outdoor: { device: a.source.device, powerEstimated: o.powerEstimated, ...(bike ? { powerMeter: true } : {}) },
  });
  let track: StoredTrack | null = null;
  try { track = { rideId: id, track: simplifyTrack(a.points).track }; } catch { /* ohne GPS: spaeter aus dem Hoehenprofil */ }
  await db.transaction("rw", db.rides, db.streams, db.tracks, async () => {
    await db.rides.put(rec);
    await db.streams.put(packStreams(id, o.streams));
    if (track) await db.tracks.put(track);
  });
  return rec;
}

/** Bereits importierte Fahrten einer Quelle (z. B. "zwift") – IDs fuer die Duplikat-Erkennung. */
export async function externalIds(kind: string): Promise<Set<string>> {
  const ids = new Set<string>();
  await db.rides.each((r) => { if (r.external?.kind === kind) ids.add(r.external.id); });
  return ids;
}

/**
 * Sammel-Import von Indoor-Fahrten aus einer anderen App (Zwift). Jede Fahrt bekommt den Profil-Schnappschuss
 * ihres Datums (FTP laut Verlauf), damit TSS und Zonen historischer Fahrten stimmen. Vorhandene werden uebersprungen.
 */
export async function saveImportedRides(
  files: IndoorRideFile[], profile: UserProfile, kind: string, onProgress?: (done: number, total: number) => void,
): Promise<{ added: RideRecord[]; skipped: number }> {
  const known = await externalIds(kind);
  const added: RideRecord[] = [];
  let skipped = 0;
  const BATCH = 20;
  for (let i = 0; i < files.length; i += BATCH) {
    const recs: RideRecord[] = [], streams: StoredStreams[] = [];
    for (const f of files.slice(i, i + BATCH)) {
      if (known.has(f.externalId)) { skipped++; continue; }
      known.add(f.externalId);
      const id = newId();
      recs.push(createRideRecord({
        id, userId: profile.id, startedAt: f.startedAt, name: f.name, streams: f.streams, source: "import",
        snapshot: { ...snapshotOf(profile), ftp: ftpAt(profile, f.startedAt) || currentFtp(profile) },
        external: { kind, id: f.externalId },
      }));
      streams.push(packStreams(id, f.streams));
    }
    await db.transaction("rw", db.rides, db.streams, async () => { await db.rides.bulkPut(recs); await db.streams.bulkPut(streams); });
    added.push(...recs);
    onProgress?.(Math.min(i + BATCH, files.length), files.length);
    await new Promise((r) => setTimeout(r, 0)); // Oberflaeche zwischendurch zeichnen lassen
  }
  return { added, skipped };
}
