import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MAX_CIRCLES, OWNER_CLAIM_MAX_TRIES, OWNER_CLAIM_TTL_MS, STANDARD_CIRCLE, Store, normalizeInvite, type Member } from "../src/store";
import { startCommunityServer } from "../src/app";
import { buildWebAssets } from "../scripts/web.mjs";

/**
 * Kreise und Verwalter: Nur der Verwalter (Mitglieds-Zugang + Verwalter-Schluessel) verwaltet Einladungen, Kreise und Mitglieder.
 * Kreise steuern Sichtbarkeit und Freischaltungen – ueberall (Feed, Mitglieder, Dashboard, Folgen, Live, Details, Handy).
 */
const ADMIN = "c".repeat(40);
const DAY = 86_400_000;
const ALL = { feed: true, live: true, details: true, web: true };
const activity = (t: number, o: Record<string, unknown> = {}) => ({
  startedAt: t - 3600_000, name: "Sweet Spot", category: "sweetspot", kind: "indoor",
  durationSec: 3600, distanceKm: 31, gainM: 120, avgPower: 202, np: 220, tss: 72, drops: 1234, ...o,
});
const live = { mode: "free", sec: 600, km: 5, kmh: 30, watts: 200, paused: false };

describe("Kreise und Verwalter", () => {
  let dir: string, base: string, close: () => Promise<void>, store: Store;
  let now = Date.UTC(2026, 11, 22, 12);
  type Res = { status: number; body: Record<string, any>; text: string; headers: Headers };
  const call = async (path: string, init: RequestInit & { token?: string; key?: string; cookie?: string; admin?: boolean } = {}): Promise<Res> => {
    const { token, key, cookie, admin, ...rest } = init;
    const headers: Record<string, string> = { "Content-Type": "application/json", ...(rest.headers as Record<string, string> ?? {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (key) headers["X-Owner-Key"] = key;
    if (cookie) headers.Cookie = cookie;
    if (admin) headers["X-Admin-Token"] = ADMIN;
    if ((rest.method ?? "GET") !== "GET") headers.Origin = base;
    const r = await fetch(`${base}${path}`, { ...rest, headers });
    const text = await r.text();
    let body: Record<string, any> = {};
    try { body = JSON.parse(text); } catch { /* kein JSON */ }
    return { status: r.status, body, text, headers: r.headers };
  };
  const post = (path: string, body: unknown, o: { token?: string; key?: string; admin?: boolean } = {}) => call(path, { method: "POST", body: JSON.stringify(body), ...o });
  const patch = (path: string, body: unknown, o: { token?: string; key?: string } = {}) => call(path, { method: "PATCH", body: JSON.stringify(body), ...o });
  const del = (path: string, body: unknown, o: { token?: string; key?: string } = {}) => call(path, { method: "DELETE", body: JSON.stringify(body), ...o });
  const joinWith = async (invite: string, name: string) => (await post("/v1/join", { invite, displayName: name })).body as { token: string; communityId: string; publicId: string; recoveryCode: string };
  const adminInvite = async () => (await post("/v1/admin/invites", { maxUses: 1 }, { admin: true })).body.code as string;
  const names = (r: Res, field = "members") => (r.body[field] as { displayName: string }[]).map((x) => x.displayName).sort();
  const login = async (token: string) => {
    const { code } = (await post("/v1/web/pair", {}, { token })).body as { code: string };
    const r = await post("/web/api/login", { code });
    return { status: r.status, cookie: r.status === 200 ? /^([^;]+)/.exec(r.headers.get("set-cookie")!)![1]! : "" };
  };

  let owner: { token: string; publicId: string; communityId: string; recoveryCode: string }, ownerKey = "";
  const asOwner = { token: "", key: "" };

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "rideapp-circles-"));
    store = new Store(join(dir, "community.json"));
    const s = await startCommunityServer({ store, adminToken: ADMIN, port: 0, now: () => now, rateLimitPerMin: 5000, authLimitPerMin: 1000, web: await buildWebAssets() });
    base = `http://127.0.0.1:${s.port}`; close = s.close;
    owner = await joinWith(await adminInvite(), "Chef");
  });
  afterAll(async () => { await close(); await rm(dir, { recursive: true, force: true }); });

  it("Verwalter werden: Einmal-Code nur mit Admin-Schlüssel, nur angemeldet einlösbar, Fehlversuche begrenzt, läuft ab", async () => {
    expect((await post("/v1/admin/owner-code", {})).status).toBe(403);
    expect((await post("/v1/admin/owner-code", {}, { token: owner.token })).status).toBe(403);
    let code = (await post("/v1/admin/owner-code", {}, { admin: true })).body.code as string;
    expect(code).toMatch(/^[0-9A-Z]{5}(-[0-9A-Z]{5}){4}$/);
    // ohne Anmeldung kein Einlösen
    expect((await post("/v1/owner/claim", { code })).status).toBe(401);
    // Fehlversuche: nach OWNER_CLAIM_MAX_TRIES ist der Code weg – auch der richtige gilt dann nicht mehr
    for (let i = 0; i < OWNER_CLAIM_MAX_TRIES; i++) expect((await post("/v1/owner/claim", { code: "AAAAA-AAAAA-AAAAA-AAAAA-AAAAA" }, { token: owner.token })).status).toBe(403);
    expect((await post("/v1/owner/claim", { code }, { token: owner.token })).status).toBe(403);
    // Ablauf
    code = (await post("/v1/admin/owner-code", {}, { admin: true })).body.code;
    now += OWNER_CLAIM_TTL_MS + 1;
    expect((await post("/v1/owner/claim", { code }, { token: owner.token })).status).toBe(403);
    // richtig: Schlüssel nur einmal im Klartext, der Code ist danach verbraucht
    code = (await post("/v1/admin/owner-code", {}, { admin: true })).body.code;
    const r = await post("/v1/owner/claim", { code: code.toLowerCase() }, { token: owner.token });
    expect(r.status).toBe(200);
    ownerKey = r.body.ownerKey; asOwner.token = owner.token; asOwner.key = ownerKey;
    expect(ownerKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect((await post("/v1/owner/claim", { code }, { token: owner.token })).status).toBe(403);
    const me = (await call("/v1/me", { token: owner.token })).body;
    expect(me).toMatchObject({ role: "owner", active: true, features: ALL });
    const file = await readFile(join(dir, "community.json"), "utf8");
    expect(file).not.toContain(ownerKey);
    expect(file).not.toContain(code);
  });

  it("Verwaltung nur mit Rolle UND Schlüssel – nicht für andere Mitglieder, nicht mit falschem Schlüssel, nie per Handy-Cookie", async () => {
    const other = await joinWith(await adminInvite(), "Neugierig");
    expect((await call("/v1/owner/overview", { token: owner.token })).status).toBe(403); // ohne Schlüssel
    expect((await call("/v1/owner/overview", { token: owner.token, key: "x".repeat(43) })).status).toBe(403);
    expect((await call("/v1/owner/overview", { token: other.token, key: ownerKey })).status).toBe(403); // Schlüssel ohne Rolle
    expect((await call("/v1/owner/overview", { key: ownerKey })).status).toBe(401); // ohne Mitglieds-Zugang
    const { cookie } = await login(owner.token);
    expect((await call("/v1/owner/overview", { cookie, key: ownerKey })).status).toBe(401);
    expect((await call("/web/api/owner/overview", { cookie })).status).toBe(404);
    // anderes Mitglied kann sich nicht selbst zum Verwalter machen (kein Code) und keine Codes über den Admin-Weg erzeugen
    expect((await post("/v1/owner/claim", { code: "AAAAA-AAAAA-AAAAA-AAAAA-AAAAA" }, { token: other.token })).status).toBe(403);
    expect((await post("/v1/admin/owner-code", {}, { token: other.token })).status).toBe(403);
    const ov = await call("/v1/owner/overview", asOwner);
    expect(ov.status).toBe(200);
    expect(ov.body.circles.map((c: { id: string }) => c.id)).toEqual([STANDARD_CIRCLE]);
    expect(names(ov)).toEqual(["Chef", "Neugierig"]);
    expect(ov.body.members.find((x: { displayName: string }) => x.displayName === "Chef").isOwner).toBe(true);
    // keine Community-IDs in der Übersicht
    expect(ov.text).not.toContain(other.communityId);
    await call("/v1/me", { method: "DELETE", token: other.token });
  });

  it("Kreise anlegen, ändern, prüfen; Einladungen je Kreis mit Ablauf, Plätzen, Widerruf", async () => {
    expect((await post("/v1/owner/circles", { name: "X", features: { feed: true } }, asOwner)).status).toBe(400);
    expect((await post("/v1/owner/circles", { name: "", features: ALL }, asOwner)).status).toBe(400);
    expect((await post("/v1/owner/circles", { name: "X", features: ALL, visibility: "geheim" }, asOwner)).status).toBe(400);
    const inner = (await post("/v1/owner/circles", { name: "Engster Kreis", features: ALL, visibility: "all" }, asOwner)).body;
    expect(inner).toMatchObject({ name: "Engster Kreis", features: ALL, visibility: "all", suspended: false, members: 0 });
    const inv = await post("/v1/owner/invites", { circleId: inner.id, maxUses: 2, days: 3, note: "Anna & Ben" }, asOwner);
    expect(inv.status).toBe(201);
    expect(inv.body.code).toMatch(/^RIDE-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    expect(inv.body.expiresAt).toBe(now + 3 * DAY);
    expect((await post("/v1/owner/invites", { circleId: inner.id, maxUses: 21 }, asOwner)).status).toBe(400);
    expect((await post("/v1/owner/invites", { circleId: inner.id, days: 31 }, asOwner)).status).toBe(400);
    expect((await post("/v1/owner/invites", { circleId: "gibtsnicht" }, asOwner)).status).toBe(404);
    // Eingabe tolerant (klein, Leerzeichen); zwei Plätze, dann voll
    const a = await joinWith(` ${inv.body.code.toLowerCase()} `, "Anna");
    expect(a.token).toBeTruthy();
    await joinWith(inv.body.code, "Ben");
    expect((await post("/v1/join", { invite: inv.body.code, displayName: "Dritter" })).status).toBe(403);
    // Ablauf: der Code verfällt – wer damit beigetreten ist, bleibt Mitglied (Zugang unbegrenzt bis auf Widerruf)
    const short = (await post("/v1/owner/invites", { circleId: inner.id, days: 1 }, asOwner)).body.code;
    const early = await joinWith(short, "Rechtzeitig");
    now += DAY + 1;
    expect((await post("/v1/join", { invite: short, displayName: "Zu spät" })).status).toBe(403);
    now += 3 * 365 * DAY; // drei Jahre ohne Nutzung
    expect((await call("/v1/me", { token: early.token })).status).toBe(200);
    expect((await call("/v1/me", { token: a.token })).status).toBe(200);
    // erst Entfernen durch den Verwalter beendet den Zugang
    expect((await call(`/v1/owner/members/${early.publicId}`, { method: "DELETE", ...asOwner })).body.removed).toBe(true);
    expect((await call("/v1/me", { token: early.token })).status).toBe(401);
    // Widerruf
    const rev = (await post("/v1/owner/invites", { circleId: inner.id }, asOwner)).body.code;
    expect((await call(`/v1/owner/invites/${rev}`, { method: "DELETE", ...asOwner })).body.revoked).toBe(true);
    expect((await post("/v1/join", { invite: rev, displayName: "Widerrufen" })).status).toBe(403);
    const ov = (await call("/v1/owner/overview", asOwner)).body;
    expect(ov.invites.map((i: { code: string }) => i.code)).not.toContain(rev);
    expect(ov.circles.find((c: { id: string }) => c.id === inner.id).members).toBe(2);
    // Grenze: höchstens MAX_CIRCLES Kreise
    for (let i = ov.circles.length; i < MAX_CIRCLES; i++) expect((await post("/v1/owner/circles", { name: `K${i}`, features: ALL }, asOwner)).status).toBe(201);
    expect((await post("/v1/owner/circles", { name: "zu viel", features: ALL }, asOwner)).status).toBe(409);
    for (const c of (await call("/v1/owner/overview", asOwner)).body.circles as { id: string; name: string }[]) {
      if (/^K\d/.test(c.name)) expect((await del(`/v1/owner/circles/${c.id}`, { confirm: c.name }, asOwner)).status).toBe(200);
    }
  });

  it("Sichtbarkeit: Kreis „nur eigener Kreis“ ist abgeschottet – Feed, Mitglieder, Dashboard, Folgen; Verwalter sieht alle; keine Kreisnamen für Mitglieder", async () => {
    const ov = (await call("/v1/owner/overview", asOwner)).body;
    const inner = ov.circles.find((c: { name: string }) => c.name === "Engster Kreis");
    const far = (await post("/v1/owner/circles", { name: "Bekannte weit weg", features: { feed: true, live: false, details: false, web: false }, visibility: "circle" }, asOwner)).body;
    const code = (await post("/v1/owner/invites", { circleId: far.id, maxUses: 2 }, asOwner)).body.code;
    const x = await joinWith(code, "Xaver"), y = await joinWith(code, "Yara");
    const anna = (await call("/v1/owner/overview", asOwner)).body.members.find((m: { displayName: string }) => m.displayName === "Anna");
    // Inga: weiteres Mitglied im Engsten Kreis (für die Abfragen mit eigenem Zugang)
    const c2 = (await post("/v1/owner/invites", { circleId: inner.id }, asOwner)).body.code;
    const ina = await joinWith(c2, "Inga");
    expect(store.memberByPublic(anna.publicId)!.circleId).toBe(inner.id);
    // Teilen
    for (const [i, t] of [x.token, y.token, ina.token, owner.token].entries()) expect((await call(`/v1/activities/act-share-${i}`, { method: "PUT", token: t, body: JSON.stringify(activity(now)) })).status).toBe(200);
    // Bekannte sehen nur sich und den Verwalter
    expect(names(await call("/v1/members", { token: x.token }))).toEqual(["Chef", "Xaver", "Yara"]);
    const fx = (await call("/v1/feed", { token: x.token })).body.items as { author: { displayName: string } }[];
    expect([...new Set(fx.map((i) => i.author.displayName))].sort()).toEqual(["Chef", "Xaver", "Yara"]);
    // der Engste Kreis sieht die Bekannten nicht
    const mi = names(await call("/v1/members", { token: ina.token }));
    expect(mi).toContain("Anna"); expect(mi).toContain("Chef"); expect(mi).not.toContain("Xaver");
    const di = (await call("/v1/dashboard", { token: ina.token })).body;
    expect(JSON.stringify(di)).not.toContain("Xaver");
    // Folgen über Kreisgrenzen: wie nicht vorhanden
    expect((await call(`/v1/follow/${x.publicId}`, { method: "PUT", token: ina.token })).status).toBe(404);
    expect((await call(`/v1/follow/${ina.publicId}`, { method: "PUT", token: x.token })).status).toBe(404);
    // Verwalter sieht alle
    const mo = names(await call("/v1/members", { token: owner.token }));
    for (const n of ["Anna", "Inga", "Xaver", "Yara"]) expect(mo).toContain(n);
    // Admin-Tag: genau der Verwalter, für alle Mitglieder sichtbar
    for (const t of [x.token, ina.token, owner.token]) {
      const ms = (await call("/v1/members", { token: t })).body.members as { displayName: string; admin: boolean }[];
      expect(ms.filter((m) => m.admin).map((m) => m.displayName)).toEqual(["Chef"]);
    }
    // Mitglieder erfahren nichts über Kreise
    for (const r of [await call("/v1/me", { token: x.token }), await call("/v1/members", { token: x.token }), await call("/v1/feed", { token: x.token }), await call("/v1/dashboard", { token: x.token })]) {
      expect(r.text).not.toContain("Bekannte weit weg"); expect(r.text).not.toContain("Engster Kreis"); expect(r.text).not.toContain(far.id);
    }
    expect((await call("/v1/me", { token: x.token })).body).toMatchObject({ role: "member", active: true, features: { feed: true, live: false, details: false, web: false } });
    // Verschieben wirkt sofort: Xaver in den Engsten Kreis → sieht Inga, Folgen geht
    expect((await patch(`/v1/owner/members/${x.publicId}`, { circleId: inner.id }, asOwner)).status).toBe(200);
    expect(names(await call("/v1/members", { token: x.token }))).toContain("Inga");
    expect((await call(`/v1/follow/${ina.publicId}`, { method: "PUT", token: x.token })).status).toBe(200);
    // zurück: Verbindung zählt nicht mehr (auch wenn das Folgen gespeichert ist)
    await call(`/v1/follow/${x.publicId}`, { method: "PUT", token: ina.token });
    expect(store.connected(store.memberByPublic(ina.publicId)!).has(x.communityId)).toBe(true);
    await patch(`/v1/owner/members/${x.publicId}`, { circleId: far.id }, asOwner);
    expect(store.connected(store.memberByPublic(ina.publicId)!).has(x.communityId)).toBe(false);
    expect((await call("/v1/me", { token: ina.token })).body.following).not.toContain(x.publicId);
  });

  it("Freischaltungen: Gemeinsam fahren, Handy-Ansicht und Fahrt-Details je Kreis", async () => {
    const ov = (await call("/v1/owner/overview", asOwner)).body;
    const far = ov.circles.find((c: { name: string }) => c.name === "Bekannte weit weg");
    // Testkandidatin im Kreis ohne Live/Handy
    const code = (await post("/v1/owner/invites", { circleId: far.id }, asOwner)).body.code;
    const z = await joinWith(code, "Zoe");
    expect((await call("/v1/live", { method: "PUT", token: z.token, body: JSON.stringify(live) })).status).toBe(403);
    expect((await post("/v1/web/pair", {}, { token: z.token })).status).toBe(403);
    // Freischalten → geht; Handy koppeln; wieder sperren → Cookie gilt nicht mehr
    expect((await patch(`/v1/owner/circles/${far.id}`, { features: { feed: true, live: true, details: false, web: true } }, asOwner)).status).toBe(200);
    expect((await call("/v1/live", { method: "PUT", token: z.token, body: JSON.stringify(live) })).status).toBe(200);
    const { status, cookie } = await login(z.token);
    expect(status).toBe(200);
    expect((await call("/web/api/me", { cookie })).status).toBe(200);
    await patch(`/v1/owner/circles/${far.id}`, { features: { feed: true, live: false, details: false, web: false } }, asOwner);
    expect((await call("/web/api/me", { cookie })).status).toBe(403);
    expect((await call("/web/api/feed", { cookie })).status).toBe(403);
    // Live: nach dem Sperren sofort von der Tafel; GET zeigt nichts
    expect((await call("/v1/live", { token: z.token })).body).toMatchObject({ sharing: false, riders: [] });
    // Fahrt-Details: Kreis ohne Details → auch verbunden nicht sichtbar (Store-Regel)
    const zm = store.memberByPublic(z.publicId)!, om = store.memberByPublic(owner.publicId)!;
    store.follow(zm, om, true); store.follow(om, zm, true);
    store.data.activities[zm.communityId] = [{ ...activity(now), clientId: "ride-zoe-1", sharedAt: now } as never];
    expect(store.connected(om).has(zm.communityId)).toBe(true);
    expect(store.canSeeDetail(om, zm, "ride-zoe-1")).toBe(false);
    // Feed zeigt den Details-Link nur, wenn das Oeffnen auch erlaubt ist (gleiche Regel)
    store.data.details[zm.communityId] = [{ clientId: "ride-zoe-1" } as never];
    await patch(`/v1/owner/circles/${far.id}`, { features: { feed: true, live: false, details: false, web: false } }, asOwner);
    const zoeItem = () => call("/v1/feed", { token: owner.token }).then((r) => (r.body.items as { author: { displayName: string }; details?: boolean }[]).find((i) => i.author.displayName === "Zoe"));
    expect((await zoeItem())?.details).toBeUndefined();
    store.data.circles![far.id]!.features.details = true;
    expect(store.canSeeDetail(om, zm, "ride-zoe-1")).toBe(true);
    expect((await zoeItem())?.details).toBe(true);
    store.data.circles![far.id]!.features.details = false;
    delete store.data.details[zm.communityId];
    // Kreis ohne Feed: unsichtbar und sieht niemanden außer sich
    await patch(`/v1/owner/circles/${far.id}`, { features: { feed: false, live: false, details: false, web: false } }, asOwner);
    expect(names(await call("/v1/members", { token: z.token }))).toEqual(["Zoe"]);
    expect(names(await call("/v1/members", { token: owner.token }))).toContain("Zoe"); // Verwalter sieht sie (aktiv)
    await patch(`/v1/owner/circles/${far.id}`, { features: { feed: true, live: false, details: false, web: false } }, asOwner);
  });

  it("Pausieren: kein Zugang (außer Status/Austreten), Einladungen gelten nicht, unsichtbar; Fortsetzen stellt alles wieder her", async () => {
    const ov = (await call("/v1/owner/overview", asOwner)).body;
    const far = ov.circles.find((c: { name: string }) => c.name === "Bekannte weit weg");
    const code = (await post("/v1/owner/invites", { circleId: far.id, maxUses: 2 }, asOwner)).body.code;
    const p1 = await joinWith(code, "Paula");
    expect((await call(`/v1/activities/act-paula-0`, { method: "PUT", token: p1.token, body: JSON.stringify(activity(now)) })).status).toBe(200);
    await patch(`/v1/owner/circles/${far.id}`, { suspended: true }, asOwner);
    // eigene Daten loeschen bleibt moeglich (Teilen zuruecknehmen, Details/Statistik aus, Live beenden, Handys abmelden)
    expect((await call(`/v1/activities/act-paula-0`, { method: "DELETE", token: p1.token })).status).toBe(200);
    expect(store.data.activities[store.memberByPublic(p1.publicId)!.communityId] ?? []).toHaveLength(0);
    expect((await call("/v1/details", { method: "DELETE", token: p1.token })).status).toBe(200);
    expect((await call("/v1/stats", { method: "DELETE", token: p1.token })).status).toBe(200);
    expect((await call("/v1/live", { method: "DELETE", token: p1.token })).status).toBe(200);
    expect((await call("/v1/web/sessions", { token: p1.token })).status).toBe(200);
    expect((await call("/v1/web/sessions", { method: "DELETE", token: p1.token })).status).toBe(200);
    expect((await call("/v1/feed", { token: p1.token })).status).toBe(403);
    expect((await call("/v1/members", { token: p1.token })).status).toBe(403);
    expect((await call(`/v1/activities/act-paula-1`, { method: "PUT", token: p1.token, body: JSON.stringify(activity(now)) })).status).toBe(403);
    expect((await call("/v1/me", { token: p1.token })).body).toMatchObject({ active: false, features: { feed: false, live: false, details: false, web: false } });
    expect((await post("/v1/join", { invite: code, displayName: "Pausiert" })).status).toBe(403);
    expect((await post("/v1/owner/invites", { circleId: far.id }, asOwner)).status).toBe(409);
    expect(names(await call("/v1/members", { token: owner.token }))).not.toContain("Paula");
    await patch(`/v1/owner/circles/${far.id}`, { suspended: false }, asOwner);
    expect((await call("/v1/feed", { token: p1.token })).status).toBe(200);
    expect((await post("/v1/join", { invite: code, displayName: "Wieder da" })).status).toBe(201);
  });

  it("Rauswerfen: einzeln oder ganzer Kreis (mit Namensbestätigung) – Zugang sofort ungültig, Daten weg; Standard und Verwalter geschützt", async () => {
    const ov = (await call("/v1/owner/overview", asOwner)).body;
    const far = ov.circles.find((c: { name: string }) => c.name === "Bekannte weit weg");
    const code = (await post("/v1/owner/invites", { circleId: far.id, maxUses: 1 }, asOwner)).body.code;
    const k = await joinWith(code, "Kurt");
    await call("/v1/activities/act-kurt-01", { method: "PUT", token: k.token, body: JSON.stringify(activity(now)) });
    expect((await call(`/v1/owner/members/${k.publicId}`, { method: "DELETE", ...asOwner })).body.removed).toBe(true);
    expect((await call("/v1/me", { token: k.token })).status).toBe(401);
    expect(store.data.activities[k.communityId]).toBeUndefined();
    expect((await call(`/v1/owner/members/${owner.publicId}`, { method: "DELETE", ...asOwner })).status).toBe(409);
    // ganzer Kreis
    const members = (await call("/v1/owner/overview", asOwner)).body.members.filter((m: { circleId: string }) => m.circleId === far.id);
    expect(members.length).toBeGreaterThan(1);
    const leftCode = (await post("/v1/owner/invites", { circleId: far.id }, asOwner)).body.code;
    expect((await del(`/v1/owner/circles/${far.id}`, { confirm: "falsch" }, asOwner)).status).toBe(400);
    const r = await del(`/v1/owner/circles/${far.id}`, { confirm: far.name }, asOwner);
    expect(r.body.removed).toBe(members.length);
    expect((await post("/v1/join", { invite: leftCode, displayName: "Zu spät" })).status).toBe(403);
    const after = (await call("/v1/owner/overview", asOwner)).body;
    expect(after.circles.map((c: { id: string }) => c.id)).not.toContain(far.id);
    expect(after.members.some((m: { circleId: string }) => m.circleId === far.id)).toBe(false);
    expect((await del(`/v1/owner/circles/${STANDARD_CIRCLE}`, { confirm: "Standard" }, asOwner)).status).toBe(409);
  });

  it("Kreis ändern ist atomar: ungültige Felder → 400 und nichts wird übernommen", async () => {
    const far = (await post("/v1/owner/circles", { name: "Atomar", features: ALL, visibility: "all" }, asOwner)).body as { id: string };
    const before = JSON.stringify(store.data.circles![far.id]);
    expect((await patch(`/v1/owner/circles/${far.id}`, { name: "Umbenannt", features: { feed: true } }, asOwner)).status).toBe(400);
    expect((await patch(`/v1/owner/circles/${far.id}`, { name: "Umbenannt", suspended: "ja" }, asOwner)).status).toBe(400);
    expect(JSON.stringify(store.data.circles![far.id])).toBe(before);
    expect((await del(`/v1/owner/circles/${far.id}`, { confirm: "Atomar" }, asOwner)).status).toBe(200);
  });

  it("Verwalter-Code: Fehlversuche anderer Mitglieder machen den Code für den Betreiber nicht unbrauchbar", async () => {
    const a = await joinWith(await adminInvite(), "Störer");
    const code = (await post("/v1/admin/owner-code", {}, { admin: true })).body.code as string;
    for (let i = 0; i < 8; i++) expect((await post("/v1/owner/claim", { code: "AAAAA-AAAAA-AAAAA-AAAAA-AAAAA" }, { token: a.token })).status).toBe(403);
    // der Stoerer ist fuer diesen Code gesperrt – auch mit dem richtigen
    expect((await post("/v1/owner/claim", { code }, { token: a.token })).status).toBe(403);
    // der Betreiber kann ihn weiter einloesen
    const r = await post("/v1/owner/claim", { code }, { token: owner.token });
    expect(r.status).toBe(200);
    ownerKey = r.body.ownerKey; asOwner.key = ownerKey;
    await call("/v1/me", { method: "DELETE", token: a.token });
  });

  it("Bestand: alte Daten ohne Kreise → alle im Standard-Kreis mit allem; Verwalter und Kreise überstehen einen Neustart, Codes nicht", async () => {
    const s2 = new Store(join(dir, "community.json"));
    await s2.load();
    expect(s2.data.owner?.communityId).toBe(owner.communityId);
    expect(Object.keys(s2.data.circles!)).toContain(STANDARD_CIRCLE);
    expect(s2.verifyOwner(s2.data.members[owner.communityId]!, ownerKey)).toBe(true);
    // alte Datei (vor Kreisen): Mitglieder ohne circleId
    const old = new Store(null);
    old.data.members.M1 = { communityId: "M1", publicId: "pub-m1-xx", tokenHash: "h1", recoveryHash: "r1", displayName: "Alt", avatar: { color: "#fff" }, level: 1, joinedAt: 0, lastSeen: 0 } as Member;
    old.data.members.M2 = { ...old.data.members.M1!, communityId: "M2", publicId: "pub-m2-xx", tokenHash: "h2", displayName: "Alt2" };
    old.reindex();
    expect(old.policy(old.data.members.M1!)).toMatchObject({ owner: false, active: true, feed: true, live: true, details: true, web: true });
    expect(old.canSee(old.data.members.M1!, old.data.members.M2!)).toBe(true);
    // Einladung im alten Format bleibt gültig
    old.data.invites["RIDE-ABC123"] = { code: "RIDE-ABC123", createdAt: 0, uses: 0, maxUses: 1 };
    expect(old.join("ride-abc123", "Neu", { color: "#fff" })).not.toBeNull();
  });

  it("Verwalter verlässt die Community → Rolle weg; Wiederherstellen auf neuem Rechner allein reicht nicht für die Verwaltung", async () => {
    const rec = await post("/v1/recover", { communityId: owner.communityId, recoveryCode: owner.recoveryCode });
    expect(rec.status).toBe(200);
    // neuer Zugang + alter Schlüssel (der auf dem alten Rechner lag) funktioniert; nur neuer Zugang ohne Schlüssel nicht
    expect((await call("/v1/owner/overview", { token: rec.body.token })).status).toBe(403);
    expect((await call("/v1/owner/overview", { token: rec.body.token, key: ownerKey })).status).toBe(200);
    expect((await call("/v1/me", { method: "DELETE", token: rec.body.token })).status).toBe(200);
    expect(store.data.owner).toBeUndefined();
  });
});

describe("Verwalter-Schlüssel durchprobieren wird gebremst", () => {
  it("falsche Schlüssel zählen auf das Anmelde-Limit der IP → 429", async () => {
    const dir = await mkdtemp(join(tmpdir(), "rideapp-circles-rl-"));
    const store = new Store(join(dir, "c.json"));
    // feste Uhr: das Limit zaehlt in Minutenfenstern – ohne feste Uhr kann ein langsamer Lauf ueber eine Fenstergrenze rutschen
    const t = Date.UTC(2026, 11, 22, 12);
    const s = await startCommunityServer({ store, adminToken: ADMIN, port: 0, rateLimitPerMin: 1000, authLimitPerMin: 5, now: () => t });
    const base = `http://127.0.0.1:${s.port}`;
    const h = { "Content-Type": "application/json" };
    const code = (await (await fetch(`${base}/v1/admin/invites`, { method: "POST", headers: { ...h, "X-Admin-Token": ADMIN }, body: "{}" })).json() as { code: string }).code;
    const m = await (await fetch(`${base}/v1/join`, { method: "POST", headers: h, body: JSON.stringify({ invite: code, displayName: "A" }) })).json() as { token: string };
    const oc = (await (await fetch(`${base}/v1/admin/owner-code`, { method: "POST", headers: { ...h, "X-Admin-Token": ADMIN }, body: "{}" })).json() as { code: string }).code;
    await fetch(`${base}/v1/owner/claim`, { method: "POST", headers: { ...h, Authorization: `Bearer ${m.token}` }, body: JSON.stringify({ code: oc }) });
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await fetch(`${base}/v1/owner/overview`, { headers: { Authorization: `Bearer ${m.token}`, "X-Owner-Key": "y".repeat(43) } })).status);
    expect(statuses.slice(0, 3)).toEqual([403, 403, 403]);
    expect(statuses).toContain(429);
    await s.close(); await rm(dir, { recursive: true, force: true });
  });
});

describe("Einladungscode tippen: tolerant, aber eindeutig", () => {
  it("Kleinbuchstaben, Leerzeichen, fehlende Bindestriche und O/I/L-Verwechsler werden zum selben Code", () => {
    for (const raw of ["RIDE-K7QM-2XHT", "ride-k7qm-2xht", " ride k7qm 2xht ", "RIDEK7QM2XHT", "ride–k7qm—2xht"]) expect(normalizeInvite(raw)).toBe("RIDE-K7QM-2XHT");
    expect(normalizeInvite("ride-1o0l-iixx")).toBe("RIDE-1001-11XX");
    // altes Format (6 Zeichen) bleibt gueltig
    expect(normalizeInvite("ride 7kx2qm")).toBe("RIDE-7KX2QM");
    // alles andere bleibt unveraendert ungueltig (kein Treffer)
    expect(normalizeInvite("RIDE-ABC")).toBe("RIDEABC");
    expect(normalizeInvite("x".repeat(30))).toBe("X".repeat(30));
  });
  it("Beitritt mit getipptem Code klappt", () => {
    const s = new Store("unused.json");
    const inv = s.createInvite(1, undefined, { now: 1 });
    expect(s.join(inv.code.toLowerCase().replace(/-/g, " "), "A", { color: "#000" }, 2)).not.toBeNull();
  });
});
