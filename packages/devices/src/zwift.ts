import { RECONNECT_DELAYS, rememberDevice } from "./ble";
import type { Device, DeviceInfo } from "./types";

/**
 * Zwift Click / Play / Ride (Bluetooth LE). Protokoll aus Community-Reverse-Engineering
 * (zwiftplay, BikeControl/SwiftControl, zwift-joypad): Handshake "RideOn", danach Tasten-Meldungen
 * als 1 Byte Nachrichtentyp + Protobuf. Unterstuetzt die unverschluesselte Variante (aktuelle Firmware).
 */
export const ZWIFT_UUID = {
  service: "00000001-19ca-4651-86e5-fa29dcdd09d1",
  async: "00000002-19ca-4651-86e5-fa29dcdd09d1",
  syncRx: "00000003-19ca-4651-86e5-fa29dcdd09d1",
  syncTx: "00000004-19ca-4651-86e5-fa29dcdd09d1",
} as const;
/** Neuere Geraete (Zwift Ride, Click v2) melden dieselben Characteristics unter diesem 16-Bit-Dienst. */
export const ZWIFT_RIDE_SERVICE = 0xfc82;
export const ZWIFT_COMPANY_ID = 0x094a;
export const RIDE_ON = Uint8Array.from([0x52, 0x69, 0x64, 0x65, 0x4f, 0x6e]); // "RideOn"

export const ZWIFT_OP = { click: 0x37, play: 0x07, ride: 0x23, battery: 0x19 } as const;

export type ZwiftButton =
  | "up" | "down" | "left" | "right" | "a" | "b" | "y" | "z"
  | "shiftUpLeft" | "shiftDownLeft" | "shiftUpRight" | "shiftDownRight"
  | "powerUpLeft" | "powerUpRight" | "onOffLeft" | "onOffRight"
  | "paddleLeft" | "paddleRight"
  | "plus" | "minus";

/** Bitmaske der Zwift Ride (0 = gedrueckt, "active low"). */
export const RIDE_MASK: Record<Exclude<ZwiftButton, "plus" | "minus" | "paddleLeft" | "paddleRight">, number> = {
  left: 0x00001, up: 0x00002, right: 0x00004, down: 0x00008,
  a: 0x00010, b: 0x00020, y: 0x00040, z: 0x00080,
  shiftUpLeft: 0x00100, shiftDownLeft: 0x00200, powerUpLeft: 0x00400, onOffLeft: 0x00800,
  shiftUpRight: 0x01000, shiftDownRight: 0x02000, powerUpRight: 0x04000, onOffRight: 0x08000,
};

/**
 * Zwift Play: zwei getrennte Geraete (links/rechts). Feld 1 = Seite (0 = rechts), Feld 2–7 Tasten (0 = gedrueckt),
 * Feld 8 = analoger Hebel (sint32, ±100). Wie in Zwift: links = runterschalten + Steuerkreuz, rechts = hochschalten + A/B/Y/Z.
 */
export const PLAY_LEFT: ZwiftButton[] = ["up", "left", "right", "down", "shiftDownLeft", "onOffLeft"];
export const PLAY_RIGHT: ZwiftButton[] = ["y", "z", "a", "b", "shiftUpRight", "onOffRight"];
/** Ab diesem Ausschlag (|Wert| von 100) gilt der analoge Hebel als gezogen. */
export const PADDLE_THRESHOLD = 40;
const unzigzag = (v: number) => (v % 2 === 0 ? v / 2 : -(v + 1) / 2);

/** Minimaler Protobuf-Leser: Varint-Felder (Wire-Type 0) und Laengen-Felder (2) als Rohbytes. */
export function readProto(buf: Uint8Array, start = 0, end = buf.length): Map<number, (number | Uint8Array)[]> {
  const out = new Map<number, (number | Uint8Array)[]>();
  let i = start;
  const varint = (): number => {
    let v = 0, mul = 1, b: number;
    do {
      if (i >= end) throw new Error("Protobuf zu kurz");
      b = buf[i++]!;
      v += (b & 0x7f) * mul;
      mul *= 128;
    } while (b & 0x80);
    return v;
  };
  while (i < end) {
    const key = varint();
    const field = Math.floor(key / 8), wire = key & 7;
    let val: number | Uint8Array;
    if (wire === 0) val = varint();
    else if (wire === 2) { const len = varint(); val = buf.slice(i, i + len); i += len; }
    else if (wire === 5) { i += 4; continue; }
    else if (wire === 1) { i += 8; continue; }
    else throw new Error(`Protobuf: Wire-Type ${wire} nicht unterstuetzt`);
    (out.get(field) ?? out.set(field, []).get(field)!).push(val);
  }
  return out;
}

export interface ZwiftMessage {
  kind: "click" | "play" | "ride" | "battery" | "rideOn" | "other";
  /** aktuell gedrueckte Tasten */
  pressed: Set<ZwiftButton>;
  /** bei Play: welche Seite meldet */
  side?: "left" | "right";
  battery?: number;
}

/** Wertet eine Meldung der Async- oder Sync-TX-Characteristic aus. */
export function parseZwiftMessage(data: Uint8Array): ZwiftMessage {
  const pressed = new Set<ZwiftButton>();
  if (data.length >= 6 && String.fromCharCode(...data.slice(0, 6)) === "RideOn") return { kind: "rideOn", pressed };
  const op = data[0];
  const f = (m: Map<number, (number | Uint8Array)[]>, n: number) => m.get(n)?.[0];
  try {
    if (op === ZWIFT_OP.click) {
      const m = readProto(data, 1);
      if (f(m, 1) === 0) pressed.add("plus");
      if (f(m, 2) === 0) pressed.add("minus");
      return { kind: "click", pressed };
    }
    if (op === ZWIFT_OP.play) {
      const m = readProto(data, 1);
      const side = f(m, 1) === 0 ? "right" : "left"; // Feld 1 "RightPad": 0 = rechte Seite
      const keys = side === "right" ? PLAY_RIGHT : PLAY_LEFT;
      keys.forEach((k, idx) => { if (f(m, idx + 2) === 0) pressed.add(k); });
      const analog = f(m, 8);
      if (typeof analog === "number" && Math.abs(unzigzag(analog)) >= PADDLE_THRESHOLD) pressed.add(side === "right" ? "paddleRight" : "paddleLeft");
      return { kind: "play", pressed, side };
    }
    if (op === ZWIFT_OP.ride) {
      const m = readProto(data, 1);
      const map = f(m, 1);
      if (typeof map === "number") {
        for (const [k, bit] of Object.entries(RIDE_MASK)) if ((map & bit) === 0) pressed.add(k as ZwiftButton);
      }
      return { kind: "ride", pressed };
    }
    if (op === ZWIFT_OP.battery) {
      const m = readProto(data, 1);
      const b = f(m, 2);
      return { kind: "battery", pressed, battery: typeof b === "number" ? b : undefined };
    }
  } catch { /* unvollstaendige Meldung ignorieren */ }
  return { kind: "other", pressed };
}

/**
 * Erkennt neue Tastendruecke (Flanke losgelassen → gedrueckt). Play meldet je Seite getrennt,
 * daher wird der Zustand pro Seite gefuehrt.
 */
export class ButtonEdges {
  private state = new Map<string, Set<ZwiftButton>>();
  /** Neu gedrueckte (down) und losgelassene (up) Tasten seit der letzten Meldung derselben Quelle. */
  diff(msg: ZwiftMessage): { down: ZwiftButton[]; up: ZwiftButton[] } {
    if (msg.kind !== "click" && msg.kind !== "play" && msg.kind !== "ride") return { down: [], up: [] };
    const key = msg.kind === "play" ? `play-${msg.side}` : msg.kind;
    const prev = this.state.get(key) ?? new Set();
    const down = [...msg.pressed].filter((b) => !prev.has(b));
    const up = [...prev].filter((b) => !msg.pressed.has(b));
    this.state.set(key, new Set(msg.pressed));
    return { down, up };
  }
  update(msg: ZwiftMessage): ZwiftButton[] { return this.diff(msg).down; }
  /** Alle gehaltenen Tasten (z. B. bei Verbindungsverlust) – danach ist der Zustand leer. */
  releaseAll(): ZwiftButton[] {
    const all = new Set<ZwiftButton>();
    for (const s of this.state.values()) s.forEach((b) => all.add(b));
    this.state.clear();
    return [...all];
  }
}

export const ZWIFT_BUTTON_LABELS: Record<ZwiftButton, string> = {
  plus: "Click +", minus: "Click −",
  shiftUpRight: "Hochschalten rechts", shiftDownRight: "Schalttaste rechts unten (Ride)",
  shiftUpLeft: "Schalttaste links oben (Ride)", shiftDownLeft: "Runterschalten links",
  a: "A", b: "B", y: "Y", z: "Z", up: "Pfeil hoch", down: "Pfeil runter", left: "Pfeil links", right: "Pfeil rechts",
  powerUpLeft: "Power-up links", powerUpRight: "Power-up rechts", onOffLeft: "Zwift-Taste links", onOffRight: "Zwift-Taste rechts",
  paddleLeft: "Hebel links", paddleRight: "Hebel rechts",
};

/** Seite eines Zwift-Play-Controllers – nur fuer Anzeige; die Bedeutung kommt immer aus der Meldung selbst. */
export type ZwiftSide = "left" | "right";

/** Treiber fuer Zwift Click/Play/Ride. Meldet neue Tastendruecke an Abonnenten. */
export class ZwiftController implements Device {
  info: DeviceInfo = { id: "zwift-controller", name: "Zwift Controller", roles: ["controller"], state: "disconnected", values: {} };
  private listeners = new Set<(i: DeviceInfo) => void>();
  private buttonListeners = new Set<(b: ZwiftButton) => void>();
  private releaseListeners = new Set<(b: ZwiftButton) => void>();
  private device?: BluetoothDevice;
  private gatt?: BluetoothRemoteGATTServer;
  private rx?: BluetoothRemoteGATTCharacteristic;
  private keepalive?: ReturnType<typeof setInterval>;
  private timer?: ReturnType<typeof setTimeout>;
  private manual = false;
  private attempt = 0;
  private edges = new ButtonEdges();
  /** Letzte Taste (fuer den Test im Geraete-Fenster) */
  lastButton: ZwiftButton | null = null;
  /** Erkannte Seite (Zwift Play) – aus der ersten Tasten-Meldung */
  side: ZwiftSide | null = null;
  /** Bluetooth-ID, die nicht gewaehlt werden darf (schon im anderen Platz verbunden) */
  excludeBluetoothId: string | null = null;

  constructor(id = "zwift-controller", name = "Zwift Controller") { this.info = { ...this.info, id, name }; }

  async connect(existing?: BluetoothDevice) {
    this.manual = false;
    clearTimeout(this.timer);
    this.set({ state: existing ? "connecting" : "scanning", error: undefined });
    try {
      const dev = existing ?? await navigator.bluetooth.requestDevice({
        filters: [{ namePrefix: "Zwift" }, { manufacturerData: [{ companyIdentifier: ZWIFT_COMPANY_ID }] }],
        optionalServices: [ZWIFT_UUID.service, ZWIFT_RIDE_SERVICE, "battery_service"],
      });
      if (this.excludeBluetoothId && dev.id === this.excludeBluetoothId) {
        throw new Error("Dieser Controller ist schon verbunden – im Dialog bitte die andere Seite wählen");
      }
      if (this.device !== dev) {
        this.device = dev;
        dev.addEventListener("gattserverdisconnected", () => this.onDisconnected());
      }
      this.set({ name: dev.name ?? "Zwift Controller", bluetoothId: dev.id });
      await this.attach();
      rememberDevice("controller", dev.id, dev.name ?? "Zwift Controller", this.info.id);
    } catch (e) {
      this.set({ state: "error", error: e instanceof Error ? e.message : String(e) });
    }
  }

  private async attach() {
    this.set({ state: "connecting" });
    this.gatt = await this.device!.gatt!.connect();
    let svc: BluetoothRemoteGATTService;
    try { svc = await this.gatt.getPrimaryService(ZWIFT_UUID.service); } catch { svc = await this.gatt.getPrimaryService(ZWIFT_RIDE_SERVICE); }
    const asyncCh = await svc.getCharacteristic(ZWIFT_UUID.async);
    const tx = await svc.getCharacteristic(ZWIFT_UUID.syncTx);
    this.rx = await svc.getCharacteristic(ZWIFT_UUID.syncRx);
    const onData = (ch: BluetoothRemoteGATTCharacteristic) => () => {
      if (!ch.value) return;
      this.handle(new Uint8Array(ch.value.buffer, ch.value.byteOffset, ch.value.byteLength));
    };
    asyncCh.addEventListener("characteristicvaluechanged", onData(asyncCh));
    tx.addEventListener("characteristicvaluechanged", onData(tx));
    await asyncCh.startNotifications();
    await tx.startNotifications();
    await this.rx.writeValue(RIDE_ON);
    // Keepalive: ohne regelmaessiges RideOn gehen manche Controller nach ~1 min in den Ruhezustand
    clearInterval(this.keepalive);
    this.keepalive = setInterval(() => { void this.rx?.writeValue(RIDE_ON).catch(() => {}); }, 3000);
    this.attempt = 0;
    this.set({ state: "connected", reconnectAttempt: undefined, error: undefined, lastSeen: Date.now() });
  }

  /** Verarbeitet eine Rohmeldung (auch fuer Tests/Simulation nutzbar). */
  handle(data: Uint8Array) {
    const msg = parseZwiftMessage(data);
    if (msg.kind === "battery" && msg.battery !== undefined) { this.set({ battery: msg.battery, lastSeen: Date.now() }); return; }
    if (msg.kind === "rideOn") { this.set({ lastSeen: Date.now() }); return; }
    if (msg.kind === "play" && msg.side && msg.side !== this.side) { this.side = msg.side; this.set({ lastSeen: Date.now() }); }
    const { down, up } = this.edges.diff(msg);
    for (const b of up) this.releaseListeners.forEach((l) => l(b));
    for (const b of down) {
      this.lastButton = b;
      this.set({ lastSeen: Date.now(), values: { ...this.info.values, presses: (this.info.values.presses ?? 0) + 1 } });
      this.buttonListeners.forEach((l) => l(b));
    }
  }

  /** Taste gedrueckt (Flanke) */
  onButton(cb: (b: ZwiftButton) => void) { this.buttonListeners.add(cb); return () => this.buttonListeners.delete(cb); }
  /** Taste losgelassen – fuer Befehle, die gehalten werden muessen */
  onRelease(cb: (b: ZwiftButton) => void) { this.releaseListeners.add(cb); return () => this.releaseListeners.delete(cb); }

  /** Gehaltene Tasten loslassen – sonst loest ein Halte-Befehl (Block ueberspringen) nach dem Abbruch trotzdem aus. */
  protected releaseHeld() { for (const b of this.edges.releaseAll()) this.releaseListeners.forEach((l) => l(b)); }

  private onDisconnected() {
    clearInterval(this.keepalive);
    this.releaseHeld();
    if (this.manual) { this.set({ state: "disconnected" }); return; }
    if (this.attempt >= RECONNECT_DELAYS.length) { this.set({ state: "error", error: "Verbindung verloren – bitte neu verbinden" }); return; }
    const delay = RECONNECT_DELAYS[this.attempt]! * 1000;
    this.attempt++;
    this.set({ state: "reconnecting", reconnectAttempt: this.attempt });
    this.timer = setTimeout(async () => { try { await this.attach(); } catch { this.onDisconnected(); } }, delay);
  }

  async disconnect() {
    this.manual = true;
    clearInterval(this.keepalive);
    clearTimeout(this.timer);
    this.gatt?.disconnect();
    this.releaseHeld();
    this.set({ state: "disconnected" });
  }

  onChange(cb: (i: DeviceInfo) => void) { this.listeners.add(cb); return () => this.listeners.delete(cb); }
  protected set(p: Partial<DeviceInfo>) { this.info = { ...this.info, ...p }; this.listeners.forEach((l) => l(this.info)); }
}

/** Simulierter Zwift-Controller: erzeugt echte Protokoll-Meldungen (fuer Tests und zum Ausprobieren). */
export class SimZwiftController extends ZwiftController {
  constructor() { super("sim-zwift", "Simulierte Zwift Play + Click"); }
  override async connect() { this.set({ state: "connected", lastSeen: Date.now() }); }
  override async disconnect() { this.releaseHeld(); this.set({ state: "disconnected" }); }
  /** gehaltene Tasten (mehrere gleichzeitig moeglich, z. B. Click + und − fuer den Watt-Lock) */
  private simHeld = new Set<ZwiftButton>();
  /** Taste druecken und halten (bis release). */
  down(b: ZwiftButton) { this.simHeld.add(b); this.handle(this.message(b)); }
  /** Gehaltene Taste loslassen. */
  up(b: ZwiftButton) { this.simHeld.delete(b); this.handle(this.message(b)); }
  /** Meldung des Geraets, zu dem b gehoert, mit allen dort gerade gehaltenen Tasten. */
  private message(b: ZwiftButton): Uint8Array {
    const h = this.simHeld;
    if (b === "plus" || b === "minus") return clickMessage(h.has("plus"), h.has("minus"));
    if (b === "paddleLeft" || b === "paddleRight") return playMessage(b === "paddleLeft" ? "left" : "right", [], h.has(b) ? 100 : 0);
    if (PLAY_LEFT.includes(b)) return playMessage("left", PLAY_LEFT.filter((x) => h.has(x)));
    if (PLAY_RIGHT.includes(b)) return playMessage("right", PLAY_RIGHT.filter((x) => h.has(x)));
    return rideMessage([...h].filter((x): x is keyof typeof RIDE_MASK => x in RIDE_MASK && !PLAY_LEFT.includes(x) && !PLAY_RIGHT.includes(x)));
  }
  /** Drueckt und loest eine Taste wie ein Click (+/−), eine Zwift Play (links/rechts) bzw. Ride (uebrige). */
  press(b: ZwiftButton) {
    if (b === "plus" || b === "minus") {
      this.handle(clickMessage(b === "plus", b === "minus"));
      this.handle(clickMessage(false, false));
    } else if (b === "paddleLeft" || b === "paddleRight") {
      const side = b === "paddleLeft" ? "left" : "right";
      this.handle(playMessage(side, [], 100));
      this.handle(playMessage(side, []));
    } else if (PLAY_LEFT.includes(b) || PLAY_RIGHT.includes(b)) {
      const side = PLAY_LEFT.includes(b) ? "left" : "right";
      this.handle(playMessage(side, [b]));
      this.handle(playMessage(side, []));
    } else {
      this.handle(rideMessage([b as keyof typeof RIDE_MASK]));
      this.handle(rideMessage([]));
    }
  }
}

// ---- Encoder (Tests/Simulation) ----
const varint = (v: number) => { const o: number[] = []; do { let b = v & 0x7f; v = Math.floor(v / 128); if (v) b |= 0x80; o.push(b); } while (v); return o; };
const field = (n: number, v: number) => [...varint(n * 8), ...varint(v)];
export const clickMessage = (plus: boolean, minus: boolean) => Uint8Array.from([ZWIFT_OP.click, ...field(1, plus ? 0 : 1), ...field(2, minus ? 0 : 1)]);
export function rideMessage(pressed: (keyof typeof RIDE_MASK)[]) {
  let map = 0xffffffff;
  for (const p of pressed) map = (map & ~RIDE_MASK[p]) >>> 0;
  return Uint8Array.from([ZWIFT_OP.ride, ...field(1, map)]);
}
/** analog: Hebelausschlag −100…100 (sint32, ZigZag-kodiert) */
export function playMessage(side: "left" | "right", pressed: ZwiftButton[], analog = 0) {
  const keys = side === "right" ? PLAY_RIGHT : PLAY_LEFT;
  const zz = analog >= 0 ? analog * 2 : -analog * 2 - 1;
  return Uint8Array.from([ZWIFT_OP.play, ...field(1, side === "right" ? 0 : 1), ...keys.flatMap((k, i) => field(i + 2, pressed.includes(k) ? 0 : 1)), ...field(8, zz)]);
}
