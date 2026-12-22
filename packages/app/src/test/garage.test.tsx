import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceManager } from "@rideapp/devices";
import { App } from "../App";
import { db } from "../db";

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

    // Zeitfahrrad hinzufuegen und aktiv setzen
    fireEvent.change(screen.getByLabelText("Radtyp für neues Rad"), { target: { value: "tt" } });
    fireEvent.click(screen.getByText("+ Rad hinzufügen"));
    expect(document.querySelectorAll(".bike-card")).toHaveLength(2);
    await act(async () => { fireEvent.click(screen.getByText("Als aktives Rad verwenden")); });
    const stored = JSON.parse(localStorage.getItem("rideapp.profile.v1")!);
    expect(stored.bikes).toHaveLength(2);
    expect(stored.bikes.find((b: { id: string }) => b.id === stored.activeBikeId).type).toBe("tt");
    expect(stored.bikeWeightKg).toBe(9); // aktives Rad-Gewicht fuer Altbestand
    console.log("Garage:", [...document.querySelectorAll(".bike-card")].map((c) => c.textContent).join(" | "));

    // Profil zeigt das aktive Rad und Alter-Feld
    fireEvent.click(screen.getByLabelText("Profil öffnen"));
    await screen.findByText(/Track Record/);
    expect(document.querySelector(".pc-facts")!.textContent).toMatch(/Zeitfahrrad/);
  });
});
