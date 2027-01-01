import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  activeBike, advanceVirtual, bikeSetup, rollsDownhill, trainerSimParams, wheelPowerSetup, currentFtp, effectiveMaxHr, executionOf, meanMaxPower, routeAt, stepAt, stepPercentAt, summarizeRide, sweatDrops,
  targetCadenceAt, targetCompliance, virtualRoute, workoutDuration, workoutSegments,
  type RideRecord, type RideStreams, type Segment, type VirtualRoute, type UserProfile, type VirtualState, type Workout,
} from "@rideapp/core";
import { isErgTrainer, isSimModeTrainer, type DeviceInfo, type DeviceManager } from "@rideapp/devices";
import type { Command } from "./controls/commands";
import { saveRide } from "./db";

export interface Sample { power: number; hr: number; cadence: number; speed: number; target: number | null; ele: number; grade: number; /** Position im Workout-Plan (s) */ planT: number }

/**
 * Ablauf einer Fahrt ("Attention Mode"):
 *  idle → (Start) → armed → (erster Tritt) → running
 *  running → 10 s ohne Treten → autoPaused → +20 s → confirmEnd → +30 s → automatisch beendet
 *  Treten setzt in jedem dieser Zustaende sofort fort. "paused" = manuell pausiert.
 */
export type RideStatus = "idle" | "armed" | "running" | "paused" | "autoPaused" | "confirmEnd" | "finished";
export const AUTO = { pauseAfterSec: 10, askAfterSec: 20, endAfterSec: 30 } as const;

/** Bestwert-Fenster fuer die Live-Anzeige (heute vs. 90 Tage). */
export const LIVE_BEST_WINDOWS = [5, 60, 300, 1200, 3600] as const;

/** Tritt der Fahrer? Kadenz oder Leistung ueber kleinen Schwellen. */
export const isPedaling = (l: { cadence: number; power: number }) => l.cadence >= 15 || l.power >= 25;

/** Waehlt aus allen Geraeten die aktuellen Live-Werte. Echte Geraete haben Vorrang vor Simulatoren. */
export function pickLive(devices: DeviceInfo[]) {
  const ok = (d: DeviceInfo) => d.state === "connected";
  const trainers = devices.filter((d) => d.roles.includes("trainer") && ok(d));
  const trainer = trainers.find((d) => !d.id.startsWith("sim-")) ?? trainers[0];
  const hrs = devices.filter((d) => d.roles.includes("heartRate") && ok(d) && d.values.heartRate !== undefined);
  // Echte Geraete zuerst; zu einem echten Trainer nie die simulierte HF mischen (sonst landen Fantasiewerte in der Fahrt)
  const realTrainer = !!trainer && !trainer.id.startsWith("sim-");
  const hr = hrs.find((d) => !d.id.startsWith("sim-")) ?? (realTrainer ? undefined : hrs[0]);
  return {
    trainerId: trainer?.id,
    hasTrainer: !!trainer,
    hasHr: !!hr,
    power: trainer?.values.power ?? 0,
    cadence: trainer?.values.cadence ?? 0,
    speed: trainer?.values.speed ?? 0,
    /** vom Trainer bestaetigtes ERG-Ziel */
    targetPower: trainer?.values.targetPower as number | undefined,
    /** Fehlermeldung des Trainers (z. B. Zielwatt nicht uebernommen) */
    trainerError: trainer?.state === "connected" ? trainer.error : undefined,
    hr: hr?.values.heartRate ?? 0,
    /** Zeitpunkt der letzten Messwerte (fuer "veraltet" nach > 3 s) */
    trainerLastSeen: trainer?.lastSeen,
    hrLastSeen: hr?.lastSeen,
  };
}

/** Grenze, ab der Live-Werte als veraltet gelten (CLAUDE.md: > 3 s ohne Update). */
/** Schaltschritt im Workout (Intensitaet in %): fein 1 %, grosser Schritt (Shift / Pfeil am Zwift Play) 5 %. */
export const INTENSITY_STEP = 1;
export const INTENSITY_BIG = 5;

export const STALE_MS = 3000;
export const isStale = (lastSeen: number | undefined, now: number) => lastSeen !== undefined && now - lastSeen > STALE_MS;

/** Werte ohne Update seit > STALE_MS gelten als 0 (kein Weiterschreiben alter Watt, Auto-Pause greift). */
export function freshLive<T extends ReturnType<typeof pickLive>>(l: T, now: number): T {
  const t = isStale(l.trainerLastSeen, now), h = isStale(l.hrLastSeen, now);
  if (!t && !h) return l;
  return { ...l, ...(t ? { power: 0, cadence: 0, speed: 0 } : {}), ...(h ? { hr: 0 } : {}) };
}

/** Hoechstens so viele verpasste Sekunden werden nachgetragen (Fenster im Hintergrund: Browser drosselt Timer auf 1/min). Laengere Luecken (Ruhezustand) zaehlen als Pause. */
export const MAX_CATCHUP_SEC = 120;
/** Takt der virtuellen Strecke (Physik + Fahrbild); aufgezeichnet wird je volle Sekunde */
export const TICK_MS = 500;

/** Watt-Lock (freie Fahrt): Grenzen und Schrittweiten. */
export const WATT_LOCK_MIN = 30;
export const WATT_LOCK_MAX = 1500;
export const wattLockStep = (big: boolean, repeat: boolean) => (big ? 10 : repeat ? 5 : 1);
/** Startwert beim Einschalten: aktuelle Leistung auf 5 W gerundet; ohne Tritt das letzte Ziel. */
export function wattLockStart(powerNow: number, lastTarget: number): number {
  const base = Number.isFinite(powerNow) && powerNow >= WATT_LOCK_MIN ? Math.round(powerNow / 5) * 5 : lastTarget;
  return Math.max(WATT_LOCK_MIN, Math.min(WATT_LOCK_MAX, Math.round(Number.isFinite(base) ? base : 100)));
}
const TICKS_PER_SEC = 1000 / TICK_MS;

/** Zwischenstand einer laufenden Fahrt (gegen Datenverlust beim Schliessen/Absturz) */
export const DRAFT_KEY = "rideapp.rideDraft.v1";
export interface RideDraft { savedAt: number; startedAt: number; samples: Sample[]; workout: Workout; route: { id: string; name: string }; simulated: boolean }
export function loadDraft(): RideDraft | null {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null") as RideDraft | null;
    if (!d || typeof d.startedAt !== "number" || !Array.isArray(d.samples) || d.samples.length < 30 || !d.workout || !d.route) return null;
    return d;
  } catch { return null; }
}
const clearDraft = () => { try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ } };

/** Uhr, die jede Sekunde neu rendert (fuer Veraltet-Anzeigen). */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(id); }, [ms]);
  return now;
}

export function toStreams(samples: Sample[]): RideStreams {
  return {
    power: samples.map((s) => s.power), hr: samples.map((s) => s.hr), cadence: samples.map((s) => s.cadence),
    speed: samples.map((s) => s.speed), target: samples.map((s) => s.target),
    ele: samples.map((s) => s.ele), grade: samples.map((s) => s.grade),
  };
}

export interface Block {
  segment: Segment;
  status: "done" | "current" | "upcoming";
  /** Anteil der Sekunden im Zielkorridor (nur fuer absolvierte/aktuelle Bloecke) */
  compliance: number | null;
  /** 0..1 Fortschritt im aktuellen Block */
  progress: number;
}

export interface RideOptions { routeId: string; /** aufgeloeste Strecke (eingebaut oder eigene) */ route?: VirtualRoute; onFinished?: (rec: RideRecord, info?: { completed: boolean }) => void }

export function useRide(manager: DeviceManager, devices: DeviceInfo[], profile: UserProfile, selectedWorkout: Workout, opts: RideOptions) {
  const ftp = currentFtp(profile);
  const live = useMemo(() => pickLive(devices), [devices]);
  const liveRef = useRef(live);
  liveRef.current = live;

  // Workout und Strecke werden beim ersten Tritt eingefroren: Loeschen/Bearbeiten waehrend der Fahrt aendert sie nicht mehr
  const frozen = useRef<{ workout: Workout; route: VirtualRoute } | null>(null);
  const workout = frozen.current?.workout ?? selectedWorkout;
  /** Nach dem Workout frei weiterfahren (gleiche Fahrt, ab jetzt Strecke/Gaenge bzw. Watt-Lock) */
  const [freeAfter, setFreeAfter] = useState(false);
  const isFree = workout.steps.length === 0 || freeAfter;
  const total = workoutDuration(workout);
  const segments = useMemo(() => workoutSegments(workout), [workout]);
  const route = frozen.current?.route ?? opts.route ?? virtualRoute(opts.routeId);
  const bike = activeBike(profile);
  // Trainerleistung ist Hinterradleistung (hinter der Kette): in der virtuellen Welt kein zweiter Kettenverlust
  // nach Werten merken: aeltere Profile ohne Garage liefern bei jedem Rendern ein neues Rad-Objekt
  const bikeKey = JSON.stringify(bike);
  const rider = useMemo(() => wheelPowerSetup(bikeSetup(bike, profile.weightKg)), [bikeKey, profile.weightKg]);
  const simCrr = trainerSimParams(rider).crr, simCw = trainerSimParams(rider).cw;
  const simParams = useMemo(() => ({ crr: simCrr, cw: simCw }), [simCrr, simCw]);

  const [status, setStatus] = useState<RideStatus>("idle");
  const [samples, setSamples] = useState<Sample[]>([]);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  /** Intensitaet in % der geplanten Workout-Leistung (100 = wie geplant) */
  const [intensity, setIntensity] = useState(100);
  /** Sekunden ohne Treten (running) bzw. in Pause/Nachfrage */
  const [idleSec, setIdleSec] = useState(0);
  const [virtual, setVirtualState] = useState<VirtualState>({ distM: 0, speedMs: 0 });
  /** Stand der virtuellen Strecke fuer den Takt – unabhaengig vom Rendern (zwei Halbtakte ohne Rendern dazwischen verlieren nichts) */
  const virtRef = useRef<VirtualState>(virtual);
  const setVirtual = useCallback((v: VirtualState) => { virtRef.current = v; setVirtualState(v); }, []);
  /** Distanz zu Beginn der laufenden Sekunde: aufgezeichnet wird die tatsaechlich gefahrene Strecke je Sekunde (Summe = km im Bild) */
  const secStartM = useRef(0);
  const [lastFinished, setLastFinished] = useState<RideRecord | null>(null);
  /** Uebersprungene Plan-Sekunden ("naechster Block") */
  const [planOffset, setPlanOffset] = useState(0);
  /** Freie Fahrt: ERG (feste Watt) oder Strecke (Widerstand folgt der Steigung, virtuelle Gaenge) */
  // Standard: Strecke (Gaenge); "erg" = Watt-Lock (feste Watt wie im Training)
  const [freeMode, setFreeMode] = useState<"erg" | "sim">("sim");
  const [gear, setGear] = useState(12);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [draft, setDraft] = useState<RideDraft | null>(() => loadDraft());
  /** Wurde (auch nur zeitweise) mit dem simulierten Trainer gefahren? */
  const simUsed = useRef(false);
  const lastTick = useRef(0);
  /** halbe Sekunden seit der letzten Aufzeichnung */
  const halfTick = useRef(0);

  const elapsed = samples.length;
  const planT = elapsed + planOffset;
  const pos = isFree ? null : stepAt(workout, Math.min(planT, Math.max(0, total - 1)));
  const plan = isFree || planT >= total ? null : pos ? (stepPercentAt(pos.segment.step, pos.inStep) * ftp) / 100 : null;
  const target = plan === null ? null : Math.round((plan * intensity) / 100);
  const simMode = isFree && freeMode === "sim";
  const routeGradeNow = routeAt(route, route.profile.grade, virtual.distM) * 100;
  /** Effektive Steigung fuer den Trainer: Strecke + virtueller Gang (je Gang 0,6 %) */
  const effGrade = Math.max(-10, Math.min(20, routeGradeNow + (gear - 12) * 0.6));

  // Refs fuer den Takt (immer aktuelle Werte, ohne den Takt neu zu starten)
  const r = useRef({ status, target, idleSec, virtual, route, rider, samples, startedAt, planT, simMode, workout });
  r.current = { status, target, idleSec, virtual, route, rider, samples, startedAt, planT, simMode, workout };
  const finishRef = useRef<(auto: boolean) => Promise<RideRecord | null>>(async () => null);

  const workoutDone = workout.steps.length > 0 && planT >= total && elapsed > 0;
  useEffect(() => { if (workoutDone && !freeAfter && status === "running") setStatus("finished"); }, [workoutDone, freeAfter, status]);

  // Takt alle 0,5 s: virtuelle Strecke (Physik, Fahrbild) doppelt so oft – das Bild bekommt kleinere Tempo-Spruenge.
  // Aufzeichnung, Auto-Start/-Pause/-Ende weiter je volle Sekunde (1 Hz, wie in allen Dateien und Kennzahlen).
  // Verpasste Takte (gedrosselte Timer im Hintergrund) werden nachgetragen, damit keine Fahrzeit verloren geht.
  useEffect(() => {
    if (status === "idle" || status === "finished" || status === "paused") return;
    lastTick.current = Date.now();
    halfTick.current = 0;
    secStartM.current = virtRef.current.distM; // Ausrollen in der Pause zaehlt nicht in die naechste Sekunde
    const dt = TICK_MS / 1000;
    const id = setInterval(() => {
      const now = Date.now();
      // je Takt mindestens ein Schritt; laengere Luecken laut Uhr werden aufgefuellt (lastTick nie weit vor der Uhr)
      let n = Math.max(1, Math.round((now - lastTick.current) / TICK_MS));
      if (n > MAX_CATCHUP_SEC * TICKS_PER_SEC) { lastTick.current = now; n = 1; } // Ruhezustand o. ae.: nicht auffuellen
      else lastTick.current = Math.min(lastTick.current + n * TICK_MS, now + TICK_MS / 2);
      const l = freshLive(liveRef.current, now);
      const c = r.current;
      const pedal = isPedaling(l);
      if (c.status === "armed") {
        if (pedal) {
          frozen.current ??= { workout: c.workout, route: c.route };
          setStatus("running"); setStartedAt((s) => s ?? now); setIdleSec(0);
          halfTick.current = 0; secStartM.current = virtRef.current.distM;
        }
        return;
      }
      if (c.status === "running") {
        if (l.trainerId?.startsWith("sim-")) simUsed.current = true;
        let v = virtRef.current;
        const add: Sample[] = [];
        for (let k = 0; k < n; k++) {
          v = advanceVirtual(v, l.power, dt, c.route, c.rider);
          if (++halfTick.current < TICKS_PER_SEC) continue;
          halfTick.current = 0; // volle Sekunde: aufzeichnen
          // Tempo = in dieser Sekunde gefahrene Strecke (nicht der Momentwert am Sekundenende) → Summe passt zu Karte und Schildern
          const covered = Math.max(0, v.distM - secStartM.current);
          secStartM.current = v.distM;
          const ele = Math.round(routeAt(c.route, c.route.profile.ele, v.distM) * 10) / 10;
          const grade = Math.round(routeAt(c.route, c.route.profile.grade, v.distM) * 1000) / 10;
          add.push({ power: l.power, hr: l.hr, cadence: l.cadence, speed: Math.round(covered * 36) / 10, target: c.target ?? (c.simMode ? null : l.targetPower ?? null), ele, grade, planT: c.planT + add.length });
        }
        setVirtual(v);
        if (!add.length) return;
        setSamples((s) => s.concat(add));
        const secs = add.length;
        // Bergab rollen ohne Treten ist Fahren (keine Auto-Pause mitten in der Abfahrt – Welt und km laufen sonst auseinander)
        if (pedal || rollsDownhill(v.speedMs, routeAt(c.route, c.route.profile.grade, v.distM))) { if (c.idleSec) setIdleSec(0); }
        else if (c.idleSec + secs >= AUTO.pauseAfterSec) { setStatus("autoPaused"); setIdleSec(0); }
        else setIdleSec(c.idleSec + secs);
        return;
      }
      // autoPaused / confirmEnd: ausrollen lassen, bei Tritt sofort weiter
      let v = virtRef.current, secs = 0;
      for (let k = 0; k < n; k++) {
        v = advanceVirtual(v, 0, dt, c.route, c.rider);
        if (++halfTick.current >= TICKS_PER_SEC) { halfTick.current = 0; secs++; }
      }
      setVirtual(v);
      if (pedal) { setStatus("running"); setIdleSec(0); halfTick.current = 0; secStartM.current = v.distM; return; }
      if (!secs) return;
      const next = c.idleSec + secs;
      if (c.status === "autoPaused" && next >= AUTO.askAfterSec) { setStatus("confirmEnd"); setIdleSec(0); return; }
      if (c.status === "confirmEnd" && next >= AUTO.endAfterSec) { void finishRef.current(true); return; }
      setIdleSec(next);
    }, TICK_MS);
    return () => clearInterval(id);
  }, [status]);

  // Zwischenstand alle 30 s sichern; beim Schliessen waehrend der Fahrt nachfragen
  const hasRide = samples.length > 0 && status !== "idle";
  useEffect(() => {
    if (!hasRide) return;
    const save = () => {
      const c = r.current;
      if (c.samples.length < 30) return;
      const d: RideDraft = { savedAt: Date.now(), startedAt: c.startedAt ?? Date.now() - c.samples.length * 1000, samples: c.samples, workout: c.workout, route: { id: c.route.id, name: c.route.name }, simulated: simUsed.current };
      try { localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch { /* Speicher voll: Fahrt laeuft trotzdem weiter */ }
    };
    const id = setInterval(save, 30_000);
    const onUnload = (e: BeforeUnloadEvent) => { save(); e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", onUnload);
    return () => { clearInterval(id); window.removeEventListener("beforeunload", onUnload); };
  }, [hasRide]);

  // Befehle an den Trainer gelten erst als uebernommen, wenn er sie bestaetigt. Schlaegt einer fehl, wird nach 2 s neu gesendet.
  const [retry, setRetry] = useState(0);
  const sending = useRef(false);
  const retryLater = useCallback(() => { setTimeout(() => setRetry((n) => n + 1), 2000); }, []);

  // Workout-Ziel an den Trainer senden (ERG), auch schon im Bereit-Modus; Vergleich mit dem bestaetigten Wert
  useEffect(() => {
    if (status === "idle" || target === null || sending.current) return;
    const t = manager.get(live.trainerId ?? "");
    if (!isErgTrainer(t) || (t.info.values.targetPower === target && t.targetPower === target)) return;
    sending.current = true;
    // Erfolg: Effekt einmal neu pruefen (Ziel kann sich waehrend des Sendens geaendert haben); Fehler: in 2 s erneut
    t.setTargetPower(target)
      .then((ok) => { sending.current = false; if (ok === false) retryLater(); else setRetry((n) => n + 1); },
        () => { sending.current = false; retryLater(); });
  }, [status, target, live.trainerId, live.targetPower, manager, retry, retryLater]);

  // Freie Fahrt ERG: beim Losfahren das aktuelle Ziel einmal senden, damit der Trainer sicher im ERG-Modus ist
  useEffect(() => {
    if (!isFree || freeMode !== "erg" || status === "idle" || sending.current) return;
    const t = manager.get(live.trainerId ?? "");
    if (!isErgTrainer(t) || t.info.values.targetPower === t.targetPower) return;
    sending.current = true;
    t.setTargetPower(t.targetPower)
      .then((ok) => { sending.current = false; if (ok === false) retryLater(); }, () => { sending.current = false; retryLater(); });
  }, [isFree, freeMode, status, live.trainerId, live.targetPower, manager, retry, retryLater]);

  // Strecken-Modus: effektive Steigung an den Trainer (nur bei Aenderung ≥ 0,2 %)
  // Rollwiderstand und Cw des aktiven Rads mitsenden; Radwechsel sendet neu
  const sentGrade = useRef<number | null>(null);
  const sentParams = useRef(simParams);
  useEffect(() => {
    if (!simMode || status === "idle") { sentGrade.current = null; return; }
    const t = manager.get(live.trainerId ?? "");
    const g = Math.round(effGrade * 10) / 10;
    const paramsChanged = sentParams.current.crr !== simParams.crr || sentParams.current.cw !== simParams.cw;
    if (isSimModeTrainer(t) && (sentGrade.current === null || paramsChanged || Math.abs(g - sentGrade.current) >= 0.2)) {
      sentGrade.current = g;
      sentParams.current = simParams;
      const failed = () => { sentGrade.current = null; retryLater(); };
      t.setSimulation(g, simParams).then((ok) => { if (ok === false) failed(); }, failed);
    }
  }, [simMode, status, effGrade, live.trainerId, manager, simParams, retry, retryLater]);

  // Zurueck in ERG: aktuelles Ziel erneut setzen
  useEffect(() => {
    if (simMode) return;
    const t = manager.get(live.trainerId ?? "");
    if (isFree && isErgTrainer(t) && t.info.values.simGrade !== undefined) t.setTargetPower(t.targetPower).catch(() => {});
  }, [simMode, isFree, live.trainerId, manager]);

  const adjust = useCallback(async (delta: number, big = false) => {
    if (isFree) {
      const t = manager.get(liveRef.current.trainerId ?? "");
      if (isErgTrainer(t)) await t.setTargetPower(Math.max(0, t.targetPower + delta * (big ? 2.5 : 1)));
    } else setIntensity((i) => Math.max(50, Math.min(150, i + Math.sign(delta) * (big ? INTENSITY_BIG : INTENSITY_STEP))));
  }, [isFree, manager]);

  /** Start/Pause-Knopf bzw. Leertaste. */
  const toggle = useCallback(() => {
    setStatus((s) => {
      if (s === "idle") return "armed";
      if (s === "armed") return "idle";
      if (s === "running") return "paused";
      if (s === "paused" || s === "autoPaused" || s === "confirmEnd") { setIdleSec(0); return "running"; }
      return s;
    });
  }, []);

  const reset = useCallback(() => {
    frozen.current = null; simUsed.current = false; clearDraft(); setFreeAfter(false);
    setStatus("idle"); setSamples([]); setStartedAt(null); setIdleSec(0); setIntensity(100); setVirtual({ distM: 0, speedMs: 0 }); secStartM.current = 0; setPlanOffset(0);
  }, []);

  /** Haelt an – auch aus Auto-Pause/Nachfrage –, damit waehrend einer Rueckfrage nichts automatisch beendet und gespeichert wird. */
  const hold = useCallback(() => {
    setStatus((s) => (s === "running" || s === "autoPaused" || s === "confirmEnd" ? "paused" : s));
    setIdleSec(0);
  }, []);

  /** Workout geschafft → in derselben Fahrt frei weiterfahren (Strecke mit Gaengen; Watt-Lock per Modus-Taste) */
  const continueFree = useCallback(() => {
    if (r.current.status !== "finished") return;
    setFreeAfter(true); setFreeMode("sim"); setIdleSec(0); setStatus("running");
  }, []);

  /** Training beenden, ohne zu speichern (kein Tagebuch, keine Tropfen, kein Upload, keine Sicherung). */
  const discard = useCallback(() => { setLastFinished(null); reset(); }, [reset]);

  /** Springt an den Anfang des naechsten Blocks. */
  const skipBlock = useCallback(() => {
    if (isFree) return;
    const p = stepAt(workout, planT);
    if (p) setPlanOffset((o) => o + p.remaining);
  }, [isFree, workout, planT]);

  /**
   * Befehl ausfuehren (Tastatur, Zwift Controller). Gibt eine kurze Rueckmeldung fuer die Anzeige zurueck.
   * Wie in Zwift: im Workout (ERG) verschiebt Schalten die Intensitaet, in der freien Fahrt die Watt (ERG)
   * bzw. den virtuellen Gang (Strecke).
   */
  const command = useCallback((c: Command, repeat = false): string | null => {
    const big = c === "bigUp" || c === "bigDown";
    const dir = c === "shiftUp" || c === "bigUp" ? 1 : c === "shiftDown" || c === "bigDown" ? -1 : 0;
    if (dir !== 0) {
      if (!isFree) {
        const next = Math.max(50, Math.min(150, intensity + dir * (big ? INTENSITY_BIG : INTENSITY_STEP)));
        setIntensity(next);
        return plan === null ? `Intensität ${next} %` : `Intensität ${next} % · Ziel ${Math.round((plan * next) / 100)} W`;
      }
      if (freeMode === "sim") {
        const g = Math.max(1, Math.min(24, gear + dir * (big ? 3 : 1)));
        setGear(g);
        return `Gang ${g} / 24`;
      }
      const t = manager.get(liveRef.current.trainerId ?? "");
      if (isErgTrainer(t)) {
        // Watt-Lock: 1 W je Schaltschritt, gehalten 5-W-Spruenge, grosser Schritt 10 W
        const w = Math.max(WATT_LOCK_MIN, Math.min(WATT_LOCK_MAX, t.targetPower + dir * wattLockStep(big, repeat)));
        t.setTargetPower(w).then((ok) => { if (ok === false) retryLater(); }, () => retryLater());
        return `🔒 ${w} W`;
      }
      return null;
    }
    if (c === "startPause") { if (status === "finished") { continueFree(); return "Frei weiterfahren"; } toggle(); return null; }
    if (c === "back") { if (status === "confirmEnd" || status === "autoPaused" || status === "paused") { toggle(); return "Weiter"; } return null; }
    if (c === "nextBlock") { if (!isFree) { skipBlock(); return "Nächster Block"; } return null; }
    if (c === "toggleMode") {
      if (!isFree) return "Im Workout gelten die Watt des Trainings";
      if (freeMode === "erg") { setFreeMode("sim"); return "🔓 Watt-Lock aus · Strecke (Gänge)"; }
      const t = manager.get(liveRef.current.trainerId ?? "");
      if (!isErgTrainer(t)) return "Watt-Lock braucht einen steuerbaren Trainer";
      const tail = r.current.samples.slice(-3);
      const now = tail.length ? tail.reduce((a, x) => a + x.power, 0) / tail.length : liveRef.current.power;
      const w = wattLockStart(now, t.targetPower);
      setFreeMode("erg");
      t.setTargetPower(w).then((ok) => { if (ok === false) retryLater(); }, () => retryLater());
      return `🔒 Watt-Lock ${w} W`;
    }
    return null;
  }, [isFree, intensity, freeMode, gear, manager, toggle, status, skipBlock, plan, retryLater, continueFree]);

  /** Speichert die Fahrt (ab 30 s) und setzt zurueck. auto = durch Inaktivitaet beendet. Schlaegt das Speichern fehl, bleibt die Fahrt angehalten erhalten. */
  const finish = useCallback(async (auto = false): Promise<RideRecord | null> => {
    const c = r.current;
    // Workout bis zum Ende gefahren (auch mit uebersprungenen Bloecken oder danach frei weiter)?
    const completed = c.workout.steps.length > 0 && c.planT >= workoutDuration(c.workout);
    setStatus("idle");
    if (c.samples.length < 30) { reset(); return null; }
    setSaving(true); setSaveError(null);
    try {
      const rec = await saveRide({ streams: toStreams(c.samples), startedAt: c.startedAt ?? Date.now() - c.samples.length * 1000, profile, workout: c.workout, route: { id: c.route.id, name: c.route.name }, simulated: simUsed.current, execution: executionOf(c.workout, ftp, c.samples) });
      reset();
      setLastFinished(auto ? rec : null);
      opts.onFinished?.(rec, { completed });
      return rec;
    } catch (e) {
      setStatus("paused");
      setSaveError(`Speichern fehlgeschlagen: ${(e as Error).message || "unbekannter Fehler"}. Die Fahrt ist angehalten – bitte erneut „Beenden & speichern“.`);
      return null;
    } finally { setSaving(false); }
  }, [profile, ftp, reset, opts]);

  /** Unterbrochene Fahrt (Fenster geschlossen/Absturz) aus dem Zwischenstand speichern oder verwerfen */
  const recoverDraft = useCallback(async (keep: boolean) => {
    const d = draft;
    setDraft(null);
    if (!d || !keep) { if (status === "idle") clearDraft(); return null; }
    const rec = await saveRide({ streams: toStreams(d.samples), startedAt: d.startedAt, profile, workout: d.workout, route: d.route, simulated: d.simulated, execution: executionOf(d.workout, ftp, d.samples) });
    if (status === "idle") clearDraft();
    opts.onFinished?.(rec);
    return rec;
  }, [draft, profile, ftp, opts, status]);
  finishRef.current = finish;

  const maxHr = effectiveMaxHr(profile);
  const analysis = useMemo(() => {
    const s = toStreams(samples);
    const summary = summarizeRide(s, { ftp, weightKg: profile.weightKg, maxHr });
    return {
      summary,
      drops: sweatDrops(summary),
      compliance: targetCompliance(s.power, s.target),
      bests: meanMaxPower(s.power, [...LIVE_BEST_WINDOWS]),
    };
  }, [samples, ftp, profile.weightKg, maxHr]);

  // Bloecke: ein Durchlauf ueber die Samples (Zuordnung per Binaersuche), statt je Block alle Samples zu filtern
  const blocks: Block[] = useMemo(() => {
    const pw: number[][] = segments.map(() => []), tg: (number | null)[][] = segments.map(() => []);
    for (const x of samples) {
      let lo = 0, hi = segments.length - 1, idx = -1;
      while (lo <= hi) { const mid = (lo + hi) >> 1; if (segments[mid]!.startSec <= x.planT) { idx = mid; lo = mid + 1; } else hi = mid - 1; }
      if (idx >= 0 && x.planT < segments[idx]!.startSec + segments[idx]!.step.durationSec) { pw[idx]!.push(x.power); tg[idx]!.push(x.target); }
    }
    return segments.map((seg, i) => {
      const end = seg.startSec + seg.step.durationSec;
      const status: Block["status"] = planT >= end ? "done" : planT >= seg.startSec ? "current" : "upcoming";
      const compliance = status === "upcoming" ? null : pw[i]!.length ? targetCompliance(pw[i]!, tg[i]!) : 0;
      return { segment: seg, status, compliance, progress: status === "done" ? 1 : status === "current" ? (planT - seg.startSec) / seg.step.durationSec : 0 };
    });
  }, [segments, planT, samples]);

  const tail = samples.slice(-3);
  const recording = status === "running";
  const power3s = recording && tail.length ? tail.reduce((a, s) => a + s.power, 0) / tail.length : live.power;
  const current = isFree || workoutDone ? null : stepAt(workout, planT);

  // Rueckmeldung, ob der Trainer den Widerstand uebernommen hat (Anzeige im Fahrbild)
  const trainerDev = manager.get(live.trainerId ?? "");
  const requestedTarget = simMode ? null : isFree ? (isErgTrainer(trainerDev) ? trainerDev.targetPower : null) : target;
  const confirmedGrade = trainerDev?.info.values.simGrade;
  const trainerSync: "ok" | "pending" | "error" | null = !live.hasTrainer || status === "idle" ? null
    : live.trainerError ? "error"
    : simMode ? (confirmedGrade !== undefined && Math.abs(confirmedGrade - Math.round(effGrade * 10) / 10) < 0.25 ? "ok" : "pending")
    : requestedTarget === null ? null : live.targetPower === requestedTarget ? "ok" : "pending";

  return {
    workout, saveError, draft, recoverDraft, requestedTarget, trainerSync, trainerError: live.trainerError,
    freeAfter, continueFree,
    ftp, maxHr, live, status, elapsed, samples, analysis, power3s, target, intensity, isFree, total, saving, idleSec,
    workoutDone, blocks, current, virtual, route, lastFinished, bike, rider, planT, freeMode, gear, simMode, effGrade,
    targetCadence: isFree || workoutDone ? null : targetCadenceAt(workout, planT),
    plannedTarget: plan === null ? null : Math.round(plan),
    running: recording,
    toggle, reset, hold, discard, adjust, finish, setIntensity, skipBlock, command, setFreeMode, dismissFinished: () => setLastFinished(null),
  };
}
export type Ride = ReturnType<typeof useRide>;
