import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JOIN_REQUEST_TTL_MS, MAX_PENDING_REQUESTS, Store } from "../src/store";
import { startCommunityServer } from "../src/app";

/**
 * Beitritt ohne Code: Anfrage → Verwalter schaltet frei (Kreis wählen) → App holt den Zugang mit dem Schlüssel der Anfrage ab.
 * Sicherheit: Schlüssel nur als Hash, Zugang entsteht erst beim Abholen (einmal), Limits gegen Spam, nur mit Verwalter.
 */
const ADMIN = "d".repeat(40);
const HOUR = 3_600_000;
describe("Beitrittsanfragen", () => {
  let dir: string, base: string, close: () => Promise<void>, store: Store;
  let now = Date.UTC(2026, 11, 27, 12);
  type Res = { status: number; body: Record<string, any> };
  const call = async (path: string, init: RequestInit & { token?: string; key?: string; secret?: string; admin?: boolean; ip?: string } = {}): Promise<Res> => {
    const { token, key, secret, admin, ip, ...rest } = init;
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (key) headers["X-Owner-Key"] = key;
    if (secret) headers["X-Request-Secret"] = secret;
    if (admin) headers["X-Admin-Token"] = ADMIN;
    if (ip) headers["X-Forwarded-For"] = ip;
    const r = await fetch(`${base}${path}`, { ...rest, headers });
    let body: Record<string, any> = {};
    try { body = (await r.json()) as Record<string, any>; } catch { /* leer */ }
    return { status: r.status, body };
  };
  const post = (path: string, body: unknown, o: { token?: string; key?: string; admin?: boolean; ip?: string } = {}) => call(path, { method: "POST", body: JSON.stringify(body), ...o });
  let ipN = 0;
  const ask = (name: string, extra: Record<string, unknown> = {}, ip = `10.0.0.${++ipN}`) => post("/v1/join-requests", { displayName: name, ...extra }, { ip });
  const poll = (id: string, secret: string) => call(`/v1/join-requests/${id}`, { secret });
  const asOwner = { token: "", key: "" };
  let ownerPub = "";

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "rideapp-requests-"));
    store = new Store(join(dir, "community.json"));
    const s = await startCommunityServer({ store, adminToken: ADMIN, port: 0, now: () => now, rateLimitPerMin: 5000, authLimitPerMin: 1000, trustProxy: true });
    base = `http://127.0.0.1:${s.port}`; close = s.close;
    const inv = (await post("/v1/admin/invites", { maxUses: 1 }, { admin: true })).body.code;
    const o = (await post("/v1/join", { invite: inv, displayName: "Chef" })).body;
    ownerPub = o.publicId;
    // vor dem Verwalter: keine Anfragen möglich (niemand würde sie lesen)
    expect((await ask("Früh")).status).toBe(403);
    const code = (await post("/v1/admin/owner-code", {}, { admin: true })).body.code;
    const r = await post("/v1/owner/claim", { code }, { token: o.token });
    asOwner.token = o.token; asOwner.key = r.body.ownerKey;
  });
  afterAll(async () => { await close(); await rm(dir, { recursive: true, force: true }); });

  it("Anfrage → Verwalter sieht sie mit Prüfwort → freischalten → Zugang genau einmal abholbar", async () => {
    const r = await ask("Ben", { message: "Hi, Ben vom Radtreff", avatar: { emoji: "🐻", color: "#33d17a" } });
    expect(r.status).toBe(201);
    expect(r.body.id).toMatch(/^[A-Za-z0-9_-]{12}$/);
    expect(r.body.check).toMatch(/^[0-9A-Z]{3}-[0-9A-Z]{3}$/);
    expect(r.body.secret.length).toBeGreaterThanOrEqual(40);
    const { id, secret, check } = r.body;
    // wartet
    expect((await poll(id, secret)).body).toMatchObject({ status: "pending", check });
    // Verwalter sieht Name, Nachricht, Prüfwort – nie den Schlüssel
    const ov = (await call("/v1/owner/overview", asOwner)).body;
    expect(ov.requestsOpen).toBe(true);
    const q = ov.requests.find((x: { id: string }) => x.id === id);
    expect(q).toMatchObject({ displayName: "Ben", message: "Hi, Ben vom Radtreff", check });
    expect(JSON.stringify(ov)).not.toContain(secret);
    expect(JSON.stringify(ov)).not.toMatch(/secretHash/);
    // Mitglieder ohne Verwalter-Schlüssel kommen nicht an die Anfragen
    expect((await call("/v1/owner/overview", { token: asOwner.token })).status).toBe(403);
    // freischalten in einen Kreis
    const circle = (await post("/v1/owner/circles", { name: "Freunde", features: { feed: true, live: true, details: false, web: true }, visibility: "all" }, asOwner)).body;
    expect((await post(`/v1/owner/requests/${id}/approve`, { circleId: "gibtsnicht" }, asOwner)).status).toBe(409);
    expect((await post(`/v1/owner/requests/${id}/approve`, { circleId: circle.id }, asOwner)).status).toBe(200);
    expect((await post(`/v1/owner/requests/${id}/approve`, { circleId: circle.id }, asOwner)).status).toBe(404); // nur einmal
    // falscher Schlüssel → wie unbekannt
    expect((await poll(id, "x".repeat(43))).status).toBe(404);
    // abholen: Zugang + Wiederherstellungscode, im gewählten Kreis
    const got = await poll(id, secret);
    expect(got.body).toMatchObject({ status: "approved" });
    expect(got.body.token).toBeTruthy();
    expect(got.body.communityId).toMatch(/^RA-/);
    const me = await call("/v1/me", { token: got.body.token });
    expect(me.status).toBe(200);
    expect(me.body.displayName).toBe("Ben");
    expect(store.memberByPublic(got.body.publicId)!.circleId).toBe(circle.id);
    // zweites Abholen geht nicht (kein zweiter Zugang)
    expect((await poll(id, secret)).status).toBe(404);
    // Admin-Tag-Liste: Ben ist Mitglied, Verwalter bleibt Admin
    const ms = (await call("/v1/members", { token: got.body.token })).body.members as { publicId: string; admin: boolean }[];
    expect(ms.find((m) => m.publicId === ownerPub)!.admin).toBe(true);
    // nichts Geheimes auf der Platte
    await store.save();
    const file = await readFile(join(dir, "community.json"), "utf8");
    expect(file).not.toContain(secret);
    expect(file).not.toContain(got.body.token);
  });

  it("ablehnen, zurückziehen, Ablauf nach 7 Tagen", async () => {
    const a = (await ask("Carla")).body;
    expect((await post(`/v1/owner/requests/${a.id}/reject`, {}, asOwner)).status).toBe(200);
    expect((await poll(a.id, a.secret)).body).toEqual({ status: "rejected" });
    expect((await poll(a.id, a.secret)).status).toBe(404); // danach weg
    const b = (await ask("Dora")).body;
    expect((await call(`/v1/join-requests/${b.id}`, { method: "DELETE", secret: "y".repeat(43) })).status).toBe(404);
    expect((await call(`/v1/join-requests/${b.id}`, { method: "DELETE", secret: b.secret })).status).toBe(200);
    expect((await call("/v1/owner/overview", asOwner)).body.requests.map((x: { displayName: string }) => x.displayName)).not.toContain("Dora");
    const c = (await ask("Emil")).body;
    now += JOIN_REQUEST_TTL_MS + 1000;
    expect((await poll(c.id, c.secret)).status).toBe(404);
    expect((await call("/v1/owner/overview", asOwner)).body.requests).toEqual([]);
  });

  it("Eingaben geprüft, Limits je IP und insgesamt, Verwalter kann Anfragen abschalten", async () => {
    expect((await ask("")).status).toBe(400);
    expect((await ask("x".repeat(41))).status).toBe(400);
    expect((await ask("Fritz", { message: "m".repeat(141) })).status).toBe(400);
    // Steuerzeichen werden entfernt
    const clean = (await ask("Gina\u0000\u0007", { message: "Hallo\u001b[31m" })).body;
    const q = (await call("/v1/owner/overview", asOwner)).body.requests.find((x: { id: string }) => x.id === clean.id);
    expect(q.displayName).toBe("Gina");
    expect(q.message).toBe("Hallo[31m");
    await call(`/v1/join-requests/${clean.id}`, { method: "DELETE", secret: clean.secret });
    // je IP höchstens 3 pro Stunde
    for (let i = 0; i < 3; i++) expect((await ask(`Same${i}`, {}, "10.9.9.9")).status).toBe(201);
    expect((await ask("Same4", {}, "10.9.9.9")).status).toBe(429);
    now += HOUR;
    expect((await ask("Same5", {}, "10.9.9.9")).status).toBe(201);
    // insgesamt höchstens MAX_PENDING_REQUESTS offen
    const open = (await call("/v1/owner/overview", asOwner)).body.requests.length;
    for (let i = open; i < MAX_PENDING_REQUESTS; i++) expect((await ask(`Viele${i}`)).status).toBe(201);
    expect((await ask("Zuviel")).status).toBe(409);
    // Ungültige IDs/Schlüssel
    expect((await poll("abc", "z".repeat(43))).status).toBe(404);
    expect((await poll("abc$def!ghij", "z".repeat(43))).status).toBe(401); // passt auf keine Route ohne Zugang
    expect((await call("/v1/join-requests/abcdefghijkl")).status).toBe(404);
    // abschalten → neue Anfragen abgelehnt; wieder an
    expect((await call("/v1/owner/settings", { method: "PATCH", body: JSON.stringify({ requestsOpen: "nein" }), ...asOwner })).status).toBe(400);
    expect((await call("/v1/owner/settings", { method: "PATCH", body: JSON.stringify({ requestsOpen: false }), ...asOwner })).status).toBe(200);
    now += JOIN_REQUEST_TTL_MS + 1000; // alte Anfragen verfallen
    expect((await ask("Zu")).status).toBe(403);
    expect((await call("/v1/owner/overview", asOwner)).body.requestsOpen).toBe(false);
    expect((await call("/v1/owner/settings", { method: "PATCH", body: JSON.stringify({ requestsOpen: true }), ...asOwner })).status).toBe(200);
    expect((await ask("Auf")).status).toBe(201);
    // Nicht-Verwalter dürfen nicht freischalten
    expect((await post("/v1/owner/requests/abcdefghijkl/approve", { circleId: "standard" }, { token: asOwner.token })).status).toBe(403);
  });

  it("freigeschaltet, Kreis danach aufgelöst → abgelehnt statt Zugang", async () => {
    const circle = (await post("/v1/owner/circles", { name: "Kurz", features: { feed: true, live: false, details: false, web: false }, visibility: "circle" }, asOwner)).body;
    const a = (await ask("Hanna")).body;
    expect((await post(`/v1/owner/requests/${a.id}/approve`, { circleId: circle.id }, asOwner)).status).toBe(200);
    expect((await call(`/v1/owner/circles/${circle.id}`, { method: "DELETE", body: JSON.stringify({ confirm: "Kurz" }), ...asOwner })).status).toBe(200);
    expect((await poll(a.id, a.secret)).body).toEqual({ status: "rejected" });
    expect(Object.values(store.data.members).some((m) => m.displayName === "Hanna")).toBe(false);
  });
});
