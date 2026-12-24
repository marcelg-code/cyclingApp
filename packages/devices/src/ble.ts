import type { DeviceRole } from "./types";

/** Gemerkte Geraete (nur ID, Name, Rolle – keine Messwerte). Lokal im Browser. */
export interface KnownDevice { role: DeviceRole; id: string; name: string; lastConnected: number; /** Platz bei mehreren Geraeten einer Rolle (z. B. Zwift Play links/rechts) */ slot?: string }

const KEY = "rideapp.devices.v1";

function storage(): Storage | null {
  try { return typeof localStorage !== "undefined" ? localStorage : null; } catch { return null; }
}

export function knownDevices(): KnownDevice[] {
  try { return JSON.parse(storage()?.getItem(KEY) ?? "[]") as KnownDevice[]; } catch { return []; }
}

export function rememberDevice(role: DeviceRole, id: string, name: string, slot?: string) {
  const list = knownDevices().filter((d) => !(d.role === role && d.id === id));
  list.unshift({ role, id, name, lastConnected: Date.now(), ...(slot ? { slot } : {}) });
  try { storage()?.setItem(KEY, JSON.stringify(list.slice(0, 12))); } catch { /* egal */ }
}

export function forgetDevice(role: DeviceRole, id: string) {
  try { storage()?.setItem(KEY, JSON.stringify(knownDevices().filter((d) => !(d.role === role && d.id === id)))); } catch { /* egal */ }
}

/**
 * Bereits freigegebene Bluetooth-Geraete dieser Rolle (navigator.bluetooth.getDevices, ohne Auswahldialog).
 * Neuste zuerst. Leer, wenn der Browser getDevices nicht kennt.
 */
export async function permittedDevices(role: DeviceRole): Promise<{ device: BluetoothDevice; known: KnownDevice }[]> {
  const bt = typeof navigator !== "undefined" ? (navigator as Navigator & { bluetooth?: Bluetooth }).bluetooth : undefined;
  if (!bt || typeof bt.getDevices !== "function") return [];
  let devices: BluetoothDevice[] = [];
  try { devices = await bt.getDevices(); } catch { return []; }
  const known = knownDevices().filter((k) => k.role === role);
  return known
    .map((k) => ({ known: k, device: devices.find((d) => d.id === k.id) }))
    .filter((x): x is { known: KnownDevice; device: BluetoothDevice } => !!x.device);
}

/**
 * Kann der Browser freigegebene Geraete ohne Auswahldialog wiederfinden? In Chrome/Edge nur mit dem Schalter
 * „enable-web-bluetooth-new-permissions-backend“ (getDevices/watchAdvertisements). Sonst braucht jedes Verbinden einen Klick.
 */
export const canRememberDevices = () => {
  const bt = typeof navigator !== "undefined" ? (navigator as Navigator & { bluetooth?: Bluetooth }).bluetooth : undefined;
  return !!bt && typeof bt.getDevices === "function";
};

export const isWebBluetoothAvailable = () =>
  typeof navigator !== "undefined" && !!(navigator as Navigator & { bluetooth?: Bluetooth }).bluetooth;

/** Wartezeiten fuer automatisches Wiederverbinden (Sekunden). */
export const RECONNECT_DELAYS = [1, 2, 4, 8, 16];
