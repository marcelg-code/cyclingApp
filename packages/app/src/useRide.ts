import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  activeBike, advanceVirtual, bikeSetup, currentFtp, effectiveMaxHr, meanMaxPower, routeAt, stepAt, stepPercentAt, summarizeRide, sweatDrops,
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
  const hr = hrs.find((d) => !d.id.startsWith("sim-")) ?? hrs[0];
  return {
    trainerId: trainer?.id,
    hasTrainer: !!trainer,
    hasHr: !!hr,
    power: trainer?.values.power ?? 0,
    cadence: trainer?.values.cadence ?? 0,
    speed: trainer?.values.speed ?? 0,
    targetPower: trainer?.values.targetPower as number | undefined,
    hr: hr?.values.heartRate ?? 0,
    /** Zeitpunkt der letzten Messwerte (fuer "veraltet" nach > 3 s) */
    trainerLastSeen: trainer?.lastSeen,
    hrLastSeen: hr?.lastSeen,
  };
}

/** Grenze, ab der Live-Werte als veraltet gelten (CLAUDE.md: > 3 s ohne Update). */
export const STALE_MS = 3000;
export const isStale = (lastSeen: number | undefined, now: number) => lastSeen !== undefined && now - lastSeen > STALE_MS;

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

export interface RideOptions { routeId: string; /** aufgeloeste Strecke (eingebaut oder eigene) */ route?: VirtualRoute; onFinished?: (rec: RideRecord) => void }

export function useRide(manager: DeviceManager, devices: DeviceInfo[], profile: UserProfile, workout: Workout, opts: RideOptions) {
  const ftp = currentFtp(profile);
  const live = useMemo(() => pickLive(devices), [devices]);
  const liveRef = useRef(live);
  liveRef.current = live;

  const isFree = workout.steps.length === 0;
  const total = workoutDuration(workout);
  const segments = useMemo(() => workoutSegments(workout), [workout]);
  const route = opts.route ?? virtualRoute(opts.routeId);
  const bike = activeBike(profile);
  const rider = useMemo(() => bikeSetup(bike, profile.weightKg), [bike, profile.weightKg]);

  const [status, setStatus] = useState<RideStatus>("idle");
  const [samples, setSamples] = useState<Sample[]>([]);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  /** Intensitaet in % der geplanten Workout-Leistung (100 = wie geplant) */
  const [intensity, setIntensity] = useState(100);
  /** Sekunden ohne Treten (running) bzw. in Pause/Nachfrage */
  const [idleSec, setIdleSec] = useState(0);
  const [virtual, setVirtual] = useState<VirtualState>({ distM: 0, speedMs: 0 });
  const [lastFinished, setLastFinished] = useState<RideRecord | null>(null);
  /** Uebersprungene Plan-Sekunden ("naechster Block") */
  const [planOffset, setPlanOffset] = useState(0);
  /** Freie Fahrt: ERG (feste Watt) oder Strecke (Widerstand folgt der Steigung, virtuelle Gaenge) */
  const [freeMode, setFreeMode] = useState<"erg" | "sim">("erg");
  const [gear, setGear] = useState(12);

  const elapsed = samples.length;
  const planT = elapsed + planOffset;
  const pos = isFree ? null : stepAt(workout, Math.min(planT, Math.max(0, total - 1)));
  const plan = isFree || planT >= total ? null : pos ? (stepPercentAt(pos.segment.step, pos.inStep) * ftp) / 100 : null;
  const target = plan === null ? null : Math.round((plan * intensity) / 100);
  const simMode = isFree && freeMode === "sim";
  const routeGradeNow = routeAt(route, route.profile.grade, virtual.distM) * 100;
  /** Effektive Steigung fuer den Trainer: Strecke + virtueller Gang (je Gang 0,6 %) */
  const effGrade = Math.max(-10, Math.min(20, routeGradeNow + (gear - 12) * 0.6));

  // Refs fuer den 1-Hz-Takt (immer aktuelle Werte, ohne den Takt neu zu starten)
  const r = useRef({ status, target, idleSec, virtual, route, rider, samples, startedAt, planT });
  r.current = { status, target, idleSec, virtual, route, rider, samples, startedAt, planT };
  const finishRef = useRef<(auto: boolean) => Promise<RideRecord | null>>(async () => null);

  const workoutDone = !isFree && planT >= total && elapsed > 0;
  useEffect(() => { if (workoutDone && status === "running") setStatus("finished"); }, [workoutDone, status]);

  // 1-Hz-Takt: Aufzeichnung, Auto-Start/-Pause/-Ende, virtuelle Strecke
  useEffect(() => {
    if (status === "idle" || status === "finished" || status === "paused") return;
    const id = setInterval(() => {
      const l = liveRef.current;
      const c = r.current;
      const pedal = isPedaling(l);
      if (c.status === "armed") {
        if (pedal) { setStatus("running"); setStartedAt((s) => s ?? Date.now()); setIdleSec(0); }
        return;
      }
      if (c.status === "running") {
        const v = advanceVirtual(c.virtual, l.power, 1, c.route, c.rider);
        setVirtual(v);
        const ele = Math.round(routeAt(c.route, c.route.profile.ele, v.distM) * 10) / 10;
        const grade = Math.round(routeAt(c.route, c.route.profile.grade, v.distM) * 1000) / 10;
        setSamples((s) => [...s, { power: l.power, hr: l.hr, cadence: l.cadence, speed: Math.round(v.speedMs * 36) / 10, target: c.target ?? (simMode ? null : l.targetPower ?? null), ele, grade, planT: c.planT }]);
        if (pedal) { if (c.idleSec) setIdleSec(0); }
        else if (c.idleSec + 1 >= AUTO.pauseAfterSec) { setStatus("autoPaused"); setIdleSec(0); }
        else setIdleSec(c.idleSec + 1);
        return;
      }
      // autoPaused / confirmEnd: ausrollen lassen, bei Tritt sofort weiter
      setVirtual(advanceVirtual(c.virtual, 0, 1, c.route, c.rider));
      if (pedal) { setStatus("running"); setIdleSec(0); return; }
      const next = c.idleSec + 1;
      if (c.status === "autoPaused" && next >= AUTO.askAfterSec) { setStatus("confirmEnd"); setIdleSec(0); return; }
      if (c.status === "confirmEnd" && next >= AUTO.endAfterSec) { void finishRef.current(true); return; }
      setIdleSec(next);
    }, 1000);
    return () => clearInterval(id);
  }, [status]);

  // Workout-Ziel an den Trainer senden (ERG), auch schon im Bereit-Modus
  useEffect(() => {
    if (status === "idle" || target === null) return;
    const t = manager.get(live.trainerId ?? "");
    if (isErgTrainer(t) && t.targetPower !== target) void t.setTargetPower(target);
  }, [status, target, live.trainerId, manager]);

  // Strecken-Modus: effektive Steigung an den Trainer (nur bei Aenderung ≥ 0,2 %)
  const sentGrade = useRef<number | null>(null);
  useEffect(() => {
    if (!simMode || status === "idle") { sentGrade.current = null; return; }
    const t = manager.get(live.trainerId ?? "");
    const g = Math.round(effGrade * 10) / 10;
    if (isSimModeTrainer(t) && (sentGrade.current === null || Math.abs(g - sentGrade.current) >= 0.2)) {
      sentGrade.current = g;
      void t.setSimulation(g);
    }
  }, [simMode, status, effGrade, live.trainerId, manager]);

  // Zurueck in ERG: aktuelles Ziel erneut setzen
  useEffect(() => {
    if (simMode) return;
    const t = manager.get(live.trainerId ?? "");
    if (isFree && isErgTrainer(t) && t.info.values.simGrade !== undefined) void t.setTargetPower(t.targetPower);
  }, [simMode, isFree, live.trainerId, manager]);

  const adjust = useCallback(async (delta: number, big = false) => {
    if (isFree) {
      const t = manager.get(liveRef.current.trainerId ?? "");
      if (isErgTrainer(t)) await t.setTargetPower(Math.max(0, t.targetPower + delta * (big ? 2.5 : 1)));
    } else setIntensity((i) => Math.max(50, Math.min(150, i + Math.sign(delta) * (big ? 5 : 1))));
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
    setStatus("idle"); setSamples([]); setStartedAt(null); setIdleSec(0); setIntensity(100); setVirtual({ distM: 0, speedMs: 0 }); setPlanOffset(0);
  }, []);

  /** Haelt an – auch aus Auto-Pause/Nachfrage –, damit waehrend einer Rueckfrage nichts automatisch beendet und gespeichert wird. */
  const hold = useCallback(() => {
    setStatus((s) => (s === "running" || s === "autoPaused" || s === "confirmEnd" ? "paused" : s));
    setIdleSec(0);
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
  const command = useCallback((c: Command): string | null => {
    const big = c === "bigUp" || c === "bigDown";
    const dir = c === "shiftUp" || c === "bigUp" ? 1 : c === "shiftDown" || c === "bigDown" ? -1 : 0;
    if (dir !== 0) {
      if (!isFree) {
        const next = Math.max(50, Math.min(150, intensity + dir * (big ? 5 : 1)));
        setIntensity(next);
        return `Intensität ${next} %`;
      }
      if (freeMode === "sim") {
        const g = Math.max(1, Math.min(24, gear + dir * (big ? 3 : 1)));
        setGear(g);
        return `Gang ${g} / 24`;
      }
      const t = manager.get(liveRef.current.trainerId ?? "");
      if (isErgTrainer(t)) {
        const w = Math.max(0, t.targetPower + dir * (big ? 25 : 10));
        void t.setTargetPower(w);
        return `Ziel ${w} W`;
      }
      return null;
    }
    if (c === "startPause") { toggle(); return null; }
    if (c === "back") { if (status === "confirmEnd" || status === "autoPaused" || status === "paused") { toggle(); return "Weiter"; } return null; }
    if (c === "nextBlock") { if (!isFree) { skipBlock(); return "Nächster Block"; } return null; }
    if (c === "toggleMode") {
      if (!isFree) return "Im Workout immer ERG";
      const m = freeMode === "erg" ? "sim" : "erg";
      setFreeMode(m);
      return m === "sim" ? "Strecken-Modus (Gänge)" : "ERG-Modus";
    }
    return null;
  }, [isFree, intensity, freeMode, gear, manager, toggle, status, skipBlock]);

  /** Speichert die Fahrt (ab 30 s) und setzt zurueck. auto = durch Inaktivitaet beendet. */
  const finish = useCallback(async (auto = false): Promise<RideRecord | null> => {
    const c = r.current;
    setStatus("idle");
    if (c.samples.length < 30) { reset(); return null; }
    setSaving(true);
    try {
      const rec = await saveRide({ streams: toStreams(c.samples), startedAt: c.startedAt ?? Date.now() - c.samples.length * 1000, profile, workout, route: { id: c.route.id, name: c.route.name } });
      reset();
      setLastFinished(auto ? rec : null);
      opts.onFinished?.(rec);
      return rec;
    } finally { setSaving(false); }
  }, [profile, workout, reset, opts]);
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

  const blocks: Block[] = useMemo(() => segments.map((seg) => {
    const end = seg.startSec + seg.step.durationSec;
    const status: Block["status"] = planT >= end ? "done" : planT >= seg.startSec ? "current" : "upcoming";
    let compliance: number | null = null;
    if (status !== "upcoming") {
      const part = samples.filter((x) => x.planT >= seg.startSec && x.planT < end);
      compliance = part.length ? targetCompliance(part.map((x) => x.power), part.map((x) => x.target)) : 0;
    }
    return { segment: seg, status, compliance, progress: status === "done" ? 1 : status === "current" ? (planT - seg.startSec) / seg.step.durationSec : 0 };
  }), [segments, planT, samples]);

  const tail = samples.slice(-3);
  const recording = status === "running";
  const power3s = recording && tail.length ? tail.reduce((a, s) => a + s.power, 0) / tail.length : live.power;
  const current = isFree || workoutDone ? null : stepAt(workout, planT);

  return {
    ftp, maxHr, live, status, elapsed, samples, analysis, power3s, target, intensity, isFree, total, saving, idleSec,
    workoutDone, blocks, current, virtual, route, lastFinished, bike, rider, planT, freeMode, gear, simMode, effGrade,
    targetCadence: isFree || workoutDone ? null : targetCadenceAt(workout, planT),
    plannedTarget: plan === null ? null : Math.round(plan),
    running: recording,
    toggle, reset, hold, discard, adjust, finish, setIntensity, skipBlock, command, setFreeMode, dismissFinished: () => setLastFinished(null),
  };
}
export type Ride = ReturnType<typeof useRide>;
