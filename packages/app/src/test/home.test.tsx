import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceManager } from "@rideapp/devices";
import { WORKOUT_LIBRARY, defaultProfile, seededRandom, simulateWorkout } from "@rideapp/core";
import { App } from "../App";
import { db, saveRide } from "../db";
import { loadProfile, saveProfile } from "../profileStore";

const profile = { ...defaultProfile(), name: "Marcel", ftpHistory: [{ date: "2026-01-01", watts: 250 }], weeklyGoal: { metric: "hours" as const, value: 2 } };
const w = WORKOUT_LIBRARY.find((x) => x.id === "ss-2x15")!;
const addRide = (daysAgo: number, seed: number, wo = w) => saveRide({ streams: simulateWorkout(wo, { ftp: 250, maxHr: 190, rand: seededRandom(seed) }), startedAt: Date.now() - daysAgo * 86_400_000, profile, workout: wo });

beforeEach(async () => {
  localStorage.clear();
  await Promise.all([db.rides.clear(), db.streams.clear(), db.achievements.clear()]);
  saveProfile(profile);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const nav = () => within(screen.getByRole("navigation"));

describe("Home", () => {
  it("ist die Startseite: Begruessung, Level, Wochenziel, Empfehlung, letzte Fahrten mit Links", async () => {
    const a = await addRide(0, 1), b = await addRide(2, 2);
    render(<App manager={new DeviceManager()} />);
    expect(nav().getByText("Home").className).toMatch(/active/);
    expect(nav().getAllByRole("button").filter((x) => x.classList.contains("tab")).map((x) => x.textContent)[0]).toBe("Home"); // links neben "Fahren"
    expect(await screen.findByText(/, Marcel!/)).toBeTruthy();
    expect(screen.getByRole("img", { name: /Level$/ })).toBeTruthy();
    expect(screen.getByText(/bis Level \d+/)).toBeTruthy();
    await waitFor(() => expect(document.querySelectorAll(".hr-list li")).toHaveLength(2));
    // Wochenziel in Minuten: beide Fahrten (je ~50 min) zaehlen, wenn sie in dieser Woche liegen
    expect(screen.getByLabelText(/^Minuten je Tag nach Leistungszonen/)).toBeTruthy();
    // Tagesbalken nach Zonen gestapelt (Sweet Spot: mehrere Zonen), dazu der Wochen-Zonenbalken
    expect(document.querySelectorAll(".hw-stack i").length).toBeGreaterThan(2);
    expect(screen.getByRole("img", { name: /^Zeit je Zone: .*Z4/ })).toBeTruthy();
    expect(document.querySelector(".hw-big")!.textContent).toMatch(/ \/ 120 min/);
    // Empfehlung: begruendet, mit konkretem Workout
    expect(document.querySelector(".home-suggest h3")!.textContent).toMatch(/^Heute: (Erholung|Grundlage|Sweet Spot|Schwelle|VO2max)$/);
    expect(document.querySelector(".home-suggest .hs-workout b")!.textContent!.length).toBeGreaterThan(3);
    // Link: letzte Fahrt oeffnen
    fireEvent.click(within(document.querySelector(".hr-list") as HTMLElement).getAllByRole("button")[0]!);
    expect(await screen.findByText("Bestwerte dieser Fahrt")).toBeTruthy();
    expect(nav().getByText("Tagebuch").className).toMatch(/active/);
    expect([a.id, b.id]).toBeTruthy();
  });

  it("„Los geht's“ waehlt das empfohlene Training und wechselt zum Fahren", async () => {
    render(<App manager={new DeviceManager()} />);
    const name = await screen.findByText((_, el) => el?.classList.contains("hs-workout") ?? false);
    const wName = name.querySelector("b")!.textContent;
    fireEvent.click(screen.getByRole("button", { name: "▶ Los geht's" }));
    const sel = (await screen.findByLabelText("Workout wählen")) as HTMLSelectElement;
    expect(sel.selectedOptions[0]!.textContent).toBe(wName);
  });
});

describe("Home: Wochen-Tage anklicken", () => {
  it("eine Fahrt am Tag → Klick öffnet sie; mehrere → Liste, Klick öffnet die gewählte", async () => {
    const at = (h: number) => { const d = new Date(); d.setHours(h, 0, 0, 0); return d.getTime(); };
    await saveRide({ streams: simulateWorkout(w, { ftp: 250, maxHr: 190, rand: seededRandom(3) }), startedAt: at(6), profile, workout: w });
    await saveRide({ streams: simulateWorkout(w, { ftp: 250, maxHr: 190, rand: seededRandom(4) }), startedAt: at(0) + 60_000, profile, workout: w });
    render(<App manager={new DeviceManager()} />);
    const day = await screen.findByRole("button", { name: /2 Fahrten anzeigen$/ });
    expect(day.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(day);
    const list = await screen.findByRole("list", { name: /^Fahrten am / });
    const items = within(list).getAllByRole("button");
    expect(items).toHaveLength(2);
    expect(items[0]!.textContent).toMatch(/00:01/); // nach Uhrzeit sortiert
    fireEvent.click(items[1]!);
    expect(await screen.findByText("Bestwerte dieser Fahrt")).toBeTruthy();
    expect(nav().getByText("Tagebuch").className).toMatch(/active/);
  });

  it("Tag mit einer Fahrt öffnet sie direkt", async () => {
    await addRide(0, 5);
    render(<App manager={new DeviceManager()} />);
    fireEvent.click(await screen.findByRole("button", { name: /„.+“ öffnen$/ }));
    expect(await screen.findByText("Bestwerte dieser Fahrt")).toBeTruthy();
  });
});

describe("Home: Trainings-Vorschau aus der Empfehlung", () => {
  it("Klick aufs empfohlene Training zeigt den Aufbau; „Fahren“ waehlt es aus", async () => {
    render(<App manager={new DeviceManager()} />);
    const btn = await screen.findByRole("button", { name: /Aufbau ›/ });
    const wName = btn.querySelector("b")!.textContent!;
    fireEvent.click(btn);
    const dlg = await screen.findByRole("dialog");
    expect(within(dlg).getByText(wName)).toBeTruthy();
    expect(within(dlg).getAllByText(/%/).length).toBeGreaterThan(0); // Bloecke in % FTP
    fireEvent.click(within(dlg).getByRole("button", { name: "Fahren" }));
    const sel = (await screen.findByLabelText("Workout wählen")) as HTMLSelectElement;
    expect(sel.selectedOptions[0]!.textContent).toBe(wName);
  });
});

describe("dayZoneSeconds", () => {
  it("skaliert Zonen auf die Fahrzeit, Fahrten ohne Leistung zaehlen grau", async () => {
    const { dayZoneSeconds } = await import("../home/HomeScreen");
    const r = (durationSec: number, powerZoneSec?: number[]) => ({ summary: { durationSec, powerZoneSec } }) as never;
    expect(dayZoneSeconds([r(3600, [600, 1200, 0, 0, 0, 0, 0]), r(1800)])).toEqual([1200, 2400, 0, 0, 0, 0, 0, 1800]);
    expect(dayZoneSeconds([])).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });
});

describe("Auswertung: Gesamt", () => {
  it("zeigt alle Fahrten seit der ersten, ohne Blaettern", async () => {
    await addRide(400, 1); await addRide(1, 2);
    render(<App manager={new DeviceManager()} initialTab="period" />);
    fireEvent.click(await screen.findByRole("radio", { name: "Gesamt" }));
    expect((await screen.findByText(/^Gesamt · seit /)).textContent).toMatch(/seit/);
    expect(screen.queryByLabelText("Vorheriger Zeitraum")).toBeNull();
    expect(screen.getByText(/^2 Fahrten/)).toBeTruthy();
  });
});

describe("Bestwerte: Datum und Sprung zur Fahrt", () => {
  it("Fahrt-Detail: Bestwert davor mit Datum, Klick oeffnet die Bestwert-Fahrt", async () => {
    const strong = await addRide(10, 3, WORKOUT_LIBRARY.find((x) => x.id === "vo2-5x3")!);
    const today = await addRide(0, 4);
    render(<App manager={new DeviceManager()} initialTab="diary" />);
    fireEvent.click(await screen.findByText(today.name));
    const d = new Date(strong.startedAt).toLocaleDateString("de-DE");
    const link = (await screen.findAllByRole("button", { name: `${d} ↗` }))[0]!;
    fireEvent.click(link);
    await waitFor(() => expect(document.querySelector(".detail-head, h2")?.textContent ?? "").toBeTruthy());
    expect(await screen.findByText(strong.name)).toBeTruthy();
  });

  it("Profil: jede Bestleistung mit Datum, Klick oeffnet die Fahrt", async () => {
    const r = await addRide(3, 5);
    render(<App manager={new DeviceManager()} />);
    fireEvent.click(screen.getByLabelText("Profil öffnen"));
    // direkt ueber das Label (Rollen-Abfragen sind im grossen Profil-DOM sehr langsam)
    const label = `vom ${new Date(r.startedAt).toLocaleDateString("de-DE")} – Fahrt öffnen`;
    const cell = await waitFor(() => { const c = [...document.querySelectorAll<HTMLButtonElement>(".best-cell button")].find((b) => b.getAttribute("aria-label")?.endsWith(label)); expect(c).toBeTruthy(); return c!; });
    expect(cell.textContent).toMatch(/\d{2}\.\d{2}\.\d{2} ↗/);
    fireEvent.click(cell);
    expect(await screen.findByText("Bestwerte dieser Fahrt")).toBeTruthy();
  });
});

describe("Avatar: Grundlagen im Profil, Outfit in der Umkleide", () => {
  it("Fahrer wählen, in der Garage anziehen (Gesperrtes bleibt zu), Initialen und Foto im Profil", async () => {
    render(<App manager={new DeviceManager()} />);
    fireEvent.click(screen.getByLabelText("Profil öffnen"));
    fireEvent.click(screen.getByRole("radio", { name: /Fahrerprofil/ }));
    fireEvent.click(await screen.findByRole("radio", { name: "Fahrer" }));
    expect(loadProfile().avatar).toMatchObject({ style: "rider", rider: { pattern: "stripes" } });
    // Im Profil keine Trikots mehr – die Umkleide liegt in der Garage
    expect(screen.queryByRole("button", { name: /Punkte/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Trikot, Brille und Socken/ }));
    expect((await screen.findByRole("tab", { name: /Umkleide/ })).getAttribute("aria-selected")).toBe("true");
    // Level 1: Punkte erst ab Level 8, Uni/Streifen sofort
    const dots = screen.getByRole("button", { name: /Punkte/ }) as HTMLButtonElement;
    expect(dots.disabled).toBe(true);
    expect(dots.textContent).toMatch(/L8/);
    fireEvent.click(screen.getByRole("button", { name: "Uni" }));
    expect(loadProfile().avatar!.rider!.pattern).toBe("plain");
    expect(screen.getByText(/Als Nächstes/)).toBeTruthy();
    const yellow = screen.getByRole("button", { name: "Gelbes Trikot (gesperrt)" }) as HTMLButtonElement;
    expect(yellow.disabled).toBe(true);
    fireEvent.click(screen.getByRole("tab", { name: /Brillen/ }));
    expect((screen.getByRole("button", { name: /Gold.*gesperrt/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Ohne Brille" }));
    expect(loadProfile().avatar!.rider!.glasses).toBe(false);
    fireEvent.click(screen.getByRole("tab", { name: /Socken/ }));
    fireEvent.click(screen.getByRole("button", { name: /Schwarz/ }));
    expect(loadProfile().avatar!.rider!.socks).toBe("black");
    fireEvent.click(screen.getByRole("button", { name: /Zufalls-Outfit/ }));
    expect(loadProfile().avatar!.rider!.special).toBeUndefined();
    // Kopfleiste zeigt genau das getragene Outfit
    const worn = loadProfile().avatar!.rider!;
    expect(screen.getByLabelText("Profil öffnen").innerHTML).toContain(worn.jersey);
    fireEvent.click(screen.getByLabelText("Profil öffnen"));
    fireEvent.click(screen.getByRole("radio", { name: /Fahrerprofil/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Initialen" }));
    expect(document.querySelector(".avatar-builder .avatar-initials")!.textContent).toBe("MA");
    fireEvent.click(screen.getByRole("radio", { name: "Foto" }));
    expect(screen.getByLabelText("Avatar-Foto wählen")).toBeTruthy();
    expect(screen.getByText(/Foto bleibt auf diesem Rechner/)).toBeTruthy();
  });
});

describe("Berge als Höhen-Einheit", () => {
  it("Berg im Profil wählen: Track Record zählt in Everest statt Zugspitze", async () => {
    await addRide(1, 7);
    render(<App manager={new DeviceManager()} />);
    fireEvent.click(screen.getByLabelText("Profil öffnen"));
    expect(await screen.findByText(/Zugspitze hochgefahren/)).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /Einstellungen/ }));
    fireEvent.change(screen.getByLabelText("Berg als Höhen-Einheit"), { target: { value: "everest" } });
    expect(loadProfile().mountain).toBe("everest");
    fireEvent.click(screen.getByRole("radio", { name: /Track Record/ }));
    expect(await screen.findByText(/Everest hochgefahren/)).toBeTruthy();
  });
});

describe("Home: Wochen-Streak", () => {
  it("zeigt die Serie, Wochen als Punkte (weiß = gefahren), 🔥 bei Wochen der Serie; Punkt öffnet die Fahrt", async () => {
    const r1 = await addRide(0, 1);
    await addRide(7, 2); await addRide(14, 3);
    render(<App manager={new DeviceManager()} />);
    const card = await screen.findByRole("region", { name: "Wochen-Streak" });
    await waitFor(() => expect(card.querySelector(".st-num")!.textContent).toBe("3"));
    expect(within(card).getByRole("status").textContent).toMatch(/gesichert/);
    expect(card.querySelectorAll(".st-scroll .st-row")).toHaveLength(12);
    expect(card.querySelectorAll(".st-dot.done")).toHaveLength(3);
    expect(card.querySelectorAll(".st-fl.on")).toHaveLength(3);
    expect(within(card).getByRole("row", { name: /^Diese Woche: 1 Fahrt – Teil der Serie$/ })).toBeTruthy();
    fireEvent.click(within(card).getAllByRole("button", { name: /Fahrt öffnen$/ }).at(-1)!);
    expect(await screen.findByText("Bestwerte dieser Fahrt")).toBeTruthy();
    expect(r1.id).toBeTruthy();
  });
});
