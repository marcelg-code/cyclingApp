import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * Verlaeufe von Fahrten (Leistung, Trittfrequenz, Tempo, Hoehe, HF – je nach Freigabe), 1 Hz, Base64.
 * Eigene Dateien je Mitglied und Fahrt statt in community.json: die grosse Datei bleibt klein und schnell gespeichert.
 * Ordnername = SHA-256 der Community-ID (die ID selbst steht nicht im Dateisystem). Ohne Ordner: nur im Speicher (Tests).
 */
export interface StoredCurves {
  clientId: string;
  startedAt: number;
  sec: number;
  /** Verbundene duerfen die Verlaeufe sehen (nur bei geteilten Fahrten, siehe canSeeDetail) */
  shared: boolean;
  /** Verbundene duerfen auch den HF-Verlauf sehen */
  sharedHr: boolean;
  p?: string; c?: string; h?: string; s?: string; e?: string;
  updatedAt: number;
}

export const CURVE_ID = /^[A-Za-z0-9-]{8,64}$/;
/** Hoechstens so viele Fahrten mit Verlaeufen je Mitglied (die neuesten) */
export const MAX_CURVES_PER_MEMBER = 400;

const hashId = (communityId: string) => createHash("sha256").update(communityId).digest("hex").slice(0, 32);

export class CurveStore {
  private mem = new Map<string, Map<string, StoredCurves>>();
  constructor(private dir: string | null) {}

  private folder(communityId: string) { return join(this.dir!, hashId(communityId)); }
  private file(communityId: string, clientId: string) {
    if (!CURVE_ID.test(clientId)) throw new Error("clientId ungueltig");
    return join(this.folder(communityId), `${clientId}.json`);
  }

  async put(communityId: string, c: StoredCurves): Promise<void> {
    if (!this.dir) { (this.mem.get(communityId) ?? this.mem.set(communityId, new Map()).get(communityId)!).set(c.clientId, c); return; }
    const f = this.file(communityId, c.clientId);
    await mkdir(this.folder(communityId), { recursive: true, mode: 0o700 });
    const tmp = `${f}.${randomBytes(3).toString("hex")}.tmp`;
    await writeFile(tmp, JSON.stringify(c), { mode: 0o600 });
    await rename(tmp, f);
  }

  async get(communityId: string, clientId: string): Promise<StoredCurves | null> {
    if (!CURVE_ID.test(clientId)) return null;
    if (!this.dir) return this.mem.get(communityId)?.get(clientId) ?? null;
    try { return JSON.parse(await readFile(this.file(communityId, clientId), "utf8")) as StoredCurves; }
    catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return null; throw e; }
  }

  async ids(communityId: string): Promise<string[]> {
    if (!this.dir) return [...(this.mem.get(communityId)?.keys() ?? [])];
    try { return (await readdir(this.folder(communityId))).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).filter((id) => CURVE_ID.test(id)); }
    catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return []; throw e; }
  }

  async delete(communityId: string, clientId: string): Promise<boolean> {
    if (!CURVE_ID.test(clientId)) return false;
    if (!this.dir) return this.mem.get(communityId)?.delete(clientId) ?? false;
    try { await rm(this.file(communityId, clientId)); return true; }
    catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return false; throw e; }
  }

  /** Alle Verlaeufe eines Mitglieds loeschen (Austritt, Ausschalten) */
  async deleteAll(communityId: string): Promise<number> {
    const n = (await this.ids(communityId)).length;
    if (!this.dir) this.mem.delete(communityId);
    else await rm(this.folder(communityId), { recursive: true, force: true });
    return n;
  }

  /** Nur Verlaeufe zu diesen Fahrten behalten (z. B. die mit Details); gibt die Anzahl geloeschter zurueck */
  async prune(communityId: string, keep: ReadonlySet<string>): Promise<number> {
    let n = 0;
    for (const id of await this.ids(communityId)) if (!keep.has(id) && (await this.delete(communityId, id))) n++;
    return n;
  }
}
