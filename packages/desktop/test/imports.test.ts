import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AesFileKeyProtector } from "../src/secrets";
import { startServer, type RunningServer } from "../src/server";
import { IntervalsClient, INTERVALS_API, isIndoorRide } from "../src/intervals";
import { readZwiftFile, zwiftCandidates } from "../src/zwiftFolder";
import type { StaticSource } from "../src/static";

const staticSource: StaticSource = { async get() { return null; } };
const FIT = (() => { const b = new Uint8Array(40); b[0] = 14; b.set([0x2e, 0x46, 0x49, 0x54], 8); return b; })();
const KEY = "abcdefghijklmnop1234567890";
const ZWO_PLAN = `<workout_file><name>SST</name><sportType>bike</sportType><workout><SteadyState Duration="600" Power="0.9"/></workout></workout_file>`;

async function startMockIntervals() {
  const calls: { path: string; auth?: string }[] = [];
  let fitBody: Uint8Array = FIT;
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    calls.push({ path: url.pathname + url.search, auth: req.headers.authorization });
    const json = (s: number, b: unknown) => { res.writeHead(s, { "Content-Type": "application/json" }); res.end(JSON.stringify(b)); };
    if (req.headers.authorization !== `Basic ${Buffer.from(`API_KEY:${KEY}`).toString("base64")}`) return json(401, { error: "unauthorized" });
    if (url.pathname === "/api/v1/athlete/0") return json(200, { name: "Alex", email: "geheim@example.com", weight: 75 });
    if (url.pathname === "/api/v1/athlete/0/activities") return json(200, [
      { id: "i101", name: "Zwift - Watopia", start_date: "2026-12-20T08:00:00Z", type: "VirtualRide", source: "ZWIFT", moving_time: 3600, distance: 32000, icu_average_watts: 201 },
      { id: "i102", name: "Rolle", start_date: "2026-12-19T08:00:00Z", type: "Ride", trainer: true, source: "GARMIN_CONNECT", moving_time: 1800, distance: 0 },
      { id: "i103", name: "Draußen", start_date: "2026-12-18T08:00:00Z", type: "Ride", trainer: false, source: "GARMIN_CONNECT", moving_time: 7200, distance: 60000 },
      { id: "i104", name: "Laufen", start_date: "2026-12-17T08:00:00Z", type: "Run", source: "GARMIN_CONNECT" },
      { id: "i105", name: "Von Strava", start_date: "2026-12-16T08:00:00Z", type: "VirtualRide", source: "STRAVA", moving_time: 1200 },
      { id: "../x", name: "Boese ID", start_date: "2026-12-15T08:00:00Z", type: "VirtualRide" },
    ]);
    if (url.pathname === "/api/v1/athlete/0/events") return json(200, [
      { id: 501, name: "Sweet Spot 3x10", start_date_local: "2026-12-25T00:00:00", category: "WORKOUT", type: "Ride", moving_time: 3600, icu_training_load: 72,
        description: "Vom Coach\u0007", workout_filename: "x.zwo", workout_file_base64: Buffer.from(ZWO_PLAN).toString("base64") },
      { id: 502, name: "Lauf", start_date_local: "2026-12-25T00:00:00", category: "WORKOUT", type: "Run" },
      { id: 503, name: "Ohne Datei", start_date_local: "2026-12-26T00:00:00", category: "WORKOUT", type: "VirtualRide", moving_time: 1800 },
      { id: 504, name: "Kaputte Datei", start_date_local: "2026-12-26T00:00:00", type: "Ride", workout_file_base64: Buffer.from("<html>").toString("base64") },
      { id: "../x", name: "Boese ID", start_date_local: "2026-12-26T00:00:00", type: "Ride" },
    ]);
    if (url.pathname === "/api/v1/activity/i101/fit-file") { res.writeHead(200, { "Content-Type": "application/octet-stream" }); return res.end(Buffer.from(fitBody)); }
    json(404, {});
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1`;
  return { calls, base, setFit: (b: Uint8Array) => { fitBody = b; }, close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }) };
}

describe("intervals.icu: Client", () => {
  it("nur https://intervals.icu, nie fremde Hosts", async () => {
    const seen: string[] = [];
    const spy = (async (u: string) => { seen.push(u); return new Response("[]", { status: 200 }); }) as unknown as typeof fetch;
    await new IntervalsClient(INTERVALS_API, spy).listIndoor(KEY, "2026-01-01", "2026-12-31");
    expect(seen[0]).toMatch(/^https:\/\/intervals\.icu\/api\/v1\/athlete\/0\/activities\?oldest=2026-01-01&newest=2026-12-31$/);
    await expect(new IntervalsClient("https://evil.example.com/api/v1", spy).check(KEY)).rejects.toThrow(/Host nicht erlaubt/);
    await expect(new IntervalsClient("http://intervals.icu/api/v1", spy).check(KEY)).rejects.toThrow(/Host nicht erlaubt/);
  });
  it("Indoor-Erkennung", () => {
    expect(isIndoorRide({ type: "VirtualRide" })).toBe(true);
    expect(isIndoorRide({ type: "Ride", trainer: true })).toBe(true);
    expect(isIndoorRide({ type: "Ride" })).toBe(false);
    expect(isIndoorRide({ type: "Run", trainer: true })).toBe(false);
  });
});

describe("Import-Quellen im Dienst", () => {
  let dir: string, srv: RunningServer, mock: Awaited<ReturnType<typeof startMockIntervals>>, zdir: string;
  const api = (path: string, init: RequestInit = {}) => fetch(`${srv.origin}${path}`, { ...init, headers: { "X-RideApp-Session": srv.token, "Content-Type": "application/json", ...(init.headers ?? {}) } });

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "rideapp-imp-"));
    zdir = join(dir, "home", "Documents", "Zwift", "Activities");
    await mkdir(zdir, { recursive: true });
    await writeFile(join(zdir, "2026-12-20-08-00-00.fit"), FIT);
    await writeFile(join(zdir, "notiz.txt"), "hallo");
    await writeFile(join(zdir, "kaputt.fit"), "kein fit");
    await writeFile(join(dir, "geheim.fit"), FIT); // ausserhalb des Ordners
    mock = await startMockIntervals();
    srv = await startServer({
      port: 0, dataDir: join(dir, "data"), staticSource, protector: new AesFileKeyProtector(join(dir, "k.key")),
      intervals: new IntervalsClient(mock.base, fetch, true), zwiftDirs: await zwiftCandidates(join(dir, "home")),
    });
  });
  afterAll(async () => { await srv.close(); await mock.close(); await rm(dir, { recursive: true, force: true }); });

  it("ohne Session-Token kein Zugriff", async () => {
    expect((await fetch(`${srv.origin}/api/intervals/activities?oldest=2026-01-01&newest=2026-12-31`)).status).toBe(401);
    expect((await fetch(`${srv.origin}/api/zwift/files`)).status).toBe(401);
    expect((await fetch(`${srv.origin}/api/zwift/files`, { headers: { "X-RideApp-Session": srv.token, Origin: "https://evil.example.com" } })).status).toBe(403);
  });

  it("intervals.icu: Schluessel pruefen, verschluesselt speichern, nie zurueckgeben", async () => {
    expect((await api("/api/intervals/activities?oldest=2026-01-01&newest=2026-12-31")).status).toBe(409); // nicht verbunden
    expect((await api("/api/intervals/key", { method: "PUT", body: JSON.stringify({ apiKey: "kurz" }) })).status).toBe(400);
    const wrong = await api("/api/intervals/key", { method: "PUT", body: JSON.stringify({ apiKey: "falsch1234567890falsch" }) });
    expect(wrong.status).toBe(409);
    expect((await wrong.json()).error).toMatch(/ungültig/);
    const ok = await api("/api/intervals/key", { method: "PUT", body: JSON.stringify({ apiKey: KEY }) });
    const st = await ok.json();
    expect(st.intervals).toEqual({ connected: true, athlete: "Alex" });
    expect(JSON.stringify(st)).not.toContain(KEY);
    expect(JSON.stringify(st)).not.toContain("geheim@example.com");
    const files = await readdir(join(dir, "data"));
    for (const f of files) expect(await readFile(join(dir, "data", f), "utf8").catch(() => "")).not.toContain(KEY);
  });

  it("intervals.icu: nur Indoor-Fahrten, gueltige IDs, Strava markiert", async () => {
    expect((await api("/api/intervals/activities?oldest=2026-12-31&newest=2026-01-01")).status).toBe(400);
    expect((await api("/api/intervals/activities?oldest=gestern&newest=2026-01-01")).status).toBe(400);
    const { activities } = await (await api("/api/intervals/activities?oldest=2026-01-01&newest=2026-12-31")).json();
    expect(activities.map((a: { id: string }) => a.id)).toEqual(["i101", "i102", "i105"]);
    expect(activities[0]).toMatchObject({ name: "Zwift - Watopia", durationSec: 3600, distanceKm: 32, avgWatts: 201, downloadable: true });
    expect(activities[2].downloadable).toBe(false);
  });

  it("intervals.icu: FIT laden (auch gzip), andere Inhalte abweisen", async () => {
    const r = await (await api("/api/intervals/activities/i101/fit")).json();
    expect(Buffer.from(r.fitBase64, "base64")).toEqual(Buffer.from(FIT));
    mock.setFit(new Uint8Array(gzipSync(FIT)));
    expect(Buffer.from((await (await api("/api/intervals/activities/i101/fit")).json()).fitBase64, "base64")).toEqual(Buffer.from(FIT));
    mock.setFit(new TextEncoder().encode("<html>nope</html>"));
    expect((await (await api("/api/intervals/activities/i101/fit")).json()).error).toMatch(/keine FIT-Datei/);
    expect((await api("/api/intervals/activities/..%2F..%2Fx/fit")).status).toBe(400);
  });

  it("intervals.icu: geplante Einheiten (nur Rad, gueltige IDs, ZWO geprueft, Zeitraum begrenzt)", async () => {
    expect((await api("/api/intervals/planned?oldest=2026-12-01&newest=2026-12-31")).status).toBe(400); // > 14 Tage
    expect((await api("/api/intervals/planned?oldest=2026-12-26&newest=2026-12-25")).status).toBe(400);
    expect((await api("/api/intervals/planned?oldest=heute&newest=2026-12-25")).status).toBe(400);
    const r = await api("/api/intervals/planned?oldest=2026-12-25&newest=2026-12-31");
    expect(r.status).toBe(200);
    const { planned } = await r.json();
    expect(planned.map((p: { id: string }) => p.id)).toEqual(["501", "503", "504"]);
    expect(planned[0]).toEqual({ id: "501", name: "Sweet Spot 3x10", date: "2026-12-25", description: "Vom Coach", durationSec: 3600, load: 72, type: "Ride", zwo: ZWO_PLAN });
    expect(planned[1].zwo).toBeNull();
    expect(planned[2].zwo).toBeNull();
    const call = mock.calls.find((c) => c.path.startsWith("/api/v1/athlete/0/events"))!;
    expect(call.path).toBe("/api/v1/athlete/0/events?oldest=2026-12-25&newest=2026-12-31&category=WORKOUT&ext=zwo");
  });

  it("intervals.icu: trennen loescht den Schluessel", async () => {
    const st = await (await api("/api/intervals/key", { method: "DELETE" })).json();
    expect(st.intervals.connected).toBe(false);
    expect((await api("/api/intervals/activities?oldest=2026-01-01&newest=2026-12-31")).status).toBe(409);
  });

  it("Zwift-Ordner: findet Standardort, listet nur .fit", async () => {
    const st = await (await api("/api/status")).json();
    expect(st.zwift.folder).toBe(zdir);
    const { files } = await (await api("/api/zwift/files")).json();
    expect(files.map((f: { name: string }) => f.name).sort()).toEqual(["2026-12-20-08-00-00.fit", "kaputt.fit"]);
  });

  it("Zwift-Ordner: Datei lesen nur per reinem Namen aus dem Ordner", async () => {
    const r = await (await api(`/api/zwift/file?name=${encodeURIComponent("2026-12-20-08-00-00.fit")}`)).json();
    expect(Buffer.from(r.fitBase64, "base64")).toEqual(Buffer.from(FIT));
    for (const bad of ["../../geheim.fit", "..\\..\\geheim.fit", "notiz.txt", "C:\\Windows\\win.ini", ".fit", "/etc/passwd.fit"]) {
      const res = await api(`/api/zwift/file?name=${encodeURIComponent(bad)}`);
      expect(res.status, bad).toBe(400);
    }
    expect((await api(`/api/zwift/file?name=${encodeURIComponent("fehlt.fit")}`)).status).toBe(404);
    expect((await (await api(`/api/zwift/file?name=kaputt.fit`)).json()).error).toMatch(/Keine FIT-Datei/);
    await expect(readZwiftFile(zdir, "../geheim.fit")).rejects.toThrow(/Ungültiger Dateiname/);
  });

  it("Zwift-Ordner: eigener Ort nur als vollstaendiger Pfad", async () => {
    expect((await api("/api/zwift/settings", { method: "PUT", body: JSON.stringify({ folder: "relativ/pfad" }) })).status).toBe(400);
    const st = await (await api("/api/zwift/settings", { method: "PUT", body: JSON.stringify({ folder: join(dir, "gibtsnicht") }) })).json();
    expect(st.zwift.folder).toBeNull();
    expect((await api("/api/zwift/files")).status).toBe(404);
    const back = await (await api("/api/zwift/settings", { method: "PUT", body: JSON.stringify({ folder: "" }) })).json();
    expect(back.zwift.folder).toBe(zdir);
  });
});
