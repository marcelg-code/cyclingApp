import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/store";
import { startCommunityServer } from "../src/app";
import { LiveBoard } from "../src/live";

const ADMIN = "b".repeat(40);
const upd = (o: Record<string, unknown> = {}) => ({ km: 12.3, kmh: 31, sec: 1800, mode: "workout", paused: false, name: "Sweet Spot · Kehrenberg", ...o });

describe("Gemeinsam fahren (Server)", () => {
  let dir: string, base: string, close: () => Promise<void>;
  let t = Date.UTC(2026, 11, 22, 18);
  const call = async (path: string, init: RequestInit & { token?: string } = {}) => {
    const r = await fetch(`${base}${path}`, { ...init, headers: { "Content-Type": "application/json", ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}), ...(init.headers ?? {}) } });
    return { status: r.status, body: await r.json() as Record<string, any> };
  };
  const joinAs = async (name: string) => {
    const inv = (await call("/v1/admin/invites", { method: "POST", body: "{}", headers: { "X-Admin-Token": ADMIN } })).body.code;
    return (await call("/v1/join", { method: "POST", body: JSON.stringify({ invite: inv, displayName: name }) })).body as { token: string; publicId: string };
  };
  const put = (tok: string, o: Record<string, unknown> = {}) => call("/v1/live", { method: "PUT", token: tok, body: JSON.stringify(upd(o)) });
  const get = (tok: string, peek = false) => call(peek ? "/v1/live?peek=1" : "/v1/live", { token: tok });

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "rideapp-live-"));
    const s = await startCommunityServer({ store: new Store(join(dir, "community.json")), adminToken: ADMIN, port: 0, now: () => t, rateLimitPerMin: 10_000 });
    base = `http://127.0.0.1:${s.port}`; close = s.close;
  });
  afterAll(async () => { await close(); await rm(dir, { recursive: true, force: true }); });

  it("nur gegenseitig Verbundene sehen sich – und nur, wenn sie selbst teilen; nichts landet auf der Platte", async () => {
    const anna = await joinAs("Anna"), ben = await joinAs("Ben"), cara = await joinAs("Cara");
    // Anna <-> Ben verbunden; Cara folgt Anna nur einseitig
    await call(`/v1/follow/${ben.publicId}`, { method: "PUT", token: anna.token });
    await call(`/v1/follow/${anna.publicId}`, { method: "PUT", token: ben.token });
    await call(`/v1/follow/${anna.publicId}`, { method: "PUT", token: cara.token });
    const members = (await call("/v1/members", { token: anna.token })).body.members as { displayName: string; connected: boolean }[];
    expect(members.find((m) => m.displayName === "Ben")!.connected).toBe(true);
    expect(members.find((m) => m.displayName === "Cara")!.connected).toBe(false);

    expect((await put(anna.token, { watts: 215, route: "duenenwellen" })).status).toBe(200);
    // Ben teilt (noch) nicht -> sieht nur, wer wo fährt (zum Mitfahren), aber keine Werte (keine stillen Mitleser)
    // ältere Apps (ohne ?peek=1) bekommen vor der eigenen Fahrt wie bisher nichts
    expect((await get(ben.token)).body.riders).toEqual([]);
    const peek = (await get(ben.token, true)).body;
    expect(peek.sharing).toBe(false);
    expect(peek.riders).toEqual([{ author: expect.objectContaining({ displayName: "Anna" }), mode: "workout", paused: false, name: "Sweet Spot · Kehrenberg", route: "duenenwellen" }]);
    for (const k of ["km", "kmh", "sec", "watts", "ageSec"]) expect(peek.riders[0][k]).toBeUndefined();
    expect(peek.waves).toEqual([]);
    expect((await put(ben.token)).status).toBe(200);
    const seen = (await get(ben.token)).body;
    expect(seen.sharing).toBe(true);
    expect(seen.riders).toHaveLength(1);
    expect(seen.riders[0]).toMatchObject({ author: { displayName: "Anna" }, km: 12.3, kmh: 31, sec: 1800, watts: 215, name: "Sweet Spot · Kehrenberg", route: "duenenwellen" });
    expect(seen.riders[0].author.communityId).toBeUndefined();
    expect(Object.keys(seen.riders[0])).not.toContain("at");
    // Cara folgt nur einseitig -> sieht Anna nicht, auch wenn sie teilt
    await put(cara.token);
    expect((await get(cara.token)).body.riders).toEqual([]);

    const file = await readFile(join(dir, "community.json"), "utf8").catch(() => "");
    expect(file).not.toContain("Sweet Spot · Kehrenberg");
    expect(file).not.toContain("\"kmh\"");
  });

  it("Eingaben geprüft, Rate-Limit, Ablauf nach 60 s, Ende per DELETE; Winken nur unter Verbundenen", async () => {
    const dora = await joinAs("Dora"), emil = await joinAs("Emil"), fritz = await joinAs("Fritz");
    await call(`/v1/follow/${emil.publicId}`, { method: "PUT", token: dora.token });
    await call(`/v1/follow/${dora.publicId}`, { method: "PUT", token: emil.token });
    expect((await put(dora.token, { mode: "hack" })).status).toBe(400);
    expect((await put(dora.token, { kmh: 900 })).status).toBe(400);
    expect((await put(dora.token, { paused: "ja" })).status).toBe(400);
    // Strecke: nur Kennungen eingebauter Strecken (keine Pfade, keine Koordinaten, nichts Langes)
    for (const route of ["../etc", "Dünen", "a".repeat(41), "47.1,8.5", 12, "-x"]) expect((await put(dora.token, { route })).status).toBe(400);
    expect((await call("/v1/live", { method: "PUT", token: dora.token, body: JSON.stringify({ ...upd(), hr: 150, weightKg: 70 }) })).status).toBe(200);
    expect((await put(dora.token)).status).toBe(429); // < 10 s
    await put(emil.token);
    const r = (await get(emil.token)).body.riders[0];
    expect(r.hr).toBeUndefined();
    expect(r.weightKg).toBeUndefined();

    // Winken: Emil -> Dora ok, sofort nochmal 429; Fritz (nicht verbunden) 404
    expect((await call(`/v1/live/wave/${dora.publicId}`, { method: "POST", token: emil.token })).status).toBe(200);
    expect((await call(`/v1/live/wave/${dora.publicId}`, { method: "POST", token: emil.token })).status).toBe(429);
    await put(fritz.token);
    expect((await call(`/v1/live/wave/${dora.publicId}`, { method: "POST", token: fritz.token })).status).toBe(404);
    const w = (await get(dora.token)).body.waves;
    expect(w).toHaveLength(1);
    expect(w[0].author.displayName).toBe("Emil");
    expect((await get(dora.token)).body.waves).toEqual([]); // nur einmal

    // Ablauf: 61 s ohne Update -> weg
    t += 61_000;
    await put(emil.token);
    expect((await get(emil.token)).body.riders).toEqual([]);
    // Ende per DELETE
    t += 11_000;
    await put(dora.token);
    expect((await get(emil.token)).body.riders).toHaveLength(1);
    await call("/v1/live", { method: "DELETE", token: dora.token });
    expect((await get(emil.token)).body.riders).toEqual([]);
    expect((await call("/v1/live")).status).toBe(401);
  });

  it("LiveBoard: Schreiben O(1) und schnell (Performance)", () => {
    let now = 0;
    const b = new LiveBoard(() => now);
    const t0 = performance.now();
    for (let i = 0; i < 5000; i++) b.put(`m${i}`, { km: 1, kmh: 30, sec: 60, mode: "free", paused: false });
    for (let round = 1; round <= 4; round++) { now += 15_000; for (let i = 0; i < 5000; i++) b.put(`m${i}`, { km: round, kmh: 30, sec: 60, mode: "free", paused: false }); }
    expect(performance.now() - t0).toBeLessThan(2000); // O(n²) waeren hier Sekunden; Luft fuer volle CI-Rechner
    expect(b.size).toBe(5000);
    now += 61_000;
    b.put("x", { km: 1, kmh: 1, sec: 1, mode: "free", paused: false });
    expect(b.size).toBe(1); // abgelaufene aufgeraeumt
  });
});
