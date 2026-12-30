import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store, MAX_SHARED_WORKOUTS } from "../src/store";
import { startCommunityServer, parseWorkouts } from "../src/app";

const ADMIN = "d".repeat(40);

/** Eigenes Training wie von core/customWorkout shareableWorkouts erzeugt */
const workout = (id: string, o: Record<string, unknown> = {}) => ({
  id, name: `Training ${id}`, description: "3 × 10 min Sweet Spot", collections: ["sweetspot"],
  steps: [
    { type: "ramp", durationSec: 600, fromPercent: 45, toPercent: 75, label: "Einfahren" },
    { type: "repeat", times: 3, steps: [{ type: "steady", durationSec: 600, percentFtp: 90, label: "Sweet Spot", cadence: 90 }, { type: "steady", durationSec: 180, percentFtp: 50 }] },
  ],
  ...o,
});

describe("Geteilte Trainings (nur für Verbundene)", () => {
  let dir: string, base: string, close: () => Promise<void>, store: Store;
  const call = async (path: string, init: RequestInit & { token?: string } = {}) => {
    const { token, ...rest } = init;
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    if ((rest.method ?? "GET") !== "GET") headers.Origin = base;
    const r = await fetch(`${base}${path}`, { ...rest, headers: { ...headers, ...(rest.headers as Record<string, string> ?? {}) } });
    let body: Record<string, any> = {};
    try { body = JSON.parse(await r.text()); } catch { /* leer */ }
    return { status: r.status, body };
  };
  const joinAs = async (name: string) => {
    const code = (await call("/v1/admin/invites", { method: "POST", body: JSON.stringify({ maxUses: 1 }), headers: { "X-Admin-Token": ADMIN } })).body.code;
    return (await call("/v1/join", { method: "POST", body: JSON.stringify({ invite: code, displayName: name }) })).body as { token: string; communityId: string; publicId: string };
  };
  const put = (token: string, workouts: unknown) => call("/v1/workouts", { method: "PUT", token, body: JSON.stringify({ workouts }) });
  const get = (token: string) => call("/v1/workouts", { token });
  const follow = (token: string, publicId: string) => call(`/v1/follow/${publicId}`, { method: "PUT", token });

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "rideapp-workouts-"));
    store = new Store(join(dir, "community.json"));
    const s = await startCommunityServer({ store, adminToken: ADMIN, port: 0, rateLimitPerMin: 1000, authLimitPerMin: 1000 });
    base = `http://127.0.0.1:${s.port}`; close = s.close;
  });
  afterAll(async () => { await close(); await rm(dir, { recursive: true, force: true }); });

  it("nur gegenseitig Verbundene sehen die Trainings; Austreten löscht sie", async () => {
    const a = await joinAs("Anna"), b = await joinAs("Ben"), c = await joinAs("Cara");
    expect((await put(a.token, [workout("my-sweet-0001"), workout("my-vo2-0002", { collections: undefined, description: undefined })])).body).toEqual({ ok: true, stored: 2 });
    expect((await get(a.token)).body).toEqual({ own: ["my-sweet-0001", "my-vo2-0002"], connected: [] });
    // einseitig: nichts
    await follow(b.token, a.publicId);
    expect((await get(b.token)).body.connected).toEqual([]);
    // gegenseitig: Ben sieht Annas Trainings mit Autor (ohne interne IDs)
    await follow(a.token, b.publicId);
    const seen = (await get(b.token)).body;
    expect(seen.connected).toHaveLength(1);
    expect(seen.connected[0].author).toMatchObject({ publicId: a.publicId, displayName: "Anna" });
    expect(seen.connected[0].workouts.map((w: { id: string }) => w.id)).toEqual(["my-sweet-0001", "my-vo2-0002"]);
    expect(seen.connected[0].workouts[0]).toEqual(workout("my-sweet-0001"));
    expect(JSON.stringify(seen)).not.toContain(a.communityId);
    // Cara nicht verbunden
    expect((await get(c.token)).body.connected).toEqual([]);
    // Liste ersetzen, dann alle zuruecknehmen
    await put(a.token, [workout("my-sweet-0001")]);
    expect((await get(b.token)).body.connected[0].workouts).toHaveLength(1);
    expect((await call("/v1/workouts", { method: "DELETE", token: a.token })).body).toEqual({ deleted: 1 });
    expect((await get(b.token)).body.connected).toEqual([]);
    // Austreten loescht alles
    await put(a.token, [workout("my-sweet-0001")]);
    await call("/v1/me", { method: "DELETE", token: a.token });
    expect(store.data.workouts?.[a.communityId]).toBeUndefined();
    expect((await get(b.token)).body.connected).toEqual([]);
  });

  it("Kreis ohne Community-Freischaltung: weder teilen noch sehen", async () => {
    const a = await joinAs("Dora"), b = await joinAs("Emil");
    await follow(a.token, b.publicId); await follow(b.token, a.publicId);
    await put(a.token, [workout("my-tempo-0003")]);
    expect((await get(b.token)).body.connected).toHaveLength(1);
    const std = store.data.circles!.standard!;
    std.features.feed = false;
    try {
      expect((await put(a.token, [workout("my-tempo-0003")])).status).toBe(403);
      expect((await get(b.token)).body.connected).toEqual([]);
    } finally { std.features.feed = true; }
  });

  it("Eingaben werden streng geprüft", async () => {
    const a = await joinAs("Finn");
    const bad = async (w: unknown) => (await put(a.token, [w])).status;
    expect(await bad(workout("fremd-0001"))).toBe(400); // keine eigene ID
    expect(await bad(workout("my-x-0001", { steps: [] }))).toBe(400);
    expect(await bad(workout("my-x-0001", { steps: [{ type: "steady", durationSec: 600, percentFtp: 400 }] }))).toBe(400);
    expect(await bad(workout("my-x-0001", { steps: [{ type: "steady", durationSec: 5 * 3600, percentFtp: 60 }, { type: "steady", durationSec: 2 * 3600, percentFtp: 60 }] }))).toBe(400);
    expect(await bad(workout("my-x-0001", { steps: [{ type: "repeat", times: 2, steps: [{ type: "repeat", times: 2, steps: [{ type: "steady", durationSec: 60, percentFtp: 60 }] }] }] }))).toBe(400);
    expect(await bad(workout("my-x-0001", { collections: ["<script>"] }))).toBe(400);
    expect(await bad(workout("my-x-0001", { name: "x".repeat(61) }))).toBe(400);
    expect((await put(a.token, Array.from({ length: MAX_SHARED_WORKOUTS + 1 }, (_, i) => workout(`my-many-${1000 + i}`)))).status).toBe(400);
    expect((await put(a.token, [workout("my-dup-0001"), workout("my-dup-0001")])).status).toBe(400);
    // unbekannte Felder fallen weg, Steuerzeichen werden entfernt
    const [w] = parseWorkouts([workout("my-ok-0001", { name: "Gut\u0007 so", watts: 300, author: "x", steps: [{ type: "steady", durationSec: 60.4, percentFtp: 70, extra: 1 }] })]);
    expect(w).toEqual({ id: "my-ok-0001", name: "Gut so", description: "3 × 10 min Sweet Spot", collections: ["sweetspot"], steps: [{ type: "steady", durationSec: 60, percentFtp: 70 }] });
    // ohne Anmeldung nichts
    expect((await call("/v1/workouts")).status).toBe(401);
  });
});
