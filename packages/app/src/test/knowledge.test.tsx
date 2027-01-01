import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DeviceManager } from "@rideapp/devices";
import { KNOWLEDGE, defaultProfile } from "@rideapp/core";
import { App } from "../App";
import { db } from "../db";
import { saveProfile } from "../profileStore";

const start = (tab: "home" | "trainings" = "home") => {
  saveProfile({ ...defaultProfile(), name: "Alex", weightKg: 75, ftpHistory: [{ date: "2026-01-01", watts: 250 }] });
  render(<App manager={new DeviceManager()} initialTab={tab} />);
};

describe("Wissen: Kennzahlen erklärt", () => {
  beforeEach(async () => { localStorage.clear(); await db.rides.clear(); });
  afterEach(() => cleanup());

  it("ⓘ oben öffnet alle Themen in Gruppen; Suche filtert; Thema aufklappen zeigt Formel, „So rechnet RideApp“ und Querverweise", async () => {
    start();
    fireEvent.click(screen.getByRole("button", { name: "Wissen öffnen" }));
    expect(await screen.findByRole("heading", { name: "Wissen" })).toBeTruthy();
    expect(document.querySelectorAll(".kn-topic").length).toBe(KNOWLEDGE.length);
    fireEvent.change(screen.getByLabelText("Wissen durchsuchen"), { target: { value: "TSS" } });
    const tss = document.getElementById("wissen-tss")!;
    expect(tss).toBeTruthy();
    expect(within(tss).getByText(/Dauer \(s\) × NP × IF/)).toBeTruthy(); // bei Suche aufgeklappt
    fireEvent.change(screen.getByLabelText("Wissen durchsuchen"), { target: { value: "" } });
    const np = document.getElementById("wissen-np")!;
    fireEvent.click(within(np).getByRole("button", { expanded: false }));
    expect(within(np).getByText("So rechnet RideApp")).toBeTruthy();
    fireEvent.click(within(np).getByRole("button", { name: "IF" })); // Querverweis (Kürzel)
    expect(within(document.getElementById("wissen-if")!).getByText("So rechnet RideApp")).toBeTruthy();
  });

  it("ⓘ an einer Kennzahl springt direkt zum Thema (Trainings → Anstrengung)", async () => {
    start("trainings");
    fireEvent.click(await screen.findByRole("button", { name: "Erklärung: Anstrengung in Chilis" }));
    const t = await screen.findByText("Anstrengung in Chilis", { selector: "b" });
    const card = t.closest("article")!;
    expect(card.id).toBe("wissen-chillies");
    expect(within(card).getByText(/verbrauchte Kapazität \+/)).toBeTruthy();
  });

  it("Trainingslehre: Kollektion VO2max → ⓘ öffnet die Theorie mit Studien als Quellen", async () => {
    start("trainings");
    fireEvent.click(await screen.findByRole("button", { name: /VO2max/, pressed: false }));
    fireEvent.click(await screen.findByRole("button", { name: /Erklärung: Theorie zu .*VO2max/ }));
    const card = (await screen.findByText("VO2max-Intervalle", { selector: "b" })).closest("article")!;
    expect(card.id).toBe("wissen-vo2-intervals");
    expect(within(card).getByText(/Rønnestad et al\. 2020/)).toBeTruthy();
    expect(within(card).getByText(/Quellen/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: /Trainingslehre/ })).toBeTruthy();
  }, 30000);

  it("Leistungszonen: Tabelle mit sieben Zonen in % FTP", async () => {
    start();
    fireEvent.click(screen.getByRole("button", { name: "Wissen öffnen" }));
    const card = (await screen.findByText("Leistungszonen", { selector: "b" })).closest("article")!;
    fireEvent.click(within(card).getByRole("button", { expanded: false }));
    expect(within(card).getAllByRole("row")).toHaveLength(8);
    expect(within(card).getByText("91–105 %")).toBeTruthy();
  });
});
