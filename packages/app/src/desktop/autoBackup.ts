import { defaultProfile, type RideRecord, type UserProfile, type UserRoute } from "@rideapp/core";
import { db } from "../db";
import { encodeStreams, importRides, importRoutes, rideSig } from "../backup";
import { desktopApi, isDesktop, type BackupIndex } from "./api";

/**
 * Automatische Sicherung ueber den lokalen Dienst (%APPDATA%\RideApp\backups, verschluesselt per DPAPI-Schluessel).
 * Laeuft beim Start, nach jeder Fahrt und alle 24 h. Uebertragen werden nur neue oder geaenderte Fahrten.
 * In der App geloeschte Fahrten bleiben in der Sicherung und koennen wieder eingespielt werden.
 */

export const BACKUP_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const BACKUP_EVENT = "rideapp:backup";

/** Echte Fahrten sichern – Demo-Daten nicht. */
export const shouldBackup = (r: RideRecord) => r.source !== "demo";

export interface BackupRunResult { saved: number; total: number; lastRun: number; failed: number }

let running: Promise<BackupRunResult> | null = null;

/** Ein Sicherungslauf (nie parallel). */
export function runBackup(profile: UserProfile): Promise<BackupRunResult> {
  if (running) return running;
  running = (async () => {
    const idx = await desktopApi.backupIndex(profile.id);
    const known = new Map((Array.isArray(idx.rides) ? idx.rides : []).map((m) => [m.id, m.sig]));
    const rides = (await db.rides.toArray()).filter(shouldBackup);
    // Frisches Profil ohne eigene Fahrten: keinen leeren Ordner anlegen (sonst verwirrend beim Wieder-Koppeln)
    if (rides.length === 0 && known.size === 0) return { saved: 0, total: 0, lastRun: idx.lastRun, failed: 0 };
    let saved = 0, failed = 0;
    for (const r of rides) {
      const t = await db.tracks.get(r.id);
      const sig = rideSig(r) + (t ? "t" : ""); // mit GPS-Spur einmal neu sichern
      if (known.get(r.id) === sig) continue;
      const s = await db.streams.get(r.id); // gespeichertes Format (Typed Arrays), wie die manuelle Sicherung
      if (!s) { failed++; continue; }
      try { await desktopApi.backupPutRide(profile.id, { ride: r, streams: encodeStreams(s), sig, ...(t ? { track: t.track } : {}) }); saved++; }
      catch { failed++; }
    }
    // Profil samt eigenen Strecken (Planung, Outdoor nachfahren)
    await desktopApi.backupPutProfile(profile.id, { ...profile, routes: await db.routes.toArray() });
    const done = await desktopApi.backupDone(profile.id);
    const res = { saved, total: done.rides, lastRun: done.lastRun, failed };
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(BACKUP_EVENT, { detail: res }));
    return res;
  })().finally(() => { running = null; });
  return running;
}

/** Sicherung, falls Desktop-Dienst vorhanden und Auto-Sicherung eingeschaltet. Fehler werden geschluckt (naechster Lauf). */
export async function autoBackup(profile: UserProfile, opts: { onlyIfDue?: boolean } = {}): Promise<BackupRunResult | null> {
  if (!isDesktop()) return null;
  try {
    const st = await desktopApi.status();
    if (st.backup && !st.backup.settings.auto) return null;
    if (opts.onlyIfDue) {
      const idx = await desktopApi.backupIndex(profile.id);
      if (Date.now() - idx.lastRun < BACKUP_INTERVAL_MS) return null;
    }
    return await runBackup(profile);
  } catch { return null; }
}

/** Fahrten, die nur noch in der Sicherung liegen (z. B. versehentlich geloescht). */
export async function missingRides(idx: BackupIndex) {
  const local = new Set((await db.rides.toCollection().primaryKeys()) as string[]);
  return (Array.isArray(idx.rides) ? idx.rides : []).filter((m) => !local.has(m.id));
}

/** Fahrten aus der Sicherung wieder einspielen (alle fehlenden oder nur die angegebenen). */
export async function restoreFromBackup(userId: string, ids?: string[]): Promise<{ added: number; skipped: number }> {
  const idx = await desktopApi.backupIndex(userId);
  const want = (await missingRides(idx)).filter((m) => !ids || ids.includes(m.id));
  const list: unknown[] = [], streams: Record<string, unknown> = {}, tracks: Record<string, unknown> = {};
  let skipped = 0;
  for (const m of want) {
    try { const e = await desktopApi.backupGetRide(userId, m.id); list.push(e.ride); streams[m.id] = e.streams; if (e.track) tracks[m.id] = e.track; }
    catch { skipped++; }
  }
  const r = await importRides(list, streams, tracks);
  return { added: r.added, skipped: skipped + r.skipped };
}

/** Profil einer Sicherung holen (fuer „Profil wieder koppeln“ nach einem Browser-Reset). */
export async function backupProfile(userId: string): Promise<UserProfile | null> {
  const { profile } = await desktopApi.backupGetProfile(userId);
  const { routes: _routes, ...p } = (profile ?? {}) as Partial<UserProfile> & { routes?: unknown };
  return p.id === userId && typeof p.weightKg === "number" ? { ...defaultProfile(), ...p, id: userId } as UserProfile : null;
}

/** Eigene Strecken aus der Sicherung eines Profils wieder einspielen (vorhandene bleiben). */
export async function restoreRoutesFromBackup(userId: string): Promise<number> {
  const { profile } = await desktopApi.backupGetProfile(userId);
  const routes = (profile as { routes?: unknown } | null)?.routes;
  return Array.isArray(routes) ? importRoutes(routes as UserRoute[]) : 0;
}
