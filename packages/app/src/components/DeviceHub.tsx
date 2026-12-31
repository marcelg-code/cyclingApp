import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  FtmsTrainer, HeartRateSensor, SimHeartRate, SimTrainer, SimZwiftController, ZWIFT_BUTTON_LABELS, ZwiftController, forgetDevice,
  canRememberDevices, isWebBluetoothAvailable, knownDevices, permittedDevices,
  type Device, type DeviceInfo, type DeviceManager, type DeviceRole, type KnownDevice, type ZwiftButton,
} from "@rideapp/devices";
import { isStale, useNow } from "../useRide";
import { COMMAND_LABELS, loadControllerMap, saveControllerMap, type Command, type CommandBus } from "../controls/commands";
import { IconGamepad, IconHeart, IconLink, IconTrainer } from "./icons";
import { desktopApi, isDesktop } from "../desktop/api";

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

/** Vom Nutzer getrennte Geraete (Bluetooth-ID): nicht automatisch wieder verbinden, bis er selbst verbindet. */
const manualOff = new Set<string>();
const userDisconnect = (d: Device | undefined) => { const id = d?.info.bluetoothId; if (id) manualOff.add(id); return d?.disconnect(); };
const userConnect = (id?: string | null) => { if (id) manualOff.delete(id); };
const isIdle = (s: string) => s === "disconnected" || s === "error";
/** Takt, in dem nicht verbundene bekannte Geraete wieder beobachtet werden (z. B. nach Ausschalten des Trainers). */
export const AUTO_CONNECT_INTERVAL_MS = 5_000;
/** Kam beim Start so lange kein Werbepaket, einmal direkt verbinden (Rueckfall, falls das Beobachten nichts liefert). */
export const START_FALLBACK_MS = 6_000;
/** Nach einem fehlgeschlagenen Versuch so lange warten, bevor wieder beobachtet wird (kein Dauerfeuer). */
export const RETRY_COOLDOWN_MS = 4_000;

/**
 * So oft wird das Beobachten neu gestartet. Edge/Chrome liefern unter Windows nach wenigen Sekunden oft keine Werbepakete mehr,
 * melden aber weiter watchingAdvertisements = true (gemessen mit Edge 159 und KICKR Core). Nur Abbrechen + neu starten belebt die Suche.
 */
export const WATCH_RENEW_MS = 8_000;

/** So lange blinkt der Punkt als „sucht“. Danach gilt das Geraet als nicht gefunden (orange); im Hintergrund wird weiter gelauscht. */
export const SEARCH_SHOW_MS = 30_000;

/** Ein bekanntes Geraet, auf das gerade gewartet wird (es ist noch aus oder sendet noch nicht). since = Beginn der Suche. */
export interface WaitingDevice { role: DeviceRole; name: string; since: number }

/**
 * Bekannte, im Browser freigegebene Geraete ohne Klick verbinden – sofort beim Start und laufend:
 * Kann der Browser Werbepakete beobachten (watchAdvertisements), wird verbunden, sobald das Geraet sendet
 * (Trainer antreten, Uhr „HF übertragen“, Controller drücken) – ist es schon an, nach etwa einer Sekunde.
 * Ohne Beobachten einmal direkt verbinden. Vom Nutzer getrennte Geraete bleiben getrennt.
 * Rueckgabe: Geraete, nach denen gerade gesucht wird (fuer den blinkenden Punkt); bleibt ueber Fehlversuche hinweg bestehen.
 */
export function useAutoReconnect(manager: DeviceManager): WaitingDevice[] {
  const [waiting, setWaiting] = useState<WaitingDevice[]>([]);
  useEffect(() => {
    let cancelled = false;
    type Candidate = { device: BluetoothDevice; role: DeviceRole; name: string; free: () => boolean; go: () => Promise<unknown> };
    const watches = new Map<string, { ac: AbortController; role: DeviceRole; name: string; c: Candidate }>();
    const cooldown = new Map<string, number>();
    const advertised = new Set<string>();
    const searching = new Map<string, WaitingDevice>();
    const attempting = new Set<string>();
    const publish = () => { if (!cancelled) setWaiting([...searching.values()]); };
    const stopWatch = (id: string) => { const w = watches.get(id); if (!w) return; watches.delete(id); w.ac.abort(); };
    /** Suche beendet: verbunden, Platz belegt oder vom Nutzer getrennt */
    const endSearch = (id: string) => { stopWatch(id); if (searching.delete(id)) publish(); };

    /** Kandidaten: je Geraet „ist sein Platz frei?“ und „jetzt verbinden“ */
    const candidates = async () => {
      const out: Candidate[] = [];
      for (const role of ["trainer", "heartRate"] as const) {
        const found = (await permittedDevices(role)).filter((f) => !manualOff.has(f.device.id));
        const dev = getOrCreate(manager, role);
        for (const f of found) out.push({ device: f.device, role, name: f.known.name, free: () => isIdle(dev.info.state), go: () => dev.connect(f.device) });
      }
      const ctrls = (await permittedDevices("controller")).filter((f) => !manualOff.has(f.device.id));
      for (const { device, known } of ctrls) {
        const slotState = (s: ControllerSlot) => manager.get(s)?.info;
        const inUse = () => CONTROLLER_SLOTS.some((s) => { const i = slotState(s.id); return i && !isIdle(i.state) && i.bluetoothId === device.id; });
        const freeSlot = () => (CONTROLLER_SLOTS.find((s) => s.id === known.slot && isIdle(slotState(s.id)?.state ?? "disconnected"))
          ?? CONTROLLER_SLOTS.find((s) => isIdle(slotState(s.id)?.state ?? "disconnected")))?.id;
        out.push({ device, role: "controller", name: known.name, free: () => !inUse() && !!freeSlot(),
          go: () => { const s = freeSlot(); return s ? connectController(manager, s, device) : Promise.resolve(); } });
      }
      return out;
    };

    /** Verbinden; klappt es nicht, kurz Pause und dann gleich wieder beobachten (nicht erst beim naechsten Takt) */
    const attempt = (c: Candidate) => {
      stopWatch(c.device.id);
      attempting.add(c.device.id);
      void c.go().catch(() => {}).finally(() => {
        attempting.delete(c.device.id);
        if (cancelled) return;
        if (!c.free()) return endSearch(c.device.id);
        cooldown.set(c.device.id, Date.now() + RETRY_COOLDOWN_MS);
        setTimeout(() => void tick(false), RETRY_COOLDOWN_MS + 50);
      });
    };

    /** Ein Geraet beobachten; beim ersten Signal verbinden */
    const arm = (c: Candidate) => {
      const id = c.device.id, ac = new AbortController();
      watches.set(id, { ac, role: c.role, name: c.name, c });
      const onAdv = () => {
        if (ac.signal.aborted) return;
        advertised.add(id);
        if (c.free() && !manualOff.has(id)) attempt(c); else stopWatch(id);
      };
      c.device.addEventListener("advertisementreceived", onAdv);
      ac.signal.addEventListener("abort", () => c.device.removeEventListener("advertisementreceived", onAdv));
      c.device.watchAdvertisements({ signal: ac.signal }).catch(() => {
        // Beobachten geht nicht (z. B. Bluetooth aus) → direkt versuchen
        if (ac.signal.aborted) return;
        if (c.free() && !manualOff.has(id)) attempt(c); else stopWatch(id);
      });
    };

    /** Eingeschlafene Suche beleben: erst alle abbrechen (die Suche ist im Browser geteilt), dann alle neu starten */
    let renewedAt = Date.now();
    const renew = () => {
      if (cancelled || !watches.size || Date.now() - renewedAt < 1000) return;
      renewedAt = Date.now();
      const all = [...watches.values()];
      for (const w of all) w.ac.abort();
      for (const w of all) arm(w.c);
    };
    const onVisible = () => { if (document.visibilityState === "visible") renew(); };

    const tick = async (first: boolean) => {
      const list = await candidates();
      if (cancelled) return;
      for (const c of list) {
        const id = c.device.id;
        if (attempting.has(id)) continue;
        if (!c.free() || manualOff.has(id)) { endSearch(id); continue; }
        if (watches.has(id) || (cooldown.get(id) ?? 0) > Date.now()) continue;
        if (typeof c.device.watchAdvertisements !== "function") { if (first) attempt(c); continue; } // ohne Beobachten: einmal direkt
        // auf Werbepakete warten: ist das Geraet an, kommt das erste nach ~1 s → sofort verbinden (kein Blindversuch, kein Flackern)
        arm(c);
        if (!searching.has(id)) { searching.set(id, { role: c.role, name: c.name, since: Date.now() }); publish(); }
        if (first) {
          // Rueckfall: kam beim Start nichts an, einmal direkt verbinden
          setTimeout(() => { if (!cancelled && watches.has(id) && !advertised.has(id) && c.free() && !manualOff.has(id)) attempt(c); }, START_FALLBACK_MS);
        }
      }
    };
    void tick(true);
    const iv = setInterval(() => void tick(false), AUTO_CONNECT_INTERVAL_MS);
    const rn = setInterval(renew, WATCH_RENEW_MS);
    window.addEventListener("focus", renew);
    document.addEventListener("visibilitychange", onVisible);
    return () => { cancelled = true; clearInterval(iv); clearInterval(rn); window.removeEventListener("focus", renew); document.removeEventListener("visibilitychange", onVisible); for (const id of [...watches.keys()]) stopWatch(id); };
  }, [manager]);
  return waiting;
}

type Section = "trainer" | "controller" | "heartRate";
/**
 * on = verbunden (blau) · seek = sucht oder verbindet (blau blinkend) · stale = verbunden, aber keine Daten (orange blinkend) · off = orange.
 * Die Namen sind CSS-Klassen: nicht „search“ verwenden, das ist der Stil der Suchfelder.
 */
type Status = "on" | "seek" | "stale" | "off";
const STATUS_TEXT: Record<Status, string> = { on: "verbunden", seek: "sucht", stale: "keine Daten", off: "nicht verbunden" };
const BUSY = ["connecting", "scanning", "reconnecting"];

/**
 * Verbindungen: dezentes Symbol in der Kopfleiste (neben der Garage) mit drei Statuspunkten
 * (Trainer, Steuerung, HF – blau verbunden, blau blinkend sucht, orange fehlt). Klick oeffnet das Verbindungsmenue.
 */
export function DeviceHub({ manager, devices, bus }: { manager: DeviceManager; devices: DeviceInfo[]; bus?: CommandBus }) {
  const [menu, setMenu] = useState(false);
  const [open, setOpen] = useState<Section | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState(loadControllerMap);
  const waiting = useAutoReconnect(manager);
  const waitingFor = (role: DeviceRole) => waiting.find((w) => w.role === role);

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
    return { stale, st: stale ? "stale" : d?.state === "connected" ? "on" : d && BUSY.includes(d.state) ? "seek" : "off" };
  };
  // Bekanntes Geraet wird gesucht: eine Zeit lang blinken, danach wieder orange (nicht gefunden)
  const seeks = (role: DeviceRole) => waiting.some((w) => w.role === role && now - w.since < SEARCH_SHOW_MS);
  const searching = (s: { st: Status; stale: boolean }, role: DeviceRole) => (s.st === "off" && seeks(role) ? { ...s, st: "seek" as Status } : s);
  const tr = searching(status(trainer, true), "trainer"), hs = searching(status(hr, true), "heartRate");
  const cs: Status = ctrlOn.length ? "on" : ctrls.some((d) => BUSY.includes(d.state)) || seeks("controller") ? "seek" : "off";
  const realCtrlOn = ctrlOn.filter((d) => !d.id.startsWith("sim-"));
  const ctrlText = realCtrlOn.length === 2 ? "links + rechts verbunden"
    : realCtrlOn.length === 1 ? `${realCtrlOn[0]!.name}` : ctrlOn.length ? ctrlOn[0]!.name : ctrls.some((d) => BUSY.includes(d.state)) ? "verbindet…"
    : cs === "seek" ? `sucht ${waitingFor("controller")!.name} – Taste drücken` : "Tastatur";

  const row = (sec: Section, icon: ReactNode, label: string, st: Status, sub: string, value: string | null) => (
    <button className={`dev-pill ${st} ${open === sec ? "open" : ""}`} onClick={() => setOpen(open === sec ? null : sec)}
      aria-expanded={open === sec} aria-label={`${label}: ${STATUS_TEXT[st]}`}>
      <span className="dp-icon">{icon}</span>
      <span className="dp-text"><b>{label}</b><small>{sub}</small></span>
      {value && st === "on" && <span className="dp-val">{value}</span>}
      <span className="dp-chev" aria-hidden>{open === sec ? "▾" : "▸"}</span>
    </button>
  );
  const sub = (d: DeviceInfo | null, s: { st: Status; stale: boolean }, fallback: string, role: DeviceRole, wake: string) =>
    s.stale ? "keine Daten > 3 s" : s.st === "on" ? d!.name : d && BUSY.includes(d.state) ? (d.state === "reconnecting" ? "verbindet neu…" : "verbindet…")
      : s.st === "seek" ? `sucht ${waitingFor(role)!.name} – ${wake}` : waitingFor(role) ? `nicht gefunden – ${wake}` : fallback;
  const searchNames = [...new Set(waiting.map((w) => w.name))];

  const missing = [tr.st !== "on" && "Trainer", hs.st !== "on" && "Herzfrequenz"].filter(Boolean).join(", ");
  return (
    <div className="dev-hub" ref={ref}>
      <button className={`conn-btn ${menu ? "active" : ""}`} onClick={() => setMenu(!menu)} aria-expanded={menu}
        aria-label={`Verbindungen öffnen${missing ? ` – nicht verbunden: ${missing}` : ""}`}
        title={searchNames.length ? `Sucht bekannte Geräte: ${searchNames.join(", ")} – einschalten, dann verbindet RideApp von selbst` : "Verbindungen (Trainer, Steuerung, Herzfrequenz)"}>
        <IconLink />
        <span className="conn-dots" aria-hidden><i className={tr.st} /><i className={cs} /><i className={hs.st} /></span>
      </button>
      {menu && (
        <div className="dev-panel wide conn-menu" role="dialog" aria-label="Verbindungen" data-esc-closes>
          <h4>Verbindungen</h4>
          <RememberHint />
          <div className="conn-list">
            {row("trainer", <IconTrainer />, "Trainer", tr.st, sub(trainer, tr, "Leistung & Widerstand", "trainer", "antreten"), trainer ? `${Math.round(trainer.values.power ?? 0)} W` : null)}
            {open === "trainer" && <RolePanel manager={manager} role="trainer" devices={devices} hint="Smarte Trainer mit FTMS (Wahoo KICKR, Zwift Hub, Tacx NEO, Elite, Saris …), ältere KICKR (Wahoo-Protokoll), ältere Tacx (FE-C) oder Leistungsmesser. Zwift, Wahoo-App und andere Trainingsapps vorher schließen." />}
            {row("controller", <IconGamepad />, "Steuerung", cs, ctrlText, realCtrlOn.length ? `${realCtrlOn.length}/2` : null)}
            {open === "controller" && <ControllerPanel manager={manager} devices={devices} map={map} onMap={(m) => { setMap(m); saveControllerMap(m); }} />}
            {row("heartRate", <IconHeart />, "Herzfrequenz", hs.st, sub(hr, hs, "nicht verbunden", "heartRate", "an der Uhr „HF übertragen“"), hr?.values.heartRate ? `${hr.values.heartRate}` : null)}
            {open === "heartRate" && <RolePanel manager={manager} role="heartRate" devices={devices} hint="Jeder Bluetooth-Pulsmesser: Garmin-Uhr („Herzfrequenz übertragen“ starten), Brustgurte (Garmin HRM, Polar H10, Wahoo TICKR …), Armbänder (Polar Verity, Scosche)." />}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Ohne die Browser-Funktion „WebBluetoothNewPermissionsBackend“ kann Chrome/Edge freigegebene Geraete nicht wiederfinden –
 * dann braucht jedes Verbinden einen Klick. RideApp.exe startet ihr Fenster in einem eigenen Browser-Profil, dort ist die
 * Funktion immer an. Der Hinweis erscheint nur, wenn die Seite woanders offen ist (normaler Browser-Tab, Entwicklung).
 */
const HINT_KEY = "rideapp.btRememberHint.hidden";
const FLAG_URL = "chrome://flags/#enable-web-bluetooth-new-permissions-backend";
function RememberHint() {
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(HINT_KEY) === "1"; } catch { return false; } });
  const [msg, setMsg] = useState("");
  if (hidden || !isWebBluetoothAvailable() || canRememberDevices()) return null;
  return (
    <div className="notice warn small bt-hint" role="note">
      <b>Bekannte Geräte automatisch verbinden</b>
      {isDesktop() ? (
        <span>In diesem Fenster kann RideApp deine Geräte nicht von selbst wiederfinden. Das geht nur im eigenen RideApp-Fenster.</span>
      ) : (
        <span>In Chrome <code>{FLAG_URL}</code> auf <b>Enabled</b> stellen, Browser neu starten und jedes Gerät einmal neu verbinden.</span>
      )}
      <div className="row-btns">
        {isDesktop()
          ? <button className="btn sm" onClick={() => { desktopApi.windowOpen().then(() => setMsg("RideApp-Fenster geöffnet – dieses hier kannst du schließen.")).catch((e: Error) => setMsg(e.message)); }}>RideApp-Fenster öffnen</button>
          : <button className="btn sm" onClick={() => { void navigator.clipboard?.writeText(FLAG_URL).then(() => setMsg("Kopiert ✓")).catch(() => {}); }}>Adresse kopieren</button>}
        <button className="btn sm ghost" onClick={() => { try { localStorage.setItem(HINT_KEY, "1"); } catch { /* egal */ } setHidden(true); }}>Ausblenden</button>
      </div>
      {msg && <span role="status">{msg}</span>}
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

  const search = () => { manualOff.clear(); void getOrCreate(manager, role).connect(); }; // aus dem Klick: Browser-Dialog
  const reconnect = (dev: BluetoothDevice) => { userConnect(dev.id); void getOrCreate(manager, role).connect(dev); };

  return (
    <div className="dev-section" role="region" aria-label={role === "trainer" ? "Trainer verbinden" : "Herzfrequenz verbinden"}>
      {real && real.state !== "disconnected" && (
        <div className={`dev-row ${real.state === "connected" ? "on" : ""}`}>
          <span className={`dot ${real.state}`} />
          <div><b>{real.name}</b><small>{stateText(real)}{real.protocol && real.state === "connected" ? ` · ${real.protocol}` : ""}{real.error ? ` – ${real.error}` : ""}</small></div>
          {real.state === "connected" && <button className="btn sm" onClick={() => void userDisconnect(manager.get(real.id))}>Trennen</button>}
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
                ? <button className="btn sm" onClick={() => void userDisconnect(c)}>Trennen</button>
                : <button className="btn sm primary" disabled={!!busy} onClick={() => { manualOff.clear(); void connectController(manager, s.id); }}>{s.title} verbinden</button>)}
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
                {p ? <button className="btn sm primary" onClick={() => { userConnect(p.device.id); void connectController(manager, slot, p.device); }}>Verbinden</button>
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
