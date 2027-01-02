import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";
import { CIRCLE_FEATURES, JOIN_MESSAGE_MAX, WEB_SESSION_TTL_MS, MAX_CIRCLES, MAX_DETAILS_PER_MEMBER, MAX_INVITE_TTL_DAYS, MAX_INVITE_USES, MAX_OPEN_INVITES, MAX_SHARED_WORKOUTS, STANDARD_CIRCLE, type AchievementPost, type Activity, type Avatar, type Circle, type CircleFeature, type Member, type PersonalStats, type PlanDigest, type PlanSession, type RideDetail, type SharedStep, type SharedWorkout, type StatsBest, type StatsBests, type StatsDay, type Store } from "./store";
import { LiveBoard, type LiveEntry } from "./live";
import { CURVE_ID, CurveStore, MAX_CURVES_PER_MEMBER, type StoredCurves } from "./curves";

/**
 * RideApp-Community-API (v1). Wird nur von den lokalen RideApp-Diensten aufgerufen (Server zu Server) – kein CORS,
 * Zugang per Bearer-Token (serverseitig nur als SHA-256 gespeichert).
 * Dazu die Web-Ansicht fuer Handy/Browser (nur lesen, `/` und `/web/*`): Anmeldung per einmaligem Kopplungscode aus der
 * Desktop-App, danach eigener Web-Zugang im HttpOnly-Cookie (SameSite=Strict) – nie das Desktop-Token. Kein CORS.
 * In Produktion hinter einem HTTPS-Reverse-Proxy betreiben (z. B. Caddy), siehe docs/COMMUNITY-SERVER.md.
 */
export const API_VERSION = "1";
export const MAX_BODY = 64 * 1024;
const HEADERS = {
  "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY", "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
};
const DAY = 86_400_000;

/** Statische Dateien der Web-Ansicht (beim Bauen eingebettet, siehe scripts/build.mjs) */
export interface WebAssets { html: string; js: string; css: string; icon: string; manifest: string; /** Startbildschirm-Symbole: Dateiname → Base64 */ png?: Record<string, string> }
/** Strenge CSP fuer die Web-Ansicht: nur eigene Dateien, keine Inline-Skripte, keine fremden Verbindungen */
export const WEB_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const WEB_HEADERS = {
  "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY", "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin", "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
};
/** Grobe Geraete-Bezeichnung fuer die Liste der Web-Zugaenge – nie den ganzen User-Agent speichern. */
export function deviceLabel(ua: string): string {
  const dev = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X|Macintosh/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "Gerät";
  const br = /Edg\//.test(ua) ? "Edge" : /Firefox|FxiOS/.test(ua) ? "Firefox" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "Browser";
  return `${br} auf ${dev}`;
}

export interface AppOptions {
  store: Store;
  /** Admin-Schluessel fuer Einladungen (leer = Admin-Schnittstelle aus) */
  adminToken?: string;
  /** Anfragen je IP bzw. Mitglied und Minute */
  rateLimitPerMin?: number;
  /** Beitreten/Wiederherstellen je IP und Minute (Schutz gegen Durchprobieren von Codes) */
  authLimitPerMin?: number;
  /** Hinter einem Reverse Proxy: Client-IP aus X-Forwarded-For (nur aktivieren, wenn der Proxy den Header setzt) */
  trustProxy?: boolean;
  /** Web-Ansicht (Handy/Browser); ohne: nur die API */
  web?: WebAssets;
  /** Verlaeufe der Fahrten (eigene Dateien); ohne: nur im Speicher */
  curves?: CurveStore;
  /** Cookie mit Secure/__Host- (Standard: wie trustProxy, d. h. hinter dem HTTPS-Proxy) */
  secureCookie?: boolean;
  now?: () => number;
  log?: (m: string) => void;
}

class HttpError extends Error { constructor(readonly status: number, message: string) { super(message); } }

const safeEqual = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

// ---------- Eingaben pruefen ----------
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
/** Text: getrimmt, ohne Steuerzeichen, begrenzt */
function text(v: unknown, max: number, field: string, optional = false): string | undefined {
  if (v === undefined || v === null || v === "") { if (optional) return undefined; throw new HttpError(400, `${field} fehlt`); }
  if (typeof v !== "string") throw new HttpError(400, `${field} muss Text sein`);
  const s = v.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!s && !optional) throw new HttpError(400, `${field} fehlt`);
  if (s.length > max) throw new HttpError(400, `${field} zu lang`);
  return s || undefined;
}
function num(v: unknown, min: number, max: number, field: string, optional = false): number | undefined {
  if (v === undefined || v === null) { if (optional) return undefined; throw new HttpError(400, `${field} fehlt`); }
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) throw new HttpError(400, `${field} ungueltig`);
  return v;
}
const HEX = /^#[0-9a-fA-F]{6}$/;
const PATTERNS = new Set(["plain", "stripes", "dots", "chevron", "band", "rainbow"]);
/** Modelle aus der Umkleide (packages/core/src/kit.ts) – nur diese Kennungen */
const KIT_ID = /^[a-z]{2,16}$/;
const SPECIALS = new Set(["white", "green", "polka", "yellow", "pink", "champion", "rainbow", "retro", "gold"]);
/** Avatar: Farbe, Emoji oder Initialen oder gezeichneter Fahrer – nie ein Bild (keine URLs, kein Freitext ausser Emoji). */
/** Freischaltungen eines Kreises: alle vier als true/false */
function features(v: unknown): Record<CircleFeature, boolean> {
  if (!isObj(v)) throw new HttpError(400, "features: Objekt erwartet");
  const out = {} as Record<CircleFeature, boolean>;
  for (const k of CIRCLE_FEATURES) { if (typeof v[k] !== "boolean") throw new HttpError(400, `features.${k}: true/false erwartet`); out[k] = v[k] as boolean; }
  return out;
}
function visibility(v: unknown): "all" | "circle" {
  if (v !== "all" && v !== "circle") throw new HttpError(400, "visibility: all oder circle");
  return v;
}
function avatar(v: unknown): Avatar {
  if (!isObj(v)) return { color: "#3da5ff" };
  const color = typeof v.color === "string" && HEX.test(v.color) ? v.color : "#3da5ff";
  const emoji = typeof v.emoji === "string" && [...v.emoji].length <= 4 && v.emoji.length <= 16 ? v.emoji : undefined;
  const r = v.rider;
  if (v.style === "rider" && isObj(r) && [r.helmet, r.jersey, r.accent, r.skin].every((c) => typeof c === "string" && HEX.test(c)) && PATTERNS.has(String(r.pattern))) {
    return { style: "rider", color, rider: { helmet: String(r.helmet), jersey: String(r.jersey), accent: String(r.accent), skin: String(r.skin), pattern: String(r.pattern), glasses: r.glasses === true,
      ...(typeof r.special === "string" && SPECIALS.has(r.special) ? { special: r.special } : {}),
      ...(typeof r.glassesStyle === "string" && KIT_ID.test(r.glassesStyle) ? { glassesStyle: r.glassesStyle } : {}), ...(typeof r.socks === "string" && KIT_ID.test(r.socks) ? { socks: r.socks } : {}) } };
  }
  if (v.style === "initials") return { style: "initials", color };
  return { color, ...(emoji ? { emoji } : {}) };
}
const CATEGORIES = new Set(["recovery", "endurance", "tempo", "sweetspot", "threshold", "vo2max", "anaerobic", "ftptest", "mixed"]);
const KINDS = new Set(["indoor", "outdoor", "import"]);

function parseActivity(b: Record<string, unknown>, clientId: string, now: number): Activity {
  const kind = String(b.kind);
  if (!KINDS.has(kind)) throw new HttpError(400, "kind ungueltig");
  const category = String(b.category);
  return {
    clientId, startedAt: num(b.startedAt, 946_684_800_000, now + DAY, "startedAt")!, name: text(b.name, 80, "name")!,
    category: CATEGORIES.has(category) ? category : "mixed", kind: kind as Activity["kind"],
    ...(b.app !== undefined ? { app: text(b.app, 20, "app", true) } : {}),
    durationSec: num(b.durationSec, 0, 48 * 3600, "durationSec")!, distanceKm: num(b.distanceKm, 0, 2000, "distanceKm")!,
    gainM: num(b.gainM, 0, 30_000, "gainM")!, avgPower: num(b.avgPower, 0, 2500, "avgPower")!, np: num(b.np, 0, 2500, "np")!,
    tss: num(b.tss, 0, 2000, "tss")!, drops: num(b.drops, 0, 10_000_000, "drops")!,
    ...(b.avgHr !== undefined ? { avgHr: num(b.avgHr, 20, 250, "avgHr") } : {}),
    ...(b.wkg !== undefined ? { wkg: num(b.wkg, 0, 30, "wkg") } : {}),
    sharedAt: now,
  };
}
/** Intervalle der Leistungskurve (Sekunden) – nur diese werden angenommen: 5 s bis 90 min, dann 120 min bis 12 h in 30-min-Schritten (wie core/ride.ts) */
export const DETAIL_WINDOWS = [5, 15, 30, 60, 300, 600, 1200, 1800, 3600, 5400, ...Array.from({ length: 21 }, (_, i) => 7200 + i * 1800)];
/** HF einer fremden Fahrt zeigen? Nur mit Freigabe fuer Verbundene. Aeltere Apps schicken HF (ohne hrZones/hrShared) nur mit dieser Freigabe. */
const hrVisible = (d: RideDetail) => d.hrShared ?? d.hrZones === undefined;
/** Hoechstens so viele Fahrt-Details je Anfrage */
export const MAX_DETAILS_PER_REQUEST = 25;
const CLIENT_ID = /^[A-Za-z0-9-]{8,64}$/;
/** Fahrt-Details: nur diese Felder, Bereiche geprueft – nie Gewicht, FTP, GPS (Unbekanntes wird verworfen). */
function parseDetail(v: unknown, now: number): RideDetail {
  if (!isObj(v)) throw new HttpError(400, "Detail ungueltig");
  const clientId = String(v.clientId ?? "");
  if (!CLIENT_ID.test(clientId)) throw new HttpError(400, "clientId ungueltig");
  const kind = String(v.kind);
  if (!KINDS.has(kind)) throw new HttpError(400, "kind ungueltig");
  const category = String(v.category);
  if (!Array.isArray(v.zones) || v.zones.length !== 7) throw new HttpError(400, "zones ungueltig");
  const zones = v.zones.map((z, i) => Math.round(num(z, 0, 48 * 3600, `zones[${i}]`)!));
  if (!Array.isArray(v.efforts) || v.efforts.length > DETAIL_WINDOWS.length) throw new HttpError(400, "efforts ungueltig");
  const seen = new Set<number>();
  const watts = (x: unknown, f: string) => (x === null ? null : Math.round(num(x, 0, 3000, f)!));
  const efforts = v.efforts.map((e, i) => {
    if (!isObj(e) || !DETAIL_WINDOWS.includes(e.sec as number) || seen.has(e.sec as number)) throw new HttpError(400, `efforts[${i}] ungueltig`);
    seen.add(e.sec as number);
    return { sec: e.sec as number, watts: watts(e.watts, `efforts[${i}].watts`), best90: watts(e.best90, `efforts[${i}].best90`) };
  }).sort((a, b) => a.sec - b.sec);
  return {
    clientId, startedAt: num(v.startedAt, 946_684_800_000, now + DAY, "startedAt")!, name: text(v.name, 80, "name")!,
    category: CATEGORIES.has(category) ? category : "mixed", kind: kind as RideDetail["kind"],
    ...(v.app !== undefined ? { app: text(v.app, 20, "app", true) } : {}),
    durationSec: num(v.durationSec, 0, 48 * 3600, "durationSec")!, distanceKm: num(v.distanceKm, 0, 2000, "distanceKm")!,
    gainM: num(v.gainM, 0, 30_000, "gainM")!, workKj: num(v.workKj, 0, 50_000, "workKj")!,
    avgPower: num(v.avgPower, 0, 2500, "avgPower")!, maxPower: num(v.maxPower, 0, 3000, "maxPower")!, np: num(v.np, 0, 2500, "np")!,
    if: num(v.if, 0, 3, "if")!, tss: num(v.tss, 0, 2000, "tss")!, avgSpeed: num(v.avgSpeed, 0, 150, "avgSpeed")!,
    ...(v.avgCadence !== undefined ? { avgCadence: num(v.avgCadence, 0, 250, "avgCadence") } : {}),
    ...(v.avgHr !== undefined ? { avgHr: num(v.avgHr, 20, 250, "avgHr") } : {}),
    ...(v.maxHr !== undefined ? { maxHr: num(v.maxHr, 20, 250, "maxHr") } : {}),
    ...(v.hrZones !== undefined ? { hrZones: zoneList(v.hrZones, "hrZones", 5) } : {}),
    ...(v.hrShared !== undefined ? { hrShared: v.hrShared === true } : {}),
    ...(v.powerEstimated === true ? { powerEstimated: true } : {}),
    zones, efforts, updatedAt: now,
  };
}
/** Verlaeufe: hoechstens 8 h je Fahrt, Bytes je Sekunde und Kanal (wie core/rideCurves.ts) */
export const MAX_CURVE_SEC = 8 * 3600;
export const CURVE_BYTES = { p: 2, c: 1, h: 1, s: 2, e: 2 } as const;
type CurveKey = keyof typeof CURVE_BYTES;
const CURVE_KEYS = Object.keys(CURVE_BYTES) as CurveKey[];
/** 8 h Leistung + Kadenz + HF + Tempo + Hoehe als Base64 ≈ 307 KB, dazu etwas Luft */
export const MAX_CURVES_BODY = 400 * 1024;
const B64 = /^[A-Za-z0-9+/]*={0,2}$/;
/** Verlaeufe einer Fahrt: nur bekannte Kanaele, Base64 mit exakt passender Laenge – kein GPS, nichts Unbekanntes. */
export function parseCurves(v: unknown, now: number): StoredCurves {
  if (!isObj(v)) throw new HttpError(400, "Verlauf ungueltig");
  if (v.v !== 1) throw new HttpError(400, "Version ungueltig");
  const clientId = String(v.clientId ?? "");
  if (!CURVE_ID.test(clientId)) throw new HttpError(400, "clientId ungueltig");
  const sec = num(v.sec, 1, MAX_CURVE_SEC, "sec")!;
  if (!Number.isInteger(sec)) throw new HttpError(400, "sec ungueltig");
  const out: StoredCurves = { clientId, startedAt: num(v.startedAt, 946_684_800_000, now + DAY, "startedAt")!, sec, shared: v.shared === true, sharedHr: v.sharedHr === true, updatedAt: now };
  let any = false;
  for (const k of CURVE_KEYS) {
    if (v[k] === undefined || v[k] === null) continue;
    const x = v[k];
    if (typeof x !== "string" || !B64.test(x) || x.length !== 4 * Math.ceil((sec * CURVE_BYTES[k]) / 3)) throw new HttpError(400, `${k} ungueltig`);
    out[k] = x; any = true;
  }
  if (!any) throw new HttpError(400, "Keine Verlaeufe");
  if (!out.h) out.sharedHr = false;
  return out;
}
/** Persoenliche Statistik: Groesse der Anfrage und Zahl der Tage begrenzt, nur bekannte Felder. */
export const MAX_STATS_BODY = 1024 * 1024;
export const MAX_STATS_DAYS = 5500;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
function parseBest(v: unknown, label: string): StatsBest {
  if (!isObj(v) || typeof v.d !== "string" || !DAY_RE.test(v.d) || typeof v.r !== "string" || !CLIENT_ID.test(v.r)) throw new HttpError(400, `${label} ungueltig`);
  return { w: Math.round(num(v.w, 1, 3000, `${label}.w`)!), d: v.d, r: v.r, ...(v.o === true ? { o: true as const } : {}) };
}
/** Muss zu core/planAgenda.ts passen (Test gleicht ab) */
export const PLAN_KINDS = ["recovery", "endurance", "long", "tempo", "sweetspot", "threshold", "vo2", "anaerobic", "climb", "durability", "race", "test", "openers"];
export const PLAN_FOCUS = ["build", "recovery", "test", "taper", "pause"];
const pauseOf = (v: unknown): Record<string, unknown> => { if (!isObj(v)) throw new HttpError(400, "plan.pause ungueltig"); return v; };
const PLAN_STATES = ["open", "done", "replaced", "missed", "paused"];
const oneOf = (v: unknown, list: string[], label: string) => { if (typeof v !== "string" || !list.includes(v)) throw new HttpError(400, `${label} ungueltig`); return v; };
/** echtes Datum (kein 2027-02-31) */
const dayStr = (v: unknown, label: string) => {
  if (typeof v !== "string" || !DAY_RE.test(v) || !v.startsWith("20") || Number.isNaN(Date.parse(`${v}T00:00:00Z`)) || new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) !== v) throw new HttpError(400, `${label} ungueltig`);
  return v;
};
function parsePlan(v: unknown): PlanDigest {
  if (!isObj(v) || !Array.isArray(v.sessions) || v.sessions.length > 42 || !Array.isArray(v.focus) || v.focus.length < 1 || v.focus.length > 68) throw new HttpError(400, "plan ungueltig");
  return {
    name: text(v.name, 80, "plan.name")!, icon: text(v.icon, 8, "plan.icon")!, start: dayStr(v.start, "plan.start"), upTo: dayStr(v.upTo, "plan.upTo"),
    focus: v.focus.map((f) => oneOf(f, PLAN_FOCUS, "plan.focus")),
    ...(v.pause !== undefined ? { pause: { from: dayStr(pauseOf(v.pause).from, "plan.pause.from"), ...(pauseOf(v.pause).to !== undefined ? { to: dayStr(pauseOf(v.pause).to, "plan.pause.to") } : {}) } } : {}),
    sessions: v.sessions.map((x, i): PlanSession => {
      const l = `plan.sessions[${i}]`;
      if (!isObj(x) || !Array.isArray(x.p) || x.p.length > 48) throw new HttpError(400, `${l} ungueltig`);
      return { d: dayStr(x.d, `${l}.d`), k: oneOf(x.k, PLAN_KINDS, `${l}.k`), n: text(x.n, 80, `${l}.n`)!, min: Math.round(num(x.min, 0, 1440, `${l}.min`)!), tss: Math.round(num(x.tss, 0, 2000, `${l}.tss`)!),
        s: oneOf(x.s, PLAN_STATES, `${l}.s`) as PlanSession["s"], p: x.p.map((y) => Math.round(num(y, 0, 400, `${l}.p`)!)) };
    }),
  };
}
function parseStats(b: Record<string, unknown>, t: number): PersonalStats {
  if (!Array.isArray(b.days) || b.days.length > MAX_STATS_DAYS) throw new HttpError(400, `days: Liste mit hoechstens ${MAX_STATS_DAYS} Tagen`);
  const days = b.days.map((x, i): StatsDay => {
    if (!isObj(x) || typeof x.d !== "string" || !DAY_RE.test(x.d) || (x.k !== "i" && x.k !== "o")) throw new HttpError(400, `days[${i}] ungueltig`);
    return { d: x.d, k: x.k, n: Math.round(num(x.n, 0, 500, `days[${i}].n`)!), sec: Math.round(num(x.sec, 0, 86_400 * 3, `days[${i}].sec`)!),
      km: num(x.km, 0, 5000, `days[${i}].km`)!, hm: Math.round(num(x.hm, 0, 50_000, `days[${i}].hm`)!), kj: Math.round(num(x.kj, 0, 200_000, `days[${i}].kj`)!),
      ...(x.tss !== undefined ? { tss: Math.round(num(x.tss, 0, 5000, `days[${i}].tss`)!) } : {}),
      ...(x.z !== undefined ? { z: zoneList(x.z, `days[${i}].z`) } : {}),
      ...(x.hz !== undefined ? { hz: zoneList(x.hz, `days[${i}].hz`, 5) } : {}) };
  });
  let bests: StatsBests[] | undefined;
  if (b.bests !== undefined) {
    if (!Array.isArray(b.bests) || b.bests.length > 40) throw new HttpError(400, "bests ungueltig");
    bests = b.bests.map((x, i): StatsBests => {
      if (!isObj(x) || !Array.isArray(x.recent) || x.recent.length > 40) throw new HttpError(400, `bests[${i}] ungueltig`);
      return { sec: Math.round(num(x.sec, 1, 43_200, `bests[${i}].sec`)!), all: parseBest(x.all, `bests[${i}].all`), recent: x.recent.map((e) => parseBest(e, `bests[${i}].recent`)) };
    });
  }
  let goal: PersonalStats["goal"];
  if (b.goal !== undefined) {
    const g = b.goal;
    if (!isObj(g) || (g.metric !== "hours" && g.metric !== "km" && g.metric !== "tss")) throw new HttpError(400, "goal ungueltig");
    goal = { metric: g.metric, value: num(g.value, 0.1, 100_000, "goal.value")! };
  }
  if (!Array.isArray(b.fun) || b.fun.length < 1 || b.fun.length > 2) throw new HttpError(400, "fun ungueltig");
  const fun = b.fun.map((u, i) => {
    if (!isObj(u) || (u.basis !== "kcal" && u.basis !== "kwh")) throw new HttpError(400, `fun[${i}] ungueltig`);
    return { singular: text(u.singular, 30, "singular")!, plural: text(u.plural, 30, "plural")!, icon: text(u.icon, 8, "icon")!, basis: u.basis as "kcal" | "kwh", per: num(u.per, 0.001, 10_000, "per")! };
  });
  const mt = b.mountain;
  if (!isObj(mt)) throw new HttpError(400, "mountain ungueltig");
  return {
    level: Math.round(num(b.level, 1, 1000, "level")!), title: text(b.title, 60, "title")!, drops: Math.round(num(b.drops, 0, 1e9, "drops")!),
    progress: num(b.progress, 0, 1, "progress")!, toNext: Math.round(num(b.toNext, 0, 1e9, "toNext")!),
    fun, mountain: { name: text(mt.name, 40, "mountain.name")!, heightM: num(mt.heightM, 100, 9000, "mountain.heightM")!, icon: text(mt.icon, 8, "mountain.icon")! },
    days, ...(goal ? { goal } : {}), ...(bests ? { bests } : {}), ...(b.plan !== undefined ? { plan: parsePlan(b.plan) } : {}), updatedAt: t,
  };
}
/** Geteilte Trainings: gleiche Grenzen wie in der App (core/customWorkout.ts CUSTOM_LIMITS), nur bekannte Felder */
export const MAX_WORKOUTS_BODY = 256 * 1024;
const WORKOUT_ID = /^my-[A-Za-z0-9-]{4,64}$/;
const COLLECTION_ID = /^[a-z0-9-]{1,30}$/;
function parseStep(v: unknown, depth: number, label: string): SharedStep {
  if (!isObj(v)) throw new HttpError(400, `${label} ungueltig`);
  const extra = { ...(v.label !== undefined ? { label: text(v.label, 40, `${label}.label`, true) } : {}), ...(v.cadence !== undefined ? { cadence: Math.round(num(v.cadence, 40, 150, `${label}.cadence`)!) } : {}) };
  if (extra.label === undefined) delete extra.label;
  const dur = () => Math.round(num(v.durationSec, 5, 4 * 3600, `${label}.durationSec`)!);
  const pct = (k: string) => Math.round(num(v[k], 0, 300, `${label}.${k}`)!);
  if (v.type === "steady") return { type: "steady", durationSec: dur(), percentFtp: pct("percentFtp"), ...extra };
  if (v.type === "ramp") return { type: "ramp", durationSec: dur(), fromPercent: pct("fromPercent"), toPercent: pct("toPercent"), ...extra };
  if (v.type === "repeat" && depth === 0) {
    if (!Array.isArray(v.steps) || v.steps.length < 1 || v.steps.length > 6) throw new HttpError(400, `${label}.steps ungueltig`);
    return { type: "repeat", times: Math.round(num(v.times, 1, 50, `${label}.times`)!), steps: v.steps.map((x, j) => parseStep(x, 1, `${label}.steps[${j}]`)) };
  }
  throw new HttpError(400, `${label}.type ungueltig`);
}
const stepSec = (s: SharedStep): number => (s.type === "repeat" ? s.times * s.steps.reduce((a, x) => a + stepSec(x), 0) : s.durationSec);
export function parseWorkouts(v: unknown): SharedWorkout[] {
  if (!Array.isArray(v) || v.length > MAX_SHARED_WORKOUTS) throw new HttpError(400, `workouts: Liste mit hoechstens ${MAX_SHARED_WORKOUTS} Trainings`);
  const seen = new Set<string>();
  return v.map((w, i): SharedWorkout => {
    if (!isObj(w) || typeof w.id !== "string" || !WORKOUT_ID.test(w.id) || seen.has(w.id)) throw new HttpError(400, `workouts[${i}].id ungueltig`);
    seen.add(w.id);
    if (!Array.isArray(w.steps) || w.steps.length < 1 || w.steps.length > 60) throw new HttpError(400, `workouts[${i}].steps ungueltig`);
    const steps = w.steps.map((x, j) => parseStep(x, 0, `workouts[${i}].steps[${j}]`));
    if (steps.reduce((a, s) => a + stepSec(s), 0) > 6 * 3600) throw new HttpError(400, `workouts[${i}] zu lang`);
    let collections: string[] | undefined;
    if (w.collections !== undefined) {
      if (!Array.isArray(w.collections) || w.collections.length > 3 || !w.collections.every((c) => typeof c === "string" && COLLECTION_ID.test(c))) throw new HttpError(400, `workouts[${i}].collections ungueltig`);
      collections = w.collections as string[];
    }
    const description = text(w.description, 200, `workouts[${i}].description`, true);
    return { id: w.id, name: text(w.name, 60, `workouts[${i}].name`)!, ...(description ? { description } : {}), ...(collections?.length ? { collections } : {}), steps };
  });
}
/** Sekunden je Zone: genau 7 (Leistung) bzw. 5 (HF) Werte, je hoechstens 3 Tage */
function zoneList(v: unknown, label: string, n = 7): number[] {
  if (!Array.isArray(v) || v.length !== n) throw new HttpError(400, `${label}: ${n} Zonen erwartet`);
  return v.map((x, j) => Math.round(num(x, 0, 86_400 * 3, `${label}[${j}]`)!));
}
function parseAchievement(b: Record<string, unknown>, key: string, now: number): AchievementPost {
  return {
    key, at: num(b.at, 946_684_800_000, now + DAY, "at")!, kind: text(b.kind, 30, "kind")!, icon: text(b.icon, 16, "icon")!,
    title: text(b.title, 100, "title")!, ...(b.detail !== undefined ? { detail: text(b.detail, 160, "detail", true) } : {}), sharedAt: now,
  };
}

const LIVE_MODES = new Set(["workout", "route", "free"]);
/** Kennung einer eingebauten Strecke (z. B. „duenenwellen“) – eigene GPS-Strecken sendet die App nie */
const ROUTE_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
function routeId(v: unknown): string {
  if (typeof v !== "string" || !ROUTE_ID.test(v)) throw new HttpError(400, "route ungueltig");
  return v;
}
const REQUEST_ID = /^[A-Za-z0-9_-]{12}$/;
/** Live-Update: nur diese Felder, grob begrenzt – keine HF, kein Gewicht, kein GPS. */
function parseLive(b: Record<string, unknown>): Omit<LiveEntry, "at"> {
  const mode = String(b.mode);
  if (!LIVE_MODES.has(mode)) throw new HttpError(400, "mode ungueltig");
  if (typeof b.paused !== "boolean") throw new HttpError(400, "paused ungueltig");
  return {
    km: Math.round(num(b.km, 0, 2000, "km")! * 10) / 10, kmh: Math.round(num(b.kmh, 0, 150, "kmh")!), sec: Math.round(num(b.sec, 0, 48 * 3600, "sec")!),
    mode: mode as LiveEntry["mode"], paused: b.paused,
    ...(b.name !== undefined ? { name: text(b.name, 60, "name", true) } : {}),
    ...(b.route !== undefined ? { route: routeId(b.route) } : {}),
    ...(b.watts !== undefined ? { watts: Math.round(num(b.watts, 0, 2500, "watts")!) } : {}),
  };
}

// ---------- Hilfen ----------
/** Montag 00:00 UTC der Woche von `at` */
/** Wochenbeginn Montag 00:00 in der Zeitzone des Servers (TZ-Umgebungsvariable, z. B. TZ=Europe/Berlin). */
export function weekStart(at: number): number {
  const d = new Date(at);
  const day = (d.getDay() + 6) % 7;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - day).getTime();
}
const author = (m: Member) => ({ publicId: m.publicId, displayName: m.displayName, avatar: m.avatar, level: m.level });

async function readJson(req: IncomingMessage, max = MAX_BODY): Promise<Record<string, unknown>> {
  if (!(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) throw new HttpError(415, "JSON erwartet");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) { size += (c as Buffer).length; if (size > max) throw new HttpError(413, "Anfrage zu gross"); chunks.push(c as Buffer); }
  try { const v = JSON.parse(Buffer.concat(chunks).toString("utf8")); if (!isObj(v)) throw new Error(); return v; }
  catch { throw new HttpError(400, "Ungueltiges JSON"); }
}

export function createCommunityApp(o: AppOptions) {
  const { store } = o;
  const curves = o.curves ?? new CurveStore(null);
  const now = o.now ?? Date.now;
  const log = o.log ?? (() => {});
  const limit = o.rateLimitPerMin ?? 240;
  const authLimit = o.authLimitPerMin ?? 10;
  const hits = new Map<string, { n: number; t: number }>();
  const live = new LiveBoard(now);
  const send = (res: ServerResponse, status: number, body: unknown) => { res.writeHead(status, HEADERS); res.end(JSON.stringify(body)); };

  // Feste Minuten-Fenster je Schluessel. Schluessel kommen nur aus IP bzw. gepruefter Mitglieds-ID –
  // nie aus frei waehlbaren Headern (sonst bekaeme jede Anfrage einen neuen Zaehler).
  function rateLimit(key: string, max = limit, windowMs = 60_000) {
    const t = Math.floor(now() / windowMs);
    const h = hits.get(key);
    if (!h || h.t !== t) {
      if (hits.size > 10_000) for (const [k, v] of hits) if (v.t !== t) hits.delete(k); // nur abgelaufene Fenster entfernen
      hits.set(key, { n: 1, t });
      return;
    }
    if (++h.n > max) throw new HttpError(429, "Zu viele Anfragen – bitte kurz warten");
  }
  const clientIp = (req: IncomingMessage) => {
    // Letzter Eintrag = vom eigenen Proxy angehaengt (Caddy ersetzt, nginx haengt an) – der erste waere vom Client faelschbar
    if (o.trustProxy) { const f = String(req.headers["x-forwarded-for"] ?? "").split(",").at(-1)!.trim(); if (f) return f.slice(0, 64); }
    return req.socket.remoteAddress ?? "?";
  };

  // ---------- Web-Ansicht ----------
  const secure = o.secureCookie ?? !!o.trustProxy;
  const COOKIE = secure ? "__Host-rideapp" : "rideapp_web";
  const cookieAttrs = `Path=/; HttpOnly; SameSite=Strict${secure ? "; Secure" : ""}`;
  const etag = (s: string | Buffer) => `"${createHash("sha256").update(s).digest("base64url").slice(0, 22)}"`;
  const assets = o.web ? new Map<string, { body: string | Buffer; type: string; tag: string; html?: boolean }>([
    ["/", { body: o.web.html, type: "text/html; charset=utf-8", tag: etag(o.web.html), html: true }],
    ["/index.html", { body: o.web.html, type: "text/html; charset=utf-8", tag: etag(o.web.html), html: true }],
    ["/web/app.js", { body: o.web.js, type: "text/javascript; charset=utf-8", tag: etag(o.web.js) }],
    ["/web/app.css", { body: o.web.css, type: "text/css; charset=utf-8", tag: etag(o.web.css) }],
    ["/web/icon.svg", { body: o.web.icon, type: "image/svg+xml", tag: etag(o.web.icon) }],
    ["/manifest.webmanifest", { body: o.web.manifest, type: "application/manifest+json", tag: etag(o.web.manifest) }],
    ...Object.entries(o.web.png ?? {}).map(([name, b64]) => { const body = Buffer.from(b64, "base64"); return [`/web/${name}`, { body, type: "image/png", tag: etag(body) }] as const; }),
  ]) : null;

  function sendWeb(req: IncomingMessage, res: ServerResponse, path: string): boolean {
    const a = assets?.get(path);
    if (!a) return false;
    const h: Record<string, string> = { ...WEB_HEADERS, "Content-Type": a.type, "Cache-Control": "no-cache", ETag: a.tag,
      "Content-Security-Policy": a.html ? WEB_CSP : "default-src 'none'; frame-ancestors 'none'" };
    if (secure) h["Strict-Transport-Security"] = "max-age=31536000";
    if (req.headers["if-none-match"] === a.tag) { res.writeHead(304, h); res.end(); return true; }
    res.writeHead(200, h);
    res.end(req.method === "HEAD" ? undefined : a.body);
    return true;
  }

  function readCookie(req: IncomingMessage): string | null {
    for (const part of String(req.headers.cookie ?? "").split(";")) {
      const i = part.indexOf("=");
      if (i > 0 && part.slice(0, i).trim() === COOKIE) { const v = part.slice(i + 1).trim(); return /^[A-Za-z0-9_-]{20,100}$/.test(v) ? v : null; }
    }
    return null;
  }

  /** Schreibende Web-Anfragen nur von der eigenen Seite (gegen CSRF; zusaetzlich SameSite=Strict und JSON-Pflicht). */
  function sameOrigin(req: IncomingMessage) {
    const site = req.headers["sec-fetch-site"];
    if (site !== undefined && site !== "same-origin") throw new HttpError(403, "Nicht erlaubt");
    const origin = req.headers.origin, host = req.headers.host;
    if (!origin || !host || origin !== `${secure ? "https" : "http"}://${host}`) throw new HttpError(403, "Nicht erlaubt");
  }

  function webAuth(req: IncomingMessage, res: ServerResponse): Member {
    const t = readCookie(req);
    const r = t ? store.webSession(t, now()) : null;
    if (!r) { rateLimit(`ip:${clientIp(req)}`); throw new HttpError(401, "Nicht angemeldet"); }
    rateLimit(`m:${r.member.communityId}`);
    // Handy-Ansicht fuer den Kreis gesperrt oder Kreis pausiert: kein Zugang (der Web-Zugang bleibt, gilt aber nicht)
    if (!store.policy(r.member).web) throw new HttpError(403, "Die Handy-Ansicht ist für dich gerade nicht freigeschaltet");
    // Genutzt: gleitend verlaengern (hoechstens stuendlich gespeichert), Cookie mit neuer Laufzeit
    if (store.touchWebSession(r.session, now())) {
      void store.save();
      res.setHeader("Set-Cookie", `${COOKIE}=${t}; Max-Age=${Math.floor(WEB_SESSION_TTL_MS / 1000)}; ${cookieAttrs}`);
    }
    return r.member;
  }

  async function handleWeb(req: IncomingMessage, res: ServerResponse, p: string, m: string, url: URL, ip: string) {
    if (m === "POST" && p === "/web/api/login") {
      sameOrigin(req);
      rateLimit(`auth:${ip}`, authLimit);
      const b = await readJson(req);
      const raw = text(b.code, 20, "Code")!.toUpperCase().replace(/[\s-]/g, "");
      if (!/^[0-9A-Z]{8}$/.test(raw)) throw new HttpError(400, "Code ungueltig");
      const r = store.redeemPairing(`${raw.slice(0, 4)}-${raw.slice(4)}`, deviceLabel(String(req.headers["user-agent"] ?? "")), now());
      if (!r) throw new HttpError(403, "Code ungueltig oder abgelaufen – in RideApp einen neuen erzeugen");
      if (!store.policy(store.data.members[r.session.communityId]!).web) { store.revokeWebToken(r.token); throw new HttpError(403, "Die Handy-Ansicht ist für dich gerade nicht freigeschaltet"); }
      await store.save();
      log("Web-Zugang eingerichtet.");
      res.setHeader("Set-Cookie", `${COOKIE}=${r.token}; Max-Age=${Math.floor((r.session.expiresAt - now()) / 1000)}; ${cookieAttrs}`);
      const me = store.data.members[r.session.communityId]!;
      return send(res, 200, { ok: true, me: author(me) });
    }
    if (m === "POST" && p === "/web/api/logout") {
      sameOrigin(req);
      const t = readCookie(req);
      if (t && store.revokeWebToken(t)) await store.save();
      res.setHeader("Set-Cookie", `${COOKIE}=; Max-Age=0; ${cookieAttrs}`);
      return send(res, 200, { ok: true });
    }
    if (m !== "GET") throw new HttpError(405, "Nur lesen");
    const me = webAuth(req, res);
    if (p === "/web/api/me") return send(res, 200, { me: author(me) });
    if (p === "/web/api/feed") {
      const scope = url.searchParams.get("scope") === "following" ? "following" : "all";
      const before = Number(url.searchParams.get("before") ?? Number.MAX_SAFE_INTEGER);
      return send(res, 200, { items: feed(me, scope, Number.isFinite(before) && before > 0 ? before : Number.MAX_SAFE_INTEGER, 30) });
    }
    if (p === "/web/api/dashboard") return send(res, 200, dashboard(me));
    // Persoenliche Statistik (nur fuer dich; Zeitraeume rechnet die Seite zum heutigen Tag)
    if (p === "/web/api/stats") {
      const s = store.statsOf(me);
      if (!s) return send(res, 200, { stats: null });
      const { updatedAt, ...rest } = s;
      return send(res, 200, { stats: { ...rest, updatedAt } });
    }
    // Eigene Fahrten mit Details (nur fuer dich)
    if (p === "/web/api/rides") {
      const before = Number(url.searchParams.get("before") ?? Number.MAX_SAFE_INTEGER);
      const b = Number.isFinite(before) && before > 0 ? before : Number.MAX_SAFE_INTEGER;
      const shared = new Set((store.data.activities[me.communityId] ?? []).map((a) => a.clientId));
      // all=1: alle eigenen (hoechstens MAX_DETAILS_PER_MEMBER) – fuer Filter und Sortierung in der Web-Ansicht
      const limit = url.searchParams.get("all") === "1" ? MAX_DETAILS_PER_MEMBER : 30;
      const rides = store.detailsOf(me).filter((d) => d.startedAt < b).slice(0, limit).map((d) => ({
        clientId: d.clientId, startedAt: d.startedAt, name: d.name, category: d.category, kind: d.kind, app: d.app, durationSec: d.durationSec,
        distanceKm: d.distanceKm, gainM: d.gainM, avgPower: d.avgPower, np: d.np, tss: d.tss, if: d.if, zones: d.zones, shared: shared.has(d.clientId),
        prs: d.efforts.filter((e) => e.watts != null && e.best90 != null && e.watts > e.best90).length,
      }));
      return send(res, 200, { me: author(me), rides });
    }
    // Details einer Fahrt: eigene immer; fremde nur verbunden + geteilt – sonst 404 (verraet nicht, ob es sie gibt)
    const rd = /^\/web\/api\/rides\/([A-Za-z0-9_-]{6,30})\/([A-Za-z0-9-]{8,64})$/.exec(p);
    if (rd) {
      const owner = store.memberByPublic(rd[1]!);
      const d = owner ? store.detail(owner, rd[2]!) : null;
      if (!owner || !d || !store.canSeeDetail(me, owner, d.clientId)) throw new HttpError(404, "Keine Details zu dieser Fahrt");
      const { updatedAt: _u, hrShared: _s, avgHr, maxHr, hrZones, ...rest } = d;
      const isMe = owner.communityId === me.communityId;
      const detail = isMe || hrVisible(d) ? { ...rest, avgHr, maxHr, hrZones } : rest;
      return send(res, 200, { author: author(owner), isMe, detail });
    }
    // Verlaeufe einer Fahrt: eigene immer (mit HF); fremde nur wie die Details UND vom Fahrer fuer Verbundene freigegeben, HF nur mit eigener Freigabe
    const rc = /^\/web\/api\/rides\/([A-Za-z0-9_-]{6,30})\/([A-Za-z0-9-]{8,64})\/curves$/.exec(p);
    if (rc) {
      const owner = store.memberByPublic(rc[1]!);
      const d = owner ? store.detail(owner, rc[2]!) : null;
      if (!owner || !d || !store.canSeeDetail(me, owner, d.clientId)) throw new HttpError(404, "Keine Verlaeufe zu dieser Fahrt");
      const own = owner.communityId === me.communityId;
      const c = await curves.get(owner.communityId, d.clientId);
      if (!c || (!own && !c.shared)) return send(res, 200, { curves: null, own });
      const { updatedAt: _u, shared: _s, sharedHr, h, ...rest } = c;
      return send(res, 200, { own, curves: { v: 1, ...rest, ...(h && (own || sharedHr) ? { h } : {}) } });
    }
    if (p === "/web/api/members") {
      const following = store.following(me);
      // ohne „verbunden“ (Gemeinsam fahren gibt es nur in der Desktop-App)
      return send(res, 200, { members: store.visibleMembers(me).map((x) => ({ ...memberView(x, me, following, new Set()), connected: undefined }))
        .sort((a, b) => b.week.hours - a.week.hours || a.displayName.localeCompare(b.displayName)) });
    }
    throw new HttpError(404, "Unbekannter Endpunkt");
  }

  function auth(req: IncomingMessage): Member {
    const h = req.headers.authorization ?? "";
    const m = /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(h);
    const member = m ? store.memberByToken(m[1]!) : null;
    if (!member) { rateLimit(`ip:${clientIp(req)}`); throw new HttpError(401, "Nicht angemeldet"); } // falsche Zugaenge zaehlen auf die IP
    rateLimit(`m:${member.communityId}`);
    member.lastSeen = now();
    return member;
  }

  function memberView(m: Member, me: Member, following: Set<string>, connected: Set<string>) {
    const ws = weekStart(now());
    const week = (store.data.activities[m.communityId] ?? []).filter((a) => a.startedAt >= ws);
    return {
      ...author(m), joinedAt: m.joinedAt, isMe: m.communityId === me.communityId, admin: store.isOwner(m), following: following.has(m.communityId), connected: connected.has(m.communityId),
      week: { rides: week.length, hours: week.reduce((s, a) => s + a.durationSec, 0) / 3600, km: week.reduce((s, a) => s + a.distanceKm, 0) },
      total: { rides: (store.data.activities[m.communityId] ?? []).length },
    };
  }

  function feed(me: Member, scope: "all" | "following", before: number, max: number) {
    const following = store.following(me);
    const ids = store.visibleMembers(me).map((x) => x.communityId).filter((id) => scope === "all" || id === me.communityId || following.has(id));
    const connected = store.connected(me);
    const items: Record<string, unknown>[] = [];
    for (const id of ids) {
      const m = store.data.members[id]!;
      const withDetails = new Set(store.detailsOf(m).map((d) => d.clientId));
      // gleiche Regel wie beim Oeffnen (canSeeDetail): verbunden UND beide Kreise mit Fahrt-Details
      const mayOpen = id === me.communityId || (connected.has(id) && store.policy(me).details && store.policy(m).details);
      for (const a of store.data.activities[id] ?? []) {
        if (a.startedAt < before) items.push({ type: "activity", at: a.startedAt, author: author(m), activity: a, ...(mayOpen && withDetails.has(a.clientId) ? { details: true } : {}) });
      }
      for (const a of store.data.achievements[id] ?? []) if (a.at < before) items.push({ type: "achievement", at: a.at, author: author(m), achievement: a });
    }
    items.sort((a, b) => (b.at as number) - (a.at as number));
    return items.slice(0, max);
  }

  function dashboard(me: Member) {
    const ws = weekStart(now());
    const visible = store.visibleMembers(me);
    const rows = visible.map((m) => {
      const w = (store.data.activities[m.communityId] ?? []).filter((a) => a.startedAt >= ws);
      return { author: author(m), rides: w.length, hours: w.reduce((s, a) => s + a.durationSec, 0) / 3600, km: w.reduce((s, a) => s + a.distanceKm, 0),
        tss: w.reduce((s, a) => s + a.tss, 0), gainM: w.reduce((s, a) => s + a.gainM, 0) };
    });
    const active = rows.filter((r) => r.rides > 0);
    const top = (k: "hours" | "km" | "tss") => active.slice().sort((a, b) => b[k] - a[k]).slice(0, 10).map((r) => ({ author: r.author, value: Math.round(r[k] * 10) / 10 }));
    const recent = visible.flatMap((m) => (store.data.achievements[m.communityId] ?? []).filter((a) => a.at >= now() - 14 * DAY).map((a) => ({ author: author(m), achievement: a })))
      .sort((a, b) => b.achievement.at - a.achievement.at).slice(0, 20);
    return {
      weekStart: ws, members: rows.length, activeMembers: active.length, me: author(me),
      totals: { rides: active.reduce((s, r) => s + r.rides, 0), hours: active.reduce((s, r) => s + r.hours, 0), km: active.reduce((s, r) => s + r.km, 0), gainM: active.reduce((s, r) => s + r.gainM, 0) },
      leaderboard: { hours: top("hours"), km: top("km"), tss: top("tss") }, recentAchievements: recent,
    };
  }

  /** Kreis fuer den Verwalter (mit Mitgliederzahl) */
  const circleView = (c: Circle) => ({ ...c, members: Object.values(store.data.members).filter((x) => (x.circleId ?? STANDARD_CIRCLE) === c.id).length });

  async function handleOwner(req: IncomingMessage, res: ServerResponse, p: string, m: string, me: Member) {
    const key = String(req.headers["x-owner-key"] ?? "");
    rateLimit(`owner:${me.communityId}`, 60);
    // Kein Hinweis, ob es am Schluessel oder an der Rolle liegt
    if (!store.verifyOwner(me, key)) { rateLimit(`auth:${clientIp(req)}`, authLimit); throw new HttpError(403, "Nicht erlaubt"); }
    const t = now();

    if (m === "GET" && p === "/v1/owner/overview") {
      const circles = Object.values(store.data.circles ?? {}).sort((a, b) => (a.id === STANDARD_CIRCLE ? -1 : b.id === STANDARD_CIRCLE ? 1 : a.createdAt - b.createdAt)).map(circleView);
      const invites = Object.values(store.data.invites).filter((i) => i.uses < i.maxUses && (i.expiresAt === undefined || i.expiresAt > t))
        .sort((a, b) => b.createdAt - a.createdAt).map((i) => ({ code: i.code, circleId: i.circleId ?? STANDARD_CIRCLE, note: i.note, createdAt: i.createdAt, expiresAt: i.expiresAt, uses: i.uses, maxUses: i.maxUses }));
      const members = Object.values(store.data.members).map((x) => ({ ...author(x), circleId: x.circleId ?? STANDARD_CIRCLE, joinedAt: x.joinedAt, lastSeen: x.lastSeen, isOwner: store.isOwner(x) }))
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
      const requests = store.pendingRequests(t).map((q) => ({ id: q.id, displayName: q.displayName, avatar: q.avatar, message: q.message, check: q.check, createdAt: q.createdAt, expiresAt: q.expiresAt }));
      return send(res, 200, { circles, invites, members, requests, requestsOpen: !store.data.requestsClosed, limits: { circles: MAX_CIRCLES, openInvites: MAX_OPEN_INVITES, inviteUses: MAX_INVITE_USES, inviteDays: MAX_INVITE_TTL_DAYS } });
    }
    if (m === "POST" && p === "/v1/owner/circles") {
      const b = await readJson(req);
      const c = store.createCircle(text(b.name, 30, "name")!, features(b.features), visibility(b.visibility ?? "all"), t);
      if (!c) throw new HttpError(409, `Höchstens ${MAX_CIRCLES} Kreise`);
      await store.save(); log("Verwaltung: Kreis angelegt.");
      return send(res, 201, circleView(c));
    }
    const ci = /^\/v1\/owner\/circles\/([A-Za-z0-9_-]{1,20})$/.exec(p);
    if (ci) {
      const c = store.data.circles?.[ci[1]!];
      if (!c) throw new HttpError(404, "Kreis nicht gefunden");
      if (m === "PATCH") {
        const b = await readJson(req);
        // erst alles pruefen, dann gemeinsam uebernehmen (kein halb geaenderter Kreis bei einem Fehler)
        const name = b.name !== undefined ? text(b.name, 30, "name")! : c.name;
        const feats = b.features !== undefined ? features(b.features) : c.features;
        const vis = b.visibility !== undefined ? visibility(b.visibility) : c.visibility;
        if (b.suspended !== undefined && typeof b.suspended !== "boolean") throw new HttpError(400, "suspended: true/false");
        const suspended = b.suspended !== undefined ? (b.suspended as boolean) : c.suspended;
        Object.assign(c, { name, features: feats, visibility: vis, suspended });
        // Wer nicht mehr live fahren darf, verschwindet sofort von der Live-Tafel
        for (const x of Object.values(store.data.members)) if ((x.circleId ?? STANDARD_CIRCLE) === c.id && !store.policy(x).live) live.drop(x.communityId);
        await store.save(); log("Verwaltung: Kreis geändert.");
        return send(res, 200, circleView(c));
      }
      if (m === "DELETE") {
        const b = await readJson(req);
        // Bestaetigung mit dem Namen: kein versehentliches Aufloesen
        if (b.confirm !== c.name) throw new HttpError(400, "Zum Auflösen den Namen des Kreises bestätigen");
        if (c.id === STANDARD_CIRCLE) throw new HttpError(409, "Der Standard-Kreis bleibt – Mitglieder einzeln entfernen");
        const r = store.deleteCircle(c.id)!;
        for (const id of r.removed) live.drop(id);
        await store.save(); log(`Verwaltung: Kreis aufgelöst (${r.removed.length} Mitglieder entfernt).`);
        return send(res, 200, { removed: r.removed.length });
      }
    }
    if (m === "POST" && p === "/v1/owner/invites") {
      const b = await readJson(req);
      const circleId = text(b.circleId, 20, "circleId")!;
      const c = store.data.circles?.[circleId];
      if (!c) throw new HttpError(404, "Kreis nicht gefunden");
      if (c.suspended) throw new HttpError(409, "Kreis ist pausiert");
      if (store.openInvites(t).length >= MAX_OPEN_INVITES) throw new HttpError(409, `Höchstens ${MAX_OPEN_INVITES} offene Einladungen`);
      const uses = Math.round(num(b.maxUses ?? 1, 1, MAX_INVITE_USES, "maxUses")!);
      const days = Math.round(num(b.days ?? 7, 1, MAX_INVITE_TTL_DAYS, "days")!);
      const inv = store.createInvite(uses, text(b.note, 60, "note", true), { circleId, expiresAt: t + days * DAY, now: t });
      await store.save(); log("Verwaltung: Einladung erstellt.");
      return send(res, 201, { code: inv.code, circleId, note: inv.note, createdAt: inv.createdAt, expiresAt: inv.expiresAt, uses: 0, maxUses: uses });
    }
    if (m === "PATCH" && p === "/v1/owner/settings") {
      const b = await readJson(req);
      if (typeof b.requestsOpen !== "boolean") throw new HttpError(400, "requestsOpen: true/false");
      store.data.requestsClosed = !b.requestsOpen;
      await store.save(); log(`Verwaltung: Anfragen ${b.requestsOpen ? "an" : "aus"}.`);
      return send(res, 200, { requestsOpen: b.requestsOpen });
    }
    const rq = /^\/v1\/owner\/requests\/([A-Za-z0-9_-]{12})\/(approve|reject)$/.exec(p);
    if (rq && m === "POST") {
      if (rq[2] === "reject") {
        if (!store.rejectRequest(rq[1]!, t)) throw new HttpError(404, "Anfrage nicht gefunden");
        await store.save(); log("Verwaltung: Anfrage abgelehnt.");
        return send(res, 200, { rejected: true });
      }
      const b = await readJson(req);
      const r = store.approveRequest(rq[1]!, text(b.circleId, 20, "circleId")!, t);
      if (r === "notFound") throw new HttpError(404, "Anfrage nicht gefunden");
      if (r === "circle") throw new HttpError(409, "Kreis nicht gefunden oder pausiert");
      await store.save(); log("Verwaltung: Anfrage freigeschaltet.");
      return send(res, 200, { approved: true });
    }
    const iv = /^\/v1\/owner\/invites\/(RIDE-[0-9A-Z-]{6,9})$/.exec(p);
    if (iv && m === "DELETE") {
      const ok = store.revokeInvite(iv[1]!);
      if (ok) { await store.save(); log("Verwaltung: Einladung widerrufen."); }
      return send(res, 200, { revoked: ok });
    }
    const mb = /^\/v1\/owner\/members\/([A-Za-z0-9_-]{6,30})$/.exec(p);
    if (mb) {
      const target = store.memberByPublic(mb[1]!);
      if (!target) throw new HttpError(404, "Mitglied nicht gefunden");
      if (store.isOwner(target)) throw new HttpError(409, "Das bist du");
      if (m === "PATCH") {
        const b = await readJson(req);
        if (!store.moveMember(target, text(b.circleId, 20, "circleId")!)) throw new HttpError(404, "Kreis nicht gefunden");
        if (!store.policy(target).live) live.drop(target.communityId);
        await store.save(); log("Verwaltung: Mitglied verschoben.");
        return send(res, 200, { ok: true });
      }
      if (m === "DELETE") {
        live.drop(target.communityId);
        await curves.deleteAll(target.communityId);
        store.remove(target);
        await store.save(); log("Verwaltung: Mitglied entfernt.");
        return send(res, 200, { removed: true });
      }
    }
    throw new HttpError(404, "Unbekannter Endpunkt");
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? "/", "http://x");
    const p = url.pathname, m = req.method ?? "GET";
    // Ohne Zugang: Limit je IP. Mit Zugang: je Mitglieds-ID (in auth); ungueltige Zugaenge zaehlen dort ebenfalls auf die IP.
    const ip = clientIp(req);
    if (!req.headers.authorization) rateLimit(`ip:${ip}`);
    if (m === "POST" && (p === "/v1/join" || p === "/v1/recover" || p === "/v1/owner/claim")) rateLimit(`auth:${ip}`, authLimit);
    if (m === "GET" && p === "/v1/health") return send(res, 200, { ok: true, api: API_VERSION, name: "RideApp Community" });
    if ((m === "GET" || m === "HEAD") && sendWeb(req, res, p)) return;
    if (p.startsWith("/web/api/")) return handleWeb(req, res, p, m, url, ip);

    // Admin: Einladungen erzeugen und auflisten (nur mit Admin-Schluessel)
    if ((m === "POST" || m === "GET") && p === "/v1/admin/invites") {
      const t = String(req.headers["x-admin-token"] ?? "");
      if (!o.adminToken || !safeEqual(t, o.adminToken)) throw new HttpError(403, "Nicht erlaubt");
      if (m === "GET") {
        const invites = Object.values(store.data.invites).sort((a, b) => b.createdAt - a.createdAt)
          .map((i) => ({ code: i.code, ...(i.note ? { note: i.note } : {}), circleId: i.circleId ?? STANDARD_CIRCLE, createdAt: i.createdAt, ...(i.expiresAt ? { expiresAt: i.expiresAt } : {}), uses: i.uses, maxUses: i.maxUses, left: Math.max(0, i.maxUses - i.uses) }));
        return send(res, 200, { invites });
      }
      const b = await readJson(req);
      const circleId = text(b.circleId, 20, "circleId", true);
      if (circleId && !store.data.circles?.[circleId]) throw new HttpError(404, "Kreis nicht gefunden");
      const inv = store.createInvite(num(b.maxUses ?? 1, 1, 100, "maxUses")!, text(b.note, 60, "note", true), { circleId, now: now() });
      await store.save();
      return send(res, 201, inv);
    }
    // Admin: Einmal-Code, mit dem ein Mitglied in der Desktop-App Verwalter wird (15 min, einmalig)
    if (m === "POST" && p === "/v1/admin/owner-code") {
      const t = String(req.headers["x-admin-token"] ?? "");
      if (!o.adminToken || !safeEqual(t, o.adminToken)) throw new HttpError(403, "Nicht erlaubt");
      const r = store.createOwnerClaim(now());
      log("Verwalter-Code erzeugt.");
      return send(res, 201, r);
    }

    if (m === "POST" && p === "/v1/join") {
      const b = await readJson(req);
      const r = store.join(text(b.invite, 40, "invite")!, text(b.displayName, 40, "displayName")!, avatar(b.avatar), now());
      if (!r) throw new HttpError(403, "Einladungscode ungueltig oder schon verbraucht");
      await store.save();
      log(`Neues Mitglied (${store.data.members[r.member.communityId] ? "ok" : "?"}).`);
      return send(res, 201, { communityId: r.member.communityId, publicId: r.member.publicId, token: r.token, recoveryCode: r.recoveryCode });
    }
    if (m === "POST" && p === "/v1/recover") {
      const b = await readJson(req);
      const r = store.recover(text(b.communityId, 20, "communityId")!, text(b.recoveryCode, 40, "recoveryCode")!);
      if (!r) throw new HttpError(403, "Community-ID oder Wiederherstellungscode falsch");
      await store.save();
      return send(res, 200, { communityId: r.member.communityId, publicId: r.member.publicId, token: r.token, recoveryCode: r.recoveryCode });
    }

    // ---- Beitrittsanfrage ohne Code: stellen, nachfragen/abholen, zurueckziehen (ohne Zugang, nur mit Schluessel der Anfrage) ----
    if (m === "POST" && p === "/v1/join-requests") {
      rateLimit(`auth:${ip}`, authLimit);
      if (!store.requestsOpen()) throw new HttpError(403, "Diese Community nimmt gerade keine Anfragen an – bitte nach einem Einladungscode fragen");
      rateLimit(`jr:${ip}`, 3, 3_600_000); // hoechstens 3 Anfragen je Stunde und IP
      const b = await readJson(req);
      const r = store.createJoinRequest(text(b.displayName, 40, "displayName")!, avatar(b.avatar), text(b.message, JOIN_MESSAGE_MAX, "message", true), now());
      if (r === "closed") throw new HttpError(403, "Diese Community nimmt gerade keine Anfragen an – bitte nach einem Einladungscode fragen");
      if (r === "full") throw new HttpError(409, "Gerade warten zu viele Anfragen – bitte später erneut versuchen");
      await store.save();
      log("Neue Beitrittsanfrage.");
      return send(res, 201, r);
    }
    const jr = /^\/v1\/join-requests\/([A-Za-z0-9_-]{1,40})$/.exec(p);
    if (jr && (m === "GET" || m === "DELETE")) {
      const id = jr[1]!, secret = String(req.headers["x-request-secret"] ?? "");
      // falscher Schluessel und unbekannte ID verhalten sich gleich; Fehlversuche zaehlen aufs Anmelde-Limit
      if (!REQUEST_ID.test(id) || secret.length < 20 || secret.length > 100) { rateLimit(`auth:${ip}`, authLimit); throw new HttpError(404, "Anfrage nicht gefunden"); }
      if (m === "DELETE") {
        const ok = store.cancelRequest(id, secret, now());
        if (!ok) { rateLimit(`auth:${ip}`, authLimit); throw new HttpError(404, "Anfrage nicht gefunden"); }
        await store.save();
        return send(res, 200, { cancelled: true });
      }
      const r = store.pickupRequest(id, secret, now());
      if (!r) { rateLimit(`auth:${ip}`, authLimit); throw new HttpError(404, "Anfrage nicht gefunden oder abgelaufen"); }
      if (r.status === "pending") return send(res, 200, r);
      await store.save();
      if (r.status === "rejected") return send(res, 200, { status: "rejected" });
      log("Neues Mitglied (Anfrage freigeschaltet).");
      return send(res, 200, { status: "approved", communityId: r.member.communityId, publicId: r.member.publicId, token: r.token, recoveryCode: r.recoveryCode });
    }

    // ---- ab hier angemeldet ----
    const me = auth(req);
    const pol = store.policy(me);
    // Kreis pausiert: nur noch eigenen Status ansehen und austreten
    // Kreis pausiert: eigenen Status ansehen und eigene Daten loeschen bleibt immer moeglich (Teilen zuruecknehmen, Details/Statistik
    // ausschalten, Live beenden, Handys abmelden, austreten) – alles andere ist gesperrt
    if (!pol.active && !(m === "DELETE" || (m === "GET" && (p === "/v1/me" || p === "/v1/web/sessions")))) throw new HttpError(403, "Dein Community-Zugang ist gerade pausiert");
    if (p === "/v1/me") {
      // Nur eigene Freischaltungen – nie Kreisnamen oder Zuordnung anderer
      if (m === "GET") return send(res, 200, { communityId: me.communityId, ...author(me), joinedAt: me.joinedAt,
        following: [...store.following(me)].filter((id) => store.data.members[id] && store.canSee(me, store.data.members[id]!)).map((id) => store.data.members[id]!.publicId),
        role: pol.owner ? "owner" : "member", active: pol.active, features: { feed: pol.feed, live: pol.live, details: pol.details, web: pol.web } });
      if (m === "PUT") {
        const b = await readJson(req);
        if (b.displayName !== undefined) me.displayName = text(b.displayName, 40, "displayName")!;
        if (b.avatar !== undefined) me.avatar = avatar(b.avatar);
        if (b.level !== undefined) me.level = Math.round(num(b.level, 1, 999, "level")!);
        await store.save();
        return send(res, 200, { ok: true });
      }
      if (m === "DELETE") { live.drop(me.communityId); await curves.deleteAll(me.communityId); store.remove(me); await store.save(); log("Mitglied ausgetreten, Daten geloescht."); return send(res, 200, { deleted: true }); }
    }
    if (m === "POST" && p === "/v1/me/recovery") { const code = store.newRecovery(me); await store.save(); return send(res, 200, { recoveryCode: code }); }

    // ---- Web-Zugang fuer Handy/Browser: Kopplungscode erzeugen, Geraete ansehen und abmelden ----
    if (m === "POST" && p === "/v1/web/pair") {
      if (!pol.web) throw new HttpError(403, "Die Handy-Ansicht ist für dich nicht freigeschaltet");
      rateLimit(`pair:${me.communityId}`, 10);
      const r = store.createPairing(me, now());
      return send(res, 200, { ...r, ttlSec: Math.round((r.expiresAt - now()) / 1000) });
    }
    if (m === "GET" && p === "/v1/web/sessions") {
      return send(res, 200, { sessions: store.webSessionsOf(me, now()).map(({ id, label, createdAt, lastUsed, expiresAt }) => ({ id, label, createdAt, lastUsed, expiresAt })) });
    }
    const ws = /^\/v1\/web\/sessions(?:\/([A-Za-z0-9_-]{12}))?$/.exec(p);
    if (ws && m === "DELETE") { const n = store.revokeWeb(me, ws[1]); await store.save(); return send(res, 200, { revoked: n }); }

    const act = /^\/v1\/activities\/([A-Za-z0-9-]{8,64})$/.exec(p);
    if (act) {
      if (m === "PUT") { store.upsertActivity(me, parseActivity(await readJson(req), act[1]!, now())); await store.save(); return send(res, 200, { ok: true }); }
      if (m === "DELETE") { const ok = store.deleteActivity(me, act[1]!); await store.save(); return send(res, 200, { deleted: ok }); }
    }
    // Persoenliche Statistik (privat): ersetzen oder loeschen
    if (p === "/v1/stats") {
      if (m === "PUT") { store.setStats(me, parseStats(await readJson(req, MAX_STATS_BODY), now())); await store.save(); return send(res, 200, { ok: true }); }
      if (m === "DELETE") { const had = store.deleteStats(me); if (had) await store.save(); return send(res, 200, { deleted: had }); }
    }
    // Geteilte Trainings: eigene Liste ersetzen/loeschen; lesen = eigene + die der Verbundenen (beide mit Freischaltung „feed“)
    if (p === "/v1/workouts") {
      if (m === "PUT") {
        if (!pol.feed) throw new HttpError(403, "Die Community ist in deinem Kreis nicht freigeschaltet");
        const list = parseWorkouts((await readJson(req, MAX_WORKOUTS_BODY)).workouts);
        store.setWorkouts(me, list); await store.save();
        return send(res, 200, { ok: true, stored: list.length });
      }
      if (m === "DELETE") { const n = store.workoutsOf(me).length; store.setWorkouts(me, []); if (n) await store.save(); return send(res, 200, { deleted: n }); }
      if (m === "GET") return send(res, 200, { own: store.workoutsOf(me).map((w) => w.id), connected: store.connectedWorkouts(me).map((x) => ({ author: author(x.member), workouts: x.workouts })) });
    }
    // Fahrt-Details (privat): gesammelt hochladen, einzeln oder alle loeschen
    if (p === "/v1/details") {
      if (m === "PUT") {
        const b = await readJson(req);
        if (!Array.isArray(b.items) || b.items.length > MAX_DETAILS_PER_REQUEST) throw new HttpError(400, `items: Liste mit hoechstens ${MAX_DETAILS_PER_REQUEST} Fahrten`);
        const t = now();
        const items = b.items.map((x) => parseDetail(x, t));
        store.upsertDetails(me, items, t); await store.save();
        return send(res, 200, { ok: true, stored: items.length });
      }
      if (m === "DELETE") { const n = store.deleteDetails(me); await curves.deleteAll(me.communityId); await store.save(); return send(res, 200, { deleted: n }); }
      if (m === "GET") return send(res, 200, { ids: store.detailsOf(me).map((d) => d.clientId) });
    }
    const det = /^\/v1\/details\/([A-Za-z0-9-]{8,64})$/.exec(p);
    if (det && m === "DELETE") { const n = store.deleteDetails(me, det[1]!); await curves.delete(me.communityId, det[1]!); await store.save(); return send(res, 200, { deleted: n }); }
    // Verlaeufe (privat, nur zu Fahrten mit Details): einzeln hochladen/loeschen, Liste, alle loeschen
    if (p === "/v1/curves") {
      if (m === "GET") { const have = new Set(await curves.ids(me.communityId)); return send(res, 200, { ids: store.detailsOf(me).map((d) => d.clientId).filter((id) => have.has(id)) }); }
      if (m === "DELETE") return send(res, 200, { deleted: await curves.deleteAll(me.communityId) });
    }
    const cur = /^\/v1\/curves\/([A-Za-z0-9-]{8,64})$/.exec(p);
    if (cur && m === "PUT") {
      if (!store.policy(me).details) throw new HttpError(403, "Fahrt-Details sind in deinem Kreis nicht freigeschaltet");
      const c = parseCurves(await readJson(req, MAX_CURVES_BODY), now());
      if (c.clientId !== cur[1]) throw new HttpError(400, "clientId passt nicht");
      if (!store.detail(me, c.clientId)) throw new HttpError(409, "Erst die Fahrt-Details hochladen");
      await curves.put(me.communityId, c);
      // nur Verlaeufe zu vorhandenen Details behalten, hoechstens die neuesten MAX_CURVES_PER_MEMBER
      const keep = new Set([...store.detailsOf(me)].sort((a, b) => b.startedAt - a.startedAt).slice(0, MAX_CURVES_PER_MEMBER).map((d) => d.clientId));
      await curves.prune(me.communityId, keep);
      return send(res, 200, { ok: true, stored: keep.has(c.clientId) });
    }
    if (cur && m === "DELETE") return send(res, 200, { deleted: await curves.delete(me.communityId, cur[1]!) });
    const ach = /^\/v1\/achievements\/([A-Za-z0-9:._-]{1,100})$/.exec(p);
    if (ach && m === "PUT") { const added = store.upsertAchievement(me, parseAchievement(await readJson(req), ach[1]!, now())); await store.save(); return send(res, 200, { added }); }

    const fol = /^\/v1\/follow\/([A-Za-z0-9_-]{6,30})$/.exec(p);
    if (fol && (m === "PUT" || m === "DELETE")) {
      const target = store.memberByPublic(fol[1]!);
      // Unsichtbare (anderer Kreis) verhalten sich wie nicht vorhanden; Entfolgen geht immer
      if (!target || (m === "PUT" && !store.canSee(me, target))) throw new HttpError(404, "Mitglied nicht gefunden");
      store.follow(me, target, m === "PUT");
      await store.save();
      return send(res, 200, { following: m === "PUT" && target.communityId !== me.communityId });
    }

    // ---- Gemeinsam fahren: nur RAM, nur Verbundene. Werte nur, wer selbst gerade teilt; vor der Fahrt nur „wer fährt wo“ ----
    if (p === "/v1/live") {
      if (m === "PUT") {
        if (!pol.live) throw new HttpError(403, "Gemeinsam fahren ist für dich nicht freigeschaltet");
        if (!live.put(me.communityId, parseLive(await readJson(req)))) throw new HttpError(429, "Zu häufig – höchstens alle 10 s");
        return send(res, 200, { ok: true, ttlSec: 60 });
      }
      if (m === "DELETE") { live.drop(me.communityId); return send(res, 200, { ok: true }); }
      if (m === "GET") {
        const sharing = pol.live && live.isLive(me.communityId);
        const connected = new Set([...store.connected(me)].filter((id) => store.policy(store.data.members[id]!).live));
        const riders: Record<string, unknown>[] = [];
        // Vorschau ohne Werte nur auf ausdrücklichen Wunsch (?peek=1, ab 1.9) – ältere Apps bekommen wie bisher nichts
        if (pol.live && (sharing || url.searchParams.get("peek") === "1")) {
          for (const id of connected) {
            const e = live.get(id), x = store.data.members[id];
            if (!e || !x) continue;
            const { at, ...vals } = e;
            // Wer selbst (noch) nicht teilt, sieht nur Name, Art und Strecke – keine Werte (Gegenseitigkeit)
            riders.push(sharing ? { author: author(x), ...vals, ageSec: Math.max(0, Math.round((now() - at) / 1000)) }
              : { author: author(x), mode: e.mode, paused: e.paused, ...(e.name ? { name: e.name } : {}), ...(e.route ? { route: e.route } : {}) });
          }
          riders.sort((a, b) => ((b.sec as number) ?? 0) - ((a.sec as number) ?? 0) || String((a.author as { displayName: string }).displayName).localeCompare(String((b.author as { displayName: string }).displayName)));
        }
        const waves = (sharing ? live.takeWaves(me.communityId) : []).filter((w) => connected.has(w.from) && store.data.members[w.from])
          .map((w) => ({ author: author(store.data.members[w.from]!), at: w.at }));
        return send(res, 200, { sharing, riders, waves });
      }
    }
    const wave = /^\/v1\/live\/wave\/([A-Za-z0-9_-]{6,30})$/.exec(p);
    if (wave && m === "POST") {
      const target = store.memberByPublic(wave[1]!);
      if (!target || !pol.live || !store.policy(target).live || !store.connected(me).has(target.communityId) || !live.isLive(target.communityId) || !live.isLive(me.communityId)) throw new HttpError(404, "Gerade nicht gemeinsam unterwegs");
      if (!live.wave(me.communityId, target.communityId)) throw new HttpError(429, "Schon gewunken – gleich wieder");
      return send(res, 200, { ok: true });
    }

    // ---- Verwaltung: nur der Verwalter, nur mit Verwalter-Schluessel (nie ueber die Handy-Ansicht) ----
    if (m === "POST" && p === "/v1/owner/claim") {
      const b = await readJson(req);
      const key = store.claimOwner(me, text(b.code, 40, "code")!, now());
      if (!key) throw new HttpError(403, "Code ungültig oder abgelaufen");
      await store.save();
      log("Verwalter eingerichtet.");
      return send(res, 200, { ownerKey: key });
    }
    if (p.startsWith("/v1/owner/")) return handleOwner(req, res, p, m, me);

    if (m === "GET" && p === "/v1/feed") {
      const scope = url.searchParams.get("scope") === "following" ? "following" : "all";
      const before = Number(url.searchParams.get("before") ?? Number.MAX_SAFE_INTEGER);
      const max = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") ?? 30) || 30));
      return send(res, 200, { items: feed(me, scope, Number.isFinite(before) ? before : Number.MAX_SAFE_INTEGER, max) });
    }
    if (m === "GET" && p === "/v1/members") {
      const following = store.following(me), connected = store.connected(me);
      return send(res, 200, { members: store.visibleMembers(me).map((x) => memberView(x, me, following, connected)).sort((a, b) => b.week.hours - a.week.hours || a.displayName.localeCompare(b.displayName)) });
    }
    if (m === "GET" && p === "/v1/dashboard") return send(res, 200, dashboard(me));

    throw new HttpError(404, "Unbekannter Endpunkt");
  }

  return async (req: IncomingMessage, res: ServerResponse) => {
    try { await handle(req, res); }
    catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      log(`Interner Fehler: ${(e as Error).message}`);
      send(res, 500, { error: "Interner Fehler" });
    }
  };
}

export async function startCommunityServer(o: AppOptions & { port: number; host?: string }): Promise<{ server: Server; port: number; close(): Promise<void> }> {
  const server = createServer(createCommunityApp(o));
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(o.port, o.host ?? "127.0.0.1", () => resolve()); });
  const port = (server.address() as { port: number }).port;
  return { server, port, close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }) };
}
