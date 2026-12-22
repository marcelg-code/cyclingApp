import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import type { AchievementPost, Activity, Avatar, Member, Store } from "./store";
import { LiveBoard, type LiveEntry } from "./live";

/**
 * RideApp-Community-API (v1). Wird nur von den lokalen RideApp-Diensten aufgerufen (Server zu Server) – kein CORS,
 * keine Cookies, keine HTML-Ausgabe. Zugang per Bearer-Token (serverseitig nur als SHA-256 gespeichert).
 * In Produktion hinter einem HTTPS-Reverse-Proxy betreiben (z. B. Caddy), siehe docs/COMMUNITY.md.
 */
export const API_VERSION = "1";
export const MAX_BODY = 64 * 1024;
const HEADERS = {
  "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY", "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
};
const DAY = 86_400_000;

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
const SPECIALS = new Set(["white", "green", "polka", "yellow", "pink", "champion", "rainbow", "retro", "gold"]);
/** Avatar: Farbe, Emoji oder Initialen oder gezeichneter Fahrer – nie ein Bild (keine URLs, kein Freitext ausser Emoji). */
function avatar(v: unknown): Avatar {
  if (!isObj(v)) return { color: "#3da5ff" };
  const color = typeof v.color === "string" && HEX.test(v.color) ? v.color : "#3da5ff";
  const emoji = typeof v.emoji === "string" && [...v.emoji].length <= 4 && v.emoji.length <= 16 ? v.emoji : undefined;
  const r = v.rider;
  if (v.style === "rider" && isObj(r) && [r.helmet, r.jersey, r.accent, r.skin].every((c) => typeof c === "string" && HEX.test(c)) && PATTERNS.has(String(r.pattern))) {
    return { style: "rider", color, rider: { helmet: String(r.helmet), jersey: String(r.jersey), accent: String(r.accent), skin: String(r.skin), pattern: String(r.pattern), glasses: r.glasses === true,
      ...(typeof r.special === "string" && SPECIALS.has(r.special) ? { special: r.special } : {}) } };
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
function parseAchievement(b: Record<string, unknown>, key: string, now: number): AchievementPost {
  return {
    key, at: num(b.at, 946_684_800_000, now + DAY, "at")!, kind: text(b.kind, 30, "kind")!, icon: text(b.icon, 16, "icon")!,
    title: text(b.title, 100, "title")!, ...(b.detail !== undefined ? { detail: text(b.detail, 160, "detail", true) } : {}), sharedAt: now,
  };
}

const LIVE_MODES = new Set(["workout", "route", "free"]);
/** Live-Update: nur diese Felder, grob begrenzt – keine HF, kein Gewicht, kein GPS. */
function parseLive(b: Record<string, unknown>): Omit<LiveEntry, "at"> {
  const mode = String(b.mode);
  if (!LIVE_MODES.has(mode)) throw new HttpError(400, "mode ungueltig");
  if (typeof b.paused !== "boolean") throw new HttpError(400, "paused ungueltig");
  return {
    km: Math.round(num(b.km, 0, 2000, "km")! * 10) / 10, kmh: Math.round(num(b.kmh, 0, 150, "kmh")!), sec: Math.round(num(b.sec, 0, 48 * 3600, "sec")!),
    mode: mode as LiveEntry["mode"], paused: b.paused,
    ...(b.name !== undefined ? { name: text(b.name, 60, "name", true) } : {}),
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

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) throw new HttpError(415, "JSON erwartet");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) { size += (c as Buffer).length; if (size > MAX_BODY) throw new HttpError(413, "Anfrage zu gross"); chunks.push(c as Buffer); }
  try { const v = JSON.parse(Buffer.concat(chunks).toString("utf8")); if (!isObj(v)) throw new Error(); return v; }
  catch { throw new HttpError(400, "Ungueltiges JSON"); }
}

export function createCommunityApp(o: AppOptions) {
  const { store } = o;
  const now = o.now ?? Date.now;
  const log = o.log ?? (() => {});
  const limit = o.rateLimitPerMin ?? 240;
  const authLimit = o.authLimitPerMin ?? 10;
  const hits = new Map<string, { n: number; t: number }>();
  const live = new LiveBoard(now);
  const send = (res: ServerResponse, status: number, body: unknown) => { res.writeHead(status, HEADERS); res.end(JSON.stringify(body)); };

  // Feste Minuten-Fenster je Schluessel. Schluessel kommen nur aus IP bzw. gepruefter Mitglieds-ID –
  // nie aus frei waehlbaren Headern (sonst bekaeme jede Anfrage einen neuen Zaehler).
  function rateLimit(key: string, max = limit) {
    const t = Math.floor(now() / 60_000);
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
      ...author(m), joinedAt: m.joinedAt, isMe: m.communityId === me.communityId, following: following.has(m.communityId), connected: connected.has(m.communityId),
      week: { rides: week.length, hours: week.reduce((s, a) => s + a.durationSec, 0) / 3600, km: week.reduce((s, a) => s + a.distanceKm, 0) },
      total: { rides: (store.data.activities[m.communityId] ?? []).length },
    };
  }

  function feed(me: Member, scope: "all" | "following", before: number, max: number) {
    const following = store.following(me);
    const ids = Object.keys(store.data.members).filter((id) => scope === "all" || id === me.communityId || following.has(id));
    const items: Record<string, unknown>[] = [];
    for (const id of ids) {
      const m = store.data.members[id]!;
      for (const a of store.data.activities[id] ?? []) if (a.startedAt < before) items.push({ type: "activity", at: a.startedAt, author: author(m), activity: a });
      for (const a of store.data.achievements[id] ?? []) if (a.at < before) items.push({ type: "achievement", at: a.at, author: author(m), achievement: a });
    }
    items.sort((a, b) => (b.at as number) - (a.at as number));
    return items.slice(0, max);
  }

  function dashboard(me: Member) {
    const ws = weekStart(now());
    const rows = Object.values(store.data.members).map((m) => {
      const w = (store.data.activities[m.communityId] ?? []).filter((a) => a.startedAt >= ws);
      return { author: author(m), rides: w.length, hours: w.reduce((s, a) => s + a.durationSec, 0) / 3600, km: w.reduce((s, a) => s + a.distanceKm, 0),
        tss: w.reduce((s, a) => s + a.tss, 0), gainM: w.reduce((s, a) => s + a.gainM, 0) };
    });
    const active = rows.filter((r) => r.rides > 0);
    const top = (k: "hours" | "km" | "tss") => active.slice().sort((a, b) => b[k] - a[k]).slice(0, 10).map((r) => ({ author: r.author, value: Math.round(r[k] * 10) / 10 }));
    const recent = Object.values(store.data.members).flatMap((m) => (store.data.achievements[m.communityId] ?? []).filter((a) => a.at >= now() - 14 * DAY).map((a) => ({ author: author(m), achievement: a })))
      .sort((a, b) => b.achievement.at - a.achievement.at).slice(0, 20);
    return {
      weekStart: ws, members: rows.length, activeMembers: active.length, me: author(me),
      totals: { rides: active.reduce((s, r) => s + r.rides, 0), hours: active.reduce((s, r) => s + r.hours, 0), km: active.reduce((s, r) => s + r.km, 0), gainM: active.reduce((s, r) => s + r.gainM, 0) },
      leaderboard: { hours: top("hours"), km: top("km"), tss: top("tss") }, recentAchievements: recent,
    };
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? "/", "http://x");
    const p = url.pathname, m = req.method ?? "GET";
    // Ohne Zugang: Limit je IP. Mit Zugang: je Mitglieds-ID (in auth); ungueltige Zugaenge zaehlen dort ebenfalls auf die IP.
    const ip = clientIp(req);
    if (!req.headers.authorization) rateLimit(`ip:${ip}`);
    if (m === "POST" && (p === "/v1/join" || p === "/v1/recover")) rateLimit(`auth:${ip}`, authLimit);
    if (m === "GET" && p === "/v1/health") return send(res, 200, { ok: true, api: API_VERSION, name: "RideApp Community" });

    // Admin: Einladungen erzeugen (nur mit Admin-Schluessel)
    if (m === "POST" && p === "/v1/admin/invites") {
      const t = String(req.headers["x-admin-token"] ?? "");
      if (!o.adminToken || !safeEqual(t, o.adminToken)) throw new HttpError(403, "Nicht erlaubt");
      const b = await readJson(req);
      const inv = store.createInvite(num(b.maxUses ?? 1, 1, 100, "maxUses")!, text(b.note, 60, "note", true));
      await store.save();
      return send(res, 201, inv);
    }

    if (m === "POST" && p === "/v1/join") {
      const b = await readJson(req);
      const r = store.join(text(b.invite, 40, "invite")!, text(b.displayName, 40, "displayName")!, avatar(b.avatar));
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

    // ---- ab hier angemeldet ----
    const me = auth(req);
    if (p === "/v1/me") {
      if (m === "GET") return send(res, 200, { communityId: me.communityId, ...author(me), joinedAt: me.joinedAt, following: [...store.following(me)].map((id) => store.data.members[id]?.publicId) });
      if (m === "PUT") {
        const b = await readJson(req);
        if (b.displayName !== undefined) me.displayName = text(b.displayName, 40, "displayName")!;
        if (b.avatar !== undefined) me.avatar = avatar(b.avatar);
        if (b.level !== undefined) me.level = Math.round(num(b.level, 1, 999, "level")!);
        await store.save();
        return send(res, 200, { ok: true });
      }
      if (m === "DELETE") { live.drop(me.communityId); store.remove(me); await store.save(); log("Mitglied ausgetreten, Daten geloescht."); return send(res, 200, { deleted: true }); }
    }
    if (m === "POST" && p === "/v1/me/recovery") { const code = store.newRecovery(me); await store.save(); return send(res, 200, { recoveryCode: code }); }

    const act = /^\/v1\/activities\/([A-Za-z0-9-]{8,64})$/.exec(p);
    if (act) {
      if (m === "PUT") { store.upsertActivity(me, parseActivity(await readJson(req), act[1]!, now())); await store.save(); return send(res, 200, { ok: true }); }
      if (m === "DELETE") { const ok = store.deleteActivity(me, act[1]!); await store.save(); return send(res, 200, { deleted: ok }); }
    }
    const ach = /^\/v1\/achievements\/([A-Za-z0-9:._-]{1,100})$/.exec(p);
    if (ach && m === "PUT") { const added = store.upsertAchievement(me, parseAchievement(await readJson(req), ach[1]!, now())); await store.save(); return send(res, 200, { added }); }

    const fol = /^\/v1\/follow\/([A-Za-z0-9_-]{6,30})$/.exec(p);
    if (fol && (m === "PUT" || m === "DELETE")) {
      const target = store.memberByPublic(fol[1]!);
      if (!target) throw new HttpError(404, "Mitglied nicht gefunden");
      store.follow(me, target, m === "PUT");
      await store.save();
      return send(res, 200, { following: m === "PUT" && target.communityId !== me.communityId });
    }

    // ---- Gemeinsam fahren: nur RAM, nur Verbundene, nur wer selbst gerade teilt ----
    if (p === "/v1/live") {
      if (m === "PUT") {
        if (!live.put(me.communityId, parseLive(await readJson(req)))) throw new HttpError(429, "Zu häufig – höchstens alle 10 s");
        return send(res, 200, { ok: true, ttlSec: 60 });
      }
      if (m === "DELETE") { live.drop(me.communityId); return send(res, 200, { ok: true }); }
      if (m === "GET") {
        const sharing = live.isLive(me.communityId);
        const connected = store.connected(me);
        const riders: Record<string, unknown>[] = [];
        if (sharing) {
          for (const id of connected) {
            const e = live.get(id), x = store.data.members[id];
            if (!e || !x) continue;
            const { at, ...vals } = e;
            riders.push({ author: author(x), ...vals, ageSec: Math.max(0, Math.round((now() - at) / 1000)) });
          }
          riders.sort((a, b) => (b.sec as number) - (a.sec as number));
        }
        const waves = (sharing ? live.takeWaves(me.communityId) : []).filter((w) => connected.has(w.from) && store.data.members[w.from])
          .map((w) => ({ author: author(store.data.members[w.from]!), at: w.at }));
        return send(res, 200, { sharing, riders, waves });
      }
    }
    const wave = /^\/v1\/live\/wave\/([A-Za-z0-9_-]{6,30})$/.exec(p);
    if (wave && m === "POST") {
      const target = store.memberByPublic(wave[1]!);
      if (!target || !store.connected(me).has(target.communityId) || !live.isLive(target.communityId) || !live.isLive(me.communityId)) throw new HttpError(404, "Gerade nicht gemeinsam unterwegs");
      if (!live.wave(me.communityId, target.communityId)) throw new HttpError(429, "Schon gewunken – gleich wieder");
      return send(res, 200, { ok: true });
    }

    if (m === "GET" && p === "/v1/feed") {
      const scope = url.searchParams.get("scope") === "following" ? "following" : "all";
      const before = Number(url.searchParams.get("before") ?? Number.MAX_SAFE_INTEGER);
      const max = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") ?? 30) || 30));
      return send(res, 200, { items: feed(me, scope, Number.isFinite(before) ? before : Number.MAX_SAFE_INTEGER, max) });
    }
    if (m === "GET" && p === "/v1/members") {
      const following = store.following(me), connected = store.connected(me);
      return send(res, 200, { members: Object.values(store.data.members).map((x) => memberView(x, me, following, connected)).sort((a, b) => b.week.hours - a.week.hours || a.displayName.localeCompare(b.displayName)) });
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
