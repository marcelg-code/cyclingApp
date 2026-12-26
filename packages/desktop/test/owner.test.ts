import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AesFileKeyProtector } from "../src/secrets";
import { startServer, type RunningServer } from "../src/server";
import { CommunityClient, ownerCircleBody, ownerInviteBody } from "../src/community";
import { Store } from "../../../server/src/store";
import { startCommunityServer } from "../../../server/src/app";
import type { StaticSource } from "../src/static";

/**
 * Verwaltung über den lokalen Dienst: Der Verwalter-Schlüssel bleibt verschlüsselt im Dienst (nie an die Seite),
 * jede Route braucht Session-Token + gleiche Herkunft, Eingaben werden im Dienst geprüft.
 */
const staticSource: StaticSource = { async get() { return null; } };
const ADMIN = "d".repeat(40);
const ALL = { feed: true, live: true, details: true, web: true };

describe("Verwaltung (Kreise, Einladungen) über den lokalen Dienst", () => {
  let srv: RunningServer, cs: Awaited<ReturnType<typeof startCommunityServer>>, store: Store, dir: string, base: string;
  const api = (path: string, init: RequestInit & { session?: string | null } = {}) => {
    const { session, ...rest } = init;
    return fetch(`${srv.origin}${path}`, { ...rest, headers: { ...(session === null ? {} : { "X-RideApp-Session": session ?? srv.token }), "Content-Type": "application/json", ...(rest.headers ?? {}) } });
  };
  const json = async (path: string, init: RequestInit & { session?: string | null } = {}) => { const r = await api(path, init); return { status: r.status, body: await r.json() as Record<string, any> }; };
  const admin = async (path: string) => (await (await fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json", "X-Admin-Token": ADMIN }, body: "{}" })).json()) as Record<string, any>;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "rideapp-owner-"));
    store = new Store(null);
    cs = await startCommunityServer({ store, adminToken: ADMIN, port: 0, rateLimitPerMin: 1000, authLimitPerMin: 1000 });
    base = `http://127.0.0.1:${cs.port}`;
    srv = await startServer({ port: 0, dataDir: dir, staticSource, protector: new AesFileKeyProtector(join(dir, "k.key")), community: new CommunityClient() });
    const r = await json("/api/community/join", { method: "POST", body: JSON.stringify({ url: base, invite: (await admin("/v1/admin/invites")).code, displayName: "Chef" }) });
    expect(r.status).toBe(200);
  });
  afterAll(async () => { await srv.close(); await cs.close(); await rm(dir, { recursive: true, force: true }); });

  it("Eingaben im Dienst: nur bekannte Felder, Grenzen, keine Steuerzeichen", () => {
    expect(ownerCircleBody({ name: " Freunde ", features: ALL, visibility: "all", extra: 1, suspended: true }, false)).toEqual({ name: "Freunde", features: ALL, visibility: "all" });
    expect(() => ownerCircleBody({ name: "x".repeat(31), features: ALL, visibility: "all" }, false)).toThrow();
    expect(() => ownerCircleBody({ name: "a\u0000b", features: ALL, visibility: "all" }, false)).toThrow();
    expect(() => ownerCircleBody({ name: "A", features: { ...ALL, web: "ja" }, visibility: "all" }, false)).toThrow();
    expect(() => ownerCircleBody({}, true)).toThrow();
    expect(ownerCircleBody({ suspended: true, foo: "bar" }, true)).toEqual({ suspended: true });
    expect(ownerInviteBody({ circleId: "abc", maxUses: 3, days: 14, note: " Anna ", code: "RIDE-XXXX" })).toEqual({ circleId: "abc", maxUses: 3, days: 14, note: "Anna" });
    expect(() => ownerInviteBody({ circleId: "abc", maxUses: 0 })).toThrow();
    expect(() => ownerInviteBody({ circleId: "abc", maxUses: 2.5 })).toThrow();
    expect(() => ownerInviteBody({ circleId: "abc", days: 31 })).toThrow();
    expect(() => ownerInviteBody({ circleId: "../x" })).toThrow();
  });

  it("ohne Verwalter-Schlüssel: alle Verwaltungsrouten gesperrt; Code-Format wird geprüft", async () => {
    expect((await json("/api/community/status")).body.owner).toBe(false);
    expect((await json("/api/community/owner/overview")).status).toBe(403);
    expect((await json("/api/community/owner/claim", { method: "POST", body: JSON.stringify({ code: "falsch" }) })).status).toBe(400);
    expect((await json("/api/community/owner/claim", { method: "POST", body: JSON.stringify({ code: "AAAAA-AAAAA-AAAAA-AAAAA-AAAAA" }) })).status).toBe(403);
  });

  it("Code einlösen: Schlüssel verschlüsselt im Dienst, nie in einer Antwort; danach Kreise, Einladungen, Mitglieder verwalten", async () => {
    const { code } = await admin("/v1/admin/owner-code");
    const r = await json("/api/community/owner/claim", { method: "POST", body: JSON.stringify({ code: code.toLowerCase() }) });
    expect(r.status).toBe(200);
    expect(r.body.owner).toBe(true);
    const key = (await readFile(join(dir, "community.owner.json"), "utf8"));
    const ownerHash = store.data.owner!.keyHash;
    expect(key).not.toContain(ownerHash);
    expect(JSON.stringify(r.body)).not.toMatch(/ownerKey|key/i);
    // Übersicht + Kreis + Einladung + Beitritt + Verschieben + Entfernen
    const ov = await json("/api/community/owner/overview");
    expect(ov.status).toBe(200);
    expect(JSON.stringify(ov.body)).not.toMatch(/ownerKey|keyHash|tokenHash/);
    const circle = await json("/api/community/owner/circles", { method: "POST", body: JSON.stringify({ name: "Freunde", features: { ...ALL, web: false }, visibility: "circle" }) });
    expect(circle.status).toBe(201);
    const inv = await json("/api/community/owner/invites", { method: "POST", body: JSON.stringify({ circleId: circle.body.id, maxUses: 1, days: 7, note: "Ben" }) });
    expect(inv.status).toBe(201);
    expect(inv.body.code).toMatch(/^RIDE-/);
    const ben = await (await fetch(`${base}/v1/join`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ invite: inv.body.code, displayName: "Ben" }) })).json() as { publicId: string; token: string };
    expect((await fetch(`${base}/v1/me`, { headers: { Authorization: `Bearer ${ben.token}` } }).then((x) => x.json()) as { features: Record<string, boolean> }).features.web).toBe(false);
    expect((await json(`/api/community/owner/circles/${circle.body.id}`, { method: "PATCH", body: JSON.stringify({ suspended: true }) })).body.suspended).toBe(true);
    expect((await json(`/api/community/owner/circles/${circle.body.id}`, { method: "PATCH", body: JSON.stringify({ suspended: false }) })).status).toBe(200);
    expect((await json(`/api/community/owner/members/${ben.publicId}`, { method: "PATCH", body: JSON.stringify({ circleId: "standard" }) })).status).toBe(200);
    expect((await json(`/api/community/owner/members/${ben.publicId}`, { method: "DELETE" })).body.removed).toBe(true);
    expect((await json(`/api/community/owner/invites/RIDE-ZZZZ-ZZZZ`, { method: "DELETE" })).body.revoked).toBe(false);
    expect((await json(`/api/community/owner/circles/${circle.body.id}`, { method: "DELETE", body: JSON.stringify({ confirm: "Freunde" }) })).body.removed).toBe(0);
    // ungültige Pfade/Eingaben werden im Dienst abgefangen
    expect((await json("/api/community/owner/members/..%2F..%2Fme", { method: "DELETE" })).status).toBe(400);
    expect((await json("/api/community/owner/invites/evil", { method: "DELETE" })).status).toBe(400);
    expect((await json("/api/community/owner/circles", { method: "POST", body: JSON.stringify({ name: "x" }) })).status).toBe(400);
  });

  it("Schutz des Dienstes: ohne Session-Token oder von fremder Herkunft nichts – auch nicht die Verwaltung", async () => {
    expect((await api("/api/community/owner/overview", { session: null })).status).toBe(401);
    expect((await api("/api/community/owner/overview", { session: "x".repeat(40) })).status).toBe(401);
    expect((await api("/api/community/owner/overview", { headers: { Origin: "https://evil.example" } })).status).toBe(403);
    expect((await api("/api/community/owner/invites", { method: "POST", headers: { "Sec-Fetch-Site": "cross-site" }, body: JSON.stringify({ circleId: "standard" }) })).status).toBe(403);
  });

  it("Verwalter-Wechsel auf dem Server → alter Schlüssel gilt nicht mehr; lokal vergessen; Austritt löscht den Schlüssel", async () => {
    // jemand anderes (per Server-Code) wird Verwalter → unser Schlüssel ist ungültig
    const other = await (await fetch(`${base}/v1/join`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ invite: (await admin("/v1/admin/invites")).code, displayName: "Neu" }) })).json() as { token: string };
    const { code } = await admin("/v1/admin/owner-code");
    await fetch(`${base}/v1/owner/claim`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${other.token}` }, body: JSON.stringify({ code }) });
    expect((await json("/api/community/owner/overview")).status).toBe(403);
    expect((await json("/api/community/owner/forget", { method: "POST", body: "{}" })).body.owner).toBe(false);
    const { code: c2 } = await admin("/v1/admin/owner-code");
    expect((await json("/api/community/owner/claim", { method: "POST", body: JSON.stringify({ code: c2 }) })).body.owner).toBe(true);
    expect((await json("/api/community/leave", { method: "POST", body: "{}" })).status).toBe(200);
    await expect(readFile(join(dir, "community.owner.json"), "utf8")).rejects.toThrow();
    expect(store.data.owner).toBeUndefined();
  });
});
