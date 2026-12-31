import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appArgs, openAppWindow, planLaunch } from "../src/browser";
import { MoveBuffer, browserDir, findOldData, isMoved, markMoved } from "../src/move";
import { AesFileKeyProtector } from "../src/secrets";
import { startServer, type RunningServer } from "../src/server";

const root = mkdtempSync(join(tmpdir(), "rideapp-move-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const idb = (local: string, vendor: string[], profile: string, port: number, ageSec = 0) => {
  const d = join(local, ...vendor, "User Data", profile, "IndexedDB", `http_127.0.0.1_${port}.indexeddb.leveldb`);
  mkdirSync(d, { recursive: true });
  const t = Date.now() / 1000 - ageSec; utimesSync(d, t, t);
};
const EDGE = ["Microsoft", "Edge"], CHROME = ["Google", "Chrome"];
const exes = ["C:\\x\\msedge.exe", "C:\\x\\chrome.exe"], url = "http://127.0.0.1:5178/";

describe("Eigenes Browser-Profil", () => {
  it("Startargumente: eigener Ordner immer mit Bluetooth-Schalter; nur eigene URLs", () => {
    const a = appArgs(url, { dir: "D:\\p" });
    expect(a).toContain("--user-data-dir=D:\\p");
    expect(a).toContain("--enable-features=WebBluetoothNewPermissionsBackend");
    expect(appArgs(url).some((x) => x.startsWith("--user-data-dir"))).toBe(false);
    expect(() => openAppWindow("http://127.0.0.1:5178/#x", "win32")).toThrow();
    expect(() => openAppWindow("https://example.com/", "win32")).toThrow();
  });
  it("findet die neuesten Daten genau dieses Ports", () => {
    const l = join(root, "find");
    expect(findOldData(5178, l)).toBeNull();
    idb(l, EDGE, "Default", 5178, 1000); idb(l, EDGE, "Profile 2", 5178, 10); idb(l, CHROME, "Default", 5178, 500); idb(l, EDGE, "Default", 9999);
    expect(findOldData(5178, l)).toMatchObject({ browser: "edge", profile: "Profile 2" });
    expect(findOldData(1234, l)).toBeNull();
  });
  it("Startplan: neu → eigenes Profil; Altdaten → Umzug, bis er bestätigt ist", () => {
    const fresh = { LOCALAPPDATA: join(root, "neu") };
    expect(planLaunch(url, 5178, fresh, "win32", exes)).toMatchObject({ move: false, url, target: { dir: browserDir(fresh) } });
    expect(isMoved(browserDir(fresh), 5178)).toBe(true);
    const old = { LOCALAPPDATA: join(root, "alt") };
    idb(old.LOCALAPPDATA, CHROME, "Default", 5178);
    for (let i = 0; i < 2; i++) expect(planLaunch(url, 5178, old, "win32", exes)).toEqual({ move: true, url: `${url}#umzug`, exe: exes[1], target: { profile: "Default" } });
    markMoved(browserDir(old), 5178, { rides: 3 });
    expect(planLaunch(url, 5178, old, "win32", exes)).toMatchObject({ move: false, exe: exes[0], target: { dir: browserDir(old) } });
    expect(isMoved(browserDir(old), 5179)).toBe(false);
  });
});

describe("Übergabe", () => {
  it("nur vollständig, in Reihenfolge und mit gleicher Anzahl", () => {
    const b = new MoveBuffer();
    expect(() => b.add(0, "x")).toThrow();
    b.start(); b.add(0, "a");
    expect(() => b.add(2, "c")).toThrow();
    expect(() => b.add(1, 5)).toThrow();
    b.add(1, "b");
    expect(() => b.part(0)).toThrow(); // noch nicht fertig
    expect(() => b.ready(1, { rides: 1 })).toThrow();
    expect(() => b.ready(2, { "../x": 1 })).toThrow();
    b.ready(2, { rides: 1, routes: 0 });
    expect(b.part(1)).toBe("b");
    expect(() => b.finish({ rides: 0 })).toThrow();
    expect(b.info().state).toBe("ready");
    expect(b.finish({ rides: 1 })).toEqual({ rides: 1, routes: 0 });
    expect(() => b.part(0)).toThrow(); // Speicher geleert
  });

  describe("API", () => {
    let srv: RunningServer; const win = { openNew: vi.fn(), open: vi.fn(), moved: vi.fn() };
    beforeAll(async () => {
      const dir = mkdtempSync(join(root, "srv-"));
      srv = await startServer({ port: 0, dataDir: dir, protector: new AesFileKeyProtector(join(dir, "k")), staticSource: { get: async () => null }, sessionToken: "tok", window: win });
    });
    afterAll(() => srv.close());
    const call = (path: string, body?: unknown, h: Record<string, string> = { "x-rideapp-session": "tok" }) =>
      fetch(`${srv.origin}${path}`, body === undefined ? { headers: h } : { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify(body) });
    it("ohne Token oder von fremder Seite: gesperrt", async () => {
      for (const [p, b] of [["/api/move", undefined], ["/api/move/part?n=0", undefined], ["/api/move/start", {}], ["/api/move/part", {}], ["/api/move/ready", {}], ["/api/move/done", {}], ["/api/window/open", {}]] as const) {
        expect((await call(p, b, {})).status, p).toBe(401);
        expect((await call(p, b, { "x-rideapp-session": "tok", origin: "https://evil.example" })).status, p).toBe(403);
      }
      expect(win.open).not.toHaveBeenCalled();
    });
    it("ganzer Ablauf; falsche Eingaben ändern nichts", async () => {
      expect((await call("/api/move/part", { n: 0, data: "x" })).status).toBe(409);
      await call("/api/move/start", {});
      expect((await call("/api/move/part", { n: 0, data: "x y" })).status).toBe(200);
      expect((await call("/api/move/ready", { parts: 1, counts: { rides: 2 } })).status).toBe(200);
      expect(win.openNew).toHaveBeenCalledTimes(1);
      expect((await call("/api/move/part?n=abc")).status).toBe(400);
      expect(await (await call("/api/move/part?n=0")).json()).toEqual({ data: "x y" });
      expect((await call("/api/move/done", { counts: { rides: 1 } })).status).toBe(409);
      expect(win.moved).not.toHaveBeenCalled();
      expect((await call("/api/move/done", { counts: { rides: 2 } })).status).toBe(200);
      expect(win.moved).toHaveBeenCalledWith({ rides: 2 });
    });
  });
});
