import { useEffect, useMemo, useState } from "react";
import { DeviceManager, SimHeartRate, SimTrainer, type DeviceInfo } from "@rideapp/devices";
import type { UserProfile } from "@rideapp/core";
import { DevicesScreen } from "./DevicesScreen";
import { ProfileScreen } from "./ProfileScreen";
import { RideScreen } from "./RideScreen";
import { loadProfile, saveProfile } from "./profileStore";
import { useRide, pickLive } from "./useRide";
import { WORKOUTS } from "./workouts";

type Tab = "ride" | "devices" | "profile";
const TABS: { id: Tab; label: string }[] = [
  { id: "ride", label: "Fahren" }, { id: "devices", label: "Geräte" }, { id: "profile", label: "Profil" },
];

export function App() {
  const manager = useMemo(() => {
    const m = new DeviceManager();
    m.add(new SimTrainer());
    m.add(new SimHeartRate());
    return m;
  }, []);
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  useEffect(() => manager.subscribe(setDevices), [manager]);

  const [profile, setProfile] = useState<UserProfile>(loadProfile);
  const updateProfile = (p: UserProfile) => { setProfile(p); saveProfile(p); };

  const [workoutId, setWorkoutId] = useState(WORKOUTS[0]!.id);
  const workout = WORKOUTS.find((w) => w.id === workoutId) ?? WORKOUTS[0]!;
  const ride = useRide(manager, devices, profile, workout);  // laeuft auch beim Tabwechsel weiter
  const live = pickLive(devices);

  const [tab, setTab] = useState<Tab>("ride");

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
      </nav>
      <main>
        {tab === "ride" && <RideScreen ride={ride} profile={profile} workout={workout} workouts={WORKOUTS} onSelect={setWorkoutId} />}
        {tab === "devices" && <DevicesScreen manager={manager} devices={devices} />}
        {tab === "profile" && <ProfileScreen profile={profile} onChange={updateProfile} />}
      </main>
    </div>
  );
}
