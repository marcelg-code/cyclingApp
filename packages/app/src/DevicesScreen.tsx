import { FtmsTrainer, HeartRateSensor, isGarmin, type DeviceInfo, type DeviceManager } from "@rideapp/devices";

const stateLabel: Record<DeviceInfo["state"], string> = {
  disconnected: "Getrennt", scanning: "Suche…", connecting: "Verbinde…",
  connected: "Verbunden", reconnecting: "Verbinde neu…", error: "Fehler",
};
const valueLabel: Record<string, string> = { power: "Watt", cadence: "U/min", speed: "km/h", heartRate: "bpm", targetPower: "Ziel (W)" };
const roleLabel: Record<string, string> = { trainer: "Trainer", heartRate: "Herzfrequenz", controller: "Controller", power: "Leistung", cadence: "Trittfrequenz" };

export function DevicesScreen({ manager, devices }: { manager: DeviceManager; devices: DeviceInfo[] }) {
  const connected = (role: string) => devices.some((d) => d.roles.includes(role as never) && d.state === "connected");

  const addTrainer = async () => { const t = new FtmsTrainer(); manager.add(t); await t.connect(); };
  const addHr = async () => { const h = new HeartRateSensor(); manager.add(h); await h.connect(); };

  return (
    <div className="devices">
      <section className="panel check">
        <Check ok={connected("trainer")} text="Trainer verbunden (nötig zum Fahren)" />
        <Check ok={connected("heartRate")} text="Herzfrequenz verbunden (optional)" />
        <Check ok={false} text="Zwift Controller (folgt)" muted />
      </section>

      <div className="grid">
        {devices.map((d) => (
          <article key={d.id} className={`panel device ${d.state}`}>
            <header>
              <span className={`dot ${d.state}`} />
              <strong>{d.name}</strong>
              {isGarmin(d.name) && <span className="chip">Garmin</span>}
            </header>
            <div className="muted">{d.roles.map((r) => roleLabel[r] ?? r).join(", ")} · {stateLabel[d.state]}</div>
            <div className="values">
              {Object.entries(d.values).map(([k, v]) => (
                <div key={k}><b>{v}</b><span>{valueLabel[k] ?? k}</span></div>
              ))}
            </div>
            {d.error && <div className="error">{d.error}</div>}
            <button className="btn" onClick={() => manager.get(d.id)?.[d.state === "connected" ? "disconnect" : "connect"]()}>
              {d.state === "connected" ? "Trennen" : "Verbinden"}
            </button>
          </article>
        ))}
      </div>

      <div className="actions">
        <button className="btn primary" onClick={addTrainer}>KICKR suchen</button>
        <button className="btn primary" onClick={addHr}>Garmin-Uhr oder HF-Sensor suchen</button>
      </div>
      <p className="muted">Garmin-Uhr: HF-Übertragung (Broadcast) an der Uhr aktivieren. Schließe Zwift und die Wahoo-App, bevor du den KICKR koppelst.</p>
    </div>
  );
}

const Check = ({ ok, text, muted }: { ok: boolean; text: string; muted?: boolean }) => (
  <div className={`check-item ${ok ? "ok" : ""} ${muted ? "muted" : ""}`}><span>{ok ? "✓" : "○"}</span>{text}</div>
);
