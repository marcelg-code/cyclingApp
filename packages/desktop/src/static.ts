import { readFile } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { createRequire } from "node:module";

export interface StaticFile { body: Buffer; type: string }
export interface StaticSource { get(rel: string): Promise<StaticFile | null> }

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".txt": "text/plain; charset=utf-8",
};
export const contentType = (p: string) => TYPES[extname(p).toLowerCase()] ?? "application/octet-stream";

/** Dateien aus einem Verzeichnis (Entwicklung). Verhindert Zugriffe ausserhalb des Verzeichnisses. */
export class DirSource implements StaticSource {
  private root: string;
  constructor(dir: string) { this.root = resolve(dir); }
  async get(rel: string) {
    const full = resolve(join(this.root, rel));
    if (full !== this.root && !full.startsWith(this.root + sep)) return null;
    try { return { body: await readFile(full), type: contentType(full) }; } catch { return null; }
  }
}

/** Dateien, die in die RideApp.exe eingebettet sind (Node Single Executable Application). */
export class SeaSource implements StaticSource {
  private sea: { getAsset(key: string): ArrayBuffer };
  constructor() {
    const req = createRequire(__filename);
    this.sea = req("node:sea");
  }
  async get(rel: string) {
    try { return { body: Buffer.from(this.sea.getAsset(`app/${rel}`)), type: contentType(rel) }; } catch { return null; }
  }
}

export function isSea(): boolean {
  try {
    const req = createRequire(typeof __filename === "string" ? __filename : process.cwd() + "/x.js");
    return (req("node:sea") as { isSea(): boolean }).isSea();
  } catch { return false; }
}
