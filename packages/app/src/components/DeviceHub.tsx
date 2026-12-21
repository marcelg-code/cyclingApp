import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  FtmsTrainer, HeartRateSensor, SimHeartRate, SimTrainer, forgetDevice, isWebBluetoothAvailable, knownDevices, permittedDevices,
  type Device, type DeviceInfo, type DeviceManager, type DeviceRole, type KnownDevice,
} from "@rideapp/devices";
import { IconGamepad, IconHeart, IconTrainer } from "./icons";

const REAL_ID: Partial<Record<DeviceRole, string>> = { trainer: "ftms-trainer", heartRate: "hr" };
const SIM_ID: Partial<Record<DeviceRole, string>> = { trainer: "sim-trainer", heartRate: "sim-hr" };

function getOrCreate(manager: DeviceManager, role: "trainer" | "heartRate"): Device {
  const id = REAL_ID[role]!;
  const existing = manager.get(id);
  if (existing) return existing;
  const d = role === "trainer" ? new FtmsTrainer() : new HeartRateSensor();
  manager.add(d);
  return d;
}
function getOrCreateSim(manager: DeviceManager, role: "trainer" | "heartRate"): Device {
  const existing = manager.get(SIM_ID[role]!);
  if (existing) return existing;
  const d = role === "trainer" ? new SimTrainer() : new SimHeartRate();
  manager.add(d);
  return d;
}

/** Beim Start: bereits freigegebene, bekannte Geraete ohne Dialog wiederverbinden. */
export function useAutoReconnect(manager: DeviceManager) {
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      for (const role of ["trainer", "heartRate"] as const) {
        const found = await permittedDevices(role);
        if (cancelled || !found.length) continue;
        const dev = getOrCreate(manager, role);
        if (dev.info.state === "disconnected" || dev.info.state === "error") void dev.connect(found[0]!.device);
      }
    })();
    return () => { cancelled = true; };
  }, [manager]);
}

type Slot = "trainer" | "controller" | "heartRate";

/** Geraete-Status oben rechts: Trainer (Leistung & Widerstand), Steuerung, Herzfrequenz. Blau = verbunden, Orange = nicht verbunden. */
export function DeviceHub({ manager, devices }: { manager: DeviceManager; devices: DeviceInfo[] }) {
  const [open, setOpen] = useState<Slot | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useAutoReconnect(manager);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(null); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const active = (role: DeviceRole) => {
    const list = devices.filter((d) => d.roles.includes(role));
    return list.find((d) => d.state === "connected" && !d.id.startsWith("sim-")) ?? list.find((d) => d.state === "connected")
      ?? list.find((d) => ["connecting", "scanning", "reconnecting"].includes(d.state)) ?? null;
  };
  const trainer = active("trainer"), hr = active("heartRate"), ctrl = active("controller");

  const pill = (slot: Slot, icon: ReactNode, label: string, d: DeviceInfo | null, value: string | null, fallback: string) => {
    const st = d?.state === "connected" ? "on" : d && ["connecting", "scanning", "reconnecting"].includes(d.state) ? "busy" : "off";
    return (
      <button className={`dev-pill ${st} ${open === slot ? "open" : ""}`} onClick={() => setOpen(open === slot ? null : slot)}
        aria-expanded={open === slot} aria-label={`${label}: ${st === "on" ? "verbunden" : st === "busy" ? "verbindet" : "nicht verbunden"}`}>
        <span className="dp-icon">{icon}</span>
        <span className="dp-text"><b>{label}</b><small>{st === "on" ? d!.name : st === "busy" ? (d!.state === "reconnecting" ? "verbindet neu…" : "verbindet…") : fallback}</small></span>
        {value && st === "on" && <span className="dp-val">{value}</span>}
      </button>
    );
  };

  return (
    <div className="dev-hub" ref={ref}>
      {pill("trainer", <IconTrainer />, "Trainer", trainer, trainer ? `${Math.round(trainer.values.power ?? 0)} W` : null, "Leistung & Widerstand")}
      {pill("controller", <IconGamepad />, "Steuerung", ctrl, null, "Tastatur")}
      {pill("heartRate", <IconHeart />, "Herzfrequenz", hr, hr?.values.heartRate ? `${hr.values.heartRate}` : null, "nicht verbunden")}
      {open === "trainer" && <RolePanel manager={manager} role="trainer" devices={devices} title="Trainer · Leistung & Widerstand" hint="Wahoo KICKR (FTMS) – Zwift, Wahoo-App und andere Trainingsapps vorher schließen." />}
      {open === "heartRate" && <RolePanel manager={manager} role="heartRate" devices={devices} title="Herzfrequenz" hint="Garmin-Uhr: auf der Uhr „Herzfrequenz übertragen“ starten. Auch Brustgurte (Bluetooth) gehen." />}
      {open === "controller" && (
        <div className="dev-panel" role="dialog" aria-label="Steuerung">
          <h4>Steuerung</h4>
          <div className="dev-row on"><span className="dot connected" /><div><b>Tastatur</b><small>immer aktiv</small></div></div>
          <ul className="keys">
            <li><kbd>Leertaste</kbd> Start / Pause</li>
            <li><kbd>↑</kbd> <kbd>↓</kbd> Intensität ±1 % (Workout) bzw. ±10 W (frei)</li>
            <li><kbd>Shift</kbd> + <kbd>↑</kbd> <kbd>↓</kbd> ±5 % bzw. ±25 W</li>
          </ul>
          <button className="btn" disabled>Zwift Play / Click suchen</button>
          <p className="muted small">Zwift-Controller-Unterstützung folgt (eigenes Bluetooth-Protokoll, Roadmap-Schritt „Zwift-Controller“).</p>
        </div>
      )}
    </div>
  );
}

function RolePanel({ manager, role, devices, title, hint }: { manager: DeviceManager; role: "trainer" | "heartRate"; devices: DeviceInfo[]; title: string; hint: string }) {
  const [permitted, setPermitted] = useState<{ device: BluetoothDevice; known: KnownDevice }[]>([]);
  const [known, setKnown] = useState<KnownDevice[]>(() => knownDevices().filter((k) => k.role === role));
  useEffect(() => { void permittedDevices(role).then(setPermitted); }, [role]);

  const real = devices.find((d) => d.id === REAL_ID[role]);
  const sim = devices.find((d) => d.id === SIM_ID[role]);
  const bt = isWebBluetoothAvailable();
  const simDev = manager.get(SIM_ID[role]!) as (Device & { pedaling?: boolean; setPedaling?: (b: boolean) => void }) | undefined;

  const search = () => void getOrCreate(manager, role).connect(); // aus dem Klick: Browser-Dialog
  const reconnect = (dev: BluetoothDevice) => void getOrCreate(manager, role).connect(dev);

  return (
    <div className="dev-panel" role="dialog" aria-label={title}>
      <h4>{title}</h4>
      {real && real.state !== "disconnected" && (
        <div className={`dev-row ${real.state === "connected" ? "on" : ""}`}>
          <span className={`dot ${real.state}`} />
          <div><b>{real.name}</b><small>{stateText(real)}{real.error ? ` – ${real.error}` : ""}</small></div>
          {real.state === "connected" && <button className="btn sm" onClick={() => void manager.get(real.id)?.disconnect()}>Trennen</button>}
        </div>
      )}
      {bt ? (
        <>
          {known.length > 0 && <div className="dev-sub">Bekannte Geräte</div>}
          {known.map((k) => {
            const p = permitted.find((x) => x.device.id === k.id);
            const isActive = real?.bluetoothId === k.id && real.state === "connected";
            return (
              <div key={k.id} className="dev-row">
                <span className={`dot ${isActive ? "connected" : ""}`} />
                <div><b>{k.name}</b><small>{isActive ? "verbunden" : p ? "bereit zum Verbinden" : "erneut suchen nötig"}</small></div>
                {!isActive && (p
                  ? <button className="btn sm primary" onClick={() => reconnect(p.device)}>Verbinden</button>
                  : <button className="btn sm" onClick={search}>Suchen</button>)}
                <button className="icon-btn" title="Vergessen" aria-label={`${k.name} vergessen`} onClick={() => { forgetDevice(role, k.id); setKnown(knownDevices().filter((x) => x.role === role)); }}>×</button>
              </div>
            );
          })}
          <button className="btn primary wide" onClick={search}>{role === "trainer" ? "Trainer suchen" : "HF-Sensor / Uhr suchen"}</button>
        </>
      ) : (
        <p className="notice bad small">Web Bluetooth ist hier nicht verfügbar. Bitte Edge oder Chrome nutzen (bzw. die RideApp.exe).</p>
      )}
      <div className="dev-sub">Simulator</div>
      <div className="dev-row">
        <span className={`dot ${sim?.state === "connected" ? "connected" : ""}`} />
        <div><b>{role === "trainer" ? "Simulierter Trainer" : "Simulierte Uhr"}</b><small>{sim?.state === "connected" ? "aktiv – echte Geräte haben Vorrang" : "zum Testen ohne Rad"}</small></div>
        {sim?.state === "connected"
          ? <button className="btn sm" onClick={() => void manager.get(sim.id)?.disconnect()}>Aus</button>
          : <button className="btn sm" onClick={() => void getOrCreateSim(manager, role).connect()}>An</button>}
      </div>
      {role === "trainer" && sim?.state === "connected" && simDev?.setPedaling && (
        <label className="switch small">
          <input type="checkbox" role="switch" checked={simDev.pedaling !== false} onChange={(e) => simDev.setPedaling!(e.target.checked)} />
          <span className="switch-ui" aria-hidden /><span>Simulator tritt (aus = Auto-Pause testen)</span>
        </label>
      )}
      <p className="muted small">{hint}</p>
    </div>
  );
}

const stateText = (d: DeviceInfo) => ({
  connected: "verbunden", connecting: "verbindet…", scanning: "Auswahl im Browser-Dialog…",
  reconnecting: `verbindet neu (Versuch ${d.reconnectAttempt ?? 1})…`, error: "Fehler", disconnected: "getrennt",
} as Record<string, string>)[d.state] ?? d.state;
