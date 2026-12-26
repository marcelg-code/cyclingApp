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
  /** erkanntes Protokoll (Trainer), z. B. „FTMS“ oder „Tacx FE-C“ */
  protocol?: string;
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
  /** true = vom Trainer bestaetigt (dann steht der Wert in info.values.targetPower) */
  setTargetPower(watts: number): Promise<boolean | void>;
}

export const isErgTrainer = (d: Device | undefined): d is ErgTrainer =>
  !!d && typeof (d as Partial<ErgTrainer>).setTargetPower === "function";

/** Trainer mit Simulationsmodus: Widerstand folgt der Steigung (FTMS "Indoor Bike Simulation"). */
export interface SimModeTrainer extends Device {
  /** `opts`: Rollwiderstand Crr und Luftwiderstandsbeiwert Cw (kg/m) des virtuellen Rads – sonst FTMS-Standardwerte. */
  setSimulation(gradePercent: number, opts?: SimParams): Promise<unknown>;
}

export interface SimParams { crr?: number; cw?: number; windMs?: number }

export const isSimModeTrainer = (d: Device | undefined): d is SimModeTrainer =>
  !!d && typeof (d as Partial<SimModeTrainer>).setSimulation === "function";
