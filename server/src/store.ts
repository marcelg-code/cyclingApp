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

export interface Data {
  version: 1;
  members: Record<string, Member>;
  invites: Record<string, Invite>;
  /** [followerCommunityId, followeeCommunityId] */
  follows: [string, string][];
  activities: Record<string, Activity[]>;
  achievements: Record<string, AchievementPost[]>;
}

export const MAX_ITEMS_PER_MEMBER = 2000;
const empty = (): Data => ({ version: 1, members: {}, invites: {}, follows: [], activities: {}, achievements: {} });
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
export const newInviteCode = () => `RIDE-${Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("")}`;

export class Store {
  data: Data = empty();
  private byToken = new Map<string, string>();
  private byPublic = new Map<string, string>();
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
    this.data.follows = this.data.follows.filter(([a, b]) => a !== m.communityId && b !== m.communityId);
    this.byToken.delete(m.tokenHash); this.byPublic.delete(m.publicId);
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
  upsertAchievement(m: Member, a: AchievementPost) {
    const list = (this.data.achievements[m.communityId] ??= []);
    if (list.some((x) => x.key === a.key)) return false;
    list.push(a);
    list.sort((x, y) => y.at - x.at);
    if (list.length > MAX_ITEMS_PER_MEMBER) list.length = MAX_ITEMS_PER_MEMBER;
    return true;
  }
}
