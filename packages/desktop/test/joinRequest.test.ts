import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AesFileKeyProtector } from "../src/secrets";
import { startServer, type RunningServer } from "../src/server";
import { CommunityClient, filterLive, DEFAULT_COMMUNITY_PREFS } from "../src/community";
import { Store } from "../../../server/src/store";
import { startCommunityServer } from "../../../server/src/app";
import type { StaticSource } from "../src/static";

/**
 * Beitritt ohne Code über den lokalen Dienst: Der Schlüssel der Anfrage bleibt verschlüsselt im Dienst, die Seite sieht nur das
 * Prüfwort. Nach der Freischaltung holt der Dienst den Zugang ab (Token nie an die Seite). Verwalter-Routen prüfen Eingaben.
 */
const staticSource: StaticSource = { async get() { return null; } };
const ADMIN = "e".repeat(40);

describe("Beitrittsanfrage über den lokalen Dienst", () => {
  let owner: RunningServer, guest: RunningServer, cs: Awaited<ReturnType<typeof startCommunityServer>>, dirO: string, dirG: string, base: string;
  const req = (srv: RunningServer) => async (path: string, init: RequestInit & { session?: string | null; origin?: string } = {}) => {
    const { session, origin, ...rest } = init;
    const r = await fetch(`${srv.origin}${path}`, { ...rest, headers: { ...(session === null ? {} : { "X-RideApp-Session": session ?? srv.token }), ...(origin ? { Origin: origin } : {}), "Content-Type": "application/json", ...(rest.headers ?? {}) } });
    const text = await r.text();
    return { status: r.status, body: (text ? JSON.parse(text) : {}) as Record<string, any>, text };
  };
  let O: ReturnType<typeof req>, G: ReturnType<typeof req>;
  const admin = async (path: string) => (await (await fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json", "X-Admin-Token": ADMIN }, body: "{}" })).json()) as Record<string, any>;

  beforeAll(async () => {
    dirO = await mkdtemp(join(tmpdir(), "rideapp-req-o-"));
    dirG = await mkdtemp(join(tmpdir(), "rideapp-req-g-"));
    cs = await startCommunityServer({ store: new Store(null), adminToken: ADMIN, port: 0, rateLimitPerMin: 1000, authLimitPerMin: 1000 });
    base = `http://127.0.0.1:${cs.port}`;
    owner = await startServer({ port: 0, dataDir: dirO, staticSource, protector: new AesFileKeyProtector(join(dirO, "k.key")), community: new CommunityClient() });
    guest = await startServer({ port: 0, dataDir: dirG, staticSource, protector: new AesFileKeyProtector(join(dirG, "k.key")), community: new CommunityClient() });
    O = req(owner); G = req(guest);
    expect((await O("/api/community/join", { method: "POST", body: JSON.stringify({ url: base, invite: (await admin("/v1/admin/invites")).code, displayName: "Chef" }) })).status).toBe(200);
    expect((await O("/api/community/owner/claim", { method: "POST", body: JSON.stringify({ code: (await admin("/v1/admin/owner-code")).code }) })).status).toBe(200);
  });
  afterAll(async () => { await owner.close(); await guest.close(); await cs.close(); await rm(dirO, { recursive: true, force: true }); await rm(dirG, { recursive: true, force: true }); });

  it("nur mit Session-Token und gleicher Herkunft; Eingaben geprüft", async () => {
    expect((await G("/api/community/request", { method: "POST", body: "{}", session: null })).status).toBe(401);
    expect((await G("/api/community/request", { method: "POST", body: JSON.stringify({ url: base, displayName: "Ben" }), origin: "https://evil.example" })).status).toBe(403);
    expect((await G("/api/community/request", { method: "POST", body: JSON.stringify({ url: "http://example.com", displayName: "Ben" }) })).status).toBe(400); // nur https
    expect((await G("/api/community/request", { method: "POST", body: JSON.stringify({ url: base, displayName: "" }) })).status).toBe(400);
    expect((await G("/api/community/request", { method: "POST", body: JSON.stringify({ url: base, displayName: "Ben", message: "x".repeat(141) }) })).status).toBe(400);
    expect((await G("/api/community/request", { method: "POST", body: JSON.stringify({ url: base, displayName: "Ben", message: 5 }) })).status).toBe(400);
    expect((await G("/api/community/request")).body).toEqual({ status: "none" });
  });

  it("Anfrage → Prüfwort → Verwalter schaltet frei → Dienst holt den Zugang ab (Token nie an die Seite)", async () => {
    const r = await G("/api/community/request", { method: "POST", body: JSON.stringify({ url: base, displayName: "Ben", message: "Ben vom Radtreff\u0007", avatar: { emoji: "🐻", color: "#33d17a" } }) });
    expect(r.status).toBe(200);
    expect(r.body.joined).toBe(false);
    expect(r.body.request).toMatchObject({ url: base, displayName: "Ben" });
    const check = r.body.request.check as string;
    expect(check).toMatch(/^[0-9A-Z]{3}-[0-9A-Z]{3}$/);
    expect(r.text).not.toMatch(/secret|"id"/i);
    // zweite Anfrage gleichzeitig: nein
    expect((await G("/api/community/request", { method: "POST", body: JSON.stringify({ url: base, displayName: "Ben" }) })).status).toBe(409);
    expect((await G("/api/community/request")).body).toMatchObject({ status: "pending", check });
    // Schlüssel liegt nur verschlüsselt auf der Platte
    const files = await readdir(dirG);
    expect(files).toContain("community.request.json");
    const raw = await readFile(join(dirG, "community.request.json"), "utf8");
    expect(raw).not.toContain(check);
    expect(raw).not.toContain(base);

    // Verwalter sieht die Anfrage mit demselben Prüfwort, Steuerzeichen entfernt
    const ov = (await O("/api/community/owner/overview")).body;
    const q = ov.requests.find((x: { check: string }) => x.check === check);
    expect(q).toMatchObject({ displayName: "Ben", message: "Ben vom Radtreff" });
    // Eingaben der Verwalter-Routen
    expect((await O("/api/community/owner/requests/..%2F..%2Fx/approve", { method: "POST", body: JSON.stringify({ circleId: "standard" }) })).status).toBe(400);
    expect((await O(`/api/community/owner/requests/${q.id}/approve`, { method: "POST", body: JSON.stringify({ circleId: "../x" }) })).status).toBe(400);
    expect((await O("/api/community/owner/settings", { method: "PATCH", body: JSON.stringify({ requestsOpen: "ja" }) })).status).toBe(400);
    // Gast ist kein Verwalter
    expect((await G(`/api/community/owner/requests/${q.id}/approve`, { method: "POST", body: JSON.stringify({ circleId: "standard" }) })).status).toBe(409);
    expect((await O(`/api/community/owner/requests/${q.id}/approve`, { method: "POST", body: JSON.stringify({ circleId: "standard" }) })).status).toBe(200);

    const done = await G("/api/community/request");
    expect(done.body).toMatchObject({ status: "approved", joined: true, request: null });
    expect(done.body.recoveryCode).toMatch(/^[0-9A-Z]{5}(-[0-9A-Z]{5}){4}$/);
    expect(done.text).not.toMatch(/"token"/);
    // jetzt Mitglied: Mitgliederliste mit Admin-Tag beim Verwalter
    const ms = (await G("/api/community/members")).body.members as { displayName: string; admin?: boolean }[];
    expect(ms.find((m) => m.displayName === "Chef")!.admin).toBe(true);
    expect(ms.find((m) => m.displayName === "Ben")!.admin).toBe(false);
    expect((await G("/api/community/request")).body).toEqual({ status: "none" });
  });

  it("abgelehnt bzw. zurückgezogen: lokal vergessen; Verwalter kann Anfragen abschalten", async () => {
    expect((await G("/api/community/leave", { method: "POST", body: "{}" })).status).toBe(200);
    const r = await G("/api/community/request", { method: "POST", body: JSON.stringify({ url: base, displayName: "Ben2" }) });
    const ov = (await O("/api/community/owner/overview")).body;
    const q = ov.requests.find((x: { check: string }) => x.check === r.body.request.check);
    expect((await O(`/api/community/owner/requests/${q.id}/reject`, { method: "POST", body: "{}" })).status).toBe(200);
    expect((await G("/api/community/request")).body).toEqual({ status: "rejected" });
    expect((await G("/api/community/status")).body.request).toBeNull();
    // zurückziehen
    await G("/api/community/request", { method: "POST", body: JSON.stringify({ url: base, displayName: "Ben3" }) });
    expect((await G("/api/community/request", { method: "DELETE" })).body.request).toBeNull();
    expect((await O("/api/community/owner/overview")).body.requests).toEqual([]);
    // Anfragen aus → Fehlermeldung des Servers kommt an
    expect((await O("/api/community/owner/settings", { method: "PATCH", body: JSON.stringify({ requestsOpen: false }) })).body).toEqual({ requestsOpen: false });
    const closed = await G("/api/community/request", { method: "POST", body: JSON.stringify({ url: base, displayName: "Ben4" }) });
    expect(closed.status).toBe(403);
    expect(closed.body.error).toMatch(/keine Anfragen/);
    expect((await G("/api/community/status")).body.request).toBeNull();
    await O("/api/community/owner/settings", { method: "PATCH", body: JSON.stringify({ requestsOpen: true }) });
  });

  it("Gemeinsam fahren: Strecke nur als Kennung einer eingebauten Strecke", () => {
    const p = { ...DEFAULT_COMMUNITY_PREFS, shareLive: true };
    const ok = filterLive({ km: 1, kmh: 30, sec: 60, mode: "free", paused: false, route: "duenenwellen", lat: 48.1, lng: 8.4 }, p);
    expect(ok).toEqual({ km: 1, kmh: 30, sec: 60, mode: "free", paused: false, route: "duenenwellen" });
    for (const route of ["../x", "Dünen", "a".repeat(41), 5]) expect(() => filterLive({ km: 1, kmh: 30, sec: 60, mode: "free", paused: false, route }, p)).toThrow();
  });
});
