import { useEffect, useMemo, useState } from "react";
import { DeviceManager, HeartRateSensor, SimHeartRate, SimTrainer, isGarmin, type DeviceInfo } from "@rideapp/devices";

const stateLabel: Record<DeviceInfo["state"], string> = {
  disconnected: "Getrennt", scanning: "Suche…", connecting: "Verbinde…",
  connected: "Verbunden", reconnecting: "Verbinde neu…", error: "Fehler",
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

  const addRealHr = async () => {
    const hr = new HeartRateSensor();
    manager.add(hr);
    await hr.connect(); // innerhalb Klick-Handler -> Nutzergeste
  };

  return (
    <main style={{ fontFamily: "system-ui", maxWidth: 640, margin: "2rem auto" }}>
      <h1>Geräte</h1>
      {devices.map((d) => (
        <section key={d.id} style={{ border: "1px solid #8884", borderRadius: 8, padding: 12, marginBottom: 8 }}>
          <strong>{d.name}</strong> {isGarmin(d.name) && "⌚ Garmin"} – {stateLabel[d.state]}
          <div>{Object.entries(d.values).map(([k, v]) => `${k}: ${v}`).join(" · ") || "–"}</div>
          {d.error && <div style={{ color: "crimson" }}>{d.error}</div>}
          <button onClick={() => manager.get(d.id)?.[d.state === "connected" ? "disconnect" : "connect"]()}>
            {d.state === "connected" ? "Trennen" : "Verbinden"}
          </button>
        </section>
      ))}
      <button onClick={addRealHr}>Garmin-Uhr / HF-Sensor suchen</button>
    </main>
  );
}
