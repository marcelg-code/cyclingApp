import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { DeviceManager, SimHeartRate, SimTrainer, type DeviceInfo } from "@rideapp/devices";
import { VIRTUAL_ROUTES, totals, type RideRecord, type UserProfile } from "@rideapp/core";

import { RideScreen } from "./RideScreen";
import { TrainingsScreen } from "./trainings/TrainingsScreen";
import { DeviceHub } from "./components/DeviceHub";
import { IconBike } from "./components/icons";
import { CommandBus } from "./controls/commands";
import { loadProfile, saveProfile } from "./profileStore";
import { useRide } from "./useRide";
import { useRides, useUserRoutes } from "./useLive";
import { useAllRoutes } from "./routes";
import { WORKOUTS } from "./workouts";
import { autoUploadIfEnabled } from "./desktop/stravaSync";
import { autoSyncWahoo } from "./desktop/wahooSync";
import { autoBackup } from "./desktop/autoBackup";
 
// Bildschirme mit Diagramm-Bibliotheken (Recharts, uPlot) erst bei Bedarf laden – der Fahrmodus startet sofort
const ProfileScreen = lazy(() => import("./ProfileScreen").then((m) => ({ default: m.ProfileScreen })));
const DiaryScreen = lazy(() => import("./diary/DiaryScreen").then((m) => ({ default: m.DiaryScreen })));
const PeriodScreen = lazy(() => import("./diary/PeriodScreen").then((m) => ({ default: m.PeriodScreen })));
const OutdoorScreen = lazy(() => import("./outdoor/OutdoorScreen").then((m) => ({ default: m.OutdoorScreen })));
const GarageScreen = lazy(() => import("./garage/GarageScreen").then((m) => ({ default: m.GarageScreen })));

/** Rueckmeldung der Anmeldung (?strava=... / ?wahoo=...) einmalig auslesen und aus der Adresszeile entfernen. */
function takeNotices(): { strava: string | null; wahoo: string | null } {
  if (typeof window === "undefined") return { strava: null, wahoo: null };
  const p = new URLSearchParams(window.location.search);
  const ok = (v: string | null) => (v && /^[a-z]{1,16}$/.test(v) ? v : null);
  const r = { strava: ok(p.get("strava")), wahoo: ok(p.get("wahoo")) };
  if (p.has("strava") || p.has("wahoo")) window.history.replaceState(null, "", window.location.pathname);
  return r;
}

/** Kleine Einstellungen (zuletzt gewaehltes Workout/Strecke) im Browser merken. */
function usePersisted(key: string, initial: string, valid: (v: string) => boolean): [string, (v: string) => void] {
  const [v, setV] = useState(() => {
    try { const s = localStorage.getItem(key); return s && valid(s) ? s : initial; } catch { return initial; }
  });
  return [v, (nv: string) => { setV(nv); try { localStorage.setItem(key, nv); } catch { /* egal */ } }];
}

export type Tab = "ride" | "trainings" | "diary" | "period" | "outdoor" | "profile" | "garage";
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
  const bus = useMemo(() => new CommandBus(), []);
  useEffect(() => manager.subscribe(setDevices), [manager]);

  const [profile, setProfile] = useState<UserProfile>(loadProfile);
  const updateProfile = (p: UserProfile) => { setProfile(p); saveProfile(p); };
  const profileRef = useRef(profile);
  profileRef.current = profile;

  const [workoutId, setWorkoutId] = usePersisted("rideapp.workout", WORKOUTS[0]!.id, (v) => WORKOUTS.some((w) => w.id === v));
  const [routeId, setRouteId] = usePersisted("rideapp.route", VIRTUAL_ROUTES[0]!.id, (v) => typeof v === "string" && v.length > 0);
  const userRoutes = useUserRoutes();
  const routes = useAllRoutes(userRoutes);
  const route = routes.all.find((r) => r.id === routeId) ?? VIRTUAL_ROUTES[0]!; // geloeschte Strecke → Standard
  const workout = WORKOUTS.find((w) => w.id === workoutId) ?? WORKOUTS[0]!;
  const rides = useRides();
  const allTotals = useMemo(() => totals(rides), [rides]);

  const [notices] = useState(takeNotices);
  const stravaNotice = notices.strava, wahooNotice = notices.wahoo;
  const [tab, setTab] = useState<Tab>(stravaNotice || wahooNotice ? "profile" : "ride");
  // Neue Wahoo-Fahrten beim Start abholen (falls verbunden und eingeschaltet)
  const [syncNote, setSyncNote] = useState<string | null>(null);
  useEffect(() => {
    void autoSyncWahoo(profile)
      .then((r) => { if (r?.imported.length) setSyncNote(`${r.imported.length} neue Wahoo-Fahrt${r.imported.length > 1 ? "en" : ""} im Tagebuch`); })
      .finally(() => void autoBackup(profileRef.current)); // Sicherung beim Start (inkl. neuer Wahoo-Fahrten)
    // Regelmaessiger Lauf, solange die App offen ist: stuendlich pruefen, ob die letzte Sicherung > 24 h her ist
    const t = setInterval(() => void autoBackup(profileRef.current, { onlyIfDue: true }), 60 * 60 * 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [openRide, setOpenRide] = useState<string | null>(null);

  const onFinished = (rec: RideRecord) => { setOpenRide(rec.id); setTab("diary"); void autoUploadIfEnabled(rec); void autoBackup(profileRef.current); };
  const ride = useRide(manager, devices, profile, workout, { routeId, route, onFinished }); // laeuft auch beim Tabwechsel weiter
  const recording = ride.status !== "idle" && ride.status !== "finished";
  /** Eigene Strecke indoor fahren: auswaehlen und zum Fahren wechseln (waehrend einer Fahrt bleibt die Strecke). */
  const rideRoute = (id: string) => { if (!recording) setRouteId(id); setTab("ride"); };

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
        <DeviceHub manager={manager} devices={devices} bus={bus} />
        <button className={`garage-btn ${tab === "garage" ? "active" : ""}`} onClick={() => setTab("garage")} title="Garage" aria-label="Garage öffnen">
          <IconBike />
        </button>
        <button className={`me ${tab === "profile" ? "active" : ""}`} onClick={() => setTab("profile")} title="Profil" aria-label="Profil öffnen">
          <span className="avatar sm" style={{ background: profile.avatar?.color ?? "#3da5ff" }}>{profile.avatar?.emoji || profile.name.slice(0, 1)}</span>
        </button>
      </nav>
      <main className={tab === "ride" ? "wide" : ""}>
        <Suspense fallback={<div className="panel muted loading">Lade…</div>}>
        {tab === "ride" && (
          <RideScreen ride={ride} profile={profile} workout={workout} workouts={WORKOUTS} rides={rides} totalDrops={allTotals.drops}
            routeId={route.id} routes={routes} onRoute={setRouteId} onSelect={setWorkoutId} onOpenTrainings={() => setTab("trainings")} bus={bus} />
        )}
        {tab === "trainings" && <TrainingsScreen workouts={WORKOUTS} ftp={ride.ftp} weightKg={profile.weightKg} fuelPrefs={profile.fuel} selectedId={workoutId} onRide={(id) => { if (ride.elapsed === 0) setWorkoutId(id); setTab("ride"); }} />}
        {tab === "diary" && <DiaryScreen rides={rides} profile={profile} openId={openRide} onOpen={setOpenRide} onRideRoute={rideRoute} />}
        {tab === "period" && <PeriodScreen rides={rides} profile={profile} onOpenRide={(id) => { setOpenRide(id); setTab("diary"); }} />}
        {tab === "outdoor" && <OutdoorScreen profile={profile} onOpenRide={(id) => { setOpenRide(id); setTab("diary"); }} onRideRoute={rideRoute} />}
        {tab === "garage" && <GarageScreen profile={profile} onChange={updateProfile} />}
        {tab === "profile" && <ProfileScreen profile={profile} rides={rides} onChange={updateProfile} stravaNotice={stravaNotice} wahooNotice={wahooNotice} onOpenGarage={() => setTab("garage")} onOpenRide={(id) => { setOpenRide(id); setTab("diary"); }} />}
        </Suspense>
      </main>
      {syncNote && <div className="notice ok toast" role="status">{syncNote}<button className="btn sm" onClick={() => { setSyncNote(null); setTab("diary"); }}>Ansehen</button></div>}
    </div>
  );
}
