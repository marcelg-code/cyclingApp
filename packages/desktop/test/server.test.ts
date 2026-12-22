import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { request } from "node:http";
import { AesFileKeyProtector, DpapiProtector, SecretStore } from "../src/secrets";
import { CSP, startServer, type RunningServer } from "../src/server";
import { StravaClient, STRAVA_ENDPOINTS, cleanError } from "../src/strava";
import type { StaticSource } from "../src/static";
import { startMockStrava } from "./mockStrava";

const INDEX = "<!doctype html><html><head><title>RideApp</title></head><body><div id=root></div></body></html>";
const staticSource: StaticSource = {
  async get(rel) {
    if (rel === "index.html") return { body: Buffer.from(INDEX), type: "text/html; charset=utf-8" };
    if (rel === "assets/app.js") return { body: Buffer.from("console.log(1)"), type: "text/javascript" };
    return null;
  },
};
const SECRET = "a".repeat(40);
const TCX = `<?xml version="1.0" encoding="UTF-8"?><TrainingCenterDatabase><Activities/></TrainingCenterDatabase>`;

/** Roher HTTP-Request (fetch erlaubt keinen eigenen Host-Header). */
function raw(port: number, path: string, headers: Record<string, string>, method = "GET", body?: string): Promise<{ status: number; headers: Record<string, unknown>; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, method, headers }, (res) => {
      let b = ""; res.on("data", (d) => (b += d)); res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, body: b }));
    });
    req.on("error", reject);
    req.end(body);
  });
}

describe("Geheimnis-Speicher", () => {
  it("AES-256-GCM: Roundtrip, Datei enthaelt keinen Klartext, Manipulation wird erkannt", async () => {
    const dir = await mkdtemp(join(tmpdir(), "rideapp-sec-"));
    const store = new SecretStore<{ secret: string }>(join(dir, "s.json"), new AesFileKeyProtector(join(dir, "k.key")));
    await store.set({ secret: "streng-geheim-123" });
    const file = await readFile(join(dir, "s.json"), "utf8");
    expect(file).not.toContain("streng-geheim");
    const fresh = new SecretStore<{ secret: string }>(join(dir, "s.json"), new AesFileKeyProtector(join(dir, "k.key")));
    expect(await fresh.get()).toEqual({ secret: "streng-geheim-123" });
    // Manipulation -> nicht lesbar (Auth-Tag)
    const j = JSON.parse(file); const buf = Buffer.from(j.data, "base64"); buf[buf.length - 1] = buf[buf.length - 1]! ^ 1; j.data = buf.toString("base64");
    await (await import("node:fs/promises")).writeFile(join(dir, "s.json"), JSON.stringify(j));
    const broken = new SecretStore<{ secret: string }>(join(dir, "s.json"), new AesFileKeyProtector(join(dir, "k.key")));
    const err = console.error; console.error = () => {};
    expect(await broken.get()).toBeNull();
    console.error = err;
    await rm(dir, { recursive: true, force: true });
  });

  it.runIf(process.platform === "win32")("Windows DPAPI: Roundtrip und kein Klartext", async () => {
    const dir = await mkdtemp(join(tmpdir(), "rideapp-dpapi-"));
    const store = new SecretStore<{ secret: string }>(join(dir, "s.json"), new DpapiProtector());
    await store.set({ secret: "dpapi-geheim" });
    expect(await readFile(join(dir, "s.json"), "utf8")).not.toContain("dpapi-geheim");
    expect(await new SecretStore<{ secret: string }>(join(dir, "s.json"), new DpapiProtector()).get()).toEqual({ secret: "dpapi-geheim" });
    await rm(dir, { recursive: true, force: true });
  }, 30000);
});

describe("Strava-Client", () => {
  it("spricht nur HTTPS mit www.strava.com und folgt keinen Umleitungen", async () => {
    const seen: { url: string; redirect?: RequestRedirect }[] = [];
    const spy = (async (url: string, init: RequestInit) => { seen.push({ url, redirect: init.redirect }); return new Response("{}", { status: 200 }); }) as unknown as typeof fetch;
    const tokens = { accessToken: "a", refreshToken: "r", expiresAt: 0, scope: "", athlete: null };
    await new StravaClient(STRAVA_ENDPOINTS, spy).revoke({ clientId: "1", clientSecret: SECRET }, tokens);
    expect(seen).toEqual([{ url: "https://www.strava.com/oauth/revoke", redirect: "error" }]);
    // http statt https wird verweigert, bevor irgendetwas gesendet wird
    const insecure = new StravaClient({ ...STRAVA_ENDPOINTS, revoke: "http://www.strava.com/oauth/revoke" }, spy);
    await expect(insecure.revoke({ clientId: "1", clientSecret: SECRET }, tokens)).rejects.toThrow(/HTTPS/);
    expect(seen).toHaveLength(1);
    const u = new URL(new StravaClient().authorizeUrl("123", "http://127.0.0.1:5178/strava/callback", "st"));
    expect(u.host).toBe("www.strava.com");
    expect(u.searchParams.get("scope")).toBe("activity:write");
  });
});

describe("Lokaler Dienst: Sicherheit und Strava-Ablauf", () => {
  let srv: RunningServer;
  let mock: Awaited<ReturnType<typeof startMockStrava>>;
  let dir: string;
  const logs: string[] = [];
  const api = (path: string, init: RequestInit = {}) =>
    fetch(`${srv.origin}${path}`, { ...init, headers: { "X-RideApp-Session": srv.token, "Content-Type": "application/json", ...(init.headers ?? {}) } });

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "rideapp-srv-"));
    mock = await startMockStrava();
    srv = await startServer({
      port: 0, dataDir: dir, staticSource, protector: new AesFileKeyProtector(join(dir, "k.key")),
      strava: new StravaClient(mock.endpoints, fetch, async () => {}), log: (m) => logs.push(m),
    });
  });
  afterAll(async () => { await srv.close(); await mock.close(); await rm(dir, { recursive: true, force: true }); });

  it("liefert index.html mit CSP, Sicherheits-Headern und Session-Token", async () => {
    const r = await fetch(`${srv.origin}/`);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-security-policy")).toBe(CSP);
    expect(CSP).toContain("connect-src 'self'");
    expect(r.headers.get("x-frame-options")).toBe("DENY");
    expect(r.headers.get("referrer-policy")).toBe("no-referrer");
    expect(await r.text()).toContain(`<meta name="rideapp-session" content="${srv.token}">`);
  });

  it("DNS-Rebinding: fremder Host-Header wird abgewiesen", async () => {
    const r = await raw(srv.port, "/", { Host: `evil.example.com:${srv.port}` });
    expect(r.status).toBe(421);
    const api2 = await raw(srv.port, "/api/status", { Host: `attacker.test`, "X-RideApp-Session": srv.token });
    expect(api2.status).toBe(421);
  });

  it("API ohne/mit falschem Token oder von fremder Herkunft wird abgewiesen", async () => {
    expect((await fetch(`${srv.origin}/api/status`)).status).toBe(401);
    expect((await fetch(`${srv.origin}/api/status`, { headers: { "X-RideApp-Session": "falsch" } })).status).toBe(401);
    const foreign = await raw(srv.port, "/api/status", { Host: `127.0.0.1:${srv.port}`, "X-RideApp-Session": srv.token, Origin: "https://evil.example.com" });
    expect(foreign.status).toBe(403);
    const crossSite = await raw(srv.port, "/api/status", { Host: `127.0.0.1:${srv.port}`, "X-RideApp-Session": srv.token, "Sec-Fetch-Site": "cross-site" });
    expect(crossSite.status).toBe(403);
    // CORS-Preflight wird nicht beantwortet -> Browser blockiert fremde Seiten
    const pre = await raw(srv.port, "/api/status", { Host: `127.0.0.1:${srv.port}`, Origin: "https://evil.example.com", "Access-Control-Request-Method": "GET" }, "OPTIONS");
    expect(pre.status).toBe(401);
    expect(pre.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("Pfad-Traversal und unbekannte Dateien", async () => {
    expect((await raw(srv.port, "/..%2F..%2Fsecret", { Host: `127.0.0.1:${srv.port}` })).status).toBe(400);
    expect((await raw(srv.port, "/%E0%A4%A", { Host: `127.0.0.1:${srv.port}` })).status).toBe(400); // kaputte %-Kodierung: 400 statt 500
    expect((await fetch(`${srv.origin}/assets/app.js`)).headers.get("cache-control")).toContain("immutable");
    expect((await fetch(`${srv.origin}/nope.txt`)).status).toBe(404);
  });

  it("Eingaben werden validiert (Content-Type, Secret-Format, Groesse)", async () => {
    expect((await api("/api/strava/credentials", { method: "PUT", headers: { "Content-Type": "text/plain" }, body: "x" })).status).toBe(415);
    expect((await api("/api/strava/credentials", { method: "PUT", body: JSON.stringify({ clientId: "abc", clientSecret: SECRET }) })).status).toBe(400);
    expect((await api("/api/strava/credentials", { method: "PUT", body: JSON.stringify({ clientId: "123", clientSecret: "kurz" }) })).status).toBe(400);
    expect((await api("/api/strava/authorize", { method: "POST", body: "{}" })).status).toBe(409);
  });

  it("kompletter Strava-Ablauf: verbinden, hochladen, Token erneuern, trennen", async () => {
    // 1) Zugangsdaten speichern – Secret liegt verschluesselt auf der Platte und wird nie zurueckgegeben
    const st = await (await api("/api/strava/credentials", { method: "PUT", body: JSON.stringify({ clientId: "123456", clientSecret: SECRET }) })).json();
    expect(st.strava).toMatchObject({ configured: true, connected: false, clientId: "123456" });
    expect(JSON.stringify(st)).not.toContain(SECRET);
    const onDisk = (await Promise.all((await readdir(dir)).map((f) => readFile(join(dir, f), "utf8").catch(() => "")))).join("\n");
    expect(onDisk).not.toContain(SECRET);

    // 2) Autorisierungs-URL mit Einmal-State
    const { url } = await (await api("/api/strava/authorize", { method: "POST", body: "{}" })).json();
    const au = new URL(url);
    expect(au.searchParams.get("redirect_uri")).toBe(`${srv.origin}/strava/callback`);
    expect(au.searchParams.get("scope")).toBe("activity:write");
    const state = au.searchParams.get("state")!;
    expect(state.length).toBeGreaterThanOrEqual(32);

    // 3) Callback mit falschem State -> abgelehnt, ohne Token-Tausch
    const bad = await fetch(`${srv.origin}/strava/callback?state=falsch&code=abcdefgh123&scope=read,activity:write`, { redirect: "manual" });
    expect(bad.headers.get("location")).toBe("/?strava=state");
    // fehlender Scope -> abgelehnt
    const { url: url2 } = await (await api("/api/strava/authorize", { method: "POST", body: "{}" })).json();
    const noScope = await fetch(`${srv.origin}/strava/callback?state=${new URL(url2).searchParams.get("state")}&code=abcdefgh123&scope=read`, { redirect: "manual" });
    expect(noScope.headers.get("location")).toBe("/?strava=scope");
    expect(mock.calls.filter((c) => c.path === "/oauth/token")).toHaveLength(0);

    // 4) Richtiger Callback -> Token-Tausch
    const ok = await fetch(`${srv.origin}/strava/callback?state=${state}&code=abcdefgh123&scope=read,activity:write`, { redirect: "manual" });
    expect(ok.headers.get("location")).toBe("/?strava=connected");
    const tokenCall = mock.calls.find((c) => c.path === "/oauth/token")!;
    expect(new URLSearchParams(tokenCall.body).get("grant_type")).toBe("authorization_code");
    // State ist verbraucht
    const replay = await fetch(`${srv.origin}/strava/callback?state=${state}&code=abcdefgh123&scope=activity:write`, { redirect: "manual" });
    expect(replay.headers.get("location")).toBe("/?strava=state");

    const s2 = await (await api("/api/status")).json();
    expect(s2.strava).toMatchObject({ connected: true, athlete: "Marcel", scopeOk: true });
    const disk2 = (await Promise.all((await readdir(dir)).map((f) => readFile(join(dir, f), "utf8").catch(() => "")))).join("\n");
    for (const leak of ["access-1", "refresh-1", "Geheim", SECRET]) expect(disk2).not.toContain(leak);

    // 5) Upload mit Statusabfrage
    const up = await (await api("/api/strava/upload", { method: "POST", body: JSON.stringify({ externalId: "ride-1234abcd", name: "Sweet Spot", trainer: true, tcx: TCX }) })).json();
    expect(up).toMatchObject({ uploadId: "555", activityId: "98765", error: null, duplicate: false });
    const upCall = mock.calls.find((c) => c.path === "/api/v3/uploads")!;
    expect(upCall.headers.authorization).toBe("Bearer access-1");
    expect(upCall.body).toContain('name="trainer"');
    expect(upCall.body).toContain("VirtualRide");
    expect(mock.calls.filter((c) => c.path === "/api/v3/uploads/555").length).toBe(2);

    // 6) Ungueltige Upload-Daten
    expect((await api("/api/strava/upload", { method: "POST", body: JSON.stringify({ externalId: "../x", name: "x", trainer: true, tcx: TCX }) })).status).toBe(400);
    expect((await api("/api/strava/upload", { method: "POST", body: JSON.stringify({ externalId: "ride-1234abcd", name: "x", trainer: true, tcx: "<html>" }) })).status).toBe(400);

    // 7) Duplikat wird erkannt, HTML aus Fehlermeldung entfernt
    mock.duplicateOnNextUpload();
    const dup = await (await api("/api/strava/upload", { method: "POST", body: JSON.stringify({ externalId: "ride-1234abcd", name: "x", trainer: true, tcx: TCX }) })).json();
    expect(dup.duplicate).toBe(true);
    expect(dup.error).not.toContain("<a");

    // 8) Einstellungen: im Feed ausblenden -> PUT activities
    await api("/api/strava/settings", { method: "PUT", body: JSON.stringify({ hideFromHome: true, includeHr: true }) });
    expect((await api("/api/strava/settings", { method: "PUT", body: JSON.stringify({ hideFromHome: "ja" }) })).status).toBe(400);
    await api("/api/strava/upload", { method: "POST", body: JSON.stringify({ externalId: "ride-5678abcd", name: "x", trainer: true, tcx: TCX }) });
    expect(mock.calls.some((c) => c.method === "PUT" && c.path === "/api/v3/activities/98765" && c.body.includes("hide_from_home"))).toBe(true);

    // 9) Abgelaufenes Token wird vor dem Upload erneuert
    mock.setExpiresIn(60); // neues Token laeuft gleich ab
    await fetch(`${srv.origin}/strava/callback?state=${new URL((await (await api("/api/strava/authorize", { method: "POST", body: "{}" })).json()).url).searchParams.get("state")}&code=abcdefgh999&scope=activity:write`, { redirect: "manual" });
    mock.setExpiresIn(21600);
    await api("/api/strava/upload", { method: "POST", body: JSON.stringify({ externalId: "ride-9999abcd", name: "x", trainer: true, tcx: TCX }) });
    const refreshCall = mock.calls.filter((c) => c.path === "/oauth/token").map((c) => new URLSearchParams(c.body).get("grant_type"));
    expect(refreshCall).toContain("refresh_token");

    // 10) Trennen -> Widerruf bei Strava (Basic-Auth), Tokens lokal geloescht, Zugangsdaten bleiben
    const dis = await (await api("/api/strava/disconnect", { method: "POST", body: "{}" })).json();
    expect(dis.revoked).toBe(true);
    expect(dis.strava).toMatchObject({ connected: false, configured: true });
    const rev = mock.calls.find((c) => c.path === "/oauth/revoke")!;
    expect(rev.headers.authorization).toBe(`Basic ${Buffer.from(`123456:${SECRET}`).toString("base64")}`);
    expect((await api("/api/strava/upload", { method: "POST", body: JSON.stringify({ externalId: "ride-1234abcd", name: "x", trainer: true, tcx: TCX }) })).status).toBe(409);

    // 11) Alles loeschen
    const del = await (await api("/api/strava/credentials", { method: "DELETE" })).json();
    expect(del.strava).toMatchObject({ configured: false, connected: false });

    // Logs enthalten keine Geheimnisse
    expect(logs.join("\n")).not.toMatch(/access-|refresh-|aaaaaaaa/);
  });
  it("Fehlertexte externer Dienste: kein HTML, keine token-artigen Zeichenketten", () => {
    const t = cleanError("<b>invalid</b> refresh_token a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6 for user");
    expect(t).toBe("invalid refresh_token […] for user");
  });
});
