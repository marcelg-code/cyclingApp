import { isRealRide, type RideRecord } from "./aggregate";
import type { Achievement } from "./achievements";

/**
 * Community: Was darf eine geteilte Fahrt bzw. ein geteilter Erfolg enthalten? (reine Funktionen, ohne IO)
 * Grundsatz: nur Zusammenfassungen – keine Rohdaten, keine GPS-Spur, kein Gewicht. HF und W/kg nur auf ausdruecklichen Wunsch
 * (HF = Gesundheitsdaten; W/kg zusammen mit Watt verraet das Gewicht).
 */
export interface CommunityPrefs {
  /** Fahrten in die Community teilen */
  shareRides: boolean;
  /** Erfolge (Bestwerte, Level, Wochenziel, Meilensteine) teilen */
  shareAchievements: boolean;
  /** Herzfrequenz mitteilen */
  shareHr: boolean;
  /** W/kg mitteilen (macht das Gewicht ableitbar) */
  shareWkg: boolean;
  /** importierte Fahrten (Zwift u. a.) ebenfalls teilen */
  shareImported: boolean;
}
export const DEFAULT_COMMUNITY_PREFS: CommunityPrefs = { shareRides: false, shareAchievements: false, shareHr: false, shareWkg: false, shareImported: false };

export interface SharedActivity {
  clientId: string;
  startedAt: number;
  name: string;
  category: string;
  /** live = mit RideApp indoor, outdoor, import (z. B. Zwift) */
  kind: "indoor" | "outdoor" | "import";
  app?: string;
  durationSec: number;
  distanceKm: number;
  gainM: number;
  avgPower: number;
  np: number;
  tss: number;
  drops: number;
  avgHr?: number;
  wkg?: number;
}

export interface SharedAchievement { key: string; at: number; kind: string; icon: string; title: string; detail?: string }

/** Erfolge werden nur geteilt, wenn sie frisch sind – kein Nachfluten alter Erfolge (z. B. nach einem Import). */
export const SHARE_ACHIEVEMENT_MAX_AGE_MS = 7 * 86_400_000;

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Fahrt → teilbare Zusammenfassung (null = darf nicht geteilt werden). */
export function shareableActivity(r: RideRecord, p: CommunityPrefs): SharedActivity | null {
  if (!isRealRide(r)) return null;
  if (r.source === "import" && !p.shareImported) return null;
  const s = r.summary;
  const a: SharedActivity = {
    clientId: r.id, startedAt: r.startedAt, name: r.name.slice(0, 80), category: r.category,
    kind: r.source === "outdoor" ? "outdoor" : r.source === "import" ? "import" : "indoor",
    ...(r.source === "import" && r.external?.kind ? { app: r.external.kind === "zwift" ? "Zwift" : r.external.kind.slice(0, 20) } : {}),
    durationSec: Math.round(s.durationSec), distanceKm: r1(s.distanceKm), gainM: Math.round(s.elevation?.gainM ?? 0),
    avgPower: Math.round(s.avgPower), np: Math.round(s.np), tss: Math.round(s.tss), drops: Math.round(r.drops),
  };
  if (p.shareHr && s.avgHr) a.avgHr = Math.round(s.avgHr);
  if (p.shareWkg && r.snapshot.weightKg > 0) a.wkg = Math.round((s.avgPower / r.snapshot.weightKg) * 100) / 100;
  return a;
}

/** Erfolg → teilbar (nur frische Erfolge). */
export function shareableAchievement(a: Achievement, now = Date.now()): SharedAchievement | null {
  if (now - a.at > SHARE_ACHIEVEMENT_MAX_AGE_MS) return null;
  return { key: a.key, at: a.at, kind: a.kind, icon: a.icon, title: a.title, ...(a.detail ? { detail: a.detail } : {}) };
}
