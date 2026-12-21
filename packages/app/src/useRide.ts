import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  currentFtp, effectiveMaxHr, stepAt, summarizeRide, sweatDrops, targetCadenceAt, targetCompliance, targetPowerAt,
  trailingAverages, workoutDuration, type RideRecord, type RideStreams, type UserProfile, type Workout,
} from "@rideapp/core";
import { isErgTrainer, type DeviceInfo, type DeviceManager } from "@rideapp/devices";
import { saveRide } from "./db";

export interface Sample { power: number; hr: number; cadence: number; speed: number; target: number | null }

/** Fenster fuer die Live-Durchschnitte links im Fahr-Dashboard. */
export const LIVE_WINDOWS = [3, 15, 60, 300, 600, 1200, 3600, 5400] as const;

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
  };
}

export function toStreams(samples: Sample[]): RideStreams {
  return {
    power: samples.map((s) => s.power), hr: samples.map((s) => s.hr), cadence: samples.map((s) => s.cadence),
    speed: samples.map((s) => s.speed), target: samples.map((s) => s.target),
  };
}

export function useRide(manager: DeviceManager, devices: DeviceInfo[], profile: UserProfile, workout: Workout) {
  const ftp = currentFtp(profile);
  const live = useMemo(() => pickLive(devices), [devices]);
  const liveRef = useRef(live);
  liveRef.current = live;

  const isFree = workout.steps.length === 0;
  const total = workoutDuration(workout);
  const [running, setRunning] = useState(false);
  const [offset, setOffset] = useState(0);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const elapsed = samples.length; // Fahrzeit = Anzahl aufgezeichneter Sekunden
  const plan = isFree ? null : targetPowerAt(workout, elapsed, ftp);
  const target = plan === null ? null : Math.max(0, plan + offset);
  const targetRef = useRef(target);
  targetRef.current = target;
  const finished = !isFree && elapsed >= total && elapsed > 0;

  // 1-Hz-Aufzeichnung
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      const l = liveRef.current;
      setSamples((s) => [...s, { power: l.power, hr: l.hr, cadence: l.cadence, speed: l.speed, target: targetRef.current ?? l.targetPower ?? null }]);
    }, 1000);
    return () => clearInterval(id);
  }, [running]);

  // Workout-Ziel an den Trainer senden (ERG)
  useEffect(() => {
    if (!running || target === null) return;
    const t = manager.get(live.trainerId ?? "");
    if (isErgTrainer(t) && t.targetPower !== target) void t.setTargetPower(target);
  }, [running, target, live.trainerId, manager]);

  useEffect(() => { if (running && finished) setRunning(false); }, [running, finished]);

  const adjust = useCallback(async (delta: number) => {
    if (isFree) {
      const t = manager.get(liveRef.current.trainerId ?? "");
      if (isErgTrainer(t)) await t.setTargetPower(Math.max(0, t.targetPower + delta));
    } else setOffset((o) => o + delta);
  }, [isFree, manager]);

  const toggle = useCallback(() => {
    if (finished) return;
    setStartedAt((s) => s ?? Date.now());
    setRunning((r) => !r);
  }, [finished]);
  const reset = useCallback(() => { setRunning(false); setSamples([]); setOffset(0); setStartedAt(null); }, []);

  /** Speichert die Fahrt (ab 30 s) und setzt die Session zurueck. */
  const finish = useCallback(async (): Promise<RideRecord | null> => {
    setRunning(false);
    if (samples.length < 30) { reset(); return null; }
    setSaving(true);
    try {
      const rec = await saveRide({ streams: toStreams(samples), startedAt: startedAt ?? Date.now() - samples.length * 1000, profile, workout });
      reset();
      return rec;
    } finally { setSaving(false); }
  }, [samples, startedAt, profile, workout, reset]);

  const maxHr = effectiveMaxHr(profile);
  const analysis = useMemo(() => {
    const s = toStreams(samples);
    const summary = summarizeRide(s, { ftp, weightKg: profile.weightKg, maxHr });
    return {
      summary,
      drops: sweatDrops(summary),
      compliance: targetCompliance(s.power, s.target),
      averages: trailingAverages(s.power, LIVE_WINDOWS),
    };
  }, [samples, ftp, profile.weightKg, maxHr]);

  const tail = samples.slice(-3);
  const power3s = running && tail.length ? tail.reduce((a, s) => a + s.power, 0) / tail.length : live.power;

  return {
    ftp, maxHr, live, running, elapsed, samples, analysis, power3s, target, offset, isFree, total, finished, saving,
    targetCadence: isFree ? null : targetCadenceAt(workout, elapsed),
    current: isFree ? null : stepAt(workout, elapsed),
    toggle, reset, adjust, finish,
  };
}
export type Ride = ReturnType<typeof useRide>;
