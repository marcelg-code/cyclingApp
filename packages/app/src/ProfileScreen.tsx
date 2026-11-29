import { currentFtp, powerZoneRanges, wattsPerKg, type UserProfile } from "@rideapp/core";
import { ZONE_COLORS, ZONE_NAMES } from "./theme";
import { withFtp } from "./profileStore";

export function ProfileScreen({ profile, onChange }: { profile: UserProfile; onChange: (p: UserProfile) => void }) {
  const ftp = currentFtp(profile);
  const num = (v: string) => (v === "" ? 0 : Number(v));
  return (
    <div className="profile">
      <section className="panel form">
        <label>Name<input value={profile.name} onChange={(e) => onChange({ ...profile, name: e.target.value })} /></label>
        <label>Gewicht (kg)<input type="number" min={30} max={200} value={profile.weightKg} onChange={(e) => onChange({ ...profile, weightKg: num(e.target.value) })} /></label>
        <label>Rad (kg)<input type="number" min={5} max={30} value={profile.bikeWeightKg} onChange={(e) => onChange({ ...profile, bikeWeightKg: num(e.target.value) })} /></label>
        <label>FTP (W)<input type="number" min={50} max={600} value={ftp} onChange={(e) => onChange(withFtp(profile, num(e.target.value)))} /></label>
        <label>Max. Herzfrequenz<input type="number" min={120} max={230} value={profile.maxHr ?? ""} placeholder="190" onChange={(e) => onChange({ ...profile, maxHr: e.target.value ? num(e.target.value) : undefined })} /></label>
        <div className="big-wkg"><b>{wattsPerKg(ftp, profile.weightKg).toFixed(2)}</b> W/kg bei FTP</div>
      </section>
      <section className="panel">
        <h2>Leistungszonen</h2>
        {powerZoneRanges(ftp).map((z) => (
          <div key={z.zone} className="zone-row">
            <span className="swatch" style={{ background: ZONE_COLORS[z.zone] }} />
            <span>Z{z.zone} {ZONE_NAMES[z.zone]}</span>
            <span className="muted">{z.to === null ? `ab ${z.from} W` : `${z.from} – ${z.to} W`}</span>
          </div>
        ))}
      </section>
    </div>
  );
}
