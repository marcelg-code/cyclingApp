import type { Device, DeviceInfo, ErgTrainer } from "./types";

abstract class SimBase implements Device {
  info: DeviceInfo;
  protected timer?: ReturnType<typeof setInterval>;
  private listeners = new Set<(i: DeviceInfo) => void>();
  constructor(id: string, name: string, roles: DeviceInfo["roles"]) {
    this.info = { id, name, roles, state: "disconnected", values: {} };
  }
  protected abstract tick(): Record<string, number>;
  async connect(_existing?: BluetoothDevice) {
    clearInterval(this.timer);
    this.set({ state: "connected" });
    this.timer = setInterval(() => this.set({ lastSeen: Date.now(), values: this.tick() }), 1000);
  }
  async disconnect() { clearInterval(this.timer); this.set({ state: "disconnected" }); }
  onChange(cb: (i: DeviceInfo) => void) { this.listeners.add(cb); return () => this.listeners.delete(cb); }
  protected set(p: Partial<DeviceInfo>) {
    this.info = { ...this.info, ...p };
    this.listeners.forEach((l) => l(this.info));
  }
}

const jitter = (base: number, amp: number) => Math.round(base + (Math.random() - 0.5) * 2 * amp);

export class SimTrainer extends SimBase implements ErgTrainer {
  targetPower = 150;
  async setTargetPower(watts: number) {
    this.targetPower = watts;
    this.set({ values: { ...this.info.values, targetPower: watts } });
  }
  constructor() { super("sim-trainer", "Simulierter Trainer", ["trainer", "power", "cadence"]); }
  /** Simuliert, ob getreten wird (zum Testen von Auto-Start/-Pause). */
  pedaling = true;
  setPedaling(on: boolean) { this.pedaling = on; }
  protected tick() {
    if (!this.pedaling) {
      const speed = Math.max(0, Math.round(((this.info.values.speed ?? 0) * 0.85) * 10) / 10);
      return { power: 0, cadence: 0, speed, targetPower: this.targetPower };
    }
    const p = jitter(this.targetPower, 6);
    return { power: p, cadence: jitter(88, 3), speed: Math.round(p / 7), targetPower: this.targetPower };
  }
}

export class SimHeartRate extends SimBase {
  constructor() { super("sim-hr", "Simulierte Garmin Uhr", ["heartRate"]); }
  protected tick() { return { heartRate: jitter(135, 4) }; }
}
