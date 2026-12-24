import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SimZwiftController } from "@rideapp/devices";
import { CommandBus, useKeyboardCommands, type CommandEvent } from "../controls/commands";

function Keys({ bus }: { bus: CommandBus }) { useKeyboardCommands(bus, true); return <div data-testid="k" />; }
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Befehle: robust gegen verlorenes Loslassen und Tasten-Wiederholung", () => {
  it("Fokusverlust bricht einen gehaltenen Block-Sprung ab", () => {
    vi.useFakeTimers();
    const bus = new CommandBus(); const got: CommandEvent[] = [];
    bus.subscribe((e) => got.push(e));
    render(<Keys bus={bus} />);
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "n" })); });
    act(() => { vi.advanceTimersByTime(2000); window.dispatchEvent(new Event("blur")); vi.advanceTimersByTime(5000); });
    expect(got.filter((e) => e.command === "nextBlock")).toHaveLength(0);
  });
  it("gehaltene Leertaste schaltet nur einmal um; Schalten darf wiederholen", () => {
    const bus = new CommandBus(); const got: CommandEvent[] = [];
    bus.subscribe((e) => got.push(e));
    render(<Keys bus={bus} />);
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", key: " " }));
      for (let i = 0; i < 5; i++) window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", key: " ", repeat: true }));
      for (let i = 0; i < 3; i++) window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", repeat: i > 0 }));
    });
    expect(got.filter((e) => e.command === "startPause")).toHaveLength(1);
    expect(got.filter((e) => e.command === "shiftUp")).toHaveLength(3);
  });
  it("Esc bei offenem Menü setzt die Fahrt nicht fort", () => {
    const bus = new CommandBus(); const got: CommandEvent[] = [];
    bus.subscribe((e) => got.push(e));
    render(<><Keys bus={bus} /><div data-esc-closes /></>);
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(got).toHaveLength(0);
  });
  it("Zwift-Controller getrennt, während Z gehalten wird: Loslassen wird gemeldet", async () => {
    const c = new SimZwiftController(); await c.connect();
    const released: string[] = [];
    c.onRelease((b) => released.push(b));
    c.down("z");
    await c.disconnect();
    expect(released).toContain("z");
  });
  it("Belegung: Y überspringt den Block (Standard); alte gespeicherte Standardbelegung wird getauscht, eigene bleibt", async () => {
    const { DEFAULT_ZWIFT_MAP, loadControllerMap } = await import("../controls/commands");
    expect(DEFAULT_ZWIFT_MAP.y).toBe("nextBlock");
    expect(DEFAULT_ZWIFT_MAP.z).toBe("toggleMode");
    localStorage.setItem("rideapp.controller.map.v1", JSON.stringify({ ...DEFAULT_ZWIFT_MAP, y: "toggleMode", z: "nextBlock", a: "back" }));
    expect(loadControllerMap()).toMatchObject({ y: "nextBlock", z: "toggleMode", a: "back" });
    localStorage.setItem("rideapp.controller.map.v1", JSON.stringify({ y: "none", z: "nextBlock" }));
    expect(loadControllerMap()).toMatchObject({ y: "none", z: "nextBlock" }); // bewusst eigene Belegung
    localStorage.removeItem("rideapp.controller.map.v1");
  });
});
