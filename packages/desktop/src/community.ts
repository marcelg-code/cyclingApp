import { USER_AGENT } from "./mapServices";

/**
 * Client fuer den RideApp-Community-Server – nur im lokalen Dienst. Der Zugang (Token) bleibt verschluesselt im Dienst
 * (SecretStore/DPAPI) und erreicht nie die Seite. Nur die eingetragene Community-Adresse ist erlaubt: https,
 * zum lokalen Testen auch http://127.0.0.1 bzw. localhost. Keine Umleitungen, Zeit- und Groessenlimits.
 */
export interface CommunitySecrets { url: string; communityId: string; publicId: string; token: string }
/** Offene Beitrittsanfrage (ohne Code): Schluessel nur hier im Dienst (verschluesselt), die Seite sieht nur das Pruefwort. */
export interface JoinRequestSecret { url: string; id: string; secret: string; check: string; displayName: string; createdAt: number; expiresAt: number }
export const REQUEST_ID = /^[A-Za-z0-9_-]{12}$/;
export const CHECK_WORD = /^[0-9A-Z]{3}-[0-9A-Z]{3}$/;
export const JOIN_MESSAGE_MAX = 140;
export interface CommunityPrefs { shareRides: boolean; shareAchievements: boolean; shareHr: boolean; shareWkg: boolean; shareImported: boolean; shareLive: boolean; liveWatts: boolean;
  /** Fahrt-Details fuer die Web-Ansicht (privat; bei geteilten Fahrten auch fuer Verbundene) */ shareDetails: boolean;
  /** Verlaeufe (Leistung, Kadenz, Tempo, Hoehe) fuer die Web-Ansicht hochladen – nur mit shareDetails */ shareCurves: boolean;
  /** HF-Verlauf mit hochladen (eigene Freigabe) */ shareCurvesHr: boolean;
  /** Verbundene duerfen die Verlaeufe geteilter Fahrten sehen (HF nur zusaetzlich mit shareHr) */ curvesConnected: boolean }
export const DEFAULT_COMMUNITY_PREFS: CommunityPrefs = { shareRides: false, shareAchievements: false, shareHr: false, shareWkg: false, shareImported: false, shareLive: false, liveWatts: false, shareDetails: false, shareCurves: false, shareCurvesHr: false, curvesConnected: false };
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

  async call<T>(base: string, path: string, init: { method?: string; body?: unknown; token?: string; ownerKey?: string; requestSecret?: string } = {}): Promise<T> {
    const url = `${normalizeCommunityUrl(base)}${path}`;
    if (new URL(url).origin !== new URL(normalizeCommunityUrl(base)).origin) throw new CommunityError("Pfad nicht erlaubt", 400);
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: init.method ?? "GET", redirect: "error", signal: AbortSignal.timeout(20_000),
        headers: { "User-Agent": USER_AGENT, Accept: "application/json", ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}), ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}), ...(init.ownerKey ? { "X-Owner-Key": init.ownerKey } : {}), ...(init.requestSecret ? { "X-Request-Secret": init.requestSecret } : {}) },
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

/**
 * Verwaltung (nur Verwalter): Eingaben im Dienst pruefen und nur bekannte Felder weitergeben (zweite Sicherung neben dem Server).
 * Der Verwalter-Schluessel liegt getrennt vom Mitglieds-Zugang verschluesselt im Dienst und erreicht nie die Seite.
 */
export interface OwnerSecret { key: string }
const FEATURES = ["feed", "live", "details", "web"] as const;
const bad = (m: string) => new CommunityError(m, 400);
const name30 = (v: unknown, field = "Name") => {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s || s.length > 30 || /[\u0000-\u001f\u007f]/.test(s)) throw bad(`${field}: 1–30 Zeichen`);
  return s;
};
export const CIRCLE_ID = /^[A-Za-z0-9_-]{1,20}$/;
export const INVITE_CODE = /^RIDE-[0-9A-Z-]{6,9}$/;
export const PUBLIC_ID = /^[A-Za-z0-9_-]{6,30}$/;
export const OWNER_CLAIM = /^[0-9A-Z]{5}(-[0-9A-Z]{5}){4}$/;
/** Kreis anlegen (alles Pflicht) bzw. aendern (nur angegebene Felder) */
export function ownerCircleBody(b: Record<string, unknown>, partial: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!partial || b.name !== undefined) out.name = name30(b.name);
  if (!partial || b.features !== undefined) {
    const f = b.features;
    if (!f || typeof f !== "object") throw bad("Freischaltungen fehlen");
    out.features = Object.fromEntries(FEATURES.map((k) => { const v = (f as Record<string, unknown>)[k]; if (typeof v !== "boolean") throw bad(`Freischaltung ${k}: an/aus`); return [k, v]; }));
  }
  if (!partial || b.visibility !== undefined) { if (b.visibility !== "all" && b.visibility !== "circle") throw bad("Sichtbarkeit: all oder circle"); out.visibility = b.visibility; }
  if (partial && b.suspended !== undefined) { if (typeof b.suspended !== "boolean") throw bad("Pausieren: an/aus"); out.suspended = b.suspended; }
  if (partial && Object.keys(out).length === 0) throw bad("Nichts zu ändern");
  return out;
}
export function ownerInviteBody(b: Record<string, unknown>): Record<string, unknown> {
  if (typeof b.circleId !== "string" || !CIRCLE_ID.test(b.circleId)) throw bad("Kreis ungültig");
  const int = (v: unknown, lo: number, hi: number, field: string) => { if (typeof v !== "number" || !Number.isInteger(v) || v < lo || v > hi) throw bad(`${field}: ${lo}–${hi}`); return v; };
  const note = b.note === undefined || b.note === "" ? undefined : typeof b.note === "string" && b.note.trim().length <= 60 && !/[\u0000-\u001f\u007f]/.test(b.note) ? b.note.trim() : (() => { throw bad("Notiz: höchstens 60 Zeichen"); })();
  return { circleId: b.circleId, maxUses: int(b.maxUses ?? 1, 1, 20, "Anzahl"), days: int(b.days ?? 7, 1, 30, "Gültigkeit (Tage)"), ...(note ? { note } : {}) };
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

/** Hoechstens so viele Fahrt-Details je Anfrage (wie der Server) */
export const MAX_DETAILS_PER_REQUEST = 25;
const DETAIL_FIELDS = ["clientId", "startedAt", "name", "category", "kind", "app", "durationSec", "distanceKm", "gainM", "workKj", "avgPower", "maxPower",
  "np", "if", "tss", "avgSpeed", "avgCadence", "powerEstimated", "zones", "efforts"] as const;
/**
 * Fahrt-Details – zweite Sicherung im Dienst: nur bekannte Felder (kein Gewicht, FTP, W/kg, GPS, Rohdaten), HF nur mit Freigabe;
 * ob Verbundene die HF sehen, legt der Dienst aus den Einstellungen fest (nicht die Seite).
 * Zonen/Intervalle werden auf Zahlen reduziert; den Rest prueft der Server.
 */
/** HF fuers eigene Handy (wie core/community.ts hrForOwnPhone) */
const ownHr = (p: CommunityPrefs) => p.shareHr || (p.shareCurves && p.shareCurvesHr);
/** 10 Standard-Dauern + 120 min bis 12 h in 30-min-Schritten */
export const MAX_DETAIL_EFFORTS = 31;
export function filterDetail(b: unknown, p: CommunityPrefs): Record<string, unknown> {
  if (!b || typeof b !== "object" || Array.isArray(b)) throw new CommunityError("Detail ungueltig", 400);
  const o = b as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of DETAIL_FIELDS) if (o[k] !== undefined) out[k] = o[k];
  if (Array.isArray(out.zones)) out.zones = out.zones.slice(0, 7).map((z) => (typeof z === "number" ? z : 0));
  if (Array.isArray(out.efforts)) out.efforts = out.efforts.slice(0, MAX_DETAIL_EFFORTS).map((e) => {
    const x = (e && typeof e === "object" ? e : {}) as Record<string, unknown>;
    return { sec: x.sec, watts: x.watts ?? null, best90: x.best90 ?? null };
  });
  if (ownHr(p)) {
    if (o.avgHr !== undefined) out.avgHr = o.avgHr;
    if (o.maxHr !== undefined) out.maxHr = o.maxHr;
    if (Array.isArray(o.hrZones)) out.hrZones = o.hrZones.slice(0, 5).map((z) => (typeof z === "number" ? z : 0));
    if (out.avgHr !== undefined || out.maxHr !== undefined || out.hrZones !== undefined) out.hrShared = p.shareHr;
  }
  return out;
}

/** Verlaeufe: Kanaele ohne HF (die HF nur mit eigener Freigabe), nie GPS */
const CURVE_FIELDS = ["p", "c", "s", "e"] as const;
/**
 * Verlaeufe einer Fahrt – zweite Sicherung im Dienst: nur Leistung/Kadenz/Tempo/Hoehe, HF nur mit `shareCurvesHr`;
 * wer sie sehen darf, legt der Dienst aus den Einstellungen fest (nicht die Seite). Laengen/Base64 prueft der Server.
 */
export function filterCurves(b: Record<string, unknown>, p: CommunityPrefs): Record<string, unknown> {
  const out: Record<string, unknown> = { v: b.v, clientId: b.clientId, startedAt: b.startedAt, sec: b.sec };
  for (const k of CURVE_FIELDS) if (typeof b[k] === "string") out[k] = b[k];
  const hr = p.shareCurvesHr && typeof b.h === "string";
  if (hr) out.h = b.h;
  out.shared = p.curvesConnected;
  out.sharedHr = p.curvesConnected && p.shareHr && hr;
  return out;
}

/**
 * Persoenliche Statistik – zweite Sicherung im Dienst: nur Tagessummen (Datum, Indoor/Outdoor, Anzahl, Zeit, km, Hm, kJ,
 * TSS, Zeit je Leistungszone), Level, Einheiten, Wochenziel und Bestwerte (Watt, Datum, Fahrt-ID). Zeit je HF-Zone nur mit HF-Freigabe. Alles andere wird verworfen; Bereiche prueft der Server.
 */
export const MAX_STATS_DAYS = 5500;
/** Bestwerte: 10 Standard-Dauern + 120 min bis 12 h in 30-min-Schritten; je Dauer Allzeit + Kandidaten der letzten 90 Tage */
export const MAX_STATS_BESTS = 40;
const rec = (x: unknown) => (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
const bestEntry = (x: unknown) => { const o = rec(x); return { w: o.w, d: o.d, r: o.r, ...(o.o === true ? { o: true } : {}) }; };
const filterBest = (x: unknown) => { const o = rec(x); return { sec: o.sec, all: bestEntry(o.all), recent: (Array.isArray(o.recent) ? o.recent : []).slice(0, 40).map(bestEntry) }; };
/** Trainingsplan: hoechstens 6 Wochen Einheiten, nur Anzeige-Felder (keine Watt, keine FTP, kein Zuschnitt) */
export const MAX_PLAN_SESSIONS = 42;
const filterPlan = (x: unknown) => {
  const o = rec(x);
  return {
    name: o.name, icon: o.icon, start: o.start, upTo: o.upTo, focus: Array.isArray(o.focus) ? o.focus.slice(0, 68) : [],
    // Pause nur mit Datum – der Grund (z. B. krank) bleibt auf diesem Rechner
    ...(o.pause && typeof o.pause === "object" ? { pause: { from: rec(o.pause).from, ...(rec(o.pause).to !== undefined ? { to: rec(o.pause).to } : {}) } } : {}),
    sessions: (Array.isArray(o.sessions) ? o.sessions : []).slice(0, MAX_PLAN_SESSIONS).map((s) => { const y = rec(s); return { d: y.d, k: y.k, n: y.n, min: y.min, tss: y.tss, s: y.s, p: Array.isArray(y.p) ? y.p.slice(0, 48) : [] }; }),
  };
};
export function filterStats(b: Record<string, unknown>, p: CommunityPrefs): Record<string, unknown> {
  if (!Array.isArray(b.days) || b.days.length > MAX_STATS_DAYS) throw new CommunityError(`days: hoechstens ${MAX_STATS_DAYS} Tage`, 400);
  const days = b.days.map((x) => {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    return {
      d: o.d, k: o.k, n: o.n, sec: o.sec, km: o.km, hm: o.hm, kj: o.kj,
      ...(o.tss !== undefined ? { tss: o.tss } : {}),
      ...(Array.isArray(o.z) ? { z: o.z.slice(0, 7) } : {}),
      ...(ownHr(p) && Array.isArray(o.hz) ? { hz: o.hz.slice(0, 5) } : {}),
    };
  });
  const g = (b.goal && typeof b.goal === "object" ? b.goal : null) as Record<string, unknown> | null;
  const fun = (Array.isArray(b.fun) ? b.fun : []).slice(0, 2).map((x) => {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    return { singular: o.singular, plural: o.plural, icon: o.icon, basis: o.basis, per: o.per };
  });
  const m = (b.mountain && typeof b.mountain === "object" ? b.mountain : {}) as Record<string, unknown>;
  return { level: b.level, title: b.title, drops: b.drops, progress: b.progress, toNext: b.toNext, fun, mountain: { name: m.name, heightM: m.heightM, icon: m.icon }, days,
    ...(g ? { goal: { metric: g.metric, value: g.value } } : {}), ...(Array.isArray(b.bests) ? { bests: b.bests.slice(0, MAX_STATS_BESTS).map(filterBest) } : {}),
    ...(b.plan && typeof b.plan === "object" ? { plan: filterPlan(b.plan) } : {}) };
}

/**
 * Geteilte eigene Trainings – zweite Sicherung im Dienst: nur eigene (`my-…`), nur Name, Beschreibung, Kollektionen und Schritte
 * (Dauer, % FTP, Kadenz, Bezeichnung). Keine Watt, kein Profil; Bereiche prueft der Server.
 */
export const MAX_SHARED_WORKOUTS = 30;
const SHARED_WORKOUT_ID = /^my-[A-Za-z0-9-]{4,64}$/;
function filterStep(v: unknown, depth: number): Record<string, unknown> {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const extra = { ...(o.label !== undefined ? { label: o.label } : {}), ...(o.cadence !== undefined ? { cadence: o.cadence } : {}) };
  if (o.type === "steady") return { type: "steady", durationSec: o.durationSec, percentFtp: o.percentFtp, ...extra };
  if (o.type === "ramp") return { type: "ramp", durationSec: o.durationSec, fromPercent: o.fromPercent, toPercent: o.toPercent, ...extra };
  if (o.type === "repeat" && depth === 0 && Array.isArray(o.steps)) return { type: "repeat", times: o.times, steps: o.steps.slice(0, 6).map((x) => filterStep(x, 1)) };
  throw new CommunityError("Ungueltiger Trainingsschritt", 400);
}
export function filterWorkouts(b: Record<string, unknown>): { workouts: Record<string, unknown>[] } {
  if (!Array.isArray(b.workouts) || b.workouts.length > MAX_SHARED_WORKOUTS) throw new CommunityError(`workouts: hoechstens ${MAX_SHARED_WORKOUTS} Trainings`, 400);
  return {
    workouts: b.workouts.map((x) => {
      const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
      if (typeof o.id !== "string" || !SHARED_WORKOUT_ID.test(o.id)) throw new CommunityError("Nur eigene Trainings können geteilt werden", 400);
      if (!Array.isArray(o.steps) || o.steps.length > 60) throw new CommunityError("Ungueltige Trainingsschritte", 400);
      return { id: o.id, name: o.name, ...(o.description !== undefined ? { description: o.description } : {}), ...(Array.isArray(o.collections) ? { collections: o.collections.slice(0, 3) } : {}),
        steps: o.steps.map((s) => filterStep(s, 0)) };
    }),
  };
}

const LIVE_MODES = new Set(["workout", "route", "free"]);
/** Kennung einer eingebauten Strecke – eigene GPS-Strecken haben keine (die App sendet sie nie) */
const LIVE_ROUTE = /^[a-z0-9][a-z0-9-]{0,39}$/;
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
  if (b.route !== undefined) { if (typeof b.route !== "string" || !LIVE_ROUTE.test(b.route)) throw new CommunityError("route ungueltig", 400); out.route = b.route; }
  if (p.liveWatts && b.watts !== undefined) out.watts = Math.round(n(b.watts, 2500, "watts") / 5) * 5;
  return out;
}
