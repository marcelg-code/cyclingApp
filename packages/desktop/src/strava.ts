/**
 * Strava-Anbindung. Laeuft ausschliesslich im lokalen Dienst – Client-Secret und Tokens erreichen nie den Browser.
 * Doku: https://developers.strava.com/docs/authentication/ und https://developers.strava.com/docs/uploads/
 */

export interface StravaEndpoints {
  authorize: string;
  token: string;
  revoke: string;
  api: string;
}

/** Produktionsendpunkte. Nur diese Hosts sind erlaubt (siehe assertAllowed). */
export const STRAVA_ENDPOINTS: StravaEndpoints = {
  authorize: "https://www.strava.com/oauth/authorize",
  token: "https://www.strava.com/oauth/token",
  revoke: "https://www.strava.com/oauth/revoke",
  api: "https://www.strava.com/api/v3",
};

/** Minimaler Scope: nur Hochladen. Kein Lesezugriff auf Aktivitaeten oder Profil. */
export const STRAVA_SCOPE = "activity:write";

export interface StravaCredentials { clientId: string; clientSecret: string }
export interface StravaTokens {
  accessToken: string;
  refreshToken: string;
  /** Sekunden seit Epoch */
  expiresAt: number;
  scope: string;
  athlete: { id: number; firstname?: string } | null;
}
/** Alles, was verschluesselt gespeichert wird. */
export interface StravaSecrets { credentials?: StravaCredentials; tokens?: StravaTokens }

export class StravaError extends Error {
  constructor(message: string, readonly status?: number, readonly retryable = false) { super(message); }
}

export const isValidClientId = (s: string) => /^\d{1,12}$/.test(s);
export const isValidClientSecret = (s: string) => /^[0-9a-f]{40}$/i.test(s);

type Fetch = typeof fetch;

export interface UploadInput {
  file: string;
  dataType: "tcx" | "fit" | "gpx";
  name: string;
  description?: string;
  trainer: boolean;
  externalId: string;
}
export interface UploadResult { uploadId: string; activityId: string | null; status: string; error: string | null; duplicate: boolean }

/** Entfernt HTML aus Strava-Fehlertexten und kuerzt sie. */
/** Fehlertext externer Dienste fuer Anzeige/Log: ohne HTML, gekuerzt, token-artige Zeichenketten (≥ 24 Zeichen) geschwaerzt. */
export const cleanError = (s: string) => s.replace(/<[^>]*>/g, "").replace(/[A-Za-z0-9_\-.~+/=]{24,}/g, "[…]").replace(/\s+/g, " ").trim().slice(0, 300);

export class StravaClient {
  private allowedHosts: Set<string>;
  constructor(private ep: StravaEndpoints = STRAVA_ENDPOINTS, private fetchImpl: Fetch = fetch, private sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))) {
    this.allowedHosts = new Set(Object.values(ep).map((u) => new URL(u).host));
  }

  /** Verhindert, dass Daten an andere Hosts als Strava gehen (Schutz vor Fehlkonfiguration/Umleitung). */
  private assertAllowed(url: string) {
    const u = new URL(url);
    if (!this.allowedHosts.has(u.host)) throw new StravaError(`Host nicht erlaubt: ${u.host}`);
    if (u.protocol !== "https:" && !(u.hostname === "127.0.0.1" && this.ep !== STRAVA_ENDPOINTS)) {
      throw new StravaError("Nur HTTPS erlaubt");
    }
  }

  private async call(url: string, init: RequestInit): Promise<unknown> {
    this.assertAllowed(url);
    let res: Response;
    try {
      res = await this.fetchImpl(url, { ...init, redirect: "error", signal: AbortSignal.timeout(30_000) });
    } catch (e) {
      throw new StravaError(`Strava nicht erreichbar (${(e as Error).name})`, undefined, true);
    }
    const text = await res.text();
    let body: unknown = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    if (!res.ok) {
      const msg = (body as { message?: string } | null)?.message ?? `HTTP ${res.status}`;
      throw new StravaError(cleanError(`Strava: ${msg}`), res.status, res.status === 429 || res.status >= 500);
    }
    return body;
  }

  authorizeUrl(clientId: string, redirectUri: string, state: string): string {
    const u = new URL(this.ep.authorize);
    u.searchParams.set("client_id", clientId);
    u.searchParams.set("redirect_uri", redirectUri);
    u.searchParams.set("response_type", "code");
    u.searchParams.set("approval_prompt", "auto");
    u.searchParams.set("scope", STRAVA_SCOPE);
    u.searchParams.set("state", state);
    return u.toString();
  }

  private toTokens(b: Record<string, unknown>, prev?: StravaTokens): StravaTokens {
    if (typeof b.access_token !== "string" || typeof b.refresh_token !== "string" || typeof b.expires_at !== "number") {
      throw new StravaError("Unerwartete Token-Antwort von Strava");
    }
    const a = b.athlete as { id?: unknown; firstname?: unknown } | undefined;
    return {
      accessToken: b.access_token,
      refreshToken: b.refresh_token,
      expiresAt: b.expires_at,
      scope: typeof b.scope === "string" ? b.scope : prev?.scope ?? "",
      // Nur Vorname und ID behalten – keine weiteren Profildaten speichern
      athlete: a && typeof a.id === "number" ? { id: a.id, firstname: typeof a.firstname === "string" ? a.firstname.slice(0, 60) : undefined } : prev?.athlete ?? null,
    };
  }

  async exchangeCode(c: StravaCredentials, code: string, grantedScope: string): Promise<StravaTokens> {
    const b = await this.call(this.ep.token, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, code, grant_type: "authorization_code" }),
    }) as Record<string, unknown>;
    return { ...this.toTokens(b), scope: grantedScope };
  }

  async refresh(c: StravaCredentials, t: StravaTokens): Promise<StravaTokens> {
    const b = await this.call(this.ep.token, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, refresh_token: t.refreshToken, grant_type: "refresh_token" }),
    }) as Record<string, unknown>;
    return this.toTokens(b, t);
  }

  /** Token gueltig halten: erneuern, wenn weniger als 10 Minuten Restlaufzeit. */
  needsRefresh(t: StravaTokens, nowSec = Date.now() / 1000) { return t.expiresAt - nowSec < 600; }

  /** Widerruft den Zugriff bei Strava (alle Tokens dieser App fuer den Athleten). */
  async revoke(c: StravaCredentials, t: StravaTokens): Promise<void> {
    await this.call(this.ep.revoke, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${Buffer.from(`${c.clientId}:${c.clientSecret}`).toString("base64")}`,
      },
      body: new URLSearchParams({ token: t.refreshToken, token_type_hint: "refresh_token" }),
    });
  }

  async upload(t: StravaTokens, u: UploadInput, opts: { pollMs?: number; maxPolls?: number } = {}): Promise<UploadResult> {
    const form = new FormData();
    form.set("file", new Blob([u.file], { type: "application/octet-stream" }), `${u.externalId}.${u.dataType}`);
    form.set("data_type", u.dataType);
    form.set("name", u.name.slice(0, 200));
    if (u.description) form.set("description", u.description.slice(0, 2000));
    form.set("trainer", u.trainer ? "1" : "0");
    form.set("external_id", u.externalId);
    form.set("sport_type", u.trainer ? "VirtualRide" : "Ride");
    const auth = { Authorization: `Bearer ${t.accessToken}` };
    let st = await this.call(`${this.ep.api}/uploads`, { method: "POST", headers: auth, body: form }) as Record<string, unknown>;
    const uploadId = String(st.id_str ?? st.id);
    // Strava empfiehlt hoechstens 1 Abfrage pro Sekunde
    for (let i = 0; i < (opts.maxPolls ?? 30) && !st.activity_id && !st.error; i++) {
      await this.sleep(opts.pollMs ?? 1500);
      st = await this.call(`${this.ep.api}/uploads/${encodeURIComponent(uploadId)}`, { method: "GET", headers: auth }) as Record<string, unknown>;
    }
    const error = typeof st.error === "string" && st.error ? cleanError(st.error) : null;
    return {
      uploadId,
      activityId: st.activity_id != null ? String(st.activity_id) : null,
      status: typeof st.status === "string" ? cleanError(st.status) : "",
      error,
      duplicate: !!error && /duplicate/i.test(error),
    };
  }

  /** Optional: Aktivitaet aus dem Feed der Follower ausblenden. */
  async hideFromHome(t: StravaTokens, activityId: string): Promise<void> {
    await this.call(`${this.ep.api}/activities/${encodeURIComponent(activityId)}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${t.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ hide_from_home: true }),
    });
  }
}
