import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceManager } from "@rideapp/devices";
import { App } from "../App";
import { backfillLongEfforts, db, saveRide, syncPowerMeters } from "../db";
import { RideDetail } from "../diary/RideDetail";
import { useRides } from "../useLive";
import { WORKOUT_LIBRARY, activeBike, bikeOdometer, countsForBests, newBike, simulateWorkout } from "@rideapp/core";
import { GarageScreen } from "../garage/GarageScreen";
import { loadProfile } from "../profileStore";

beforeEach(async () => { localStorage.clear(); await db.rides.clear(); vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const kpi = (label: string) => [...document.querySelectorAll(".garage .kpi")].find((k) => k.textContent?.includes(label))!.querySelector(".kpi-value")!.textContent!;
const num = (s: string) => Number(s.replace(",", ".").replace(/[^\d.]/g, ""));

describe("Garage", () => {
  it("Rad konfigurieren, hinzufügen, aktiv setzen; Wirkung und Formeln sichtbar", async () => {
    render(<App manager={new DeviceManager()} initialTab="ride" />);
    fireEvent.click(screen.getByLabelText("Garage öffnen"));
    expect(await screen.findByText("So rechnet RideApp: das Fahrmodell")).toBeTruthy();
    const road200 = num(kpi("Ebene, 200 W"));
    expect(road200).toBeGreaterThan(28);

    // Sitzposition Unterlenker -> schneller
    fireEvent.change(screen.getByLabelText("Sitzposition"), { target: { value: "drops" } });
    expect(num(kpi("Ebene, 200 W"))).toBeGreaterThan(road200);
    // schwere Laufraeder -> langsamer beschleunigen
    const acc = num(kpi("0 → 30 km/h mit 400 W"));
    fireEvent.change(screen.getByLabelText("Laufräder"), { target: { value: "heavy" } });
    expect(num(kpi("0 → 30 km/h mit 400 W"))).toBeGreaterThan(acc);

    // Level 1: Zeitfahrrad noch gesperrt (ab Level 15), Mountainbike frei
    const ttOpt = [...(screen.getByLabelText("Radtyp für neues Rad") as HTMLSelectElement).options].find((o) => o.value === "tt")!;
    expect(ttOpt.disabled).toBe(true);
    expect(ttOpt.textContent).toMatch(/ab Level 15/);
    fireEvent.change(screen.getByLabelText("Radtyp für neues Rad"), { target: { value: "mtb" } });
    fireEvent.click(screen.getByText("+ Rad hinzufügen"));
    expect(document.querySelectorAll(".bike-card")).toHaveLength(2);
    await act(async () => { fireEvent.click(screen.getByText("Als aktives Rad verwenden")); });
    const stored = JSON.parse(localStorage.getItem("rideapp.profile.v1")!);
    expect(stored.bikes).toHaveLength(2);
    expect(stored.bikes.find((b: { id: string }) => b.id === stored.activeBikeId).type).toBe("mtb");
    expect(stored.bikeWeightKg).toBe(12.5); // aktives Rad-Gewicht fuer Altbestand
    console.log("Garage:", [...document.querySelectorAll(".bike-card")].map((c) => c.textContent).join(" | "));

    // Profil zeigt das aktive Rad und Alter-Feld
    fireEvent.click(screen.getByLabelText("Profil öffnen"));
    await screen.findByText(/Track Record/);
    expect(document.querySelector(".pc-facts")!.textContent).toMatch(/Mountainbike/);
  });

  it("Radtypen nach Level: Zeitfahrrad ab 15, Premium/Retro erst ab 35/40; gesperrter Typ nicht hinzufügbar", () => {
    const base = loadProfile();
    const view = (level: number) => {
      cleanup();
      render(<GarageScreen profile={base} onChange={() => {}} level={level} />);
      const sel = screen.getByLabelText("Radtyp für neues Rad") as HTMLSelectElement;
      return Object.fromEntries([...sel.options].map((o) => [o.value, !o.disabled]));
    };
    expect(view(1)).toMatchObject({ road: true, aero: false, tt: false, superbike: false, retro: false });
    expect(view(15)).toMatchObject({ aero: true, tt: true, superbike: false, retro: false });
    expect(view(40)).toMatchObject({ superbike: true, retro: true });
    view(1);
    fireEvent.change(screen.getByLabelText("Radtyp für neues Rad"), { target: { value: "superbike" } });
    expect((screen.getByText("+ Rad hinzufügen") as HTMLButtonElement).disabled).toBe(true);
  });

  it("Rad-Bild: Vorschau, eigene Rahmenfarbe, Bild in Kopfzeile und Fahrbild-Leiste", async () => {
    render(<App manager={new DeviceManager()} initialTab="ride" />);
    // Fahrbild: aktives Rad als Bild, Klick oeffnet die Garage
    const chip = await screen.findByRole("button", { name: /Aktives Rad: .* – in der Garage wechseln/ });
    expect(chip.querySelector("svg[role=img]")).toBeTruthy();
    fireEvent.click(chip);
    await screen.findByText("So rechnet RideApp: das Fahrmodell");
    const hero = document.querySelector(".bike-hero-art")!;
    expect(hero.innerHTML).toContain("#e5304a"); // Rennrad-Vorlage rot
    // Freischaltungs-Chips mit Bild
    expect(document.querySelectorAll(".bike-unlocks .bu-art").length).toBe(8);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Rahmenfarbe #33d17a" })); });
    expect(document.querySelector(".bike-hero-art")!.innerHTML).toContain("#33d17a");
    expect(screen.getByLabelText("Garage öffnen").innerHTML).toContain("#33d17a");
    const stored = JSON.parse(localStorage.getItem("rideapp.profile.v1")!);
    expect(stored.bikes[0].color).toBe("#33d17a");
    // zurueck zur Vorlage
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Rahmenfarbe: Vorlage" })); });
    expect(JSON.parse(localStorage.getItem("rideapp.profile.v1")!).bikes[0].color).toBeUndefined();
  });

  it("Showroom, Upgrade-Tipps, Lackierung, Kilometerzähler mit Wartung und Rad-Duell", async () => {
    let profile = loadProfile();
    const bike = activeBike(profile);
    profile = { ...profile, bikes: [{ ...bike, type: "city", wheels: "heavy", tyres: "city", position: "upright", weightKg: 15 }], activeBikeId: bike.id };
    const rides = [
      { id: "r1", startedAt: 1, source: "live", summary: { distanceKm: 160, durationSec: 5 * 3600 }, bike: { id: bike.id, name: bike.name } },
      { id: "r2", startedAt: 2, source: "live", summary: { distanceKm: 150, durationSec: 5 * 3600 }, bike: { id: bike.id, name: bike.name } },
      { id: "r3", startedAt: 3, source: "live", summary: { distanceKm: 40, durationSec: 3600 } },
    ] as never;
    const Harness = () => {
      const [p, setP] = useState(profile);
      profile = p;
      return <GarageScreen profile={p} onChange={setP} level={1} rides={rides} />;
    };
    render(<Harness />);
    // Kilometerzaehler: nur die zwei zugeordneten Fahrten
    const odo = screen.getByLabelText("Kilometerzähler").textContent!;
    expect(odo).toMatch(/310\s*km/);
    expect(odo).toMatch(/Fahrten2/);
    expect(screen.getByRole("button", { name: /1 Fahrt ohne Rad/ })).toBeTruthy();
    // Spielwerte als Meter
    expect(screen.getByRole("meter", { name: "Aero" }).getAttribute("aria-valuenow")).toMatch(/^\d+$/);
    // Kette oelen (300 km) ist faellig -> Erledigt setzt den Zaehlerstand
    // springt zur Wartung, ohne die Adresse zu aendern (sonst wertet die App das als „Zurück“)
    fireEvent.click(screen.getByRole("button", { name: /1 Wartung fällig/ }));
    expect(window.location.hash).toBe("");
    expect(document.activeElement).toBe(screen.getByRole("region", { name: "Wartung" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Erledigt: Kette reinigen & ölen" })); });
    expect(profile.bikes![0]!.service?.chainLube).toBe(310);
    expect(screen.queryByText(/Wartung fällig/)).toBeNull();
    // Upgrade einbauen: Reifen werden zu Rennreifen
    const before = Number(screen.getByRole("meter", { name: "Rollen" }).getAttribute("aria-valuenow"));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /^Einbauen: Reifen/ })); });
    expect(profile.bikes![0]!.tyres).toBe("race");
    expect(Number(screen.getByRole("meter", { name: "Rollen" }).getAttribute("aria-valuenow"))).toBeGreaterThan(before);
    // Lackierung: Verlauf mit eigener Akzentfarbe
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Verlauf/ })); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Akzentfarbe #f6d32d" })); });
    expect(profile.bikes![0]).toMatchObject({ finish: "fade", accent: "#f6d32d" });
    expect(document.querySelector(".bike-hero-art linearGradient")).toBeTruthy();
    // Duell gegen die Zeitfahr-Vorlage: das Stadtrad verliert
    fireEvent.change(screen.getByLabelText("Gegner im Duell"), { target: { value: "type:tt" } });
    expect(screen.getByRole("status").textContent).toMatch(/Vorlage: Zeitfahrrad gewinnt mit/);
  });

  it("Rad einer älteren Fahrt im Tagebuch nachtragen, ändern und entfernen", async () => {
    const profile = { ...loadProfile(), bikes: [newBike("road", "bike-1", "Renner"), newBike("gravel", "bike-2", "Gravel")], activeBikeId: "bike-1" };
    const w = WORKOUT_LIBRARY[0]!;
    const rec = await saveRide({ streams: simulateWorkout(w, { ftp: 250, maxHr: 190, rand: () => 0.5, durationSec: 600 }), startedAt: Date.now(), profile, workout: w });
    await db.rides.where("id").equals(rec.id).modify((r) => { delete r.bike; }); // wie vor Version 1.13
    const Harness = () => { const rides = useRides(), r = rides[0]; return r ? <RideDetail ride={r} rides={rides} profile={profile} onBack={() => {}} /> : null; };
    render(<Harness />);
    const select = await screen.findByLabelText("Rad dieser Fahrt") as HTMLSelectElement;
    expect(select.value).toBe("");
    const pick = async (id: string) => { fireEvent.change(select, { target: { value: id } }); await waitFor(() => expect(select.value).toBe(id)); return db.rides.toArray(); };
    let rides = await pick("bike-2");
    expect(rides[0]!.bike).toEqual({ id: "bike-2", name: "Gravel" });
    expect(bikeOdometer(profile.bikes[1]!, rides).km).toBeCloseTo(rec.summary.distanceKm);
    rides = await pick("bike-1");
    expect(bikeOdometer(profile.bikes[1]!, rides).rides).toBe(0);
    rides = await pick("");
    expect("bike" in rides[0]!).toBe(false);
  });

  it("Fahrten ohne Rad direkt in der Garage zuordnen; Leistungsmesser am Rad lässt gemessene Outdoor-Fahrt zählen", async () => {
    const w = WORKOUT_LIBRARY[0]!;
    let profile = { ...loadProfile(), bikes: [newBike("road", "bike-1", "Renner")], activeBikeId: "bike-1" };
    const mk = () => saveRide({ streams: simulateWorkout(w, { ftp: 250, maxHr: 190, rand: () => 0.5, durationSec: 7300 }), startedAt: Date.now(), profile, workout: w });
    const a = await mk(), b = await mk();
    await db.rides.toCollection().modify((r) => { delete r.bike; delete r.summary.bestEfforts[7200]; if (r.id === b.id) { r.source = "outdoor"; r.outdoor = { powerEstimated: false }; } });
    const Harness = () => { const [p, setP] = useState(profile); profile = p; return <GarageScreen profile={p} onChange={setP as never} level={1} rides={useRides()} />; };
    render(<Harness />);
    fireEvent.click(await screen.findByRole("button", { name: /2 Fahrten ohne Rad/ }));
    expect(screen.getByText(/⚡ gemessen/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Alle auswählen" }));
    fireEvent.click(screen.getByRole("button", { name: /^2 Fahrten .*„Renner“ zuordnen/ }));
    await waitFor(() => expect(screen.getByLabelText("Kilometerzähler", { selector: "dl" }).textContent).toMatch(/Fahrten2/));
    // Standard: kein Leistungsmesser
    const out = async () => (await db.rides.get(b.id))!;
    expect(await syncPowerMeters(await db.rides.toArray(), profile)).toBe(0);
    expect(countsForBests(await out())).toBe(false);
    fireEvent.click(screen.getByLabelText(/Leistungsmesser am Rad/));
    expect(await syncPowerMeters(await db.rides.toArray(), profile)).toBe(1);
    expect(countsForBests(await out())).toBe(true);
    // lange Bestwerte aelterer Fahrten werden nachgerechnet, nur einmal
    expect(await backfillLongEfforts()).toBe(2);
    expect((await db.rides.get(a.id))!.summary.bestEfforts[7200]).toBeCloseTo(a.summary.bestEfforts[7200]!, 0);
    expect(await backfillLongEfforts()).toBe(0);
    fireEvent.click(screen.getByLabelText(/Leistungsmesser am Rad/));
    await syncPowerMeters(await db.rides.toArray(), profile);
    expect(countsForBests(await out())).toBe(false);
  });
});
