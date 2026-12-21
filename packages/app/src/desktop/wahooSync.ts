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

/** Neue Wahoo-Workouts seit dem letzten Import abholen (erste Seite = neueste 30). */
export async function syncWahoo(profile: UserProfile, opts: { onlyNew?: boolean } = {}): Promise<SyncResult> {
  const res: SyncResult = { imported: [], skipped: 0, errors: [] };
  const st = await desktopApi.status();
  if (!st.wahoo.connected) return res;
  const since = opts.onlyNew ? st.wahoo.settings.lastImport : 0;
  const { workouts } = await desktopApi.wahooWorkouts(1);
  let newest = st.wahoo.settings.lastImport;
  for (const w of workouts) {
    const t = Date.parse(w.starts);
    if (!w.hasFile || (since && t <= since)) { res.skipped++; continue; }
    try {
      const rec = await importWahooWorkout(w, profile);
      if (rec) res.imported.push(rec); else res.skipped++;
      newest = Math.max(newest, t);
    } catch (e) { res.errors.push(`${w.name}: ${(e as Error).message}`); }
  }
  if (newest > st.wahoo.settings.lastImport) await desktopApi.wahooSettings({ lastImport: newest });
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
