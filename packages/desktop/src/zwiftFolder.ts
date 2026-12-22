import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, isAbsolute, join, resolve } from "node:path";

/**
 * Zwift-Ordner auf diesem PC: Zwift legt jede Fahrt als FIT in „Dokumente\Zwift\Activities“ ab. Der Dienst listet und
 * liest dort nur .fit-Dateien (keine Unterordner, keine anderen Pfade) – so entfaellt der Export je Fahrt.
 */
export const MAX_ZWIFT_FIT_BYTES = 30 * 1024 * 1024;
export const MAX_ZWIFT_FILES = 5000;

export class ZwiftFolderError extends Error { constructor(m: string, readonly status = 400) { super(m); } }

export interface ZwiftFileInfo { name: string; size: number; mtime: number }

/** Moegliche Orte (auch OneDrive mit deutschem oder englischem Ordnernamen, OneDrive fuer Organisationen). */
export async function zwiftCandidates(home = homedir()): Promise<string[]> {
  const docs = ["Documents", "Dokumente"];
  const out = docs.map((d) => join(home, d, "Zwift", "Activities"));
  try {
    for (const e of await readdir(home, { withFileTypes: true })) {
      if (e.isDirectory() && /^OneDrive/i.test(e.name)) for (const d of docs) out.push(join(home, e.name, d, "Zwift", "Activities"));
    }
  } catch { /* Home nicht lesbar */ }
  return out;
}

async function isDir(p: string) { try { return (await stat(p)).isDirectory(); } catch { return false; } }

/** Eingestellter Ordner oder der erste vorhandene Standardort. */
export async function findZwiftFolder(custom: string, candidates: string[]): Promise<string | null> {
  if (custom) return (await isDir(custom)) ? custom : null;
  for (const c of candidates) if (await isDir(c)) return c;
  return null;
}

export function validateCustomFolder(v: string): string {
  const s = v.trim();
  if (!s) return "";
  if (s.length > 400 || !isAbsolute(s) || /[\0]/.test(s)) throw new ZwiftFolderError("Bitte einen vollständigen Ordnerpfad angeben");
  return resolve(s);
}

export async function listZwiftFiles(dir: string): Promise<ZwiftFileInfo[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const fits = entries.filter((e) => e.isFile() && /\.fit$/i.test(e.name)).slice(0, MAX_ZWIFT_FILES);
  const out: ZwiftFileInfo[] = [];
  for (const e of fits) {
    try { const s = await stat(join(dir, e.name)); out.push({ name: e.name, size: s.size, mtime: s.mtimeMs }); } catch { /* verschwunden */ }
  }
  return out.sort((a, b) => b.mtime - a.mtime);
}

/** Eine Datei lesen – nur ein reiner Dateiname mit .fit, nur aus genau diesem Ordner. */
export async function readZwiftFile(dir: string, name: string): Promise<Uint8Array> {
  if (!/^[^\\/:*?"<>|\0]{1,200}\.fit$/i.test(name) || basename(name) !== name || name.startsWith(".")) throw new ZwiftFolderError("Ungültiger Dateiname");
  const p = resolve(dir, name);
  if (resolve(p, "..") !== resolve(dir)) throw new ZwiftFolderError("Ungültiger Dateiname");
  let s;
  try { s = await stat(p); } catch { throw new ZwiftFolderError("Datei nicht gefunden", 404); }
  if (!s.isFile()) throw new ZwiftFolderError("Datei nicht gefunden", 404);
  if (s.size > MAX_ZWIFT_FIT_BYTES) throw new ZwiftFolderError("Datei zu groß");
  const buf = new Uint8Array(await readFile(p));
  if (buf.length < 14 || String.fromCharCode(buf[8]!, buf[9]!, buf[10]!, buf[11]!) !== ".FIT") throw new ZwiftFolderError("Keine FIT-Datei");
  return buf;
}
