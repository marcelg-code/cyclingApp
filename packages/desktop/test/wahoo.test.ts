import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AesFileKeyProtector } from "../src/secrets";
import { startServer, type RunningServer } from "../src/server";
import { WahooClient, WAHOO_ENDPOINTS, pkcePair } from "../src/wahoo";
import type { StaticSource } from "../src/static";

const staticSource: StaticSource = { async get() { return null; } };
const FIT = (() => { const b = new Uint8Array(40); b[0] = 14; b.set([0x2e, 0x46, 0x49, 0x54], 8); return b; })();

async function startMockWahoo() {
  const calls: { method: string; path: string; body: string; auth?: string }[] = [];
  let challenge = "";
  let n = 0;
  let fileBody: Uint8Array = FIT;
  let fileUrlOverride: string | null = null;
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks).toString();
    const url = new URL(req.url ?? "/", "http://x");
    calls.push({ method: req.method ?? "", path: url.pathname, body, auth: req.headers.authorization });
    const json = (s: number, b: unknown) => { res.writeHead(s, { "Content-Type": "application/json" }); res.end(JSON.stringify(b)); };
    if (url.pathname === "/oauth/authorize") { challenge = url.searchParams.get("code_challenge") ?? ""; return json(200, {}); }
    if (url.pathname === "/oauth/token") {
      const p = new URLSearchParams(body);
      const v = p.get("code_verifier") ?? "";
      if (createHash("sha256").update(v).digest("base64url") !== challenge) return json(400, { error: "invalid_grant", error_description: "PKCE verifier stimmt nicht" });
      if (p.has("client_secret")) return json(400, { error: "unexpected secret" });
      n++;
      return json(200, { access_token: `wa-${n}`, refresh_token: `wr-${n}`, expires_in: p.get("grant_type") === "authorization_code" ? 60 : 7200, scope: "user_read workouts_read offline_data" });
    }
    if (url.pathname === "/files/101.fit") { res.writeHead(200, { "Content-Type": "application/octet-stream" }); return res.end(Buffer.from(fileBody)); }
    if (!req.headers.authorization?.startsWith("Bearer wa-")) return json(401, { error: "unauthorized" });
    if (url.pathname === "/v1/workouts") return json(200, { total: 2, workouts: [
      { id: 101, name: "Morgenrunde", starts: "2026-12-20T08:00:00.000Z", minutes: 95, workout_summary: { file: { url: "x" }, distance_accum: "42000.0" } },
      { id: 102, name: "Ohne Datei", starts: "2026-12-19T08:00:00.000Z", minutes: 30, workout_summary: null },
    ] });
    if (url.pathname === "/v1/workouts/101/workout_summary") return json(200, { file: { url: fileUrlOverride ?? `http://127.0.0.1:${(server.address() as { port: number }).port}/files/101.fit` } });
    if (url.pathname === "/v1/permissions" && req.method === "DELETE") return json(200, {});
    json(404, {});
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return {
    calls, endpoints: { authorize: `${base}/oauth/authorize`, token: `${base}/oauth/token`, api: `${base}/v1` },
    setFile: (b: Uint8Array) => { fileBody = b; }, setFileUrl: (u: string | null) => { fileUrlOverride = u; },
    close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }),
  };
}

describe("Wahoo: Sicherheit des Clients", () => {
  it("PKCE: Challenge = base64url(SHA-256(Verifier))", () => {
    const { verifier, challenge } = pkcePair();
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(createHash("sha256").update(verifier).digest("base64url")).toBe(challenge);
  });
  it("Downloads nur von *.wahooligan.com per HTTPS, API nur api.wahooligan.com", async () => {
    const seen: string[] = [];
    const spy = (async (u: string) => { seen.push(u); return new Response(JSON.stringify({ file: { url: "https://evil.example.com/x.fit" } }), { status: 200 }); }) as unknown as typeof fetch;
    const c = new WahooClient(WAHOO_ENDPOINTS, spy);
    const t = { accessToken: "a", refreshToken: "r", expiresAt: 0, codeVerifier: "v", scope: "" };
    await expect(c.downloadFit(t, 1)).rejects.toThrow(/Host nicht erlaubt: evil.example.com/);
    expect(seen).toEqual(["https://api.wahooligan.com/v1/workouts/1/workout_summary"]); // fremder Host nie aufgerufen
    const spy2 = (async () => new Response(JSON.stringify({ file: { url: "http://cdn.wahooligan.com/x.fit" } }), { status: 200 })) as unknown as typeof fetch;
    await expect(new WahooClient(WAHOO_ENDPOINTS, spy2).downloadFit(t, 1)).rejects.toThrow(/HTTPS/);
    const u = new URL(c.authorizeUrl("client123", "http://127.0.0.1:5178/wahoo/callback", "st", "ch"));
    expect(u.host).toBe("api.wahooligan.com");
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.get("scope")).not.toMatch(/write/);
    expect(u.searchParams.get("scope")).toBe("user_read workouts_read"); // kein offline_data (nur fuer Webhooks)
  });
});

describe("Wahoo: Ablauf ueber den lokalen Dienst", () => {
  let srv: RunningServer, mock: Awaited<ReturnType<typeof startMockWahoo>>, dir: string;
  const api = (path: string, init: RequestInit = {}) => fetch(`${srv.origin}${path}`, { ...init, headers: { "X-RideApp-Session": srv.token, "Content-Type": "application/json", ...(init.headers ?? {}) } });
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "rideapp-wahoo-"));
    mock = await startMockWahoo();
    srv = await startServer({ port: 0, dataDir: dir, staticSource, protector: new AesFileKeyProtector(join(dir, "k.key")), wahoo: new WahooClient(mock.endpoints, fetch, true) });
  });
  afterAll(async () => { await srv.close(); await mock.close(); await rm(dir, { recursive: true, force: true }); });

  it("verbinden (PKCE), Workouts listen, FIT laden, Token erneuern, trennen", async () => {
    expect((await api("/api/wahoo/client", { method: "PUT", body: JSON.stringify({ clientId: "x" }) })).status).toBe(400);
    const st = await (await api("/api/wahoo/client", { method: "PUT", body: JSON.stringify({ clientId: "client-abc123" }) })).json();
    expect(st.wahoo).toMatchObject({ configured: true, connected: false });
    const { url } = await (await api("/api/wahoo/authorize", { method: "POST", body: "{}" })).json();
    await fetch(url); // Mock merkt sich die Challenge (wie Wahoo)
    const state = new URL(url).searchParams.get("state")!;
    const bad = await fetch(`${srv.origin}/wahoo/callback?state=falsch&code=abcdefgh123`, { redirect: "manual" });
    expect(bad.headers.get("location")).toBe("/?wahoo=state");
    const ok = await fetch(`${srv.origin}/wahoo/callback?state=${state}&code=abcdefgh123`, { redirect: "manual" });
    expect(ok.headers.get("location")).toBe("/?wahoo=connected");
    const replay = await fetch(`${srv.origin}/wahoo/callback?state=${state}&code=abcdefgh123`, { redirect: "manual" });
    expect(replay.headers.get("location")).toBe("/?wahoo=state");

    const list = await (await api("/api/wahoo/workouts?page=1")).json();
    expect(list.workouts.map((w: { id: number; hasFile: boolean }) => [w.id, w.hasFile])).toEqual([[101, true], [102, false]]);
    // Token lief nach 60 s ab -> vor dem naechsten Aufruf mit Verifier erneuert
    expect(mock.calls.filter((c) => c.path === "/oauth/token").map((c) => new URLSearchParams(c.body).get("grant_type"))).toEqual(["authorization_code", "refresh_token"]);
    const fit = await (await api("/api/wahoo/workouts/101/fit")).json();
    // Das Token geht nie an den Datei-Host (CDN)
    expect(mock.calls.find((c) => c.path === "/files/101.fit")!.auth).toBeUndefined();
    expect(Buffer.from(fit.fitBase64, "base64").subarray(8, 12).toString()).toBe(".FIT");

    // Angriffe/Fehler: ungueltige ID, keine FIT-Datei, fremde Datei-URL
    expect((await api("/api/wahoo/workouts/../../etc/fit")).status).toBe(404);
    expect((await api("/api/wahoo/workouts?page=-1")).status).toBe(400);
    mock.setFile(new TextEncoder().encode("<html>nope</html>"));
    expect((await (await api("/api/wahoo/workouts/101/fit")).json()).error).toMatch(/keine FIT-Datei/);
    mock.setFile(FIT);
    mock.setFileUrl("https://evil.example.com/steal");
    expect((await (await api("/api/wahoo/workouts/101/fit")).json()).error).toMatch(/Host nicht erlaubt/);
    mock.setFileUrl(null);

    // nichts im Klartext auf der Platte
    const disk = (await Promise.all((await readdir(dir)).map((f) => readFile(join(dir, f), "utf8").catch(() => "")))).join("\n");
    for (const leak of ["wa-1", "wr-1", "wa-2", "client-abc123"]) expect(disk).not.toContain(leak);

    const dis = await (await api("/api/wahoo/disconnect", { method: "POST", body: "{}" })).json();
    expect(dis.revoked).toBe(true);
    expect(dis.wahoo).toMatchObject({ connected: false, configured: true });
    expect(mock.calls.some((c) => c.method === "DELETE" && c.path === "/v1/permissions")).toBe(true);
    expect((await api("/api/wahoo/workouts")).status).toBe(409);
  });
});
