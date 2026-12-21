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
}
export interface UploadResult { uploadId: string; activityId: string | null; status: string; error: string | null; duplicate: boolean }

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
};
