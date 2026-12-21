import { useEffect, useMemo, useState } from "react";
import { DeviceManager, SimHeartRate, SimTrainer, type DeviceInfo } from "@rideapp/devices";
import { totals, type UserProfile } from "@rideapp/core";
import { DevicesScreen } from "./DevicesScreen";
import { ProfileScreen } from "./ProfileScreen";
import { RideScreen } from "./RideScreen";
import { DiaryScreen } from "./diary/DiaryScreen";
import { PeriodScreen } from "./diary/PeriodScreen";
import { loadProfile, saveProfile } from "./profileStore";
import { useRide, pickLive } from "./useRide";
import { useRides } from "./useLive";
import { WORKOUTS } from "./workouts";
import { autoUploadIfEnabled } from "./desktop/stravaSync";
import { OutdoorScreen } from "./outdoor/OutdoorScreen";

/** Rueckmeldung des Strava-Logins (?strava=...) einmalig auslesen und aus der Adresszeile entfernen. */
function takeStravaNotice(): string | null {
  if (typeof window === "undefined") return null;
  const p = new URLSearchParams(window.location.search);
  const v = p.get("strava");
  if (v) window.history.replaceState(null, "", window.location.pathname);
  return v && /^[a-z]{1,16}$/.test(v) ? v : null;
}

export type Tab = "ride" | "diary" | "period" | "outdoor" | "profile" | "devices";
const TABS: { id: Tab; label: string }[] = [
  { id: "ride", label: "Fahren" }, { id: "diary", label: "Tagebuch" }, { id: "period", label: "Auswertung" }, { id: "outdoor", label: "Outdoor" },
  { id: "profile", label: "Profil" }, { id: "devices", label: "Geräte" },
];

export function App({ manager: injected }: { manager?: DeviceManager } = {}) {
  const manager = useMemo(() => {
    if (injected) return injected;
    const m = new DeviceManager();
    m.add(new SimTrainer());
    m.add(new SimHeartRate());
    return m;
  }, [injected]);
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  useEffect(() => manager.subscribe(setDevices), [manager]);

  const [profile, setProfile] = useState<UserProfile>(loadProfile);
  const updateProfile = (p: UserProfile) => { setProfile(p); saveProfile(p); };

  const [workoutId, setWorkoutId] = useState(WORKOUTS[0]!.id);
  const workout = WORKOUTS.find((w) => w.id === workoutId) ?? WORKOUTS[0]!;
  const ride = useRide(manager, devices, profile, workout);  // laeuft auch beim Tabwechsel weiter
  const live = pickLive(devices);
  const rides = useRides();
  const allTotals = useMemo(() => totals(rides), [rides]);

  const [stravaNotice] = useState(takeStravaNotice);
  const [tab, setTab] = useState<Tab>(stravaNotice ? "profile" : "ride");
  const [openRide, setOpenRide] = useState<string | null>(null);

  return (
    <div className="app">
      <nav className="topbar">
        <span className="brand">RideApp</span>
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? "tab active" : "tab"} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
        <span className="spacer" />
        <span className={`status ${live.hasTrainer ? "ok" : ""}`}><i />Trainer</span>
        <span className={`status ${live.hasHr ? "ok" : ""}`}><i />Herzfrequenz</span>
        {ride.running && <span className="rec"><i />Aufnahme</span>}
        <button className="me" onClick={() => setTab("profile")} title="Profil">
          <span className="avatar sm" style={{ background: profile.avatar?.color ?? "#3da5ff" }}>{profile.avatar?.emoji || profile.name.slice(0, 1)}</span>
        </button>
      </nav>
      <main>
        {tab === "ride" && (
          <RideScreen ride={ride} profile={profile} workout={workout} workouts={WORKOUTS} totalDrops={allTotals.drops}
            onSelect={setWorkoutId} onFinished={(rec) => { setOpenRide(rec.id); setTab("diary"); void autoUploadIfEnabled(rec); }} />
        )}
        {tab === "diary" && <DiaryScreen rides={rides} profile={profile} openId={openRide} onOpen={setOpenRide} />}
        {tab === "period" && <PeriodScreen rides={rides} profile={profile} onOpenRide={(id) => { setOpenRide(id); setTab("diary"); }} />}
        {tab === "devices" && <DevicesScreen manager={manager} devices={devices} />}
        {tab === "outdoor" && <OutdoorScreen profile={profile} />}
        {tab === "profile" && <ProfileScreen profile={profile} rides={rides} onChange={updateProfile} stravaNotice={stravaNotice} onOpenRide={(id) => { setOpenRide(id); setTab("diary"); }} />}
      </main>
    </div>
  );
}
