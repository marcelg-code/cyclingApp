import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AesFileKeyProtector } from "../src/secrets";
import { startServer, type RunningServer } from "../src/server";
import { CommunityClient, DEFAULT_COMMUNITY_PREFS, filterLive } from "../src/community";
import { Store } from "../../../server/src/store";
import { startCommunityServer } from "../../../server/src/app";
import type { StaticSource } from "../src/static";

const staticSource: StaticSource = { async get() { return null; } };
const ADMIN = "c".repeat(40);
const upd = { km: 18.26, kmh: 30.6, sec: 2417, mode: "route", paused: false, name: "Kehrenberg", watts: 213, hr: 151, weightKg: 75, lat: 47.9, lon: 8.0 };

describe("Gemeinsam fahren über den lokalen Dienst", () => {
  let srv: RunningServer, cs: Awaited<ReturnType<typeof startCommunityServer>>, dir: string, base: string;
  let t = Date.now();
  let friend: { token: string; publicId: string };
  const api = (path: string, init: RequestInit = {}) => fetch(`${srv.origin}${path}`, { ...init, headers: { "X-RideApp-Session": srv.token, "Content-Type": "application/json", ...(init.headers ?? {}) } });
  const direct = async (path: string, init: RequestInit & { token?: string } = {}) => {
    const r = await fetch(`${base}${path}`, { ...init, headers: { "Content-Type": "application/json", ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}), ...(init.headers ?? {}) } });
    return r.json() as Promise<Record<string, any>>;
  };
  const invite = async () => (await direct("/v1/admin/invites", { method: "POST", body: "{}", headers: { "X-Admin-Token": ADMIN } })).code as string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "rideapp-live-"));
    cs = await startCommunityServer({ store: new Store(null), adminToken: ADMIN, port: 0, rateLimitPerMin: 1000, now: () => t });
    base = `http://127.0.0.1:${cs.port}`;
    srv = await startServer({ port: 0, dataDir: dir, staticSource, protector: new AesFileKeyProtector(join(dir, "k.key")), community: new CommunityClient() });
    // ich (ueber den Dienst) und ein Freund (direkt am Server), gegenseitig verbunden
    await api("/api/community/join", { method: "POST", body: JSON.stringify({ url: base, invite: await invite(), displayName: "Alex" }) });
    friend = await direct("/v1/join", { method: "POST", body: JSON.stringify({ invite: await invite(), displayName: "Kim" }) }) as typeof friend;
    const me = await (await api("/api/community/me")).json() as { publicId: string };
    await api(`/api/community/follow/${friend.publicId}`, { method: "PUT" });
    await direct(`/v1/follow/${me.publicId}`, { method: "PUT", token: friend.token });
  });
  afterAll(async () => { await srv.close(); await cs.close(); await rm(dir, { recursive: true, force: true }); });

  it("Filter: nur erlaubte Felder, gerundet; Watt nur mit Freigabe", () => {
    expect(filterLive(upd, DEFAULT_COMMUNITY_PREFS)).toEqual({ km: 18.3, kmh: 31, sec: 2410, mode: "route", paused: false, name: "Kehrenberg" });
    expect(filterLive(upd, { ...DEFAULT_COMMUNITY_PREFS, liveWatts: true }).watts).toBe(215);
    expect(() => filterLive({ ...upd, mode: "x" }, DEFAULT_COMMUNITY_PREFS)).toThrow();
    expect(() => filterLive({ ...upd, km: -1 }, DEFAULT_COMMUNITY_PREFS)).toThrow();
  });

  it("Schutz: Sitzungs-Token und Herkunft geprüft; standardmäßig aus", async () => {
    expect((await fetch(`${srv.origin}/api/community/live`)).status).toBe(401);
    expect((await api("/api/community/live", { headers: { Origin: "https://evil.example" } })).status).toBe(403);
    const st = await (await api("/api/community/status")).json();
    expect(st.settings).toMatchObject({ shareLive: false, liveWatts: false });
    expect((await api("/api/community/live", { method: "PUT", body: JSON.stringify(upd) })).status).toBe(409);
    expect(await (await api("/api/community/live")).json()).toEqual({ sharing: false, riders: [], waves: [] });
    expect((await api(`/api/community/live/wave/${friend.publicId}`, { method: "POST" })).status).toBe(409);
  });

  it("eingeschaltet: Freund sieht nur schlanke Werte (keine HF/Gewicht/GPS), Watt erst mit Häkchen; Winken; Ausschalten nimmt sofort vom Server", async () => {
    await api("/api/community/settings", { method: "PUT", body: JSON.stringify({ shareLive: true }) });
    expect((await api("/api/community/live", { method: "PUT", body: JSON.stringify(upd) })).status).toBe(200);
    await direct("/v1/live", { method: "PUT", token: friend.token, body: JSON.stringify({ km: 5, kmh: 28, sec: 600, mode: "free", paused: false }) });
    let seen = (await direct("/v1/live", { token: friend.token })).riders[0];
    expect(seen).toMatchObject({ author: { displayName: "Alex" }, km: 18.3, kmh: 31, sec: 2410, name: "Kehrenberg" });
    for (const k of ["watts", "hr", "weightKg", "lat", "lon"]) expect(seen[k]).toBeUndefined();

    await api("/api/community/settings", { method: "PUT", body: JSON.stringify({ liveWatts: true }) });
    t += 15_000;
    await api("/api/community/live", { method: "PUT", body: JSON.stringify(upd) });
    seen = (await direct("/v1/live", { token: friend.token })).riders[0];
    expect(seen.watts).toBe(215);

    // ich sehe den Freund und kann winken; er bekommt es einmal
    const mine = await (await api("/api/community/live")).json();
    expect(mine.riders.map((r: { author: { displayName: string } }) => r.author.displayName)).toEqual(["Kim"]);
    expect((await api(`/api/community/live/wave/${friend.publicId}`, { method: "POST" })).status).toBe(200);
    expect((await direct("/v1/live", { token: friend.token })).waves[0].author.displayName).toBe("Alex");
    expect((await api("/api/community/live/wave/..%2F..%2Fadmin", { method: "POST" })).status).toBe(404);

    await api("/api/community/settings", { method: "PUT", body: JSON.stringify({ shareLive: false }) });
    expect((await direct("/v1/live", { token: friend.token })).riders).toEqual([]);
    // im Dienst wird nichts Live-Bezogenes gespeichert
    for (const f of await readdir(dir)) expect(await readFile(join(dir, f), "utf8")).not.toContain("Kehrenberg");
  });
});
