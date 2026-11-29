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

  async connect() {
    this.set({ state: "scanning" });
    try {
      const dev = await navigator.bluetooth.requestDevice({
        filters: [{ services: ["heart_rate"] }],
        optionalServices: ["battery_service"],
      });
      this.info.id = dev.id;
      this.set({ name: dev.name ?? "HF-Sensor", state: "connecting" });
      dev.addEventListener("gattserverdisconnected", () => this.set({ state: "disconnected" }));
      this.gatt = await dev.gatt!.connect();
      const svc = await this.gatt.getPrimaryService("heart_rate");
      const ch = await svc.getCharacteristic("heart_rate_measurement");
      ch.addEventListener("characteristicvaluechanged", () => {
        const dv = ch.value;
        if (dv) this.set({ state: "connected", lastSeen: Date.now(), values: { heartRate: parseHeartRate(dv) } });
      });
      await ch.startNotifications();
      this.set({ state: "connected" });
    } catch (e) {
      this.set({ state: "error", error: e instanceof Error ? e.message : String(e) });
    }
  }

  async disconnect() { this.gatt?.disconnect(); this.set({ state: "disconnected" }); }
  onChange(cb: (i: DeviceInfo) => void) { this.listeners.add(cb); return () => this.listeners.delete(cb); }
  private set(p: Partial<DeviceInfo>) {
    this.info = { ...this.info, ...p };
    this.listeners.forEach((l) => l(this.info));
  }
}
