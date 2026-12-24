import { spawn } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile, chmod } from "node:fs/promises";
import { dirname, join } from "node:path";

/**
 * Verschluesselt/entschluesselt Bytes. Unter Windows: DPAPI (an das Windows-Benutzerkonto gebunden –
 * andere Benutzer und andere Rechner koennen die Datei nicht lesen). Sonst AES-256-GCM mit lokaler Schluesseldatei (0600).
 */
export interface Protector {
  readonly alg: string;
  protect(plain: Buffer): Promise<Buffer>;
  unprotect(cipher: Buffer): Promise<Buffer>;
}

/** Zusaetzliche App-spezifische Entropie fuer DPAPI. */
const ENTROPY_B64 = Buffer.from("RideApp.secrets.v1").toString("base64");

function runPowerShell(script: string, stdin: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const encoded = Buffer.from(script, "utf16le").toString("base64");
    const ps = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded], {
      windowsHide: true, stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "", err = "";
    ps.stdout.on("data", (d) => (out += d));
    ps.stderr.on("data", (d) => (err += d));
    ps.on("error", reject);
    ps.on("close", (code) => (code === 0 ? resolve(out.trim()) : reject(new Error(`DPAPI fehlgeschlagen (${code}): ${err.trim().slice(0, 200)}`))));
    ps.stdin.end(stdin); // Daten nur ueber stdin – nie in der Kommandozeile (sonst in der Prozessliste sichtbar)
  });
}

const dpapiScript = (op: "Protect" | "Unprotect") => `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$data = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())
$entropy = [Convert]::FromBase64String('${ENTROPY_B64}')
$res = [System.Security.Cryptography.ProtectedData]::${op}($data, $entropy, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
[Console]::Out.Write([Convert]::ToBase64String($res))
`;

export class DpapiProtector implements Protector {
  readonly alg = "dpapi-currentuser";
  async protect(plain: Buffer) { return Buffer.from(await runPowerShell(dpapiScript("Protect"), plain.toString("base64")), "base64"); }
  async unprotect(cipher: Buffer) { return Buffer.from(await runPowerShell(dpapiScript("Unprotect"), cipher.toString("base64")), "base64"); }
}

export class AesFileKeyProtector implements Protector {
  readonly alg = "aes-256-gcm";
  constructor(private keyFile: string) {}
  private async key(): Promise<Buffer> {
    try {
      const k = await readFile(this.keyFile);
      if (k.length === 32) return k;
    } catch { /* neu anlegen */ }
    const k = randomBytes(32);
    await mkdir(dirname(this.keyFile), { recursive: true });
    await writeFile(this.keyFile, k, { mode: 0o600 });
    await chmod(this.keyFile, 0o600).catch(() => {});
    return k;
  }
  async protect(plain: Buffer) {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", await this.key(), iv);
    const enc = Buffer.concat([c.update(plain), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), enc]);
  }
  async unprotect(cipher: Buffer) {
    const d = createDecipheriv("aes-256-gcm", await this.key(), cipher.subarray(0, 12));
    d.setAuthTag(cipher.subarray(12, 28));
    return Buffer.concat([d.update(cipher.subarray(28)), d.final()]);
  }
}

export function defaultProtector(dir: string, platform = process.platform): Protector {
  return platform === "win32" ? new DpapiProtector() : new AesFileKeyProtector(join(dir, "secret.key"));
}

/** Verschluesselte JSON-Datei. Schreibt atomar (temp + rename), haelt den Klartext nur im Speicher. */
export class SecretStore<T extends object> {
  private cache: T | null | undefined;
  constructor(private file: string, private protector: Protector) {}

  async get(): Promise<T | null> {
    if (this.cache !== undefined) return this.cache;
    try {
      const raw = JSON.parse(await readFile(this.file, "utf8")) as { v: number; alg: string; data: string };
      if (raw.alg !== this.protector.alg) throw new Error(`Unbekanntes Verfahren ${raw.alg}`);
      this.cache = JSON.parse((await this.protector.unprotect(Buffer.from(raw.data, "base64"))).toString("utf8")) as T;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") { this.cache = null; return null; }
      // Unlesbar (z. B. DPAPI kurz nicht verfuegbar): nicht merken, beim naechsten Aufruf erneut versuchen
      console.error("Geheimnisse nicht lesbar:", (e as Error).message);
      return null;
    }
    return this.cache;
  }

  /** Liegt die Datei vor (unabhaengig davon, ob sie lesbar ist)? */
  async exists(): Promise<boolean> {
    try { await readFile(this.file); return true; } catch { return false; }
  }

  async set(value: T): Promise<void> {
    const data = (await this.protector.protect(Buffer.from(JSON.stringify(value), "utf8"))).toString("base64");
    await mkdir(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${randomBytes(4).toString("hex")}.tmp`;
    await writeFile(tmp, JSON.stringify({ v: 1, alg: this.protector.alg, data }), { mode: 0o600 });
    await rename(tmp, this.file);
    this.cache = value;
  }

  async update(patch: (cur: T | null) => T | null): Promise<void> {
    const next = patch(await this.get());
    if (next === null) await this.clear();
    else await this.set(next);
  }

  async clear(): Promise<void> {
    await rm(this.file, { force: true });
    this.cache = null;
  }
}
