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
}
export interface WahooStatus { configured: boolean; clientId: string | null; connected: boolean; redirectUri: string; settings: { autoImport: boolean; lastImport: number; routes?: boolean; bridge?: string }; routesAllowed?: boolean; localRedirectUri?: string; defaultBridge?: string }
export interface WahooWorkout { id: number; name: string; starts: string; minutes: number; hasFile: boolean; distanceM: number | null }
export interface UploadResult { uploadId: string; activityId: string | null; status: string; error: string | null; duplicate: boolean }

export interface BackupRideMeta { id: string; name: string; startedAt: number; durationSec: number; source: string; sig: string; savedAt: number }
export interface BackupIndex { userId: string; profileName: string | null; lastRun: number; rides: BackupRideMeta[] }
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

export const desktopApi = {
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
  backupUsers: () => call<{ dir: string; users: BackupUser[] }>("/api/backup"),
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
  planRoute: (points: [number, number][], profile: "fastbike" | "trekking" = "fastbike") =>
    call<{ gpx: string }>("/api/map/route", { method: "POST", body: JSON.stringify({ points, profile }) }),
  wahooFit: (id: number) => call<{ fitBase64: string }>(`/api/wahoo/workouts/${id}/fit`),
};

/** URL-Vorlage fuer Kartenkacheln (lokaler Dienst, Token als Parameter, da <img> keine Header senden kann). */
export function tileUrlTemplate(): string | null {
  const t = sessionToken();
  return t ? `/api/map/tile/{z}/{x}/{y}?s=${encodeURIComponent(t)}` : null;
}
