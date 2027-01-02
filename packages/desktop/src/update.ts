import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { open, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { APP_NAME } from "./config";

/**
 * Selbst-Update aus den GitHub-Releases dieses Projekts.
 *
 * Vertrauen: nur HTTPS, festes Repository, feste Hosts. Die Datei-Adresse wird selbst gebildet, nie aus der Antwort uebernommen.
 * GitHub liefert Dateien ueber genau eine Umleitung auf seinen Datei-Speicher – nur diese eine ist erlaubt, nur zu STORAGE_HOSTS.
 * Installiert wird nur eine neuere Version, deren Groesse und SHA-256 zur Angabe von GitHub passen und die im Probestart
 * (`--selftest`) ihre Version nennt.
 *
 * Austausch: Windows erlaubt, eine laufende EXE umzubenennen (nicht zu loeschen). Alt → `<Name>.alt`, neu → `<Name>.exe`,
 * Neustart; erst wenn die neue Version laeuft, loescht sie die alte. Startet sie nicht, kommt die alte zurueck (main.ts).
 */
export const UPDATE_REPO = "marcelg-code/cyclingApp";
export const API_URL = `https://api.github.com/repos/${UPDATE_REPO}/releases?per_page=30`;
export const RELEASES_PAGE = `https://github.com/${UPDATE_REPO}/releases/latest`;
export const ASSET = "RideApp.exe";
export const STORAGE_HOSTS = ["release-assets.githubusercontent.com", "objects.githubusercontent.com"];
export const assetUrl = (version: string) => `https://github.com/${UPDATE_REPO}/releases/download/v${version}/${ASSET}`;

export const CHECK_EVERY_MS = 6 * 3600_000;
const MAX_LIST_BYTES = 4 * 1024 * 1024, MIN_EXE_BYTES = 1024 * 1024, MAX_EXE_BYTES = 300 * 1024 * 1024, MAX_NOTES = 20_000;
const API_TIMEOUT_MS = 15_000, STALL_MS = 30_000;

export class UpdateError extends Error { constructor(message: string, readonly status = 502) { super(message); } }

const VERSION = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/;
export const isVersion = (v: unknown): v is string => typeof v === "string" && VERSION.test(v);
/** < 0: a aelter als b */
export function compareVersions(a: string, b: string): number {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
  return 0;
}

export interface ReleaseNote { version: string; publishedAt: number; notes: string }
interface Release extends ReleaseNote { size: number; sha256: string }
/** Antwort von GitHub → gueltige Releases mit EXE und Pruefsumme, neueste zuerst. Entwuerfe, Vorab-Versionen und Unfug fallen weg. */
export function parseReleases(raw: unknown): Release[] {
  if (!Array.isArray(raw)) throw new UpdateError("Unerwartete Antwort von GitHub");
  const out: Release[] = [];
  for (const r of raw as Record<string, unknown>[]) {
    if (!r || typeof r !== "object" || r.draft !== false || r.prerelease !== false || typeof r.tag_name !== "string") continue;
    const version = r.tag_name.replace(/^v/, "");
    const a = (Array.isArray(r.assets) ? r.assets as Record<string, unknown>[] : []).find((x) => x?.name === ASSET && x.state === "uploaded");
    const sha = typeof a?.digest === "string" ? /^sha256:([0-9a-f]{64})$/.exec(a.digest)?.[1] : undefined;
    if (!isVersion(version) || !a || !sha || typeof a.size !== "number" || a.size < MIN_EXE_BYTES || a.size > MAX_EXE_BYTES) continue;
    out.push({ version, publishedAt: Date.parse(String(r.published_at)) || 0, notes: typeof r.body === "string" ? r.body.slice(0, MAX_NOTES) : "", size: a.size, sha256: sha });
  }
  return out.sort((x, y) => compareVersions(y.version, x.version));
}

export type UpdatePhase = "idle" | "downloading" | "verifying" | "installing" | "restarting";
export interface UpdateStatus {
  current: string;
  /** neuere Version (null = aktuell oder noch nicht geprueft) */
  latest: string | null; sizeBytes: number;
  /** alle Versionen seit der installierten, neueste zuerst */
  changes: ReleaseNote[];
  checkedAt: number | null;
  auto: boolean;
  /** false: laeuft nicht als RideApp.exe (Entwicklung) – dann nur der Weg ueber die Release-Seite */
  canInstall: boolean;
  phase: UpdatePhase; /** 0..1 beim Laden */ progress: number; error: string | null;
  page: string;
}

/** Namen neben der laufenden EXE: geladen wird nach `.neu.exe`, die bisherige heisst bis zum Neustart `.alt` */
export const updatePaths = (exe: string) => { const b = join(dirname(exe), basename(exe).replace(/\.exe$/i, "")); return { fresh: `${b}.neu.exe`, old: `${b}.alt` }; };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Virenscanner und OneDrive halten Dateien kurz fest: ein paar Mal versuchen */
async function retry<T>(fn: () => Promise<T>, tries = 12, ms = 400): Promise<T> {
  for (let i = 1; ; i++) try { return await fn(); } catch (e) { if (i >= tries) throw e; await wait(ms); }
}
/** Alte Version und Reste eines abgebrochenen Downloads entfernen (die alte EXE ist gesperrt, bis ihr Prozess endet). */
export async function cleanupOld(exe: string, tries = 120, ms = 1000): Promise<boolean> {
  const p = updatePaths(exe);
  if (!existsSync(p.old) && !existsSync(p.fresh)) return false;
  await retry(async () => { await rm(p.old, { force: true }); await rm(p.fresh, { force: true }); }, tries, ms);
  return true;
}
/** Austausch mit Rueckweg: schlaegt der zweite Schritt fehl, heisst die alte EXE wieder wie vorher. */
export async function swapIn(exe: string, tries = 12, ms = 400) {
  const p = updatePaths(exe);
  await rm(p.old, { force: true });
  await retry(() => rename(exe, p.old), tries, ms);
  try { await retry(() => rename(p.fresh, exe), tries, ms); }
  catch (e) { await retry(() => rename(p.old, exe), tries, ms); throw e; }
}
/** Neue Version startet nicht: wieder die alte an ihren Platz. */
export async function swapBack(exe: string, tries = 12, ms = 400) {
  const p = updatePaths(exe);
  if (!existsSync(p.old)) throw new Error("Alte Version fehlt");
  await retry(() => rename(exe, p.fresh), tries, ms);
  await retry(() => rename(p.old, exe), tries, ms);
}

/** Probestart: Die neue EXE nennt nur ihre Version und beendet sich – kein Dienst, kein Fenster, keine Daten. */
const runSelftest = (file: string) => new Promise<string>((ok, bad) => {
  execFile(file, ["--selftest"], { timeout: 60_000, windowsHide: true, maxBuffer: 64 * 1024 }, (e, out) => (e ? bad(e) : ok(out.trim())));
});

export interface UpdateOptions {
  current: string;
  /** laufende EXE; null = Entwicklung */
  exe: string | null;
  /** neue Version uebernimmt (Dienst beenden, starten, sonst zurueck) */
  restart?: (version: string) => void;
  fetch?: typeof fetch; selftest?: (file: string) => Promise<string>; now?: () => number; log?: (m: string) => void;
}

export class UpdateService {
  private releases: Release[] = [];
  private checkedAt: number | null = null;
  private checking: Promise<void> | null = null;
  private phase: UpdatePhase = "idle";
  private progress = 0;
  private error: string | null = null;
  constructor(private readonly o: UpdateOptions) {}
  private get fetch() { return this.o.fetch ?? fetch; }
  private now() { return (this.o.now ?? Date.now)(); }
  private newer() { return this.releases.filter((r) => compareVersions(r.version, this.o.current) > 0); }

  status(auto: boolean): UpdateStatus {
    const n = this.newer();
    return {
      current: this.o.current, latest: n[0]?.version ?? null, sizeBytes: n[0]?.size ?? 0,
      changes: n.map(({ version, publishedAt, notes }) => ({ version, publishedAt, notes })),
      checkedAt: this.checkedAt, auto, canInstall: !!this.o.exe && !!this.o.restart, phase: this.phase, progress: this.progress, error: this.error, page: RELEASES_PAGE,
    };
  }

  /** Nachsehen, hoechstens alle 6 Stunden (ausser `force`). Gleichzeitige Aufrufe teilen sich eine Anfrage. */
  async check(force = false): Promise<void> {
    if (this.phase !== "idle" || (!force && this.checkedAt !== null && this.now() - this.checkedAt < CHECK_EVERY_MS)) return;
    return (this.checking ??= this.load().finally(() => { this.checking = null; }));
  }
  private async load() {
    let res: Response;
    try {
      res = await this.fetch(API_URL, { redirect: "error", signal: AbortSignal.timeout(API_TIMEOUT_MS), headers: { Accept: "application/vnd.github+json", "User-Agent": APP_NAME, "X-GitHub-Api-Version": "2022-11-28" } });
    } catch { throw new UpdateError("GitHub ist gerade nicht erreichbar"); }
    if (!res.ok) throw new UpdateError(res.status === 403 || res.status === 429 ? "GitHub erlaubt gerade keine weiteren Abfragen – später noch einmal versuchen" : `GitHub antwortet mit ${res.status}`);
    const text = await res.text();
    if (text.length > MAX_LIST_BYTES) throw new UpdateError("Antwort von GitHub zu groß");
    let raw: unknown;
    try { raw = JSON.parse(text); } catch { throw new UpdateError("Unerwartete Antwort von GitHub"); }
    this.releases = parseReleases(raw);
    this.checkedAt = this.now();
  }

  /** Startet den Austausch im Hintergrund; der Fortschritt steht im Status. `version` muss die angezeigte sein. */
  install(version: unknown): void {
    if (!this.o.exe || !this.o.restart) throw new UpdateError("Automatisch aktualisieren geht nur mit RideApp.exe", 409);
    if (this.phase !== "idle") throw new UpdateError("Das Update läuft schon", 409);
    const r = this.newer()[0];
    if (!r || r.version !== version) throw new UpdateError("Diese Version steht nicht bereit – bitte neu prüfen", 409);
    this.phase = "downloading"; this.progress = 0; this.error = null;
    void this.run(r, this.o.exe, this.o.restart);
  }
  private async run(r: Release, exe: string, restart: (v: string) => void) {
    const log = this.o.log ?? (() => {}), { fresh } = updatePaths(exe);
    try {
      log(`Update auf ${r.version}: lade ${Math.round(r.size / 1048576)} MB …`);
      await this.download(r, fresh);
      this.phase = "verifying";
      const out = await (this.o.selftest ?? runSelftest)(fresh).catch(() => "");
      if (out !== `${APP_NAME} ${r.version}`) throw new UpdateError("Die neue Version startet auf diesem Rechner nicht (vielleicht vom Virenschutz blockiert)");
      this.phase = "installing";
      await swapIn(exe).catch(() => { throw new UpdateError("Die Programmdatei ließ sich nicht austauschen – liegt RideApp in einem schreibgeschützten Ordner?"); });
      this.phase = "restarting";
      log(`Update auf ${r.version} geprüft und eingesetzt – Neustart.`);
      restart(r.version);
    } catch (e) {
      await rm(fresh, { force: true }).catch(() => {});
      this.error = e instanceof UpdateError ? e.message : "Das Update ist fehlgeschlagen";
      this.phase = "idle"; this.progress = 0;
      log(`Update nicht installiert: ${this.error}`);
    }
  }

  /** Laden mit genau einer erlaubten Umleitung, dabei Groesse und SHA-256 pruefen. */
  private async download(r: Release, file: string) {
    const abort = new AbortController();
    let stall = setTimeout(() => abort.abort(), STALL_MS);
    const alive = () => { clearTimeout(stall); stall = setTimeout(() => abort.abort(), STALL_MS); };
    const headers = { "User-Agent": APP_NAME, Accept: "application/octet-stream" };
    try {
      const first = await this.fetch(assetUrl(r.version), { redirect: "manual", signal: abort.signal, headers });
      await first.body?.cancel().catch(() => {});
      const loc = first.status === 302 ? first.headers.get("location") : null;
      let to: URL | null = null;
      try { to = loc ? new URL(loc) : null; } catch { /* unten */ }
      if (!to || to.protocol !== "https:" || to.port !== "" || to.username || !STORAGE_HOSTS.includes(to.hostname)) throw new UpdateError("Unerwartete Download-Adresse – abgebrochen");
      const res = await this.fetch(to.href, { redirect: "error", signal: abort.signal, headers });
      if (!res.ok || !res.body) throw new UpdateError(`Download nicht möglich (${res.status})`);
      await rm(file, { force: true });
      const f = await open(file, "wx").catch(() => { throw new UpdateError("In den Ordner von RideApp darf nicht geschrieben werden – bitte von Hand aktualisieren"); });
      const hash = createHash("sha256");
      let got = 0;
      try {
        for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
          alive();
          got += chunk.length;
          if (got > r.size) throw new UpdateError("Datei größer als angekündigt – abgebrochen");
          hash.update(chunk);
          await f.writeFile(chunk);
          this.progress = got / r.size;
        }
        await f.sync();
      } finally { await f.close(); }
      if (got !== r.size || (await stat(file)).size !== r.size) throw new UpdateError("Download unvollständig – bitte noch einmal versuchen");
      if (hash.digest("hex") !== r.sha256) throw new UpdateError("Prüfsumme stimmt nicht – die Datei wurde verworfen");
    } catch (e) {
      if (e instanceof UpdateError) throw e;
      throw new UpdateError((e as NodeJS.ErrnoException).code === "ENOSPC" ? "Zu wenig Speicherplatz" : "Der Download wurde unterbrochen – bitte noch einmal versuchen");
    } finally { clearTimeout(stall); }
  }
}
