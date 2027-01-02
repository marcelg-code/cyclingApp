import { useEffect, useMemo, useState, useLayoutEffect, useRef } from "react";
import {
  withFtp, CARB_SOURCES, DEFAULT_FUEL_PREFS, FUN_UNITS, LEVEL_TITLES, LIFETIME_MILESTONES, activeBike, ageOf, bmi, levelTitle, currentFtp, dropsForLevel, effectiveMaxHr, funUnit,
  MOUNTAINS, PLAN_BONUS, inFunUnit, inMountains, levelFor, mountain, nextAscent, nextMilestone, powerZoneRanges, shownAvatar, totals, wattsPerKg, type FuelPrefs, type RideRecord, type UserProfile,
} from "@rideapp/core";
import { HR_COLORS, HR_ZONE_NAMES, ZONE_COLORS, ZONE_NAMES, fmtNum, fmtTimes } from "./theme";
import { UpdateSection } from "./update/UpdateSection";
import { BackupSection } from "./profile/BackupSection";
import { BestsSection } from "./profile/BestsSection";
import { ConnectionsSection } from "./profile/ConnectionsSection";
import { CommunitySection, WeeklyGoalSection } from "./profile/CommunitySection";
import { AchievementsSection, WeeklyProgress } from "./profile/AchievementsSection";
import { Segmented } from "./components/ui";
import { AvatarView } from "./components/Avatar";
import { AvatarBuilder } from "./profile/AvatarBuilder";
import { useAvatarProgress } from "./profile/useAvatarProgress";
import { InfoLink } from "./knowledge/InfoLink";

/** record = was du geleistet hast · rider = wer du bist (Koerper, Leistung, Zonen, Ziel) · settings = wie die App arbeitet */
export type ProfileSection = "record" | "rider" | "settings";
type Section = ProfileSection;

interface Props {
  profile: UserProfile;
  rides: RideRecord[];
  onChange: (p: UserProfile) => void;
  onOpenRide: (id: string) => void;
  onOpenGarage?: () => void;
  onOpenWardrobe?: () => void;
  stravaNotice?: string | null;
  wahooNotice?: string | null;
  /** Einstellungen direkt oeffnen (z. B. aus der Community) */
  initialSection?: ProfileSection;
  /** Bereich der Einstellungen, zu dem gleich gesprungen wird (z. B. "set-community") */
  focus?: string;
  onOpenCommunity?: () => void;
  /** Tagebuch mit geoeffnetem Import-Dialog (intervals.icu, Zwift-Ordner) */
  onOpenImport?: () => void;
}

export function ProfileScreen({ profile, rides, onChange, onOpenRide, onOpenGarage, onOpenWardrobe, stravaNotice, wahooNotice, initialSection, focus, onOpenCommunity, onOpenImport }: Props) {
  const [section, setSection] = useState<Section>(stravaNotice || wahooNotice ? "settings" : initialSection ?? "record");
  const ftp = currentFtp(profile);
  const t = useMemo(() => totals(rides), [rides]);
  const lvl = levelFor(t.drops);
  const age = ageOf(profile);
  const avatar = profile.avatar ?? { emoji: "🚴", color: "#3da5ff" };
  const bike = activeBike(profile);
  const progress = useAvatarProgress(rides);

  return (
    <div className="profile2">
      {/* Fahrprofil: wer faehrt hier? */}
      <section className="panel profile-card" style={{ ["--accent" as string]: avatar.color }}>
        <div className="pc-id">
          <AvatarView avatar={shownAvatar(avatar, progress)} name={profile.name} size={72} />
          <div>
            <h2>{profile.name || "Fahrer"}</h2>
            <div className="pc-facts">
              {age !== null && <span><b>{age}</b> Jahre</span>}
              <span><b>{fmtNum(profile.weightKg, 1)}</b> kg</span>
              {profile.heightCm && <span><b>{profile.heightCm}</b> cm</span>}
              <span><b>{ftp}</b> W FTP</span>
              <span><b>{fmtNum(wattsPerKg(ftp, profile.weightKg), 2)}</b> W/kg</span>
              {profile.homeTown && <span>📍 {profile.homeTown}</span>}
              <button className="link-btn" onClick={onOpenGarage}>🚲 {bike.name}</button>
            </div>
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
      </section>

      <div className="toolbar">
        <Segmented label="Profilbereich" value={section} onChange={setSection}
          options={[{ id: "record", label: "🏆 Track Record" }, { id: "rider", label: "🧍 Fahrerprofil" }, { id: "settings", label: "⚙ Einstellungen" }]} />
      </div>

      {section === "record" && <TrackRecord profile={profile} rides={rides} onOpenRide={onOpenRide} onChange={onChange} />}
      {section === "rider" && <RiderProfile profile={profile} rides={rides} onChange={onChange} onOpenGarage={onOpenGarage} onOpenWardrobe={onOpenWardrobe} />}
      {section === "settings" && <Settings focus={focus} profile={profile} rides={rides} onChange={onChange} stravaNotice={stravaNotice} wahooNotice={wahooNotice} onOpenCommunity={onOpenCommunity} onOpenImport={onOpenImport} />}
    </div>
  );
}

/** Track Record: was du bisher geleistet hast. */
type Range = "all" | "30" | "7";
const RANGES: { id: Range; label: string }[] = [{ id: "all", label: "Gesamt" }, { id: "30", label: "Letzte 30 Tage" }, { id: "7", label: "Letzte 7 Tage" }];

function TrackRecord({ profile, rides, onOpenRide, onChange }: { profile: UserProfile; rides: RideRecord[]; onOpenRide: (id: string) => void; onChange: (p: UserProfile) => void }) {
  const ftp = currentFtp(profile);
  const [range, setRange] = useState<Range>("all");
  const inRange = useMemo(() => (range === "all" ? rides : rides.filter((r) => r.startedAt >= Date.now() - Number(range) * 86_400_000)), [rides, range]);
  const t = useMemo(() => totals(inRange), [inRange]);
  const all = useMemo(() => totals(rides), [rides]);
  const lvl = levelFor(all.drops);
  const u1 = funUnit(profile.funUnit ?? "brezn"), u2 = funUnit(profile.funUnit2 ?? "phone");
  const mtn = mountain(profile.mountain);
  const asc = nextAscent(t.gainM, mtn);
  const goal = nextMilestone(all.distanceKm, LIFETIME_MILESTONES);
  const avatar = profile.avatar ?? { emoji: "🚴", color: "#3da5ff" };
  return (
    <div className="profile2">
      <section className="panel profile-card record" style={{ ["--accent" as string]: avatar.color }}>
        <div className="toolbar">
          <Segmented label="Zeitraum für den Track Record" value={range} options={RANGES} onChange={setRange} />
          <span className="muted small">{t.rides} Fahrten · 💧 {fmtNum(t.drops)} Schweißtropfen im Zeitraum</span>
        </div>
        <div className="pc-stats">
          <Stat value={fmtNum(t.distanceKm)} unit="km" label="gefahren" />
          <Stat value={t.durationSec >= 36000 ? fmtNum(Math.floor(t.durationSec / 3600)) : fmtNum(t.durationSec / 3600, 1)} unit="h" label={`im Sattel · ${t.rides} Fahrten`} />
          <Stat value={fmtNum(t.gainM)} unit="Hm" label="Höhenmeter" />
          <Stat value={fmtNum(t.kwh, 1)} unit="kWh" label="Gesamtleistung" />
          <Stat value={`${u1.icon} ${fmtNum(inFunUnit(u1, t.workKj))}`} label={`${u1.plural} verbrannt`} title={u1.hint} />
          <Stat value={`${u2.icon} ${fmtNum(inFunUnit(u2, t.workKj))}`} label={`${u2.plural} erstrampelt`} title={u2.hint} />
          <Stat value={`${mtn.icon} ${fmtTimes(inMountains(t.gainM, mtn))}`} label={`${mtn.name} hochgefahren`}
            title={`${mtn.name} (${fmtNum(mtn.heightM)} m, ${mtn.region}) · noch ${fmtNum(asc.remainingM)} Hm bis zur ${asc.done + 1}. Besteigung`} />
        </div>
        <div className="pc-goal">
          <span>Nächstes Ziel (gesamt): <strong>{goal.name}</strong> ({fmtNum(goal.atKm)} km)</span>
          <div className="scene-progress wide"><i style={{ width: `${Math.min(1, goal.progress) * 100}%`, background: avatar.color }} /></div>
          <span className="muted">noch {fmtNum(goal.remainingM / 1000)} km</span>
        </div>
        <WeeklyProgress profile={profile} rides={rides} />
      </section>

      <BestsSection rides={rides} ftp={ftp} onOpenRide={onOpenRide} onAdoptFtp={(w) => onChange(withFtp(profile, w))} />
      <AchievementsSection onOpenRide={onOpenRide} />

      <section className="panel">
        <h3>Level-System <InfoLink topic="levels" label="Level-System" /></h3>
        <p className="muted small">Schweißtropfen pro Fahrt: 5 je kJ · 100 je 3 min · 50 je TSS-Punkt · +{fmtNum(PLAN_BONUS)} für jede wie geplant gefahrene Plan-Einheit, egal ob locker oder hart.
          Am Anfang bringt jede mittlere 1-h-Fahrt ein Level, später wird es Schritt für Schritt anspruchsvoller. {LEVEL_TITLES.length} Titel.</p>
        <ol className="levels row">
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
  );
}

/** Fahrerprofil: wer du bist – Persoenliches, Koerper & Leistung, Zonen und Wochenziel. Daraus rechnet die App. */
function RiderProfile({ profile, rides, onChange, onOpenGarage, onOpenWardrobe }: { profile: UserProfile; rides: RideRecord[]; onChange: (p: UserProfile) => void; onOpenGarage?: () => void; onOpenWardrobe?: () => void }) {
  const ftp = currentFtp(profile);
  const maxHr = effectiveMaxHr(profile);
  const b = bmi(profile);
  const age = ageOf(profile);
  const year = new Date().getFullYear();
  const num = (v: string) => (v === "" ? 0 : Number(v));
  const optNum = (v: string) => (v === "" ? undefined : Number(v));
  const set = (patch: Partial<UserProfile>) => onChange({ ...profile, ...patch });
  const ftpHist = [...profile.ftpHistory].sort((a, c) => c.date.localeCompare(a.date));
  const bike = activeBike(profile);

  return (
    <div className="profile2">
      <p className="muted small section-intro">Deine Angaben als Fahrer. Daraus berechnet die App Zonen, W/kg, Kalorien, Tempo in der Welt und die Trainingsempfehlungen.</p>
      <div className="profile-grid two">
        <section className="panel form">
          <h3>Persönlich</h3>
          <label>Name<input value={profile.name} onChange={(e) => set({ name: e.target.value })} /></label>
          <AvatarBuilder profile={profile} rides={rides} onChange={onChange} onOpenWardrobe={onOpenWardrobe} />
          <div className="row2">
            <label>Alter (Jahre)<input type="number" min={8} max={100} value={age ?? ""} onChange={(e) => set({ birthYear: e.target.value ? year - Number(e.target.value) : undefined })} /></label>
            <label>Geburtsjahr<input type="number" min={1920} max={year} value={profile.birthYear ?? ""} onChange={(e) => set({ birthYear: optNum(e.target.value) })} /></label>
          </div>
          <p className="muted small">Das Alter schätzt die maximale Herzfrequenz (208 − 0,7 · Alter), solange du keine gemessene einträgst.</p>
          <label>Heimatort<input value={profile.homeTown ?? ""} onChange={(e) => set({ homeTown: e.target.value || undefined })} placeholder="z.B. Karlsruhe" /></label>
          <label>Über mich<textarea rows={2} value={profile.bio ?? ""} onChange={(e) => set({ bio: e.target.value || undefined })} placeholder="Ziele, Lieblingsrunde, …" /></label>
        </section>

        <section className="panel form">
          <h3>Körper & Leistung</h3>
          <div className="row2">
            <label>Gewicht (kg)<input type="number" min={30} max={200} step={0.1} value={profile.weightKg} onChange={(e) => set({ weightKg: num(e.target.value) })} /></label>
            <label>Größe (cm)<input type="number" min={120} max={220} value={profile.heightCm ?? ""} onChange={(e) => set({ heightCm: optNum(e.target.value) })} /></label>
          </div>
          <div className="row2">
            <label><span>FTP (W) <InfoLink topic="ftp" label="FTP" /></span><input type="number" min={50} max={600} value={ftp} onChange={(e) => onChange(withFtp(profile, num(e.target.value)))} /></label>
            <div className="field"><span>W/kg bei FTP <InfoLink topic="wkg" label="W/kg" /></span><b className="ro big">{fmtNum(wattsPerKg(ftp, profile.weightKg), 2)}</b></div>
          </div>
          <div className="row2">
            <label>Max. Herzfrequenz<input type="number" min={120} max={230} value={profile.maxHr ?? ""} placeholder={`${maxHr} (geschätzt)`} onChange={(e) => set({ maxHr: optNum(e.target.value) })} /></label>
            <label>Ruhepuls<input type="number" min={30} max={100} value={profile.restHr ?? ""} onChange={(e) => set({ restHr: optNum(e.target.value) })} /></label>
          </div>
          <div className="field"><span>BMI</span><b className="ro">{b ? fmtNum(b, 1) : "–"}</b></div>
          {ftpHist.length > 1 && (
            <details>
              <summary className="muted">FTP-Verlauf ({ftpHist.length} Einträge)</summary>
              <ul className="ftp-hist">{ftpHist.map((e) => <li key={e.date}><span>{new Date(e.date).toLocaleDateString("de-DE")}</span><b>{e.watts} W</b></li>)}</ul>
            </details>
          )}
          <div className="garage-hint">
            <span>🚲 Aktives Rad: <b>{bike.name}</b> ({fmtNum(bike.weightKg, 1)} kg)</span>
            {onOpenGarage && <button className="btn sm" onClick={onOpenGarage}>Zur Garage</button>}
          </div>
        </section>
      </div>

      <div className="profile-grid two">
        <section className="panel">
          <h3>Leistungszonen (FTP {ftp} W) <InfoLink topic="power-zones" label="Leistungszonen" /></h3>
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
        </section>
      </div>

      <WeeklyGoalSection profile={profile} onChange={onChange} />
    </div>
  );
}

/** Bereiche der Einstellungen (Sprungleiste oben). */
const SETTINGS_PARTS = [
  { id: "set-display", label: "Anzeige & Einheiten" }, { id: "set-fuel", label: "Verpflegung" }, { id: "set-connections", label: "Verbindungen" },
  { id: "set-community", label: "Community" }, { id: "set-backup", label: "Datensicherung" }, { id: "set-update", label: "Updates" },
] as const;

/**
 * Hoehe der festen Leisten (Kopfleiste + Sprungleiste, die je nach Fensterbreite umbricht) als CSS-Variablen:
 * So haftet die Sprungleiste unter der Kopfleiste, und angesprungene Abschnitte liegen darunter statt dahinter.
 */
function useStickyHeights() {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const top = document.querySelector<HTMLElement>(".topbar"), nav = ref.current, root = document.documentElement.style;
    const measure = () => { if (top) root.setProperty("--topbar-h", `${top.offsetHeight}px`); if (nav) root.setProperty("--settings-nav-h", `${nav.offsetHeight}px`); };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    if (top) ro.observe(top);
    if (nav) ro.observe(nav);
    return () => ro.disconnect();
  }, []);
  return ref;
}

/** Einstellungen: wie die App arbeitet – Anzeige, Verpflegung, Verbindungen, Community, Sicherung. Keine Fahrer-Angaben. */
function Settings({ focus, profile, rides, onChange, stravaNotice, wahooNotice, onOpenCommunity, onOpenImport }: { focus?: string; profile: UserProfile; rides: RideRecord[]; onChange: (p: UserProfile) => void; stravaNotice?: string | null; wahooNotice?: string | null; onOpenCommunity?: () => void; onOpenImport?: () => void }) {
  const u1 = funUnit(profile.funUnit ?? "brezn"), u2 = funUnit(profile.funUnit2 ?? "phone");
  const set = (patch: Partial<UserProfile>) => onChange({ ...profile, ...patch });
  const fuel = profile.fuel ?? DEFAULT_FUEL_PREFS;
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  const nav = useStickyHeights();
  useEffect(() => { if (focus) document.getElementById(focus)?.scrollIntoView?.({ block: "start" }); }, [focus]);

  return (
    <div className="profile2">
      <nav className="settings-nav" ref={nav} aria-label="Bereiche der Einstellungen">
        {SETTINGS_PARTS.map((p) => <button key={p.id} className="chip-btn" onClick={() => jump(p.id)}>{p.label}</button>)}
      </nav>
      {(stravaNotice || wahooNotice) && <div id="set-connections"><ConnectionsSection notice={stravaNotice} wahooNotice={wahooNotice} profile={profile} onOpenImport={onOpenImport} /></div>}
      <div className="profile-grid two">
        <section className="panel form" id="set-display">
          <h3>Anzeige & Einheiten</h3>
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
          <label>Höhen-Einheit (Berg)
            <select value={mountain(profile.mountain).id} onChange={(e) => set({ mountain: e.target.value })} aria-label="Berg als Höhen-Einheit">
              {[...MOUNTAINS].sort((a, b) => a.heightM - b.heightM).map((m) => <option key={m.id} value={m.id}>{m.icon} {m.name} · {fmtNum(m.heightM)} m ({m.region})</option>)}
            </select>
          </label>
          <p className="muted small">Mechanische Arbeit in kJ entspricht grob den verbrannten kcal (Wirkungsgrad ~24 %). Berge zählen ab Meereshöhe – 8.849 Hm sind einmal Everest.</p>
        </section>

        <section className="panel form" id="set-fuel">
          <h3>Verpflegung beim Training</h3>
          <label>Bevorzugte Kohlenhydrate
            <select value={fuel.source} onChange={(e) => set({ fuel: { ...fuel, source: e.target.value as FuelPrefs["source"] } })}>
              {Object.entries(CARB_SOURCES).map(([k, c]) => <option key={k} value={k}>{c.icon} {c.label} (≈ {c.gramsPerUnit} g je {c.unit})</option>)}
            </select>
          </label>
          <div className="row2">
            <label>Schweißrate
              <select value={fuel.sweat} onChange={(e) => set({ fuel: { ...fuel, sweat: e.target.value as FuelPrefs["sweat"] } })}>
                <option value="low">wenig</option><option value="normal">normal</option><option value="high">stark</option>
              </select>
            </label>
            <label>Verträglich (g KH/h)
              <select value={fuel.maxCarbsPerHour} onChange={(e) => set({ fuel: { ...fuel, maxCarbsPerHour: Number(e.target.value) } })}>
                {[40, 60, 75, 90, 120].map((g) => <option key={g} value={g}>{g} g/h{g >= 90 ? " (darmtrainiert)" : ""}</option>)}
              </select>
            </label>
          </div>
          <p className="muted small">Bestimmt den Verpflegungsplan im Fahrmodus. Mehr als 60 g/h verträgt der Darm erst nach Training (Glukose + Fruktose).</p>
        </section>
      </div>

      {!stravaNotice && !wahooNotice && <div id="set-connections"><ConnectionsSection profile={profile} onOpenImport={onOpenImport} /></div>}
      <div id="set-community"><CommunitySection profile={profile} onChange={onChange} onOpenCommunity={onOpenCommunity} /></div>
      <div id="set-backup"><BackupSection profile={profile} rides={rides} onProfile={onChange} /></div>
      <div id="set-update"><UpdateSection /></div>
    </div>
  );
}

const Stat = ({ value, unit, label, title }: { value: string; unit?: string; label: string; title?: string }) => (
  <div className="pc-stat" title={title}><b>{value}{unit && <span className="unit">{unit}</span>}</b><span>{label}</span></div>
);
