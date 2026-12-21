import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AesFileKeyProtector } from "../src/secrets";
import { startServer, type RunningServer } from "../src/server";
import { RoutePlanner, TileProxy, USER_AGENT } from "../src/mapServices";
import { WahooClient, canWriteRoutes } from "../src/wahoo";
import type { StaticSource } from "../src/static";

const staticSource: StaticSource = { async get() { return null; } };
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const GPX = `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1"><trk><trkseg><trkpt lat="47.9" lon="8.0"><ele>400</ele></trkpt><trkpt lat="47.91" lon="8.01"><ele>420</ele></trkpt></trkseg></trk></gpx>`;

/** Ersatz fuer tile.openstreetmap.org, brouter.de und Wahoo */
async function startMock() {
  const calls: { path: string; ua?: string; query: string; body: string; auth?: string }[] = [];
  let brouterBusyOnce = true;
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const url = new URL(req.url ?? "/", "http://x");
    calls.push({ path: url.pathname, ua: req.headers["user-agent"], query: url.search, body: Buffer.concat(chunks).toString(), auth: req.headers.authorization });
    if (url.pathname.startsWith("/tiles/")) { res.writeHead(200, { "Content-Type": "image/png" }); return res.end(PNG); }
    if (url.pathname === "/brouter") {
      if (brouterBusyOnce) { brouterBusyOnce = false; res.writeHead(400, { "Content-Type": "text/plain" }); return res.end("operation killed by thread-priority-watchdog after 0 seconds"); }
      if (url.searchParams.get("lonlats")?.includes("0.000000,0.000000")) { res.writeHead(400); return res.end("position not mapped in existing datafile"); }
      res.writeHead(200, { "Content-Type": "application/gpx+xml" }); return res.end(GPX);
    }
    if (url.pathname === "/v1/routes" && req.method === "POST") { res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ id: 4711 })); }
    res.writeHead(404); res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return { calls, base, close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }) };
}

describe("Karte und Tourenplanung (lokaler Dienst)", () => {
  let srv: RunningServer, mock: Awaited<ReturnType<typeof startMock>>, dir: string;
  const api = (path: string, init: RequestInit = {}) =>
    fetch(`${srv.origin}${path}`, { ...init, headers: { "X-RideApp-Session": srv.token, "Content-Type": "application/json", ...(init.headers ?? {}) } });

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "rideapp-map-"));
    mock = await startMock();
    srv = await startServer({
      port: 0, dataDir: dir, staticSource, protector: new AesFileKeyProtector(join(dir, "k.key")),
      tiles: new TileProxy(join(dir, "tiles"), fetch, `${mock.base}/tiles`, true),
      planner: new RoutePlanner(fetch, `${mock.base}/brouter`, true, 10),
    });
  });
  afterAll(async () => { await srv.close(); await mock.close(); await rm(dir, { recursive: true, force: true }); });

  it("Kacheln: nur mit Sitzungs-Token, zwischengespeichert, mit Kennung", async () => {
    expect((await fetch(`${srv.origin}/api/map/tile/12/2150/1420`)).status).toBe(401);
    expect((await fetch(`${srv.origin}/api/map/tile/12/2150/1420?s=falsch`)).status).toBe(401);
    const ok = await fetch(`${srv.origin}/api/map/tile/12/2150/1420?s=${srv.token}`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await ok.arrayBuffer())).toEqual(PNG);
    const n = mock.calls.length;
    await fetch(`${srv.origin}/api/map/tile/12/2150/1420?s=${srv.token}`); // aus dem Cache
    expect(mock.calls.length).toBe(n);
    expect(mock.calls[0]!.ua).toBe(USER_AGENT);
    expect(await readFile(join(dir, "tiles", "12", "2150", "1420.png"))).toEqual(PNG);
    expect((await fetch(`${srv.origin}/api/map/tile/19/1/1?s=${srv.token}`)).status).toBe(400); // Zoom zu gross
    expect((await fetch(`${srv.origin}/api/map/tile/2/9/1?s=${srv.token}`)).status).toBe(400); // x ausserhalb
    const cross = await fetch(`${srv.origin}/api/map/tile/12/2150/1420?s=${srv.token}`, { headers: { "Sec-Fetch-Site": "cross-site" } });
    expect(cross.status).toBe(403);
  });

  it("Route: Rennrad-Profil, Wiederholung bei Ueberlast, Fehlermeldungen", async () => {
    const r = await api("/api/map/route", { method: "POST", body: JSON.stringify({ points: [[47.9, 8.0], [47.93, 8.05]] }) });
    expect(r.status).toBe(200);
    expect((await r.json()).gpx).toContain("<gpx");
    const br = mock.calls.filter((c) => c.path === "/brouter");
    expect(br).toHaveLength(2); // 1× ausgelastet, 1× erfolgreich
    expect(decodeURIComponent(br[1]!.query)).toContain("lonlats=8.000000,47.900000|8.050000,47.930000");
    expect(br[1]!.query).toContain("profile=fastbike");
    const nowhere = await api("/api/map/route", { method: "POST", body: JSON.stringify({ points: [[0, 0], [0.01, 0.01]] }) });
    expect(nowhere.status).toBe(422);
    expect((await nowhere.json()).error).toMatch(/näher an eine Straße/);
    expect((await api("/api/map/route", { method: "POST", body: JSON.stringify({ points: [[47.9, 8.0]] }) })).status).toBe(400);
    expect((await api("/api/map/route", { method: "POST", body: JSON.stringify({ points: Array.from({ length: 31 }, () => [47.9, 8.0]) }) })).status).toBe(400);
    expect((await api("/api/map/route", { method: "POST", body: JSON.stringify({ points: [[95, 8], [47, 8]] }) })).status).toBe(400);
    expect((await api("/api/map/route", { method: "POST", body: JSON.stringify({ points: [[47.9, 8], [47.91, 8]], profile: "mtb" }) })).status).toBe(400);
    expect((await fetch(`${srv.origin}/api/map/route`, { method: "POST", body: "{}" })).status).toBe(401);
  });

  it("Wahoo-Routen: ausgeschaltet bzw. ohne Berechtigung abgelehnt", async () => {
    const body = JSON.stringify({ name: "Tour", externalId: "rideapp-route-1234", fitBase64: "AAAA", distance: 1, ascent: 1, descent: 1, startLat: 47.9, startLng: 8 });
    const r = await api("/api/wahoo/routes", { method: "POST", body });
    expect(r.status).toBe(409);
    expect((await r.json()).error).toMatch(/ausgeschaltet/);
    const st = await (await api("/api/wahoo/settings", { method: "PUT", body: JSON.stringify({ routes: true }) })).json();
    expect(st.wahoo.settings.routes).toBe(true);
    expect(st.wahoo.routesAllowed).toBe(false);
    expect((await api("/api/wahoo/routes", { method: "POST", body })).status).toBe(409); // nicht verbunden
  });

  it("nur erlaubte Hosts (keine Umleitung auf fremde Server)", async () => {
    const t = new TileProxy(join(dir, "t2"), fetch, `${mock.base}/tiles`, false);
    await expect(t.get(1, 0, 0)).rejects.toThrow(/Host nicht erlaubt/);
    const p = new RoutePlanner(fetch, "https://evil.example.com/brouter", false);
    await expect(p.plan([[47.9, 8], [47.91, 8.01]])).rejects.toThrow(/Host nicht erlaubt/);
    await expect(stat(join(dir, "t2"))).rejects.toThrow(); // nichts geschrieben
  });
});

describe("Wahoo-Client: Routen", () => {
  it("Berechtigung nur auf Wunsch, Upload als FIT-Data-URI", async () => {
    const mock = await startMock();
    const c = new WahooClient({ authorize: `${mock.base}/oauth/authorize`, token: `${mock.base}/oauth/token`, api: `${mock.base}/v1` }, fetch, true);
    expect(new URL(c.authorizeUrl("client-1234", "http://127.0.0.1/cb", "s", "c")).searchParams.get("scope")).not.toContain("routes_write");
    expect(new URL(c.authorizeUrl("client-1234", "http://127.0.0.1/cb", "s", "c", true)).searchParams.get("scope")).toContain("routes_write");
    const t = { accessToken: "wa-1", refreshToken: "r", expiresAt: 0, codeVerifier: "v", scope: "user_read workouts_read offline_data routes_write" };
    expect(canWriteRoutes(t)).toBe(true);
    expect(canWriteRoutes({ ...t, scope: "user_read workouts_read" })).toBe(false);
    const fit = new Uint8Array(20); fit.set([0x2e, 0x46, 0x49, 0x54], 8);
    expect(await c.uploadRoute(t, { fit, name: "Feierabendrunde", externalId: "rideapp-route-1", distance: 42000, ascent: 450, descent: 450, startLat: 47.9, startLng: 8 })).toEqual({ id: "4711" });
    const call = mock.calls.find((x) => x.path === "/v1/routes")!;
    const p = new URLSearchParams(call.body);
    expect(call.auth).toBe("Bearer wa-1");
    expect(p.get("route[file]")).toMatch(/^data:application\/vnd\.fit;base64,/);
    expect(p.get("route[name]")).toBe("Feierabendrunde");
    expect(p.get("route[workout_type_family_id]")).toBe("0");
    expect(p.get("route[distance]")).toBe("42000");
    await mock.close();
  });
});
