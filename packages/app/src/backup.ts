import { encodeFitRide, fitSubSportFor, isValidTrack, rideToTcx, sanitizeUserRoute, type RideRecord, type UserProfile, type UserRoute } from "@rideapp/core";
import { db, getStreams, type StoredStreams } from "./db";

/**
 * Datensicherung: alle Fahrten inkl. Rohdaten (und optional Profil/Garage) als eine JSON-Datei.
 * Die Daten liegen sonst nur im Browser-Speicher einer Adresse – Sicherung schuetzt vor Verlust und erlaubt den Umzug.
 */
export interface BackupFile {
  app: "RideApp";
  version: 1;
  exportedAt: number;
  profile: UserProfile;
  rides: RideRecord[];
  /** Rohdaten je Fahrt, Typed Arrays als Base64 */
  streams: Record<string, Record<string, string>>;
  /** GPS-Spuren von Outdoor-Fahrten (zum Nachfahren) */
  tracks?: Record<string, UserRoute["track"]>;
  /** eigene Strecken (Planung, Dateien, Outdoor nachfahren) */
  routes?: UserRoute[];
}

export const MAX_BACKUP_BYTES = 300 * 1024 * 1024;
const STREAM_TYPES = { power: Uint16Array, hr: Uint8Array, cadence: Uint8Array, speed: Uint16Array, target: Int16Array, ele: Float32Array, grade: Int16Array } as const;
type StreamKey = keyof typeof STREAM_TYPES;

function toB64(a: ArrayBufferView): string {
  const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64<T extends StreamKey>(b64: string, key: T): InstanceType<(typeof STREAM_TYPES)[T]> {
  const bin = atob(b64);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  const Ctor = STREAM_TYPES[key];
  if (u.length % Ctor.BYTES_PER_ELEMENT) throw new Error(`Rohdaten "${key}" beschädigt`);
  return new Ctor(u.buffer) as InstanceType<(typeof STREAM_TYPES)[T]>;
}

/** Rohdaten einer Fahrt als Base64 je Kanal (Format der Sicherung). */
export function encodeStreams(s: StoredStreams): Record<string, string> {
  const e: Record<string, string> = {};
  for (const k of Object.keys(STREAM_TYPES) as StreamKey[]) { const v = s[k]; if (v) e[k] = toB64(v); }
  return e;
}

/** Kurze Pruefsumme einer Fahrt (FNV-1a) – aendert sich, wenn Name, Kategorie o. ae. bearbeitet wurden. */
export function rideSig(r: RideRecord): string {
  const str = JSON.stringify(r);
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return `${(h >>> 0).toString(16).padStart(8, "0")}${str.length.toString(16)}`;
}

export async function createBackup(profile: UserProfile): Promise<BackupFile> {
  const rides = await db.rides.toArray();
  const all = await db.streams.toArray();
  const streams: BackupFile["streams"] = {};
  for (const s of all) streams[s.rideId] = encodeStreams(s);
  const tracks: Record<string, UserRoute["track"]> = {};
  for (const t of await db.tracks.toArray()) tracks[t.rideId] = t.track;
  return { app: "RideApp", version: 1, exportedAt: Date.now(), profile, rides, streams, tracks, routes: await db.routes.toArray() };
}

export interface ImportResult { added: number; skipped: number; profile: UserProfile | null; routes: number }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const validRide = (r: unknown): r is RideRecord => isObj(r) && typeof r.id === "string" && /^[A-Za-z0-9-]{8,64}$/.test(r.id)
  && typeof r.startedAt === "number" && Number.isFinite(r.startedAt) && isObj(r.summary) && typeof (r.summary as { durationSec?: unknown }).durationSec === "number"
  && isObj(r.snapshot) && typeof r.name === "string" && ["live", "demo", "outdoor", "import"].includes(String(r.source));

/** Prueft und spielt eine Sicherung ein. Vorhandene Fahrten (gleiche ID) bleiben unveraendert. */
export async function restoreBackup(text: string): Promise<ImportResult> {
  if (text.length > MAX_BACKUP_BYTES) throw new Error("Datei zu groß");
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new Error("Keine gültige Sicherungsdatei (JSON)"); }
  if (!isObj(data) || data.app !== "RideApp" || data.version !== 1 || !Array.isArray(data.rides) || !isObj(data.streams)) {
    throw new Error("Keine RideApp-Sicherung oder unbekannte Version");
  }
  const { added, skipped } = await importRides(data.rides, data.streams, isObj(data.tracks) ? data.tracks : {});
  const routes = await importRoutes(Array.isArray(data.routes) ? data.routes : []);
  const profile = isObj(data.profile) && typeof data.profile.id === "string" && typeof data.profile.weightKg === "number" ? (data.profile as unknown as UserProfile) : null;
  return { added, skipped, profile, routes };
}

/** Eigene Strecken einspielen – nur gueltige, vorhandene (gleiche ID) bleiben unveraendert. */
export async function importRoutes(list: unknown[]): Promise<number> {
  const existing = new Set((await db.routes.toCollection().primaryKeys()) as string[]);
  const ok = list.map(sanitizeUserRoute).filter((r): r is UserRoute => !!r && !existing.has(r.id));
  if (ok.length) await db.routes.bulkPut(ok);
  return ok.length;
}

/**
 * Prueft Fahrten samt Rohdaten und schreibt sie in die Datenbank.
 * Ungueltige oder bereits vorhandene Fahrten (gleiche ID) werden uebersprungen – nichts wird ueberschrieben.
 */
export async function importRides(list: unknown[], streamMap: Record<string, unknown>, trackMap: Record<string, unknown> = {}): Promise<{ added: number; skipped: number; ids: string[] }> {
  const existing = new Set((await db.rides.toCollection().primaryKeys()) as string[]);
  const rides: RideRecord[] = [], streams: StoredStreams[] = [];
  let skipped = 0;
  for (const r of list) {
    if (!validRide(r) || existing.has(r.id)) { skipped++; continue; }
    const raw = streamMap[r.id];
    if (!isObj(raw)) { skipped++; continue; }
    const st: Partial<StoredStreams> = { rideId: r.id };
    try {
      for (const k of Object.keys(STREAM_TYPES) as StreamKey[]) if (typeof raw[k] === "string") (st as Record<string, unknown>)[k] = fromB64(raw[k] as string, k);
    } catch { skipped++; continue; }
    if (!st.power || !st.hr || !st.cadence || !st.speed || !st.target || st.power.length !== r.summary.durationSec) { skipped++; continue; }
    rides.push(r); streams.push(st as StoredStreams);
  }
  const tracks = rides.map((r) => ({ rideId: r.id, track: trackMap[r.id] })).filter((t): t is { rideId: string; track: UserRoute["track"] } => isValidTrack(t.track));
  await db.transaction("rw", db.rides, db.streams, db.tracks, async () => { await db.rides.bulkPut(rides); await db.streams.bulkPut(streams); await db.tracks.bulkPut(tracks); });
  return { added: rides.length, skipped, ids: rides.map((r) => r.id) };
}

/** Datei im Browser speichern (Download). */
export function downloadFile(name: string, content: string | Uint8Array, type: string) {
  if (typeof URL.createObjectURL !== "function") return;
  const url = URL.createObjectURL(new Blob([typeof content === "string" ? content : new Uint8Array(content)], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.rel = "noopener";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

const safeName = (s: string) => s.replace(/[^A-Za-z0-9ÄÖÜäöüß _-]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "Fahrt";

/** Einzelne Fahrt als TCX (fuer Garmin Connect, TrainingPeaks, Intervals u.a.). */
export async function exportRideTcx(r: RideRecord) {
  const s = await getStreams(r.id);
  if (!s) throw new Error("Rohdaten fehlen");
  const d = new Date(r.startedAt);
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  downloadFile(`RideApp-${date}-${safeName(r.name)}.tcx`, rideToTcx({ streams: s, startedAt: r.startedAt, includeHr: true, notes: r.name }), "application/vnd.garmin.tcx+xml");
}

/** Dateiname fuer Exporte: RideApp-JJJJ-MM-TT-Name.endung */
export function exportName(r: Pick<RideRecord, "startedAt" | "name">, ext: string) {
  const d = new Date(r.startedAt);
  return `RideApp-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}-${safeName(r.name)}.${ext}`;
}

/** FIT-Datei einer Fahrt bauen (1 Hz: Leistung, HF, Trittfrequenz, Tempo, Hoehe; Zusammenfassung mit NP/TSS/IF und FTP der Fahrt) */
export function rideFit(r: RideRecord, s: { power: ArrayLike<number>; hr: ArrayLike<number>; cadence: ArrayLike<number>; speed: ArrayLike<number>; ele?: ArrayLike<number> }): Uint8Array {
  return encodeFitRide({
    startedAt: r.startedAt, sec: s.power.length, subSport: fitSubSportFor(r), power: s.power, hr: s.hr, cadence: s.cadence, speedKmh: s.speed,
    ...(s.ele && s.ele.length === s.power.length ? { ele: s.ele } : {}),
    ftp: r.snapshot.ftp, np: Math.round(r.summary.np), tss: r.summary.tss, intensityFactor: r.summary.intensityFactor,
  });
}

/** Einzelne Fahrt als FIT (Garmin Connect, Strava, TrainingPeaks, intervals.icu …) */
export async function exportRideFit(r: RideRecord) {
  const s = await getStreams(r.id);
  if (!s) throw new Error("Rohdaten fehlen");
  downloadFile(exportName(r, "fit"), rideFit(r, s), "application/vnd.ant.fit");
}
