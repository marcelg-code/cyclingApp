import { gunzipSync } from "node:zlib";

/**
 * intervals.icu – Sammelstelle fuer Fahrten aus Zwift, Rouvy, Garmin, Wahoo u. a. (Zwift und Rouvy bieten selbst keine
 * offene Schnittstelle). Zugriff mit dem persoenlichen API-Schluessel (intervals.icu → Einstellungen → Developer Settings).
 * Nur im lokalen Dienst: Schluessel verschluesselt (SecretStore), nie an die Seite, nur HTTPS zu intervals.icu, keine Umleitungen.
 */
export const INTERVALS_API = "https://intervals.icu/api/v1";
/** Maximale Groesse einer FIT-Datei (Schutz vor Missbrauch) */
export const MAX_INTERVALS_FIT_BYTES = 30 * 1024 * 1024;
/** Hoechstens so viele Fahrten je Abfrage */
export const MAX_LIST = 2000;

export interface IntervalsSecrets { apiKey?: string }
export interface IntervalsActivity {
  id: string; name: string; startedAt: number; type: string; source: string; durationSec: number; distanceKm: number; avgWatts: number | null;
  /** Strava-Fahrten darf intervals.icu nicht weitergeben (Strava-Regeln) */
  downloadable: boolean;
}

export class IntervalsError extends Error { constructor(m: string, readonly status?: number) { super(m); } }

/** API-Schluessel: Buchstaben/Ziffern, typische Laenge 20–40 */
export const isValidIntervalsKey = (s: string) => /^[A-Za-z0-9]{16,64}$/.test(s);
/** Aktivitaets-ID wie „i12345678“ oder rein numerisch */
export const isValidActivityId = (s: string) => /^[A-Za-z0-9_-]{1,40}$/.test(s);
export const isIsoDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

type Fetch = typeof fetch;

/** Nur Indoor-Radfahrten (virtuell oder auf der Rolle) */
export function isIndoorRide(a: { type?: unknown; trainer?: unknown }): boolean {
  return a.type === "VirtualRide" || (a.type === "Ride" && a.trainer === true);
}

export class IntervalsClient {
  constructor(private api: string = INTERVALS_API, private fetchImpl: Fetch = fetch, private testMode = false) {}

  private assertAllowed(url: string) {
    const u = new URL(url);
    if (this.testMode && u.hostname === "127.0.0.1") return;
    if (u.protocol !== "https:" || u.hostname !== "intervals.icu") throw new IntervalsError(`Host nicht erlaubt: ${u.hostname}`);
  }

  private async call(url: string, key: string): Promise<Response> {
    this.assertAllowed(url);
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        headers: { Authorization: `Basic ${Buffer.from(`API_KEY:${key}`).toString("base64")}`, Accept: "*/*" },
        redirect: "error", signal: AbortSignal.timeout(30_000),
      });
    } catch (e) { throw new IntervalsError(`intervals.icu nicht erreichbar (${(e as Error).name})`); }
    if (res.status === 401 || res.status === 403) throw new IntervalsError("intervals.icu: API-Schlüssel ungültig oder ohne Zugriff", res.status);
    if (!res.ok) throw new IntervalsError(`intervals.icu: HTTP ${res.status}`, res.status);
    return res;
  }

  /** Verbindung pruefen: liefert nur den Anzeigenamen (kein weiteres Profil). */
  async check(key: string): Promise<{ name: string }> {
    const r = await this.call(`${this.api}/athlete/0`, key);
    const b = (await r.json().catch(() => ({}))) as { name?: unknown };
    return { name: typeof b.name === "string" ? b.name.slice(0, 80) : "" };
  }

  /** Indoor-Fahrten im Zeitraum (oldest/newest als YYYY-MM-DD), neueste zuerst. */
  async listIndoor(key: string, oldest: string, newest: string): Promise<IntervalsActivity[]> {
    const u = `${this.api}/athlete/0/activities?oldest=${encodeURIComponent(oldest)}&newest=${encodeURIComponent(newest)}`;
    const r = await this.call(u, key);
    const list = (await r.json().catch(() => [])) as Record<string, unknown>[];
    if (!Array.isArray(list)) throw new IntervalsError("Unerwartete Antwort von intervals.icu");
    return list.filter(isIndoorRide).slice(0, MAX_LIST).map((a) => ({
      id: String(a.id ?? ""),
      name: String(a.name ?? "Indoor-Fahrt").slice(0, 120),
      startedAt: Date.parse(String(a.start_date ?? a.start_date_local ?? "")) || 0,
      type: String(a.type ?? ""),
      source: String(a.source ?? "").slice(0, 40),
      durationSec: Number(a.moving_time ?? a.elapsed_time ?? 0) || 0,
      distanceKm: (Number(a.distance ?? 0) || 0) / 1000,
      avgWatts: typeof a.icu_average_watts === "number" ? Math.round(a.icu_average_watts) : typeof a.average_watts === "number" ? Math.round(a.average_watts) : null,
      downloadable: String(a.source ?? "").toUpperCase() !== "STRAVA",
    })).filter((a) => isValidActivityId(a.id)).sort((a, b) => b.startedAt - a.startedAt);
  }

  /** FIT-Datei einer Fahrt (von intervals.icu erzeugt, immer FIT – auch wenn das Original GPX/TCX war). */
  async downloadFit(key: string, id: string): Promise<Uint8Array> {
    if (!isValidActivityId(id)) throw new IntervalsError("Ungültige Aktivitäts-ID");
    const r = await this.call(`${this.api}/activity/${encodeURIComponent(id)}/fit-file`, key);
    const len = Number(r.headers.get("content-length") ?? 0);
    if (len > MAX_INTERVALS_FIT_BYTES) throw new IntervalsError("FIT-Datei zu groß");
    let buf = new Uint8Array(await r.arrayBuffer());
    if (buf.length > MAX_INTERVALS_FIT_BYTES) throw new IntervalsError("FIT-Datei zu groß");
    // manche Downloads kommen gzip-komprimiert
    if (buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
      try { buf = new Uint8Array(gunzipSync(buf, { maxOutputLength: MAX_INTERVALS_FIT_BYTES })); } catch { throw new IntervalsError("Download nicht lesbar"); }
    }
    if (buf.length < 14 || String.fromCharCode(buf[8]!, buf[9]!, buf[10]!, buf[11]!) !== ".FIT") throw new IntervalsError("Download ist keine FIT-Datei");
    return buf;
  }
}
