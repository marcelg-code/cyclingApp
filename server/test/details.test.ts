import { FOCUS_LABEL, KIND_LABEL, PLAN_TEMPLATES, WORKOUT_LIBRARY, createPlan, planDigest } from "../../packages/core/src/index";
import { PLAN_FOCUS, PLAN_KINDS } from "../src/app";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store, MAX_DETAILS_PER_MEMBER } from "../src/store";
import { startCommunityServer, MAX_DETAILS_PER_REQUEST } from "../src/app";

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

describe("Fahrt-Details (privat, für Verbundene bei geteilten Fahrten)", () => {
  let dir: string, base: string, close: () => Promise<void>, store: Store;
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

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "rideapp-details-"));
    store = new Store(join(dir, "community.json"));
    const s = await startCommunityServer({ store, adminToken: ADMIN, port: 0, now: () => now, rateLimitPerMin: 1000, authLimitPerMin: 1000 });
    base = `http://127.0.0.1:${s.port}`; close = s.close;
  });
  afterAll(async () => { await close(); await rm(dir, { recursive: true, force: true }); });

  it("Mitglied sieht eigene Fahrten mit Details; Fremde nur verbunden + geteilt, sonst 404", async () => {
    const a = await joinAs("Anna"), b = await joinAs("Ben"), c = await joinAs("Cara");
    expect((await put(a.token, [detail("ride-priv-0001", now - DAY), detail("ride-shrd-0002", now - 2 * DAY)])).body).toEqual({ ok: true, stored: 2 });
    await share(a.token, "ride-shrd-0002", now - 2 * DAY);

    const ca = await login(a.token), cb = await login(b.token), cc = await login(c.token);
    // eigene Liste: neueste zuerst, geteilt markiert, neue 90-Tage-Bestwerte gezaehlt
    const list = await call("/web/api/rides", { cookie: ca });
    expect(list.body.rides.map((r: { clientId: string; shared: boolean; prs: number }) => [r.clientId, r.shared, r.prs])).toEqual([["ride-priv-0001", false, 1], ["ride-shrd-0002", true, 1]]);
    expect(JSON.stringify(list.body)).not.toMatch(/RA-|token|weight|ftp/i);
    expect(list.body.rides[0]).toMatchObject({ if: 0.88, zones: [600, 1200, 900, 700, 150, 40, 10] }); // Zonen-Balken in der Kachel
    expect((await call("/web/api/rides?all=1", { cookie: ca })).body.rides).toHaveLength(2);
    const own = await call(`/web/api/rides/${a.publicId}/ride-priv-0001`, { cookie: ca });
    expect(own.status).toBe(200);
    expect(own.body).toMatchObject({ isMe: true, detail: { clientId: "ride-priv-0001", zones: [600, 1200, 900, 700, 150, 40, 10] } });
    expect(own.body.detail.updatedAt).toBeUndefined();

    // Ben folgt nur einseitig -> nichts
    await follow(b.token, a.publicId);
    expect((await call(`/web/api/rides/${a.publicId}/ride-shrd-0002`, { cookie: cb })).status).toBe(404);
    // gegenseitig = verbunden -> geteilte Fahrt ja, private nein (gleiche Antwort wie „gibt es nicht“)
    await follow(a.token, b.publicId);
    expect((await call(`/web/api/rides/${a.publicId}/ride-shrd-0002`, { cookie: cb })).body).toMatchObject({ isMe: false, detail: { clientId: "ride-shrd-0002" } });
    const priv = await call(`/web/api/rides/${a.publicId}/ride-priv-0001`, { cookie: cb });
    expect(priv.status).toBe(404);
    expect(priv.body.error).toBe((await call(`/web/api/rides/${a.publicId}/ride-gibt-nicht`, { cookie: cb })).body.error);
    // Cara nicht verbunden -> nichts; die Liste zeigt immer nur die eigenen
    expect((await call(`/web/api/rides/${a.publicId}/ride-shrd-0002`, { cookie: cc })).status).toBe(404);
    expect((await call("/web/api/rides", { cookie: cb })).body.rides).toEqual([]);
    // Feed: „Details“ nur, wo der Betrachter sie oeffnen darf
    const feedB = await call("/web/api/feed", { cookie: cb });
    expect(feedB.body.items.find((i: { activity?: { clientId: string } }) => i.activity?.clientId === "ride-shrd-0002").details).toBe(true);
    const feedC = await call("/web/api/feed", { cookie: cc });
    expect(feedC.body.items.find((i: { activity?: { clientId: string } }) => i.activity?.clientId === "ride-shrd-0002").details).toBeUndefined();
    // HF: eigene immer, fuer Verbundene nur mit Freigabe; aeltere Apps (ohne Kennzeichen) schicken HF nur mit Freigabe
    const see = async (o: Record<string, unknown>) => {
      await put(a.token, [detail("ride-shrd-0002", now - DAY, { avgHr: 142, maxHr: 170, ...o })]);
      const get = async (cookie: string) => (await call(`/web/api/rides/${a.publicId}/ride-shrd-0002`, { cookie })).body.detail;
      return { own: await get(ca), other: await get(cb) };
    };
    const hz = [300, 1200, 1500, 500, 100];
    for (const o of [{ hrZones: hz, hrShared: false }, { hrZones: hz }]) {
      const r = await see(o);
      expect(r.own).toMatchObject({ avgHr: 142, hrZones: hz });
      expect(JSON.stringify(r.other)).not.toMatch(/hr(Zones|Shared)|avgHr|maxHr/i);
    }
    expect((await see({ hrZones: hz, hrShared: true })).other).toMatchObject({ avgHr: 142, hrZones: hz });
    expect((await see({})).other).toMatchObject({ avgHr: 142 });
    // Web-Zugang bleibt nur lesend
    expect((await call("/web/api/rides", { method: "DELETE", cookie: ca })).status).toBe(405);
  });

  it("prüft Eingaben streng: unbekannte Felder weg, falsche Werte/Intervalle 400, max. Anzahl je Anfrage", async () => {
    const a = await joinAs("Dora");
    const r = await put(a.token, [detail("ride-xtra-0001", now, { weightKg: 75, ftp: 250, lat: 48.1, stream: [1, 2] })]);
    expect(r.status).toBe(200);
    const saved = JSON.stringify(store.detailsOf(store.data.members[a.communityId]!));
    expect(saved).not.toMatch(/weightKg|ftp|lat|stream/);
    for (const bad of [
      detail("ride-bad-0001", now, { zones: [1, 2, 3] }),
      detail("ride-bad-0002", now, { efforts: [{ sec: 7, watts: 100, best90: null }] }),
      detail("ride-bad-0003", now, { efforts: [{ sec: 60, watts: 100, best90: null }, { sec: 60, watts: 90, best90: null }] }),
      detail("ride-bad-0004", now, { avgPower: -1 }),
      detail("ride-bad-0006", now, { hrZones: [1, 2, 3, 4, 5, 6, 7] }),
      detail("ride-bad-0007", now, { efforts: [{ sec: 7300, watts: 100, best90: null }] }),
      detail("../../etc", now),
      detail("ride-bad-0005", now + 3 * DAY),
    ]) expect((await put(a.token, [bad])).status).toBe(400);
    const many = Array.from({ length: MAX_DETAILS_PER_REQUEST + 1 }, (_, i) => detail(`ride-many-${String(i).padStart(4, "0")}`, now - i * DAY));
    expect((await put(a.token, many)).status).toBe(400);
    expect((await call("/v1/details", { method: "PUT", body: JSON.stringify({ items: [] }) })).status).toBe(401); // ohne Zugang
  });

  it("aktualisieren, einzeln/alle löschen, Austritt löscht alles; Alter und Anzahl begrenzt", async () => {
    const a = await joinAs("Emil");
    const m = () => store.data.members[a.communityId]!;
    await put(a.token, [detail("ride-upd-0001", now - DAY), detail("ride-old-0001", now - 401 * DAY)]);
    expect(store.detailsOf(m()).map((d) => d.clientId)).toEqual(["ride-upd-0001"]); // > 400 Tage faellt weg
    await put(a.token, [detail("ride-upd-0001", now - DAY, { name: "Neu" })]);
    expect(store.detailsOf(m())).toHaveLength(1);
    expect(store.detailsOf(m())[0]!.name).toBe("Neu");
    expect((await call("/v1/details", { token: a.token })).body.ids).toEqual(["ride-upd-0001"]);
    expect((await call("/v1/details/ride-upd-0001", { method: "DELETE", token: a.token })).body.deleted).toBe(1);
    await put(a.token, [detail("ride-del-0001", now), detail("ride-del-0002", now)]);
    expect((await call("/v1/details", { method: "DELETE", token: a.token })).body.deleted).toBe(2);
    expect(store.data.details[a.communityId]).toBeUndefined();

    // Anzahl begrenzt (aelteste fallen weg)
    for (let i = 0; i < MAX_DETAILS_PER_MEMBER + 10; i += 25) {
      await put(a.token, Array.from({ length: 25 }, (_, k) => detail(`ride-cap-${String(i + k).padStart(4, "0")}`, now - (i + k) * 3600_000)));
    }
    expect(store.detailsOf(m())).toHaveLength(MAX_DETAILS_PER_MEMBER);
    expect(store.detailsOf(m())[0]!.clientId).toBe("ride-cap-0000");

    await call("/v1/me", { method: "DELETE", token: a.token });
    expect(store.data.details[a.communityId]).toBeUndefined();
    await store.save();
    expect(await readFile(join(dir, "community.json"), "utf8")).not.toContain(a.communityId);
  });

  it("Persoenliche Statistik: nur fuer sich selbst, strikt geprueft, loeschbar, Austreten loescht", async () => {
    const a = await joinAs("Stats-A"), b = await joinAs("Stats-B");
    const stats = (days: unknown[] = [{ d: "2026-12-20", k: "i", n: 2, sec: 5400, km: 40, hm: 250, kj: 1000 }, { d: "2026-12-21", k: "o", n: 1, sec: 10800, km: 80, hm: 1200, kj: 2000 }]) => ({
      v: 1, level: 7, title: "Kettenblatt", drops: 12345, progress: 0.4, toNext: 800, fun: [{ singular: "Brezn", plural: "Brezn", icon: "🥨", basis: "kcal", per: 220 }],
      mountain: { name: "Zugspitze", heightM: 2962, icon: "⛰️" }, days, weightKg: 75, ftp: 250 });
    const putS = (token: string, body: unknown) => call("/v1/stats", { method: "PUT", token, body: JSON.stringify(body) });
    expect((await putS(a.token, stats())).status).toBe(200);
    const ca = await login(a.token), cb = await login(b.token);
    const got = (await call("/web/api/stats", { cookie: ca })).body.stats;
    expect(got).toMatchObject({ level: 7, mountain: { name: "Zugspitze" }, days: [{ d: "2026-12-20", k: "i" }, { d: "2026-12-21", k: "o" }] });
    expect(JSON.stringify(got)).not.toMatch(/weight|ftp/); // Unbekanntes verworfen
    expect((await call("/web/api/stats", { cookie: cb })).body.stats).toBeNull(); // B sieht nur eigene (keine)
    expect((await call("/web/api/stats")).status).toBe(401);
    expect((await call("/v1/stats", { method: "PUT", body: JSON.stringify(stats()) })).status).toBe(401);
    // strikte Pruefung
    expect((await putS(a.token, stats([{ d: "20.12.2026", k: "i", n: 1, sec: 1, km: 1, hm: 1, kj: 1 }]))).status).toBe(400);
    expect((await putS(a.token, stats([{ d: "2026-12-20", k: "x", n: 1, sec: 1, km: 1, hm: 1, kj: 1 }]))).status).toBe(400);
    expect((await putS(a.token, stats([{ d: "2026-12-20", k: "i", n: 1, sec: -5, km: 1, hm: 1, kj: 1 }]))).status).toBe(400);
    expect((await putS(a.token, { ...stats(), fun: [] })).status).toBe(400);
    // v2: TSS, Zonen je Tag, Wochenziel
    const v2 = { ...stats([{ d: "2026-12-20", k: "i", n: 1, sec: 3600, km: 30, hm: 100, kj: 700, tss: 55.4, z: [600, 1200, 1800, 0, 0, 0, 0] }]), v: 2, goal: { metric: "hours", value: 5 } };
    expect((await putS(a.token, v2)).status).toBe(200);
    expect((await call("/web/api/stats", { cookie: ca })).body.stats).toMatchObject({ goal: { metric: "hours", value: 5 }, days: [{ tss: 55, z: [600, 1200, 1800, 0, 0, 0, 0] }] });
    const day = (o: object) => stats([{ d: "2026-12-20", k: "i", n: 1, sec: 1, km: 1, hm: 1, kj: 1, ...o }]);
    expect((await putS(a.token, day({ z: [1, 2, 3] }))).status).toBe(400);
    expect((await putS(a.token, day({ z: [1, 2, 3, 4, 5, 6, -7] }))).status).toBe(400);
    expect((await putS(a.token, day({ tss: 99_999 }))).status).toBe(400);
    expect((await putS(a.token, { ...stats(), goal: { metric: "watt", value: 5 } })).status).toBe(400);
    // v3: Bestwerte
    const best = (o: object = {}) => ({ w: 250, d: "2026-12-20", r: "ride-0001", ...o });
    const bests = (all: object, recent: object[] = [], sec = 1200) => putS(a.token, { ...stats(), bests: [{ sec, all, recent }] });
    expect((await bests(best({ wkg: 3.3, o: true }), [best()])).status).toBe(200);
    expect((await call("/web/api/stats", { cookie: ca })).body.stats.bests).toEqual([{ sec: 1200, all: { w: 250, d: "2026-12-20", r: "ride-0001", o: true }, recent: [best()] }]);
    expect((await bests(best({ w: 9999 }))).status).toBe(400);
    expect((await bests(best({ d: "gestern" }))).status).toBe(400);
    expect((await bests(best({ r: "../x" }))).status).toBe(400);
    expect((await bests(best(), [], 90_000)).status).toBe(400);
    expect((await bests(best(), new Array(41).fill(best()))).status).toBe(400);
    // v4: naechste Einheiten des Trainingsplans – jede Vorlage der App passt durch die Pruefung
    const putPlan = (plan: unknown) => putS(a.token, { ...stats(), plan });
    const sess = (o: object = {}) => ({ d: "2027-01-05", k: "vo2", n: "VO2max 5×4", min: 65, tss: 80, s: "open", p: [50, 110, 50], ...o });
    const plan = (o: object = {}) => ({ name: "FTP steigern", icon: "📈", start: "2027-01-04", upTo: "2027-02-07", focus: ["build", "recovery"], sessions: [sess()], ...o });
    expect((await putPlan(plan({ ftpAtStart: 250, sessions: [sess({ rideId: "x", watts: 300 })] }))).status).toBe(200);
    expect((await call("/web/api/stats", { cookie: ca })).body.stats.plan).toEqual(plan());
    expect((await call("/web/api/stats", { cookie: cb })).body.stats).toBeNull();
    for (const bad of [null, "x", plan({ focus: [] }), plan({ focus: ["egal"] }), plan({ start: "2027-02-31" }), plan({ start: "9999-01-01" }), plan({ name: "x".repeat(81) }), plan({ sessions: new Array(43).fill(sess()) }),
      plan({ sessions: [sess({ k: "constructor" })] }), plan({ sessions: [sess({ s: "egal" })] }), plan({ sessions: [sess({ p: new Array(49).fill(50) })] }), plan({ sessions: [sess({ p: [-1] })] }), plan({ sessions: [sess({ min: 5000 })] })])
      expect((await putPlan(bad)).status, JSON.stringify(bad)?.slice(0, 80)).toBe(400);
    // Pause: Zeitraum ohne Grund, offenes Ende erlaubt; Unfug abgelehnt
    for (const pause of [{ from: "2027-01-05" }, { from: "2027-01-05", to: "2027-01-12" }]) {
      expect((await putPlan(plan({ pause: { ...pause, reason: "ill" }, focus: ["build", "pause"], sessions: [sess({ s: "paused" })] }))).status).toBe(200);
      expect((await call("/web/api/stats", { cookie: ca })).body.stats.plan).toEqual(plan({ pause, focus: ["build", "pause"], sessions: [sess({ s: "paused" })] }));
    }
    for (const bad of ["x", {}, { from: "gestern" }, { from: "2027-01-05", to: "x" }]) expect((await putPlan(plan({ pause: bad }))).status, JSON.stringify(bad)).toBe(400);
    expect([...PLAN_KINDS].sort()).toEqual(Object.keys(KIND_LABEL).sort());
    expect([...PLAN_FOCUS].sort()).toEqual(Object.keys(FOCUS_LABEL).sort());
    for (const t of PLAN_TEMPLATES) {
      const made = createPlan({ id: "p", template: t, level: t.levels[0]!, daysPerWeek: 7, weeks: 16, start: now, ftp: 250, lib: WORKOUT_LIBRARY });
      expect((await putPlan(planDigest(made, [], WORKOUT_LIBRARY))).status, t.id).toBe(200);
    }
    // grosse Historie (≈ 15 Jahre) passt, mehr nicht
    const many = Array.from({ length: 5500 }, (_, i) => ({ d: `20${String(10 + Math.floor(i / 366)).padStart(2, "0")}-01-01`, k: i % 2 ? "i" : "o", n: 1, sec: 3600, km: 30.5, hm: 300, kj: 700, tss: 65, z: [1200, 1200, 600, 300, 180, 60, 60] }));
    expect((await putS(a.token, stats(many))).status).toBe(200);
    expect((await putS(a.token, stats([...many, many[0]]))).status).toBe(400);
    // Web darf nicht schreiben, Loeschen wirkt
    expect((await call("/web/api/stats", { method: "DELETE", cookie: ca })).status).toBe(405);
    expect((await call("/v1/stats", { method: "DELETE", token: a.token })).body).toEqual({ deleted: true });
    expect((await call("/web/api/stats", { cookie: ca })).body.stats).toBeNull();
    await putS(a.token, stats());
    await call("/v1/me", { method: "DELETE", token: a.token });
    expect(store.data.stats?.[a.communityId]).toBeUndefined();
  });
});
