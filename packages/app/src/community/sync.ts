import { achievementTimeline, levelFor, shareableAchievement, shareableActivity, shareableAvatar, totals, type AvatarProgress, type RideRecord, type UserProfile } from "@rideapp/core";
import { db, type StoredAchievement } from "../db";
import { desktopApi, isDesktop, type CommunityStatus } from "../desktop/api";

/**
 * Erfolge lokal fuehren und – nur wenn freigegeben – mit der Community abgleichen.
 * Fahrten werden automatisch nur geteilt, wenn sie frisch sind (14 Tage); aeltere bei Bedarf einzeln im Tagebuch.
 */
export const AUTO_SHARE_MAX_AGE_MS = 14 * 86_400_000;
export const COMMUNITY_EVENT = "rideapp:community";

let chain: Promise<unknown> = Promise.resolve();

/**
 * Erfolge aus allen Fahrten neu berechnen und neue speichern. Gibt die neu hinzugekommenen zurueck.
 * Laeufe werden nacheinander ausgefuehrt – so meldet genau ein Lauf jeden neuen Erfolg (kein Verlust bei schnellen Aenderungen).
 */
export function refreshAchievements(profile: UserProfile): Promise<StoredAchievement[]> {
  const run = chain.then(() => computeNewAchievements(profile));
  chain = run.catch(() => {});
  return run;
}

async function computeNewAchievements(profile: UserProfile): Promise<StoredAchievement[]> {
  const rides = await db.rides.toArray();
  const all = achievementTimeline(rides, { weeklyGoal: profile.weeklyGoal ?? null });
  const known = new Set((await db.achievements.toCollection().primaryKeys()) as string[]);
  const fresh = all.filter((a) => !known.has(a.key));
  if (fresh.length) await db.achievements.bulkPut(fresh);
  return fresh;
}

let running: Promise<{ rides: number; achievements: number } | null> | null = null;

/** Profil (Name, Avatar, Level), frische Fahrten und Erfolge mit der Community abgleichen – nur wenn Mitglied und freigegeben. */
export function syncCommunity(profile: UserProfile): Promise<{ rides: number; achievements: number } | null> {
  if (!isDesktop()) return Promise.resolve(null);
  if (running) return running;
  running = (async () => {
    let st: CommunityStatus;
    try { st = await desktopApi.communityStatus(); } catch { return null; }
    if (!st.joined) return null;
    const rides = await db.rides.toArray();
    // Avatar ohne Foto (bleibt lokal); Sondertrikot nur, wenn verdient
    const t = totals(rides);
    const prog: AvatarProgress = { level: levelFor(t.drops).level, rides: t.rides, km: t.distanceKm, gainM: t.gainM, prs: await db.achievements.where("key").startsWith("pr:").count() };
    await desktopApi.communityProfile({ displayName: profile.name || "Fahrer", avatar: shareableAvatar(profile.avatar, prog), level: prog.level }).catch(() => {});
    let nRides = 0, nAch = 0;
    const now = Date.now();
    if (st.settings.shareRides) {
      for (const r of rides) {
        if (r.uploads?.community || now - r.startedAt > AUTO_SHARE_MAX_AGE_MS) continue;
        if (await shareRide(r, st)) nRides++;
      }
    }
    if (st.settings.shareAchievements) {
      for (const a of await db.achievements.toArray()) {
        if (a.sharedAt) continue;
        const s = shareableAchievement(a, now);
        if (!s) continue;
        try { await desktopApi.communityShareAchievement(s); await db.achievements.update(a.key, { sharedAt: now }); nAch++; } catch { /* naechster Lauf */ }
      }
    }
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(COMMUNITY_EVENT));
    return { rides: nRides, achievements: nAch };
  })().finally(() => { running = null; });
  return running;
}

/** Eine Fahrt teilen (auch aeltere, manuell aus dem Tagebuch). */
export async function shareRide(r: RideRecord, st?: CommunityStatus): Promise<boolean> {
  const status = st ?? await desktopApi.communityStatus();
  const a = shareableActivity(r, status.settings);
  if (!a || !status.joined || !status.settings.shareRides) return false;
  try {
    await desktopApi.communityShareActivity(a);
    await db.rides.update(r.id, { uploads: { ...(r.uploads ?? {}), community: { at: Date.now() } } });
    return true;
  } catch { return false; }
}

/** Teilen zuruecknehmen (z. B. beim Loeschen der Fahrt). */
export async function unshareRide(r: RideRecord): Promise<void> {
  if (!r.uploads?.community || !isDesktop()) return;
  try { await desktopApi.communityUnshareActivity(r.id); } catch { /* offline: bleibt geteilt */ }
  const { community: _c, ...rest } = r.uploads;
  await db.rides.update(r.id, { uploads: rest }).catch(() => {});
}
