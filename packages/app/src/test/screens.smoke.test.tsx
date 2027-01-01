import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DeviceManager } from "@rideapp/devices";
import { defaultProfile } from "@rideapp/core";
import { App } from "../App";
import { db, seedDemo } from "../db";
import { saveProfile } from "../profileStore";

const errors: string[] = [];

describe("Smoke: Tagebuch, Vergleich, Auswertung, Profil mit Demo-Daten", () => {
  beforeAll(async () => {
    localStorage.clear();
    await db.rides.clear(); await db.streams.clear();
    const p = { ...defaultProfile(), name: "Testfahrer", ftpHistory: [{ date: "2026-01-01", watts: 250 }] };
    saveProfile(p);
    await seedDemo(p, 182);
    vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => { errors.push(a.map(String).join(" ")); });
    vi.spyOn(console, "warn").mockImplementation(() => {}); // Recharts warnt in jsdom wegen Breite 0
  }, 60_000); // 182 Tage Demo-Daten: unter Volllast > 10 s
  afterAll(() => { cleanup(); vi.restoreAllMocks(); });

  it("durchläuft alle Ansichten ohne Fehler", { timeout: 120_000 }, async () => {
    render(<App manager={new DeviceManager()} initialTab="ride" />);
    const nav = screen.getByRole("navigation");

    // Tagebuch
    fireEvent.click(within(nav).getByText("Tagebuch"));
    fireEvent.click(await screen.findByRole("radio", { name: "Alle" }));
    const rows = await waitFor(() => { const r = document.querySelectorAll("table.rides tbody tr"); expect(r.length).toBeGreaterThan(50); return r; });
    const total = rows.length;
    // Hoehenmeter-Spalte im Tagebuch
    expect(screen.getByText("↑ Hm")).toBeTruthy();
    const hmCells = [...rows].map((r) => r.children[7]!.textContent ?? "");
    expect(hmCells.some((c) => /max \d/.test(c))).toBe(true);
    // Kategorie-Filter
    const filterBtn = document.querySelector(".filters .filter") as HTMLButtonElement;
    fireEvent.click(filterBtn);
    const filtered = document.querySelectorAll("table.rides tbody tr").length;
    expect(filtered).toBeLessThan(total);
    fireEvent.click(screen.getByText("Filter zurücksetzen"));

    // Vergleich: nur dasselbe Training; die erste Auswahl sperrt alle anderen
    const boxes = () => screen.getAllByRole("checkbox") as HTMLInputElement[];
    const free = () => boxes().filter((b) => !b.disabled);
    const all = free().length;
    fireEvent.click(free()[0]!);
    expect(free().length).toBeLessThan(all);
    const name = free()[0]!.getAttribute("aria-label");
    expect(free().every((b) => b.getAttribute("aria-label") === name)).toBe(true);
    fireEvent.click(free().find((b) => !b.checked)!);
    fireEvent.click(screen.getByText("Vergleichen"));
    expect(await screen.findByRole("region", { name: "Fazit" })).toBeTruthy();
    const blocks = await screen.findByRole("region", { name: "Blöcke im Vergleich" });
    for (const t of ["Leistung (W)", "Puls (bpm)", "Trittfrequenz (rpm)"]) expect(within(blocks).getByText(t)).toBeTruthy();
    expect(blocks.querySelectorAll("tbody tr").length).toBeGreaterThan(1);
    await waitFor(() => expect(screen.queryByText("Lade Rohdaten…")).toBeNull());
    fireEvent.click(screen.getByText("← Tagebuch"));

    // Detail
    fireEvent.click(document.querySelector("table.rides tbody tr td:nth-child(2)")!);
    expect(await screen.findByText("Bestwerte dieser Fahrt")).toBeTruthy();
    expect(screen.getByText("Belastungsdauer")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("Lade Rohdaten…")).toBeNull());
    expect(screen.getByText("Höhenmeter")).toBeTruthy(); // KPI mit Steigung
    const kpis = [...document.querySelectorAll(".kpis .kpi")].map((k) => k.textContent);
    console.log("Detail-KPIs:", kpis.join(" | "));
    fireEvent.click(screen.getByText("← Tagebuch"));

    // Auswertung
    fireEvent.click(within(nav).getByText("Auswertung"));
    let prevBtn: HTMLElement;
    try { prevBtn = await screen.findByLabelText("Vorheriger Zeitraum"); }
    catch (e) {
      console.log("DIAG aktiv:", document.querySelector(".tab.active")?.textContent, "| main:", document.querySelector("main")?.className, "|",
        (document.querySelector("main")?.textContent ?? "").slice(0, 300));
      throw e;
    }
    fireEvent.click(prevBtn);
    const hero = document.querySelector(".hero-value")!.textContent;
    console.log("Vormonat:", document.querySelector(".period-label")!.textContent, "→", hero, "|", [...document.querySelectorAll(".hero-kpis .kpi")].map((k) => k.textContent).join(" | "));
    expect(hero).toMatch(/^[1-9]\d*h/);
    fireEvent.click(screen.getByRole("radio", { name: "Jahr" }));
    console.log("Jahr:", document.querySelector(".period-label")!.textContent, "→", document.querySelector(".hero-value")!.textContent);
    fireEvent.click(screen.getByRole("radio", { name: "Woche" }));
    expect(document.querySelector(".period-label")!.textContent).toMatch(/^KW \d+/);
    expect(document.querySelectorAll(".cat-row").length + document.querySelectorAll(".hero").length).toBeGreaterThan(0);

    // Profil
    fireEvent.click(screen.getByLabelText("Profil öffnen"));
    await screen.findByText(/Track Record/);
    const level = document.querySelector(".level-badge b")!.textContent;
    const stats = [...document.querySelectorAll(".pc-stat")].map((s) => s.textContent);
    console.log(`Profil: Level ${level} (${document.querySelector(".pc-level strong")!.textContent}) |`, stats.join(" | "));
    expect(Number(level)).toBeGreaterThanOrEqual(12); // ~6 Monate regelmaessig -> deutlich ueber Level 9
    expect(Number(level)).toBeLessThan(30);
    expect(stats.join(" ")).toMatch(/Brezn/);
    expect(stats.join(" ")).toMatch(/Handyladungen/);
    // Track Record zeigt Hoehenmeter (Demo-Fahrten laufen auf virtuellen Strecken)
    expect(stats.join(" ")).toMatch(/Höhenmeter/);
    expect(Number(document.querySelector(".pc-stat:nth-child(3) b")!.textContent!.replace(/\D/g, ""))).toBeGreaterThan(500);
    // Fahrerprofil: Alter, Gewicht (Angaben zum Fahrer) – getrennt von den App-Einstellungen
    fireEvent.click(screen.getByRole("radio", { name: /Fahrerprofil/ }));
    expect(screen.queryByLabelText("Profil: Haupteinheit")).toBeNull();
    expect(screen.getByText("Leistungszonen", { exact: false })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Alter (Jahre)"), { target: { value: "34" } });
    expect(document.querySelector(".pc-facts")!.textContent).toMatch(/34 Jahre/);
    expect((screen.getByLabelText("Geburtsjahr") as HTMLInputElement).value).toBe(String(new Date().getFullYear() - 34));
    const weight = screen.getByLabelText("Gewicht (kg)") as HTMLInputElement;
    await act(async () => { fireEvent.change(weight, { target: { value: "62.5" } }); });
    expect(document.querySelector(".ro.big")!.textContent).toBe("4,00"); // 250 W / 62,5 kg
    // Einstellungen: Einheiten, Verpflegung, Verbindungen, Community, Sicherung – keine Fahrer-Angaben
    fireEvent.click(screen.getByRole("radio", { name: /Einstellungen/ }));
    expect(screen.queryByLabelText("Gewicht (kg)")).toBeNull();
    expect(screen.getByRole("navigation", { name: "Bereiche der Einstellungen" }).textContent).toMatch(/Anzeige & Einheiten.*Verpflegung.*Verbindungen.*Community.*Datensicherung/);
    fireEvent.change(screen.getByLabelText("Profil: Haupteinheit"), { target: { value: "pizza" } });
    fireEvent.click(screen.getByRole("radio", { name: /Track Record/ }));
    expect([...document.querySelectorAll(".pc-stat")].map((s) => s.textContent).join(" ")).toMatch(/Pizzastücke/);
    expect(JSON.parse(localStorage.getItem("rideapp.profile.v1")!).weightKg).toBe(62.5);

    // Bestleistungen: Tabelle, Vergleichsdatum, Klick oeffnet Fahrt
    // nur die erste Tabelle: „Leistung in Ermüdung“ darunter füllt sich erst mit der Nachberechnung
    const bestRows = document.querySelector(".bests-table")!.querySelectorAll("tbody tr");
    expect(bestRows.length).toBe(10);
    const row20 = [...bestRows].find((r) => r.firstElementChild?.textContent === "20 min")!;
    console.log("Bestwerte 20 min:", [...row20.children].map((c) => c.textContent).join(" | "));
    expect(row20.querySelectorAll(".best-cell").length).toBeGreaterThanOrEqual(4);
    fireEvent.change(document.querySelector(".bests input[type=date]")!, { target: { value: "2026-09-01" } });
    expect(document.querySelector(".bests-table th.cmp")!.textContent).toContain("1.9.2026");
    fireEvent.click(screen.getByRole("radio", { name: "30 Tage" }));
    expect(document.querySelector(".ftp-hint, .bests")).not.toBeNull();
    fireEvent.click(row20.querySelector(".best-cell button")!);
    expect(await screen.findByText("Bestwerte dieser Fahrt")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Profil öffnen"));
    await screen.findByText(/Track Record/);

    // Fahren-Ansicht zeigt W/kg mit neuem Gewicht
    fireEvent.click(within(nav).getByText("Fahren"));
    expect(document.querySelector(".ride-left .wkg")).not.toBeNull();
    expect(document.querySelector(".live-bests")).not.toBeNull(); // Bestwerte heute vs. 90 Tage
    expect(document.querySelector(".cstats .flame")!.textContent).toMatch(/kcal/); // Standard: Flamme + kcal

    // Trainings: Kollektionen, Chilis, Auswahl
    fireEvent.click(within(nav).getByText("Trainings"));
    expect(document.querySelectorAll(".wo-card").length).toBeGreaterThanOrEqual(35);
    fireEvent.click(screen.getByRole("button", { name: /Climb Academy/ }));
    const climbCards = document.querySelectorAll(".wo-card");
    expect(climbCards.length).toBeGreaterThanOrEqual(4);
    // Dauer kommt zur Art hinzu (kombiniert): Climb Academy unter 30 min gibt es nicht → leer mit Zuruecksetzen
    fireEvent.click(screen.getByRole("button", { name: /Unter 30 min/ }));
    expect(document.querySelectorAll(".wo-card").length).toBeLessThan(climbCards.length);
    fireEvent.click(screen.getByRole("button", { name: /^Alle Arten/ }));
    const shortNames = [...document.querySelectorAll(".wo-card header strong")].map((e) => e.textContent);
    console.log("Unter 30 min:", shortNames.join(", "));
    expect(shortNames.length).toBeGreaterThanOrEqual(4);
    fireEvent.click(screen.getByRole("button", { name: /^Alle \d/ }));
    const card = [...document.querySelectorAll(".wo-card")].find((c) => c.textContent?.includes("VO2max 4 × 4 min"))!;
    expect(card.querySelector(".chillies")!.getAttribute("aria-label")).toBe("5 von 5 Chilis");
    fireEvent.click(within(card as HTMLElement).getByText("Fahren"));
    expect((screen.getByLabelText("Workout wählen") as HTMLSelectElement).value).toBe("vo2-4x4");

    const real = errors.filter((e) => !/width\(0\) and height\(0\)|not implemented: HTMLCanvasElement/i.test(e));
    if (real.length) console.log("Konsole-Fehler:", real);
    expect(real).toEqual([]);
  });
});
