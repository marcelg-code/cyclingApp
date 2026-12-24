import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { SecretStore, type Protector } from "./secrets";

/**
 * Automatische Fahrten-Sicherung im App-Datenordner (%APPDATA%\RideApp\backups).
 *
 * - Pro Nutzer-ID ein Ordner, pro Fahrt eine Datei – einmal gesichert, bleibt eine Fahrt erhalten,
 *   auch wenn sie in der App (versehentlich) geloescht wird.
 * - Verschluesselung: AES-256-GCM. Der Schluessel ist zufaellig und selbst per DPAPI an das Windows-Konto gebunden
 *   (backup.key). Der Dateipfad (Nutzer-ID/Fahrt-ID) ist als AAD gebunden: vertauschte oder manipulierte Dateien
 *   werden erkannt. Inhalt vor der Verschluesselung gzip-komprimiert.
 * - Der Schluessel liegt doppelt vor (backup.key + backup.key.bak). Fehlen beide, sind alte Dateien nicht mehr zu
 *   entschluesseln: sie werden in einen Ordner "_ohne-schluessel-<Zeit>" verschoben (nicht geloescht) und eine neue
 *   Sicherung beginnt – statt die Sicherung dauerhaft zu blockieren.
 */

export const ID_RE = /^[A-Za-z0-9-]{8,64}$/;
export const STREAM_KEYS = ["power", "hr", "cadence", "speed", "target", "ele", "grade"] as const;
const MAGIC = Buffer.from("RAB1");

export interface BackupRideMeta { id: string; name: string; startedAt: number; durationSec: number; source: string; sig: string; savedAt: number }
export interface BackupIndex { userId: string; profileName: string | null; lastRun: number; rides: Record<string, BackupRideMeta> }
export interface BackupRideEntry { ride: Record<string, unknown>; streams: Record<string, string>; /** GPS-Spur [lat, lon, ele][] (Outdoor) */ track?: number[][] }
export interface BackupUser { userId: string; name: string | null; rides: number; lastRun: number }

export class BackupError extends Error {}

export class BackupStore {
  private keyStore: SecretStore<{ key: string }>;
  private keyCopy: SecretStore<{ key: string }>;
  private keyCache: Buffer | null = null;
  private keyInit: Promise<Buffer> | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  /** Hinweis fuer die App, wenn eine unlesbare alte Sicherung beiseitegelegt wurde (bleibt bis zum Neustart des Dienstes). */
  notice: string | null = null;

  constructor(readonly dir: string, protector: Protector) {
    this.keyStore = new SecretStore(join(dir, "backup.key"), protector);
    this.keyCopy = new SecretStore(join(dir, "backup.key.bak"), protector);
  }



  /** Schreibzugriffe nacheinander (Index konsistent halten). */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.chain.then(async () => { await this.key(); return fn(); }); // Schluessel vor dem ersten Ordner anlegen
    this.chain = p.catch(() => {});
    return p;
  }

  /** Schluessel laden oder anlegen – nur einmal gleichzeitig (Lesen laeuft nicht ueber serial). */
  private key(): Promise<Buffer> {
    if (this.keyCache) return Promise.resolve(this.keyCache);
    return (this.keyInit ??= this.loadKey().finally(() => { this.keyInit = null; }));
  }

  private async loadKey(): Promise<Buffer> {
    const main = await this.keyStore.get(), copy = await this.keyCopy.get();
    const s = main?.key ? main : copy?.key ? copy : null;
    if (s) {
      // fehlende Kopie bzw. fehlenden Hauptschluessel still ergaenzen
      if (!main?.key && !(await this.keyStore.exists())) await this.keyStore.set(s).catch(() => {});
      if (!copy?.key && !(await this.keyCopy.exists())) await this.keyCopy.set(s).catch(() => {});
      return (this.keyCache = Buffer.from(s.key, "base64"));
    }
    if ((await this.keyStore.exists()) || (await this.keyCopy.exists())) {
      // Schluessel da, aber nicht zu oeffnen: anderes Windows-Konto oder DPAPI gerade gestoert – nichts anfassen
      throw new BackupError("Der Sicherungsschlüssel lässt sich mit diesem Windows-Konto nicht öffnen. Wurde die Sicherung unter einer anderen Windows-Anmeldung angelegt? "
        + "Dann dort anmelden – oder RideApp neu starten, falls es nur ein kurzer Fehler war.");
    }
    // Kein Schluessel mehr vorhanden: alte Dateien sind nicht zu entschluesseln. Beiseitelegen statt blockieren.
    const old = await this.listUserIds();
    if (old.length) {
      const aside = join(this.dir, `_ohne-schluessel-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}`);
      await mkdir(aside, { recursive: true });
      for (const u of old) await rename(join(this.dir, u), join(aside, u));
      this.notice = "Die bisherige Sicherung war nicht mehr lesbar (Schlüssel fehlte) und wurde beiseitegelegt: "
        + `${aside}. RideApp hat eine neue Sicherung begonnen – deine Fahrten in der App sind davon nicht betroffen.`;
      console.error("Sicherung: Schluessel fehlte, alte Sicherung verschoben nach", aside);
    }
    const k = randomBytes(32), v = { key: k.toString("base64") };
    await this.keyStore.set(v);
    await this.keyCopy.set(v);
    return (this.keyCache = k);
  }

  private userDir(userId: string) {
    if (!ID_RE.test(userId)) throw new BackupError("Ungültige Nutzer-ID");
    return join(this.dir, userId);
  }

  private async seal(aad: string, value: unknown): Promise<Buffer> {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", await this.key(), iv);
    c.setAAD(Buffer.from(aad));
    const enc = Buffer.concat([c.update(gzipSync(Buffer.from(JSON.stringify(value), "utf8"))), c.final()]);
    return Buffer.concat([MAGIC, iv, c.getAuthTag(), enc]);
  }

  private async open<T>(aad: string, buf: Buffer): Promise<T> {
    if (buf.length < 32 || !buf.subarray(0, 4).equals(MAGIC)) throw new BackupError("Keine RideApp-Sicherungsdatei");
    try {
      const d = createDecipheriv("aes-256-gcm", await this.key(), buf.subarray(4, 16));
      d.setAAD(Buffer.from(aad));
      d.setAuthTag(buf.subarray(16, 32));
      return JSON.parse(gunzipSync(Buffer.concat([d.update(buf.subarray(32)), d.final()])).toString("utf8")) as T;
    } catch (e) {
      if (e instanceof BackupError) throw e;
      throw new BackupError("Sicherungsdatei beschädigt oder manipuliert");
    }
  }

  private async writeAtomic(file: string, data: Buffer) {
    const tmp = `${file}.${randomBytes(4).toString("hex")}.tmp`;
    await writeFile(tmp, data, { mode: 0o600 });
    await rename(tmp, file);
  }

  private async readSealed<T>(file: string, aad: string): Promise<T | null> {
    await this.key(); // erst Schluessel klaeren (kann eine unlesbare alte Sicherung beiseitelegen), dann lesen
    let buf: Buffer;
    try { buf = await readFile(file); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return null; throw e; }
    return this.open<T>(aad, buf);
  }

  async listUserIds(): Promise<string[]> {
    try { return (await readdir(this.dir, { withFileTypes: true })).filter((d) => d.isDirectory() && ID_RE.test(d.name)).map((d) => d.name); }
    catch { return []; }
  }

  async index(userId: string): Promise<BackupIndex> {
    const empty: BackupIndex = { userId, profileName: null, lastRun: 0, rides: {} };
    return (await this.readSealed<BackupIndex>(join(this.userDir(userId), "index.rab"), `${userId}/index`)) ?? empty;
  }

  private async saveIndex(userId: string, idx: BackupIndex) {
    await this.writeAtomic(join(this.userDir(userId), "index.rab"), await this.seal(`${userId}/index`, idx));
  }

  async users(): Promise<BackupUser[]> {
    const out: BackupUser[] = [];
    // erst den Schluessel klaeren: eine unlesbare Alt-Sicherung wird dabei beiseitegelegt und nicht mehr gelistet
    try { await this.key(); } catch { return out; }
    for (const id of await this.listUserIds()) {
      try { const i = await this.index(id); out.push({ userId: id, name: i.profileName, rides: Object.keys(i.rides).length, lastRun: i.lastRun }); }
      catch { /* unlesbar (anderes Windows-Konto) – nicht anzeigen */ }
    }
    return out.sort((a, b) => b.lastRun - a.lastRun);
  }

  putRide(userId: string, entry: BackupRideEntry & { sig: string }): Promise<BackupRideMeta> {
    return this.serial(async () => {
      const r = entry.ride as { id: string; name: string; startedAt: number; summary: { durationSec: number }; source: string };
      const dir = join(this.userDir(userId), "rides");
      if (!ID_RE.test(r.id)) throw new BackupError("Ungültige Fahrt-ID");
      await mkdir(dir, { recursive: true });
      await this.writeAtomic(join(dir, `${r.id}.rab`), await this.seal(`${userId}/${r.id}`, { ride: entry.ride, streams: entry.streams, ...(entry.track ? { track: entry.track } : {}) }));
      const idx = await this.index(userId);
      const meta: BackupRideMeta = { id: r.id, name: r.name, startedAt: r.startedAt, durationSec: r.summary.durationSec, source: r.source, sig: entry.sig, savedAt: Date.now() };
      idx.rides[r.id] = meta;
      await this.saveIndex(userId, idx);
      return meta;
    });
  }

  async getRide(userId: string, rideId: string): Promise<BackupRideEntry | null> {
    if (!ID_RE.test(rideId)) throw new BackupError("Ungültige Fahrt-ID");
    return this.readSealed<BackupRideEntry>(join(this.userDir(userId), "rides", `${rideId}.rab`), `${userId}/${rideId}`);
  }

  putProfile(userId: string, profile: Record<string, unknown>): Promise<void> {
    return this.serial(async () => {
      await mkdir(this.userDir(userId), { recursive: true });
      await this.writeAtomic(join(this.userDir(userId), "profile.rab"), await this.seal(`${userId}/profile`, profile));
      const idx = await this.index(userId);
      idx.profileName = typeof profile.name === "string" ? profile.name.slice(0, 80) : null;
      await this.saveIndex(userId, idx);
    });
  }

  getProfile(userId: string): Promise<Record<string, unknown> | null> {
    return this.readSealed(join(this.userDir(userId), "profile.rab"), `${userId}/profile`);
  }

  markRun(userId: string, at = Date.now()): Promise<BackupIndex> {
    return this.serial(async () => {
      await mkdir(this.userDir(userId), { recursive: true });
      const idx = await this.index(userId);
      idx.lastRun = at;
      await this.saveIndex(userId, idx);
      return idx;
    });
  }
}

/** Eingaben aus der Seite pruefen – nur bekannte Felder, plausible Typen. */
export function validateRideEntry(userId: string, rideId: string, b: Record<string, unknown>): BackupRideEntry & { sig: string } {
  const ride = b.ride, streams = b.streams, sig = b.sig;
  const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  if (!ID_RE.test(userId) || !ID_RE.test(rideId)) throw new BackupError("Ungültige ID");
  if (!isObj(ride) || ride.id !== rideId || typeof ride.name !== "string" || typeof ride.startedAt !== "number" || !Number.isFinite(ride.startedAt)
    || !isObj(ride.summary) || typeof ride.summary.durationSec !== "number" || !["live", "outdoor", "import"].includes(String(ride.source))) {
    throw new BackupError("Ungültige Fahrt");
  }
  if (!isObj(streams)) throw new BackupError("Rohdaten fehlen");
  const clean: Record<string, string> = {};
  for (const k of STREAM_KEYS) {
    const v = streams[k];
    if (v === undefined) continue;
    if (typeof v !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(v)) throw new BackupError(`Rohdaten "${k}" ungültig`);
    clean[k] = v;
  }
  if (!clean.power) throw new BackupError("Rohdaten fehlen");
  if (typeof sig !== "string" || !/^[A-Za-z0-9]{1,64}$/.test(sig)) throw new BackupError("Ungültige Signatur");
  const track = b.track;
  if (track !== undefined && !(Array.isArray(track) && track.length >= 2 && track.length <= 200_000
    && track.every((p) => Array.isArray(p) && p.length === 3 && p.every((v) => typeof v === "number" && Number.isFinite(v))))) {
    throw new BackupError("GPS-Spur ungültig");
  }
  return { ride, streams: clean, sig, ...(track ? { track: track as number[][] } : {}) };
}
