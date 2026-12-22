import { USER_AGENT } from "./mapServices";

/**
 * Client fuer den RideApp-Community-Server – nur im lokalen Dienst. Der Zugang (Token) bleibt verschluesselt im Dienst
 * (SecretStore/DPAPI) und erreicht nie die Seite. Nur die eingetragene Community-Adresse ist erlaubt: https,
 * zum lokalen Testen auch http://127.0.0.1 bzw. localhost. Keine Umleitungen, Zeit- und Groessenlimits.
 */
export interface CommunitySecrets { url: string; communityId: string; publicId: string; token: string }
export interface CommunityPrefs { shareRides: boolean; shareAchievements: boolean; shareHr: boolean; shareWkg: boolean; shareImported: boolean; shareLive: boolean; liveWatts: boolean }
export const DEFAULT_COMMUNITY_PREFS: CommunityPrefs = { shareRides: false, shareAchievements: false, shareHr: false, shareWkg: false, shareImported: false, shareLive: false, liveWatts: false };
export const MAX_COMMUNITY_RESPONSE = 2 * 1024 * 1024;

export class CommunityError extends Error { constructor(m: string, readonly status = 502) { super(m); } }

/** Community-Adresse pruefen und normalisieren (ohne abschliessenden Schraegstrich). */
export function normalizeCommunityUrl(raw: string): string {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { throw new CommunityError("Ungültige Community-Adresse", 400); }
  const local = u.hostname === "127.0.0.1" || u.hostname === "localhost";
  if (u.protocol !== "https:" && !(u.protocol === "http:" && local)) throw new CommunityError("Community-Adresse muss https sein (http nur für 127.0.0.1 zum Testen)", 400);
  if (u.username || u.password || u.search || u.hash) throw new CommunityError("Community-Adresse ohne Zugangsdaten, Parameter oder #", 400);
  return `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
}

type Fetch = typeof fetch;

export class CommunityClient {
  constructor(private fetchImpl: Fetch = fetch) {}

  async call<T>(base: string, path: string, init: { method?: string; body?: unknown; token?: string } = {}): Promise<T> {
    const url = `${normalizeCommunityUrl(base)}${path}`;
    if (new URL(url).origin !== new URL(normalizeCommunityUrl(base)).origin) throw new CommunityError("Pfad nicht erlaubt", 400);
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: init.method ?? "GET", redirect: "error", signal: AbortSignal.timeout(20_000),
        headers: { "User-Agent": USER_AGENT, Accept: "application/json", ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}), ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}) },
        ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      });
    } catch { throw new CommunityError("Community-Server nicht erreichbar"); }
    const text = await res.text();
    if (text.length > MAX_COMMUNITY_RESPONSE) throw new CommunityError("Antwort zu groß");
    let body: unknown = {};
    try { body = text ? JSON.parse(text) : {}; } catch { throw new CommunityError("Unerwartete Antwort vom Community-Server"); }
    if (!res.ok) {
      const msg = (body as { error?: unknown }).error;
      throw new CommunityError(typeof msg === "string" ? msg.slice(0, 200) : `Community: HTTP ${res.status}`, res.status === 401 ? 409 : res.status === 429 ? 429 : res.status >= 500 ? 502 : res.status);
    }
    return body as T;
  }
}

/** Datenschutz im Dienst (zweite Sicherung neben der App): nur erlaubte Felder, HF/W/kg nur nach Freigabe. */
export function filterActivity(b: Record<string, unknown>, p: CommunityPrefs): Record<string, unknown> {
  const allowed = ["startedAt", "name", "category", "kind", "app", "durationSec", "distanceKm", "gainM", "avgPower", "np", "tss", "drops"] as const;
  const out: Record<string, unknown> = {};
  for (const k of allowed) if (b[k] !== undefined) out[k] = b[k];
  if (p.shareHr && b.avgHr !== undefined) out.avgHr = b.avgHr;
  if (p.shareWkg && b.wkg !== undefined) out.wkg = b.wkg;
  return out;
}

const LIVE_MODES = new Set(["workout", "route", "free"]);
/**
 * Gemeinsam fahren – zweite Sicherung im Dienst: nur km, Tempo, Fahrzeit, Modus, Pause und Name; Watt nur mit Freigabe.
 * HF, Gewicht, GPS usw. werden verworfen, auch wenn die Seite sie schicken wuerde.
 */
export function filterLive(b: Record<string, unknown>, p: CommunityPrefs): Record<string, unknown> {
  const n = (v: unknown, max: number, field: string) => {
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > max) throw new CommunityError(`${field} ungueltig`, 400);
    return v;
  };
  if (!LIVE_MODES.has(String(b.mode))) throw new CommunityError("mode ungueltig", 400);
  if (typeof b.paused !== "boolean") throw new CommunityError("paused ungueltig", 400);
  const out: Record<string, unknown> = {
    km: Math.round(n(b.km, 2000, "km") * 10) / 10, kmh: Math.round(n(b.kmh, 150, "kmh")), sec: Math.floor(n(b.sec, 48 * 3600, "sec") / 10) * 10,
    mode: String(b.mode), paused: b.paused,
  };
  if (typeof b.name === "string") { const name = b.name.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 60); if (name) out.name = name; }
  if (p.liveWatts && b.watts !== undefined) out.watts = Math.round(n(b.watts, 2500, "watts") / 5) * 5;
  return out;
}
