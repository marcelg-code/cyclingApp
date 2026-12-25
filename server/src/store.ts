import { createHash, randomBytes, randomInt } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/**
 * Datenhaltung der Community als eine JSON-Datei (atomar geschrieben). Fuer einen Freundeskreis voellig ausreichend;
 * spaeter austauschbar (z. B. SQLite/Postgres), die Schnittstelle bleibt gleich.
 */
export interface RiderLook { helmet: string; jersey: string; accent: string; pattern: string; skin: string; glasses: boolean; special?: string }
export interface Avatar { style?: "emoji" | "initials" | "rider"; emoji?: string; color: string; rider?: RiderLook }
export interface Member {
  communityId: string;
  /** oeffentliche, nichtssagende Kennung (zum Folgen) – die Community-ID sieht nur das Mitglied selbst */
  publicId: string;
  tokenHash: string;
  recoveryHash: string;
  displayName: string;
  avatar: Avatar;
  level: number;
  joinedAt: number;
  lastSeen: number;
}
export interface Activity {
  clientId: string; startedAt: number; name: string; category: string; kind: "indoor" | "outdoor" | "import"; app?: string;
  durationSec: number; distanceKm: number; gainM: number; avgPower: number; np: number; tss: number; drops: number; avgHr?: number; wkg?: number;
  sharedAt: number;
}
export interface AchievementPost { key: string; at: number; kind: string; icon: string; title: string; detail?: string; sharedAt: number }
export interface Invite { code: string; createdAt: number; uses: number; maxUses: number; note?: string }
/**
 * Fahrt-Details fuer die Web-Ansicht (privat): Kennzahlen, Zonen, Bestleistung je Intervall vs. 90 Tage davor.
 * Sichtbar fuer das Mitglied selbst; ist die Fahrt in der Community geteilt, auch fuer verbundene Mitglieder.
 * Nie Gewicht, W/kg, FTP, GPS oder Rohdaten (siehe core/community.ts `rideDetail`).
 */
export interface RideEffort { sec: number; watts: number | null; best90: number | null }
export interface RideDetail {
  clientId: string; startedAt: number; name: string; category: string; kind: "indoor" | "outdoor" | "import"; app?: string;
  durationSec: number; distanceKm: number; gainM: number; workKj: number; avgPower: number; maxPower: number; np: number; if: number; tss: number;
  avgSpeed: number; avgCadence?: number; avgHr?: number; maxHr?: number; powerEstimated?: boolean; zones: number[]; efforts: RideEffort[]; updatedAt: number;
}
/** Web-Zugang (Handy/Browser, nur lesen): Cookie-Wert nur als SHA-256 gespeichert. */
export interface WebSession { id: string; communityId: string; label: string; createdAt: number; lastUsed: number; expiresAt: number }

export interface Data {
  version: 1;
  members: Record<string, Member>;
  invites: Record<string, Invite>;
  /** [followerCommunityId, followeeCommunityId] */
  follows: [string, string][];
  activities: Record<string, Activity[]>;
  achievements: Record<string, AchievementPost[]>;
  /** Web-Zugaenge, Schluessel = SHA-256 des Cookie-Werts */
  webSessions: Record<string, WebSession>;
  /** Fahrt-Details je Mitglied (neueste zuerst) */
  details: Record<string, RideDetail[]>;
  /** Persoenliche Statistik je Mitglied (Tagessummen, Level, Einheiten) – nur fuer das Mitglied selbst */
  stats?: Record<string, PersonalStats>;
}

/** Persoenliche Statistik fuer die Web-Ansicht (privat): Tagessummen je Indoor/Outdoor, keine Einzelfahrten. */
export interface StatsDay { d: string; k: "i" | "o"; n: number; sec: number; km: number; hm: number; kj: number; tss?: number; z?: number[] }
export interface StatsUnit { singular: string; plural: string; icon: string; basis: "kcal" | "kwh"; per: number }
export interface PersonalStats {
  level: number; title: string; drops: number; progress: number; toNext: number;
  fun: StatsUnit[]; mountain: { name: string; heightM: number; icon: string }; days: StatsDay[]; goal?: { metric: "hours" | "km" | "tss"; value: number }; updatedAt: number;
}

export const MAX_ITEMS_PER_MEMBER = 2000;
const empty = (): Data => ({ version: 1, members: {}, invites: {}, follows: [], activities: {}, achievements: {}, webSessions: {}, details: {} });
/** Fahrt-Details: hoechstens so viele je Mitglied, aelter als 400 Tage fallen weg */
export const MAX_DETAILS_PER_MEMBER = 600;
export const DETAIL_MAX_AGE_MS = 400 * 86_400_000;
/** Web-Zugang: hoechstens so lange gueltig, hoechstens so viele je Mitglied (aelteste fallen weg) */
export const WEB_SESSION_TTL_MS = 90 * 86_400_000;
export const MAX_WEB_SESSIONS = 5;
/** Kopplungscode fuer das Handy: so lange gueltig, einmalig */
export const PAIR_TTL_MS = 10 * 60_000;
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Community-ID: „RA-XXXX-XXXX-XX“ (Crockford-Base32 ohne I, L, O, U – gut ablesbar, 50 Bit Zufall). */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export function newCommunityId(): string {
  const c = Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  return `RA-${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}`;
}
export const newPublicId = () => randomBytes(9).toString("base64url");
export const newToken = () => randomBytes(32).toString("base64url");
/** Wiederherstellungscode: 5 × 5 Zeichen, gut abschreibbar */
export function newRecoveryCode(): string {
  return Array.from({ length: 5 }, () => Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("")).join("-");
}
/** Kopplungscode „XXXX-XXXX“ (40 Bit, gut abtippbar) */
export function newPairCode(): string {
  const c = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  return `${c.slice(0, 4)}-${c.slice(4)}`;
}
export const newInviteCode = () => `RIDE-${Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("")}`;

export class Store {
  data: Data = empty();
  private byToken = new Map<string, string>();
  private byPublic = new Map<string, string>();
  /** Kopplungscodes nur im Arbeitsspeicher (Hash → Mitglied, Ablauf) – nach einem Neustart einfach neu erzeugen */
  private pairings = new Map<string, { communityId: string; expiresAt: number }>();
  private writing: Promise<void> = Promise.resolve();
  private dirty = false;

  constructor(private file: string | null) {}

  async load() {
    if (!this.file) return;
    try {
      const d = JSON.parse(await readFile(this.file, "utf8")) as Data;
      if (d.version === 1) this.data = { ...empty(), ...d };
    } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
    this.reindex();
  }

  reindex() {
    this.byToken.clear(); this.byPublic.clear();
    for (const m of Object.values(this.data.members)) { this.byToken.set(m.tokenHash, m.communityId); this.byPublic.set(m.publicId, m.communityId); }
  }

  /** Aenderungen gesammelt und atomar schreiben (temp + rename). */
  save(): Promise<void> {
    if (!this.file) return Promise.resolve();
    this.dirty = true;
    this.writing = this.writing.then(async () => {
      if (!this.dirty) return;
      this.dirty = false;
      await mkdir(dirname(this.file!), { recursive: true });
      const tmp = `${this.file}.${randomBytes(3).toString("hex")}.tmp`;
      await writeFile(tmp, JSON.stringify(this.data), { mode: 0o600 });
      await rename(tmp, this.file!);
    });
    return this.writing;
  }

  memberByToken(token: string): Member | null {
    const id = this.byToken.get(sha256(token));
    return id ? this.data.members[id] ?? null : null;
  }
  memberByPublic(publicId: string): Member | null {
    const id = this.byPublic.get(publicId);
    return id ? this.data.members[id] ?? null : null;
  }

  createInvite(maxUses = 1, note?: string): Invite {
    const inv: Invite = { code: newInviteCode(), createdAt: Date.now(), uses: 0, maxUses, ...(note ? { note } : {}) };
    this.data.invites[inv.code] = inv;
    return inv;
  }

  /** Beitritt mit Einladung: neue, dauerhafte Community-ID; Token und Wiederherstellungscode nur einmal im Klartext. */
  join(inviteCode: string, displayName: string, avatar: Avatar): { member: Member; token: string; recoveryCode: string } | null {
    const inv = this.data.invites[inviteCode];
    if (!inv || inv.uses >= inv.maxUses) return null;
    let communityId = newCommunityId();
    while (this.data.members[communityId]) communityId = newCommunityId();
    let publicId = newPublicId();
    while (this.byPublic.has(publicId)) publicId = newPublicId();
    const token = newToken(), recoveryCode = newRecoveryCode();
    const member: Member = {
      communityId, publicId, tokenHash: sha256(token), recoveryHash: sha256(recoveryCode), displayName, avatar, level: 1, joinedAt: Date.now(), lastSeen: Date.now(),
    };
    inv.uses++;
    this.data.members[communityId] = member;
    this.byToken.set(member.tokenHash, communityId); this.byPublic.set(publicId, communityId);
    return { member, token, recoveryCode };
  }

  /** Neuer Rechner: mit Community-ID + Wiederherstellungscode neuen Zugang ausstellen (alter Zugang und Code werden ungueltig). */
  recover(communityId: string, recoveryCode: string): { member: Member; token: string; recoveryCode: string } | null {
    const m = this.data.members[communityId];
    if (!m || m.recoveryHash !== sha256(recoveryCode)) return null;
    this.byToken.delete(m.tokenHash);
    this.revokeWeb(m); // neuer Rechner, evtl. altes Geraet verloren: auch alle Web-Zugaenge beenden
    const token = newToken(), code = newRecoveryCode();
    m.tokenHash = sha256(token); m.recoveryHash = sha256(code);
    this.byToken.set(m.tokenHash, communityId);
    return { member: m, token, recoveryCode: code };
  }

  newRecovery(m: Member): string {
    const code = newRecoveryCode();
    m.recoveryHash = sha256(code);
    return code;
  }

  /** Austreten: alle Daten des Mitglieds loeschen (auch Folgen in beide Richtungen). */
  remove(m: Member) {
    delete this.data.members[m.communityId];
    delete this.data.activities[m.communityId];
    delete this.data.achievements[m.communityId];
    delete this.data.details[m.communityId];
    if (this.data.stats) delete this.data.stats[m.communityId];
    this.data.follows = this.data.follows.filter(([a, b]) => a !== m.communityId && b !== m.communityId);
    this.revokeWeb(m);
    this.byToken.delete(m.tokenHash); this.byPublic.delete(m.publicId);
  }

  // ---------- Web-Zugang (Handy/Browser, nur lesen) ----------
  /** Neuer Kopplungscode fuer ein Mitglied; ein noch offener Code des Mitglieds wird ersetzt. */
  createPairing(m: Member, now: number): { code: string; expiresAt: number } {
    for (const [h, p] of this.pairings) if (p.communityId === m.communityId || p.expiresAt <= now) this.pairings.delete(h);
    const code = newPairCode(), expiresAt = now + PAIR_TTL_MS;
    this.pairings.set(sha256(code), { communityId: m.communityId, expiresAt });
    return { code, expiresAt };
  }

  /** Code einloesen (einmalig): neuer Web-Zugang, Cookie-Wert nur hier im Klartext. */
  redeemPairing(code: string, label: string, now: number): { token: string; session: WebSession } | null {
    const h = sha256(code.toUpperCase());
    const p = this.pairings.get(h);
    this.pairings.delete(h);
    if (!p || p.expiresAt <= now) return null;
    const member = this.data.members[p.communityId];
    if (!member) return null;
    this.pruneWeb(now);
    const mine = Object.entries(this.data.webSessions).filter(([, s]) => s.communityId === member.communityId).sort(([, a], [, b]) => a.createdAt - b.createdAt);
    while (mine.length >= MAX_WEB_SESSIONS) delete this.data.webSessions[mine.shift()![0]];
    const token = newToken();
    const session: WebSession = { id: randomBytes(9).toString("base64url"), communityId: member.communityId, label, createdAt: now, lastUsed: now, expiresAt: now + WEB_SESSION_TTL_MS };
    this.data.webSessions[sha256(token)] = session;
    return { token, session };
  }

  /** Web-Zugang zum Cookie-Wert (abgelaufene gelten nicht). */
  webSession(token: string, now: number): { session: WebSession; member: Member } | null {
    const s = this.data.webSessions[sha256(token)];
    if (!s || s.expiresAt <= now) return null;
    const member = this.data.members[s.communityId];
    return member ? { session: s, member } : null;
  }

  webSessionsOf(m: Member, now: number): WebSession[] {
    return Object.values(this.data.webSessions).filter((s) => s.communityId === m.communityId && s.expiresAt > now).sort((a, b) => b.lastUsed - a.lastUsed);
  }

  /** Einen (id) oder alle Web-Zugaenge des Mitglieds beenden; liefert die Anzahl. */
  revokeWeb(m: Member, id?: string): number {
    let n = 0;
    for (const [h, s] of Object.entries(this.data.webSessions)) {
      if (s.communityId === m.communityId && (id === undefined || s.id === id)) { delete this.data.webSessions[h]; n++; }
    }
    for (const [h, p] of this.pairings) if (p.communityId === m.communityId && id === undefined) this.pairings.delete(h);
    return n;
  }

  /** Web-Zugang per Cookie-Wert beenden (Abmelden am Handy). */
  revokeWebToken(token: string): boolean {
    const h = sha256(token);
    if (!this.data.webSessions[h]) return false;
    delete this.data.webSessions[h];
    return true;
  }

  pruneWeb(now: number) {
    for (const [h, s] of Object.entries(this.data.webSessions)) if (s.expiresAt <= now) delete this.data.webSessions[h];
  }

  following(m: Member): Set<string> {
    return new Set(this.data.follows.filter(([a]) => a === m.communityId).map(([, b]) => b));
  }
  followers(m: Member): Set<string> {
    return new Set(this.data.follows.filter(([, b]) => b === m.communityId).map(([a]) => a));
  }
  /** Verbunden = gegenseitiges Folgen */
  connected(m: Member): Set<string> {
    const back = this.followers(m);
    return new Set([...this.following(m)].filter((id) => back.has(id)));
  }
  follow(m: Member, target: Member, on: boolean) {
    this.data.follows = this.data.follows.filter(([a, b]) => !(a === m.communityId && b === target.communityId));
    if (on && m.communityId !== target.communityId) this.data.follows.push([m.communityId, target.communityId]);
  }

  upsertActivity(m: Member, a: Activity) {
    const list = (this.data.activities[m.communityId] ??= []);
    const i = list.findIndex((x) => x.clientId === a.clientId);
    if (i >= 0) list[i] = a; else list.push(a);
    list.sort((x, y) => y.startedAt - x.startedAt);
    if (list.length > MAX_ITEMS_PER_MEMBER) list.length = MAX_ITEMS_PER_MEMBER;
  }
  deleteActivity(m: Member, clientId: string): boolean {
    const list = this.data.activities[m.communityId] ?? [];
    const n = list.length;
    this.data.activities[m.communityId] = list.filter((x) => x.clientId !== clientId);
    return this.data.activities[m.communityId]!.length !== n;
  }
  // ---------- Persoenliche Statistik (privat) ----------
  setStats(m: Member, s: PersonalStats) { (this.data.stats ??= {})[m.communityId] = s; }
  statsOf(m: Member): PersonalStats | null { return this.data.stats?.[m.communityId] ?? null; }
  deleteStats(m: Member): boolean { const had = !!this.data.stats?.[m.communityId]; if (had) delete this.data.stats![m.communityId]; return had; }

  // ---------- Fahrt-Details (privat) ----------
  upsertDetails(m: Member, items: RideDetail[], now: number) {
    const list = (this.data.details[m.communityId] ??= []);
    for (const d of items) {
      const i = list.findIndex((x) => x.clientId === d.clientId);
      if (i >= 0) list[i] = d; else list.push(d);
    }
    this.pruneDetails(m, now);
  }
  pruneDetails(m: Member, now: number) {
    const list = (this.data.details[m.communityId] ?? []).filter((x) => x.startedAt >= now - DETAIL_MAX_AGE_MS);
    list.sort((x, y) => y.startedAt - x.startedAt);
    if (list.length > MAX_DETAILS_PER_MEMBER) list.length = MAX_DETAILS_PER_MEMBER;
    if (list.length) this.data.details[m.communityId] = list; else delete this.data.details[m.communityId];
  }
  /** Eine Fahrt oder (ohne clientId) alle Details loeschen; gibt die Anzahl zurueck. */
  deleteDetails(m: Member, clientId?: string): number {
    const list = this.data.details[m.communityId] ?? [];
    const keep = clientId ? list.filter((x) => x.clientId !== clientId) : [];
    const n = list.length - keep.length;
    if (keep.length) this.data.details[m.communityId] = keep; else delete this.data.details[m.communityId];
    return n;
  }
  detailsOf(m: Member): RideDetail[] { return this.data.details[m.communityId] ?? []; }
  detail(m: Member, clientId: string): RideDetail | null { return this.detailsOf(m).find((x) => x.clientId === clientId) ?? null; }
  /** Darf `viewer` die Details dieser Fahrt sehen? Eigene immer; fremde nur, wenn verbunden und die Fahrt geteilt ist. */
  canSeeDetail(viewer: Member, owner: Member, clientId: string): boolean {
    if (viewer.communityId === owner.communityId) return true;
    if (!this.connected(viewer).has(owner.communityId)) return false;
    return (this.data.activities[owner.communityId] ?? []).some((a) => a.clientId === clientId);
  }

  upsertAchievement(m: Member, a: AchievementPost) {
    const list = (this.data.achievements[m.communityId] ??= []);
    if (list.some((x) => x.key === a.key)) return false;
    list.push(a);
    list.sort((x, y) => y.at - x.at);
    if (list.length > MAX_ITEMS_PER_MEMBER) list.length = MAX_ITEMS_PER_MEMBER;
    return true;
  }
}
