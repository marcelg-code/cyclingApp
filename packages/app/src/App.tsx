import { useEffect, useMemo, useState } from "react";
import {
  DeviceManager, FtmsTrainer, HeartRateSensor, SimHeartRate, SimTrainer,
  isErgTrainer, isGarmin, type DeviceInfo,
} from "@rideapp/devices";

const ERG_STEP = 10;

const stateLabel: Record<DeviceInfo["state"], string> = {
  disconnected: "Getrennt", scanning: "Suche…", connecting: "Verbinde…",
  connected: "Verbunden", reconnecting: "Verbinde neu…", error: "Fehler",
};

const valueLabel: Record<string, string> = {
  power: "Watt", cadence: "Trittfrequenz", speed: "km/h", heartRate: "HF", targetPower: "Ziel (W)",
};

export function App() {
  const manager = useMemo(() => {
    const m = new DeviceManager();
    m.add(new SimTrainer());
    m.add(new SimHeartRate());
    return m;
  }, []);
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  useEffect(() => manager.subscribe(setDevices), [manager]);

  // Aktiver Trainer: echter FTMS-Trainer hat Vorrang vor dem Simulator
  const activeTrainerId = useMemo(() => {
    const t = devices.filter((d) => d.roles.includes("trainer") && d.state === "connected");
    return (t.find((d) => d.id !== "sim-trainer") ?? t[0])?.id;
  }, [devices]);

  const changeTarget = async (delta: number) => {
    const t = activeTrainerId ? manager.get(activeTrainerId) : undefined;
    if (isErgTrainer(t)) await t.setTargetPower(Math.max(0, t.targetPower + delta));
  };

  // Tastatur: Pfeil hoch/runter = +/- 10 W
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowUp") { e.preventDefault(); void changeTarget(ERG_STEP); }
      if (e.key === "ArrowDown") { e.preventDefault(); void changeTarget(-ERG_STEP); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const addRealHr = async () => {
    const hr = new HeartRateSensor();
    manager.add(hr);
    await hr.connect(); // innerhalb Klick-Handler -> Nutzergeste
  };

  const addRealTrainer = async () => {
    const t = new FtmsTrainer();
    manager.add(t);
    await t.connect();
  };

  return (
    <main style={{ fontFamily: "system-ui", maxWidth: 640, margin: "2rem auto" }}>
      <h1>Geräte</h1>
      {devices.map((d) => (
        <section key={d.id} style={{ border: "1px solid #8884", borderRadius: 8, padding: 12, marginBottom: 8 }}>
          <strong>{d.name}</strong> {isGarmin(d.name) && "⌚ Garmin"} – {stateLabel[d.state]}
          <div>
            {Object.entries(d.values).map(([k, v]) => `${valueLabel[k] ?? k}: ${v}`).join(" · ") || "–"}
          </div>
          {d.error && <div style={{ color: "crimson" }}>{d.error}</div>}
          <button onClick={() => manager.get(d.id)?.[d.state === "connected" ? "disconnect" : "connect"]()}>
            {d.state === "connected" ? "Trennen" : "Verbinden"}
          </button>
          {d.id === activeTrainerId && isErgTrainer(manager.get(d.id)) && (
            <span style={{ marginLeft: 12 }}>
              <button onClick={() => changeTarget(-ERG_STEP)}>− {ERG_STEP} W</button>{" "}
              <button onClick={() => changeTarget(ERG_STEP)}>+ {ERG_STEP} W</button>
              <small style={{ marginLeft: 8 }}>oder Pfeiltasten ↑ ↓</small>
            </span>
          )}
        </section>
      ))}
      <button onClick={addRealTrainer}>KICKR suchen (FTMS)</button>{" "}
      <button onClick={addRealHr}>Garmin-Uhr / HF-Sensor suchen</button>
    </main>
  );
}
