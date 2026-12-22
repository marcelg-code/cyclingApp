import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SPECIAL_JERSEYS, type UserProfile } from "@rideapp/core";
import { Celebration } from "../components/Celebration";
import type { StoredAchievement } from "../db";

const profile = { id: "u1", name: "Alex", weightKg: 75, ftpHistory: [{ date: "2026-01-01", watts: 250 }] } as unknown as UserProfile;
const jersey = SPECIAL_JERSEYS[0]!;
const ach = (o: Partial<StoredAchievement>): StoredAchievement =>
  ({ key: "k", at: Date.now(), rideId: "r1", kind: "milestone", icon: "🎉", title: "Erfolg", ...o }) as StoredAchievement;

describe("Celebration", () => {
  afterEach(cleanup);
  it("normale Erfolge: dezenter Hinweis ohne Dialog", () => {
    render(<Celebration items={[ach({ title: "100. Fahrt" })]} jerseys={[]} profile={profile} onWear={vi.fn()} onShowAll={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole("status").textContent).toContain("100. Fahrt");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Level-Aufstieg: Dialog mit Level und Titel, Escape schliesst", () => {
    const onClose = vi.fn();
    render(<Celebration items={[ach({ key: "level:5", kind: "level", value: 5, title: "Level 5 erreicht" }), ach({ key: "x", title: "Wochenziel" })]} jerseys={[]} profile={profile} onWear={vi.fn()} onShowAll={vi.fn()} onClose={onClose} />);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText("Level 5 erreicht!")).toBeTruthy();
    expect(screen.getByText(/Wochenziel/)).toBeTruthy();
    expect(screen.getByLabelText("Neu freigeschaltet").textContent).toContain("Winkel"); // Level 5: Muster „Winkel“
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("Level-Aufstieg zeigt neu freigeschaltete Raeder und Muster", () => {
    render(<Celebration items={[ach({ key: "level:8", kind: "level", value: 8, title: "Level 8 erreicht" })]} jerseys={[]} profile={profile} onWear={vi.fn()} onShowAll={vi.fn()} onClose={vi.fn()} />);
    const list = screen.getByLabelText("Neu freigeschaltet").textContent ?? "";
    expect(list).toContain("Aero-Rennrad");
    expect(list).toContain("Punkte");
  });

  it("neues Trikot: Ueberschrift, anziehen, danach als angezogen markiert", () => {
    const onWear = vi.fn();
    const { rerender } = render(<Celebration items={[]} jerseys={[jersey]} profile={profile} onWear={onWear} onShowAll={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText("Trikot freigeschaltet!")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Jetzt tragen" }));
    expect(onWear).toHaveBeenCalledWith(jersey.id);
    const worn = { ...profile, avatar: { style: "rider", color: "#3da5ff", rider: { helmet: "#fff", jersey: "#fff", accent: "#000", pattern: "plain", skin: "#eac0a2", glasses: false, special: jersey.id } } } as UserProfile;
    rerender(<Celebration items={[]} jerseys={[jersey]} profile={worn} onWear={onWear} onShowAll={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Jetzt tragen" })).toBeNull();
    expect(screen.getByText("Angezogen ✓")).toBeTruthy();
  });
});
