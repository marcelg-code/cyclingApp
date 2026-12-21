import { createServer, type IncomingMessage } from "node:http";
import type { StravaEndpoints } from "../src/strava";

export interface Recorded { method: string; path: string; headers: IncomingMessage["headers"]; body: string }

/** Nachbau der benoetigten Strava-Endpunkte fuer Ende-zu-Ende-Tests (kein Netzverkehr nach aussen). */
export async function startMockStrava() {
  const calls: Recorded[] = [];
  let tokenCounter = 0;
  let expiresIn = 21600;
  let uploadPolls = 0;
  let duplicateNext = false;

  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks).toString("utf8");
    const url = new URL(req.url ?? "/", "http://x");
    calls.push({ method: req.method ?? "", path: url.pathname, headers: req.headers, body });
    const json = (status: number, b: unknown) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(b)); };

    if (url.pathname === "/oauth/token") {
      const p = new URLSearchParams(body);
      if (p.get("client_secret") !== "a".repeat(40)) return json(401, { message: "Bad Request", errors: [{ field: "client_secret", code: "invalid" }] });
      tokenCounter++;
      return json(200, {
        token_type: "Bearer", access_token: `access-${tokenCounter}`, refresh_token: `refresh-${tokenCounter}`,
        expires_at: Math.floor(Date.now() / 1000) + expiresIn, expires_in: expiresIn,
        athlete: p.get("grant_type") === "authorization_code" ? { id: 4711, firstname: "Marcel", lastname: "Geheim", city: "Geheim", weight: 75 } : undefined,
      });
    }
    if (url.pathname === "/oauth/revoke") return json(200, {});
    if (url.pathname === "/api/v3/uploads" && req.method === "POST") {
      if (!req.headers.authorization?.startsWith("Bearer access-")) return json(401, { message: "Authorization Error" });
      uploadPolls = 0;
      if (duplicateNext) { duplicateNext = false; return json(201, { id: 99, id_str: "99", status: "There was an error processing your activity.", error: "activity.tcx duplicate of <a href='/activities/123'>activity 123</a>", activity_id: null }); }
      return json(201, { id: 555, id_str: "555", status: "Your activity is still being processed.", error: null, activity_id: null });
    }
    if (url.pathname === "/api/v3/uploads/555") {
      uploadPolls++;
      return uploadPolls < 2
        ? json(200, { id: 555, id_str: "555", status: "Your activity is still being processed.", error: null, activity_id: null })
        : json(200, { id: 555, id_str: "555", status: "Your activity is ready.", error: null, activity_id: 98765 });
    }
    if (url.pathname.startsWith("/api/v3/activities/") && req.method === "PUT") return json(200, { id: 98765 });
    json(404, { message: "not found" });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const endpoints: StravaEndpoints = { authorize: `${base}/oauth/authorize`, token: `${base}/oauth/token`, revoke: `${base}/oauth/revoke`, api: `${base}/api/v3` };
  return {
    endpoints, calls,
    setExpiresIn: (s: number) => { expiresIn = s; },
    duplicateOnNextUpload: () => { duplicateNext = true; },
    close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }),
  };
}
