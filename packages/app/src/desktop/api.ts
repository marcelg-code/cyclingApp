import type { LiveUpdate, OsmFeature, OsmWay, PersonalStats, RideDetail, WeatherHour } from "@rideapp/core";
/**
 * Client fuer den lokalen RideApp-Dienst (nur in der Desktop-App vorhanden).
 * Der Browser kennt nur ein Sitzungs-Token fuer 127.0.0.1 – Strava-Secret und -Tokens bleiben im Dienst.
 */

export interface StravaSettings { autoUpload: boolean; includeHr: boolean; hideFromHome: boolean }
export interface DesktopStatus {
  app: { name: string; version: string };
  strava: {
    configured: boolean;
    clientId: string | null;
    connected: boolean;
    athlete: string | null;
    scopeOk: boolean;
    redirectUri: string;
    settings: StravaSettings;
  };
  wahoo: WahooStatus;
  backup?: { dir: string; settings: { auto: boolean } };
  community?: CommunityStatus;
  intervals?: { connected: boolean; athlete: string | null };
  zwift?: { folder: string | null; custom: string };
}

// ---------- Import-Quellen ----------
/** Geplante Einheit aus dem intervals.icu-Kalender (auch von TrainingPeaks synchronisiert) */
export interface IntervalsPlanned { id: string; name: string; date: string; description: string; durationSec: number; load: number | null; type: string; zwo: string | null }
export interface IntervalsActivity { id: string; name: string; startedAt: number; type: string; source: string; durationSec: number; distanceKm: number; avgWatts: number | null; downloadable: boolean }
export interface ZwiftFileInfo { name: string; size: number; mtime: number }

// ---------- Community ----------
export interface CommunityPrefs { shareRides: boolean; shareAchievements: boolean; shareHr: boolean; shareWkg: boolean; shareImported: boolean; shareLive: boolean; liveWatts: boolean; shareDetails?: boolean;
  /** Verlaeufe am Handy (Leistung, Kadenz, Tempo, Hoehe) */ shareCurves?: boolean; /** HF-Verlauf mit hochladen */ shareCurvesHr?: boolean; /** Verbundene sehen Verlaeufe geteilter Fahrten */ curvesConnected?: boolean }
/** Am Handy/im Browser ansehen: einmaliger Kopplungscode und verbundene Geraete (nur lesen) */
export interface WebPairing { code: string; expiresAt: number; ttlSec: number; url: string }
export interface WebSessionInfo { id: string; label: string; createdAt: number; lastUsed: number; expiresAt: number }
export interface CommunityStatus { joined: boolean; url: string | null; communityId: string | null; settings: CommunityPrefs;
  /** Verwalter-Schluessel liegt im Dienst (die Rolle prueft der Server bei jeder Aktion) */ owner?: boolean;
  /** offene Beitrittsanfrage (ohne Code) – nur Pruefwort und Zeiten, der Schluessel bleibt im Dienst */
  request?: JoinRequestInfo | null }
export interface JoinRequestInfo { url: string; check: string; displayName: string; createdAt: number; expiresAt: number }
export type JoinRequestPoll =
  | { status: "none" | "rejected" | "expired" }
  | { status: "pending"; check: string; expiresAt: number }
  | (CommunityStatus & { status: "approved"; recoveryCode: string });
export interface OwnerJoinRequest { id: string; displayName: string; avatar: CommunityAvatar; message?: string; check: string; createdAt: number; expiresAt: number }
/** Was fuer dich freigeschaltet ist (vom Server, nach Kreis) */
export interface CommunityFeatures { feed: boolean; live: boolean; details: boolean; web: boolean }
export interface CommunityMe { communityId: string; publicId: string; displayName: string; role?: "owner" | "member"; active?: boolean; features?: CommunityFeatures }
export type CircleVisibility = "all" | "circle";
export interface OwnerCircle { id: string; name: string; createdAt: number; features: CommunityFeatures; visibility: CircleVisibility; suspended: boolean; members: number }
export interface OwnerInvite { code: string; circleId: string; note?: string; createdAt: number; expiresAt?: number; uses: number; maxUses: number }
export interface OwnerMember { publicId: string; displayName: string; avatar: CommunityAvatar; level: number; circleId: string; joinedAt: number; lastSeen: number; isOwner: boolean }
export interface OwnerOverview { circles: OwnerCircle[]; invites: OwnerInvite[]; members: OwnerMember[]; requests?: OwnerJoinRequest[]; requestsOpen?: boolean; limits: { circles: number; openInvites: number; inviteUses: number; inviteDays: number } }
export interface CommunityAvatar { style?: "emoji" | "initials" | "rider"; emoji?: string; color: string; rider?: import("@rideapp/core").RiderLook }
export interface CommunityAuthor { publicId: string; displayName: string; avatar: CommunityAvatar; level: number }
export interface CommunityActivity {
  clientId: string; startedAt: number; name: string; category: string; kind: "indoor" | "outdoor" | "import"; app?: string;
  durationSec: number; distanceKm: number; gainM: number; avgPower: number; np: number; tss: number; drops: number; avgHr?: number; wkg?: number;
}
export interface CommunityAchievement { key: string; at: number; kind: string; icon: string; title: string; detail?: string }
export type FeedItem =
  | { type: "activity"; at: number; author: CommunityAuthor; activity: CommunityActivity }
  | { type: "achievement"; at: number; author: CommunityAuthor; achievement: CommunityAchievement };
export interface CommunityMember extends CommunityAuthor { joinedAt: number; isMe: boolean; admin?: boolean; following: boolean; connected?: boolean; week: { rides: number; hours: number; km: number }; total: { rides: number } }
/**
 * Gemeinsam fahren: verbundener Mitfahrer (Werte wie gesendet, ageSec = Alter beim Abruf).
 * Vor der eigenen Fahrt liefert der Server nur Name, Art und Strecke – dann fehlen km/kmh/sec/ageSec.
 */
export type LiveRider = Pick<LiveUpdate, "mode" | "paused" | "name" | "route"> & Partial<Pick<LiveUpdate, "km" | "kmh" | "sec" | "watts">> & { author: CommunityAuthor; ageSec?: number };
/** Mitfahrer mit Werten (waehrend der eigenen Fahrt) */
export const hasValues = (r: LiveRider): r is LiveRider & { km: number; kmh: number; sec: number; ageSec: number } => typeof r.km === "number" && typeof r.kmh === "number";
export interface LiveBoardView { sharing: boolean; riders: LiveRider[]; waves: { author: CommunityAuthor; at: number }[] }
export interface LeaderRow { author: CommunityAuthor; value: number }
export interface CommunityDashboard {
  weekStart: number; members: number; activeMembers: number; me: CommunityAuthor;
  totals: { rides: number; hours: number; km: number; gainM: number };
  leaderboard: { hours: LeaderRow[]; km: LeaderRow[]; tss: LeaderRow[] };
  recentAchievements: { author: CommunityAuthor; achievement: CommunityAchievement }[];
}
export interface WahooStatus { configured: boolean; clientId: string | null; connected: boolean; redirectUri: string; settings: { autoImport: boolean; lastImport: number; routes?: boolean; bridge?: string }; routesAllowed?: boolean; localRedirectUri?: string; defaultBridge?: string }
export interface WahooWorkout { id: number; name: string; starts: string; minutes: number; hasFile: boolean; distanceM: number | null }
export interface UploadResult { uploadId: string; activityId: string | null; status: string; error: string | null; duplicate: boolean }

export interface BackupRideMeta { id: string; name: string; startedAt: number; durationSec: number; source: string; sig: string; savedAt: number }
export interface BackupIndex { userId: string; profileName: string | null; lastRun: number; rides: BackupRideMeta[]; /** alte, unlesbare Sicherung wurde beiseitegelegt */ notice?: string }
export interface BackupUser { userId: string; name: string | null; rides: number; lastRun: number }
export interface BackupRideEntry { ride: unknown; streams: Record<string, string>; track?: [number, number, number][] }

export class DesktopApiError extends Error {
  constructor(message: string, readonly status: number, readonly retryable = false) { super(message); }
}

/** Sitzungs-Token, das der lokale Dienst in index.html einbettet. Fehlt es, laeuft die App ohne Dienst (z.B. pnpm dev). */
export function sessionToken(): string | null {
  if (typeof document === "undefined") return null;
  return document.querySelector<HTMLMetaElement>('meta[name="rideapp-session"]')?.content || null;
}
export const isDesktop = () => sessionToken() !== null;

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = sessionToken();
  if (!token) throw new DesktopApiError("Nur in der Desktop-App verfügbar", 0);
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      credentials: "same-origin",
      headers: { "X-RideApp-Session": token, ...(init.body ? { "Content-Type": "application/json" } : {}), ...(init.headers ?? {}) },
    });
  } catch {
    throw new DesktopApiError("Lokaler Dienst nicht erreichbar – läuft RideApp noch?", 0, true);
  }
  const body = (await res.json().catch(() => ({}))) as T & { error?: string; retryable?: boolean };
  if (!res.ok) throw new DesktopApiError(body.error ?? `Fehler ${res.status}`, res.status, !!body.retryable);
  return body;
}

/** Selbst-Update: Stand im Dienst */
export interface UpdateStatus {
  current: string; latest: string | null; sizeBytes: number; changes: { version: string; publishedAt: number; notes: string }[];
  checkedAt: number | null; auto: boolean; canInstall: boolean; phase: "idle" | "downloading" | "verifying" | "installing" | "restarting"; progress: number; error: string | null; page: string;
}
/** Umzug ins eigene Browser-Profil: Stand im Dienst */
export interface MoveInfo { state: "idle" | "collecting" | "ready" | "done"; parts: number; counts: Record<string, number> }
const post = (body: unknown = {}): RequestInit => ({ method: "POST", body: JSON.stringify(body) });

export const desktopApi = {
  update: (force = false) => call<UpdateStatus>(`/api/update${force ? "?check=1" : ""}`),
  updateInstall: (version: string) => call<UpdateStatus>("/api/update/install", post({ version })),
  updateSettings: (auto: boolean) => call<UpdateStatus>("/api/update/settings", { method: "PUT", body: JSON.stringify({ auto }) }),
  moveInfo: () => call<MoveInfo>("/api/move"),
  moveStart: () => call<MoveInfo>("/api/move/start", post()),
  movePutPart: (n: number, data: string) => call<{ ok: boolean }>("/api/move/part", post({ n, data })),
  moveReady: (parts: number, counts: Record<string, number>) => call<MoveInfo>("/api/move/ready", post({ parts, counts })),
  moveGetPart: (n: number) => call<{ data: string }>(`/api/move/part?n=${n}`),
  moveDone: (counts: Record<string, number>) => call<MoveInfo>("/api/move/done", post({ counts })),
  windowOpen: () => call<{ ok: boolean }>("/api/window/open", post()),
  status: () => call<DesktopStatus>("/api/status"),
  saveCredentials: (clientId: string, clientSecret: string) =>
    call<DesktopStatus>("/api/strava/credentials", { method: "PUT", body: JSON.stringify({ clientId, clientSecret }) }),
  forgetStrava: () => call<DesktopStatus & { revoked: boolean }>("/api/strava/credentials", { method: "DELETE" }),
  saveSettings: (s: Partial<StravaSettings>) => call<DesktopStatus>("/api/strava/settings", { method: "PUT", body: JSON.stringify(s) }),
  authorizeUrl: () => call<{ url: string }>("/api/strava/authorize", { method: "POST", body: "{}" }),
  disconnect: () => call<DesktopStatus & { revoked: boolean }>("/api/strava/disconnect", { method: "POST", body: "{}" }),
  upload: (p: { externalId: string; name: string; description?: string; trainer: boolean; tcx: string }) =>
    call<UploadResult>("/api/strava/upload", { method: "POST", body: JSON.stringify(p) }),
  wahooSetClient: (clientId: string) => call<DesktopStatus>("/api/wahoo/client", { method: "PUT", body: JSON.stringify({ clientId }) }),
  wahooForget: () => call<DesktopStatus & { revoked: boolean }>("/api/wahoo/client", { method: "DELETE" }),
  wahooAuthorizeUrl: () => call<{ url: string }>("/api/wahoo/authorize", { method: "POST", body: "{}" }),
  wahooDisconnect: () => call<DesktopStatus & { revoked: boolean }>("/api/wahoo/disconnect", { method: "POST", body: "{}" }),
  wahooSettings: (s: Partial<{ autoImport: boolean; lastImport: number; routes: boolean; bridge: string }>) => call<DesktopStatus>("/api/wahoo/settings", { method: "PUT", body: JSON.stringify(s) }),
  wahooWorkouts: (page = 1) => call<{ workouts: WahooWorkout[]; total: number }>(`/api/wahoo/workouts?page=${page}`),
  backupUsers: () => call<{ dir: string; users: BackupUser[]; notice?: string }>("/api/backup"),
  backupSettings: (s: { auto: boolean }) => call<DesktopStatus>("/api/backup/settings", { method: "PUT", body: JSON.stringify(s) }),
  backupIndex: (userId: string) => call<BackupIndex>(`/api/backup/${encodeURIComponent(userId)}`),
  backupPutRide: (userId: string, entry: BackupRideEntry & { ride: { id: string }; sig: string }) =>
    call<BackupRideMeta>(`/api/backup/${encodeURIComponent(userId)}/rides/${encodeURIComponent(entry.ride.id)}`, { method: "PUT", body: JSON.stringify(entry) }),
  backupGetRide: (userId: string, rideId: string) => call<BackupRideEntry>(`/api/backup/${encodeURIComponent(userId)}/rides/${encodeURIComponent(rideId)}`),
  backupPutProfile: (userId: string, profile: unknown) => call<{ ok: true }>(`/api/backup/${encodeURIComponent(userId)}/profile`, { method: "PUT", body: JSON.stringify({ profile }) }),
  backupGetProfile: (userId: string) => call<{ profile: unknown }>(`/api/backup/${encodeURIComponent(userId)}/profile`),
  backupDone: (userId: string) => call<{ lastRun: number; rides: number }>(`/api/backup/${encodeURIComponent(userId)}/done`, { method: "POST", body: "{}" }),
  wahooUploadRoute: (r: { name: string; externalId: string; fitBase64: string; distance: number; ascent: number; descent: number; startLat: number; startLng: number }) =>
    call<{ id: string }>("/api/wahoo/routes", { method: "POST", body: JSON.stringify(r) }),
  /** Rennrad-Route zwischen Pins (BRouter ueber den lokalen Dienst) */
  /** `surfaces` = erlaubte Untergruende (fehlt = alle) */
  planRoute: (points: [number, number][], profile: "fastbike" | "trekking" = "fastbike", surfaces?: string[]) =>
    call<{ gpx: string }>("/api/map/route", { method: "POST", body: JSON.stringify(surfaces ? { points, profile, surfaces } : { points, profile }) }),
  /** Stundenwetter (Open-Meteo) fuer Ort + 1–2 UTC-Tage; der Dienst rundet den Ort auf ~1 km */
  outdoorWeather: (b: { lat: number; lon: number; start: string; end: string }) =>
    call<{ source: "forecast" | "archive"; hours: WeatherHour[] }>("/api/outdoor/weather", { method: "POST", body: JSON.stringify(b) }),
  /** OSM-Wege entlang der Linie (ohne Start/Ziel, siehe surfaceQueryLine) */
  outdoorSurface: (line: [number, number][]) =>
    call<{ ways: OsmWay[] }>("/api/outdoor/surface", { method: "POST", body: JSON.stringify({ line }) }),
  /** Gebaeude, Wahrzeichen, Flaechen entlang der Linie fuer die virtuelle Welt (ohne Start/Ziel, siehe surroundingsQueryLine) */
  outdoorSurroundings: (line: [number, number][]) =>
    call<{ features: OsmFeature[] }>("/api/outdoor/surroundings", { method: "POST", body: JSON.stringify({ line }) }),
  communityStatus: () => call<CommunityStatus>("/api/community/status"),
  communityJoin: (b: { url: string; invite: string; displayName: string; avatar?: CommunityAvatar }) =>
    call<CommunityStatus & { recoveryCode: string }>("/api/community/join", { method: "POST", body: JSON.stringify(b) }),
  communityRecover: (b: { url: string; communityId: string; recoveryCode: string }) =>
    call<CommunityStatus & { recoveryCode: string }>("/api/community/recover", { method: "POST", body: JSON.stringify(b) }),
  communityLeave: () => call<CommunityStatus & { deleted: boolean }>("/api/community/leave", { method: "POST", body: "{}" }),
  communityNewRecovery: () => call<{ recoveryCode: string }>("/api/community/recovery", { method: "POST", body: "{}" }),
  communityProfile: (b: { displayName?: string; avatar?: CommunityAvatar; level?: number }) =>
    call<{ ok: true }>("/api/community/profile", { method: "PUT", body: JSON.stringify(b) }),
  communitySettings: (s: Partial<CommunityPrefs>) => call<CommunityStatus>("/api/community/settings", { method: "PUT", body: JSON.stringify(s) }),
  communityFeed: (scope: "all" | "following", before?: number) => call<{ items: FeedItem[] }>(`/api/community/feed?scope=${scope}${before ? `&before=${before}` : ""}`),
  communityMembers: () => call<{ members: CommunityMember[] }>("/api/community/members"),
  communityMe: () => call<CommunityMe>("/api/community/me"),
  // Verwaltung (nur Verwalter; der Schluessel bleibt im Dienst)
  communityRequest: (b: { url: string; displayName: string; message?: string; avatar?: CommunityAvatar }) =>
    call<CommunityStatus>("/api/community/request", { method: "POST", body: JSON.stringify(b) }),
  communityRequestPoll: () => call<JoinRequestPoll>("/api/community/request"),
  communityRequestCancel: () => call<CommunityStatus>("/api/community/request", { method: "DELETE" }),
  ownerApproveRequest: (id: string, circleId: string) => call<{ approved: true }>(`/api/community/owner/requests/${encodeURIComponent(id)}/approve`, { method: "POST", body: JSON.stringify({ circleId }) }),
  ownerRejectRequest: (id: string) => call<{ rejected: true }>(`/api/community/owner/requests/${encodeURIComponent(id)}/reject`, { method: "POST", body: "{}" }),
  ownerSettings: (s: { requestsOpen: boolean }) => call<{ requestsOpen: boolean }>("/api/community/owner/settings", { method: "PATCH", body: JSON.stringify(s) }),
  ownerClaim: (code: string) => call<CommunityStatus>("/api/community/owner/claim", { method: "POST", body: JSON.stringify({ code }) }),
  ownerForget: () => call<CommunityStatus>("/api/community/owner/forget", { method: "POST", body: "{}" }),
  ownerOverview: () => call<OwnerOverview>("/api/community/owner/overview"),
  ownerCreateCircle: (c: { name: string; features: CommunityFeatures; visibility: CircleVisibility }) => call<OwnerCircle>("/api/community/owner/circles", { method: "POST", body: JSON.stringify(c) }),
  ownerUpdateCircle: (id: string, c: Partial<{ name: string; features: CommunityFeatures; visibility: CircleVisibility; suspended: boolean }>) =>
    call<OwnerCircle>(`/api/community/owner/circles/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(c) }),
  ownerDeleteCircle: (id: string, confirm: string) => call<{ removed: number }>(`/api/community/owner/circles/${encodeURIComponent(id)}`, { method: "DELETE", body: JSON.stringify({ confirm }) }),
  ownerCreateInvite: (i: { circleId: string; maxUses: number; days: number; note?: string }) => call<OwnerInvite>("/api/community/owner/invites", { method: "POST", body: JSON.stringify(i) }),
  ownerRevokeInvite: (code: string) => call<{ revoked: boolean }>(`/api/community/owner/invites/${encodeURIComponent(code)}`, { method: "DELETE" }),
  ownerMoveMember: (publicId: string, circleId: string) => call<{ ok: true }>(`/api/community/owner/members/${encodeURIComponent(publicId)}`, { method: "PATCH", body: JSON.stringify({ circleId }) }),
  ownerRemoveMember: (publicId: string) => call<{ removed: boolean }>(`/api/community/owner/members/${encodeURIComponent(publicId)}`, { method: "DELETE" }),
  communityDashboard: () => call<CommunityDashboard>("/api/community/dashboard"),
  communityFollow: (publicId: string, on: boolean) => call<{ following: boolean }>(`/api/community/follow/${encodeURIComponent(publicId)}`, { method: on ? "PUT" : "DELETE" }),
  communityShareActivity: (a: CommunityActivity) => call<{ ok: true }>(`/api/community/activities/${encodeURIComponent(a.clientId)}`, { method: "PUT", body: JSON.stringify(a) }),
  communityUnshareActivity: (clientId: string) => call<{ deleted: boolean }>(`/api/community/activities/${encodeURIComponent(clientId)}`, { method: "DELETE" }),
  /** Fahrt-Details fuers Handy (privat; geteilte auch fuer Verbundene) – hoechstens 25 je Aufruf */
  communityPutDetails: (items: RideDetail[]) => call<{ ok: true; stored: number }>("/api/community/details", { method: "PUT", body: JSON.stringify({ items }) }),
  communityDetailIds: () => call<{ ids: string[] }>("/api/community/details"),
  /** Eigene, zum Teilen markierte Trainings (ersetzt die Liste) bzw. zuruecknehmen; lesen = eigene IDs + Trainings der Verbundenen */
  communityPutWorkouts: (workouts: unknown[]) => call<{ ok: true; stored: number }>("/api/community/workouts", { method: "PUT", body: JSON.stringify({ workouts }) }),
  communityDeleteWorkouts: () => call<{ deleted: number }>("/api/community/workouts", { method: "DELETE" }),
  communityWorkouts: () => call<{ own: string[]; connected: unknown[] }>("/api/community/workouts"),
  /** Verlaeufe einer Fahrt (Base64, 1 Hz) – der Dienst entfernt die HF ohne Freigabe und legt die Sichtbarkeit fest */
  communityPutCurves: (c: import("@rideapp/core").RideCurves) => call<{ ok: true; stored: boolean }>(`/api/community/curves/${encodeURIComponent(c.clientId)}`, { method: "PUT", body: JSON.stringify(c) }),
  communityCurveIds: () => call<{ ids: string[] }>("/api/community/curves"),
  communityPutStats: (s: PersonalStats) => call<{ ok: true }>("/api/community/stats", { method: "PUT", body: JSON.stringify(s) }),
  communityDeleteDetail: (clientId: string) => call<{ deleted: number }>(`/api/community/details/${encodeURIComponent(clientId)}`, { method: "DELETE" }),
  communityWebPair: () => call<WebPairing>("/api/community/web/pair", { method: "POST", body: "{}" }),
  communityWebSessions: () => call<{ sessions: WebSessionInfo[] }>("/api/community/web/sessions"),
  communityWebRevoke: (id?: string) => call<{ revoked: number }>(`/api/community/web/sessions${id ? `/${encodeURIComponent(id)}` : ""}`, { method: "DELETE" }),
  communityLive: () => call<LiveBoardView>("/api/community/live"),
  communityLivePut: (u: LiveUpdate) => call<{ ok: true }>("/api/community/live", { method: "PUT", body: JSON.stringify(u) }),
  communityLiveStop: () => call<{ ok: true }>("/api/community/live", { method: "DELETE" }),
  communityWave: (publicId: string) => call<{ ok: true }>(`/api/community/live/wave/${encodeURIComponent(publicId)}`, { method: "POST", body: "{}" }),
  communityShareAchievement: (a: CommunityAchievement) => call<{ added: boolean }>(`/api/community/achievements/${a.key.replace(/[^A-Za-z0-9:._-]/g, "")}`, { method: "PUT", body: JSON.stringify(a) }),
  wahooFit: (id: number) => call<{ fitBase64: string }>(`/api/wahoo/workouts/${id}/fit`),
  intervalsConnect: (apiKey: string) => call<DesktopStatus>("/api/intervals/key", { method: "PUT", body: JSON.stringify({ apiKey }) }),
  intervalsDisconnect: () => call<DesktopStatus>("/api/intervals/key", { method: "DELETE" }),
  intervalsActivities: (oldest: string, newest: string) => call<{ activities: IntervalsActivity[] }>(`/api/intervals/activities?oldest=${oldest}&newest=${newest}`),
  intervalsPlanned: (oldest: string, newest: string) => call<{ planned: IntervalsPlanned[] }>(`/api/intervals/planned?oldest=${oldest}&newest=${newest}`),
  intervalsFit: (id: string) => call<{ fitBase64: string }>(`/api/intervals/activities/${encodeURIComponent(id)}/fit`),
  zwiftSetFolder: (folder: string) => call<DesktopStatus>("/api/zwift/settings", { method: "PUT", body: JSON.stringify({ folder }) }),
  zwiftFiles: () => call<{ folder: string; files: ZwiftFileInfo[] }>("/api/zwift/files"),
  zwiftFile: (name: string) => call<{ fitBase64: string }>(`/api/zwift/file?name=${encodeURIComponent(name)}`),
};

/** base64 → Bytes (fuer FIT-Dateien aus dem lokalen Dienst) */
export function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** URL-Vorlage fuer Kartenkacheln (lokaler Dienst, Token als Parameter, da <img> keine Header senden kann). */
export function tileUrlTemplate(): string | null {
  const t = sessionToken();
  return t ? `/api/map/tile/{z}/{x}/{y}?s=${encodeURIComponent(t)}` : null;
}
