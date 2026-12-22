import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  FtmsTrainer, HeartRateSensor, SimHeartRate, SimTrainer, SimZwiftController, ZWIFT_BUTTON_LABELS, ZwiftController, forgetDevice,
  isWebBluetoothAvailable, knownDevices, permittedDevices,
  type Device, type DeviceInfo, type DeviceManager, type DeviceRole, type KnownDevice, type ZwiftButton,
} from "@rideapp/devices";
import { isStale, useNow } from "../useRide";
import { COMMAND_LABELS, loadControllerMap, saveControllerMap, type Command, type CommandBus } from "../controls/commands";
import { IconGamepad, IconHeart, IconLink, IconTrainer } from "./icons";

type SensorRole = "trainer" | "heartRate";
const REAL_ID: Record<SensorRole, string> = { trainer: "ftms-trainer", heartRate: "hr" };
const SIM_ID: Record<SensorRole | "controller", string> = { trainer: "sim-trainer", heartRate: "sim-hr", controller: "sim-zwift" };

/** Zwei Controller-Plaetze: Zwift Play besteht aus zwei Geraeten (links/rechts). Click und Ride brauchen nur einen. */
export type ControllerSlot = "zwift-left" | "zwift-right";
export const CONTROLLER_SLOTS: { id: ControllerSlot; side: "left" | "right"; title: string; hint: string }[] = [
  { id: "zwift-left", side: "left", title: "Links", hint: "runterschalten · Pfeiltasten" },
  { id: "zwift-right", side: "right", title: "Rechts", hint: "hochschalten · A B Y Z" },
];
const slotOf = (s: ControllerSlot) => CONTROLLER_SLOTS.find((x) => x.id === s)!;

function getOrCreate(manager: DeviceManager, role: SensorRole): Device {
  const existing = manager.get(REAL_ID[role]);
  if (existing) return existing;
  const d = role === "trainer" ? new FtmsTrainer() : new HeartRateSensor();
  manager.add(d);
  return d;
}
function getOrCreateController(manager: DeviceManager, slot: ControllerSlot): ZwiftController {
  const existing = manager.get(slot);
  if (existing instanceof ZwiftController) return existing;
  const d = new ZwiftController(slot, `Zwift Controller ${slotOf(slot).title.toLowerCase()}`);
  manager.add(d);
  return d;
}
function getOrCreateSim(manager: DeviceManager, role: SensorRole | "controller"): Device {
  const existing = manager.get(SIM_ID[role]);
  if (existing) return existing;
  const d = role === "trainer" ? new SimTrainer() : role === "heartRate" ? new SimHeartRate() : new SimZwiftController();
  manager.add(d);
  return d;
}

/** Controller in einem Platz verbinden – das im anderen Platz verbundene Geraet ist dabei gesperrt. */
function connectController(manager: DeviceManager, slot: ControllerSlot, existing?: BluetoothDevice) {
  const other = manager.get(slot === "zwift-left" ? "zwift-right" : "zwift-left");
  const c = getOrCreateController(manager, slot);
  c.excludeBluetoothId = other && other.info.state !== "disconnected" ? other.info.bluetoothId ?? null : null;
  return c.connect(existing);
}

/** Beim Start: bereits freigegebene, bekannte Geraete ohne Dialog wiederverbinden (beide Controller-Seiten). */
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
      const ctrls = await permittedDevices("controller");
      if (cancelled) return;
      const used = new Set<ControllerSlot>();
      for (const { device, known } of ctrls) {
        const wanted = CONTROLLER_SLOTS.find((s) => s.id === known.slot && !used.has(s.id)) ?? CONTROLLER_SLOTS.find((s) => !used.has(s.id));
        if (!wanted) break;
        used.add(wanted.id);
        const c = getOrCreateController(manager, wanted.id);
        if (c.info.state === "disconnected" || c.info.state === "error") void connectController(manager, wanted.id, device);
      }
    })();
    return () => { cancelled = true; };
  }, [manager]);
}

type Section = "trainer" | "controller" | "heartRate";
type Status = "on" | "busy" | "off";
const BUSY = ["connecting", "scanning", "reconnecting"];

/**
 * Verbindungen: dezentes Symbol in der Kopfleiste (neben der Garage) mit drei Statuspunkten
 * (Trainer, Steuerung, HF – blau verbunden, orange fehlt/verbindet). Klick oeffnet das Verbindungsmenue.
 */
export function DeviceHub({ manager, devices, bus }: { manager: DeviceManager; devices: DeviceInfo[]; bus?: CommandBus }) {
  const [menu, setMenu] = useState(false);
  const [open, setOpen] = useState<Section | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState(loadControllerMap);
  useAutoReconnect(manager);

  // Tasten aller Zwift-Controller (beide Seiten + Simulator) als Befehle auf den Bus legen
  const controllerIds = devices.filter((d) => d.roles.includes("controller")).map((d) => d.id).join(",");
  useEffect(() => {
    if (!bus) return;
    const unsubs = controllerIds.split(",").filter(Boolean).map((id) => {
      const c = manager.get(id);
      if (!(c instanceof ZwiftController)) return () => {};
      const offDown = c.onButton((b) => bus.press({ command: map[b], source: "zwift", label: ZWIFT_BUTTON_LABELS[b] }));
      const offUp = c.onRelease((b) => bus.release({ command: map[b], source: "zwift" }));
      return () => { offDown(); offUp(); };
    });
    return () => unsubs.forEach((u) => u());
  }, [bus, controllerIds, manager, map]);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setMenu(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [menu]);

  const active = (role: DeviceRole) => {
    const list = devices.filter((d) => d.roles.includes(role));
    return list.find((d) => d.state === "connected" && !d.id.startsWith("sim-")) ?? list.find((d) => d.state === "connected")
      ?? list.find((d) => BUSY.includes(d.state)) ?? null;
  };
  const trainer = active("trainer"), hr = active("heartRate");
  const ctrls = devices.filter((d) => d.roles.includes("controller"));
  const ctrlOn = ctrls.filter((d) => d.state === "connected");
  const now = useNow();

  const status = (d: DeviceInfo | null, checkStale: boolean): { st: Status; stale: boolean } => {
    const stale = checkStale && d?.state === "connected" && isStale(d.lastSeen, now);
    return { stale, st: stale ? "busy" : d?.state === "connected" ? "on" : d && BUSY.includes(d.state) ? "busy" : "off" };
  };
  const tr = status(trainer, true), hs = status(hr, true);
  const cs: Status = ctrlOn.length ? "on" : ctrls.some((d) => BUSY.includes(d.state)) ? "busy" : "off";
  const realCtrlOn = ctrlOn.filter((d) => !d.id.startsWith("sim-"));
  const ctrlText = realCtrlOn.length === 2 ? "links + rechts verbunden"
    : realCtrlOn.length === 1 ? `${realCtrlOn[0]!.name}` : ctrlOn.length ? ctrlOn[0]!.name : cs === "busy" ? "verbindet…" : "Tastatur";

  const row = (sec: Section, icon: ReactNode, label: string, st: Status, sub: string, value: string | null) => (
    <button className={`dev-pill ${st} ${open === sec ? "open" : ""}`} onClick={() => setOpen(open === sec ? null : sec)}
      aria-expanded={open === sec} aria-label={`${label}: ${st === "on" ? "verbunden" : st === "busy" ? "verbindet" : "nicht verbunden"}`}>
      <span className="dp-icon">{icon}</span>
      <span className="dp-text"><b>{label}</b><small>{sub}</small></span>
      {value && st === "on" && <span className="dp-val">{value}</span>}
      <span className="dp-chev" aria-hidden>{open === sec ? "▾" : "▸"}</span>
    </button>
  );
  const sub = (d: DeviceInfo | null, s: { st: Status; stale: boolean }, fallback: string) =>
    s.stale ? "keine Daten > 3 s" : s.st === "on" ? d!.name : s.st === "busy" ? (d!.state === "reconnecting" ? "verbindet neu…" : "verbindet…") : fallback;

  const missing = [tr.st !== "on" && "Trainer", hs.st !== "on" && "Herzfrequenz"].filter(Boolean).join(", ");
  return (
    <div className="dev-hub" ref={ref}>
      <button className={`conn-btn ${menu ? "active" : ""}`} onClick={() => setMenu(!menu)} aria-expanded={menu}
        aria-label={`Verbindungen öffnen${missing ? ` – nicht verbunden: ${missing}` : ""}`} title="Verbindungen (Trainer, Steuerung, Herzfrequenz)">
        <IconLink />
        <span className="conn-dots" aria-hidden><i className={tr.st} /><i className={cs} /><i className={hs.st} /></span>
      </button>
      {menu && (
        <div className="dev-panel wide conn-menu" role="dialog" aria-label="Verbindungen" data-esc-closes>
          <h4>Verbindungen</h4>
          <div className="conn-list">
            {row("trainer", <IconTrainer />, "Trainer", tr.st, sub(trainer, tr, "Leistung & Widerstand"), trainer ? `${Math.round(trainer.values.power ?? 0)} W` : null)}
            {open === "trainer" && <RolePanel manager={manager} role="trainer" devices={devices} hint="Wahoo KICKR (FTMS) – Zwift, Wahoo-App und andere Trainingsapps vorher schließen." />}
            {row("controller", <IconGamepad />, "Steuerung", cs, ctrlText, realCtrlOn.length ? `${realCtrlOn.length}/2` : null)}
            {open === "controller" && <ControllerPanel manager={manager} devices={devices} map={map} onMap={(m) => { setMap(m); saveControllerMap(m); }} />}
            {row("heartRate", <IconHeart />, "Herzfrequenz", hs.st, sub(hr, hs, "nicht verbunden"), hr?.values.heartRate ? `${hr.values.heartRate}` : null)}
            {open === "heartRate" && <RolePanel manager={manager} role="heartRate" devices={devices} hint="Garmin-Uhr: auf der Uhr „Herzfrequenz übertragen“ starten. Auch Brustgurte (Bluetooth) gehen." />}
          </div>
        </div>
      )}
    </div>
  );
}

function RolePanel({ manager, role, devices, hint }: { manager: DeviceManager; role: SensorRole; devices: DeviceInfo[]; hint: string }) {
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
    <div className="dev-section" role="region" aria-label={role === "trainer" ? "Trainer verbinden" : "Herzfrequenz verbinden"}>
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
  reconnecting: `verbindet neu (Versuch ${d.reconnectAttempt ?? 1})…`, error: "Fehler", disconnected: "nicht verbunden",
} as Record<string, string>)[d.state] ?? d.state;

const MAP_GROUPS: { title: string; buttons: ZwiftButton[] }[] = [
  { title: "Links (Play)", buttons: ["shiftDownLeft", "up", "down", "left", "right", "paddleLeft", "onOffLeft"] },
  { title: "Rechts (Play)", buttons: ["shiftUpRight", "a", "b", "y", "z", "paddleRight", "onOffRight"] },
  { title: "Zwift Click", buttons: ["plus", "minus"] },
  { title: "Zwift Ride (zusätzlich)", buttons: ["shiftUpLeft", "shiftDownRight", "powerUpLeft", "powerUpRight"] },
];
const SIM_LEFT: ZwiftButton[] = ["shiftDownLeft", "up", "down", "left", "right"];
const SIM_RIGHT: ZwiftButton[] = ["shiftUpRight", "a", "b", "y", "z"];

/** Steuerung: beide Zwift-Play-Seiten (bzw. Click/Ride) verbinden, testen und Tasten belegen. Tastatur ist immer aktiv. */
function ControllerPanel({ manager, devices, map, onMap }: { manager: DeviceManager; devices: DeviceInfo[]; map: Record<ZwiftButton, Command>; onMap: (m: Record<ZwiftButton, Command>) => void }) {
  const [permitted, setPermitted] = useState<{ device: BluetoothDevice; known: KnownDevice }[]>([]);
  const [known, setKnown] = useState<KnownDevice[]>(() => knownDevices().filter((k) => k.role === "controller"));
  useEffect(() => { void permittedDevices("controller").then(setPermitted); }, []);
  const sim = devices.find((d) => d.id === SIM_ID.controller);
  const simCtl = manager.get(SIM_ID.controller) as SimZwiftController | undefined;
  const bt = isWebBluetoothAvailable();
  const connected = devices.filter((d) => d.roles.includes("controller") && d.state === "connected");
  const lastDev = connected.map((d) => manager.get(d.id) as ZwiftController | undefined).find((c) => c?.lastButton);
  const last = lastDev?.lastButton ?? null;
  const inUse = new Set(CONTROLLER_SLOTS.map((s) => devices.find((d) => d.id === s.id)).filter((d) => d && d.state !== "disconnected").map((d) => d!.bluetoothId));
  const freeSlot = (k: KnownDevice): ControllerSlot => {
    const pref = CONTROLLER_SLOTS.find((s) => s.id === k.slot);
    const isFree = (s: ControllerSlot) => { const d = devices.find((x) => x.id === s); return !d || d.state === "disconnected" || d.state === "error"; };
    return pref && isFree(pref.id) ? pref.id : (CONTROLLER_SLOTS.find((s) => isFree(s.id))?.id ?? pref?.id ?? "zwift-left");
  };

  return (
    <div className="dev-section" role="region" aria-label="Steuerung verbinden">
      <div className="slot-grid">
        {CONTROLLER_SLOTS.map((s) => {
          const d = devices.find((x) => x.id === s.id);
          const c = manager.get(s.id) as ZwiftController | undefined;
          const on = d?.state === "connected";
          const busy = d && BUSY.includes(d.state);
          const sideNote = on && c?.side && c.side !== s.side ? ` · ist die ${c.side === "left" ? "linke" : "rechte"} Seite (funktioniert trotzdem)` : on && c?.side ? " · Seite erkannt" : "";
          return (
            <div key={s.id} className={`slot ${on ? "on" : ""}`} aria-label={`Controller ${s.title}`}>
              <div className="slot-head"><span className={`dot ${d?.state ?? ""}`} /><b>{s.title}</b><small>{s.hint}</small></div>
              <small className="slot-state">
                {on ? `${d!.name}${d!.battery !== undefined ? ` · Akku ${d!.battery} %` : ""}${sideNote}` : d && d.state !== "disconnected" ? `${stateText(d)}${d.error ? ` – ${d.error}` : ""}` : "nicht verbunden"}
              </small>
              {bt && (on
                ? <button className="btn sm" onClick={() => void c?.disconnect()}>Trennen</button>
                : <button className="btn sm primary" disabled={!!busy} onClick={() => void connectController(manager, s.id)}>{s.title} verbinden</button>)}
            </div>
          );
        })}
      </div>
      {bt ? (
        <>
          {known.filter((k) => !inUse.has(k.id)).map((k) => {
            const p = permitted.find((x) => x.device.id === k.id);
            const slot = freeSlot(k);
            return (
              <div key={k.id} className="dev-row">
                <span className="dot" />
                <div><b>{k.name}{k.slot ? ` · ${slotOf(k.slot as ControllerSlot)?.title ?? ""}` : ""}</b><small>{p ? "bekannt – bereit zum Verbinden" : "bekannt – erneut suchen nötig"}</small></div>
                {p ? <button className="btn sm primary" onClick={() => void connectController(manager, slot, p.device)}>Verbinden</button>
                  : <button className="btn sm" onClick={() => void connectController(manager, slot)}>Suchen</button>}
                <button className="icon-btn" aria-label={`${k.name} vergessen`} onClick={() => { forgetDevice("controller", k.id); setKnown(knownDevices().filter((x) => x.role === "controller")); }}>×</button>
              </div>
            );
          })}
          <p className="muted small">Zwift Play: beide Seiten nacheinander verbinden – jeweils eine Taste drücken, damit sie sendet, und im Browser-Dialog die noch
            nicht verbundene „Zwift Play“ wählen. Zwift Click und Ride brauchen nur einen Platz. Die Zwift-App vorher schließen.</p>
        </>
      ) : <p className="notice bad small">Web Bluetooth ist hier nicht verfügbar (Edge/Chrome bzw. RideApp.exe nutzen).</p>}

      <div className="dev-row">
        <span className={`dot ${sim?.state === "connected" ? "connected" : ""}`} />
        <div><b>Simulierte Zwift Play + Click</b><small>zum Ausprobieren ohne Controller</small></div>
        {sim?.state === "connected"
          ? <button className="btn sm" onClick={() => void manager.get(sim.id)?.disconnect()}>Aus</button>
          : <button className="btn sm" onClick={() => void getOrCreateSim(manager, "controller").connect()}>An</button>}
      </div>
      {sim?.state === "connected" && simCtl && (
        <div className="sim-pads">
          {[{ t: "Links", keys: SIM_LEFT }, { t: "Rechts", keys: SIM_RIGHT }, { t: "Click", keys: ["minus", "plus"] as ZwiftButton[] }].map((g) => (
            <div key={g.t} className="sim-keys"><span className="dev-sub">{g.t}</span>
              {g.keys.map((b) => (
                <button key={b} className="btn sm" onPointerDown={() => simCtl.down(b)} onPointerUp={() => simCtl.up(b)} onPointerLeave={(e) => { if (e.buttons) simCtl.up(b); }}
                  onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && !e.repeat) { e.preventDefault(); e.stopPropagation(); simCtl.down(b); } }}
                  onKeyUp={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); simCtl.up(b); } }}>{ZWIFT_BUTTON_LABELS[b]}</button>
              ))}
            </div>
          ))}
        </div>
      )}
      <div className="last-btn">Letzte Taste: <b>{last ? ZWIFT_BUTTON_LABELS[last] : "–"}</b>{last && <> → {COMMAND_LABELS[map[last]]}</>}</div>

      <details>
        <summary className="small">Tastenbelegung (wie in Zwift: links runter, rechts hoch)</summary>
        <div className="map-grid">
          {MAP_GROUPS.map((g) => (
            <div key={g.title}>
              <div className="dev-sub">{g.title}</div>
              {g.buttons.map((b) => (
                <label key={b} className="map-row">
                  <span>{ZWIFT_BUTTON_LABELS[b]}</span>
                  <select value={map[b]} onChange={(e) => onMap({ ...map, [b]: e.target.value as Command })}>
                    {(Object.keys(COMMAND_LABELS) as Command[]).map((cmd) => <option key={cmd} value={cmd}>{COMMAND_LABELS[cmd]}</option>)}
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
