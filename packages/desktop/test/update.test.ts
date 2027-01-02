import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AesFileKeyProtector } from "../src/secrets";
import { startServer, type RunningServer } from "../src/server";
import { API_URL, UpdateService, assetUrl, cleanupOld, compareVersions, parseReleases, swapBack, updatePaths, type UpdateOptions } from "../src/update";

const NEW_EXE = Buffer.alloc(1_200_000, 7);
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const STORE = "https://release-assets.githubusercontent.com/x?sig=1";
const release = (v: string, o: Record<string, unknown> = {}, asset: Record<string, unknown> = {}) => ({
  tag_name: `v${v}`, draft: false, prerelease: false, published_at: "2027-01-02T10:00:00Z", body: `# RideApp ${v}\nNeu in ${v}`,
  assets: [{ name: "RideApp.exe", state: "uploaded", size: NEW_EXE.length, digest: `sha256:${sha(NEW_EXE)}`, browser_download_url: "https://boese.example/RideApp.exe", ...asset }], ...o,
});

let dir: string, exe: string, calls: { url: string; init: RequestInit }[], restarted: string[];
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "rideapp-upd-")); exe = join(dir, "RideApp.exe"); await writeFile(exe, "alt"); calls = []; restarted = []; });
afterEach(() => rm(dir, { recursive: true, force: true }));

function service(o: { list?: unknown; location?: string; body?: Buffer } & Partial<UpdateOptions> = {}) {
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    if (url === API_URL) return new Response(JSON.stringify(o.list ?? [release("1.3.0"), release("1.2.1"), release("1.2.0")]));
    if (url.startsWith("https://github.com/")) return new Response(null, { status: 302, headers: { location: o.location ?? STORE } });
    return new Response(new Uint8Array(o.body ?? NEW_EXE));
  }) as unknown as typeof fetch;
  return new UpdateService({ current: "1.2.0", exe, restart: (v) => restarted.push(v), fetch: f, selftest: async () => "RideApp 1.3.0", ...o });
}
const settled = async (u: UpdateService) => { for (let i = 0; i < 400; i++) { const s = u.status(true); if (s.phase === "restarting" || s.error) return s; await new Promise((r) => setTimeout(r, 10)); } throw new Error("haengt"); };

describe("Releases lesen", () => {
  it("Versionen vergleichen; Entwürfe, Vorab-Versionen und Einträge ohne Prüfsumme zählen nicht", () => {
    expect(compareVersions("1.10.0", "1.9.9")).toBeGreaterThan(0);
    expect(compareVersions("1.2.0", "1.2.0")).toBe(0);
    const list = parseReleases([release("1.9.0"), release("1.10.0"), release("2.0.0", { draft: true }), release("2.1.0", { prerelease: true }), release("2.2.0", {}, { digest: null }),
      release("2.3.0", {}, { size: 5 }), release("2.4.0", { assets: [] }), release("3-böse"), null, 7]);
    expect(list.map((r) => r.version)).toEqual(["1.10.0", "1.9.0"]);
    expect(() => parseReleases({ message: "x" })).toThrow(/Unerwartet/);
  });
  it("zeigt alle Änderungen seit der installierten Version und fragt höchstens alle 6 Stunden", async () => {
    let now = 1000;
    const u = service({ now: () => now });
    await Promise.all([u.check(), u.check()]);
    const s = u.status(true);
    expect(s).toMatchObject({ current: "1.2.0", latest: "1.3.0", canInstall: true, phase: "idle" });
    expect(s.changes.map((c) => c.version)).toEqual(["1.3.0", "1.2.1"]);
    await u.check(); expect(calls).toHaveLength(1);
    await u.check(true); expect(calls).toHaveLength(2);
    now += 7 * 3600_000; await u.check(); expect(calls).toHaveLength(3);
    // nur ein allgemeiner Programmname, keine Version, keine Kennung, keine Umleitung
    expect((calls[0]!.init.headers as Record<string, string>)["User-Agent"]).toBe("RideApp");
    expect(calls[0]!.init.redirect).toBe("error");
  });
  it("aktuell: kein Update", async () => { const u = service({ current: "1.3.0" }); await u.check(); expect(u.status(true).latest).toBeNull(); expect(() => u.install("1.3.0")).toThrow(/nicht bereit/); });
});

describe("Installieren", () => {
  it("lädt, prüft, tauscht aus und startet neu; danach verschwindet die alte Version", async () => {
    const u = service(); await u.check(); u.install("1.3.0");
    expect(() => u.install("1.3.0")).toThrow(/läuft schon/);
    expect((await settled(u)).error).toBeNull();
    expect(restarted).toEqual(["1.3.0"]);
    expect((await readFile(exe)).equals(NEW_EXE)).toBe(true);
    expect(await readFile(updatePaths(exe).old, "utf8")).toBe("alt");
    // Adresse selbst gebildet, nie aus der Antwort
    expect(calls.map((c) => c.url)).toEqual([API_URL, assetUrl("1.3.0"), STORE]);
    expect(calls[2]!.init.redirect).toBe("error");
    expect(await cleanupOld(exe)).toBe(true);
    expect(existsSync(updatePaths(exe).old)).toBe(false);
    expect(await cleanupOld(exe)).toBe(false);
  });
  it("startet die neue Version nicht, kommt die alte zurück", async () => {
    const u = service(); await u.check(); u.install("1.3.0"); await settled(u);
    await swapBack(exe);
    expect(await readFile(exe, "utf8")).toBe("alt");
  });
  const unchanged = async (u: UpdateService, error: RegExp) => {
    await u.check(); u.install("1.3.0");
    const s = await settled(u);
    expect(s.error).toMatch(error); expect(s.phase).toBe("idle");
    expect(await readFile(exe, "utf8")).toBe("alt");
    expect(existsSync(updatePaths(exe).fresh)).toBe(false);
    expect(restarted).toEqual([]);
  };
  it("falsche Prüfsumme", () => unchanged(service({ body: Buffer.alloc(NEW_EXE.length, 8) }), /Prüfsumme/));
  it("zu groß", () => unchanged(service({ body: Buffer.alloc(NEW_EXE.length + 1, 7) }), /größer/));
  it("unvollständig", () => unchanged(service({ body: NEW_EXE.subarray(0, 1_100_000) }), /unvollständig/));
  it("neue Version startet nicht (Probestart)", () => unchanged(service({ selftest: async () => { throw new Error("blockiert"); } }), /startet auf diesem Rechner nicht/));
  it("Probestart nennt eine andere Version", () => unchanged(service({ selftest: async () => "RideApp 1.2.9" }), /startet auf diesem Rechner nicht/));
  for (const location of ["https://boese.example/x", "http://release-assets.githubusercontent.com/x", "https://release-assets.githubusercontent.com.boese.example/x", "https://release-assets.githubusercontent.com:8443/x", "file:///c:/x"])
    it(`Umleitung auf ${location} wird abgelehnt`, async () => { await unchanged(service({ location }), /Download-Adresse/); expect(calls).toHaveLength(2); });
  it("nur die angezeigte Version, nur als EXE", async () => {
    const u = service(); await u.check();
    for (const v of ["1.2.1", "9.9.9", undefined, { a: 1 }]) expect(() => u.install(v)).toThrow(/nicht bereit/);
    const dev = service({ exe: null }); await dev.check();
    expect(dev.status(true).canInstall).toBe(false);
    expect(() => dev.install("1.3.0")).toThrow(/RideApp\.exe/);
  });
});

describe("Routen", () => {
  let srv: RunningServer;
  const start = async (updates: UpdateService) => { srv = await startServer({ port: 0, dataDir: dir, staticSource: { get: async () => null }, protector: new AesFileKeyProtector(join(dir, "k")), updates, zwiftDirs: [] }); };
  afterEach(() => srv.close());
  const api = (path: string, init: RequestInit = {}, token = srv.token) => fetch(`${srv.origin}${path}`, { ...init, headers: { "X-RideApp-Session": token, "Content-Type": "application/json", ...(init.headers ?? {}) } });

  it("Token und Herkunft sind Pflicht", async () => {
    await start(service());
    for (const [p, init] of [["/api/update", {}], ["/api/update/install", { method: "POST", body: '{"version":"1.3.0"}' }], ["/api/update/settings", { method: "PUT", body: '{"auto":false}' }]] as const) {
      expect((await api(p, init, "falsch")).status).toBe(401);
      expect((await api(p, { ...init, headers: { Origin: "https://boese.example" } })).status).toBe(403);
    }
    expect(calls).toHaveLength(0);
  });
  it("anzeigen, abschalten, installieren", async () => {
    const u = service(); await start(u);
    expect(await (await api("/api/update/settings", { method: "PUT", body: '{"auto":false}' })).json()).toMatchObject({ auto: false, latest: null });
    await api("/api/update"); expect(calls).toHaveLength(0); // abgeschaltet: keine Abfrage
    expect(await (await api("/api/update?check=1")).json()).toMatchObject({ latest: "1.3.0", auto: false });
    expect((await api("/api/update/settings", { method: "PUT", body: '{"auto":"ja"}' })).status).toBe(400);
    expect((await api("/api/update/install", { method: "POST", body: '{"version":"1.2.1"}' })).status).toBe(409);
    expect((await api("/api/update/install", { method: "POST", body: '{"version":"1.3.0"}' })).status).toBe(202);
    await settled(u); expect(restarted).toEqual(["1.3.0"]);
    expect((await api("/api/update/x")).status).toBe(404);
  });
  it("ohne Netz: beim Start still, auf Knopfdruck mit Meldung", async () => {
    await start(new UpdateService({ current: "1.2.0", exe, fetch: (async () => { throw new Error("offline"); }) as unknown as typeof fetch }));
    expect((await api("/api/update")).status).toBe(200);
    const r = await api("/api/update?check=1");
    expect(r.status).toBe(502); expect((await r.json()).error).toMatch(/nicht erreichbar/);
  });
});
