import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { HOST, dataDir } from "./config";

/**
 * Eigenes Browser-Profil fuer RideApp und der einmalige Umzug dorthin.
 *
 * Warum: Edge/Chrome finden gekoppelte Bluetooth-Geraete nur mit einem Startschalter wieder. Laeuft der Browser schon
 * (ein offenes Edge-Fenster genuegt), ignoriert er den Schalter. Ein eigener Profilordner ist immer eine eigene
 * Browser-Instanz – der Schalter wirkt dann jedes Mal. Browser speichern Fahrten je Profil, daher der Umzug:
 * Das alte Fenster uebergibt die Daten an diesen Dienst (nur RAM), das neue spielt sie ein und zaehlt nach.
 * Die alten Daten werden nie veraendert oder geloescht.
 */

/** %LOCALAPPDATA%\RideApp\browser (Browser-Profile gehoeren nicht ins servergespeicherte Roaming), Tests: im Datenordner. */
export function browserDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.RIDEAPP_DATA_DIR || !env.LOCALAPPDATA) return join(dataDir(env), "browser");
  return join(env.LOCALAPPDATA, "RideApp", "browser");
}

export type MoveCounts = Record<string, number>;
interface Marker { ports: Record<string, { at: number; counts: MoveCounts }> }
/** Die Markierung liegt im Profilordner selbst: wird er geloescht, beginnt der Umzug von vorn. */
const markerFile = (dir: string) => join(dir, "rideapp.json");
function readMarker(dir: string): Marker {
  try {
    const m = JSON.parse(readFileSync(markerFile(dir), "utf8")) as Marker;
    return m && typeof m.ports === "object" && m.ports ? m : { ports: {} };
  } catch { return { ports: {} }; }
}
export const isMoved = (dir: string, port: number) => !!readMarker(dir).ports[String(port)];
export function markMoved(dir: string, port: number, counts: MoveCounts, now = Date.now()) {
  const m = readMarker(dir);
  m.ports[String(port)] = { at: now, counts };
  mkdirSync(dir, { recursive: true });
  writeFileSync(markerFile(dir), JSON.stringify(m, null, 2));
}

export interface OldData { browser: "edge" | "chrome"; /** Ordner „User Data“ */ root: string; /** Profilordner, z. B. „Default“ */ profile: string }

/** Wo liegen bisherige RideApp-Daten dieses Ports? Nur Ordnernamen und Zeiten werden gelesen, keine Inhalte. Neueste zuerst. */
export function findOldData(port: number, localAppData: string | undefined): OldData | null {
  if (!localAppData) return null;
  const hits: (OldData & { at: number })[] = [];
  for (const [browser, sub] of [["edge", ["Microsoft", "Edge"]], ["chrome", ["Google", "Chrome"]]] as const) {
    const root = join(localAppData, ...sub, "User Data");
    let dirs: string[];
    try { dirs = readdirSync(root); } catch { continue; }
    for (const profile of dirs.filter((d) => d === "Default" || /^Profile \d+$/.test(d))) {
      const idb = join(root, profile, "IndexedDB", `http_${HOST}_${port}.indexeddb.leveldb`);
      try { if (existsSync(idb)) hits.push({ browser, root, profile, at: statSync(idb).mtimeMs }); } catch { /* nicht lesbar */ }
    }
  }
  const best = hits.sort((a, b) => b.at - a.at)[0];
  return best ? { browser: best.browser, root: best.root, profile: best.profile } : null;
}

// ---------- Uebergabe im RAM ----------

export const MAX_MOVE_CHARS = 800 * 1024 * 1024;
const TABLE = /^[A-Za-z]{1,32}$/;

export function validCounts(v: unknown): v is MoveCounts {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const e = Object.entries(v);
  return e.length <= 32 && e.every(([k, n]) => TABLE.test(k) && Number.isInteger(n) && (n as number) >= 0);
}
const sameCounts = (a: MoveCounts, b: MoveCounts) => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((k) => (a[k] ?? 0) === (b[k] ?? 0));
};

export class MoveError extends Error {}

/** Zwischenlager: idle → collecting (altes Fenster sendet) → ready (neues Fenster holt ab) → done. */
export class MoveBuffer {
  private parts: string[] = [];
  private size = 0;
  private counts: MoveCounts = {};
  state: "idle" | "collecting" | "ready" | "done" = "idle";

  start() { this.parts = []; this.size = 0; this.counts = {}; this.state = "collecting"; }
  add(n: unknown, data: unknown) {
    if (this.state !== "collecting") throw new MoveError("Umzug nicht gestartet");
    if (n !== this.parts.length || typeof data !== "string" || !data) throw new MoveError("Teil fehlt oder doppelt");
    if (this.size + data.length > MAX_MOVE_CHARS) throw new MoveError("Zu viele Daten");
    this.parts.push(data); this.size += data.length;
  }
  ready(parts: unknown, counts: unknown) {
    if (this.state !== "collecting" || parts !== this.parts.length || !validCounts(counts)) throw new MoveError("Umzug unvollstaendig");
    this.counts = counts; this.state = "ready";
  }
  part(n: number): string {
    const p = this.state === "ready" ? this.parts[n] : undefined;
    if (p === undefined) throw new MoveError("Teil nicht vorhanden");
    return p;
  }
  /** Neues Fenster hat alles gespeichert und nachgezaehlt – nur bei exakt gleicher Anzahl gilt der Umzug. */
  finish(counts: unknown): MoveCounts {
    if (this.state !== "ready" || !validCounts(counts) || !sameCounts(counts, this.counts)) throw new MoveError("Anzahl stimmt nicht – Umzug nicht abgeschlossen");
    const c = this.counts;
    this.parts = []; this.size = 0; this.state = "done";
    return c;
  }
  info() { return { state: this.state, parts: this.parts.length, counts: this.counts }; }
}
