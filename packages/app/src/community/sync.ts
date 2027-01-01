import { hrForOwnPhone, WORKOUT_LIBRARY, isValidPlan, planDigest, DETAIL_MAX_AGE_MS, achievementTimeline, sanitizeWorkouts, shareableWorkouts, packCurves, levelFor, personalStats, rideDetail, shareableAchievement, shareableActivity, shareableAvatar, totals, type AvatarProgress, type RideDetail, type RideRecord, type UserProfile } from "@rideapp/core";
import { weekGoal, weekTarget } from "../trainings/planWeek";
import { db, getStreams, type StoredAchievement } from "../db";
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
  const all = achievementTimeline(rides, { weeklyGoal: profile.weeklyGoal ?? null, planWeek: (at) => weekTarget(profile, rides, at) });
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
    await syncWorkouts(profile, st).catch(() => { /* naechster Lauf */ });
    if (st.settings.shareDetails) {
      await syncStats(rides, profile, st).catch(() => { /* naechster Lauf */ });
      await syncDetails(rides, st).catch(() => { /* naechster Lauf */ });
      if (st.settings.shareCurves) await syncCurves(st).catch(() => { /* naechster Lauf */ });
    }
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(COMMUNITY_EVENT));
    return { rides: nRides, achievements: nAch };
  })().finally(() => { running = null; });
  return running;
}

/** Kurze Pruefsumme (FNV-1a) – erkennt geaenderte Details (z. B. neue 90-Tage-Werte nach einem Import, HF-Freigabe). */
export function detailSig(d: object): string {
  let h = 0x811c9dc5;
  const s = JSON.stringify(d);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}
const DETAIL_BATCH = 25;
/** Upload-Vermerk am aktuellen Stand der Fahrt ergaenzen (die geladene Liste kann veraltet sein) */
const markUpload = (id: string, u: NonNullable<RideRecord["uploads"]>) => db.rides.where("id").equals(id).modify((r) => { r.uploads = { ...(r.uploads ?? {}), ...u }; });

/**
 * Fahrt-Details fuers Handy abgleichen: alle echten Fahrten der letzten 12 Monate, nur bei Aenderung bzw. wenn sie auf dem
 * Server fehlen (z. B. nach Aus- und Wiedereinschalten). In Paketen zu 25, damit die Anfragen-Begrenzung nicht greift.
 */
export async function syncDetails(rides: RideRecord[], st: CommunityStatus): Promise<number> {
  if (!st.joined || !st.settings.shareDetails) return 0;
  const onServer = new Set((await desktopApi.communityDetailIds()).ids);
  const since = Date.now() - DETAIL_MAX_AGE_MS;
  const todo: { r: RideRecord; d: RideDetail; sig: string }[] = [];
  for (const r of rides) {
    if (r.startedAt < since) continue;
    const d = rideDetail(r, rides, st.settings);
    if (!d) continue;
    const sig = detailSig(d);
    if (onServer.has(r.id) && r.uploads?.details?.sig === sig) continue;
    todo.push({ r, d, sig });
  }
  todo.sort((a, b) => b.r.startedAt - a.r.startedAt); // neueste zuerst
  let n = 0;
  for (let i = 0; i < todo.length; i += DETAIL_BATCH) {
    const chunk = todo.slice(i, i + DETAIL_BATCH);
    await desktopApi.communityPutDetails(chunk.map((x) => x.d));
    const at = Date.now();
    for (const x of chunk) await markUpload(x.r.id, { details: { at, sig: x.sig } });
    n += chunk.length;
  }
  return n;
}

/** Hoechstens so viele Verlaeufe je Abgleich (Rest beim naechsten Lauf) – schont Anfragen-Begrenzung und Leitung */
export const CURVES_PER_SYNC = 40;
/** Stand der Freigaben, mit dem ein Verlauf hochgeladen wurde (aendert er sich, wird neu hochgeladen) */
export const curveSig = (p: CommunityStatus["settings"]) => `${p.shareCurvesHr ? "h" : "-"}${p.curvesConnected ? "c" : "-"}${p.shareHr ? "s" : "-"}`;

/**
 * Verlaeufe (1 Hz) zu den Fahrten mit Details hochladen: Leistung, Kadenz, Tempo, Hoehe, HF nur mit eigener Freigabe.
 * Nur was auf dem Server fehlt oder mit anderen Freigaben hochgeladen wurde; neueste zuerst, je Lauf begrenzt.
 */
export async function syncCurves(st: CommunityStatus): Promise<number> {
  if (!st.joined || !st.settings.shareDetails || !st.settings.shareCurves) return 0;
  const withDetails = new Set((await desktopApi.communityDetailIds()).ids);
  const onServer = new Set((await desktopApi.communityCurveIds()).ids);
  const sig = curveSig(st.settings);
  const todo = (await db.rides.toArray())
    .filter((r) => withDetails.has(r.id) && !(onServer.has(r.id) && r.uploads?.curves?.sig === sig))
    .sort((a, b) => b.startedAt - a.startedAt).slice(0, CURVES_PER_SYNC);
  let n = 0;
  for (const r of todo) {
    const s = await getStreams(r.id);
    const c = s && packCurves(r.id, r.startedAt, s, { power: true, cadence: true, hr: !!st.settings.shareCurvesHr });
    if (!c) continue;
    // Eine abgelehnte Fahrt darf die uebrigen nicht aufhalten (naechster Lauf versucht sie erneut)
    try { await desktopApi.communityPutCurves(c); } catch (e) { console.warn("Verlauf nicht hochgeladen:", (e as Error).message); continue; }
    await markUpload(r.id, { curves: { at: Date.now(), sig } });
    n++;
  }
  return n;
}

/** Zuletzt hochgeladene Statistik (Pruefsumme, Server, Zeitpunkt) – lokal, nur zum Vermeiden unnoetiger Uploads. */
export const STATS_SIG_KEY = "rideapp.community.statsSig.v1";
const STATS_REFRESH_MS = 24 * 3600_000;
export const forgetStatsUpload = () => { try { localStorage.removeItem(STATS_SIG_KEY); } catch { /* egal */ } };

/**
 * Persoenliche Statistik fuers Handy (Tagessummen, Level, Einheiten aus dem Profil). Nur bei Aenderung, anderem Server
 * oder spaetestens taeglich (falls der Server sie verloren hat).
 */
export async function syncStats(rides: RideRecord[], profile: UserProfile, st: CommunityStatus): Promise<boolean> {
  if (!st.joined || !st.settings.shareDetails) return false;
  const now = Date.now();
  const s = personalStats(rides, { ...profile, weeklyGoal: weekGoal(profile, rides, now).goal ?? undefined }, now, isValidPlan(profile.plan) ? planDigest(profile.plan, rides, WORKOUT_LIBRARY, now) : null, { hr: hrForOwnPhone(st.settings) });
  const sig = detailSig(s);
  let last: { sig?: string; url?: string; at?: number } = {};
  try { last = JSON.parse(localStorage.getItem(STATS_SIG_KEY) ?? "{}"); } catch { /* neu */ }
  if (last.sig === sig && last.url === st.url && Date.now() - (last.at ?? 0) < STATS_REFRESH_MS) return false;
  await desktopApi.communityPutStats(s);
  try { localStorage.setItem(STATS_SIG_KEY, JSON.stringify({ sig, url: st.url, at: Date.now() })); } catch { /* egal */ }
  return true;
}

/** Nur die Statistik abgleichen (Trainingsplan gestartet, angepasst oder beendet; neuer Tag) – leise, ohne Fahrten und Erfolge. */
export async function syncStatsNow(getProfile: () => UserProfile): Promise<boolean> {
  if (!isDesktop()) return false;
  if (running) await running; // ein laufender Abgleich koennte sonst einen aelteren Stand danach schreiben
  return syncStats(await db.rides.toArray(), getProfile(), await desktopApi.communityStatus());
}

/** Eine Fahrt teilen (auch aeltere, manuell aus dem Tagebuch). */
export async function shareRide(r: RideRecord, st?: CommunityStatus): Promise<boolean> {
  const status = st ?? await desktopApi.communityStatus();
  const a = shareableActivity(r, status.settings);
  if (!a || !status.joined || !status.settings.shareRides) return false;
  try {
    await desktopApi.communityShareActivity(a);
    await markUpload(r.id, { community: { at: Date.now() } });
    return true;
  } catch { return false; }
}

/** Teilen zuruecknehmen (z. B. beim Loeschen der Fahrt). */
export async function unshareRide(r: RideRecord): Promise<void> {
  if (!isDesktop()) return;
  if (r.uploads?.details) await desktopApi.communityDeleteDetail(r.id).catch(() => { /* offline: verfaellt nach 400 Tagen */ });
  if (!r.uploads?.community) return;
  try { await desktopApi.communityUnshareActivity(r.id); } catch { /* offline: bleibt geteilt */ }
  const { community: _c, ...rest } = r.uploads;
  await db.rides.update(r.id, { uploads: rest }).catch(() => {});
}

const WORKOUTS_SIG_KEY = "rideapp.sharedWorkouts.v1";
/**
 * Geteilte eigene Trainings abgleichen: nur die mit Haken „Mit Verbundenen teilen“, nur Name/Beschreibung/Kollektion/Schritte (% FTP).
 * Nur bei Aenderung (Pruefsumme je Community-Adresse); keine geteilten mehr → auf dem Server zuruecknehmen.
 */
export async function syncWorkouts(profile: UserProfile, st: CommunityStatus): Promise<number | null> {
  if (!st.joined) return null;
  const list = shareableWorkouts(sanitizeWorkouts(profile.customWorkouts));
  const sig = `${st.url ?? ""}|${detailSig(list)}`;
  let last: string | null = null;
  try { last = localStorage.getItem(WORKOUTS_SIG_KEY); } catch { /* neu */ }
  if (last === sig) return null;
  if (list.length) await desktopApi.communityPutWorkouts(list);
  else if (last !== null) await desktopApi.communityDeleteWorkouts();
  try { localStorage.setItem(WORKOUTS_SIG_KEY, sig); } catch { /* egal */ }
  return list.length;
}
/** Nach dem Setzen/Entfernen eines Teilen-Hakens sofort abgleichen (ohne auf den naechsten Lauf zu warten) */
export async function shareWorkoutsNow(profile: UserProfile): Promise<number | null> {
  if (!isDesktop()) return null;
  const st = await desktopApi.communityStatus();
  return syncWorkouts(profile, st);
}
