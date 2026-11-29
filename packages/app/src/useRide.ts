import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { currentFtp, flattenSteps, mean, normalizedPower, targetPowerAt, workoutDuration, type UserProfile, type Workout } from "@rideapp/core";
import { isErgTrainer, type DeviceInfo, type DeviceManager } from "@rideapp/devices";

export interface Sample { power: number; hr: number; cadence: number; speed: number; target: number | null }
export type FlatStep = ReturnType<typeof flattenSteps>[number];

export const stepPercent = (s: FlatStep) => (s.type === "steady" ? s.percentFtp : (s.fromPercent + s.toPercent) / 2);

export function stepAt(w: Workout, t: number) {
  const steps = flattenSteps(w.steps);
  let start = 0;
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i]!;
    if (t < start + s.durationSec) return { step: s, remaining: start + s.durationSec - t, next: steps[i + 1] ?? null };
    start += s.durationSec;
  }
  return null;
}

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

  const toggle = useCallback(() => { if (!finished) setRunning((r) => !r); }, [finished]);
  const reset = useCallback(() => { setRunning(false); setSamples([]); setOffset(0); }, []);

  const stats = useMemo(() => {
    if (!samples.length) return { avgPower: 0, np: 0, kj: 0, km: 0, avgHr: 0, maxPower: 0 };
    const pw = samples.map((s) => s.power);
    const hrs = samples.filter((s) => s.hr > 0).map((s) => s.hr);
    return {
      avgPower: mean(pw), np: normalizedPower(pw), maxPower: Math.max(...pw),
      kj: pw.reduce((a, b) => a + b, 0) / 1000,
      km: samples.reduce((a, s) => a + s.speed, 0) / 3600,
      avgHr: hrs.length ? mean(hrs) : 0,
    };
  }, [samples]);

  const tail = samples.slice(-3);
  const power3s = running && tail.length ? mean(tail.map((s) => s.power)) : live.power;

  return {
    ftp, live, running, elapsed, samples, stats, power3s, target, offset, isFree, total, finished,
    current: isFree ? null : stepAt(workout, elapsed),
    toggle, reset, adjust,
  };
}
export type Ride = ReturnType<typeof useRide>;
