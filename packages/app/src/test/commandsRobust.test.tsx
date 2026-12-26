import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SimZwiftController } from "@rideapp/devices";
import { CommandBus, MAX_REPEAT_MS, REPEAT_DELAY_MS, REPEAT_MS, WATT_LOCK_COMBO_MS, useKeyboardCommands, type CommandEvent, type HoldState } from "../controls/commands";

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
  it("gehaltene Leertaste schaltet nur einmal um; Schalten wiederholt erst nach 0,6 s, dann alle 0,25 s (repeat)", () => {
    vi.useFakeTimers();
    try {
      const bus = new CommandBus(); const got: CommandEvent[] = [];
      bus.subscribe((e) => got.push(e));
      render(<Keys bus={bus} />);
      const key = (init: KeyboardEventInit, type = "keydown") => act(() => { window.dispatchEvent(new KeyboardEvent(type, init)); });
      key({ code: "Space", key: " " });
      for (let i = 0; i < 5; i++) key({ code: "Space", key: " ", repeat: true });
      expect(got.filter((e) => e.command === "startPause")).toHaveLength(1);
      // Pfeil hoch halten: System-Wiederholung alle 50 ms ueber 1,6 s
      key({ key: "ArrowUp" });
      for (let t = 50; t <= 1600; t += 50) { vi.advanceTimersByTime(50); key({ key: "ArrowUp", repeat: true }); }
      const ups = got.filter((e) => e.command === "shiftUp");
      expect(ups[0]!.repeat).toBe(false);
      expect(ups.slice(1).every((e) => e.repeat)).toBe(true);
      expect(ups.length).toBeGreaterThanOrEqual(1 + 4);
      expect(ups.length).toBeLessThanOrEqual(1 + 5);
      // Loslassen geht verloren: ohne System-Wiederholung kommt auch nichts mehr (kein Dauerfeuer)
      const n = got.length;
      vi.advanceTimersByTime(5000);
      expect(got.length).toBe(n);
      // neuer Druck zaehlt wieder sofort
      key({ key: "ArrowUp" });
      expect(got.length).toBe(n + 1);
      key({ key: "ArrowUp" }, "keyup");
    } finally { vi.useRealTimers(); }
  });

  it("Controller: Halten wiederholt im eigenen Takt, hoechstens 10 s; Loslassen stoppt", () => {
    vi.useFakeTimers();
    try {
      const bus = new CommandBus(); const got: CommandEvent[] = [];
      bus.subscribe((e) => got.push(e));
      bus.press({ command: "shiftDown", source: "zwift", label: "−" });
      vi.advanceTimersByTime(REPEAT_DELAY_MS + 3 * REPEAT_MS + 10);
      expect(got.map((e) => e.repeat)).toEqual([false, true, true, true, true]);
      bus.release({ command: "shiftDown", source: "zwift" });
      vi.advanceTimersByTime(2000);
      expect(got).toHaveLength(5);
      // Loslassen kommt nie an: nach MAX_REPEAT_MS ist Schluss
      bus.press({ command: "shiftUp", source: "zwift", label: "+" });
      vi.advanceTimersByTime(MAX_REPEAT_MS + 5000);
      const ups = got.filter((e) => e.command === "shiftUp").length;
      expect(ups).toBeLessThanOrEqual(2 + Math.ceil((MAX_REPEAT_MS - REPEAT_DELAY_MS) / REPEAT_MS));
      vi.advanceTimersByTime(5000);
      expect(got.filter((e) => e.command === "shiftUp").length).toBe(ups);
    } finally { vi.useRealTimers(); }
  });

  it("Hoch + Runter 3 s gemeinsam halten = Watt-Lock (toggleMode); vorher loslassen bricht ab; keine Wiederholung dabei", () => {
    vi.useFakeTimers();
    try {
      const bus = new CommandBus(); const got: CommandEvent[] = []; const holds: HoldState[] = [];
      bus.subscribe((e) => got.push(e));
      bus.onHold((h) => holds.push(h));
      bus.press({ command: "shiftUp", source: "zwift", label: "+" });
      bus.press({ command: "shiftDown", source: "zwift", label: "−" });
      expect(holds.at(-1)).toMatchObject({ command: "toggleMode", status: "holding", ms: WATT_LOCK_COMBO_MS });
      vi.advanceTimersByTime(2000);
      bus.release({ command: "shiftDown", source: "zwift" });
      expect(holds.at(-1)!.status).toBe("cancelled");
      vi.advanceTimersByTime(5000);
      expect(got.filter((e) => e.command === "toggleMode")).toHaveLength(0);
      bus.release({ command: "shiftUp", source: "zwift" });
      got.length = 0;
      // jetzt ganz: genau ein Umschalten, die beiden Einzel-Druecke heben sich auf (+1 / −1)
      bus.press({ command: "shiftDown", source: "zwift", label: "−" });
      bus.press({ command: "shiftUp", source: "zwift", label: "+" });
      vi.advanceTimersByTime(WATT_LOCK_COMBO_MS + 10);
      expect(got.map((e) => `${e.command}${e.repeat ? "*" : ""}`)).toEqual(["shiftDown", "shiftUp", "toggleMode"]);
      expect(holds.at(-1)!.status).toBe("done");
      vi.advanceTimersByTime(4000); // weiter gehalten: keine Wiederholungen mehr bis zum Loslassen
      expect(got).toHaveLength(3);
      // andere Quelle (Tastatur) startet keine Kombination mit dem Controller
      bus.release({ command: "shiftDown", source: "zwift" }); bus.release({ command: "shiftUp", source: "zwift" });
      bus.press({ command: "shiftUp", source: "zwift", label: "+" });
      bus.press({ command: "shiftDown", source: "keyboard", label: "ArrowDown" });
      expect(holds.at(-1)!.status).toBe("done");
    } finally { vi.useRealTimers(); }
  });

  it("Tastatur: ↑ + ↓ zusammen 3 s halten schaltet den Watt-Lock; Shift vor der Pfeiltaste loslassen stoppt trotzdem", () => {
    vi.useFakeTimers();
    try {
      const bus = new CommandBus(); const got: CommandEvent[] = [];
      bus.subscribe((e) => got.push(e));
      render(<Keys bus={bus} />);
      const key = (init: KeyboardEventInit, type = "keydown") => act(() => { window.dispatchEvent(new KeyboardEvent(type, init)); });
      key({ key: "ArrowUp" }); key({ key: "ArrowDown" });
      act(() => { vi.advanceTimersByTime(WATT_LOCK_COMBO_MS + 10); });
      expect(got.filter((e) => e.command === "toggleMode")).toHaveLength(1);
      key({ key: "ArrowUp" }, "keyup"); key({ key: "ArrowDown" }, "keyup");
      key({ key: "l" });
      expect(got.filter((e) => e.command === "toggleMode")).toHaveLength(2);
      // Shift+↑ (gross), Shift zuerst los, dann ↑: nichts bleibt haengen
      key({ key: "ArrowUp", shiftKey: true });
      key({ key: "ArrowUp" }, "keyup");
      const n = got.length;
      key({ key: "ArrowUp", shiftKey: true });
      expect(got.length).toBe(n + 1); // neuer Druck, nicht als Wiederholung verschluckt
    } finally { vi.useRealTimers(); }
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
