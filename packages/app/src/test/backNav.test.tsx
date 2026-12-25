import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DeviceManager } from "@rideapp/devices";
import { defaultProfile } from "@rideapp/core";
import { App } from "../App";
import { db } from "../db";
import { saveProfile } from "../profileStore";

const start = (tab: "home" | "trainings" = "home") => {
  saveProfile({ ...defaultProfile(), name: "Alex", weightKg: 75, ftpHistory: [{ date: "2026-01-01", watts: 250 }] });
  render(<App manager={new DeviceManager()} initialTab={tab} />);
};
const back = () => screen.getByRole("button", { name: "Zurück" }) as HTMLButtonElement;
const activeTab = () => document.querySelector(".topbar .tab.active")?.textContent;

describe("Zurück in der Desktop-App", () => {
  beforeEach(async () => { localStorage.clear(); await db.rides.clear(); });
  afterEach(() => cleanup());

  it("ohne Verlauf ausgegraut; Wissen → Zurück führt zur vorherigen Ansicht, mehrere Schritte nacheinander", async () => {
    start();
    expect(back().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Tagebuch" }));
    expect(activeTab()).toBe("Tagebuch");
    fireEvent.click(screen.getByRole("button", { name: "Wissen öffnen" }));
    expect(await screen.findByRole("heading", { name: "Wissen" })).toBeTruthy();
    expect(back().disabled).toBe(false);
    fireEvent.click(back());
    await waitFor(() => expect(activeTab()).toBe("Tagebuch"));
    fireEvent.click(back());
    await waitFor(() => expect(activeTab()).toBe("Home"));
    await waitFor(() => expect(back().disabled).toBe(true));
  });

  it("ⓘ an einer Kennzahl → Zurück landet wieder in den Trainings", async () => {
    start("trainings");
    fireEvent.click(await screen.findByRole("button", { name: "Erklärung: Anstrengung in Chilis" }));
    expect(await screen.findByRole("heading", { name: "Wissen" })).toBeTruthy();
    fireEvent.click(back());
    await waitFor(() => expect(activeTab()).toBe("Trainings"));
    expect(screen.queryByRole("heading", { name: "Wissen" })).toBeNull();
  });

  it("Browser-Zurück (Alt+←, Maustaste) wirkt genauso", async () => {
    start();
    fireEvent.click(screen.getByRole("button", { name: "Wissen öffnen" }));
    expect(await screen.findByRole("heading", { name: "Wissen" })).toBeTruthy();
    window.history.back();
    await waitFor(() => expect(activeTab()).toBe("Home"));
  });
});
