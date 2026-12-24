import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AesFileKeyProtector } from "../src/secrets";
import { BackupStore } from "../src/backupStore";
import { startServer, type RunningServer } from "../src/server";
import type { StaticSource } from "../src/static";

const staticSource: StaticSource = { async get() { return null; } };
const USER = "user-1234-abcd";
const OTHER = "user-9999-zzzz";
const ride = (id: string, name = "Sweet Spot 2x20") => ({
  ride: { id, name, startedAt: 1_766_000_000_000, source: "live", summary: { durationSec: 4 }, snapshot: { ftp: 250, weightKg: 75 }, category: "sweetspot" },
  streams: { power: Buffer.from(new Uint16Array([200, 210, 220, 230]).buffer).toString("base64"), hr: "AAAAAA==" },
  sig: "abc123",
});

describe("Automatische Sicherung (lokaler Dienst)", () => {
  let srv: RunningServer;
  let dir: string;
  const api = (path: string, init: RequestInit = {}) =>
    fetch(`${srv.origin}${path}`, { ...init, headers: { "X-RideApp-Session": srv.token, "Content-Type": "application/json", ...(init.headers ?? {}) } });

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "rideapp-bak-"));
    srv = await startServer({ port: 0, dataDir: dir, staticSource, protector: new AesFileKeyProtector(join(dir, "k.key")) });
  });
  afterAll(async () => { await srv.close(); await rm(dir, { recursive: true, force: true }); });

  it("sichert Fahrten und Profil verschluesselt je Nutzer und liest sie zurueck", async () => {
    expect((await api(`/api/backup/${USER}/rides/ride-0001-aaaa`, { method: "PUT", body: JSON.stringify(ride("ride-0001-aaaa")) })).status).toBe(200);
    expect((await api(`/api/backup/${USER}/profile`, { method: "PUT", body: JSON.stringify({ profile: { id: USER, name: "Marcel", weightKg: 75 } }) })).status).toBe(200);
    expect((await api(`/api/backup/${USER}/done`, { method: "POST", body: "{}" })).status).toBe(200);

    const idx = await (await api(`/api/backup/${USER}`)).json();
    expect(idx.rides).toHaveLength(1);
    expect(idx.rides[0]).toMatchObject({ id: "ride-0001-aaaa", name: "Sweet Spot 2x20", durationSec: 4, sig: "abc123" });
    expect(idx.lastRun).toBeGreaterThan(0);
    expect(await (await api(`/api/backup/${USER}/rides/ride-0001-aaaa`)).json()).toEqual({ ride: ride("ride-0001-aaaa").ride, streams: ride("ride-0001-aaaa").streams });
    expect((await (await api(`/api/backup/${USER}/profile`)).json()).profile.name).toBe("Marcel");
    const users = (await (await api("/api/backup")).json()).users;
    expect(users).toEqual([expect.objectContaining({ userId: USER, name: "Marcel", rides: 1 })]);
    expect((await (await api("/api/status")).json()).backup.settings).toEqual({ auto: true });

    // Kein Klartext auf der Platte
    const files = await readdir(join(dir, "backups", USER, "rides"));
    expect(files).toEqual(["ride-0001-aaaa.rab"]);
    const bytes = await readFile(join(dir, "backups", USER, "rides", files[0]!));
    expect(bytes.toString("latin1")).not.toMatch(/Sweet Spot|weightKg|power/);
    expect((await readFile(join(dir, "backups", USER, "profile.rab"))).toString("latin1")).not.toContain("Marcel");
  });

  it("erkennt manipulierte und zwischen Nutzern vertauschte Dateien", async () => {
    const src = join(dir, "backups", USER, "rides", "ride-0001-aaaa.rab");
    // Datei in fremden Nutzerordner kopieren -> AAD passt nicht
    await api(`/api/backup/${OTHER}/done`, { method: "POST", body: "{}" });
    const { mkdir } = await import("node:fs/promises");
    await mkdir(join(dir, "backups", OTHER, "rides"), { recursive: true });
    await writeFile(join(dir, "backups", OTHER, "rides", "ride-0001-aaaa.rab"), await readFile(src));
    const swapped = await api(`/api/backup/${OTHER}/rides/ride-0001-aaaa`);
    expect(swapped.status).toBe(400);
    expect((await swapped.json()).error).toMatch(/manipuliert/);
    // Ein Bit kippen
    const b = await readFile(src); b[b.length - 1] = b[b.length - 1]! ^ 1; await writeFile(join(dir, "backups", USER, "rides", "ride-0002-bbbb.rab"), b);
    expect((await api(`/api/backup/${USER}/rides/ride-0002-bbbb`)).status).toBe(400);
  });

  it("validiert Eingaben: IDs, Pfad-Traversal, Quelle, Rohdaten, Token", async () => {
    const put = (u: string, r: string, body: unknown) => api(`/api/backup/${u}/rides/${r}`, { method: "PUT", body: JSON.stringify(body) });
    expect((await put("..%2F..%2Fx", "ride-0001-aaaa", ride("ride-0001-aaaa"))).status).toBe(400);
    expect((await put(USER, "ride-0003-cccc", ride("ride-0001-aaaa"))).status).toBe(400); // ID passt nicht zum Pfad
    expect((await put(USER, "ride-0003-cccc", { ...ride("ride-0003-cccc"), ride: { ...ride("ride-0003-cccc").ride, source: "demo" } })).status).toBe(400);
    expect((await put(USER, "ride-0003-cccc", { ...ride("ride-0003-cccc"), streams: { power: "<script>" } })).status).toBe(400);
    expect((await api(`/api/backup/${USER}/profile`, { method: "PUT", body: JSON.stringify({ profile: { id: OTHER, weightKg: 70 } }) })).status).toBe(400);
    expect((await fetch(`${srv.origin}/api/backup/${USER}`)).status).toBe(401);
    expect((await api(`/api/backup/${USER}/rides/fehlt-0000-0000`)).status).toBe(404);
  });

  it("Einstellung Auto-Sicherung ist schaltbar", async () => {
    const r = await (await api("/api/backup/settings", { method: "PUT", body: JSON.stringify({ auto: false }) })).json();
    expect(r.backup.settings.auto).toBe(false);
    expect((await api("/api/backup/settings", { method: "PUT", body: JSON.stringify({ auto: "ja" }) })).status).toBe(400);
  });

  it("Schluessel doppelt: fehlt einer, wird er aus der Kopie ergaenzt", async () => {
    const d = await mkdtemp(join(tmpdir(), "rideapp-bak2-"));
    const prot = () => new AesFileKeyProtector(join(d, "k.key"));
    const s1 = new BackupStore(join(d, "b"), prot());
    await s1.markRun(USER);
    expect((await readdir(join(d, "b"))).sort()).toEqual(["backup.key", "backup.key.bak", USER].sort());
    await rm(join(d, "b", "backup.key"));
    const s2 = new BackupStore(join(d, "b"), prot());
    expect((await s2.index(USER)).lastRun).toBeGreaterThan(0); // aus der Kopie gelesen
    expect(await readdir(join(d, "b"))).toContain("backup.key"); // wieder ergaenzt
    expect(s2.notice).toBeNull();
    await rm(d, { recursive: true, force: true });
  });

  it("ohne jeden Schluessel: alte Sicherung beiseitelegen (nicht loeschen) und neu beginnen", async () => {
    const d = await mkdtemp(join(tmpdir(), "rideapp-bak3-"));
    const prot = () => new AesFileKeyProtector(join(d, "k.key"));
    const s1 = new BackupStore(join(d, "b"), prot());
    await s1.putRide(USER, ride("ride-0001-aaaa"));
    await rm(join(d, "b", "backup.key")); await rm(join(d, "b", "backup.key.bak"));
    const s2 = new BackupStore(join(d, "b"), prot());
    // parallele Leser legen nur EINEN neuen Schluessel an
    const [a, b] = await Promise.all([s2.index(USER), s2.index(USER)]);
    expect(a.rides).toEqual({}); expect(b.rides).toEqual({});
    const entries = await readdir(join(d, "b"));
    const aside = entries.find((e) => e.startsWith("_ohne-schluessel-"))!;
    expect(aside).toBeTruthy();
    expect(await readdir(join(d, "b", aside, USER, "rides"))).toEqual(["ride-0001-aaaa.rab"]); // nichts geloescht
    expect(s2.notice).toMatch(/beiseitegelegt/);
    await s2.putRide(USER, ride("ride-0002-bbbb"));
    const s3 = new BackupStore(join(d, "b"), prot());
    expect(Object.keys((await s3.index(USER)).rides)).toEqual(["ride-0002-bbbb"]);
    expect((await s3.users()).map((u) => u.userId)).toEqual([USER]); // beiseitegelegter Ordner zaehlt nicht
    await rm(d, { recursive: true, force: true });
  });

  it("Liste zuerst abgefragt (wie beim Oeffnen der Sicherung): beiseitegelegte Alt-Sicherung erscheint nicht", async () => {
    const d = await mkdtemp(join(tmpdir(), "rideapp-bak5-"));
    const prot = () => new AesFileKeyProtector(join(d, "k.key"));
    await new BackupStore(join(d, "b"), prot()).putRide(USER, ride("ride-0001-aaaa"));
    await rm(join(d, "b", "backup.key")); await rm(join(d, "b", "backup.key.bak"));
    const s2 = new BackupStore(join(d, "b"), prot());
    expect(await s2.users()).toEqual([]);
    expect(s2.notice).toMatch(/beiseitegelegt/);
    await rm(d, { recursive: true, force: true });
  });

  it("Schluessel vorhanden, aber nicht zu oeffnen (anderes Windows-Konto): nichts verschieben, klare Meldung", async () => {
    const d = await mkdtemp(join(tmpdir(), "rideapp-bak4-"));
    await new BackupStore(join(d, "b"), new AesFileKeyProtector(join(d, "k1.key"))).markRun(USER);
    const s2 = new BackupStore(join(d, "b"), new AesFileKeyProtector(join(d, "k2.key"))); // anderer Schutzschluessel
    await expect(s2.index(USER)).rejects.toThrow(/anderen Windows-Anmeldung/);
    expect((await readdir(join(d, "b"))).some((e) => e.startsWith("_"))).toBe(false);
    await rm(d, { recursive: true, force: true });
  });
});
