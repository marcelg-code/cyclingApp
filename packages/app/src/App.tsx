import type { ProfileSection } from "./ProfileScreen";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { DeviceManager, SimHeartRate, SimTrainer, type DeviceInfo } from "@rideapp/devices";
import {
  SPECIAL_JERSEYS, dress, shownAvatar, type SpecialJersey, VIRTUAL_ROUTES, activeBike, levelFor, sanitizeWorkouts, totals,
  type RideRecord, type UserProfile,
} from "@rideapp/core";

import { RideScreen } from "./RideScreen";
import { DeviceHub } from "./components/DeviceHub";
import { lazyScreen } from "./lazyScreen";
import { AvatarView } from "./components/Avatar";
import type { GarageView } from "./garage/GarageScreen";
import { BikeArt } from "./components/BikeArt";
import { CommandBus } from "./controls/commands";
import { loadProfile, saveProfile } from "./profileStore";
import { useRide } from "./useRide";
import { useRides, useRidesReady, useUserRoutes } from "./useLive";
import { Celebration } from "./components/Celebration";
import { useAvatarProgress } from "./profile/useAvatarProgress";
import { useAllRoutes } from "./routes";
import { WORKOUTS } from "./workouts";
import { isDesktop } from "./desktop/api";
import { upsertCustomWorkout } from "./trainings/workoutImport";
import { planSignature } from "./trainings/planWeek";
import { refreshAchievements, shareWorkoutsNow, syncCommunity, syncStatsNow } from "./community/sync";
import { useCommunityWorkouts } from "./community/useCommunityWorkouts";
import { backfillJudgement, backfillLongEfforts, syncPowerMeters, type StoredAchievement } from "./db";
import { INFO_EVENT } from "./knowledge/InfoLink";
import { startUpdateChecks, takeUpdateResult, useUpdate } from "./update/updateStore";
import { OPEN_UPDATE_EVENT } from "./update/UpdateSection";

// Hintergrund-Abgleiche (Wahoo, Strava, Sicherung) erst bei Bedarf laden – nur in der Desktop-App, nie im Start-Bundle
type BackupOpts = Parameters<typeof import("./desktop/autoBackup").autoBackup>[1];
/** Merker fuer den Wahoo-Posteingang (gleicher Wert wie in desktop/wahooSync, ohne das Modul frueh zu laden) */
const OPEN_INBOX_KEY = "rideapp.wahoo.openInbox";
const autoCheckWahoo = async () => (isDesktop() ? (await import("./desktop/wahooSync")).autoCheckWahoo() : 0);
const autoBackup = async (p: UserProfile, o?: BackupOpts) => { if (isDesktop()) await (await import("./desktop/autoBackup")).autoBackup(p, o); };
const autoUploadIfEnabled = async (rec: RideRecord) => { if (isDesktop()) await (await import("./desktop/stravaSync")).autoUploadIfEnabled(rec); };
 
// Bildschirme mit Diagramm-Bibliotheken (Recharts, uPlot) erst bei Bedarf laden – der Fahrmodus startet sofort
const ProfileScreen = lazyScreen(() => import("./ProfileScreen").then((m) => m.ProfileScreen));
const DiaryScreen = lazyScreen(() => import("./diary/DiaryScreen").then((m) => m.DiaryScreen));
const PeriodScreen = lazyScreen(() => import("./diary/PeriodScreen").then((m) => m.PeriodScreen));
const OutdoorScreen = lazyScreen(() => import("./outdoor/OutdoorScreen").then((m) => m.OutdoorScreen));
const GarageScreen = lazyScreen(() => import("./garage/GarageScreen").then((m) => m.GarageScreen));
const RideSummaryDialog = lazyScreen(() => import("./diary/RideSummaryDialog").then((m) => m.RideSummaryDialog));
const UpdateDialog = lazyScreen(() => import("./update/UpdateDialog").then((m) => m.UpdateDialog));
const HomeScreen = lazyScreen(() => import("./home/HomeScreen").then((m) => m.HomeScreen));
const CommunityScreen = lazyScreen(() => import("./community/CommunityScreen").then((m) => m.CommunityScreen));
const KnowledgeScreen = lazyScreen(() => import("./knowledge/KnowledgeScreen").then((m) => m.KnowledgeScreen));
// Trainings (Kollektion, Plaene, Strecken, Baukasten) – die Unterbereiche laden beim Vorladen gleich mit
const TrainingsScreen = lazyScreen(() => import("./trainings/TrainingsScreen").then(async (m) => { await m.preloadTrainingPanels(); return m.TrainingsScreen; }));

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

/** Alle nachgeladenen Bildschirme vorab laden (nach dem Start im Hintergrund; in Tests vorab). */
export const preloadScreens = () => Promise.all([ProfileScreen, DiaryScreen, PeriodScreen, OutdoorScreen, GarageScreen, HomeScreen, CommunityScreen, TrainingsScreen].map((c) => c.preload())).then(() => {});

export type Tab = "home" | "ride" | "trainings" | "diary" | "period" | "outdoor" | "community" | "profile" | "garage" | "info";
const TABS: { id: Tab; label: string }[] = [
  { id: "home", label: "Home" }, { id: "ride", label: "Fahren" }, { id: "trainings", label: "Trainings" }, { id: "diary", label: "Tagebuch" },
  { id: "period", label: "Auswertung" }, { id: "outdoor", label: "Outdoor" }, { id: "community", label: "Community" },
];

/** Was „Zurück“ wiederherstellt */
type View = { tab: Tab; infoTopic: string | null; openRide: string | null; profileSection: ProfileSection; garageView: GarageView };
const sameView = (a: View, b: View) =>
  a.tab === b.tab && a.infoTopic === b.infoTopic && a.openRide === b.openRide && a.profileSection === b.profileSection && a.garageView === b.garageView;
/** So viele Schritte merkt sich „Zurück“ */
const MAX_BACK = 50;

export function App({ manager: injected, initialTab }: { manager?: DeviceManager; /** Start-Tab (Standard: Home) */ initialTab?: Tab } = {}) {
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

  // Eigene Workouts aus dem Baukasten (geprueft) + mitgelieferte Kollektion
  const customWorkouts = useMemo(() => sanitizeWorkouts(profile.customWorkouts), [profile.customWorkouts]);
  // Trainings gegenseitig Verbundener (nur fahren/anpassen)
  const sharedWithMe = useCommunityWorkouts();
  const workouts = useMemo(() => (customWorkouts.length || sharedWithMe.length ? [...WORKOUTS, ...customWorkouts, ...sharedWithMe] : WORKOUTS), [customWorkouts, sharedWithMe]);
  const [workoutId, setWorkoutId] = usePersisted("rideapp.workout", WORKOUTS[0]!.id, (v) => WORKOUTS.some((w) => w.id === v) || /^my-[A-Za-z0-9-]{4,64}$/.test(v) || /^c-[A-Za-z0-9_-]{4,40}-[A-Za-z0-9-]{4,64}$/.test(v));
  // Teilen-Haken oder geteiltes Training geaendert → gleich abgleichen (nur Geteiltes zaehlt, siehe shareableWorkouts)
  const sharedKey = useMemo(() => JSON.stringify(customWorkouts.filter((w) => w.shared)), [customWorkouts]);
  const firstShared = useRef(true);
  useEffect(() => {
    if (firstShared.current) { firstShared.current = false; return; } // beim Start erledigt das syncCommunity
    const t = setTimeout(() => void shareWorkoutsNow(profileRef.current).catch(() => {}), 800);
    return () => clearTimeout(t);
  }, [sharedKey]);
  const [routeId, setRouteId] = usePersisted("rideapp.route", VIRTUAL_ROUTES[0]!.id, (v) => typeof v === "string" && v.length > 0);
  const userRoutes = useUserRoutes();
  const routes = useAllRoutes(userRoutes);
  const route = routes.all.find((r) => r.id === routeId) ?? VIRTUAL_ROUTES[0]!; // geloeschte Strecke → Standard
  const workout = workouts.find((w) => w.id === workoutId) ?? WORKOUTS[0]!;
  const rides = useRides();
  const allTotals = useMemo(() => totals(rides), [rides]);

  const [notices] = useState(takeNotices);
  const stravaNotice = notices.strava, wahooNotice = notices.wahoo;
  const [tab, setTab] = useState<Tab>(stravaNotice || wahooNotice ? "profile" : initialTab ?? "home");
  // Wissen: ⓘ-Links ueberall in der App oeffnen das passende Thema (die laufende Fahrt geht weiter)
  const [infoTopic, setInfoTopic] = useState<string | null>(null);
  useEffect(() => {
    const onInfo = (e: Event) => { setInfoTopic((e as CustomEvent<string | null>).detail ?? null); setTab("info"); };
    window.addEventListener(INFO_EVENT, onInfo);
    return () => window.removeEventListener(INFO_EVENT, onInfo);
  }, []);
  // Beim Start nur nachsehen, ob neue Wahoo-Fahrten warten – ins Tagebuch kommen sie erst nach „Übernehmen“
  const [syncNote, setSyncNote] = useState<string | null>(null);
  useEffect(() => {
    void autoCheckWahoo()
      .then((n) => { if (n > 0) setSyncNote(`${n} neue Fahrt${n > 1 ? "en" : ""} bei Wahoo – übernehmen oder ablehnen`); })
      .finally(() => void autoBackup(profileRef.current)); // Sicherung beim Start
    // Regelmaessiger Lauf, solange die App offen ist: stuendlich pruefen, ob die letzte Sicherung > 24 h her ist
    const t = setInterval(() => void autoBackup(profileRef.current, { onlyIfDue: true }), 60 * 60 * 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Selbst-Update: still nachsehen; Knopf in der Leiste nur, wenn es eine neuere Version gibt
  const update = useUpdate();
  const [updateOpen, setUpdateOpen] = useState(false);
  const [updateNote, setUpdateNote] = useState<{ ok: boolean; version: string } | null>(null);
  useEffect(startUpdateChecks, []);
  const installed = update.status?.current;
  useEffect(() => { if (installed) { const r = takeUpdateResult(installed); if (r) setUpdateNote(r); } }, [installed]);
  useEffect(() => { const f = () => setUpdateOpen(true); window.addEventListener(OPEN_UPDATE_EVENT, f); return () => window.removeEventListener(OPEN_UPDATE_EVENT, f); }, []);
  const [openRide, setOpenRide] = useState<string | null>(null);
  /** Tagebuch mit geoeffnetem Import-Dialog starten (aus den Verbindungen) */
  const [diaryImport, setDiaryImport] = useState(false);
  const [profileSection, setProfileSection] = useState<ProfileSection>("record");
  const [profileFocus, setProfileFocus] = useState<string | undefined>(undefined);
  useEffect(() => { if (tab !== "profile") setProfileFocus(undefined); }, [tab]);

  const [garageView, setGarageView] = useState<GarageView>("bikes");
  const openGarage = (v: GarageView = "bikes") => { setGarageView(v); setTab("garage"); };

  // Zurück: jede Ansicht (Reiter, Wissen-Thema, geöffnete Fahrt, Profil-Bereich) landet im Verlauf.
  // Über den Browser-Verlauf, damit auch Alt+← und die Zurück-Taste der Maus funktionieren.
  const view: View = { tab, infoTopic, openRide, profileSection, garageView };
  const backStack = useRef<(View & { scrollY: number })[]>([]);
  const shownView = useRef(view);
  const restoring = useRef<number | null>(null);
  const lastScroll = useRef(0);
  const [canGoBack, setCanGoBack] = useState(false);
  useEffect(() => {
    const prev = shownView.current;
    shownView.current = view;
    if (sameView(prev, view)) return;
    if (restoring.current !== null) {
      const y = restoring.current;
      restoring.current = null;
      requestAnimationFrame(() => window.scrollTo?.(0, y));
      return;
    }
    backStack.current.push({ ...prev, scrollY: lastScroll.current });
    if (backStack.current.length > MAX_BACK) backStack.current.shift();
    setCanGoBack(true);
    window.history.pushState({ rideapp: backStack.current.length }, "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, infoTopic, openRide, profileSection, garageView]);
  useEffect(() => {
    if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual";
    const onScroll = () => { lastScroll.current = window.scrollY; };
    const onPop = () => {
      const v = backStack.current.pop();
      if (!v) return;
      restoring.current = v.scrollY;
      setTab(v.tab); setInfoTopic(v.infoTopic); setOpenRide(v.openRide); setProfileSection(v.profileSection); setGarageView(v.garageView);
      setCanGoBack(backStack.current.length > 0);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("popstate", onPop);
    return () => { window.removeEventListener("scroll", onScroll); window.removeEventListener("popstate", onPop); };
  }, []);
  const goBack = () => { if (backStack.current.length > 0) window.history.back(); };

  // Erfolge lokal nachfuehren (bei neuen Fahrten oder geaendertem Wochenziel); frische anzeigen; dann mit der Community abgleichen
  const [newAch, setNewAch] = useState<StoredAchievement[]>([]);
  const ridesReady = useRidesReady();
  const ridesReadyRef = useRef(false);
  ridesReadyRef.current = ridesReady;
  const [achSettled, setAchSettled] = useState(false);

  // Neu freigeschaltete Sondertrikots erkennen (erst wenn Fahrten und Erfolge geladen sind – beim ersten Start keine Flut)
  const avatarProgress = useAvatarProgress(rides);
  const [newJerseys, setNewJerseys] = useState<SpecialJersey[]>([]);
  useEffect(() => {
    if (!achSettled) return;
    const KEY = "rideapp.jerseys.known";
    const unlocked = SPECIAL_JERSEYS.filter((j) => j.unlocked(avatarProgress)).map((j) => j.id);
    let known: string[] | null = null;
    try { known = JSON.parse(localStorage.getItem(KEY) ?? "null") as string[] | null; } catch { /* egal */ }
    const save = (ids: string[]) => { try { localStorage.setItem(KEY, JSON.stringify(ids)); } catch { /* egal */ } };
    if (!Array.isArray(known)) { save(unlocked); return; }
    const fresh = unlocked.filter((id) => !known!.includes(id));
    if (fresh.length) {
      setNewJerseys((cur) => [...cur, ...SPECIAL_JERSEYS.filter((j) => fresh.includes(j.id) && !cur.some((c) => c.id === j.id))]);
      save([...new Set([...known, ...unlocked])]);
    }
  }, [avatarProgress, achSettled]);
  const wearJersey = (id: string) => {
    const a = profile.avatar ?? { color: "#3da5ff" };
    updateProfile({ ...profile, avatar: { ...dress(a, { special: id }), style: "rider" } });
  };
  // Wochenziel und Einheiten (Spass-Einheiten, Berg) – Aenderung stoesst Erfolge und Community-Abgleich an
  const goalKey = `${profile.weeklyGoal ? `${profile.weeklyGoal.metric}:${profile.weeklyGoal.value}` : ""}|${profile.funUnit ?? ""}|${profile.funUnit2 ?? ""}|${profile.mountain ?? ""}|${planSignature(profile.plan)}`;
  // Bildschirme kurz nach dem Start im Hintergrund laden → Tab-Wechsel ohne Ladepause
  useEffect(() => { const t = setTimeout(() => void preloadScreens(), 1500); return () => clearTimeout(t); }, []);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    const t = setTimeout(() => {
      // Jeder Lauf meldet seine neuen Erfolge – auch wenn inzwischen ein weiterer angestossen wurde (Laeufe sind serialisiert)
      void refreshAchievements(profileRef.current).then((added) => {
        if (!mounted.current) return;
        if (ridesReadyRef.current) setAchSettled(true);
        const fresh = added.filter((a) => Date.now() - a.at < 12 * 3600_000);
        if (fresh.length) setNewAch((cur) => [...fresh, ...cur].slice(0, 6));
        void syncCommunity(profileRef.current);
      }).catch(() => {});
    }, 400);
    return () => clearTimeout(t);
  }, [rides.length, goalKey]);

  // Tageswechsel erkennen (App bleibt ueber Nacht offen): stuendlich und beim Zurueckkehren ins Fenster
  const [dayKey, setDayKey] = useState(() => new Date().toDateString());
  useEffect(() => {
    const check = () => setDayKey(new Date().toDateString());
    const id = setInterval(check, 3_600_000);
    document.addEventListener("visibilitychange", check);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", check); };
  }, []);

  // Trainingsplan nach abgeschlossenen Wochen anpassen (Erfuellung, Form, FTP) – rein, nur bei Aenderung speichern
  useEffect(() => {
    if (!ridesReady || !profileRef.current.plan) return;
    let alive = true;
    void import("./trainings/planSync").then(({ syncPlan }) => {
      const p = profileRef.current;
      const next = alive ? syncPlan(p, rides, workouts) : null;
      if (next) updateProfile({ ...p, plan: next });
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rides, ridesReady, workouts, dayKey]);

  // Plan gestartet, angepasst oder beendet, neuer Tag: naechste Einheiten fuers Handy abgleichen (Start erledigt syncCommunity)
  const planKey = planSignature(profile.plan);
  const firstPlanSync = useRef(true);
  useEffect(() => {
    if (firstPlanSync.current) { firstPlanSync.current = false; return; }
    const t = setTimeout(() => void syncStatsNow(() => profileRef.current).catch(() => {}), 1200);
    return () => clearTimeout(t);
  }, [planKey, dayKey]);

  // Nach dem Speichern: Zusammenfassung als Fenster ueber der Detailansicht im Tagebuch
  const [summaryId, setSummaryId] = useState<string | null>(null);
  const [summaryDone, setSummaryDone] = useState(false);
  // Lange Bestwerte (ab 120 min) fuer Fahrten aus aelteren Versionen, Importen und Sicherungen
  useEffect(() => { if (ridesReady) void backfillLongEfforts().catch(() => {}); }, [ridesReady, rides.length]);
  // Aeltere Fahrten einmalig nach den heutigen Regeln einordnen (Art der Fahrt, Leistung in Ermuedung)
  useEffect(() => { if (ridesReady) void backfillJudgement(customWorkouts, profile).catch(() => {}); }, [ridesReady, rides.length, profile.ftpHistory]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void syncPowerMeters(rides, profile).catch(() => {}); }, [rides, profile.bikes]); // eslint-disable-line react-hooks/exhaustive-deps
  const summaryRide = summaryId ? rides.find((r) => r.id === summaryId) ?? null : null;
  const onFinished = (rec: RideRecord, info?: { completed: boolean }) => { setOpenRide(rec.id); setTab("diary"); if (rec.source === "live") { setSummaryId(rec.id); setSummaryDone(!!info?.completed); } void autoUploadIfEnabled(rec); void autoBackup(profileRef.current); };
  const ride = useRide(manager, devices, profile, workout, { routeId, route, onFinished }); // laeuft auch beim Tabwechsel weiter
  const recording = ride.status !== "idle" && ride.status !== "finished";
  /** Eigene Strecke indoor fahren: auswaehlen und zum Fahren wechseln (waehrend einer Fahrt bleibt die Strecke). */
  const rideRoute = (id: string) => { if (!recording) setRouteId(id); setTab("ride"); };

  return (
    <div className="app">
      <nav className="topbar">
        <button className="back-btn" onClick={goBack} disabled={!canGoBack} title="Zurück zur vorherigen Ansicht (Alt+←)" aria-label="Zurück">‹</button>
        <span className="brand"><img src="/icon.svg" alt="" width={28} height={28} />RideApp</span>
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? "tab active" : "tab"} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
        <span className="spacer" />
        {recording && tab !== "ride" && (
          <button className="rec" onClick={() => setTab("ride")} title="Zur laufenden Fahrt"><i />{ride.status === "running" ? "Aufnahme" : "Pause"}</button>
        )}
        {update.status?.latest && (
          <button className="update-btn" onClick={() => setUpdateOpen(true)} title={`RideApp ${update.status.latest} ist verfügbar – Änderungen ansehen`} aria-label={`Update auf Version ${update.status.latest} verfügbar`}><span aria-hidden>⬆</span> Update</button>
        )}
        <button className={`info-btn ${tab === "info" ? "active" : ""}`} onClick={() => { setInfoTopic(null); setTab("info"); }} title="Wissen: Kennzahlen erklärt" aria-label="Wissen öffnen">ⓘ</button>
        <DeviceHub manager={manager} devices={devices} bus={bus} />
        <button className={`garage-btn ${tab === "garage" ? "active" : ""}`} onClick={() => openGarage()} title="Garage" aria-label="Garage öffnen">
          <BikeArt bike={activeBike(profile)} width={34} className="bike-mini" title="Garage" />
        </button>
        <button className={`me ${tab === "profile" ? "active" : ""}`} onClick={() => { setProfileSection("record"); setTab("profile"); }} title="Profil" aria-label="Profil öffnen">
          <AvatarView avatar={shownAvatar(profile.avatar ?? {}, avatarProgress)} name={profile.name} size={32} className="sm" />
        </button>
      </nav>
      <main className={tab === "ride" ? "wide" : ""}>
        <Suspense fallback={<div className="panel muted loading">Lade…</div>}>
        {tab === "ride" && (
          <RideScreen ride={ride} profile={profile} workout={ride.workout} workouts={workouts} rides={rides} totalDrops={allTotals.drops}
            routeId={route.id} routes={routes} onRoute={setRouteId} onSelect={setWorkoutId} onOpenTrainings={() => setTab("trainings")} onOpenRide={(id) => { setOpenRide(id); setTab("diary"); }} onOpenGarage={() => setTab("garage")} onOpenCommunity={() => setTab("community")} bus={bus} />
        )}
        {tab === "trainings" && <TrainingsScreen workouts={workouts} ftp={ride.ftp} weightKg={profile.weightKg} fuelPrefs={profile.fuel} selectedId={workoutId}
          onRide={(id) => { if (ride.elapsed === 0) setWorkoutId(id); setTab("ride"); }}
          profile={profile} rides={rides} onChange={updateProfile} routes={routes} routeId={route.id} onRideRoute={rideRoute} />}
        {tab === "diary" && <DiaryScreen rides={rides} profile={profile} openId={openRide} onOpen={setOpenRide} onRideRoute={rideRoute} startImport={diaryImport} onImportStarted={() => setDiaryImport(false)} />}
        {tab === "period" && <PeriodScreen rides={rides} profile={profile} onOpenRide={(id) => { setOpenRide(id); setTab("diary"); }} />}
        {tab === "outdoor" && <OutdoorScreen profile={profile} onOpenRide={(id) => { setOpenRide(id); setTab("diary"); }} onRideRoute={rideRoute} />}
        {tab === "garage" && <GarageScreen profile={profile} onChange={updateProfile} level={levelFor(allTotals.drops).level} rides={rides} view={garageView} onView={setGarageView} />}
        {tab === "home" && <HomeScreen profile={profile} onChange={updateProfile} rides={rides} workouts={workouts} ftp={ride.ftp}
          onTab={(t) => setTab(t)} onOpenRide={(id) => { setOpenRide(id); setTab("diary"); }}
          onRideWorkout={(id) => { if (ride.elapsed === 0) setWorkoutId(id); setTab("ride"); }}
          onRidePlanned={(w) => { updateProfile(upsertCustomWorkout(profile, w)); if (ride.elapsed === 0) setWorkoutId(w.id); setTab("ride"); }}
          onOpenProfile={(s) => { setProfileSection(s); setTab("profile"); }} onOpenWardrobe={() => openGarage("wardrobe")} />}
        {tab === "info" && <KnowledgeScreen topic={infoTopic} />}
        {tab === "community" && <CommunityScreen profile={profile} onOpenSettings={() => { setProfileSection("settings"); setProfileFocus("set-community"); setTab("profile"); }} />}
        {tab === "profile" && <ProfileScreen key={profileSection} profile={profile} rides={rides} onChange={updateProfile} stravaNotice={stravaNotice} wahooNotice={wahooNotice} initialSection={profileSection} focus={profileSection === "settings" ? profileFocus : undefined}
          onOpenGarage={() => openGarage()} onOpenWardrobe={() => openGarage("wardrobe")} onOpenRide={(id) => { setOpenRide(id); setTab("diary"); }} onOpenCommunity={() => setTab("community")}
          onOpenImport={() => { setOpenRide(null); setDiaryImport(true); setTab("diary"); }} />}
        </Suspense>
      </main>
      {summaryRide && (
        <Suspense fallback={null}>
          <RideSummaryDialog ride={summaryRide} completed={summaryDone} rides={rides} profile={profile} onUpdateProfile={updateProfile} onClose={() => setSummaryId(null)} />
        </Suspense>
      )}
      {!summaryRide && (newAch.length > 0 || newJerseys.length > 0) && (
        <Celebration items={newAch} jerseys={newJerseys} profile={profile} onWear={wearJersey}
          onShowAll={() => { setNewAch([]); setNewJerseys([]); setProfileSection("record"); setTab("profile"); }}
          onClose={() => { setNewAch([]); setNewJerseys([]); }} />
      )}
      {updateOpen && update.status?.latest && <Suspense fallback={null}><UpdateDialog profile={profile} recording={recording} onClose={() => setUpdateOpen(false)} /></Suspense>}
      {updateNote && <div className={`notice ${updateNote.ok ? "ok" : "bad"} toast`} role="status">{updateNote.ok ? `✓ RideApp ist jetzt Version ${updateNote.version}` : `Version ${updateNote.version} ließ sich nicht starten – deine bisherige Version läuft weiter.`}
        <button className="btn sm ghost" onClick={() => setUpdateNote(null)} aria-label="Hinweis schließen">✕</button></div>}
      {syncNote && <div className="notice ok toast" role="status">{syncNote}<button className="btn sm" onClick={() => { setSyncNote(null); try { sessionStorage.setItem(OPEN_INBOX_KEY, "1"); } catch { /* egal */ } setProfileSection("settings"); setProfileFocus("set-connections"); setTab("profile"); }}>Ansehen</button>
        <button className="btn sm ghost" onClick={() => setSyncNote(null)} aria-label="Hinweis schließen">✕</button></div>}
    </div>
  );
}
