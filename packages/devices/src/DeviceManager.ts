import type { Device, DeviceInfo } from "./types";

type Listener = (devices: DeviceInfo[]) => void;

export class DeviceManager {
  private devices = new Map<string, Device>();
  private unsubs = new Map<string, () => void>();
  private listeners = new Set<Listener>();

  add(device: Device) {
    this.devices.set(device.info.id, device);
    this.unsubs.set(device.info.id, device.onChange(() => this.emit()));
    this.emit();
  }

  remove(id: string) {
    this.unsubs.get(id)?.();
    this.unsubs.delete(id);
    this.devices.delete(id);
    this.emit();
  }

  get(id: string) { return this.devices.get(id); }
  list(): DeviceInfo[] { return [...this.devices.values()].map((d) => ({ ...d.info })); }

  subscribe(cb: Listener): () => void {
    this.listeners.add(cb);
    cb(this.list());
    return () => this.listeners.delete(cb);
  }

  private emit() {
    const snapshot = this.list();
    this.listeners.forEach((l) => l(snapshot));
  }
}
