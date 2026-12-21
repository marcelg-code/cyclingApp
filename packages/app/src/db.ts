import Dexie, { type Table } from "dexie";
import {
  WORKOUT_LIBRARY, createRideRecord, currentFtp, effectiveMaxHr, generateDemoHistory,
  type RideRecord, type RideSnapshot, type RideStreams, type UserProfile, type Workout,
} from "@rideapp/core";

/** Rohdaten kompakt als Typed Arrays. speed in 0,1 km/h, target -1 = kein Ziel. */
export interface StoredStreams {
  rideId: string;
  power: Uint16Array;
  hr: Uint8Array;
  cadence: Uint8Array;
  speed: Uint16Array;
  target: Int16Array;
}

class RideDb extends Dexie {
  rides!: Table<RideRecord, string>;
  streams!: Table<StoredStreams, string>;
  constructor() {
    super("rideapp");
    this.version(1).stores({ rides: "id, startedAt, category, source", streams: "rideId" });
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
  return out;
}

export interface UnpackedStreams { power: number[]; hr: number[]; cadence: number[]; speed: number[]; target: (number | null)[] }

export function unpackStreams(s: StoredStreams): UnpackedStreams {
  return {
    power: Array.from(s.power), hr: Array.from(s.hr), cadence: Array.from(s.cadence),
    speed: Array.from(s.speed, (v) => v / 10), target: Array.from(s.target, (v) => (v < 0 ? null : v)),
  };
}

export function snapshotOf(p: UserProfile): RideSnapshot {
  return { ftp: currentFtp(p), weightKg: p.weightKg, maxHr: effectiveMaxHr(p) };
}

export const newId = () => crypto.randomUUID();

export async function saveRide(i: { streams: RideStreams; startedAt: number; profile: UserProfile; workout: Workout }): Promise<RideRecord> {
  const id = newId();
  const rec = createRideRecord({
    id, userId: i.profile.id, startedAt: i.startedAt,
    name: i.workout.steps.length ? i.workout.name : "Freie Fahrt",
    workoutId: i.workout.id, tags: i.workout.tags, snapshot: snapshotOf(i.profile), streams: i.streams, source: "live",
  });
  await db.transaction("rw", db.rides, db.streams, async () => {
    await db.rides.put(rec);
    await db.streams.put(packStreams(id, i.streams));
  });
  return rec;
}

export async function listRides(): Promise<RideRecord[]> {
  return db.rides.orderBy("startedAt").reverse().toArray();
}

export async function getStreams(rideId: string): Promise<UnpackedStreams | null> {
  const s = await db.streams.get(rideId);
  return s ? unpackStreams(s) : null;
}

export async function deleteRide(id: string) {
  await db.transaction("rw", db.rides, db.streams, async () => {
    await db.rides.delete(id);
    await db.streams.delete(id);
  });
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
      streams: d.streams, source: "demo",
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

export const workoutById = (id?: string) => WORKOUT_LIBRARY.find((w) => w.id === id);
