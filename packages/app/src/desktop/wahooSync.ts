import { importActivityFile, type RideRecord, type UserProfile } from "@rideapp/core";
import { hasExternal, saveOutdoorRide } from "../db";
import { desktopApi, isDesktop, type WahooWorkout } from "./api";

const b64ToBytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

/** Laedt ein Wahoo-Workout (FIT) und legt es im Tagebuch ab. null = schon vorhanden. */
export async function importWahooWorkout(w: WahooWorkout, profile: UserProfile): Promise<RideRecord | null> {
  if (await hasExternal("wahoo", String(w.id))) return null;
  const { fitBase64 } = await desktopApi.wahooFit(w.id);
  const act = importActivityFile(`${w.name}.fit`, b64ToBytes(fitBase64), "wahoo");
  act.name = w.name || act.name;
  return saveOutdoorRide(act, profile, { kind: "wahoo", id: String(w.id) });
}

export interface SyncResult { imported: RideRecord[]; skipped: number; errors: string[] }

/** Hoechstens so viele Seiten (je 30) werden beim Nachholen gelesen */
const MAX_PAGES = 10;

/**
 * Neue Wahoo-Workouts seit dem letzten Import abholen. Bei onlyNew wird weitergeblaettert, bis aeltere Workouts kommen.
 * Der Merker „zuletzt importiert“ rueckt nie ueber ein fehlgeschlagenes Workout hinaus – es wird beim naechsten Mal erneut versucht.
 */
export async function syncWahoo(profile: UserProfile, opts: { onlyNew?: boolean } = {}): Promise<SyncResult> {
  const res: SyncResult = { imported: [], skipped: 0, errors: [] };
  const st = await desktopApi.status();
  if (!st.wahoo.connected) return res;
  const since = opts.onlyNew ? st.wahoo.settings.lastImport : 0;
  let newest = st.wahoo.settings.lastImport;
  let oldestFailed = Infinity;
  for (let page = 1; page <= (since ? MAX_PAGES : 1); page++) {
    const { workouts } = await desktopApi.wahooWorkouts(page);
    let older = false;
    for (const w of workouts) {
      const t = Date.parse(w.starts);
      if (since && t <= since) { older = true; res.skipped++; continue; }
      if (!w.hasFile) { res.skipped++; continue; }
      try {
        const rec = await importWahooWorkout(w, profile);
        if (rec) res.imported.push(rec); else res.skipped++;
        if (Number.isFinite(t)) newest = Math.max(newest, t);
      } catch (e) {
        res.errors.push(`${w.name}: ${(e as Error).message}`);
        if (Number.isFinite(t)) oldestFailed = Math.min(oldestFailed, t);
      }
    }
    if (older || workouts.length < 30) break;
  }
  const mark = Math.min(newest, oldestFailed - 1);
  if (mark > st.wahoo.settings.lastImport) await desktopApi.wahooSettings({ lastImport: mark });
  return res;
}

/** Beim App-Start: automatisch importieren, falls eingeschaltet. */
export async function autoSyncWahoo(profile: UserProfile): Promise<SyncResult | null> {
  if (!isDesktop()) return null;
  try {
    const st = await desktopApi.status();
    if (!st.wahoo.connected || !st.wahoo.settings.autoImport) return null;
    return await syncWahoo(profile, { onlyNew: true });
  } catch { return null; }
}
