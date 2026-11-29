export type DeviceRole = "trainer" | "controller" | "heartRate" | "power" | "cadence";

export type ConnectionState =
  | "disconnected" | "scanning" | "connecting" | "connected" | "reconnecting" | "error";

export interface DeviceInfo {
  id: string;
  name: string;
  roles: DeviceRole[];
  state: ConnectionState;
  battery?: number;
  lastSeen?: number;
  error?: string;
  /** letzter Live-Wert, z.B. { heartRate: 132 } */
  values: Record<string, number>;
}

/** Jeder Treiber (echt oder Simulator) implementiert dieses Interface. */
export interface Device {
  readonly info: DeviceInfo;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  onChange(cb: (info: DeviceInfo) => void): () => void;
}

/** Trainer, dessen Zielwatt (ERG) gesetzt werden kann. */
export interface ErgTrainer extends Device {
  targetPower: number;
  setTargetPower(watts: number): Promise<void>;
}

export const isErgTrainer = (d: Device | undefined): d is ErgTrainer =>
  !!d && typeof (d as Partial<ErgTrainer>).setTargetPower === "function";
