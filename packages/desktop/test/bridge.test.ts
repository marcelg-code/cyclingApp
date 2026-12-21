import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AesFileKeyProtector } from "../src/secrets";
import { startServer, type RunningServer } from "../src/server";
import { WahooClient } from "../src/wahoo";
import { DEFAULT_WAHOO_BRIDGE } from "../src/config";
import type { StaticSource } from "../src/static";

const staticSource: StaticSource = { async get() { return null; } };
const BRIDGE_FILE = resolve(__dirname, "../../../docs/oauth/wahoo/index.html");

/** Fuehrt das Skript der Brueckenseite mit einer nachgebauten Adresse aus und liefert das Weiterleitungsziel. */
async function runBridge(search: string): Promise<{ target: string | null; message: string }> {
  const html = await readFile(BRIDGE_FILE, "utf8");
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1]!;
  let target: string | null = null;
  const els: Record<string, { textContent: string; href: string; hidden: boolean }> = {
    msg: { textContent: "", href: "", hidden: false }, go: { textContent: "", href: "", hidden: true },
  };
  const location = { search, replace: (u: string) => { target = u; } };
  const document = { getElementById: (id: string) => els[id] };
  new Function("location", "document", "URLSearchParams", script)(location, document, URLSearchParams);
  return { target, message: els.msg!.textContent };
}

/** Mini-Wahoo: merkt sich die PKCE-Challenge und prueft den Verifier und die Redirect-URI beim Tausch. */
async function startMockWahoo() {
  const calls: { path: string; body: string }[] = [];
  let challenge = "", authRedirect = "";
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks).toString();
    const url = new URL(req.url ?? "/", "http://x");
    calls.push({ path: url.pathname, body });
    const json = (s: number, b: unknown) => { res.writeHead(s, { "Content-Type": "application/json" }); res.end(JSON.stringify(b)); };
    if (url.pathname === "/oauth/authorize") { challenge = url.searchParams.get("code_challenge") ?? ""; authRedirect = url.searchParams.get("redirect_uri") ?? ""; return json(200, {}); }
    if (url.pathname === "/oauth/token") {
      const p = new URLSearchParams(body);
      if (createHash("sha256").update(p.get("code_verifier") ?? "").digest("base64url") !== challenge) return json(400, { error: "invalid_grant" });
      if (p.get("redirect_uri") !== authRedirect) return json(400, { error: "invalid_grant", error_description: "redirect_uri stimmt nicht" });
      return json(200, { access_token: "wa-1", refresh_token: "wr-1", expires_in: 7200, scope: "user_read workouts_read offline_data" });
    }
    json(404, {});
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return { calls, endpoints: { authorize: `${base}/oauth/authorize`, token: `${base}/oauth/token`, api: `${base}/v1` }, close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }) };
}

describe("Wahoo-Anmeldung ueber die HTTPS-Bruecke", () => {
  let srv: RunningServer, mock: Awaited<ReturnType<typeof startMockWahoo>>, dir: string;
  const api = (path: string, init: RequestInit = {}) => fetch(`${srv.origin}${path}`, { ...init, headers: { "X-RideApp-Session": srv.token, "Content-Type": "application/json", ...(init.headers ?? {}) } });
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "rideapp-bridge-"));
    mock = await startMockWahoo();
    srv = await startServer({ port: 0, dataDir: dir, staticSource, protector: new AesFileKeyProtector(join(dir, "k.key")), wahoo: new WahooClient(mock.endpoints, fetch, true) });
    await api("/api/wahoo/client", { method: "PUT", body: JSON.stringify({ clientId: "client-abc123" }) });
  });
  afterAll(async () => { await srv.close(); await mock.close(); await rm(dir, { recursive: true, force: true }); });

  it("Standard: HTTPS-Bruecke als Redirect-URI, Port im state, Tausch mit derselben Redirect-URI", async () => {
    const st = await (await api("/api/status")).json();
    expect(st.wahoo.redirectUri).toBe(DEFAULT_WAHOO_BRIDGE);
    expect(st.wahoo.redirectUri.startsWith("https://")).toBe(true);
    const { url } = await (await api("/api/wahoo/authorize", { method: "POST", body: "{}" })).json();
    await fetch(url);
    const u = new URL(url);
    expect(u.searchParams.get("redirect_uri")).toBe(DEFAULT_WAHOO_BRIDGE);
    const state = u.searchParams.get("state")!;
    expect(state).toMatch(new RegExp(`^${srv.port}\\.[A-Za-z0-9_-]{32}$`));
    // Wahoo leitet zur Bruecke, die Bruecke zu RideApp
    const { target } = await runBridge(`?code=abcdefgh123&state=${encodeURIComponent(state)}&evil=1`);
    expect(target).toBe(`http://127.0.0.1:${srv.port}/wahoo/callback?code=abcdefgh123&state=${encodeURIComponent(state)}`);
    const done = await fetch(target!, { redirect: "manual" });
    expect(done.headers.get("location")).toBe("/?wahoo=connected");
    expect(new URLSearchParams(mock.calls.find((c) => c.path === "/oauth/token")!.body).get("redirect_uri")).toBe(DEFAULT_WAHOO_BRIDGE);
  });

  it("Bruecke leitet nur an 127.0.0.1 weiter und nur mit gueltigem state", async () => {
    expect((await runBridge("?code=x&state=kaputt")).target).toBeNull();
    expect((await runBridge("?code=x&state=80.aaaaaaaaaaaaaaaaaaaa")).target).toBeNull(); // Port < 1024
    expect((await runBridge("?code=x&state=5178.aaaa")).target).toBeNull(); // zu kurz
    expect((await runBridge("?code=x&state=5178.aaaaaaaaaaaaaaaaaaaa@evil.com")).target).toBeNull();
    const ok = await runBridge("?error=access_denied&state=5178.aaaaaaaaaaaaaaaaaaaa");
    expect(new URL(ok.target!).host).toBe("127.0.0.1:5178");
    expect(new URL(ok.target!).searchParams.get("error")).toBe("access_denied");
  });

  it("Brueckenseite: strikte CSP passend zum Skript, keine externen Ressourcen", async () => {
    const html = await readFile(BRIDGE_FILE, "utf8");
    const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1]!;
    const hash = createHash("sha256").update(script).digest("base64");
    expect(html).toContain(`script-src 'sha256-${hash}'`);
    expect(html).toContain("default-src 'none'");
    expect(html).toContain('name="referrer" content="no-referrer"');
    expect(html).not.toMatch(/<script[^>]+src=|<link[^>]+href=|<img/i);
  });

  it("Bruecke abschaltbar oder eigene https-Adresse; unsichere Adressen abgelehnt", async () => {
    const local = await (await api("/api/wahoo/settings", { method: "PUT", body: JSON.stringify({ bridge: "" }) })).json();
    expect(local.wahoo.redirectUri).toBe(`${srv.origin}/wahoo/callback`);
    const own = await (await api("/api/wahoo/settings", { method: "PUT", body: JSON.stringify({ bridge: "https://example.org/rideapp/wahoo/" }) })).json();
    expect(own.wahoo.redirectUri).toBe("https://example.org/rideapp/wahoo/");
    for (const bad of ["http://example.org/x", "https://example.org/x?a=1", "https://user:pw@example.org/", "kein url"]) {
      expect((await api("/api/wahoo/settings", { method: "PUT", body: JSON.stringify({ bridge: bad }) })).status).toBe(400);
    }
  });
});
