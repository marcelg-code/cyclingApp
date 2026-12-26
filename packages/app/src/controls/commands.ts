import { useEffect } from "react";
import type { ZwiftButton } from "@rideapp/devices";

/**
 * Befehle fuer die Fahrt. Tastatur und Zwift-Controller erzeugen dieselben Befehle (Architekturregel 3) –
 * die Eingabequellen enthalten keine Logik, die Bedeutung legt allein der Fahrmodus fest.
 */
export type Command = "shiftUp" | "shiftDown" | "bigUp" | "bigDown" | "startPause" | "back" | "nextBlock" | "toggleMode" | "none";

export const COMMAND_LABELS: Record<Command, string> = {
  shiftUp: "Schwerer (Gang hoch · +1 % · Watt-Lock +1 W, halten +5 W)",
  shiftDown: "Leichter (Gang runter · −1 % · Watt-Lock −1 W, halten −5 W)",
  bigUp: "Viel schwerer (+3 Gänge · +5 % · Watt-Lock +10 W)",
  bigDown: "Viel leichter (−3 Gänge · −5 % · Watt-Lock −10 W)",
  startPause: "Start / Pause",
  back: "Zurück / Weiterfahren",
  nextBlock: "Nächster Block",
  toggleMode: "Watt-Lock an/aus (freie Fahrt)",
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

export interface CommandEvent {
  command: Command; source: "keyboard" | "zwift"; label: string;
  /** Taste wird gehalten: wiederholte Meldung (im Watt-Lock = 5-W-Sprung) */
  repeat?: boolean;
}
type Listener = (e: CommandEvent) => void;

/**
 * Befehle, die gegen versehentliches Ausloesen gehalten werden muessen (ms) – gilt fuer jede Quelle (Controller und Tastatur).
 * Die Bildschirm-Knoepfe sind bewusste Klicks und loesen sofort aus.
 */
export const HOLD_MS: Partial<Record<Command, number>> = { nextBlock: 5000 };

/** Schalt-Befehle wiederholen sich beim Halten: erst nach REPEAT_DELAY_MS, dann alle REPEAT_MS. */
export const REPEAT_COMMANDS: readonly Command[] = ["shiftUp", "shiftDown", "bigUp", "bigDown"];
export const REPEAT_DELAY_MS = 600;
export const REPEAT_MS = 250;
/** Hoch- und Runterschalten gleichzeitig so lange halten = Watt-Lock an/aus (freie Fahrt). */
export const WATT_LOCK_COMBO_MS = 3000;
/** Controller: Wiederholung endet spaetestens nach so langem Halten (Schutz, falls das Loslassen nie ankommt). */
export const MAX_REPEAT_MS = 10_000;
/** consumed = Teil einer ausgeloesten Kombination: bis zum Loslassen keine Wiederholung mehr */
interface Held { since: number; last: number; timer?: ReturnType<typeof setTimeout>; consumed?: boolean }

export interface HoldState extends CommandEvent { ms: number; since: number; status: "holding" | "cancelled" | "done" }
type HoldListener = (s: HoldState) => void;

/** Bus: Quellen melden Druecken/Loslassen, die Fahrt-Ansicht hoert zu. Halte-Befehle feuern erst nach HOLD_MS. */
export class CommandBus {
  private listeners = new Set<Listener>();
  private holdListeners = new Set<HoldListener>();
  private pending = new Map<string, { timer: ReturnType<typeof setTimeout>; state: HoldState }>();
  /** gehaltene Schalt-Tasten (Quelle:Befehl) mit ihrem Wiederholungs-Timer */
  private held = new Map<string, Held>();
  /** laufende ↑+↓-Kombination je Quelle */
  private combo = new Map<string, { timer: ReturnType<typeof setTimeout>; state: HoldState }>();

  /** Sofort ausloesen (ohne Halte-Pruefung). */
  emit(e: CommandEvent) { if (e.command !== "none") this.listeners.forEach((l) => l(e)); }
  subscribe(l: Listener) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
  onHold(l: HoldListener) { this.holdListeners.add(l); return () => { this.holdListeners.delete(l); }; }

  /** Taste gedrueckt: normale Befehle sofort, Halte-Befehle starten den Countdown. */
  press(e: CommandEvent) {
    if (REPEAT_COMMANDS.includes(e.command)) return this.pressRepeat(e);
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

  /**
   * Schalt-Taste: sofort einmal, beim Halten wiederholt (repeat: true); Hoch + Runter zusammen startet die Watt-Lock-Kombination.
   * Tastatur: die Wiederholung folgt der Tasten-Wiederholung des Systems (e.repeat) – geht das Loslassen verloren, hoert sie
   * trotzdem auf. Controller: eigener Takt, hoechstens MAX_REPEAT_MS lang. Ein neuer Druck setzt immer neu auf.
   */
  private pressRepeat(e: CommandEvent) {
    const key = `${e.source}:${e.command}`;
    const now = Date.now();
    const h = this.held.get(key);
    if (e.repeat && h) {
      if (h.consumed || this.combo.has(e.source)) return;
      if (now - h.since >= REPEAT_DELAY_MS && now - h.last >= REPEAT_MS) { h.last = now; this.emit({ ...e, repeat: true }); }
      return;
    }
    if (h) clearTimeout(h.timer);
    this.emit({ ...e, repeat: false });
    const entry: Held = { since: now, last: now };
    if (e.source !== "keyboard") {
      const tick = () => {
        if (entry.consumed) return;
        if (!this.combo.has(e.source)) { entry.last = Date.now(); this.emit({ ...e, repeat: true }); }
        if (Date.now() - entry.since < MAX_REPEAT_MS) entry.timer = setTimeout(tick, REPEAT_MS);
      };
      entry.timer = setTimeout(tick, REPEAT_DELAY_MS);
    }
    this.held.set(key, entry);
    const other = e.command === "shiftUp" ? "shiftDown" : e.command === "shiftDown" ? "shiftUp" : null;
    if (other && this.held.has(`${e.source}:${other}`) && !this.combo.has(e.source)) {
      // beide gehalten: keine Wiederholung, stattdessen Countdown fuer den Watt-Lock
      const state: HoldState = { command: "toggleMode", source: e.source, label: e.source === "keyboard" ? "↑ + ↓" : "Hoch + Runter", ms: WATT_LOCK_COMBO_MS, since: now, status: "holding" };
      const timer = setTimeout(() => {
        this.combo.delete(e.source);
        for (const k of [key, `${e.source}:${other}`]) { const x = this.held.get(k); if (x) { x.consumed = true; clearTimeout(x.timer); } }
        this.emit({ command: "toggleMode", source: e.source, label: state.label });
        this.notify({ ...state, status: "done" });
      }, WATT_LOCK_COMBO_MS);
      this.combo.set(e.source, { timer, state });
      this.notify(state);
    }
  }

  private stopCombo(source: string) {
    const c = this.combo.get(source);
    if (!c) return;
    clearTimeout(c.timer);
    this.combo.delete(source);
    this.notify({ ...c.state, status: "cancelled" });
  }

  /** Alle laufenden Halte-Countdowns abbrechen (Fenster verliert den Fokus, Loslassen kommt nie an). */
  cancelAll() {
    for (const [key, p] of [...this.pending]) { clearTimeout(p.timer); this.pending.delete(key); this.notify({ ...p.state, status: "cancelled" }); }
    for (const h of this.held.values()) clearTimeout(h.timer);
    this.held.clear();
    for (const src of [...this.combo.keys()]) this.stopCombo(src);
  }

  /** Taste losgelassen: laufender Halte-Countdown wird abgebrochen. */
  release(e: Pick<CommandEvent, "command" | "source">) {
    const key = `${e.source}:${e.command}`;
    if (this.held.has(key)) {
      clearTimeout(this.held.get(key)!.timer);
      this.held.delete(key);
      if (e.command === "shiftUp" || e.command === "shiftDown") this.stopCombo(e.source);
      return;
    }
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
      else if (e.key === "m" || e.key === "M" || e.key === "l" || e.key === "L") command = "toggleMode";
      else if (e.key === "Escape") command = "back";
      return command;
    };
    const ignore = (e: KeyboardEvent) => ["SELECT", "INPUT", "TEXTAREA"].includes((e.target as HTMLElement).tagName);
    const onKey = (e: KeyboardEvent) => {
      if (ignore(e)) return;
      const command = toCommand(e);
      if (command === "none") return;
      e.preventDefault(); // auch wenn ein Knopf fokussiert ist: Taste steuert die Fahrt
      // Schalt-Wiederholung beim Halten macht der Bus (gleich schnell wie am Controller); Leertaste, Esc, M usw. je Druck genau einmal
      if (e.repeat && !REPEAT_COMMANDS.includes(command)) return;
      // Esc schliesst zuerst ein offenes Menue/Fenster und setzt dabei nicht die Fahrt fort
      if (command === "back" && document.querySelector("[data-esc-closes]")) return;
      bus.press({ command, source: "keyboard", label: e.code === "Space" ? "Leertaste" : e.key.length === 1 ? e.key.toUpperCase() : e.key, ...(e.repeat ? { repeat: true } : {}) });
    };
    const onUp = (e: KeyboardEvent) => {
      // Pfeiltasten: klein und gross freigeben – Shift kann vor der Pfeiltaste losgelassen werden
      if (e.key === "ArrowUp") { bus.release({ command: "shiftUp", source: "keyboard" }); bus.release({ command: "bigUp", source: "keyboard" }); return; }
      if (e.key === "ArrowDown") { bus.release({ command: "shiftDown", source: "keyboard" }); bus.release({ command: "bigDown", source: "keyboard" }); return; }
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
