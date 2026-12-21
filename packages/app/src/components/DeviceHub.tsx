import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  FtmsTrainer, HeartRateSensor, SimHeartRate, SimTrainer, SimZwiftController, ZWIFT_BUTTON_LABELS, ZwiftController, forgetDevice,
  isWebBluetoothAvailable, knownDevices, permittedDevices,
  type Device, type DeviceInfo, type DeviceManager, type DeviceRole, type KnownDevice, type ZwiftButton,
} from "@rideapp/devices";
import { isStale, useNow } from "../useRide";
import { COMMAND_LABELS, loadControllerMap, saveControllerMap, type Command, type CommandBus } from "../controls/commands";
import { IconGamepad, IconHeart, IconTrainer } from "./icons";

type HubRole = "trainer" | "heartRate" | "controller";
const REAL_ID: Record<HubRole, string> = { trainer: "ftms-trainer", heartRate: "hr", controller: "zwift-controller" };
const SIM_ID: Record<HubRole, string> = { trainer: "sim-trainer", heartRate: "sim-hr", controller: "sim-zwift" };

function getOrCreate(manager: DeviceManager, role: HubRole): Device {
  const existing = manager.get(REAL_ID[role]);
  if (existing) return existing;
  const d = role === "trainer" ? new FtmsTrainer() : role === "heartRate" ? new HeartRateSensor() : new ZwiftController();
  manager.add(d);
  return d;
}
function getOrCreateSim(manager: DeviceManager, role: HubRole): Device {
  const existing = manager.get(SIM_ID[role]);
  if (existing) return existing;
  const d = role === "trainer" ? new SimTrainer() : role === "heartRate" ? new SimHeartRate() : new SimZwiftController();
  manager.add(d);
  return d;
}

/** Beim Start: bereits freigegebene, bekannte Geraete ohne Dialog wiederverbinden. */
export function useAutoReconnect(manager: DeviceManager) {
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      for (const role of ["trainer", "heartRate", "controller"] as const) {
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
export function DeviceHub({ manager, devices, bus }: { manager: DeviceManager; devices: DeviceInfo[]; bus?: CommandBus }) {
  const [open, setOpen] = useState<Slot | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState(loadControllerMap);
  useAutoReconnect(manager);

  // Tasten aller Zwift-Controller (echt + Simulator) als Befehle auf den Bus legen
  const controllerIds = devices.filter((d) => d.roles.includes("controller")).map((d) => d.id).join(",");
  useEffect(() => {
    if (!bus) return;
    const unsubs = controllerIds.split(",").filter(Boolean).map((id) => {
      const c = manager.get(id);
      return c instanceof ZwiftController ? c.onButton((b) => bus.emit({ command: map[b], source: "zwift", label: ZWIFT_BUTTON_LABELS[b] })) : () => {};
    });
    return () => unsubs.forEach((u) => u());
  }, [bus, controllerIds, manager, map]);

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
  const now = useNow();

  const pill = (slot: Slot, icon: ReactNode, label: string, d: DeviceInfo | null, value: string | null, fallback: string) => {
    const stale = slot !== "controller" && d?.state === "connected" && isStale(d.lastSeen, now);
    const st = stale ? "busy" : d?.state === "connected" ? "on" : d && ["connecting", "scanning", "reconnecting"].includes(d.state) ? "busy" : "off";
    return (
      <button className={`dev-pill ${st} ${open === slot ? "open" : ""}`} onClick={() => setOpen(open === slot ? null : slot)}
        aria-expanded={open === slot} aria-label={`${label}: ${st === "on" ? "verbunden" : st === "busy" ? "verbindet" : "nicht verbunden"}`}>
        <span className="dp-icon">{icon}</span>
        <span className="dp-text"><b>{label}</b><small>{stale ? "keine Daten > 3 s" : st === "on" ? d!.name : st === "busy" ? (d!.state === "reconnecting" ? "verbindet neu…" : "verbindet…") : fallback}</small></span>
        {value && st === "on" && <span className="dp-val">{value}</span>}
      </button>
    );
  };

  return (
    <div className="dev-hub" ref={ref}>
      {pill("trainer", <IconTrainer />, "Trainer", trainer, trainer ? `${Math.round(trainer.values.power ?? 0)} W` : null, "Leistung & Widerstand")}
      {pill("controller", <IconGamepad />, "Steuerung", ctrl, ctrl?.battery !== undefined ? `${ctrl.battery} %` : null, "Tastatur")}
      {pill("heartRate", <IconHeart />, "Herzfrequenz", hr, hr?.values.heartRate ? `${hr.values.heartRate}` : null, "nicht verbunden")}
      {open === "trainer" && <RolePanel manager={manager} role="trainer" devices={devices} title="Trainer · Leistung & Widerstand" hint="Wahoo KICKR (FTMS) – Zwift, Wahoo-App und andere Trainingsapps vorher schließen." />}
      {open === "heartRate" && <RolePanel manager={manager} role="heartRate" devices={devices} title="Herzfrequenz" hint="Garmin-Uhr: auf der Uhr „Herzfrequenz übertragen“ starten. Auch Brustgurte (Bluetooth) gehen." />}
      {open === "controller" && <ControllerPanel manager={manager} devices={devices} map={map} onMap={(m) => { setMap(m); saveControllerMap(m); }} />}
    </div>
  );
}

function RolePanel({ manager, role, devices, title, hint }: { manager: DeviceManager; role: HubRole; devices: DeviceInfo[]; title: string; hint: string }) {
  const [permitted, setPermitted] = useState<{ device: BluetoothDevice; known: KnownDevice }[]>([]);
  const [known, setKnown] = useState<KnownDevice[]>(() => knownDevices().filter((k) => k.role === role));
  useEffect(() => { void permittedDevices(role).then(setPermitted); }, [role]);

  const real = devices.find((d) => d.id === REAL_ID[role]);
  const sim = devices.find((d) => d.id === SIM_ID[role]);
  const bt = isWebBluetoothAvailable();
  const simDev = manager.get(SIM_ID[role]) as (Device & { pedaling?: boolean; setPedaling?: (b: boolean) => void }) | undefined;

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

const MAP_GROUPS: { title: string; buttons: ZwiftButton[] }[] = [
  { title: "Zwift Click", buttons: ["plus", "minus"] },
  { title: "Schalten (Play/Ride)", buttons: ["shiftUpRight", "shiftDownRight", "shiftUpLeft", "shiftDownLeft"] },
  { title: "Tasten rechts", buttons: ["a", "b", "y", "z", "powerUpRight"] },
  { title: "Steuerkreuz links", buttons: ["up", "down", "left", "right", "powerUpLeft"] },
];

/** Steuerung: Zwift Click/Play/Ride verbinden, testen und Tasten belegen. Tastatur ist immer aktiv. */
function ControllerPanel({ manager, devices, map, onMap }: { manager: DeviceManager; devices: DeviceInfo[]; map: Record<ZwiftButton, Command>; onMap: (m: Record<ZwiftButton, Command>) => void }) {
  const [permitted, setPermitted] = useState<{ device: BluetoothDevice; known: KnownDevice }[]>([]);
  const [known, setKnown] = useState<KnownDevice[]>(() => knownDevices().filter((k) => k.role === "controller"));
  useEffect(() => { void permittedDevices("controller").then(setPermitted); }, []);
  const real = devices.find((d) => d.id === REAL_ID.controller);
  const sim = devices.find((d) => d.id === SIM_ID.controller);
  const active = [real, sim].find((d) => d?.state === "connected");
  const last = active ? (manager.get(active.id) as ZwiftController | undefined)?.lastButton : null;
  const simCtl = manager.get(SIM_ID.controller) as SimZwiftController | undefined;
  const bt = isWebBluetoothAvailable();
  const search = () => void getOrCreate(manager, "controller").connect();

  return (
    <div className="dev-panel wide" role="dialog" aria-label="Steuerung">
      <h4>Steuerung · Zwift Click / Play / Ride</h4>
      {real && real.state !== "disconnected" && (
        <div className={`dev-row ${real.state === "connected" ? "on" : ""}`}>
          <span className={`dot ${real.state}`} />
          <div><b>{real.name}</b><small>{stateText(real)}{real.battery !== undefined ? ` · Akku ${real.battery} %` : ""}{real.error ? ` – ${real.error}` : ""}</small></div>
          {real.state === "connected" && <button className="btn sm" onClick={() => void manager.get(real.id)?.disconnect()}>Trennen</button>}
        </div>
      )}
      {bt ? (
        <>
          {known.map((k) => {
            const p = permitted.find((x) => x.device.id === k.id);
            const isActive = real?.bluetoothId === k.id && real.state === "connected";
            if (isActive) return null;
            return (
              <div key={k.id} className="dev-row">
                <span className="dot" />
                <div><b>{k.name}</b><small>{p ? "bereit zum Verbinden" : "erneut suchen nötig"}</small></div>
                {p ? <button className="btn sm primary" onClick={() => void getOrCreate(manager, "controller").connect(p.device)}>Verbinden</button> : <button className="btn sm" onClick={search}>Suchen</button>}
                <button className="icon-btn" aria-label={`${k.name} vergessen`} onClick={() => { forgetDevice("controller", k.id); setKnown(knownDevices().filter((x) => x.role === "controller")); }}>×</button>
              </div>
            );
          })}
          <button className="btn primary wide" onClick={search}>Zwift Controller suchen</button>
          <p className="muted small">Controller kurz drücken, damit er sendet. Zwift-App vorher schließen – zwei Apps gleichzeitig blockieren den Controller. Bei Play/Ride beide Seiten einzeln koppeln.</p>
        </>
      ) : <p className="notice bad small">Web Bluetooth ist hier nicht verfügbar (Edge/Chrome bzw. RideApp.exe nutzen).</p>}

      <div className="dev-row">
        <span className={`dot ${sim?.state === "connected" ? "connected" : ""}`} />
        <div><b>Simulierter Click</b><small>zum Ausprobieren ohne Controller</small></div>
        {sim?.state === "connected"
          ? <button className="btn sm" onClick={() => void manager.get(sim.id)?.disconnect()}>Aus</button>
          : <button className="btn sm" onClick={() => void getOrCreateSim(manager, "controller").connect()}>An</button>}
      </div>
      {sim?.state === "connected" && simCtl && (
        <div className="sim-keys">
          {(["minus", "plus", "a", "b", "z", "y"] as ZwiftButton[]).map((b) => (
            <button key={b} className="btn sm" onClick={() => simCtl.press(b)}>{ZWIFT_BUTTON_LABELS[b]}</button>
          ))}
        </div>
      )}
      <div className="last-btn">Letzte Taste: <b>{last ? ZWIFT_BUTTON_LABELS[last] : "–"}</b>{last && <> → {COMMAND_LABELS[map[last]]}</>}</div>

      <details>
        <summary className="small">Tastenbelegung (wie in Zwift: rechts schalten = schwerer)</summary>
        <div className="map-grid">
          {MAP_GROUPS.map((g) => (
            <div key={g.title}>
              <div className="dev-sub">{g.title}</div>
              {g.buttons.map((b) => (
                <label key={b} className="map-row">
                  <span>{ZWIFT_BUTTON_LABELS[b]}</span>
                  <select value={map[b]} onChange={(e) => onMap({ ...map, [b]: e.target.value as Command })}>
                    {(Object.keys(COMMAND_LABELS) as Command[]).map((c) => <option key={c} value={c}>{COMMAND_LABELS[c]}</option>)}
                  </select>
                </label>
              ))}
            </div>
          ))}
        </div>
      </details>
      <div className="dev-sub">Tastatur (immer aktiv)</div>
      <ul className="keys">
        <li><kbd>Leertaste</kbd> Start / Pause · <kbd>Esc</kbd> Weiterfahren</li>
        <li><kbd>↑</kbd> <kbd>↓</kbd> schwerer / leichter · mit <kbd>Shift</kbd> großer Schritt</li>
        <li><kbd>N</kbd> nächster Block · <kbd>M</kbd> ERG ↔ Strecke (freie Fahrt)</li>
      </ul>
    </div>
  );
}
