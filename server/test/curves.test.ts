import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/store";
import { CurveStore } from "../src/curves";
import { startCommunityServer, MAX_CURVE_SEC } from "../src/app";

const ADMIN = "c".repeat(40);
const DAY = 86_400_000;

/** Fahrt-Details wie von core/rideDetail erzeugt */
const detail = (clientId: string, startedAt: number, o: Record<string, unknown> = {}) => ({
  clientId, startedAt, name: `Fahrt ${clientId}`, category: "sweetspot", kind: "indoor",
  durationSec: 3600, distanceKm: 31.3, gainM: 313, workKj: 726, avgPower: 202, maxPower: 612, np: 220, if: 0.88, tss: 72, avgSpeed: 31.2, avgCadence: 89,
  zones: [600, 1200, 900, 700, 150, 40, 10],
  efforts: [{ sec: 60, watts: 400, best90: 420 }, { sec: 300, watts: 300, best90: 290 }, { sec: 1200, watts: 260, best90: null }],
  ...o,
});

describe("Verläufe (Leistung, Kadenz, HF) – privat, Verbundene nur mit Freigabe", () => {
  let dir: string, base: string, close: () => Promise<void>, store: Store, curves: CurveStore;
  const now = Date.UTC(2026, 11, 22, 12);
  const call = async (path: string, init: RequestInit & { token?: string; cookie?: string } = {}) => {
    const { token, cookie, ...rest } = init;
    const headers: Record<string, string> = { "Content-Type": "application/json", ...(rest.headers as Record<string, string> ?? {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (cookie) headers.Cookie = cookie;
    if ((rest.method ?? "GET") !== "GET") headers.Origin = base;
    const r = await fetch(`${base}${path}`, { ...rest, headers });
    let body: Record<string, any> = {};
    try { body = JSON.parse(await r.text()); } catch { /* leer */ }
    return { status: r.status, body, headers: r.headers };
  };
  const joinAs = async (name: string) => {
    const code = (await call("/v1/admin/invites", { method: "POST", body: JSON.stringify({ maxUses: 1 }), headers: { "X-Admin-Token": ADMIN } })).body.code;
    return (await call("/v1/join", { method: "POST", body: JSON.stringify({ invite: code, displayName: name }) })).body as { token: string; communityId: string; publicId: string };
  };
  const login = async (token: string) => {
    const { code } = (await call("/v1/web/pair", { method: "POST", token, body: "{}" })).body;
    const r = await call("/web/api/login", { method: "POST", body: JSON.stringify({ code }) });
    return /^([^;]+)/.exec(r.headers.get("set-cookie")!)![1]!;
  };
  const put = (token: string, items: unknown[]) => call("/v1/details", { method: "PUT", token, body: JSON.stringify({ items }) });
  const share = (token: string, id: string, startedAt: number) => call(`/v1/activities/${id}`, { method: "PUT", token, body: JSON.stringify({
    startedAt, name: "Geteilt", category: "sweetspot", kind: "indoor", durationSec: 3600, distanceKm: 31, gainM: 300, avgPower: 200, np: 220, tss: 70, drops: 10 }) });
  const follow = (token: string, publicId: string) => call(`/v1/follow/${publicId}`, { method: "PUT", token });

  /** Verlauf wie core/packCurves: n Sekunden, Kanaele als Base64 */
  const b64 = (n: number, bytes: number, fill = 7) => Buffer.alloc(n * bytes, fill).toString("base64");
  const curve = (clientId: string, sec: number, o: Record<string, unknown> = {}) => ({ v: 1, clientId, startedAt: now - DAY, sec, p: b64(sec, 2), c: b64(sec, 1), s: b64(sec, 2), e: b64(sec, 2), ...o });
  const putCurve = (token: string, c: { clientId: string }) => call(`/v1/curves/${c.clientId}`, { method: "PUT", token, body: JSON.stringify(c) });

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "rideapp-curves-"));
    store = new Store(join(dir, "community.json"));
    curves = new CurveStore(join(dir, "curves"));
    const s = await startCommunityServer({ store, curves, adminToken: ADMIN, port: 0, now: () => now, rateLimitPerMin: 1000, authLimitPerMin: 1000 });
    base = `http://127.0.0.1:${s.port}`; close = s.close;
  });
  afterAll(async () => { await close(); await rm(dir, { recursive: true, force: true }); });

  it("eigene Verläufe mit HF; Verbundene nur bei geteilter Fahrt und Freigabe, HF nur mit eigener Freigabe", async () => {
    const a = await joinAs("Anna"), b = await joinAs("Ben"), c = await joinAs("Cara");
    await put(a.token, [detail("ride-curv-0001", now - DAY), detail("ride-curv-0002", now - 2 * DAY)]);
    await share(a.token, "ride-curv-0001", now - DAY);
    await follow(a.token, b.publicId); await follow(b.token, a.publicId);
    // ohne Details erst 409; mit Details ok
    expect((await putCurve(a.token, curve("ride-ohne-0009", 60))).status).toBe(409);
    expect((await putCurve(a.token, curve("ride-curv-0001", 60, { h: b64(60, 1, 140), shared: true, sharedHr: false }))).body).toEqual({ ok: true, stored: true });
    expect((await putCurve(a.token, curve("ride-curv-0002", 60, { shared: true }))).status).toBe(200);
    expect((await call("/v1/curves", { token: a.token })).body.ids.sort()).toEqual(["ride-curv-0001", "ride-curv-0002"]);
    // auf der Platte: Ordner = Hash, nicht die Community-ID
    const folders = await readdir(join(dir, "curves"));
    expect(folders.join()).not.toContain(a.communityId);

    const ca = await login(a.token), cb = await login(b.token), cc = await login(c.token);
    const own = await call(`/web/api/rides/${a.publicId}/ride-curv-0001/curves`, { cookie: ca });
    expect(own.body).toMatchObject({ own: true, curves: { v: 1, sec: 60, h: b64(60, 1, 140) } });
    expect(own.body.curves.shared).toBeUndefined();
    // Ben verbunden, Fahrt geteilt, Verlauf freigegeben – aber ohne HF
    const ben = await call(`/web/api/rides/${a.publicId}/ride-curv-0001/curves`, { cookie: cb });
    expect(ben.body.own).toBe(false);
    expect(ben.body.curves.p).toBe(b64(60, 2));
    expect(ben.body.curves.h).toBeUndefined();
    // HF freigegeben -> Ben sieht sie
    await putCurve(a.token, curve("ride-curv-0001", 60, { h: b64(60, 1, 140), shared: true, sharedHr: true }));
    expect((await call(`/web/api/rides/${a.publicId}/ride-curv-0001/curves`, { cookie: cb })).body.curves.h).toBe(b64(60, 1, 140));
    // nicht fuer Verbundene freigegeben -> null; nicht geteilte Fahrt / nicht verbunden -> 404
    await putCurve(a.token, curve("ride-curv-0001", 60, { shared: false }));
    expect((await call(`/web/api/rides/${a.publicId}/ride-curv-0001/curves`, { cookie: cb })).body).toEqual({ curves: null, own: false });
    expect((await call(`/web/api/rides/${a.publicId}/ride-curv-0002/curves`, { cookie: cb })).status).toBe(404);
    expect((await call(`/web/api/rides/${a.publicId}/ride-curv-0001/curves`, { cookie: cc })).status).toBe(404);
    // einzeln loeschen; Details loeschen nimmt die Verlaeufe mit
    expect((await call("/v1/curves/ride-curv-0002", { method: "DELETE", token: a.token })).body).toEqual({ deleted: true });
    await call("/v1/details/ride-curv-0001", { method: "DELETE", token: a.token });
    expect((await call("/v1/curves", { token: a.token })).body.ids).toEqual([]);
    expect(await curves.ids(a.communityId)).toEqual([]);
  });

  it("prüft Verläufe streng: Version, Länge, Base64, max. 8 h, Größe; unbekannte Kanäle (GPS) verworfen", async () => {
    const a = await joinAs("Dora");
    await put(a.token, [detail("ride-chk-0001", now - DAY)]);
    for (const bad of [
      curve("ride-chk-0001", 60, { v: 2 }),
      curve("ride-chk-0001", 60, { p: b64(50, 2) }),
      curve("ride-chk-0001", 60, { c: "!!!!" + b64(60, 1).slice(4) }),
      curve("ride-chk-0001", 1.5),
      curve("ride-chk-0001", MAX_CURVE_SEC + 1),
      { v: 1, clientId: "ride-chk-0001", startedAt: now, sec: 60 },
    ]) expect((await putCurve(a.token, bad)).status).toBe(400);
    expect((await call("/v1/curves/ride-anders-01", { method: "PUT", token: a.token, body: JSON.stringify(curve("ride-chk-0001", 60)) })).status).toBe(400);
    expect((await putCurve(a.token, curve("ride-chk-0001", 60, { lat: b64(60, 4), gps: [1, 2] }))).status).toBe(200);
    const saved = JSON.stringify(await curves.get(a.communityId, "ride-chk-0001"));
    expect(saved).not.toMatch(/lat|gps/);
    // 8 h mit allen Kanaelen passt in die Grenze
    expect((await putCurve(a.token, curve("ride-chk-0001", MAX_CURVE_SEC, { h: b64(MAX_CURVE_SEC, 1) }))).status).toBe(200);
    expect((await call("/v1/curves/ride-chk-0001", { method: "PUT", body: "{}" })).status).toBe(401);
  });

  it("Austritt löscht alle Verläufe", async () => {
    const a = await joinAs("Emil");
    await put(a.token, [detail("ride-bye-0001", now - DAY)]);
    await putCurve(a.token, curve("ride-bye-0001", 30));
    expect(await curves.ids(a.communityId)).toEqual(["ride-bye-0001"]);
    expect((await call("/v1/me", { method: "DELETE", token: a.token })).status).toBe(200);
    expect(await curves.ids(a.communityId)).toEqual([]);
  });
});
