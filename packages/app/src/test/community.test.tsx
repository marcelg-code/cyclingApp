import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceManager } from "@rideapp/devices";
import { WORKOUT_LIBRARY, defaultProfile, seededRandom, simulateWorkout } from "@rideapp/core";
import { App } from "../App";
import { db, saveRide } from "../db";
import { saveProfile } from "../profileStore";
import { refreshAchievements, syncCommunity } from "../community/sync";

const profile = { ...defaultProfile(), name: "Marcel", ftpHistory: [{ date: "2026-01-01", watts: 250 }] };
const w = WORKOUT_LIBRARY.find((x) => x.steps.length > 0)!;
const addRide = (daysAgo: number, seed = 1) => saveRide({ streams: simulateWorkout(w, { ftp: 250, maxHr: 190, rand: seededRandom(seed), durationSec: 1800 }), startedAt: Date.now() - daysAgo * 86_400_000, profile, workout: w });

/** Fake des lokalen Dienstes (Community-Routen) – zeichnet auf, was geteilt wird. */
function fakeService() {
  const state = { joined: false, url: "https://myrideapp.duckdns.org", settings: { shareRides: false, shareAchievements: false, shareHr: false, shareWkg: false, shareImported: false }, communityId: null as string | null };
  type WebSess = { id: string; label: string; createdAt: number; lastUsed: number; expiresAt: number };
  const shared: { activities: Record<string, any>; achievements: Record<string, any>; profile: any; follows: string[]; web: WebSess[] } = { activities: {}, achievements: {}, profile: null, follows: [],
    web: [{ id: "abcdefghijkl", label: "Safari auf iPhone", createdAt: Date.now() - 86_400_000, lastUsed: Date.now(), expiresAt: Date.now() + 80 * 86_400_000 }] };
  const req = { open: null as null | { url: string; check: string; displayName: string; createdAt: number; expiresAt: number }, next: "pending" as "pending" | "approved" | "rejected", sent: null as any };
  const status = () => ({ joined: state.joined, url: state.joined ? state.url : null, communityId: state.communityId, settings: state.settings, request: req.open });
  const anna = { publicId: "pub-anna-01", displayName: "Anna", avatar: { emoji: "🦊", color: "#ff8519" }, level: 9 };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input), m = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
    if (url === "/api/status") return json({ community: status(), strava: { configured: false, connected: false, clientId: null, athlete: null, scopeOk: false, redirectUri: "x", settings: { autoUpload: false, includeHr: false, hideFromHome: false } },
      wahoo: { configured: false, connected: false, clientId: null, redirectUri: "x", settings: { autoImport: false, lastImport: 0 } } });
    if (url === "/api/backup/settings" || url.startsWith("/api/backup")) return json({ error: "x" }, 404);
    if (url === "/api/community/status") return json(status());
    if (url === "/api/community/join") {
      if (body.invite !== "RIDE-TEST01") return json({ error: "Einladungscode ungueltig oder schon verbraucht" }, 403);
      state.joined = true; state.communityId = "RA-7K3P-9XQM-2H"; state.url = body.url;
      return json({ ...status(), recoveryCode: "ABCDE-FGHJK-MNPQR-STVWX-YZ012" });
    }
    if (url === "/api/community/request") {
      if (m === "POST") { req.sent = body; req.open = { url: body.url, check: "K7Q-4MX", displayName: body.displayName, createdAt: Date.now(), expiresAt: Date.now() + 7 * 86_400_000 }; return json(status()); }
      if (m === "DELETE") { req.open = null; return json(status()); }
      if (!req.open) return json({ status: "none" });
      if (req.next === "pending") return json({ status: "pending", check: req.open.check, expiresAt: req.open.expiresAt });
      req.open = null;
      if (req.next === "rejected") return json({ status: "rejected" });
      state.joined = true; state.communityId = "RA-7K3P-9XQM-2H";
      return json({ status: "approved", ...status(), recoveryCode: "ABCDE-FGHJK-MNPQR-STVWX-YZ012" });
    }
    if (url === "/api/community/settings") { Object.assign(state.settings, body); return json(status()); }
    if (url === "/api/community/profile") { shared.profile = body; return json({ ok: true }); }
    if (url === "/api/community/web/pair") return json({ code: "K7QM-2XHT", expiresAt: Date.now() + 600_000, ttlSec: 600, url: `${state.url}/` });
    if (url === "/api/community/web/sessions" && m === "GET") return json({ sessions: shared.web });
    if (url.startsWith("/api/community/web/sessions") && m === "DELETE") { const id = url.split("/").pop(); const n = shared.web.length; shared.web = id === "sessions" ? [] : shared.web.filter((x) => x.id !== id); return json({ revoked: n - shared.web.length }); }
    if (url.startsWith("/api/community/activities/")) { const id = url.split("/").pop()!; if (m === "DELETE") delete shared.activities[id]; else shared.activities[id] = body; return json({ ok: true }); }
    if (url.startsWith("/api/community/achievements/")) { shared.achievements[url.split("/").pop()!] = body; return json({ added: true }); }
    if (url.startsWith("/api/community/feed")) return json({ items: [
      { type: "achievement", at: Date.now() - 600_000, author: anna, achievement: { key: "level:9", at: Date.now() - 600_000, kind: "level", icon: "⬆️", title: "Level 9 erreicht", detail: "Bergziege" } },
      { type: "activity", at: Date.now() - 3600_000, author: anna, activity: { clientId: "a-0001-anna", startedAt: Date.now() - 3600_000, name: "Kehrenberg", category: "threshold", kind: "indoor", durationSec: 3900, distanceKm: 33.2, gainM: 640, avgPower: 231, np: 248, tss: 88, drops: 2100 } },
    ] });
    if (url === "/api/community/members") return json({ members: [
      { ...anna, joinedAt: 1, isMe: false, admin: true, following: shared.follows.includes(anna.publicId), week: { rides: 3, hours: 4.5, km: 120 }, total: { rides: 40 } },
      { publicId: "pub-me-0001", displayName: "Marcel", avatar: { color: "#3da5ff" }, level: 2, joinedAt: 2, isMe: true, following: false, week: { rides: 1, hours: 0.5, km: 15 }, total: { rides: 1 } },
    ] });
    if (url.startsWith("/api/community/follow/")) { const id = url.split("/").pop()!; if (m === "PUT") shared.follows.push(id); else shared.follows = shared.follows.filter((x) => x !== id); return json({ following: m === "PUT" }); }
    if (url === "/api/community/dashboard") return json({ weekStart: Date.now() - 86_400_000, members: 2, activeMembers: 2, me: { publicId: "pub-me-0001", displayName: "Marcel", avatar: { color: "#3da5ff" }, level: 2 },
      totals: { rides: 4, hours: 5, km: 135, gainM: 900 }, leaderboard: { hours: [{ author: anna, value: 4.5 }], km: [{ author: anna, value: 120 }], tss: [] }, recentAchievements: [] });
    return json({ error: "?" }, 404);
  });
  return { state, shared, req };
}

beforeEach(async () => {
  localStorage.clear();
  await Promise.all([db.rides.clear(), db.streams.clear(), db.achievements.clear()]);
  saveProfile(profile);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); document.querySelector('meta[name="rideapp-session"]')?.remove(); });
const desktop = () => { const meta = document.createElement("meta"); meta.name = "rideapp-session"; meta.content = "t"; document.head.appendChild(meta); };

describe("Erfolge (lokal)", () => {
  it("nach einer Fahrt: Erfolg gespeichert und als Hinweis gezeigt; im Profil aufgelistet", async () => {
    render(<App manager={new DeviceManager()} initialTab="ride" />);
    await addRide(0);
    const toast = await screen.findByRole("status", { name: "Neue Erfolge" });
    expect(toast.textContent).toMatch(/Erste Fahrt/);
    expect((await db.achievements.toArray()).map((a) => a.key)).toEqual(["first"]);
    fireEvent.click(within(toast).getByText("Alle Erfolge"));
    expect(await screen.findByText("Erfolge")).toBeTruthy();
    await waitFor(() => expect(document.querySelector(".achievements .ach-list")?.textContent).toMatch(/Erste Fahrt/));
  });

  it("Wochenziel im Profil: Fortschritt und Erfolg „Wochenziel erreicht“", async () => {
    await addRide(0, 1); await addRide(0, 2);
    saveProfile({ ...profile, weeklyGoal: { metric: "hours", value: 1 } });
    const added = await refreshAchievements({ ...profile, weeklyGoal: { metric: "hours", value: 1 } });
    expect(added.map((a) => a.kind)).toContain("weeklyGoal");
    render(<App manager={new DeviceManager()} initialTab="ride" />);
    fireEvent.click(screen.getByLabelText("Profil öffnen"));
    await waitFor(() => expect(screen.getByLabelText("Wochenziel").textContent).toMatch(/1,0 \/ 1 h.*geschafft/)); // Fahrten laden asynchron
  });
});

describe("Community", () => {
  it("Beitritt ohne Code: Anfrage mit Nachricht → Prüfwort → zurückziehen → neu anfragen → freigeschaltet → Willkommen", async () => {
    desktop(); const svc = fakeService();
    render(<App manager={new DeviceManager()} initialTab="community" />);
    fireEvent.click(await screen.findByRole("radio", { name: "Ohne Code anfragen" }));
    expect(screen.queryByLabelText("Einladungscode")).toBeNull();
    fireEvent.change(screen.getByLabelText("Anzeigename"), { target: { value: "Ben" } });
    fireEvent.change(screen.getByLabelText(/Nachricht an den Verwalter/), { target: { value: "Hi, Ben vom Dienstagstreff" } });
    fireEvent.click(screen.getByRole("button", { name: "Beitritt anfragen" }));
    expect((await screen.findByLabelText("Prüfwort")).textContent).toBe("K7Q-4MX");
    expect(svc.req.sent).toMatchObject({ url: "https://myrideapp.duckdns.org", displayName: "Ben", message: "Hi, Ben vom Dienstagstreff" });
    // zurückziehen → wieder das Formular
    fireEvent.click(screen.getByRole("button", { name: "Anfrage zurückziehen" }));
    expect(await screen.findByRole("radio", { name: "Mit Code" })).toBeTruthy();
    // neu anfragen, Verwalter lehnt ab → Hinweis
    fireEvent.click(screen.getByRole("radio", { name: "Ohne Code anfragen" }));
    fireEvent.change(screen.getByLabelText("Anzeigename"), { target: { value: "Ben" } });
    fireEvent.click(screen.getByRole("button", { name: "Beitritt anfragen" }));
    await screen.findByLabelText("Prüfwort");
    svc.req.next = "rejected";
    fireEvent.click(screen.getByRole("button", { name: "Jetzt prüfen" }));
    expect(await screen.findByText(/hat deine Anfrage abgelehnt/)).toBeTruthy();
    // nochmal – diesmal freigeschaltet → Wiederherstellungscode wie beim Beitritt mit Code
    svc.req.next = "pending";
    fireEvent.click(screen.getByRole("radio", { name: "Ohne Code anfragen" }));
    fireEvent.change(screen.getByLabelText("Anzeigename"), { target: { value: "Ben" } });
    fireEvent.click(screen.getByRole("button", { name: "Beitritt anfragen" }));
    await screen.findByLabelText("Prüfwort");
    svc.req.next = "approved";
    fireEvent.click(screen.getByRole("button", { name: "Jetzt prüfen" }));
    expect((await screen.findByLabelText("Wiederherstellungscode")).textContent).toBe("ABCDE-FGHJK-MNPQR-STVWX-YZ012");
    expect(svc.state.joined).toBe(true);
  });

  it("offene Anfrage beim Öffnen: Prüfwort statt Formular", async () => {
    desktop(); const svc = fakeService();
    svc.req.open = { url: "https://myrideapp.duckdns.org", check: "Z2P-9HT", displayName: "Ben", createdAt: Date.now(), expiresAt: Date.now() + 86_400_000 };
    render(<App manager={new DeviceManager()} initialTab="community" />);
    expect((await screen.findByLabelText("Prüfwort")).textContent).toBe("Z2P-9HT");
    expect(screen.getByText(/als/).textContent).toMatch(/Ben/);
  });

  it("Beitreten mit Einladung: Community-ID nur fuer mich, Wiederherstellungscode einmalig", async () => {
    desktop(); const svc = fakeService();
    render(<App manager={new DeviceManager()} initialTab="ride" />);
    fireEvent.click(within(screen.getByRole("navigation")).getByText("Community"));
    expect((await screen.findByLabelText("Community-Server") as HTMLInputElement).value).toBe("https://myrideapp.duckdns.org");
    fireEvent.change(screen.getByLabelText("Einladungscode"), { target: { value: "FALSCH" } });
    fireEvent.click(screen.getByRole("button", { name: "Beitreten" }));
    expect(await screen.findByText(/Einladungscode ungueltig/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Einladungscode"), { target: { value: "RIDE-TEST01" } });
    fireEvent.click(screen.getByRole("button", { name: "Beitreten" }));
    expect((await screen.findByLabelText("Wiederherstellungscode")).textContent).toBe("ABCDE-FGHJK-MNPQR-STVWX-YZ012");
    expect(screen.getByText("RA-7K3P-9XQM-2H")).toBeTruthy();
    const next = screen.getByRole("button", { name: "Weiter zur Community" }) as HTMLButtonElement;
    expect(next.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/Code notiert/));
    fireEvent.click(next);
    expect(await screen.findByText("Kehrenberg")).toBeTruthy();
    expect(screen.getByText("Level 9 erreicht")).toBeTruthy();
    expect(screen.getByText(/Du teilst noch nichts/)).toBeTruthy();
    expect(svc.state.joined).toBe(true);
    expect(svc.state.url).toBe("https://myrideapp.duckdns.org");
    expect(screen.queryByText(/lokalen Test-Community/)).toBeNull();
    // Mitglieder: folgen
    fireEvent.click(screen.getByRole("radio", { name: "Mitglieder" }));
    fireEvent.click(await screen.findByRole("button", { name: "Anna folgen" }));
    expect(screen.getAllByText("Admin")).toHaveLength(1); // nur der Verwalter trägt den Tag
    await waitFor(() => expect(svc.shared.follows).toEqual(["pub-anna-01"]));
    expect(await screen.findByRole("button", { name: "Anna entfolgen" })).toBeTruthy();
    // Dashboard
    fireEvent.click(screen.getByRole("radio", { name: "Dashboard" }));
    expect((await screen.findByLabelText("Community diese Woche")).textContent).toMatch(/135/);
    // Profil-Einstellungen: ID sichtbar (nur hier, fuer mich)
    fireEvent.click(screen.getByRole("button", { name: "Einstellungen" }));
    expect((await screen.findByLabelText("Community-ID")).textContent).toBe("RA-7K3P-9XQM-2H");
  });

  it("lokale Test-Community: Hinweis auf den gemeinsamen Server", async () => {
    desktop(); const svc = fakeService();
    svc.state.joined = true; svc.state.communityId = "RA-7K3P-9XQM-2H"; svc.state.url = "http://127.0.0.1:5280";
    render(<App manager={new DeviceManager()} initialTab="community" />);
    expect((await screen.findByText(/lokalen Test-Community/)).textContent).toMatch(/myrideapp\.duckdns\.org/);
  });

  it("Am Handy ansehen: Code mit Adresse, Geräte abmelden", async () => {
    desktop(); const svc = fakeService();
    svc.state.joined = true; svc.state.communityId = "RA-7K3P-9XQM-2H";
    render(<App manager={new DeviceManager()} initialTab="community" />);
    fireEvent.click(await screen.findByRole("button", { name: "Einstellungen" }));
    expect(await screen.findByText("Safari auf iPhone")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Handy verbinden/ }));
    expect((await screen.findByLabelText("Code")).textContent).toBe("K7QM-2XHT");
    expect(await screen.findByLabelText("QR-Code zum Verbinden deines Handys")).toBeTruthy();
    expect(screen.getByText("https://myrideapp.duckdns.org/")).toBeTruthy();
    expect(screen.getByText(/Gültig noch \d+:\d{2} min/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Fertig" }));
    fireEvent.click(screen.getByRole("button", { name: "Safari auf iPhone abmelden" }));
    await waitFor(() => expect(svc.shared.web).toHaveLength(0));
    await waitFor(() => expect(screen.queryByText("Safari auf iPhone")).toBeNull());
  });

  it("Teilen: erst nach Freigabe; nur frische Fahrten; ohne HF/W/kg; Erfolge nur frische; Name/Level im Profil", async () => {
    desktop(); const svc = fakeService();
    svc.state.joined = true; svc.state.communityId = "RA-7K3P-9XQM-2H";
    const fresh = await addRide(1), old = await addRide(40, 2);
    await refreshAchievements(profile);
    expect(await syncCommunity(profile)).toEqual({ rides: 0, achievements: 0 }); // Standard: nichts teilen
    expect(svc.shared.profile).toMatchObject({ displayName: "Marcel", level: expect.any(Number) });
    Object.assign(svc.state.settings, { shareRides: true, shareAchievements: true });
    const r = await syncCommunity(profile);
    expect(r!.rides).toBe(1);
    expect(Object.keys(svc.shared.activities)).toEqual([fresh.id]); // alte Fahrt (40 Tage) nicht automatisch
    const a = svc.shared.activities[fresh.id];
    expect(a).not.toHaveProperty("avgHr");
    expect(a).not.toHaveProperty("wkg");
    expect(JSON.stringify(a)).not.toMatch(/weight|ftp|lat|lon|snapshot|streams/i);
    expect((await db.rides.get(fresh.id))!.uploads?.community).toBeTruthy();
    // Erfolge: nur frische – „Erste Fahrt“ (vor 40 Tagen) nicht, Level-Aufstieg durch die frische Fahrt schon
    expect(Object.keys(svc.shared.achievements)).not.toContain("first");
    expect(Object.keys(svc.shared.achievements)).toContain("level:2");
    expect(svc.shared.achievements["level:2"]).toMatchObject({ kind: "level", title: "Level 2 erreicht" });
    expect((await syncCommunity(profile))!.rides).toBe(0); // nicht doppelt
    expect(old.uploads?.community).toBeUndefined();
  });
});
