import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store, sha256, MAX_WEB_SESSIONS, WEB_SESSION_TTL_MS } from "../src/store";
import { deviceLabel, startCommunityServer, WEB_CSP } from "../src/app";
import { buildWebAssets } from "../scripts/web.mjs";

const ADMIN = "b".repeat(40);
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

describe("Web-Ansicht (Handy/Browser, nur lesen)", () => {
  let dir: string, base: string, host: string, close: () => Promise<void>, store: Store;
  let now = Date.UTC(2026, 11, 22, 12);
  const call = async (path: string, init: RequestInit & { token?: string; cookie?: string; origin?: string | null } = {}) => {
    const { token, cookie, origin, ...rest } = init;
    const headers: Record<string, string> = { "Content-Type": "application/json", ...(rest.headers as Record<string, string> ?? {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (cookie) headers.Cookie = cookie;
    if (origin !== null && (rest.method ?? "GET") !== "GET") headers.Origin = origin ?? base;
    const r = await fetch(`${base}${path}`, { ...rest, headers });
    const text = await r.text();
    let body: Record<string, any> = {};
    try { body = JSON.parse(text); } catch { /* HTML/CSS */ }
    return { status: r.status, body, text, headers: r.headers };
  };
  const joinAs = async (name: string) => {
    const code = (await call("/v1/admin/invites", { method: "POST", body: JSON.stringify({ maxUses: 1 }), headers: { "X-Admin-Token": ADMIN } })).body.code;
    return (await call("/v1/join", { method: "POST", body: JSON.stringify({ invite: code, displayName: name }) })).body as { token: string; communityId: string; recoveryCode: string };
  };
  const pair = async (token: string) => (await call("/v1/web/pair", { method: "POST", token, body: "{}" })).body as { code: string; expiresAt: number; ttlSec: number };
  /** Koppeln und Cookie zurueckgeben */
  const login = async (token: string, ua = IPHONE) => {
    const { code } = await pair(token);
    const r = await call("/web/api/login", { method: "POST", body: JSON.stringify({ code }), headers: { "User-Agent": ua } });
    expect(r.status).toBe(200);
    return /^([^;]+)/.exec(r.headers.get("set-cookie")!)![1]!;
  };

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "rideapp-web-"));
    store = new Store(join(dir, "community.json"));
    const s = await startCommunityServer({ store, adminToken: ADMIN, port: 0, now: () => now, rateLimitPerMin: 1000, authLimitPerMin: 1000, web: await buildWebAssets() });
    host = `127.0.0.1:${s.port}`; base = `http://${host}`; close = s.close;
  });
  afterAll(async () => { await close(); await rm(dir, { recursive: true, force: true }); });

  it("liefert die Seite mit strenger CSP, ohne Inline-Skript, mit ETag", async () => {
    const r = await call("/");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toMatch(/text\/html/);
    expect(r.headers.get("content-security-policy")).toBe(WEB_CSP);
    expect(r.headers.get("x-frame-options")).toBe("DENY");
    expect(r.headers.get("access-control-allow-origin")).toBeNull();
    expect(r.text).toContain('<script src="/web/app.js" defer></script>');
    expect(r.text).not.toMatch(/<script>|\son\w+=|\sstyle=/); // keine Inline-Skripte/-Handler/-Styles
    const js = await call("/web/app.js");
    expect(js.headers.get("content-type")).toMatch(/javascript/);
    expect(js.text).not.toContain("innerHTML");
    expect(js.text).not.toMatch(/https?:\/\/(?!www\.w3\.org)/); // keine fremden Adressen
    const tag = js.headers.get("etag")!;
    expect((await fetch(`${base}/web/app.js`, { headers: { "If-None-Match": tag } })).status).toBe(304);
    expect((await call("/web/app.css")).headers.get("content-type")).toMatch(/text\/css/);
    expect((await call("/manifest.webmanifest")).body.start_url).toBe("/");
    const m = (await call("/manifest.webmanifest")).body as { icons: { src: string; type: string; purpose: string }[] };
    expect(m.icons.some((i) => i.purpose === "maskable")).toBe(true);
    for (const src of [...m.icons.filter((i) => i.type === "image/png").map((i) => i.src), "/web/icon-180.png"]) {
      const r = await fetch(`${base}${src}`);
      expect(r.status, src).toBe(200); expect(r.headers.get("content-type")).toBe("image/png");
      expect([...new Uint8Array(await r.arrayBuffer()).slice(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
    }
    expect((await call("/web/../src/app.ts")).status).not.toBe(200);
    expect((await call("/web/unbekannt.js")).status).toBe(401); // nichts sonst ausgeliefert
  });

  it("Koppeln: Code einmalig und 10 min gültig, Cookie HttpOnly/SameSite=Strict, nur Hash gespeichert", async () => {
    const a = await joinAs("Anna");
    const { code, ttlSec } = await pair(a.token);
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(ttlSec).toBe(600);
    const r = await call("/web/api/login", { method: "POST", body: JSON.stringify({ code: code.toLowerCase().replace("-", " ") }), headers: { "User-Agent": IPHONE } });
    expect(r.status).toBe(200);
    expect(r.body.me.displayName).toBe("Anna");
    expect(JSON.stringify(r.body)).not.toMatch(/RA-|token/i);
    const sc = r.headers.get("set-cookie")!;
    expect(sc).toMatch(/^rideapp_web=[A-Za-z0-9_-]{40,}; Max-Age=7776000; Path=\/; HttpOnly; SameSite=Strict$/);
    const cookieVal = /=([^;]+)/.exec(sc)![1]!;
    // einmalig
    expect((await call("/web/api/login", { method: "POST", body: JSON.stringify({ code }) })).status).toBe(403);
    // abgelaufen
    const late = await pair(a.token);
    now += 10 * 60_000 + 1;
    expect((await call("/web/api/login", { method: "POST", body: JSON.stringify({ code: late.code }) })).status).toBe(403);
    // neuer Code ersetzt den alten
    const c1 = await pair(a.token), c2 = await pair(a.token);
    expect((await call("/web/api/login", { method: "POST", body: JSON.stringify({ code: c1.code }) })).status).toBe(403);
    expect((await call("/web/api/login", { method: "POST", body: JSON.stringify({ code: c2.code }) })).status).toBe(200);
    // nur Hash in der Datei, Geraet grob benannt
    await store.save();
    const file = await readFile(join(dir, "community.json"), "utf8");
    expect(file).not.toContain(cookieVal);
    expect(file).toContain(sha256(cookieVal));
    expect(file).not.toContain("Mobile/15E148"); // kein vollstaendiger User-Agent
    const list = (await call("/v1/web/sessions", { token: a.token })).body.sessions as any[];
    expect(list.map((s) => s.label)).toContain("Safari auf iPhone");
    expect(JSON.stringify(list)).not.toContain(a.communityId);
  });

  it("liest Feed, Woche und Mitglieder – ohne Community-IDs; schreibt nichts", async () => {
    const b = await joinAs("Ben");
    await call("/v1/activities/ride-0001-ben1", { method: "PUT", token: b.token, body: JSON.stringify({ startedAt: now - 3600_000, name: "Grundlage", category: "endurance", kind: "indoor",
      durationSec: 3600, distanceKm: 30, gainM: 100, avgPower: 180, np: 190, tss: 50, drops: 900 }) });
    const cookie = await login(b.token);
    const feed = await call("/web/api/feed?scope=all", { cookie });
    expect(feed.status).toBe(200);
    expect(feed.body.items.some((i: any) => i.activity?.name === "Grundlage")).toBe(true);
    const dash = await call("/web/api/dashboard", { cookie });
    expect(dash.body.totals.km).toBeGreaterThanOrEqual(30);
    const mem = await call("/web/api/members", { cookie });
    expect(mem.body.members.find((x: any) => x.isMe).displayName).toBe("Ben");
    expect(mem.body.members[0].connected).toBeUndefined();
    for (const r of [feed, dash, mem]) expect(r.text).not.toMatch(/RA-[0-9A-Z]{4}|tokenHash|recoveryHash|communityId/);
    // nur lesen: keine schreibenden Methoden, Cookie gilt nicht fuer die API v1, Bearer nicht fuer /web
    expect((await call("/web/api/feed", { method: "PUT", cookie, body: "{}" })).status).toBe(405);
    expect((await call("/v1/me", { cookie })).status).toBe(401);
    expect((await call("/v1/activities/ride-0002-ben1", { method: "PUT", cookie, body: "{}" })).status).toBe(401);
    expect((await call("/web/api/feed", { token: b.token })).status).toBe(401);
    expect((await call("/web/api/feed")).status).toBe(401);
    expect((await call("/web/api/feed", { cookie: "rideapp_web=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" })).status).toBe(401);
  });

  it("CSRF: Anmelden/Abmelden nur von der eigenen Seite und nur als JSON", async () => {
    const c = await joinAs("Cara");
    const { code } = await pair(c.token);
    expect((await call("/web/api/login", { method: "POST", body: JSON.stringify({ code }), origin: null })).status).toBe(403);
    expect((await call("/web/api/login", { method: "POST", body: JSON.stringify({ code }), origin: "https://evil.example" })).status).toBe(403);
    expect((await call("/web/api/login", { method: "POST", body: JSON.stringify({ code }), headers: { "Sec-Fetch-Site": "cross-site" } })).status).toBe(403);
    expect((await call("/web/api/login", { method: "POST", body: `code=${code}`, headers: { "Content-Type": "application/x-www-form-urlencoded" } })).status).toBe(415);
    // Code wurde dabei nicht verbraucht
    const cookie = await (async () => {
      const r = await call("/web/api/login", { method: "POST", body: JSON.stringify({ code }) });
      expect(r.status).toBe(200);
      return /^([^;]+)/.exec(r.headers.get("set-cookie")!)![1]!;
    })();
    expect((await call("/web/api/logout", { method: "POST", cookie, body: "{}", origin: "https://evil.example" })).status).toBe(403);
    expect((await call("/web/api/me", { cookie })).status).toBe(200);
    const out = await call("/web/api/logout", { method: "POST", cookie, body: "{}" });
    expect(out.headers.get("set-cookie")).toMatch(/Max-Age=0/);
    expect((await call("/web/api/me", { cookie })).status).toBe(401);
  });

  it("Geräte: höchstens 5, einzeln/alle abmelden; Wiederherstellung und Austritt beenden alle; Ablauf nach 90 Tagen", async () => {
    const d = await joinAs("Dora");
    const cookies: string[] = [];
    for (let i = 0; i < MAX_WEB_SESSIONS + 1; i++) cookies.push(await login(d.token));
    expect((await call("/web/api/me", { cookie: cookies[0] })).status).toBe(401); // aeltester fiel weg
    let list = (await call("/v1/web/sessions", { token: d.token })).body.sessions as any[];
    expect(list).toHaveLength(MAX_WEB_SESSIONS);
    expect((await call(`/v1/web/sessions/${list[0].id}`, { method: "DELETE", token: d.token })).body.revoked).toBe(1);
    list = (await call("/v1/web/sessions", { token: d.token })).body.sessions;
    expect(list).toHaveLength(MAX_WEB_SESSIONS - 1);
    // fremde Geraete lassen sich nicht abmelden
    const e = await joinAs("Emil");
    expect((await call(`/v1/web/sessions/${list[0].id}`, { method: "DELETE", token: e.token })).body.revoked).toBe(0);
    expect((await call("/v1/web/sessions", { method: "DELETE", token: d.token })).body.revoked).toBe(MAX_WEB_SESSIONS - 1);
    for (const c of cookies) expect((await call("/web/api/me", { cookie: c })).status).toBe(401);
    // Wiederherstellung beendet Web-Zugaenge
    const c1 = await login(d.token);
    const r = (await call("/v1/recover", { method: "POST", body: JSON.stringify({ communityId: d.communityId, recoveryCode: d.recoveryCode }) })).body;
    expect((await call("/web/api/me", { cookie: c1 })).status).toBe(401);
    // Zugang gilt bis auf Widerruf, solange er genutzt wird: jede Nutzung verlaengert (gleitend, Cookie neu)
    const c2 = await login(r.token);
    for (let i = 0; i < 6; i++) { // ein Jahr lang alle 60 Tage
      now += 60 * 86_400_000;
      const u = await call("/web/api/me", { cookie: c2 });
      expect(u.status).toBe(200);
      expect(u.headers.get("set-cookie")).toMatch(new RegExp(`Max-Age=${WEB_SESSION_TTL_MS / 1000};`));
    }
    // innerhalb einer Stunde kein erneutes Setzen (keine Schreiblast)
    expect((await call("/web/api/me", { cookie: c2 })).headers.get("set-cookie")).toBeNull();
    // nur nach 90 Tagen ganz ohne Nutzung laeuft er aus
    now += WEB_SESSION_TTL_MS + 1000;
    expect((await call("/web/api/me", { cookie: c2 })).status).toBe(401);
    // Austritt loescht alles
    const c3 = await login(r.token);
    await call("/v1/me", { method: "DELETE", token: r.token });
    expect((await call("/web/api/me", { cookie: c3 })).status).toBe(401);
    expect(Object.values(store.data.webSessions).some((s) => s.communityId === d.communityId)).toBe(false);
  });

  it("Anmelden höchstens 10-mal pro Minute je IP; Secure-Cookie mit __Host- hinter dem Proxy", async () => {
    const st = new Store(null);
    const s = await startCommunityServer({ store: st, port: 0, rateLimitPerMin: 1000, trustProxy: true, web: { html: "<!doctype html>", js: "", css: "", icon: "<svg/>", manifest: "{}" } });
    const u = `http://127.0.0.1:${s.port}`;
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) {
      const r = await fetch(`${u}/web/api/login`, { method: "POST", headers: { "Content-Type": "application/json", Origin: `https://127.0.0.1:${s.port}`, "X-Forwarded-For": "198.51.100.4" }, body: JSON.stringify({ code: `AAAA-AAA${i % 10}` }) });
      codes.push(r.status);
    }
    expect(codes.slice(0, 10).every((c) => c === 403)).toBe(true);
    expect(codes.slice(10)).toEqual([429, 429]);
    // Cookie-Eigenschaften hinter HTTPS-Proxy
    const m = st.join.bind(st);
    st.createInvite(1);
    const inv = Object.keys(st.data.invites)[0]!;
    const mem = m(inv, "Fritz", { color: "#3da5ff" })!.member;
    const { code } = st.createPairing(mem, Date.now());
    const r = await fetch(`${u}/web/api/login`, { method: "POST", headers: { "Content-Type": "application/json", Origin: `https://127.0.0.1:${s.port}`, "X-Forwarded-For": "198.51.100.5" }, body: JSON.stringify({ code }) });
    expect(r.status).toBe(200);
    expect(r.headers.get("set-cookie")).toMatch(/^__Host-rideapp=[^;]+; Max-Age=\d+; Path=\/; HttpOnly; SameSite=Strict; Secure$/);
    expect((await fetch(`${u}/`)).headers.get("strict-transport-security")).toMatch(/max-age/);
    // http-Origin wird hinter dem HTTPS-Proxy abgelehnt
    const { code: c2 } = st.createPairing(mem, Date.now());
    expect((await fetch(`${u}/web/api/login`, { method: "POST", headers: { "Content-Type": "application/json", Origin: `http://127.0.0.1:${s.port}`, "X-Forwarded-For": "198.51.100.6" }, body: JSON.stringify({ code: c2 }) })).status).toBe(403);
    await s.close();
  });

  it("Gerätename grob aus dem User-Agent", () => {
    expect(deviceLabel(IPHONE)).toBe("Safari auf iPhone");
    expect(deviceLabel("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36")).toBe("Chrome auf Android");
    expect(deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0")).toBe("Edge auf Windows");
    expect(deviceLabel("")).toBe("Browser auf Gerät");
  });

  it("ohne eingebettete Web-Ansicht: nur die API", async () => {
    const s = await startCommunityServer({ store: new Store(null), port: 0 });
    const r = await fetch(`http://127.0.0.1:${s.port}/`);
    expect(r.status).toBe(401);
    expect(r.headers.get("content-type")).toMatch(/json/);
    await s.close();
  });
});
