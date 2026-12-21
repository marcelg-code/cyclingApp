import { useEffect } from "react";
import type { ZwiftButton } from "@rideapp/devices";

/**
 * Befehle fuer die Fahrt. Tastatur und Zwift-Controller erzeugen dieselben Befehle (Architekturregel 3) –
 * die Eingabequellen enthalten keine Logik, die Bedeutung legt allein der Fahrmodus fest.
 */
export type Command = "shiftUp" | "shiftDown" | "bigUp" | "bigDown" | "startPause" | "back" | "nextBlock" | "toggleMode" | "none";

export const COMMAND_LABELS: Record<Command, string> = {
  shiftUp: "Schwerer (Gang hoch · +1 % · +10 W)",
  shiftDown: "Leichter (Gang runter · −1 % · −10 W)",
  bigUp: "Viel schwerer (+3 Gänge · +5 % · +25 W)",
  bigDown: "Viel leichter (−3 Gänge · −5 % · −25 W)",
  startPause: "Start / Pause",
  back: "Zurück / Weiterfahren",
  nextBlock: "Nächster Block",
  toggleMode: "ERG ↔ Strecke (freie Fahrt)",
  none: "—",
};

/** Standardbelegung wie in Zwift: rechte Seite hochschalten (schwerer), linke Seite runterschalten (leichter); Pfeile links, A/B/Y/Z rechts. */
export const DEFAULT_ZWIFT_MAP: Record<ZwiftButton, Command> = {
  plus: "shiftUp", minus: "shiftDown",
  shiftUpRight: "shiftUp", shiftDownRight: "shiftUp", shiftUpLeft: "shiftDown", shiftDownLeft: "shiftDown",
  up: "bigUp", down: "bigDown", left: "none", right: "none",
  a: "startPause", b: "back", y: "toggleMode", z: "nextBlock",
  powerUpLeft: "none", powerUpRight: "nextBlock", onOffLeft: "none", onOffRight: "none",
  paddleLeft: "none", paddleRight: "none", // Hebel der Play: frei belegbar
};

const MAP_KEY = "rideapp.controller.map.v1";
export function loadControllerMap(): Record<ZwiftButton, Command> {
  try { return { ...DEFAULT_ZWIFT_MAP, ...(JSON.parse(localStorage.getItem(MAP_KEY) ?? "{}") as Partial<Record<ZwiftButton, Command>>) }; }
  catch { return { ...DEFAULT_ZWIFT_MAP }; }
}
export function saveControllerMap(m: Record<ZwiftButton, Command>) {
  try { localStorage.setItem(MAP_KEY, JSON.stringify(m)); } catch { /* egal */ }
}

export interface CommandEvent { command: Command; source: "keyboard" | "zwift"; label: string }
type Listener = (e: CommandEvent) => void;

/** Einfacher Bus: Quellen senden, die Fahrt-Ansicht hoert zu. */
export class CommandBus {
  private listeners = new Set<Listener>();
  emit(e: CommandEvent) { if (e.command !== "none") this.listeners.forEach((l) => l(e)); }
  subscribe(l: Listener) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
}

/** Tastatur als Befehlsquelle (Leertaste, Pfeile, Shift+Pfeile, N, M, Esc). */
export function useKeyboardCommands(bus: CommandBus, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "SELECT" || tag === "INPUT" || tag === "TEXTAREA") return;
      let command: Command = "none";
      if (e.code === "Space") command = "startPause";
      else if (e.key === "ArrowUp") command = e.shiftKey ? "bigUp" : "shiftUp";
      else if (e.key === "ArrowDown") command = e.shiftKey ? "bigDown" : "shiftDown";
      else if (e.key === "n" || e.key === "N") command = "nextBlock";
      else if (e.key === "m" || e.key === "M") command = "toggleMode";
      else if (e.key === "Escape") command = "back";
      if (command === "none") return;
      e.preventDefault(); // auch wenn ein Knopf fokussiert ist: Taste steuert die Fahrt
      bus.emit({ command, source: "keyboard", label: e.code === "Space" ? "Leertaste" : e.key });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [bus, enabled]);
}
