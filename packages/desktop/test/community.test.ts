import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AesFileKeyProtector } from "../src/secrets";
import { startServer, type RunningServer } from "../src/server";
import { CommunityClient, normalizeCommunityUrl } from "../src/community";
import { Store } from "../../../server/src/store";
import { startCommunityServer } from "../../../server/src/app";
import { CurveStore } from "../../../server/src/curves";
import type { StaticSource } from "../src/static";

const staticSource: StaticSource = { async get() { return null; } };
const ADMIN = "b".repeat(40);
const activity = { startedAt: Date.now() - 3600_000, name: "Sweet Spot", category: "sweetspot", kind: "indoor", durationSec: 3600, distanceKm: 30, gainM: 100, avgPower: 200, np: 215, tss: 70, drops: 900, avgHr: 142, wkg: 2.67, weightKg: 75, lat: 47.9 };

describe("Community ueber den lokalen Dienst", () => {
  let srv: RunningServer, cs: Awaited<ReturnType<typeof startCommunityServer>>, store: Store, dir: string, base: string;
  const curves = new CurveStore(null);
  const api = (path: string, init: RequestInit = {}) => fetch(`${srv.origin}${path}`, { ...init, headers: { "X-RideApp-Session": srv.token, "Content-Type": "application/json", ...(init.headers ?? {}) } });
  const invite = async () => (await (await fetch(`${base}/v1/admin/invites`, { method: "POST", headers: { "Content-Type": "application/json", "X-Admin-Token": ADMIN }, body: "{}" })).json()).code as string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "rideapp-comm-"));
    store = new Store(null);
    cs = await startCommunityServer({ store, curves, adminToken: ADMIN, port: 0, rateLimitPerMin: 1000 });
    base = `http://127.0.0.1:${cs.port}`;
    srv = await startServer({ port: 0, dataDir: dir, staticSource, protector: new AesFileKeyProtector(join(dir, "k.key")), community: new CommunityClient() });
  });
  afterAll(async () => { await srv.close(); await cs.close(); await rm(dir, { recursive: true, force: true }); });

  it("nur https bzw. lokales http als Community-Adresse", () => {
    expect(normalizeCommunityUrl("https://community.example.org/")).toBe("https://community.example.org");
    expect(normalizeCommunityUrl("http://127.0.0.1:5280")).toBe("http://127.0.0.1:5280");
    for (const bad of ["http://community.example.org", "ftp://x", "https://u:p@x.org", "https://x.org/?a=1", "kein url"]) expect(() => normalizeCommunityUrl(bad)).toThrow();
  });

  it("Beitritt: Token bleibt im Dienst (verschluesselt), Seite bekommt Community-ID und einmalig den Wiederherstellungscode", async () => {
    const st0 = await (await api("/api/community/status")).json();
    expect(st0).toMatchObject({ joined: false, communityId: null, settings: { shareRides: false, shareHr: false } });
    expect((await api("/api/community/join", { method: "POST", body: JSON.stringify({ url: "http://evil.example.org", invite: "x", displayName: "M" }) })).status).toBe(400);
    const r = await api("/api/community/join", { method: "POST", body: JSON.stringify({ url: base, invite: await invite(), displayName: "Marcel", avatar: { emoji: "🚴", color: "#33d17a" } }) });
    const body = await r.json();
    expect(r.status).toBe(200);
    expect(body.communityId).toMatch(/^RA-/);
    expect(body.recoveryCode).toMatch(/^[0-9A-Z]{5}(-[0-9A-Z]{5}){4}$/);
    expect(JSON.stringify(body)).not.toMatch(/token/i);
    const st = await (await api("/api/status")).json();
    expect(st.community).toMatchObject({ joined: true, communityId: body.communityId });
    const file = await readFile(join(dir, "community.secrets.json"), "utf8");
    expect(file).not.toContain(body.communityId); // verschluesselt
    expect((await api("/api/community/join", { method: "POST", body: JSON.stringify({ url: base, invite: "x", displayName: "M" }) })).status).toBe(409);
  });

  it("Teilen nur nach Freigabe; HF, W/kg und Fremdfelder werden im Dienst entfernt", async () => {
    const put = () => api("/api/community/activities/ride-0001-test", { method: "PUT", body: JSON.stringify(activity) });
    expect((await put()).status).toBe(409); // Standard: aus
    await api("/api/community/settings", { method: "PUT", body: JSON.stringify({ shareRides: true }) });
    expect((await put()).status).toBe(200);
    const stored = Object.values(store.data.activities)[0]![0]!;
    expect(stored).not.toHaveProperty("avgHr");
    expect(stored).not.toHaveProperty("wkg");
    expect(stored).not.toHaveProperty("weightKg");
    expect(stored).not.toHaveProperty("lat");
    await api("/api/community/settings", { method: "PUT", body: JSON.stringify({ shareHr: true }) });
    await put();
    expect(Object.values(store.data.activities)[0]![0]!.avgHr).toBe(142);
    expect((await api("/api/community/activities/ride-0002-test", { method: "PUT", body: JSON.stringify({ ...activity, kind: "import" }) })).status).toBe(409);
    expect((await api("/api/community/achievements/level:3", { method: "PUT", body: JSON.stringify({ at: Date.now(), kind: "level", icon: "⬆️", title: "Level 3" }) })).status).toBe(409);
    await api("/api/community/settings", { method: "PUT", body: JSON.stringify({ shareAchievements: true }) });
    expect((await api("/api/community/achievements/level:3", { method: "PUT", body: JSON.stringify({ at: Date.now(), kind: "level", icon: "⬆️", title: "Level 3" }) })).status).toBe(200);
    const feed = await (await api("/api/community/feed?scope=all")).json();
    expect(feed.items.map((i: { type: string }) => i.type)).toEqual(["achievement", "activity"]);
    expect((await api("/api/community/settings", { method: "PUT", body: JSON.stringify({ shareRides: "ja" }) })).status).toBe(400);
    expect((await api("/api/community/activities/ride-0001-test", { method: "DELETE" })).status).toBe(200); // Teilen zuruecknehmen geht immer
  });

  it("Fahrt-Details: nur nach Freigabe, Dienst filtert Fremdfelder und HF (ohne Freigabe), Ausschalten löscht auf dem Server", async () => {
    const d = { clientId: "ride-det-0001", startedAt: Date.now() - 3600_000, name: "Details", category: "sweetspot", kind: "indoor", durationSec: 3600, distanceKm: 30,
      gainM: 100, workKj: 700, avgPower: 200, maxPower: 600, np: 215, if: 0.86, tss: 70, avgSpeed: 30, avgCadence: 88, avgHr: 142, maxHr: 170, hrZones: [300, 1200, 1500, 500, 100], hrShared: true,
      zones: [600, 1200, 900, 700, 150, 40, 10], efforts: [{ sec: 60, watts: 400, best90: 420, extra: "x" }], weightKg: 75, ftp: 250, lat: 47.9, wkg: 2.7 };
    const put = (items: unknown[]) => api("/api/community/details", { method: "PUT", body: JSON.stringify({ items }) });
    await api("/api/community/settings", { method: "PUT", body: JSON.stringify({ shareHr: false }) });
    expect((await put([d])).status).toBe(409); // Standard: aus
    await api("/api/community/settings", { method: "PUT", body: JSON.stringify({ shareDetails: true }) });
    expect((await put([d])).status).toBe(200);
    const raw = JSON.stringify(store.data.details);
    for (const leak of ["weightKg", "ftp", "lat", "wkg", "avgHr", "maxHr", "hrZones", "hrShared", "extra"]) expect(raw).not.toContain(leak);
    // HF-Verlauf freigegeben: HF fuers eigene Handy, aber nicht fuer Verbundene – auch wenn die Seite es anders behauptet
    await api("/api/community/settings", { method: "PUT", body: JSON.stringify({ shareCurves: true, shareCurvesHr: true }) });
    await put([d]);
    expect(Object.values(store.data.details)[0]![0]).toMatchObject({ avgHr: 142, hrZones: [300, 1200, 1500, 500, 100], hrShared: false });
    await api("/api/community/settings", { method: "PUT", body: JSON.stringify({ shareCurves: false, shareCurvesHr: false, shareHr: true }) });
    const many = [5, 15, 30, 60, 300, 600, 1200, 1800, 3600, 5400, 7200, 9000].map((sec) => ({ sec, watts: 200, best90: null }));
    await put([{ ...d, efforts: many }]);
    expect(Object.values(store.data.details)[0]![0]).toMatchObject({ avgHr: 142, maxHr: 170, hrShared: true, efforts: many });
    expect((await (await api("/api/community/details")).json()).ids).toEqual(["ride-det-0001"]);
    expect((await put(Array.from({ length: 26 }, () => d))).status).toBe(400);
    expect((await api("/api/community/details/ride-det-0001", { method: "DELETE" })).status).toBe(200);
    await put([d]);
    // ausschalten -> alle Details sofort vom Server
    await api("/api/community/settings", { method: "PUT", body: JSON.stringify({ shareDetails: false }) });
    expect(Object.keys(store.data.details)).toEqual([]);
    expect((await put([d])).status).toBe(409);
  });

  it("Verläufe: nur mit Details + eigener Freigabe, HF nur mit HF-Häkchen, Sichtbarkeit legt der Dienst fest, Ausschalten löscht", async () => {
    const sec = 30, b64 = (bytes: number) => Buffer.alloc(sec * bytes, 9).toString("base64");
    const d = { clientId: "ride-crv-0001", startedAt: Date.now() - 3600_000, name: "Verlauf", category: "sweetspot", kind: "indoor", durationSec: sec, distanceKm: 0.3,
      gainM: 0, workKj: 6, avgPower: 200, maxPower: 300, np: 210, if: 0.8, tss: 1, avgSpeed: 30, zones: [0, 30, 0, 0, 0, 0, 0], efforts: [] };
    const c = { v: 1, clientId: "ride-crv-0001", startedAt: d.startedAt, sec, p: b64(2), c: b64(1), s: b64(2), e: b64(2), h: b64(1), lat: b64(4), shared: true, sharedHr: true };
    const put = (body: unknown = c) => api("/api/community/curves/ride-crv-0001", { method: "PUT", body: JSON.stringify(body) });
    const me = () => Object.keys(store.data.members).find((id) => store.detailsOf(store.data.members[id]!).length > 0)!;
    await api("/api/community/settings", { method: "PUT", body: JSON.stringify({ shareDetails: true, shareHr: false }) });
    await api("/api/community/details", { method: "PUT", body: JSON.stringify({ items: [d] }) });
    expect((await put()).status).toBe(409); // Standard: aus
    await api("/api/community/settings", { method: "PUT", body: JSON.stringify({ shareCurves: true }) });
    expect((await put()).status).toBe(200);
    let saved = (await curves.get(me(), "ride-crv-0001"))!;
    // ohne HF-Haekchen keine HF, kein GPS; die Seite kann sich nicht selbst fuer Verbundene freigeben
    expect(saved).toMatchObject({ shared: false, sharedHr: false });
    expect(saved.h).toBeUndefined();
    expect(JSON.stringify(saved)).not.toContain("lat");
    await api("/api/community/settings", { method: "PUT", body: JSON.stringify({ shareCurvesHr: true, curvesConnected: true }) });
    await put();
    saved = (await curves.get(me(), "ride-crv-0001"))!;
    expect(saved).toMatchObject({ shared: true, sharedHr: false, h: b64(1) }); // HF fuer Verbundene erst mit „HF teilen“
    await api("/api/community/settings", { method: "PUT", body: JSON.stringify({ shareHr: true }) });
    await put();
    expect((await curves.get(me(), "ride-crv-0001"))!.sharedHr).toBe(true);
    expect((await (await api("/api/community/curves")).json()).ids).toEqual(["ride-crv-0001"]);
    expect((await api("/api/community/curves/ride-anders-0001", { method: "PUT", body: JSON.stringify(c) })).status).toBe(400);
    // HF-Verlauf aus -> Verlaeufe geloescht (App laedt ohne HF neu); Verlaeufe aus -> geloescht und gesperrt
    await api("/api/community/settings", { method: "PUT", body: JSON.stringify({ shareCurvesHr: false }) });
    expect(await curves.ids(me())).toEqual([]);
    await put();
    await api("/api/community/settings", { method: "PUT", body: JSON.stringify({ shareCurves: false }) });
    expect(await curves.ids(me())).toEqual([]);
    expect((await put()).status).toBe(409);
    await api("/api/community/settings", { method: "PUT", body: JSON.stringify({ shareDetails: false, shareHr: false, curvesConnected: false }) });
  });

  it("Persönliche Statistik: nur nach Freigabe, Dienst verwirft Fremdfelder, Ausschalten löscht auf dem Server", async () => {
    const stats = { v: 1, level: 5, title: "T", drops: 100, progress: 0.5, toNext: 50, weightKg: 75, ftp: 250,
      fun: [{ singular: "Brezn", plural: "Brezn", icon: "🥨", basis: "kcal", per: 220, secret: "x" }], mountain: { name: "Zugspitze", heightM: 2962, icon: "⛰️", lat: 47 },
      days: [{ d: "2026-12-20", k: "i", n: 1, sec: 3600, km: 30, hm: 100, kj: 700, tss: 55, z: [600, 1200, 1800, 0, 0, 0, 0, 4242], hz: [1, 2, 3, 4, 5], avgHr: 140, name: "Fahrt" }],
      bests: [{ sec: 7200, wkg: 3.1, all: { w: 210, d: "2026-12-20", r: "ride-0001", wkg: 3.1, o: true }, recent: [{ w: 210, d: "2026-12-20", r: "ride-0001" }] }],
      goal: { metric: "hours", value: 5, note: "privat" },
      plan: { name: "Grundlage", icon: "🫁", start: "2026-12-14", upTo: "2027-01-10", focus: ["build", "build"], ftpAtStart: 250, custom: { hours: 6 },
        sessions: [{ d: "2026-12-22", k: "endurance", n: "Z2 60", min: 60, tss: 42, s: "open", p: [50, 65], rideId: "geheim", watts: 160 }] } };
    const put = () => api("/api/community/stats", { method: "PUT", body: JSON.stringify(stats) });
    expect((await put()).status).toBe(409);
    await api("/api/community/settings", { method: "PUT", body: JSON.stringify({ shareDetails: true }) });
    expect((await put()).status).toBe(200);
    const raw = JSON.stringify(store.data.stats);
    for (const leak of ["weightKg", "ftp", "secret", "lat", "avgHr", "Fahrt", "privat", "wkg", "custom", "geheim", "watts", "hz"]) expect(raw).not.toContain(leak);
    expect(Object.values(store.data.stats!)[0]).toMatchObject({ level: 5, days: [{ d: "2026-12-20", k: "i", km: 30, tss: 55, z: [600, 1200, 1800, 0, 0, 0, 0] }], goal: { metric: "hours", value: 5 }, bests: [{ sec: 7200, all: { w: 210, o: true }, recent: [{ w: 210 }] }] });
    await api("/api/community/settings", { method: "PUT", body: JSON.stringify({ shareHr: true }) });
    await put();
    expect(Object.values(store.data.stats!)[0]!.days[0]!.hz).toEqual([1, 2, 3, 4, 5]);
    await api("/api/community/settings", { method: "PUT", body: JSON.stringify({ shareDetails: false, shareHr: false }) });
    expect(Object.keys(store.data.stats ?? {})).toEqual([]);
  });

  it("Trainingsplan fürs Handy: Auszug kommt an, ohne Plan verschwindet er wieder", async () => {
    await api("/api/community/settings", { method: "PUT", body: JSON.stringify({ shareDetails: true }) });
    const base = { level: 5, title: "T", drops: 1, progress: 0, toNext: 5, fun: [{ singular: "B", plural: "B", icon: "🥨", basis: "kcal", per: 220 }], mountain: { name: "Z", heightM: 2962, icon: "⛰️" }, days: [] };
    const plan = { name: "Grundlage", icon: "🫁", start: "2026-12-14", upTo: "2027-01-10", focus: ["build"], sessions: [{ d: "2026-12-22", k: "endurance", n: "Z2 60", min: 60, tss: 42, s: "open", p: [50, 65] }] };
    const put = (b: object) => api("/api/community/stats", { method: "PUT", body: JSON.stringify(b) });
    expect((await put({ ...base, plan })).status).toBe(200);
    expect(Object.values(store.data.stats!)[0]!.plan).toEqual(plan);
    // Pause: Zeitraum kommt an, der Grund (z. B. krank) bleibt auf dem Rechner
    const paused = { ...plan, focus: ["build", "pause"], pause: { from: "2026-12-20", to: "2026-12-27" }, sessions: [{ ...plan.sessions[0]!, s: "paused" }] };
    expect((await put({ ...base, plan: { ...paused, pause: { ...paused.pause, reason: "ill" } } })).status).toBe(200);
    expect(Object.values(store.data.stats!)[0]!.plan).toEqual(paused);
    expect(JSON.stringify(store.data.stats)).not.toContain("ill\"");
    expect((await put(base)).status).toBe(200);
    expect(Object.values(store.data.stats!)[0]!.plan).toBeUndefined();
  });

  it("Eigene Trainings teilen: nur eigene, Dienst verwirft Fremdfelder (Watt, Profil), Zurücknehmen löscht", async () => {
    const w = { id: "my-sweet-0001", name: "3 × 10 Sweet Spot", description: "hart", collections: ["sweetspot"], custom: true, shared: true, ftp: 250, author: "x",
      steps: [{ type: "steady", durationSec: 600, percentFtp: 90, label: "SST", watts: 225 }, { type: "repeat", times: 2, steps: [{ type: "ramp", durationSec: 60, fromPercent: 50, toPercent: 70, hr: 140 }] }] };
    const put = (workouts: unknown[]) => api("/api/community/workouts", { method: "PUT", body: JSON.stringify({ workouts }) });
    expect((await put([w])).status).toBe(200);
    const raw = JSON.stringify(store.data.workouts);
    for (const leak of ["ftp", "watts", "custom", "shared", "author", "hr"]) expect(raw).not.toContain(`"${leak}"`);
    expect(Object.values(store.data.workouts!)[0]).toEqual([{ id: "my-sweet-0001", name: "3 × 10 Sweet Spot", description: "hart", collections: ["sweetspot"],
      steps: [{ type: "steady", durationSec: 600, percentFtp: 90, label: "SST" }, { type: "repeat", times: 2, steps: [{ type: "ramp", durationSec: 60, fromPercent: 50, toPercent: 70 }] }] }]);
    expect((await put([{ ...w, id: "ftp-ramp" }])).status).toBe(400); // eingebaute Trainings nicht
    expect((await (await api("/api/community/workouts")).json())).toEqual({ own: ["my-sweet-0001"], connected: [] });
    expect((await (await api("/api/community/workouts", { method: "DELETE" })).json())).toEqual({ deleted: 1 });
    expect((await fetch(`${srv.origin}/api/community/workouts`, { headers: { "Content-Type": "application/json" } })).status).toBe(401);
  });

  it("Am Handy ansehen: Kopplungscode erzeugen, Geräte auflisten und abmelden – Token bleibt im Dienst", async () => {
    const r = await api("/api/community/web/pair", { method: "POST", body: "{}" });
    const body = await r.json();
    expect(r.status).toBe(200);
    expect(body).toMatchObject({ code: expect.stringMatching(/^[0-9A-Z]{4}-[0-9A-Z]{4}$/), ttlSec: 600, url: `${base}/` });
    // nur Code, Ablauf und Adresse – kein Token, keine Community-ID (RA-XXXX-XXXX-XX; der Zufallscode darf „RA-“ enthalten)
    expect(Object.keys(body).sort()).toEqual(["code", "expiresAt", "ttlSec", "url"]);
    expect(JSON.stringify(body)).not.toMatch(/token|\bRA-[0-9A-Z]{4}-[0-9A-Z]{4}-/i);
    // Handy loest den Code beim Community-Server ein
    const login = await fetch(`${base}/web/api/login`, { method: "POST", headers: { "Content-Type": "application/json", Origin: base, "User-Agent": "Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36" }, body: JSON.stringify({ code: body.code }) });
    expect(login.status).toBe(200);
    const list = (await (await api("/api/community/web/sessions")).json()).sessions as { id: string; label: string }[];
    expect(list).toHaveLength(1);
    expect(list[0]!.label).toBe("Chrome auf Android");
    expect((await api("/api/community/web/sessions/../../x", { method: "DELETE" })).status).toBe(404);
    expect((await (await api(`/api/community/web/sessions/${list[0]!.id}`, { method: "DELETE" })).json()).revoked).toBe(1);
    expect((await (await api("/api/community/web/sessions")).json()).sessions).toHaveLength(0);
    // ohne Session-Token des Dienstes / von fremder Herkunft: abgelehnt
    expect((await fetch(`${srv.origin}/api/community/web/pair`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).status).toBe(401);
    expect((await fetch(`${srv.origin}/api/community/web/pair`, { method: "POST", headers: { "Content-Type": "application/json", "X-RideApp-Session": srv.token, Origin: "https://evil.example" }, body: "{}" })).status).toBe(403);
  });

  it("Dashboard, Mitglieder, Folgen; Austritt loescht beim Server und lokal", async () => {
    // zweites Mitglied direkt beim Server
    const other = await (await fetch(`${base}/v1/join`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ invite: await invite(), displayName: "Anna" }) })).json();
    const members = (await (await api("/api/community/members")).json()).members as { displayName: string; publicId: string; isMe: boolean }[];
    expect(members.map((x) => x.displayName).sort()).toEqual(["Anna", "Marcel"]);
    const anna = members.find((x) => x.displayName === "Anna")!;
    expect((await (await api(`/api/community/follow/${anna.publicId}`, { method: "PUT" })).json()).following).toBe(true);
    expect((await api("/api/community/dashboard")).status).toBe(200);
    const left = await (await api("/api/community/leave", { method: "POST", body: "{}" })).json();
    expect(left).toMatchObject({ joined: false, deleted: true, settings: { shareRides: false } });
    expect(Object.values(store.data.members).map((x) => x.displayName)).toEqual(["Anna"]);
    expect((await api("/api/community/feed")).status).toBe(409);
    // Wiederherstellen mit Code (anderes Mitglied, z. B. neuer Rechner)
    const rec = await api("/api/community/recover", { method: "POST", body: JSON.stringify({ url: base, communityId: other.communityId, recoveryCode: other.recoveryCode }) });
    expect((await rec.json()).communityId).toBe(other.communityId);
  });
});
