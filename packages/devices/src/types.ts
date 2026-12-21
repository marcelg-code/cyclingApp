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
  /** Bluetooth-ID des gekoppelten Geraets (zum Wiederfinden) */
  bluetoothId?: string;
  /** Wiederverbindungsversuch (1..n) */
  reconnectAttempt?: number;
  /** letzter Live-Wert, z.B. { heartRate: 132 } */
  values: Record<string, number>;
}

/** Jeder Treiber (echt oder Simulator) implementiert dieses Interface. */
export interface Device {
  readonly info: DeviceInfo;
  /** Ohne Argument: Auswahldialog (nur aus Klick). Mit bekanntem Geraet: direkt verbinden. */
  connect(existing?: BluetoothDevice): Promise<void>;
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

/** Trainer mit Simulationsmodus: Widerstand folgt der Steigung (FTMS "Indoor Bike Simulation"). */
export interface SimModeTrainer extends Device {
  setSimulation(gradePercent: number): Promise<unknown>;
}

export const isSimModeTrainer = (d: Device | undefined): d is SimModeTrainer =>
  !!d && typeof (d as Partial<SimModeTrainer>).setSimulation === "function";
