import { useMemo } from "react";
import {
  FUN_UNITS, LEVEL_TITLES, LIFETIME_MILESTONES, bmi, levelTitle, currentFtp, dropsForLevel, effectiveMaxHr, funUnit, inFunUnit,
  levelFor, nextMilestone, powerZoneRanges, totals, wattsPerKg, type RideRecord, type UserProfile,
} from "@rideapp/core";
import { HR_COLORS, HR_ZONE_NAMES, ZONE_COLORS, ZONE_NAMES, fmtNum } from "./theme";
import { withFtp } from "./profileStore";
import { DemoDataControls } from "./diary/DemoDataControls";
import { BestsSection } from "./profile/BestsSection";
import { ConnectionsSection } from "./profile/ConnectionsSection";

const EMOJIS = ["🚴", "🚵", "🦊", "🐻", "🐺", "🦅", "🐢", "🐇", "⚡", "🔥", "🏔️", "🥨"];
const COLORS = ["#3da5ff", "#33d17a", "#f6d32d", "#ff8519", "#e5304a", "#c45bff", "#8d99b3"];

interface Props { profile: UserProfile; rides: RideRecord[]; onChange: (p: UserProfile) => void; onOpenRide: (id: string) => void; stravaNotice?: string | null }

export function ProfileScreen({ profile, rides, onChange, onOpenRide, stravaNotice }: Props) {
  const ftp = currentFtp(profile);
  const t = useMemo(() => totals(rides), [rides]);
  const lvl = levelFor(t.drops);
  const u1 = funUnit(profile.funUnit ?? "brezn"), u2 = funUnit(profile.funUnit2 ?? "phone");
  const goal = nextMilestone(t.distanceKm, LIFETIME_MILESTONES);
  const maxHr = effectiveMaxHr(profile);
  const b = bmi(profile);

  const num = (v: string) => (v === "" ? 0 : Number(v));
  const optNum = (v: string) => (v === "" ? undefined : Number(v));
  const set = (patch: Partial<UserProfile>) => onChange({ ...profile, ...patch });
  const avatar = profile.avatar ?? { emoji: "🚴", color: "#3da5ff" };
  const ftpHist = [...profile.ftpHistory].sort((a, c) => c.date.localeCompare(a.date));

  return (
    <div className="profile2">
      <section className="panel profile-card" style={{ ["--accent" as string]: avatar.color }}>
        <div className="pc-id">
          <span className="avatar" style={{ background: avatar.color }}>{avatar.emoji || profile.name.slice(0, 1)}</span>
          <div>
            <h2>{profile.name || "Fahrer"}</h2>
            <div className="muted">{[profile.homeTown, profile.birthYear ? `${new Date().getFullYear() - profile.birthYear} Jahre` : null, `${fmtNum(wattsPerKg(ftp, profile.weightKg), 2)} W/kg FTP`].filter(Boolean).join(" · ")}</div>
            {profile.bio && <p className="bio">{profile.bio}</p>}
          </div>
          <div className="pc-level">
            <div className="level-badge"><span>Level</span><b>{lvl.level}</b></div>
            <div>
              <strong>{lvl.title}</strong>
              <div className="lvlbar wide"><i style={{ width: `${lvl.progress * 100}%` }} /></div>
              <div className="muted small">💧 {fmtNum(t.drops)} Schweißtropfen · noch {fmtNum(lvl.toNext)} bis Level {lvl.level + 1}</div>
            </div>
          </div>
        </div>
        <div className="pc-stats">
          <Stat value={fmtNum(t.distanceKm)} unit="km" label="gefahren" />
          <Stat value={fmtNum(Math.floor(t.durationSec / 3600))} unit="h" label={`im Sattel · ${t.rides} Fahrten`} />
          <Stat value={fmtNum(t.kwh, 1)} unit="kWh" label="Gesamtleistung" />
          <Stat value={`${u1.icon} ${fmtNum(inFunUnit(u1, t.workKj))}`} label={`${u1.plural} verbrannt`} title={u1.hint} />
          <Stat value={`${u2.icon} ${fmtNum(inFunUnit(u2, t.workKj))}`} label={`${u2.plural} erstrampelt`} title={u2.hint} />
        </div>
        <div className="pc-goal">
          <span>Nächstes Ziel: <strong>{goal.name}</strong> ({fmtNum(goal.atKm)} km)</span>
          <div className="scene-progress wide"><i style={{ width: `${Math.min(1, goal.progress) * 100}%`, background: avatar.color }} /></div>
          <span className="muted">noch {fmtNum(goal.remainingM / 1000)} km</span>
        </div>
      </section>

      {stravaNotice && <ConnectionsSection notice={stravaNotice} />}
      <BestsSection rides={rides} ftp={ftp} onOpenRide={onOpenRide} onAdoptFtp={(w) => onChange(withFtp(profile, w))} />

      <div className="profile-grid">
        <section className="panel form">
          <h3>Persönlich</h3>
          <label>Name<input value={profile.name} onChange={(e) => set({ name: e.target.value })} /></label>
          <div className="field">
            <span>Avatar</span>
            <div className="picker">
              {EMOJIS.map((e) => <button key={e} className={avatar.emoji === e ? "on" : ""} onClick={() => set({ avatar: { ...avatar, emoji: e } })} aria-label={`Avatar ${e}`}>{e}</button>)}
            </div>
            <div className="picker">
              {COLORS.map((c) => <button key={c} className={`swatch-btn ${avatar.color === c ? "on" : ""}`} style={{ background: c }} onClick={() => set({ avatar: { ...avatar, color: c } })} aria-label={`Farbe ${c}`} />)}
              <input type="color" value={avatar.color} onChange={(e) => set({ avatar: { ...avatar, color: e.target.value } })} aria-label="Eigene Farbe" />
            </div>
          </div>
          <label>Heimatort<input value={profile.homeTown ?? ""} onChange={(e) => set({ homeTown: e.target.value || undefined })} placeholder="z.B. Karlsruhe" /></label>
          <label>Über mich<textarea rows={2} value={profile.bio ?? ""} onChange={(e) => set({ bio: e.target.value || undefined })} placeholder="Ziele, Lieblingsrunde, …" /></label>
          <label>Geburtsjahr<input type="number" min={1920} max={2020} value={profile.birthYear ?? ""} onChange={(e) => set({ birthYear: optNum(e.target.value) })} /></label>
        </section>

        <section className="panel form">
          <h3>Körper & Rad</h3>
          <div className="row2">
            <label>Gewicht (kg)<input type="number" min={30} max={200} step={0.1} value={profile.weightKg} onChange={(e) => set({ weightKg: num(e.target.value) })} /></label>
            <label>Größe (cm)<input type="number" min={120} max={220} value={profile.heightCm ?? ""} onChange={(e) => set({ heightCm: optNum(e.target.value) })} /></label>
          </div>
          <div className="row2">
            <label>Rad (kg)<input type="number" min={5} max={30} step={0.1} value={profile.bikeWeightKg} onChange={(e) => set({ bikeWeightKg: num(e.target.value) })} /></label>
            <div className="field"><span>BMI</span><b className="ro">{b ? fmtNum(b, 1) : "–"}</b></div>
          </div>
          <h3>Leistung & Herz</h3>
          <div className="row2">
            <label>FTP (W)<input type="number" min={50} max={600} value={ftp} onChange={(e) => onChange(withFtp(profile, num(e.target.value)))} /></label>
            <div className="field"><span>W/kg bei FTP</span><b className="ro big">{fmtNum(wattsPerKg(ftp, profile.weightKg), 2)}</b></div>
          </div>
          <div className="row2">
            <label>Max. Herzfrequenz<input type="number" min={120} max={230} value={profile.maxHr ?? ""} placeholder={`${maxHr} (geschätzt)`} onChange={(e) => set({ maxHr: optNum(e.target.value) })} /></label>
            <label>Ruhepuls<input type="number" min={30} max={100} value={profile.restHr ?? ""} onChange={(e) => set({ restHr: optNum(e.target.value) })} /></label>
          </div>
          {ftpHist.length > 1 && (
            <details>
              <summary className="muted">FTP-Verlauf ({ftpHist.length} Einträge)</summary>
              <ul className="ftp-hist">{ftpHist.map((e) => <li key={e.date}><span>{new Date(e.date).toLocaleDateString("de-DE")}</span><b>{e.watts} W</b></li>)}</ul>
            </details>
          )}
        </section>

        <section className="panel form">
          <h3>Energie & Spaß-Einheiten</h3>
          <label>Anzeige im Fahrmodus
            <select value={profile.rideEnergyUnit ?? "kcal"} onChange={(e) => set({ rideEnergyUnit: e.target.value })}>
              {FUN_UNITS.map((u) => <option key={u.id} value={u.id}>{u.id === "kcal" ? "🔥 Kalorien (kcal)" : `${u.icon} ${u.plural}`}</option>)}
            </select>
          </label>
          <label>Profil: Haupteinheit
            <select value={u1.id} onChange={(e) => set({ funUnit: e.target.value })}>
              {FUN_UNITS.map((u) => <option key={u.id} value={u.id}>{u.icon} {u.plural} ({u.hint})</option>)}
            </select>
          </label>
          <label>Profil: zweite Einheit
            <select value={u2.id} onChange={(e) => set({ funUnit2: e.target.value })}>
              {FUN_UNITS.map((u) => <option key={u.id} value={u.id}>{u.icon} {u.plural} ({u.hint})</option>)}
            </select>
          </label>
          <p className="muted small">Mechanische Arbeit in kJ entspricht grob den verbrannten kcal (Wirkungsgrad ~24 %).</p>

          <h3>Level-System</h3>
          <p className="muted small">Schweißtropfen pro Fahrt: 1 je 20 kJ · 1 je 3 min · 1 je 2 TSS · +1 je Minute in Z4 oder höher.
            Am Anfang bringt jede mittlere 1-h-Fahrt ein Level, später wird es Schritt für Schritt anspruchsvoller. {LEVEL_TITLES.length} Titel.</p>
          <ol className="levels">
            {Array.from({ length: 9 }, (_, k) => Math.max(1, lvl.level - 2) + k).map((n) => (
              <li key={n} className={n === lvl.level ? "now" : n < lvl.level ? "done" : ""}>
                <b>{n}</b><span>{levelTitle(n)}</span><span className="muted">ab 💧 {fmtNum(dropsForLevel(n))}</span>
              </li>
            ))}
          </ol>
          <details>
            <summary className="small muted">Alle {LEVEL_TITLES.length} Level anzeigen</summary>
            <ol className="levels all">
              {LEVEL_TITLES.map((title, i) => (
                <li key={i} className={i + 1 === lvl.level ? "now" : i + 1 < lvl.level ? "done" : ""}><b>{i + 1}</b><span>{title}</span><span className="muted">💧 {fmtNum(dropsForLevel(i + 1))}</span></li>
              ))}
            </ol>
          </details>
        </section>
      </div>

      {!stravaNotice && <ConnectionsSection />}

      <div className="profile-grid two">
        <section className="panel">
          <h3>Leistungszonen (FTP {ftp} W)</h3>
          {powerZoneRanges(ftp).map((z) => (
            <div key={z.zone} className="zone-row">
              <span className="zchip" style={{ ["--zone" as string]: ZONE_COLORS[z.zone] }}>Z{z.zone}</span>
              <span>{ZONE_NAMES[z.zone]}</span>
              <span className="muted">{z.to === null ? `ab ${z.from} W` : `${z.from} – ${z.to} W`}</span>
              <span className="muted">{z.to === null ? `ab ${fmtNum(z.from / profile.weightKg, 1)}` : `${fmtNum(z.from / profile.weightKg, 1)}–${fmtNum(z.to / profile.weightKg, 1)}`} W/kg</span>
            </div>
          ))}
        </section>
        <section className="panel">
          <h3>Herzfrequenz-Zonen (max. {maxHr}{profile.maxHr ? "" : ", geschätzt"})</h3>
          {[0.6, 0.7, 0.8, 0.9, 1].map((hi, i) => {
            const lo = i === 0 ? 0 : [0.6, 0.7, 0.8, 0.9][i - 1]!;
            return (
              <div key={i} className="zone-row">
                <span className="zchip" style={{ ["--zone" as string]: HR_COLORS[i] }}>Z{i + 1}</span>
                <span>{HR_ZONE_NAMES[i]}</span>
                <span className="muted">{i === 0 ? `bis ${Math.round(hi * maxHr)}` : i === 4 ? `ab ${Math.round(lo * maxHr) + 1}` : `${Math.round(lo * maxHr) + 1} – ${Math.round(hi * maxHr)}`} bpm</span>
                <span />
              </div>
            );
          })}
          <h3 style={{ marginTop: 18 }}>Daten</h3>
          <p className="muted small">{rides.length} Fahrten gespeichert (lokal im Browser). Nutzer-ID: <code>{profile.id.slice(0, 8)}</code></p>
          <DemoDataControls profile={profile} rides={rides} />
        </section>
      </div>
    </div>
  );
}

const Stat = ({ value, unit, label, title }: { value: string; unit?: string; label: string; title?: string }) => (
  <div className="pc-stat" title={title}><b>{value}{unit && <span className="unit">{unit}</span>}</b><span>{label}</span></div>
);
