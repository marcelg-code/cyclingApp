import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DeviceManager } from "@rideapp/devices";
import { VIRTUAL_ROUTES, WORKOUT_LIBRARY, createPlan, filterWorkouts, defaultProfile, isValidPlan, targetPowerAt, templateById, type UserProfile } from "@rideapp/core";
import { App } from "../App";
import { db } from "../db";
import { loadProfile, saveProfile } from "../profileStore";

/** Minimaler DataTransfer fuer Drag & Drop in jsdom */
const dataTransfer = () => {
  const data: Record<string, string> = {};
  return { data, effectAllowed: "", dropEffect: "", setData: (k: string, v: string) => { data[k] = v; }, getData: (k: string) => data[k] ?? "" };
};
const start = (p: Partial<UserProfile> = {}) => {
  saveProfile({ ...defaultProfile(), name: "Alex", weightKg: 75, ftpHistory: [{ date: "2026-01-01", watts: 200 }], ...p });
  render(<App manager={new DeviceManager()} initialTab="trainings" />);
};
const tab = async (name: string) => fireEvent.click(await screen.findByRole("tab", { name }));

describe("Trainings: Baukasten, Pläne, Strecken", () => {
  beforeEach(async () => { localStorage.clear(); await db.rides.clear(); await db.routes.clear(); });
  afterEach(() => cleanup());

  it("Kollektion: über 140 Trainings mit wissenschaftlicher Einordnung", async () => {
    start();
    expect(await screen.findByText(/14\d Workouts/)).toBeTruthy();
    expect(screen.getAllByText(/📚/).length).toBeGreaterThan(50);
    expect(screen.getByText(/Ermüdungsresistenz/, { selector: "button" })).toBeTruthy();
  });

  it("Vorschau: Klick auf ein Training zeigt Ablauf mit Watt zur FTP, Escape schließt", async () => {
    start();
    await screen.findByText(/14\d Workouts/);
    fireEvent.click(screen.getByRole("button", { name: "Vorschau: Regenerative Ausfahrt 2 h" }));
    // lazy geladen; direkte Abfrage statt findByRole (Rollenberechnung ueber 149 Karten ist in jsdom sehr langsam)
    const dlg = await waitFor(() => { const d = document.querySelector<HTMLElement>('[role="dialog"].wo-preview'); if (!d) throw new Error("Dialog fehlt"); return d; }, { timeout: 10000 });
    expect(dlg.getAttribute("aria-label")).toBe("Vorschau: Regenerative Ausfahrt 2 h");
    expect(within(dlg).getAllByText(/2:00 h|120 min|2 h/).length).toBeGreaterThan(0);
    expect(within(dlg).getByRole("region", { name: "Ablauf" }).textContent).toMatch(/114 W/); // 57 % von 200 W
    expect(within(dlg).getByRole("button", { name: /Fahren/ })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
  }, 60000);

  it("Weitere Filter (TSS, Intensität, Herkunft …) und Sortierung nach jeder Kennzahl", async () => {
    start();
    await screen.findByText(/14\d Workouts/);
    const cards = () => [...document.querySelectorAll(".wo-card")];
    const total = cards().length;
    const more = screen.getByRole("button", { name: /Weitere Filter/ });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(more);
    const tss = screen.getByRole("group", { name: "TSS" });
    const low = within(tss).getByRole("button", { name: /unter 30/ });
    const n = Number(low.textContent!.match(/(\d+)$/)![1]);
    fireEvent.click(low);
    expect(cards().length).toBe(n);
    expect(n).toBeLessThan(total);
    for (const c of cards()) expect(Number(c.querySelector(".wo-meta")!.textContent!.match(/TSS (\d+)/)![1])).toBeLessThanOrEqual(30);
    expect(more.textContent).toMatch(/1$/); // Zaehler der aktiven weiteren Filter
    expect(screen.getByRole("status").textContent).toMatch(/TSS unter 30/);
    // Herkunft „Mit Studie“ zusaetzlich (UND)
    fireEvent.click(within(screen.getByRole("group", { name: "Herkunft" })).getByRole("button", { name: /Mit Studie/ }));
    expect(cards().length).toBeLessThanOrEqual(n);
    for (const c of cards()) expect(c.textContent).toMatch(/📚/);
    fireEvent.click(within(screen.getByRole("status")).getByRole("button", { name: "Filter zurücksetzen" }));
    expect(cards().length).toBe(total);
    // Sortieren: TSS absteigend → erste Karte hat den hoechsten TSS
    fireEvent.change(screen.getByLabelText("Sortieren nach"), { target: { value: "tss" } });
    const tssOf = () => cards().map((c) => Number(c.querySelector(".wo-meta")!.textContent!.match(/TSS (\d+)/)![1]));
    const up = tssOf();
    expect(up[0]).toBeLessThanOrEqual(up[up.length - 1]!);
    fireEvent.click(screen.getByRole("button", { name: /Aufsteigend – umschalten/ }));
    const down = tssOf();
    expect(down[0]).toBe(Math.max(...up));
    for (let i = 1; i < down.length; i++) expect(down[i]!).toBeLessThanOrEqual(down[i - 1]!);
    // nach Name
    fireEvent.change(screen.getByLabelText("Sortieren nach"), { target: { value: "name" } });
    const names = cards().map((c) => c.querySelector("header strong")!.textContent!);
    expect(names).toEqual([...names].sort(new Intl.Collator("de", { sensitivity: "base", numeric: true }).compare));
  }, 60000);

  it("Filter: Dauer und Trainingsart lassen sich kombinieren; Zähler, Zusammenfassung, Zurücksetzen", async () => {
    start();
    await screen.findByText(/14\d Workouts/);
    const dauer = screen.getByRole("group", { name: "Dauer" }), art = screen.getByRole("group", { name: "Trainingsart" });
    const cards = () => document.querySelectorAll(".wo-card").length;
    const total = cards();
    fireEvent.click(within(dauer).getByRole("button", { name: /30–60 min/ }));
    const afterDur = cards();
    expect(afterDur).toBeLessThan(total);
    // Art zusaetzlich waehlen: Dauer bleibt aktiv (frueher hat die Art die Dauer ersetzt)
    fireEvent.click(within(art).getByRole("button", { name: /VO2max/ }));
    expect(within(dauer).getByRole("button", { name: /30–60 min/ }).getAttribute("aria-pressed")).toBe("true");
    expect(within(art).getByRole("button", { name: /VO2max/ }).getAttribute("aria-pressed")).toBe("true");
    const both = cards();
    expect(both).toBeGreaterThan(0);
    expect(both).toBeLessThan(afterDur);
    expect(both).toBe(filterWorkouts(WORKOUT_LIBRARY, { duration: "30-60", type: "vo2max" }).length);
    // Zaehler am Art-Knopf = Treffer mit der aktuellen Dauer
    expect(within(art).getByRole("button", { name: /VO2max/ }).textContent).toMatch(new RegExp(`${both}$`));
    const summary = screen.getByRole("status");
    expect(summary.textContent).toMatch(new RegExp(`^${both} Trainings · ⏱ 30–60 min · 🫀 VO2max`));
    // jede Karte erfuellt beide Filter
    for (const c of document.querySelectorAll(".wo-card")) expect(c.textContent).toMatch(/VO2max/);
    // Zuruecksetzen
    fireEvent.click(within(summary).getByRole("button", { name: "Filter zurücksetzen" }));
    expect(cards()).toBe(total);
    expect(screen.queryByText(/Filter zurücksetzen/)).toBeNull();
  });

  it("Baukasten: Bausteine per Drag & Drop, Werte in % FTP mit Watt, speichern und fahren", async () => {
    start();
    await tab("Baukasten");
    expect(await screen.findByText("Workout-Baukasten")).toBeTruthy();
    const list = screen.getByRole("list", { name: "Ablauf" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3); // Einfahren, Ausfahren + Ablagezone
    // Sweet Spot aus der Palette vor das Ausfahren ziehen
    const dt = dataTransfer();
    fireEvent.dragStart(screen.getByRole("button", { name: "Baustein Sweet Spot anhängen" }), { dataTransfer: dt });
    const rows = within(list).getAllByRole("listitem");
    fireEvent.dragOver(rows[1]!, { dataTransfer: dt, clientY: 0 });
    fireEvent.drop(list, { dataTransfer: dt });
    let names = within(list).getAllByLabelText("Name des Abschnitts").map((i) => (i as HTMLInputElement).value);
    expect(names).toEqual(["Einfahren", "Sweet Spot", "Ausfahren"]);
    // Intervalle per Klick anhaengen und per Drag & Drop an den Anfang verschieben
    fireEvent.click(screen.getByRole("button", { name: "Baustein Intervalle anhängen" }));
    const dt2 = dataTransfer();
    const items = within(list).getAllByRole("listitem");
    fireEvent.dragStart(items[3]!, { dataTransfer: dt2 });
    fireEvent.dragOver(items[0]!, { dataTransfer: dt2, clientY: 0 });
    fireEvent.drop(list, { dataTransfer: dt2 });
    expect(within(list).getAllByLabelText("Wiederholungen")).toHaveLength(1);
    expect(within(list).getAllByRole("listitem")[0]!.querySelector("[aria-label='Wiederholungen']")).toBeTruthy();
    // Wert in % FTP aendern → Watt folgen der FTP (200 W)
    const sweet = within(list).getAllByLabelText("Ziel in % FTP")[0] as HTMLInputElement;
    fireEvent.change(sweet, { target: { value: "95" } });
    expect(screen.getAllByText("= 190 W").length).toBeGreaterThan(0);
    // Vorschau mit anderer FTP: nur die Anzeige aendert sich
    fireEvent.change(screen.getByLabelText(/Watt-Vorschau bei FTP/), { target: { value: "300" } });
    expect(screen.getAllByText("= 285 W").length).toBeGreaterThan(0);
    fireEvent.change(screen.getByDisplayValue("Mein Workout"), { target: { value: "Mein Dienstag" } });
    fireEvent.click(screen.getByText("Speichern"));
    expect(await screen.findByText(/„Mein Dienstag“ gespeichert/)).toBeTruthy();
    // nochmal speichern: kein Duplikat
    fireEvent.click(screen.getByText("Speichern"));
    const saved = loadProfile().customWorkouts!;
    expect(saved).toHaveLength(1);
    expect(saved[0]!.id).toMatch(/^my-/);
    const w = saved[0]!;
    // relativ zur FTP: Sweet-Spot-Abschnitt ergibt bei 200 W und 300 W unterschiedliche Watt
    const ssStart = (5 * 360) + 600; // 5 × (3+3 min) Intervalle + 10 min Einfahren
    expect(targetPowerAt(w, ssStart + 10, 200)).toBe(190);
    expect(targetPowerAt(w, ssStart + 10, 300)).toBe(285);
    // in der Liste unter „Meine“ und fahrbar
    await tab("Workouts");
    fireEvent.click(screen.getByText(/⭐ Meine/));
    const card = (await screen.findByText("Mein Dienstag")).closest("article")!;
    fireEvent.click(within(card as HTMLElement).getByRole("button", { name: "Fahren" }));
    await waitFor(() => expect((screen.getByLabelText("Workout wählen") as HTMLSelectElement).value).toBe(w.id));
  });

  it("Eingebautes Workout als Vorlage anpassen, eigenes löschen", async () => {
    start();
    await screen.findByText(/Workouts ·/);
    fireEvent.change(screen.getByLabelText("Trainings durchsuchen"), { target: { value: "Rønnestad" } });
    fireEvent.click((await screen.findAllByText("Anpassen"))[0]!);
    expect(await screen.findByDisplayValue(/\(angepasst\)/)).toBeTruthy();
    fireEvent.click(screen.getByText("Speichern"));
    await screen.findByText(/gespeichert/);
    expect(loadProfile().customWorkouts).toHaveLength(1);
    await tab("Workouts");
    fireEvent.click(screen.getByText(/⭐ Meine/));
    fireEvent.click(await screen.findByRole("button", { name: /löschen$/ }));
    fireEvent.click(screen.getByRole("button", { name: "Ja" }));
    await waitFor(() => expect(loadProfile().customWorkouts).toHaveLength(0));
  });

  it("Trainingsplan: Level erkannt, Vorschau, starten, Wochenansicht, Home zeigt Plan", async () => {
    start({ weightKg: 75, ftpHistory: [{ date: "2026-01-01", watts: 150 }] });
    await tab("Pläne");
    expect(await screen.findByText("Trainingsplan")).toBeTruthy();
    expect(screen.getByRole("option", { name: "Einsteiger (erkannt)" })).toBeTruthy(); // 2 W/kg → Einsteiger
    // Plan-Finder: Antworten → begruendete Vorschlaege, der beste ist gewaehlt
    fireEvent.click(within(screen.getByRole("group", { name: "Ziel" })).getByText("Sprint"));
    expect(within(screen.getByRole("group", { name: "Vorschläge" })).getAllByRole("button")[0]!.textContent).toMatch(/Sprint & Antritt.*Passt am besten/);
    fireEvent.change(screen.getByLabelText("Längste Einheit werktags"), { target: { value: "60" } });
    // Datenbank: Suche findet Profi-Plaene, mit Quelle und Hinweis
    fireEvent.click(screen.getByRole("tab", { name: /Alle Pläne/ }));
    fireEvent.change(screen.getByLabelText("Pläne durchsuchen"), { target: { value: "pogacar" } });
    fireEvent.click(screen.getByRole("button", { name: /nach Pogačar/ }));
    expect(screen.getByText(/Kein Originalplan/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Cycling Weekly/ }).getAttribute("href")).toMatch(/^https:/);
    fireEvent.change(screen.getByLabelText("Pläne durchsuchen"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /Sweet Spot und Schwelle im 3:1/ }));
    fireEvent.click(screen.getByRole("button", { name: "Mittwoch" }));
    fireEvent.click(screen.getByRole("button", { name: "diese Woche" }));
    expect(screen.getByRole("tablist", { name: "Belastung (TSS) je Woche" }).children).toHaveLength(8);
    fireEvent.click(screen.getByText("▶ Plan starten"));
    expect(await screen.findByText(/📈 FTP steigern/)).toBeTruthy();
    const plan = loadProfile().plan;
    expect(isValidPlan(plan)).toBe(true);
    expect(plan!.level).toBe("beginner");
    expect(plan!.weeks[1]!.sessions.map((s) => s.day)).toEqual([1, 2, 3, 5, 6]);
    expect(plan!.weeks[0]!.sessions.every((s) => s.day >= (new Date().getDay() + 6) % 7)).toBe(true); // Start diese Woche: ab heute
    expect(plan!.custom?.weekdayMax).toBe(60);
    expect(screen.getByText(/Woche 1 von 8/)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Fahren" }).length).toBeGreaterThan(0);
    // Home: Plan-Karte
    fireEvent.click(within(screen.getByRole("navigation")).getByText("Home"));
    const card = await screen.findByRole("region", { name: "Trainingsplan" });
    expect(within(card).getByRole("list", { name: /^Planwoche 1:/ }).children).toHaveLength(7);
    // Plan beenden
    fireEvent.click(within(screen.getByRole("navigation")).getByText("Trainings"));
    await tab("Pläne");
    fireEvent.click(await screen.findByText("Plan beenden"));
    fireEvent.click(screen.getByRole("button", { name: "Ja" }));
    await waitFor(() => expect(loadProfile().plan).toBeUndefined());
  });

  it("Plan passt sich beim Start an: verpasste Woche → leichter, Hinweis im Plan", async () => {
    const plan = createPlan({ id: "p1", template: templateById("ftp")!, level: "intermediate", daysPerWeek: 3, weeks: 8, start: Date.now() - 7 * 86_400_000, /* Montag der Vorwoche → genau eine Woche abgeschlossen */ ftp: 200, now: 0, lib: WORKOUT_LIBRARY });
    start({ plan });
    await waitFor(() => expect(loadProfile().plan!.evaluated).toBe(1));
    const adapted = loadProfile().plan!;
    expect(adapted.shift).toBe(-1);
    expect(adapted.weeks[0]).toEqual(plan.weeks[0]);
    await tab("Pläne");
    expect(await screen.findByText("Anpassungen")).toBeTruthy();
    expect(screen.getByText(/0 von 3 Einheiten/)).toBeTruthy();
  });

  it("Strecken: alle Welten, Filter nach Länge/Gelände, Strecke wählen und fahren", async () => {
    start();
    await tab("Strecken");
    expect(await screen.findByText("Welten & Strecken")).toBeTruthy();
    expect(document.querySelectorAll(".route-card")).toHaveLength(VIRTUAL_ROUTES.length);
    fireEvent.click(screen.getByRole("button", { name: "über 30 km" }));
    const long = document.querySelectorAll(".route-card").length;
    expect(long).toBeGreaterThanOrEqual(3);
    expect(long).toBeLessThan(VIRTUAL_ROUTES.length);
    fireEvent.click(screen.getByRole("button", { name: "Jede Länge" }));
    fireEvent.click(screen.getByRole("button", { name: /Stadt bei Nacht/ }));
    expect(screen.getByText("Neonstadt")).toBeTruthy();
    fireEvent.click(within(screen.getByText("Neonstadt").closest("article")!).getByRole("button", { name: "Fahren" }));
    await waitFor(() => expect((screen.getByLabelText("Strecke wählen") as HTMLSelectElement).value).toBe("neonstadt"));
    expect(screen.getByRole("img", { name: "Virtuelle Strecke Neonstadt" })).toBeTruthy();
    // Auswahl im Fahrbild nach Welten gruppiert
    expect(document.querySelectorAll("select[aria-label='Strecke wählen'] optgroup").length).toBe(6);
  });
});
