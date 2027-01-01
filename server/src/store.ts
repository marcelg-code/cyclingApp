import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/**
 * Datenhaltung der Community als eine JSON-Datei (atomar geschrieben). Fuer einen Freundeskreis voellig ausreichend;
 * spaeter austauschbar (z. B. SQLite/Postgres), die Schnittstelle bleibt gleich.
 */
export interface RiderLook { helmet: string; jersey: string; accent: string; pattern: string; skin: string; glasses: boolean; special?: string; glassesStyle?: string; socks?: string }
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
  /** Kreis (vom Verwalter vergeben); fehlt = Standard */
  circleId?: string;
}
export interface Activity {
  clientId: string; startedAt: number; name: string; category: string; kind: "indoor" | "outdoor" | "import"; app?: string;
  durationSec: number; distanceKm: number; gainM: number; avgPower: number; np: number; tss: number; drops: number; avgHr?: number; wkg?: number;
  sharedAt: number;
}
export interface AchievementPost { key: string; at: number; kind: string; icon: string; title: string; detail?: string; sharedAt: number }
export interface Invite { code: string; createdAt: number; uses: number; maxUses: number; note?: string;
  /** Kreis, in den der Code fuehrt (fehlt = Standard) */ circleId?: string;
  /** Ablauf (fehlt = unbegrenzt, nur fuer Codes per Server-Befehl) */ expiresAt?: number }

/**
 * Kreise: der Verwalter ordnet jedes Mitglied genau einem Kreis zu und steuert je Kreis, was freigeschaltet ist.
 * Mitglieder sehen weder Kreisnamen noch Zuordnung – nur ihre eigenen Freischaltungen.
 */
export type CircleFeature = "feed" | "live" | "details" | "web";
export const CIRCLE_FEATURES: CircleFeature[] = ["feed", "live", "details", "web"];
export interface Circle {
  id: string; name: string; createdAt: number;
  /** feed = Community sehen und gesehen werden · live = Gemeinsam fahren · details = Fahrt-Details mit Verbundenen · web = Handy-Ansicht */
  features: Record<CircleFeature, boolean>;
  /** all = sieht alle Kreise mit „all“ · circle = sieht (und wird gesehen von) nur dem eigenen Kreis */
  visibility: "all" | "circle";
  /** pausiert: kein Zugang (Daten bleiben), Einladungen des Kreises gelten nicht */
  suspended: boolean;
}
/** Verwalter: genau ein Mitglied; Verwaltungsaktionen brauchen zusaetzlich den Verwalter-Schluessel (nur als Hash gespeichert) */
export interface OwnerInfo { communityId: string; keyHash: string; since: number }
/**
 * Beitrittsanfrage ohne Code: der Verwalter schaltet frei, der Zugang entsteht erst beim Abholen (kein Token im Klartext gespeichert).
 * Abholen nur mit dem geheimen Schluessel der Anfrage (nur als SHA-256 gespeichert). Das Pruefwort zeigen App und Verwaltung gleich an.
 */
export interface JoinRequest {
  id: string; secretHash: string; displayName: string; avatar: Avatar; message?: string; check: string;
  createdAt: number; expiresAt: number; status: "pending" | "approved" | "rejected"; circleId?: string; decidedAt?: number;
}
/** Was ein Mitglied darf (aus Kreis und Rolle berechnet) */
export interface MemberPolicy { owner: boolean; active: boolean; circleId: string; visibility: "all" | "circle"; feed: boolean; live: boolean; details: boolean; web: boolean }
/**
 * Fahrt-Details fuer die Web-Ansicht (privat): Kennzahlen, Zonen, Bestleistung je Intervall vs. 90 Tage davor.
 * Sichtbar fuer das Mitglied selbst; ist die Fahrt in der Community geteilt, auch fuer verbundene Mitglieder.
 * Nie Gewicht, W/kg, FTP, GPS oder Rohdaten (siehe core/community.ts `rideDetail`).
 */
export interface RideEffort { sec: number; watts: number | null; best90: number | null }
export interface RideDetail {
  clientId: string; startedAt: number; name: string; category: string; kind: "indoor" | "outdoor" | "import"; app?: string;
  durationSec: number; distanceKm: number; gainM: number; workKj: number; avgPower: number; maxPower: number; np: number; if: number; tss: number;
  avgSpeed: number; avgCadence?: number; avgHr?: number; maxHr?: number; hrZones?: number[]; /** HF auch fuer Verbundene */ hrShared?: boolean; powerEstimated?: boolean; zones: number[]; efforts: RideEffort[]; updatedAt: number;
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
  /** Kreise (immer mindestens „standard“) */
  circles?: Record<string, Circle>;
  /** Verwalter (fehlt = noch keiner eingerichtet) */
  owner?: OwnerInfo;
  /** Beitrittsanfragen ohne Code (Schluessel = Anfrage-ID) */
  joinRequests?: Record<string, JoinRequest>;
  /** Verwalter hat Anfragen abgeschaltet */
  requestsClosed?: boolean;
  /** Geteilte eigene Trainings je Mitglied (nur fuer Verbundene sichtbar) */
  workouts?: Record<string, SharedWorkout[]>;
}

/** Eigenes Training zum Teilen: nur Name, Beschreibung, Kollektionen und Schritte in % FTP (keine Watt, keine Person). */
export type SharedStep =
  | { type: "steady"; durationSec: number; percentFtp: number; label?: string; cadence?: number }
  | { type: "ramp"; durationSec: number; fromPercent: number; toPercent: number; label?: string; cadence?: number }
  | { type: "repeat"; times: number; steps: SharedStep[] };
export interface SharedWorkout { id: string; name: string; description?: string; collections?: string[]; steps: SharedStep[] }
export const MAX_SHARED_WORKOUTS = 30;

/** Persoenliche Statistik fuer die Web-Ansicht (privat): Tagessummen je Indoor/Outdoor, keine Einzelfahrten. */
export interface StatsDay { d: string; k: "i" | "o"; n: number; sec: number; km: number; hm: number; kj: number; tss?: number; z?: number[]; hz?: number[] }
export interface StatsBest { w: number; d: string; r: string; o?: true }
export interface StatsBests { sec: number; all: StatsBest; recent: StatsBest[] }
export interface StatsUnit { singular: string; plural: string; icon: string; basis: "kcal" | "kwh"; per: number }
/** Auszug aus dem Trainingsplan (wie core/planAgenda.ts PlanDigest) – nur fuer das Mitglied selbst */
export interface PlanSession { d: string; k: string; n: string; min: number; tss: number; s: "open" | "done" | "replaced" | "missed" | "paused"; p: number[] }
export interface PlanDigest { name: string; icon: string; start: string; upTo: string; focus: string[]; /** laufende Pause (ohne Grund) */ pause?: { from: string; to?: string }; sessions: PlanSession[] }
export interface PersonalStats {
  level: number; title: string; drops: number; progress: number; toNext: number;
  fun: StatsUnit[]; mountain: { name: string; heightM: number; icon: string }; days: StatsDay[]; goal?: { metric: "hours" | "km" | "tss"; value: number }; bests?: StatsBests[]; plan?: PlanDigest; updatedAt: number;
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
/** Kreise und Einladungen: Grenzen gegen Wildwuchs und Durchprobieren */
export const STANDARD_CIRCLE = "standard";
export const MAX_CIRCLES = 10;
export const MAX_OPEN_INVITES = 50;
export const MAX_INVITE_USES = 20;
export const MAX_INVITE_TTL_DAYS = 30;
/** Einmal-Code zum Einrichten des Verwalters: so lange gueltig, hoechstens so viele Fehlversuche */
export const OWNER_CLAIM_TTL_MS = 15 * 60_000;
export const OWNER_CLAIM_MAX_TRIES = 5;
/** Fehlversuche aller Mitglieder zusammen, ab denen der Code verfaellt (der Code hat 125 Bit – das ist nur eine Notbremse) */
export const OWNER_CLAIM_MAX_TOTAL = 50;
/** Beitrittsanfragen: so lange gueltig (auch nach der Freischaltung zum Abholen), hoechstens so viele offen */
export const JOIN_REQUEST_TTL_MS = 7 * 86_400_000;
export const MAX_PENDING_REQUESTS = 20;
export const JOIN_MESSAGE_MAX = 140;
const ALL_FEATURES = (): Record<CircleFeature, boolean> => ({ feed: true, live: true, details: true, web: true });
const standardCircle = (now: number): Circle => ({ id: STANDARD_CIRCLE, name: "Standard", createdAt: now, features: ALL_FEATURES(), visibility: "all", suspended: false });
/** Gleich lange Hex-Hashes zeitkonstant vergleichen */
const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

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
/** Pruefwort einer Beitrittsanfrage „XXX-XXX“ (nur zum Wiedererkennen, kein Geheimnis) */
export function newCheckWord(): string {
  const c = Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  return `${c.slice(0, 3)}-${c.slice(3)}`;
}
/** Einladung „RIDE-XXXX-XXXX“ (40 Bit; zusammen mit Ablauf und Beitritts-Limit je IP nicht durchprobierbar) */
export function newInviteCode(): string {
  const c = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  return `RIDE-${c.slice(0, 4)}-${c.slice(4)}`;
}
/** Eingabe einer Einladung vereinheitlichen (Gross/klein, Leerzeichen egal) */
/**
 * Getippten Einladungscode vereinheitlichen: Gross, ohne Leerzeichen/Bindestriche, O→0 und I/L→1 (kommen im Alphabet nicht vor),
 * dann die Bindestriche wieder setzen. Neues Format RIDE-XXXX-XXXX, altes RIDE-XXXXXX. Alles andere bleibt ohne Treffer.
 */
export function normalizeInvite(raw: string): string {
  const c = raw.toUpperCase().replace(/[\s\-\u2010-\u2015]+/g, "");
  if (!c.startsWith("RIDE")) return c;
  const body = c.slice(4).replace(/O/g, "0").replace(/[IL]/g, "1");
  if (body.length === 8) return `RIDE-${body.slice(0, 4)}-${body.slice(4)}`;
  if (body.length === 6) return `RIDE-${body}`;
  return c;
}
export const newCircleId = () => randomBytes(6).toString("base64url");

export class Store {
  data: Data = empty();
  private byToken = new Map<string, string>();
  private byPublic = new Map<string, string>();
  /** Kopplungscodes nur im Arbeitsspeicher (Hash → Mitglied, Ablauf) – nach einem Neustart einfach neu erzeugen */
  private pairings = new Map<string, { communityId: string; expiresAt: number }>();
  /** Einmal-Code fuer den Verwalter (nur im Arbeitsspeicher, nur einer gleichzeitig) */
  private ownerClaim: { hash: string; expiresAt: number; tries: Map<string, number>; total: number } | null = null;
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

  /** Kreise anlegen, falls es (alte Daten) noch keine gibt; unbekannte Zuordnungen fallen auf Standard */
  private ensureCircles() {
    const c = (this.data.circles ??= {});
    if (!c[STANDARD_CIRCLE]) c[STANDARD_CIRCLE] = standardCircle(Date.now());
  }

  reindex() {
    this.ensureCircles();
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

  createInvite(maxUses = 1, note?: string, opts: { circleId?: string; expiresAt?: number; now?: number } = {}): Invite {
    this.ensureCircles();
    let code = newInviteCode();
    while (this.data.invites[code]) code = newInviteCode();
    const circleId = opts.circleId && this.data.circles![opts.circleId] ? opts.circleId : STANDARD_CIRCLE;
    const inv: Invite = { code, createdAt: opts.now ?? Date.now(), uses: 0, maxUses, ...(note ? { note } : {}), circleId, ...(opts.expiresAt ? { expiresAt: opts.expiresAt } : {}) };
    this.data.invites[inv.code] = inv;
    return inv;
  }

  /** Ist die Einladung einloesbar? (Plaetze frei, nicht abgelaufen, Kreis vorhanden und nicht pausiert) */
  inviteUsable(inv: Invite | undefined, now = Date.now()): inv is Invite {
    if (!inv || inv.uses >= inv.maxUses || (inv.expiresAt !== undefined && inv.expiresAt <= now)) return false;
    const c = this.data.circles?.[inv.circleId ?? STANDARD_CIRCLE];
    return !!c && !c.suspended;
  }

  /** Beitritt mit Einladung: neue, dauerhafte Community-ID; Token und Wiederherstellungscode nur einmal im Klartext. */
  join(inviteCode: string, displayName: string, avatar: Avatar, now = Date.now()): { member: Member; token: string; recoveryCode: string } | null {
    const inv = this.data.invites[normalizeInvite(inviteCode)];
    if (!this.inviteUsable(inv, now)) return null;
    inv.uses++;
    return this.createMember(displayName, avatar, inv.circleId ?? STANDARD_CIRCLE, now);
  }

  private createMember(displayName: string, avatar: Avatar, circleId: string, now: number): { member: Member; token: string; recoveryCode: string } {
    let communityId = newCommunityId();
    while (this.data.members[communityId]) communityId = newCommunityId();
    let publicId = newPublicId();
    while (this.byPublic.has(publicId)) publicId = newPublicId();
    const token = newToken(), recoveryCode = newRecoveryCode();
    const member: Member = {
      communityId, publicId, tokenHash: sha256(token), recoveryHash: sha256(recoveryCode), displayName, avatar, level: 1, joinedAt: now, lastSeen: now,
      circleId,
    };
    this.data.members[communityId] = member;
    this.byToken.set(member.tokenHash, communityId); this.byPublic.set(publicId, communityId);
    return { member, token, recoveryCode };
  }

  // ---------- Beitrittsanfragen (ohne Code) ----------
  /** Nimmt die Community Anfragen an? Nur mit Verwalter (sonst liest sie niemand) und wenn er sie nicht abgeschaltet hat. */
  requestsOpen(): boolean { return !!this.data.owner && !this.data.requestsClosed; }

  pruneRequests(now = Date.now()): boolean {
    const r = this.data.joinRequests;
    if (!r) return false;
    let changed = false;
    for (const [id, q] of Object.entries(r)) if (q.expiresAt <= now) { delete r[id]; changed = true; }
    return changed;
  }

  pendingRequests(now = Date.now()): JoinRequest[] {
    this.pruneRequests(now);
    return Object.values(this.data.joinRequests ?? {}).filter((q) => q.status === "pending").sort((a, b) => a.createdAt - b.createdAt);
  }

  /** Neue Anfrage; "closed" = nimmt keine an, "full" = zu viele offen. Der Schluessel steht nur hier einmal im Klartext. */
  createJoinRequest(displayName: string, avatar: Avatar, message: string | undefined, now = Date.now()): { id: string; secret: string; check: string; expiresAt: number } | "closed" | "full" {
    if (!this.requestsOpen()) return "closed";
    if (this.pendingRequests(now).length >= MAX_PENDING_REQUESTS) return "full";
    const all = (this.data.joinRequests ??= {});
    let id = newPublicId();
    while (all[id]) id = newPublicId();
    const secret = newToken(), check = newCheckWord();
    all[id] = { id, secretHash: sha256(secret), displayName, avatar, ...(message ? { message } : {}), check, createdAt: now, expiresAt: now + JOIN_REQUEST_TTL_MS, status: "pending" };
    return { id, secret, check, expiresAt: now + JOIN_REQUEST_TTL_MS };
  }

  /** Anfrage nur mit passendem Schluessel (zeitkonstant verglichen), sonst null – auch bei abgelaufen */
  private requestFor(id: string, secret: string, now: number): JoinRequest | null {
    this.pruneRequests(now);
    const q = this.data.joinRequests?.[id];
    if (!q || !secret || !sameHash(q.secretHash, sha256(secret))) return null;
    return q;
  }

  /** Verwalter: freischalten (Kreis muss nutzbar sein). Danach bleibt sie 7 Tage zum Abholen. */
  approveRequest(id: string, circleId: string, now = Date.now()): "ok" | "notFound" | "circle" {
    this.pruneRequests(now);
    const q = this.data.joinRequests?.[id];
    if (!q || q.status !== "pending") return "notFound";
    const c = this.data.circles?.[circleId];
    if (!c || c.suspended) return "circle";
    Object.assign(q, { status: "approved", circleId, decidedAt: now, expiresAt: now + JOIN_REQUEST_TTL_MS });
    return "ok";
  }

  rejectRequest(id: string, now = Date.now()): boolean {
    this.pruneRequests(now);
    const q = this.data.joinRequests?.[id];
    if (!q || q.status !== "pending") return false;
    Object.assign(q, { status: "rejected", decidedAt: now, message: undefined });
    return true;
  }

  /**
   * Anfragende App fragt nach: wartend, abgelehnt (dann geloescht) oder freigeschaltet – dann entsteht jetzt das Mitglied,
   * Token und Wiederherstellungscode gehen genau einmal heraus, die Anfrage wird geloescht.
   */
  pickupRequest(id: string, secret: string, now = Date.now()):
    | { status: "pending"; check: string; expiresAt: number } | { status: "rejected" } | { status: "approved"; member: Member; token: string; recoveryCode: string } | null {
    const q = this.requestFor(id, secret, now);
    if (!q) return null;
    if (q.status === "pending") return { status: "pending", check: q.check, expiresAt: q.expiresAt };
    delete this.data.joinRequests![id];
    if (q.status === "rejected") return { status: "rejected" };
    const c = this.data.circles?.[q.circleId ?? ""];
    if (!c || c.suspended) return { status: "rejected" }; // Kreis inzwischen aufgeloest/pausiert
    return { status: "approved", ...this.createMember(q.displayName, q.avatar, c.id, now) };
  }

  cancelRequest(id: string, secret: string, now = Date.now()): boolean {
    const q = this.requestFor(id, secret, now);
    if (!q) return false;
    delete this.data.joinRequests![id];
    return true;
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
    if (this.data.workouts) delete this.data.workouts[m.communityId];
    this.data.follows = this.data.follows.filter(([a, b]) => a !== m.communityId && b !== m.communityId);
    this.revokeWeb(m);
    this.byToken.delete(m.tokenHash); this.byPublic.delete(m.publicId);
    if (this.data.owner?.communityId === m.communityId) delete this.data.owner;
  }

  // ---------- Verwalter und Kreise ----------
  isOwner(m: Member): boolean { return this.data.owner?.communityId === m.communityId; }
  circleOf(m: Member): Circle {
    this.ensureCircles();
    return this.data.circles![m.circleId ?? STANDARD_CIRCLE] ?? this.data.circles![STANDARD_CIRCLE]!;
  }
  /** Rechte eines Mitglieds: Verwalter darf alles; sonst die Freischaltungen seines Kreises (pausiert = nichts) */
  policy(m: Member): MemberPolicy {
    const c = this.circleOf(m);
    if (this.isOwner(m)) return { owner: true, active: true, circleId: c.id, visibility: "all", feed: true, live: true, details: true, web: true };
    const on = !c.suspended;
    return { owner: false, active: on, circleId: c.id, visibility: c.visibility, feed: on && c.features.feed, live: on && c.features.live, details: on && c.features.details, web: on && c.features.web };
  }
  /**
   * Darf `a` das Mitglied `b` sehen (Feed, Mitglieder, Dashboard, Folgen, Live, Details)? Symmetrisch.
   * Sich selbst immer; der Verwalter sieht alle und wird von allen gesehen, die die Community sehen duerfen;
   * sonst beide mit Feed-Freischaltung und (gleicher Kreis oder beide Kreise „alle“).
   */
  canSee(a: Member, b: Member): boolean {
    if (a.communityId === b.communityId) return true;
    const pa = this.policy(a), pb = this.policy(b);
    if (pa.owner) return pb.active;
    if (pb.owner) return pa.feed;
    if (!pa.feed || !pb.feed) return false;
    return pa.circleId === pb.circleId || (pa.visibility === "all" && pb.visibility === "all");
  }
  /** Alle Mitglieder, die `me` sehen darf (inkl. sich selbst) */
  visibleMembers(me: Member): Member[] { return Object.values(this.data.members).filter((x) => this.canSee(me, x)); }

  /** Einmal-Code fuer den Verwalter erzeugen (nur ueber den Admin-Schluessel des Servers); ersetzt einen offenen Code */
  createOwnerClaim(now: number): { code: string; expiresAt: number } {
    const code = newRecoveryCode();
    this.ownerClaim = { hash: sha256(code), expiresAt: now + OWNER_CLAIM_TTL_MS, tries: new Map(), total: 0 };
    return { code, expiresAt: now + OWNER_CLAIM_TTL_MS };
  }
  /**
   * Code einloesen: `m` wird Verwalter (ein bisheriger verliert die Rolle), der Verwalter-Schluessel kommt nur hier im Klartext.
   * Falsche Codes zaehlen je Mitglied: nach OWNER_CLAIM_MAX_TRIES ist der Code fuer dieses Mitglied gesperrt (andere koennen ihn
   * so nicht fuer den Betreiber unbrauchbar machen); nach OWNER_CLAIM_MAX_TOTAL Fehlversuchen insgesamt verfaellt er ganz.
   */
  claimOwner(m: Member, code: string, now: number): string | null {
    const c = this.ownerClaim;
    if (!c || c.expiresAt <= now) { this.ownerClaim = null; return null; }
    const mine = c.tries.get(m.communityId) ?? 0;
    if (mine >= OWNER_CLAIM_MAX_TRIES) return null;
    if (!sameHash(sha256(code.trim().toUpperCase()), c.hash)) {
      c.tries.set(m.communityId, mine + 1);
      if (++c.total >= OWNER_CLAIM_MAX_TOTAL) this.ownerClaim = null;
      return null;
    }
    this.ownerClaim = null;
    const key = newToken();
    this.data.owner = { communityId: m.communityId, keyHash: sha256(key), since: now };
    return key;
  }
  /** Verwaltungsaktion erlaubt? Mitglied ist Verwalter UND der Schluessel stimmt */
  verifyOwner(m: Member, key: string): boolean {
    const o = this.data.owner;
    return !!o && o.communityId === m.communityId && /^[A-Za-z0-9_-]{40,60}$/.test(key) && sameHash(sha256(key), o.keyHash);
  }

  createCircle(name: string, features: Record<CircleFeature, boolean>, visibility: "all" | "circle", now: number): Circle | null {
    this.ensureCircles();
    if (Object.keys(this.data.circles!).length >= MAX_CIRCLES) return null;
    let id = newCircleId();
    while (this.data.circles![id]) id = newCircleId();
    const c: Circle = { id, name, createdAt: now, features, visibility, suspended: false };
    this.data.circles![id] = c;
    return c;
  }
  /** Kreis aufloesen: alle Mitglieder (ausser dem Verwalter) entfernen samt Daten, Einladungen des Kreises loeschen. Standard bleibt. */
  deleteCircle(id: string): { removed: string[] } | null {
    if (id === STANDARD_CIRCLE || !this.data.circles?.[id]) return null;
    const removed: string[] = [];
    for (const m of Object.values(this.data.members)) {
      if ((m.circleId ?? STANDARD_CIRCLE) !== id) continue;
      if (this.isOwner(m)) { m.circleId = STANDARD_CIRCLE; continue; }
      removed.push(m.communityId);
      this.remove(m);
    }
    for (const [code, inv] of Object.entries(this.data.invites)) if (inv.circleId === id) delete this.data.invites[code];
    delete this.data.circles[id];
    return { removed };
  }
  moveMember(m: Member, circleId: string): boolean {
    if (!this.data.circles?.[circleId]) return false;
    m.circleId = circleId;
    return true;
  }
  revokeInvite(code: string): boolean {
    const k = normalizeInvite(code);
    if (!this.data.invites[k]) return false;
    delete this.data.invites[k];
    return true;
  }
  openInvites(now: number): Invite[] { return Object.values(this.data.invites).filter((i) => this.inviteUsable(i, now)); }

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

  /**
   * Genutzt: Zugang gleitend verlaengern (gilt wieder WEB_SESSION_TTL_MS ab jetzt). Ein Handy bleibt also angemeldet,
   * solange es genutzt wird – bis zum Abmelden/Widerruf; nur nach 90 Tagen ohne Nutzung laeuft der Zugang aus.
   * Hoechstens stuendlich (keine Schreiblast je Anfrage). true = verlaengert (Cookie neu setzen, speichern).
   */
  touchWebSession(s: WebSession, now: number): boolean {
    if (now - s.lastUsed <= 3600_000) return false;
    s.lastUsed = now;
    s.expiresAt = now + WEB_SESSION_TTL_MS;
    return true;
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
  /** Verbunden = gegenseitiges Folgen – und beide duerfen sich (noch) sehen (Kreise, Pause) */
  connected(m: Member): Set<string> {
    const back = this.followers(m);
    return new Set([...this.following(m)].filter((id) => back.has(id) && !!this.data.members[id] && this.canSee(m, this.data.members[id]!)));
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

  // ---------- Geteilte Trainings (nur Verbundene) ----------
  setWorkouts(m: Member, list: SharedWorkout[]) {
    if (list.length) (this.data.workouts ??= {})[m.communityId] = list.slice(0, MAX_SHARED_WORKOUTS);
    else if (this.data.workouts) delete this.data.workouts[m.communityId];
  }
  workoutsOf(m: Member): SharedWorkout[] { return this.data.workouts?.[m.communityId] ?? []; }
  /** Trainings der Verbundenen – nur wenn beide die Community sehen duerfen (Freischaltung „feed“) */
  connectedWorkouts(me: Member): { member: Member; workouts: SharedWorkout[] }[] {
    if (!this.policy(me).feed) return [];
    return [...this.connected(me)].map((id) => this.data.members[id]!)
      .filter((m) => this.policy(m).feed && this.workoutsOf(m).length > 0)
      .map((m) => ({ member: m, workouts: this.workoutsOf(m) }));
  }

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
    if (!this.policy(viewer).details || !this.policy(owner).details) return false; // Kreis ohne Fahrt-Details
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
