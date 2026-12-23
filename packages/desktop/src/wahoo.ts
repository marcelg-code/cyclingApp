import { createHash, randomBytes } from "node:crypto";
import { cleanError } from "./strava";

/**
 * Wahoo Cloud API (ELEMNT BOLT u.a.) – nur im lokalen Dienst. OAuth 2 mit PKCE (oeffentlicher Client,
 * kein Client-Secret noetig). Doku: https://cloud-api.wahooligan.com/
 */
export interface WahooEndpoints { authorize: string; token: string; api: string }
export const WAHOO_ENDPOINTS: WahooEndpoints = {
  authorize: "https://api.wahooligan.com/oauth/authorize",
  token: "https://api.wahooligan.com/oauth/token",
  api: "https://api.wahooligan.com/v1",
};
/**
 * Nur lesen: Profil (Pflicht fuer die API) und Workouts. Kein offline_data – das braucht Wahoo nur fuer Webhooks;
 * Refresh-Tokens gibt es auch ohne (Zugriff bleibt bestehen, bis du trennst).
 */
export const WAHOO_SCOPE = "user_read workouts_read";
/** Optional (nur wenn eingeschaltet): Routen an den Radcomputer senden. */
export const WAHOO_ROUTES_SCOPE = "routes_write";
export const canWriteRoutes = (t: WahooTokens | undefined) => !!t && t.scope.split(/[ ,]/).includes(WAHOO_ROUTES_SCOPE);
/** Maximale Groesse einer Routen-Datei */
export const MAX_ROUTE_FIT_BYTES = 5 * 1024 * 1024;

export interface WahooRouteUpload {
  fit: Uint8Array; name: string; externalId: string; description?: string;
  distance: number; ascent: number; descent: number; startLat: number; startLng: number;
}
/** Maximale Groesse einer FIT-Datei (Schutz vor Missbrauch) */
export const MAX_FIT_BYTES = 30 * 1024 * 1024;

export interface WahooTokens { accessToken: string; refreshToken: string; expiresAt: number; codeVerifier: string; scope: string }
export interface WahooSecrets { clientId?: string; tokens?: WahooTokens }

export class WahooError extends Error { constructor(m: string, readonly status?: number) { super(m); } }

export const isValidWahooClientId = (s: string) => /^[A-Za-z0-9_-]{8,128}$/.test(s);
const b64url = (b: Buffer) => b.toString("base64url");
export function pkcePair() {
  const verifier = b64url(randomBytes(48));
  return { verifier, challenge: b64url(createHash("sha256").update(verifier).digest()) };
}

export interface WahooWorkout { id: number; name: string; starts: string; minutes: number; hasFile: boolean; distanceM: number | null }

type Fetch = typeof fetch;

export class WahooClient {
  constructor(private ep: WahooEndpoints = WAHOO_ENDPOINTS, private fetchImpl: Fetch = fetch, private testMode = false) {}

  /** Nur HTTPS zu Wahoo-Hosts (Test: Loopback). Schuetzt vor Umleitung von Tokens oder Downloads (SSRF). */
  private assertAllowed(url: string, download = false) {
    const u = new URL(url);
    if (this.testMode && u.hostname === "127.0.0.1") return;
    if (u.protocol !== "https:") throw new WahooError("Nur HTTPS erlaubt");
    const ok = download ? /(^|\.)wahooligan\.com$/.test(u.hostname) : u.host === new URL(this.ep.api).host;
    if (!ok) throw new WahooError(`Host nicht erlaubt: ${u.hostname}`);
  }

  private async call(url: string, init: RequestInit, download = false): Promise<Response> {
    this.assertAllowed(url, download);
    let res: Response;
    try { res = await this.fetchImpl(url, { ...init, redirect: "error", signal: AbortSignal.timeout(30_000) }); }
    catch (e) { throw new WahooError(`Wahoo nicht erreichbar (${(e as Error).name})`); }
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      let msg = `HTTP ${res.status}`;
      try { msg = (JSON.parse(body) as { error_description?: string; error?: string }).error_description ?? (JSON.parse(body) as { error?: string }).error ?? msg; } catch { /* Text */ }
      throw new WahooError(cleanError(`Wahoo: ${String(msg)}`).slice(0, 200), res.status);
    }
    return res;
  }

  authorizeUrl(clientId: string, redirectUri: string, state: string, challenge: string, withRoutes = false) {
    const u = new URL(this.ep.authorize);
    u.searchParams.set("client_id", clientId);
    u.searchParams.set("redirect_uri", redirectUri);
    u.searchParams.set("response_type", "code");
    u.searchParams.set("scope", withRoutes ? `${WAHOO_SCOPE} ${WAHOO_ROUTES_SCOPE}` : WAHOO_SCOPE);
    u.searchParams.set("state", state);
    u.searchParams.set("code_challenge", challenge);
    u.searchParams.set("code_challenge_method", "S256");
    return u.toString();
  }

  private toTokens(b: Record<string, unknown>, verifier: string): WahooTokens {
    if (typeof b.access_token !== "string" || typeof b.refresh_token !== "string") throw new WahooError("Unerwartete Token-Antwort");
    const exp = typeof b.expires_in === "number" ? b.expires_in : 7200;
    return { accessToken: b.access_token, refreshToken: b.refresh_token, expiresAt: Math.floor(Date.now() / 1000) + exp, codeVerifier: verifier, scope: typeof b.scope === "string" ? b.scope : WAHOO_SCOPE };
  }

  async exchangeCode(clientId: string, code: string, redirectUri: string, verifier: string): Promise<WahooTokens> {
    const r = await this.call(this.ep.token, {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, code, redirect_uri: redirectUri, grant_type: "authorization_code", code_verifier: verifier }),
    });
    return this.toTokens((await r.json()) as Record<string, unknown>, verifier);
  }

  async refresh(clientId: string, t: WahooTokens): Promise<WahooTokens> {
    const r = await this.call(this.ep.token, {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, grant_type: "refresh_token", refresh_token: t.refreshToken, code_verifier: t.codeVerifier }),
    });
    return this.toTokens((await r.json()) as Record<string, unknown>, t.codeVerifier);
  }

  /** Laut Wahoo erst kurz vor einem Aufruf erneuern (Restlaufzeit < 5 min). */
  needsRefresh(t: WahooTokens, nowSec = Date.now() / 1000) { return t.expiresAt - nowSec < 300; }

  async listWorkouts(t: WahooTokens, page = 1, perPage = 30): Promise<{ workouts: WahooWorkout[]; total: number }> {
    const r = await this.call(`${this.ep.api}/workouts?page=${page}&per_page=${perPage}`, { headers: { Authorization: `Bearer ${t.accessToken}` } });
    const b = (await r.json()) as { workouts?: Record<string, unknown>[]; total?: number };
    const workouts = (b.workouts ?? []).map((w) => {
      const s = (w.workout_summary ?? null) as { file?: { url?: string }; distance_accum?: string | number } | null;
      return {
        id: Number(w.id), name: String(w.name ?? "Wahoo-Workout").slice(0, 120), starts: String(w.starts ?? ""), minutes: Number(w.minutes ?? 0),
        hasFile: !!s?.file?.url, distanceM: s?.distance_accum !== undefined ? Number(s.distance_accum) : null,
      };
    }).filter((w) => Number.isSafeInteger(w.id));
    return { workouts, total: Number(b.total ?? workouts.length) };
  }

  /** Laedt die FIT-Datei eines Workouts (ueber die Detail-Abfrage, da die Liste die Datei-URL nicht immer enthaelt). */
  async downloadFit(t: WahooTokens, id: number): Promise<Uint8Array> {
    const r = await this.call(`${this.ep.api}/workouts/${id}/workout_summary`, { headers: { Authorization: `Bearer ${t.accessToken}` } });
    const s = (await r.json()) as { file?: { url?: string } };
    const url = s.file?.url;
    if (!url) throw new WahooError("Für dieses Workout gibt es (noch) keine FIT-Datei");
    const f = await this.call(url, {}, true);
    const len = Number(f.headers.get("content-length") ?? 0);
    if (len > MAX_FIT_BYTES) throw new WahooError("FIT-Datei zu groß");
    const buf = new Uint8Array(await f.arrayBuffer());
    if (buf.length > MAX_FIT_BYTES) throw new WahooError("FIT-Datei zu groß");
    if (buf.length < 14 || String.fromCharCode(buf[8]!, buf[9]!, buf[10]!, buf[11]!) !== ".FIT") throw new WahooError("Download ist keine FIT-Datei");
    return buf;
  }

  /**
   * Route anlegen (POST /v1/routes, Scope routes_write). Die Route erscheint in der Wahoo-App und auf dem ELEMNT.
   * Gleiche external_id → Wahoo vermeidet Duplikate.
   */
  async uploadRoute(t: WahooTokens, r: WahooRouteUpload): Promise<{ id: string }> {
    if (r.fit.length > MAX_ROUTE_FIT_BYTES) throw new WahooError("Routen-Datei zu groß");
    const body = new URLSearchParams({
      "route[file]": `data:application/vnd.fit;base64,${Buffer.from(r.fit).toString("base64")}`,
      "route[filename]": `${r.externalId}.fit`,
      "route[external_id]": r.externalId,
      "route[provider_updated_at]": new Date().toISOString(),
      "route[name]": r.name,
      "route[description]": r.description ?? "Geplant mit RideApp",
      "route[workout_type_family_id]": "0", // 0 = Radfahren
      "route[start_lat]": String(r.startLat), "route[start_lng]": String(r.startLng),
      "route[distance]": String(Math.round(r.distance)), "route[ascent]": String(Math.round(r.ascent)), "route[descent]": String(Math.round(r.descent)),
    });
    const res = await this.call(`${this.ep.api}/routes`, {
      method: "POST", headers: { Authorization: `Bearer ${t.accessToken}`, "Content-Type": "application/x-www-form-urlencoded" }, body,
    });
    const b = (await res.json().catch(() => ({}))) as { id?: unknown };
    if (b.id === undefined) throw new WahooError("Unerwartete Antwort von Wahoo");
    return { id: String(b.id) };
  }

  /** Zugriff bei Wahoo entziehen (DELETE /v1/permissions). */
  async revoke(t: WahooTokens): Promise<void> {
    await this.call(`${this.ep.api}/permissions`, { method: "DELETE", headers: { Authorization: `Bearer ${t.accessToken}` } });
  }
}
