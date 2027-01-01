import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WORKOUT_LIBRARY, createPlan, isHardKind, sessionDate, templateById, ymdOf, type RideRecord } from "@rideapp/core";
import { NextSession } from "../home/NextSession";

const monday = new Date(2027, 0, 4).getTime();
const plan = createPlan({ id: "p", template: templateById("ftp")!, level: "intermediate", daysPerWeek: 3, weeks: 8, start: monday, ftp: 250, lib: WORKOUT_LIBRARY, now: monday });
const [s1, s2] = plan.weeks[0]!.sessions;
const at = (day: number, h = 9) => sessionDate(plan, 0, day) + h * 3600_000;
const ride = (t: number, workoutId: string) => ({ id: `r${t}`, startedAt: t, workoutId, source: "live", summary: { tss: 60, durationSec: 3600 } }) as unknown as RideRecord;
const show = (now: number, rides: RideRecord[] = []) => {
  const fn = { onPreview: vi.fn(), onRide: vi.fn(), onPlan: vi.fn(), onChange: vi.fn() };
  render(<NextSession plan={plan} rides={rides} workouts={WORKOUT_LIBRARY} now={now} ftp={250} {...fn} />);
  return { ...fn, card: within(screen.getByRole("region", { name: "Trainingsplan" })) };
};
afterEach(cleanup);

describe("Home: nächste Einheit im Trainingsplan", () => {
  it("heute: fahren und Aufbau ansehen", () => {
    const { card, onRide, onPreview } = show(at(s1!.day));
    expect(card.getByRole("heading").textContent).toMatch(/^Heute: /);
    fireEvent.click(card.getByText("▶ Plan-Einheit fahren")); expect(onRide).toHaveBeenCalledWith(s1!.workoutId);
    fireEvent.click(card.getByTitle("Aufbau des Trainings ansehen")); expect(onPreview).toHaveBeenCalledWith(s1!.workoutId);
  });
  it("Einheit gefahren: Wochenleiste abgehakt, die folgende steht vorn", () => {
    const { card } = show(at(s1!.day, 20), [ride(at(s1!.day, 18), s1!.workoutId)]);
    expect(card.getByText(/Heutige Einheit erledigt/)).toBeTruthy();
    expect(card.queryByText("▶ Plan-Einheit fahren")).toBeNull();
    expect(card.getByRole("list", { name: "Planwoche 1: 1 von 3 Einheiten geschafft" })).toBeTruthy();
    expect(card.getByText(WORKOUT_LIBRARY.find((w) => w.id === s2!.workoutId)!.name)).toBeTruthy();
  });
  it("Ruhetag vor der Einheit: vorziehen möglich", () => {
    const { card, onRide } = show(at(s2!.day - 1));
    expect(card.getByRole("heading").textContent).toMatch(/^Morgen: /);
    fireEvent.click(card.getByText("Schon heute fahren")); expect(onRide).toHaveBeenCalledWith(s2!.workoutId);
  });
  it("nach einem harten Tag kein Vorziehen der nächsten harten Einheit", () => {
    expect([s1!.kind, s2!.kind].every(isHardKind)).toBe(true);
    const { card } = show(at(s2!.day - 1), [ride(at(s1!.day), s1!.workoutId)]);
    expect(card.queryByText("Schon heute fahren")).toBeNull();
    expect(card.getByText(/Ruhetag – Erholung/)).toBeTruthy();
  });
  it("Plan zu Ende: Weg zum neuen Plan", () => {
    const { card, onPlan } = show(monday + 60 * 86_400_000);
    expect(card.getByRole("heading").textContent).toMatch(/abgeschlossen/);
    fireEvent.click(card.getByText("Neuen Plan finden")); expect(onPlan).toHaveBeenCalled();
  });
  it("Kalenderdatei mit Uhrzeit und Erinnerung", async () => {
    let file: Blob | null = null;
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (b: Blob) => { file = b; return "blob:x"; }, revokeObjectURL: () => {} }));
    const { card } = show(at(s1!.day));
    fireEvent.click(card.getByText("📅 Erinnern"));
    fireEvent.change(card.getByLabelText(/Uhrzeit/), { target: { value: "06:15" } });
    fireEvent.click(card.getByRole("button", { name: /Termine laden/ }));
    await vi.waitFor(() => expect(file).not.toBeNull());
    const text = await new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.readAsText(file!); });
    expect(text).toContain("T061500"); expect(text).toContain("TRIGGER:-PT60M");
  });
});

describe("Plan pausieren und verschieben (Home)", () => {
  it("auf morgen verschieben: Einheit liegt danach einen Tag später", () => {
    const { card, onChange } = show(at(s1!.day));
    fireEvent.click(card.getByText("Auf morgen verschieben"));
    const p = onChange.mock.calls[0]![0] as typeof plan;
    expect(p.weeks[0]!.sessions.some((s) => s.day === s1!.day + 1 && s.workoutId === s1!.workoutId)).toBe(true);
    expect(card.getByRole("status").textContent).toMatch(/^Verschoben/);
  });
  it("krank melden: Pause ab heute ohne Ende; danach fortsetzen", () => {
    const { card, onChange } = show(at(s1!.day));
    fireEvent.click(card.getByText("⏸ Pausieren"));
    fireEvent.click(card.getByText("⏸ Ab heute pausieren"));
    const p = onChange.mock.calls[0]![0] as typeof plan;
    expect(p.pauses).toEqual([{ from: ymdOf(at(s1!.day)), reason: "ill" }]);
    cleanup();
    const again = vi.fn();
    render(<NextSession plan={p} rides={[]} workouts={WORKOUT_LIBRARY} now={at(s1!.day + 1)} ftp={250} onPreview={vi.fn()} onRide={vi.fn()} onPlan={vi.fn()} onChange={again} />);
    expect(screen.getByText("Plan pausiert")).toBeTruthy();
    expect(screen.getByText(/Gute Besserung/)).toBeTruthy();
    expect(screen.queryByText("▶ Plan-Einheit fahren")).toBeNull();
    fireEvent.click(screen.getByText("▶ Plan ab heute fortsetzen"));
    expect((again.mock.calls[0]![0] as typeof plan).pauses!.at(-1)!.to).toBe(ymdOf(at(s1!.day)));
  });
});
