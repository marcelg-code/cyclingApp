import { RECONNECT_DELAYS, rememberDevice } from "./ble";
import type { Device, DeviceInfo } from "./types";

/** Parst die Heart Rate Measurement Characteristic (0x2A37). */
export function parseHeartRate(dv: DataView): number {
  const flags = dv.getUint8(0);
  return flags & 0x01 ? dv.getUint16(1, true) : dv.getUint8(1);
}

export const GARMIN_NAME_HINTS = ["fenix", "forerunner", "venu", "vivoactive", "instinct", "epix", "enduro", "edge", "hrm"];
export const isGarmin = (name: string) => GARMIN_NAME_HINTS.some((h) => name.toLowerCase().includes(h));

/** Echter BLE-Treiber. Muss aus einer Nutzergeste (Klick) heraus connect() aufrufen. */
export class HeartRateSensor implements Device {
  info: DeviceInfo = { id: "hr", name: "Herzfrequenz", roles: ["heartRate"], state: "disconnected", values: {} };
  private listeners = new Set<(i: DeviceInfo) => void>();
  private gatt?: BluetoothRemoteGATTServer;

  private device?: BluetoothDevice;
  private manual = false;
  private attempt = 0;
  private timer?: ReturnType<typeof setTimeout>;

  /** Ohne Argument: Auswahldialog (aus Klick). Mit Geraet: Wiederverbinden ohne Dialog. */
  async connect(existing?: BluetoothDevice) {
    this.manual = false;
    clearTimeout(this.timer);
    this.set({ state: existing ? "connecting" : "scanning", error: undefined });
    try {
      const dev = existing ?? await navigator.bluetooth.requestDevice({
        filters: [{ services: ["heart_rate"] }],
        optionalServices: ["battery_service"],
      });
      if (this.device !== dev) {
        this.device = dev;
        dev.addEventListener("gattserverdisconnected", () => this.onDisconnected());
      }
      this.set({ name: dev.name ?? "HF-Sensor", bluetoothId: dev.id });
      await this.attach();
      rememberDevice("heartRate", dev.id, dev.name ?? "HF-Sensor");
    } catch (e) {
      this.set({ state: "error", error: e instanceof Error ? e.message : String(e) });
    }
  }

  private async attach() {
    this.set({ state: "connecting" });
    this.gatt = await this.device!.gatt!.connect();
    const svc = await this.gatt.getPrimaryService("heart_rate");
    const ch = await svc.getCharacteristic("heart_rate_measurement");
    ch.addEventListener("characteristicvaluechanged", () => {
      const dv = ch.value;
      if (dv) this.set({ state: "connected", lastSeen: Date.now(), values: { heartRate: parseHeartRate(dv) } });
    });
    await ch.startNotifications();
    this.attempt = 0;
    this.set({ state: "connected", reconnectAttempt: undefined, error: undefined });
  }

  private onDisconnected() {
    if (this.manual) { this.set({ state: "disconnected" }); return; }
    if (this.attempt >= RECONNECT_DELAYS.length) {
      this.set({ state: "error", error: "Verbindung verloren – bitte neu verbinden", reconnectAttempt: undefined });
      return;
    }
    const delay = RECONNECT_DELAYS[this.attempt]! * 1000;
    this.attempt++;
    this.set({ state: "reconnecting", reconnectAttempt: this.attempt });
    this.timer = setTimeout(async () => {
      try { await this.attach(); } catch { this.onDisconnected(); }
    }, delay);
  }

  async disconnect() {
    this.manual = true;
    clearTimeout(this.timer);
    this.gatt?.disconnect();
    this.set({ state: "disconnected", reconnectAttempt: undefined });
  }

  onChange(cb: (i: DeviceInfo) => void) { this.listeners.add(cb); return () => this.listeners.delete(cb); }
  private set(p: Partial<DeviceInfo>) {
    this.info = { ...this.info, ...p };
    this.listeners.forEach((l) => l(this.info));
  }
}
