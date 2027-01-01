import { isRealRide, totals, type RideRecord } from "./aggregate";
import { statsBests, type StatsBests } from "./bests";
import { funUnit, levelFor, mountain, type FunUnit } from "./gamification";
import type { PlanDigest } from "./planAgenda";
import type { UserProfile } from "./profile";

/**
 * Persoenliche Statistik fuer die Web-Ansicht am Handy (privat, nur fuer das Mitglied selbst):
 * Tagessummen je Indoor/Outdoor plus Level und die im Profil gewaehlten Einheiten.
 * Die Zeitraeume (Gesamt / 90 / 7 Tage) rechnet die Web-Ansicht zum jeweiligen Tag – so bleiben sie aktuell,
 * auch wenn die App ein paar Tage nicht laeuft. Dazu Bestwerte (Watt, Datum, Fahrt-ID). Dazu die naechsten Einheiten des Trainingsplans
 * (planDigest.ts). Zeit je HF-Zone nur mit Freigabe und nur fuer die Wochen, die die Web-Ansicht zeigt. Kein Gewicht, keine W/kg, kein GPS.
 */
export const STATS_VERSION = 5;
/** HF-Zonen nur fuer so viele Tage zurueck (die Wochenkarte blaettert 52 Wochen zurueck) */
export const STATS_HR_DAYS = 53 * 7;
/** Hoechstens so viele Tage (≈ 15 Jahre mit Fahrten) */
export const STATS_MAX_DAYS = 5500;

export interface StatsDay {
  /** lokales Datum JJJJ-MM-TT */
  d: string;
  /** i = Indoor (inkl. Importe wie Zwift), o = Outdoor */
  k: "i" | "o";
  /** Fahrten */
  n: number;
  /** Fahrzeit s */
  sec: number;
  km: number;
  /** Hoehenmeter */
  hm: number;
  /** mechanische Arbeit kJ (≈ kcal) */
  kj: number;
  /** Trainingsbelastung (TSS, ab v2) – fuer Fitness/Ermuedung */
  tss?: number;
  /** Sekunden je Leistungszone Z1–Z7 (ab v2, nur wenn Leistungsdaten vorliegen) */
  z?: number[];
  /** Sekunden je HF-Zone Z1–Z5 (ab v5, nur mit HF-Freigabe) */
  hz?: number[];
}
export interface StatsUnit { singular: string; plural: string; icon: string; basis: "kcal" | "kwh"; per: number }
export interface StatsMountain { name: string; heightM: number; icon: string }
export interface PersonalStats {
  v: number;
  level: number; title: string; drops: number; progress: number; toNext: number;
  fun: StatsUnit[];
  mountain: StatsMountain;
  days: StatsDay[];
  /** Wochenziel aus dem Profil (ab v2) */
  goal?: StatsGoal;
  /** Bestwerte je Dauer (ab v3) */
  bests?: StatsBests[];
  /** laufender Trainingsplan: naechste Einheiten (ab v4) */
  plan?: PlanDigest;
}
export interface StatsGoal { metric: "hours" | "km" | "tss"; value: number }

const dayKey = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const unit = (u: FunUnit): StatsUnit => ({ singular: u.singular, plural: u.plural, icon: u.icon, basis: u.basis, per: u.per });
const r1 = (v: number) => Math.round(v * 10) / 10;

/** Level wie in der App (alle Fahrten); Tagessummen nur aus echten Fahrten (keine Demo-/Simulator-Fahrten). */
export function personalStats(rides: RideRecord[], profile: Pick<UserProfile, "funUnit" | "funUnit2" | "mountain" | "weeklyGoal">, now = Date.now(), plan: PlanDigest | null = null, o: { hr?: boolean } = {}): PersonalStats {
  const lvl = levelFor(totals(rides).drops);
  const map = new Map<string, StatsDay>();
  for (const r of rides) {
    if (!isRealRide(r)) continue;
    const k: StatsDay["k"] = r.source === "outdoor" ? "o" : "i";
    const key = `${dayKey(r.startedAt)}|${k}`;
    const d = map.get(key) ?? { d: dayKey(r.startedAt), k, n: 0, sec: 0, km: 0, hm: 0, kj: 0, tss: 0 };
    d.n++; d.sec += r.summary.durationSec; d.km += r.summary.distanceKm; d.hm += r.summary.elevation?.gainM ?? 0; d.kj += r.summary.workKj ?? 0;
    d.tss! += r.summary.tss ?? 0;
    const zs = r.summary.powerZoneSec;
    if (zs?.some((v) => v > 0)) { d.z ??= [0, 0, 0, 0, 0, 0, 0]; for (let i = 0; i < 7; i++) d.z[i]! += zs[i] ?? 0; }
    const hs = r.summary.hrZoneSec;
    if (o.hr && r.startedAt >= now - STATS_HR_DAYS * 86_400_000 && hs?.some((v) => v > 0)) { d.hz ??= [0, 0, 0, 0, 0]; for (let i = 0; i < 5; i++) d.hz[i]! += hs[i] ?? 0; }
    map.set(key, d);
  }
  const days = [...map.values()].map((d) => ({
    ...d, sec: Math.round(d.sec), km: r1(d.km), hm: Math.round(d.hm), kj: Math.round(d.kj), tss: Math.round(d.tss ?? 0),
    ...(d.z ? { z: d.z.map((v) => Math.round(v)) } : {}),
    ...(d.hz ? { hz: d.hz.map((v) => Math.round(v)) } : {}),
  }))
    .sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : a.k < b.k ? -1 : 1)).slice(0, STATS_MAX_DAYS);
  const u1 = funUnit(profile.funUnit ?? "brezn"), u2 = funUnit(profile.funUnit2 ?? "phone");
  const m = mountain(profile.mountain);
  const bests = statsBests(rides, now, dayKey);
  return {
    v: STATS_VERSION, level: lvl.level, title: lvl.title, drops: Math.round(totals(rides).drops), progress: Math.round(lvl.progress * 1000) / 1000, toNext: Math.round(lvl.toNext),
    fun: u1.id === u2.id ? [unit(u1)] : [unit(u1), unit(u2)],
    mountain: { name: m.name, heightM: m.heightM, icon: m.icon },
    days,
    ...(profile.weeklyGoal && profile.weeklyGoal.value > 0 ? { goal: { metric: profile.weeklyGoal.metric, value: profile.weeklyGoal.value } } : {}),
    ...(bests.length ? { bests } : {}),
    ...(plan ? { plan } : {}),
  };
}

export interface StatsSum { n: number; sec: number; km: number; hm: number; kj: number }
/** Summe ab Datum (inklusive, JJJJ-MM-TT) – optional nur Indoor/Outdoor. Fuer Tests und die Web-Ansicht gleich gerechnet. */
export function sumStats(days: StatsDay[], from: string | null, kind?: StatsDay["k"]): StatsSum {
  const s: StatsSum = { n: 0, sec: 0, km: 0, hm: 0, kj: 0 };
  for (const d of days) {
    if ((from && d.d < from) || (kind && d.k !== kind)) continue;
    s.n += d.n; s.sec += d.sec; s.km += d.km; s.hm += d.hm; s.kj += d.kj;
  }
  return s;
}
