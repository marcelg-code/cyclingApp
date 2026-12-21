import { useEffect, useMemo, useState } from "react";
import { DeviceManager, SimHeartRate, SimTrainer, type DeviceInfo } from "@rideapp/devices";
import { VIRTUAL_ROUTES, totals, type RideRecord, type UserProfile } from "@rideapp/core";
import { ProfileScreen } from "./ProfileScreen";
import { RideScreen } from "./RideScreen";
import { DiaryScreen } from "./diary/DiaryScreen";
import { PeriodScreen } from "./diary/PeriodScreen";
import { TrainingsScreen } from "./trainings/TrainingsScreen";
import { DeviceHub } from "./components/DeviceHub";
import { loadProfile, saveProfile } from "./profileStore";
import { useRide } from "./useRide";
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

/** Kleine Einstellungen (zuletzt gewaehltes Workout/Strecke) im Browser merken. */
function usePersisted(key: string, initial: string, valid: (v: string) => boolean): [string, (v: string) => void] {
  const [v, setV] = useState(() => {
    try { const s = localStorage.getItem(key); return s && valid(s) ? s : initial; } catch { return initial; }
  });
  return [v, (nv: string) => { setV(nv); try { localStorage.setItem(key, nv); } catch { /* egal */ } }];
}

export type Tab = "ride" | "trainings" | "diary" | "period" | "outdoor" | "profile";
const TABS: { id: Tab; label: string }[] = [
  { id: "ride", label: "Fahren" }, { id: "trainings", label: "Trainings" }, { id: "diary", label: "Tagebuch" },
  { id: "period", label: "Auswertung" }, { id: "outdoor", label: "Outdoor" },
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

  const [workoutId, setWorkoutId] = usePersisted("rideapp.workout", WORKOUTS[0]!.id, (v) => WORKOUTS.some((w) => w.id === v));
  const [routeId, setRouteId] = usePersisted("rideapp.route", VIRTUAL_ROUTES[0]!.id, (v) => VIRTUAL_ROUTES.some((r) => r.id === v));
  const workout = WORKOUTS.find((w) => w.id === workoutId) ?? WORKOUTS[0]!;
  const rides = useRides();
  const allTotals = useMemo(() => totals(rides), [rides]);

  const [stravaNotice] = useState(takeStravaNotice);
  const [tab, setTab] = useState<Tab>(stravaNotice ? "profile" : "ride");
  const [openRide, setOpenRide] = useState<string | null>(null);

  const onFinished = (rec: RideRecord) => { setOpenRide(rec.id); setTab("diary"); void autoUploadIfEnabled(rec); };
  const ride = useRide(manager, devices, profile, workout, { routeId, onFinished }); // laeuft auch beim Tabwechsel weiter
  const recording = ride.status !== "idle" && ride.status !== "finished";

  return (
    <div className="app">
      <nav className="topbar">
        <span className="brand">RideApp</span>
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? "tab active" : "tab"} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
        <span className="spacer" />
        {recording && tab !== "ride" && (
          <button className="rec" onClick={() => setTab("ride")} title="Zur laufenden Fahrt"><i />{ride.status === "running" ? "Aufnahme" : "Pause"}</button>
        )}
        <DeviceHub manager={manager} devices={devices} />
        <button className={`me ${tab === "profile" ? "active" : ""}`} onClick={() => setTab("profile")} title="Profil" aria-label="Profil öffnen">
          <span className="avatar sm" style={{ background: profile.avatar?.color ?? "#3da5ff" }}>{profile.avatar?.emoji || profile.name.slice(0, 1)}</span>
        </button>
      </nav>
      <main className={tab === "ride" ? "wide" : ""}>
        {tab === "ride" && (
          <RideScreen ride={ride} profile={profile} workout={workout} workouts={WORKOUTS} rides={rides} totalDrops={allTotals.drops}
            routeId={routeId} onRoute={setRouteId} onSelect={setWorkoutId} onOpenTrainings={() => setTab("trainings")} />
        )}
        {tab === "trainings" && <TrainingsScreen workouts={WORKOUTS} ftp={ride.ftp} selectedId={workoutId} onRide={(id) => { if (ride.elapsed === 0) setWorkoutId(id); setTab("ride"); }} />}
        {tab === "diary" && <DiaryScreen rides={rides} profile={profile} openId={openRide} onOpen={setOpenRide} />}
        {tab === "period" && <PeriodScreen rides={rides} profile={profile} onOpenRide={(id) => { setOpenRide(id); setTab("diary"); }} />}
        {tab === "outdoor" && <OutdoorScreen profile={profile} />}
        {tab === "profile" && <ProfileScreen profile={profile} rides={rides} onChange={updateProfile} stravaNotice={stravaNotice} onOpenRide={(id) => { setOpenRide(id); setTab("diary"); }} />}
      </main>
    </div>
  );
}
