import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WORKOUT_LIBRARY, defaultProfile, seededRandom, simulateWorkout, type UserProfile } from "@rideapp/core";
import { db, deleteRide, getStreams, saveRide, seedDemo } from "../db";
import { autoBackup, restoreFromBackup, runBackup } from "../desktop/autoBackup";
import { AutoBackupPanel } from "../profile/AutoBackupPanel";

const profile: UserProfile = { ...defaultProfile(), name: "Marcel", ftpHistory: [{ date: "2026-01-01", watts: 250 }] };
const w = WORKOUT_LIBRARY.find((x) => x.steps.length > 0)!;

/** Minimaler Fake des lokalen Dienstes (nur die Sicherungs-Routen). */
function fakeService() {
  const users = new Map<string, { profile: unknown; lastRun: number; rides: Map<string, { entry: unknown; meta: Record<string, unknown> }> }>();
  const user = (id: string) => { if (!users.has(id)) users.set(id, { profile: null, lastRun: 0, rides: new Map() }); return users.get(id)!; };
  let auto = true;
  const puts: string[] = [];
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input), m = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    expect((init?.headers as Record<string, string>)["X-RideApp-Session"]).toBe("test-token");
    if (url === "/api/status") return json({ backup: { dir: "C:\\RideApp\\backups", settings: { auto } } });
    if (url === "/api/backup") return json({ dir: "C:\\RideApp\\backups", users: [...users].map(([id, u]) => ({ userId: id, name: (u.profile as { name?: string })?.name ?? null, rides: u.rides.size, lastRun: u.lastRun })) });
    if (url === "/api/backup/settings") { auto = body.auto; return json({ backup: { settings: { auto } } }); }
    const seg = url.split("/").slice(3).map(decodeURIComponent);
    if (seg.length === 1) { const u0 = users.get(seg[0]!); return json({ userId: seg[0], profileName: null, lastRun: u0?.lastRun ?? 0, rides: u0 ? [...u0.rides.values()].map((r) => r.meta) : [] }); }
    if (m === "GET" && !users.has(seg[0]!)) return json({ error: "fehlt" }, 404);
    const u = user(seg[0]!); // wie der echte Dienst: Ordner erst beim Schreiben
    if (seg[1] === "done") { u.lastRun = Date.now(); return json({ lastRun: u.lastRun, rides: u.rides.size }); }
    if (seg[1] === "profile") { if (m === "PUT") { u.profile = body.profile; return json({ ok: true }); } return u.profile ? json({ profile: u.profile }) : json({ error: "fehlt" }, 404); }
    if (seg[1] === "rides") {
      if (m === "PUT") {
        puts.push(seg[2]!);
        const r = body.ride;
        const meta = { id: r.id, name: r.name, startedAt: r.startedAt, durationSec: r.summary.durationSec, source: r.source, sig: body.sig, savedAt: Date.now() };
        u.rides.set(seg[2]!, { entry: JSON.parse(JSON.stringify({ ride: body.ride, streams: body.streams })), meta });
        return json(meta);
      }
      const e = u.rides.get(seg[2]!);
      return e ? json(e.entry) : json({ error: "fehlt" }, 404);
    }
    return json({ error: "?" }, 404);
  });
  return { users, puts, setAuto: (v: boolean) => { auto = v; } };
}

beforeEach(async () => {
  localStorage.clear();
  await db.rides.clear(); await db.streams.clear();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const meta = document.createElement("meta");
  meta.name = "rideapp-session"; meta.content = "test-token";
  document.head.appendChild(meta);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); document.querySelector('meta[name="rideapp-session"]')?.remove(); });

const addRide = (seed: number) => saveRide({ streams: simulateWorkout(w, { ftp: 250, maxHr: 190, rand: seededRandom(seed), durationSec: 600 }), startedAt: Date.now() - seed * 86400e3, profile, workout: w });

describe("Automatische Sicherung", () => {
  it("sichert nur neue/geaenderte echte Fahrten, keine Demo-Daten", async () => {
    const svc = fakeService();
    await seedDemo(profile, 10);
    const a = await addRide(1), b = await addRide(2);
    const r1 = await runBackup(profile);
    expect(r1).toMatchObject({ saved: 2, total: 2, failed: 0 });
    expect(svc.puts.sort()).toEqual([a.id, b.id].sort());
    expect((svc.users.get(profile.id)!.profile as UserProfile).name).toBe("Marcel");
    // zweiter Lauf: nichts Neues
    expect((await runBackup(profile)).saved).toBe(0);
    // Umbenennen -> geaendert -> erneut gesichert
    await db.rides.update(a.id, { name: "Umbenannt" });
    expect((await runBackup(profile)).saved).toBe(1);
    // Auto-Sicherung ausgeschaltet -> kein Lauf; "faellig" erst nach 24 h
    svc.setAuto(false);
    expect(await autoBackup(profile)).toBeNull();
    svc.setAuto(true);
    expect(await autoBackup(profile, { onlyIfDue: true })).toBeNull();
    expect(await autoBackup(profile)).not.toBeNull();
  });

  it("versehentlich geloeschte Fahrt kommt verlustfrei zurueck", async () => {
    fakeService();
    const a = await addRide(1);
    const before = await getStreams(a.id);
    await runBackup(profile);
    await deleteRide(a.id);
    expect(await db.rides.get(a.id)).toBeUndefined();
    const r = await restoreFromBackup(profile.id);
    expect(r).toEqual({ added: 1, skipped: 0 });
    expect(await getStreams(a.id)).toEqual(before);
    expect((await db.rides.get(a.id))?.summary).toEqual(a.summary);
  });

  it("Oberflaeche: Stand, Wiederherstellen, Profil nach Browser-Reset wieder koppeln", async () => {
    const svc = fakeService();
    const a = await addRide(1);
    await runBackup(profile);
    await deleteRide(a.id);
    const onProfile = vi.fn();
    const { rerender } = render(<AutoBackupPanel profile={profile} rides={[]} onProfile={onProfile} />);
    await waitFor(() => expect(screen.getByLabelText("Sicherungsstand").textContent).toMatch(/Zuletzt gesichert:.*1 Fahrt in der Sicherung/));
    expect(await screen.findByText(/nur noch in der Sicherung/)).toBeTruthy();
    fireEvent.click(screen.getByText("Alle wiederherstellen"));
    expect(await screen.findByText(/1 Fahrt wiederhergestellt/)).toBeTruthy();
    expect(await db.rides.get(a.id)).toBeTruthy();

    // Browser-Reset: neues Profil (neue ID), leere Datenbank
    await db.rides.clear(); await db.streams.clear();
    const fresh = { ...defaultProfile() };
    rerender(<AutoBackupPanel profile={fresh} rides={[]} onProfile={onProfile} />);
    fireEvent.click(await screen.findByText("Profil & Fahrten übernehmen"));
    fireEvent.click(screen.getByText("Ja, übernehmen"));
    await waitFor(() => expect(onProfile).toHaveBeenCalled());
    expect(onProfile.mock.calls[0]![0]).toMatchObject({ id: profile.id, name: "Marcel" });
    expect(await db.rides.count()).toBe(1);
    expect(svc.users.has(fresh.id)).toBe(false); // kein leerer Ordner fuer das frische Profil
  });
});
