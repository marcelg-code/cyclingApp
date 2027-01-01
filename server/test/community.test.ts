import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store, sha256 } from "../src/store";
import { startCommunityServer, weekStart } from "../src/app";

const NOW = Date.UTC(2026, 11, 22, 12); // Dienstag
const ADMIN = "a".repeat(40);
const activity = (o: Record<string, unknown> = {}) => ({
  startedAt: NOW - 3600_000, name: "Sweet Spot 2 × 20", category: "sweetspot", kind: "indoor",
  durationSec: 3600, distanceKm: 31.3, gainM: 120, avgPower: 202, np: 220, tss: 72, drops: 1234, ...o,
});

describe("Community-Server", () => {
  let dir: string, base: string, close: () => Promise<void>, store: Store;
  const call = async (path: string, init: RequestInit & { token?: string } = {}) => {
    const r = await fetch(`${base}${path}`, { ...init, headers: { "Content-Type": "application/json", ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}), ...(init.headers ?? {}) } });
    return { status: r.status, body: await r.json() as Record<string, any>, headers: r.headers };
  };
  const invite = async (uses = 1) => (await call("/v1/admin/invites", { method: "POST", body: JSON.stringify({ maxUses: uses }), headers: { "X-Admin-Token": ADMIN } })).body.code as string;
  const joinAs = async (name: string) => (await call("/v1/join", { method: "POST", body: JSON.stringify({ invite: await invite(), displayName: name, avatar: { emoji: "🚴", color: "#33d17a" } }) })).body;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "rideapp-community-"));
    store = new Store(join(dir, "community.json"));
    const s = await startCommunityServer({ store, adminToken: ADMIN, port: 0, now: () => NOW, rateLimitPerMin: 1000, authLimitPerMin: 1000 });
    base = `http://127.0.0.1:${s.port}`; close = s.close;
  });
  afterAll(async () => { await close(); await rm(dir, { recursive: true, force: true }); });

  it("Beitritt nur mit Einladung; dauerhafte Community-ID, Token nur als Hash gespeichert", async () => {
    expect((await call("/v1/join", { method: "POST", body: JSON.stringify({ invite: "RIDE-FALSCH", displayName: "X" }) })).status).toBe(403);
    expect((await call("/v1/admin/invites", { method: "POST", body: "{}", headers: { "X-Admin-Token": "falsch" } })).status).toBe(403);
    const code = await invite();
    // Auflisten: nur mit Admin-Schluessel, zeigt freie Plaetze
    expect((await call("/v1/admin/invites", { headers: { "X-Admin-Token": "falsch" } })).status).toBe(403);
    expect((await call("/v1/admin/invites")).status).toBe(403);
    const listed = (await call("/v1/admin/invites", { headers: { "X-Admin-Token": ADMIN } })).body.invites as { code: string; left: number; uses: number }[];
    expect(listed.find((i) => i.code === code)).toMatchObject({ left: 1, uses: 0 });
    const a = (await call("/v1/join", { method: "POST", body: JSON.stringify({ invite: code, displayName: "Marcel" }) })).body;
    expect(a.communityId).toMatch(/^RA-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{2}$/);
    expect(a.token.length).toBeGreaterThan(40);
    expect((await call("/v1/join", { method: "POST", body: JSON.stringify({ invite: code, displayName: "Zweiter" }) })).status).toBe(403); // verbraucht
    expect(((await call("/v1/admin/invites", { headers: { "X-Admin-Token": ADMIN } })).body.invites as { code: string; left: number }[]).find((i) => i.code === code)!.left).toBe(0);
    const me = (await call("/v1/me", { token: a.token })).body;
    expect(me).toMatchObject({ communityId: a.communityId, displayName: "Marcel" });
    // Name aendern – ID bleibt
    await call("/v1/me", { method: "PUT", token: a.token, body: JSON.stringify({ displayName: "Marcel G.", level: 7 }) });
    expect((await call("/v1/me", { token: a.token })).body).toMatchObject({ communityId: a.communityId, displayName: "Marcel G.", level: 7 });
    const file = await readFile(join(dir, "community.json"), "utf8");
    expect(file).not.toContain(a.token);
    expect(file).not.toContain(a.recoveryCode);
    expect(file).toContain(sha256(a.token));
    // Avatar: Brille und Socken kommen an, Unbekanntes und Unfug faellt weg
    const look = { helmet: "#1f2937", jersey: "#3da5ff", accent: "#f5f7fb", skin: "#eac0a2", pattern: "stripes", glasses: true };
    const put = (rider: object) => call("/v1/me", { method: "PUT", token: a.token, body: JSON.stringify({ avatar: { style: "rider", color: "#33d17a", rider } }) });
    await put({ ...look, glassesStyle: "fire", socks: "rainbow", image: "data:x" });
    expect((await call("/v1/me", { token: a.token })).body.avatar).toEqual({ style: "rider", color: "#33d17a", rider: { ...look, glassesStyle: "fire", socks: "rainbow" } });
    await put({ ...look, glassesStyle: "<b>", socks: 7 });
    expect((await call("/v1/me", { token: a.token })).body.avatar).toEqual({ style: "rider", color: "#33d17a", rider: look });
    expect((await call("/v1/me")).status).toBe(401);
    expect((await call("/v1/me", { token: "x".repeat(43) })).status).toBe(401);
  });

  it("Fahrten und Erfolge teilen, Feed (alle/gefolgt), Folgen, Mitglieder, Dashboard – ohne fremde Community-IDs", async () => {
    const anna = await joinAs("Anna"), ben = await joinAs("Ben"), cara = await joinAs("Cara");
    expect((await call("/v1/activities/ride-0001-anna", { method: "PUT", token: anna.token, body: JSON.stringify(activity({ distanceKm: 40, durationSec: 5400 })) })).status).toBe(200);
    await call("/v1/activities/ride-0001-ben", { method: "PUT", token: ben.token, body: JSON.stringify(activity({ startedAt: NOW - 7200_000, name: "Zwift · Watopia", kind: "import", app: "Zwift" })) });
    await call("/v1/activities/ride-0001-cara", { method: "PUT", token: cara.token, body: JSON.stringify(activity({ startedAt: weekStart(NOW) - 86_400_000, name: "Letzte Woche" })) });
    expect((await call("/v1/achievements/pr:all:1200:ride-0001-anna", { method: "PUT", token: anna.token, body: JSON.stringify({ at: NOW - 3600_000, kind: "pr", icon: "🏆", title: "Neuer Allzeit-Bestwert 20 min", detail: "260 W" }) })).body.added).toBe(true);
    expect((await call("/v1/achievements/pr:all:1200:ride-0001-anna", { method: "PUT", token: anna.token, body: JSON.stringify({ at: NOW - 3600_000, kind: "pr", icon: "🏆", title: "x" }) })).body.added).toBe(false);

    const all = (await call("/v1/feed?scope=all", { token: ben.token })).body.items as any[];
    expect(all.map((i) => i.type === "activity" ? i.activity.name : i.achievement.title)).toEqual(["Sweet Spot 2 × 20", "Neuer Allzeit-Bestwert 20 min", "Zwift · Watopia", "Letzte Woche"]);
    expect(JSON.stringify(all)).not.toMatch(/RA-|tokenHash|recoveryHash/); // keine Community-IDs, keine Geheimnisse anderer
    // Ben folgt Anna
    const members = (await call("/v1/members", { token: ben.token })).body.members as any[];
    const annaPub = members.find((x) => x.displayName === "Anna").publicId;
    expect(JSON.stringify(members)).not.toMatch(/RA-/);
    await call(`/v1/follow/${annaPub}`, { method: "PUT", token: ben.token });
    const fol = (await call("/v1/feed?scope=following", { token: ben.token })).body.items as any[];
    expect(fol.map((i) => i.author.displayName).sort()).toEqual(["Anna", "Anna", "Ben"]);
    expect((await call("/v1/members", { token: ben.token })).body.members.find((x: any) => x.displayName === "Anna").following).toBe(true);
    await call(`/v1/follow/${annaPub}`, { method: "DELETE", token: ben.token });
    expect(((await call("/v1/feed?scope=following", { token: ben.token })).body.items as any[]).map((i) => i.author.displayName)).toEqual(["Ben"]);

    const d = (await call("/v1/dashboard", { token: cara.token })).body;
    expect(d.activeMembers).toBe(2); // Cara fuhr letzte Woche
    expect(d.totals.km).toBeCloseTo(71.3, 1);
    expect(d.leaderboard.hours[0].author.displayName).toBe("Anna");
    expect(d.recentAchievements[0].achievement.title).toMatch(/20 min/);
  });

  it("Eingaben werden geprueft (Typen, Bereiche, Laengen, IDs)", async () => {
    const x = await joinAs("Prüfer");
    const put = (id: string, b: unknown) => call(`/v1/activities/${id}`, { method: "PUT", token: x.token, body: JSON.stringify(b) });
    expect((await put("ride-0002-xxxx", activity({ distanceKm: -5 }))).status).toBe(400);
    expect((await put("ride-0002-xxxx", activity({ avgPower: "viel" }))).status).toBe(400);
    expect((await put("ride-0002-xxxx", activity({ kind: "hack" }))).status).toBe(400);
    expect((await put("ride-0002-xxxx", activity({ name: "x".repeat(200) }))).status).toBe(400);
    expect((await put("ride-0002-xxxx", activity({ startedAt: NOW + 10 * 86_400_000 }))).status).toBe(400); // Zukunft
    expect((await put("..%2F..%2Fx", activity())).status).toBe(404);
    expect((await call("/v1/follow/unbekannt-123", { method: "PUT", token: x.token })).status).toBe(404);
    const big = await fetch(`${base}/v1/join`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ invite: "x", displayName: "y".repeat(70_000) }) });
    expect(big.status).toBe(413);
    // Steuerzeichen werden entfernt
    await put("ride-0003-xxxx", activity({ name: "Tour\u0000\u0007 am See" }));
    expect(((await call("/v1/feed", { token: x.token })).body.items as any[]).find((i) => i.activity?.clientId === "ride-0003-xxxx").activity.name).toBe("Tour am See");
  });

  it("Wiederherstellung auf neuem Rechner und Austritt loescht alles", async () => {
    const d = await joinAs("Dora");
    await call("/v1/activities/ride-0001-dora", { method: "PUT", token: d.token, body: JSON.stringify(activity()) });
    expect((await call("/v1/recover", { method: "POST", body: JSON.stringify({ communityId: d.communityId, recoveryCode: "AAAAA-AAAAA-AAAAA-AAAAA-AAAAA" }) })).status).toBe(403);
    const r = (await call("/v1/recover", { method: "POST", body: JSON.stringify({ communityId: d.communityId, recoveryCode: d.recoveryCode }) })).body;
    expect(r.communityId).toBe(d.communityId); // gleiche ID fuer immer
    expect((await call("/v1/me", { token: d.token })).status).toBe(401); // alter Zugang ungueltig
    expect((await call("/v1/me", { token: r.token })).status).toBe(200);
    expect((await call("/v1/recover", { method: "POST", body: JSON.stringify({ communityId: d.communityId, recoveryCode: d.recoveryCode }) })).status).toBe(403); // Code einmalig
    expect((await call("/v1/me", { method: "DELETE", token: r.token })).body.deleted).toBe(true);
    expect((await call("/v1/me", { token: r.token })).status).toBe(401);
    expect(JSON.stringify(store.data)).not.toContain(d.communityId);
  });

  it("Begrenzung der Anfragen und Sicherheits-Header", async () => {
    const s2 = await startCommunityServer({ store: new Store(null), port: 0, rateLimitPerMin: 3 });
    const u = `http://127.0.0.1:${s2.port}/v1/health`;
    const codes = [];
    for (let i = 0; i < 5; i++) codes.push((await fetch(u)).status);
    expect(codes).toEqual([200, 200, 200, 429, 429]);
    const h = await fetch(`${base}/v1/health`);
    expect(h.headers.get("x-content-type-options")).toBe("nosniff");
    expect(h.headers.get("access-control-allow-origin")).toBeNull();
    expect((await call("/v1/admin/invites", { method: "POST", body: "{}" })).status).toBe(403);
    await s2.close();
  });

  it("Rate-Limit lässt sich nicht mit wechselnden Authorization-Headern umgehen; Beitreten max. 10/min je IP", async () => {
    const s3 = await startCommunityServer({ store: new Store(null), port: 0, rateLimitPerMin: 1000 });
    const u = `http://127.0.0.1:${s3.port}`;
    const codes: number[] = [];
    for (let i = 0; i < 13; i++) {
      const r = await fetch(`${u}/v1/join`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer random${i}xxxxxxxxxxxxxxxxxxxxxx` }, body: JSON.stringify({ invite: `RIDE-WRONG${i}`, displayName: "X" }) });
      codes.push(r.status);
    }
    expect(codes.slice(0, 10).every((c) => c === 403)).toBe(true);
    expect(codes.slice(10)).toEqual([429, 429, 429]);
    // wechselnde, ungueltige Zugaenge auf anderen Routen: zaehlen auf die IP
    const s4 = await startCommunityServer({ store: new Store(null), port: 0, rateLimitPerMin: 5 });
    const st: number[] = [];
    for (let i = 0; i < 7; i++) st.push((await fetch(`http://127.0.0.1:${s4.port}/v1/me`, { headers: { Authorization: `Bearer random${i}yyyyyyyyyyyyyyyyyyyyyy` } })).status);
    expect(st).toEqual([401, 401, 401, 401, 401, 429, 429]);
    await s4.close();
    await s3.close();
  });

  it("hinter dem Proxy: gefaelschter erster X-Forwarded-For-Eintrag umgeht das Limit nicht", async () => {
    const s5 = await startCommunityServer({ store: new Store(null), port: 0, rateLimitPerMin: 1000, authLimitPerMin: 3, trustProxy: true });
    const st: number[] = [];
    for (let i = 0; i < 5; i++) {
      // Client schickt wechselnde Fantasie-IPs, der Proxy haengt die echte (203.0.113.7) hinten an
      const r = await fetch(`http://127.0.0.1:${s5.port}/v1/join`, { method: "POST", headers: { "Content-Type": "application/json", "X-Forwarded-For": `10.0.0.${i}, 203.0.113.7` }, body: JSON.stringify({ invite: "RIDE-NOPE", displayName: "X" }) });
      st.push(r.status);
    }
    expect(st).toEqual([403, 403, 403, 429, 429]);
    await s5.close();
  });
});
