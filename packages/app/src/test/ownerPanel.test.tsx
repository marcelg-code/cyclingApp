import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceManager } from "@rideapp/devices";
import { defaultProfile } from "@rideapp/core";
import { App } from "../App";
import { db } from "../db";
import { saveProfile } from "../profileStore";

/** Fake des lokalen Dienstes: Mitglied → Verwaltung übernehmen → Einladung, Kreis, Mitglied verwalten */
function fakeService(o: { role: "member" | "owner"; features?: Record<string, boolean> } = { role: "member" }) {
  const ALL = { feed: true, live: true, details: true, web: true };
  const st = { owner: o.role === "owner", role: o.role, calls: [] as { m: string; url: string; body: any }[] };
  const ov = {
    circles: [{ id: "standard", name: "Standard", createdAt: 1, features: ALL, visibility: "all", suspended: false, members: 2 }] as any[],
    invites: [] as any[],
    members: [
      { publicId: "pub-chef-01", displayName: "Alex", avatar: { color: "#3da5ff" }, level: 5, circleId: "standard", joinedAt: 1, lastSeen: Date.now(), isOwner: true },
      { publicId: "pub-anna-01", displayName: "Anna", avatar: { color: "#ff8519" }, level: 3, circleId: "standard", joinedAt: 2, lastSeen: Date.now(), isOwner: false },
    ] as any[],
    limits: { circles: 10, openInvites: 50, inviteUses: 20, inviteDays: 30 },
    requests: [] as any[],
    requestsOpen: true,
  };
  const status = () => ({ joined: true, url: "https://myrideapp.duckdns.org", communityId: "RA-7K3P-9XQM-2H", owner: st.owner,
    settings: { shareRides: false, shareAchievements: false, shareHr: false, shareWkg: false, shareImported: false, shareLive: false, liveWatts: false, shareDetails: false } });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input), m = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    st.calls.push({ m, url, body });
    const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
    if (url === "/api/status") return json({ community: status(), strava: { configured: false, connected: false, clientId: null, athlete: null, scopeOk: false, redirectUri: "x", settings: { autoUpload: false, includeHr: false, hideFromHome: false } },
      wahoo: { configured: false, connected: false, clientId: null, redirectUri: "x", settings: { autoImport: false, lastImport: 0 } } });
    if (url.startsWith("/api/backup")) return json({ error: "x" }, 404);
    if (url === "/api/community/status") return json(status());
    if (url === "/api/community/me") return json({ communityId: "RA-7K3P-9XQM-2H", publicId: "pub-chef-01", displayName: "Alex", role: st.role, active: true, features: o.features ?? ALL });
    if (url === "/api/community/web/sessions") return json({ sessions: [] });
    if (url === "/api/community/owner/claim") {
      if (body.code !== "ABCDE-FGHJK-MNPQR-STVWX-YZ012") return json({ error: "Code ungültig oder abgelaufen" }, 403);
      st.owner = true; st.role = "owner"; return json(status());
    }
    if (url.startsWith("/api/community/owner/") && !st.owner) return json({ error: "Nur für den Verwalter" }, 403);
    if (url === "/api/community/owner/overview") return json(ov);
    if (url === "/api/community/owner/invites" && m === "POST") {
      const inv = { code: "RIDE-K7QM-2XHT", circleId: body.circleId, note: body.note, createdAt: Date.now(), expiresAt: Date.now() + body.days * 86_400_000, uses: 0, maxUses: body.maxUses };
      ov.invites.push(inv); return json(inv, 201);
    }
    if (url.startsWith("/api/community/owner/invites/") && m === "DELETE") { ov.invites = []; return json({ revoked: true }); }
    if (url === "/api/community/owner/circles" && m === "POST") { const c = { id: `c${ov.circles.length}`, createdAt: 2, suspended: false, members: 0, ...body }; ov.circles.push(c); return json(c, 201); }
    const ci = /^\/api\/community\/owner\/circles\/(.+)$/.exec(url);
    if (ci && m === "PATCH") { const c = ov.circles.find((x) => x.id === ci[1]); Object.assign(c, body); return json(c); }
    if (ci && m === "DELETE") { if (body.confirm !== ov.circles.find((x) => x.id === ci[1]).name) return json({ error: "x" }, 400); ov.circles = ov.circles.filter((x) => x.id !== ci[1]); return json({ removed: 0 }); }
    const rq = /^\/api\/community\/owner\/requests\/(.+)\/(approve|reject)$/.exec(url);
    if (rq) { ov.requests = ov.requests.filter((x) => x.id !== rq[1]); return json(rq[2] === "approve" ? { approved: true } : { rejected: true }); }
    if (url === "/api/community/owner/settings" && m === "PATCH") { ov.requestsOpen = body.requestsOpen; return json({ requestsOpen: body.requestsOpen }); }
    const mb = /^\/api\/community\/owner\/members\/(.+)$/.exec(url);
    if (mb && m === "PATCH") { ov.members.find((x) => x.publicId === mb[1]).circleId = body.circleId; return json({ ok: true }); }
    if (mb && m === "DELETE") { ov.members = ov.members.filter((x) => x.publicId !== mb[1]); return json({ removed: true }); }
    return json({ error: "?" }, 404);
  });
  return Object.assign(st, { ov });
}

beforeEach(async () => {
  localStorage.clear();
  await db.rides.clear();
  saveProfile({ ...defaultProfile(), name: "Alex", ftpHistory: [{ date: "2026-01-01", watts: 250 }] });
  const meta = document.createElement("meta"); meta.name = "rideapp-session"; meta.content = "t"; document.head.appendChild(meta);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); document.querySelector('meta[name="rideapp-session"]')?.remove(); });

const openSettings = async () => {
  render(<App manager={new DeviceManager()} initialTab="community" />);
  fireEvent.click(await screen.findByRole("button", { name: "Einstellungen" }));
  return screen.findByText("Deine Community-ID");
};

describe("Community verwalten (nur Verwalter)", () => {
  it("normales Mitglied: keine Verwaltung, nur „Verwaltung übernehmen“; falscher Code → Fehlermeldung; richtiger → Verwaltung erscheint", async () => {
    const st = fakeService({ role: "member" });
    await openSettings();
    expect(screen.queryByRole("region", { name: "Community verwalten" })).toBeNull();
    expect(st.calls.some((c) => c.url.startsWith("/api/community/owner/overview"))).toBe(false); // wird gar nicht erst geladen
    fireEvent.click(screen.getByText(/Verwaltung übernehmen/));
    const input = screen.getByLabelText("Verwalter-Code");
    const btn = screen.getByRole("button", { name: "Übernehmen" }) as HTMLButtonElement;
    fireEvent.change(input, { target: { value: "kurz" } });
    expect(btn.disabled).toBe(true);
    fireEvent.change(input, { target: { value: "AAAAA-AAAAA-AAAAA-AAAAA-AAAAA" } });
    fireEvent.click(btn);
    expect(await screen.findByText("Code ungültig oder abgelaufen")).toBeTruthy();
    fireEvent.change(input, { target: { value: "abcde-fghjk-mnpqr-stvwx-yz012" } });
    fireEvent.click(screen.getByRole("button", { name: "Übernehmen" }));
    expect(await screen.findByRole("region", { name: "Community verwalten" }, { timeout: 5000 })).toBeTruthy();
  });

  it("Verwalter: Einladung erzeugen (Kreis, Personen, Gültigkeit, Notiz) und widerrufen; Kreis aus Vorlage anlegen, Freischaltung ändern, pausieren; Mitglied verschieben und entfernen; Auflösen nur mit Namen", async () => {
    const st = fakeService({ role: "owner" });
    await openSettings();
    const panel = await screen.findByRole("region", { name: "Community verwalten" }, { timeout: 5000 });
    const p = within(panel);
    await p.findByText("Anna");
    // Kreis aus Vorlage
    fireEvent.click(p.getByRole("button", { name: "＋ Bekannte" }));
    await p.findByRole("article", { name: "Kreis Bekannte" });
    expect(st.calls.find((c) => c.url === "/api/community/owner/circles")!.body).toEqual({ name: "Bekannte", features: { feed: true, live: false, details: false, web: false }, visibility: "circle" });
    // Einladung für „Bekannte“
    fireEvent.change(p.getByLabelText("Kreis der Einladung"), { target: { value: "c1" } });
    fireEvent.change(p.getByLabelText("Anzahl Personen"), { target: { value: "3" } });
    fireEvent.change(p.getByLabelText("Gültigkeit"), { target: { value: "14" } });
    fireEvent.change(p.getByLabelText("Notiz zur Einladung"), { target: { value: "Radtreff" } });
    fireEvent.click(p.getByRole("button", { name: "Code erzeugen" }));
    expect((await p.findByLabelText("Neuer Einladungscode")).textContent).toBe("RIDE-K7QM-2XHT");
    expect(st.calls.find((c) => c.url === "/api/community/owner/invites")!.body).toEqual({ circleId: "c1", maxUses: 3, days: 14, note: "Radtreff" });
    expect(p.getByText(/Komm in meine RideApp-Community!/).textContent).toMatch(/RIDE-K7QM-2XHT.*für 3 Personen/);
    fireEvent.click(await p.findByRole("button", { name: "Einladung RIDE-K7QM-2XHT widerrufen" }));
    await waitFor(() => expect(p.queryByRole("button", { name: "Einladung RIDE-K7QM-2XHT widerrufen" })).toBeNull());
    // Freischaltung und Pause
    const circle = within(p.getByRole("article", { name: "Kreis Bekannte" }));
    fireEvent.click(circle.getByRole("switch", { name: "Handy-Ansicht für Bekannte" }));
    await waitFor(() => expect(st.calls.some((c) => c.m === "PATCH" && c.body.features?.web === true)).toBe(true));
    fireEvent.click(circle.getByRole("button", { name: "Pausieren" }));
    await waitFor(() => expect(st.calls.some((c) => c.m === "PATCH" && c.body.suspended === true)).toBe(true));
    // Mitglied verschieben, entfernen (mit Rückfrage)
    fireEvent.change(p.getByLabelText("Kreis von Anna"), { target: { value: "c1" } });
    await waitFor(() => expect(st.calls.some((c) => c.url.endsWith("/members/pub-anna-01") && c.m === "PATCH" && c.body.circleId === "c1")).toBe(true));
    fireEvent.click(p.getByRole("button", { name: "Anna entfernen" }));
    fireEvent.click(p.getByRole("button", { name: "Ja" }));
    await waitFor(() => expect(p.queryByText("Anna")).toBeNull());
    expect(p.queryByRole("button", { name: "Alex entfernen" })).toBeNull(); // sich selbst nicht
    // Auflösen: Knopf erst aktiv, wenn der Name stimmt
    const c2 = within(p.getByRole("article", { name: "Kreis Bekannte" }));
    fireEvent.click(c2.getByRole("button", { name: "Auflösen …" }));
    const fin = c2.getByRole("button", { name: "Endgültig auflösen" }) as HTMLButtonElement;
    expect(fin.disabled).toBe(true);
    fireEvent.change(c2.getByLabelText("Name Bekannte zur Bestätigung"), { target: { value: "Bekannte" } });
    expect(fin.disabled).toBe(false);
    fireEvent.click(fin);
    await waitFor(() => expect(p.queryByRole("article", { name: "Kreis Bekannte" })).toBeNull());
    // Standard-Kreis kann nicht aufgelöst werden
    expect(within(p.getByRole("article", { name: "Kreis Standard" })).queryByRole("button", { name: "Auflösen …" })).toBeNull();
  }, 30_000);

  it("Mitglied mit eingeschränktem Kreis: sieht, was freigeschaltet ist; Live-Schalter und Handy-Ansicht gesperrt", async () => {
    fakeService({ role: "member", features: { feed: true, live: false, details: false, web: false } });
    await openSettings();
    expect(await screen.findByText(/Für dich freigeschaltet: Community/)).toBeTruthy();
    expect(screen.getByText("Handy-Ansicht: für dich nicht freigeschaltet.")).toBeTruthy();
    const liveSwitch = screen.getByRole("switch", { name: /Gemeinsam fahren: live/ }) as HTMLInputElement;
    expect(liveSwitch.disabled).toBe(true);
  });

  it("Beitrittsanfragen: Hinweis in der Community, Prüfwort, Kreis wählen und freischalten, ablehnen, Anfragen abschalten", async () => {
    const st = fakeService({ role: "owner" });
    st.ov.circles.push({ id: "c1", name: "Freunde", createdAt: 2, features: { feed: true, live: true, details: false, web: true }, visibility: "all", suspended: false, members: 0 });
    st.ov.requests = [
      { id: "req-ben-0001", displayName: "Ben", avatar: { emoji: "🐻", color: "#33d17a" }, message: "Hi, Ben vom Dienstagstreff", check: "K7Q-4MX", createdAt: Date.now() - 3600_000, expiresAt: Date.now() + 6 * 86_400_000 },
      { id: "req-cara-001", displayName: "Cara", avatar: { color: "#ff8519" }, check: "Z2P-9HT", createdAt: Date.now(), expiresAt: Date.now() + 7 * 86_400_000 },
    ];
    render(<App manager={new DeviceManager()} initialTab="community" />);
    // Hinweis in der Community → führt in die Verwaltung
    const hint = await screen.findByText(/2 Beitrittsanfragen warten/);
    fireEvent.click(within(hint.closest(".notice") as HTMLElement).getByRole("button", { name: "Ansehen" }));
    const box = await screen.findByLabelText("Beitrittsanfragen");
    expect(within(box).getByText("2 neu")).toBeTruthy();
    const ben = within(box).getByLabelText("Anfrage von Ben");
    expect(within(ben).getByText("Hi, Ben vom Dienstagstreff")).toBeTruthy();
    expect(within(ben).getByLabelText("Prüfwort K7Q-4MX")).toBeTruthy();
    fireEvent.change(within(ben).getByLabelText("Kreis für Ben"), { target: { value: "c1" } });
    fireEvent.click(within(ben).getByRole("button", { name: "Freischalten" }));
    expect(await screen.findByText(/Ben ist freigeschaltet \(Kreis Freunde\)/)).toBeTruthy();
    expect(st.calls.find((c) => c.url === "/api/community/owner/requests/req-ben-0001/approve")!.body).toEqual({ circleId: "c1" });
    fireEvent.click(within(screen.getByLabelText("Anfrage von Cara")).getByRole("button", { name: "Ablehnen" }));
    expect(await screen.findByText("Anfrage von Cara abgelehnt.")).toBeTruthy();
    expect(within(screen.getByLabelText("Beitrittsanfragen")).getByText(/Keine offenen Anfragen/)).toBeTruthy();
    // Anfragen abschalten
    fireEvent.click(screen.getByLabelText("Anfragen ohne Code erlauben"));
    expect(await screen.findByText("Anfragen ohne Code sind ausgeschaltet.")).toBeTruthy();
    expect(st.calls.find((c) => c.url === "/api/community/owner/settings")!.body).toEqual({ requestsOpen: false });
    expect(within(screen.getByLabelText("Beitrittsanfragen")).getByText(/beitreten geht nur mit Einladungscode/)).toBeTruthy();
  });
});
