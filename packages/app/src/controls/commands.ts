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

/**
 * Standardbelegung wie in Zwift: rechte Seite hochschalten (schwerer), linke Seite runterschalten (leichter); Pfeile links, A/B/Y/Z rechts.
 * Block ueberspringen liegt auf Y (5 s halten), Modus wechseln auf Z.
 */
export const DEFAULT_ZWIFT_MAP: Record<ZwiftButton, Command> = {
  plus: "shiftUp", minus: "shiftDown",
  shiftUpRight: "shiftUp", shiftDownRight: "shiftUp", shiftUpLeft: "shiftDown", shiftDownLeft: "shiftDown",
  up: "bigUp", down: "bigDown", left: "none", right: "none",
  a: "startPause", b: "back", y: "nextBlock", z: "toggleMode",
  powerUpLeft: "none", powerUpRight: "nextBlock", onOffLeft: "none", onOffRight: "none",
  paddleLeft: "none", paddleRight: "none", // Hebel der Play: frei belegbar
};

const MAP_KEY = "rideapp.controller.map.v1";
export function loadControllerMap(): Record<ZwiftButton, Command> {
  try {
    const saved = JSON.parse(localStorage.getItem(MAP_KEY) ?? "{}") as Partial<Record<ZwiftButton, Command>>;
    // Bis v0.6.0 lag „Nächster Block“ auf Z und „Modus“ auf Y: gespeicherte Standardbelegung tauschen (eigene Belegungen bleiben)
    if (saved.y === "toggleMode" && saved.z === "nextBlock") { saved.y = "nextBlock"; saved.z = "toggleMode"; }
    return { ...DEFAULT_ZWIFT_MAP, ...saved };
  }
  catch { return { ...DEFAULT_ZWIFT_MAP }; }
}
export function saveControllerMap(m: Record<ZwiftButton, Command>) {
  try { localStorage.setItem(MAP_KEY, JSON.stringify(m)); } catch { /* egal */ }
}

export interface CommandEvent { command: Command; source: "keyboard" | "zwift"; label: string }
type Listener = (e: CommandEvent) => void;

/**
 * Befehle, die gegen versehentliches Ausloesen gehalten werden muessen (ms) – gilt fuer jede Quelle (Controller und Tastatur).
 * Die Bildschirm-Knoepfe sind bewusste Klicks und loesen sofort aus.
 */
export const HOLD_MS: Partial<Record<Command, number>> = { nextBlock: 5000 };

export interface HoldState extends CommandEvent { ms: number; since: number; status: "holding" | "cancelled" | "done" }
type HoldListener = (s: HoldState) => void;

/** Bus: Quellen melden Druecken/Loslassen, die Fahrt-Ansicht hoert zu. Halte-Befehle feuern erst nach HOLD_MS. */
export class CommandBus {
  private listeners = new Set<Listener>();
  private holdListeners = new Set<HoldListener>();
  private pending = new Map<string, { timer: ReturnType<typeof setTimeout>; state: HoldState }>();

  /** Sofort ausloesen (ohne Halte-Pruefung). */
  emit(e: CommandEvent) { if (e.command !== "none") this.listeners.forEach((l) => l(e)); }
  subscribe(l: Listener) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
  onHold(l: HoldListener) { this.holdListeners.add(l); return () => { this.holdListeners.delete(l); }; }

  /** Taste gedrueckt: normale Befehle sofort, Halte-Befehle starten den Countdown. */
  press(e: CommandEvent) {
    const ms = HOLD_MS[e.command];
    if (!ms) return this.emit(e);
    const key = `${e.source}:${e.command}`;
    if (this.pending.has(key)) return; // Tasten-Wiederholung
    const state: HoldState = { ...e, ms, since: Date.now(), status: "holding" };
    const timer = setTimeout(() => {
      this.pending.delete(key);
      this.emit(e);
      this.notify({ ...state, status: "done" });
    }, ms);
    this.pending.set(key, { timer, state });
    this.notify(state);
  }

  /** Alle laufenden Halte-Countdowns abbrechen (Fenster verliert den Fokus, Loslassen kommt nie an). */
  cancelAll() { for (const [key, p] of [...this.pending]) { clearTimeout(p.timer); this.pending.delete(key); this.notify({ ...p.state, status: "cancelled" }); } }

  /** Taste losgelassen: laufender Halte-Countdown wird abgebrochen. */
  release(e: Pick<CommandEvent, "command" | "source">) {
    const key = `${e.source}:${e.command}`;
    const p = this.pending.get(key);
    if (!p) return;
    clearTimeout(p.timer);
    this.pending.delete(key);
    this.notify({ ...p.state, status: "cancelled" });
  }

  private notify(s: HoldState) { this.holdListeners.forEach((l) => l(s)); }
}

/** Tastatur als Befehlsquelle (Leertaste, Pfeile, Shift+Pfeile, N, M, Esc). */
export function useKeyboardCommands(bus: CommandBus, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const toCommand = (e: KeyboardEvent): Command => {
      let command: Command = "none";
      if (e.code === "Space") command = "startPause";
      else if (e.key === "ArrowUp") command = e.shiftKey ? "bigUp" : "shiftUp";
      else if (e.key === "ArrowDown") command = e.shiftKey ? "bigDown" : "shiftDown";
      else if (e.key === "n" || e.key === "N") command = "nextBlock";
      else if (e.key === "m" || e.key === "M") command = "toggleMode";
      else if (e.key === "Escape") command = "back";
      return command;
    };
    const ignore = (e: KeyboardEvent) => ["SELECT", "INPUT", "TEXTAREA"].includes((e.target as HTMLElement).tagName);
    const onKey = (e: KeyboardEvent) => {
      if (ignore(e)) return;
      const command = toCommand(e);
      if (command === "none") return;
      e.preventDefault(); // auch wenn ein Knopf fokussiert ist: Taste steuert die Fahrt
      // Tasten-Wiederholung nur fuers Schalten; Leertaste, Esc, M usw. loesen je Druck genau einmal aus
      if (e.repeat && !["shiftUp", "shiftDown", "bigUp", "bigDown"].includes(command)) return;
      // Esc schliesst zuerst ein offenes Menue/Fenster und setzt dabei nicht die Fahrt fort
      if (command === "back" && document.querySelector("[data-esc-closes]")) return;
      bus.press({ command, source: "keyboard", label: e.code === "Space" ? "Leertaste" : e.key.length === 1 ? e.key.toUpperCase() : e.key });
    };
    const onUp = (e: KeyboardEvent) => {
      const command = toCommand(e);
      if (command !== "none") bus.release({ command, source: "keyboard" });
    };
    const onBlur = () => bus.cancelAll();
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", onBlur);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("keyup", onUp); window.removeEventListener("blur", onBlur); };
  }, [bus, enabled]);
}
