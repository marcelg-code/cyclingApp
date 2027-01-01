import { isRealRide, type RideRecord } from "./aggregate";
import { bestEffortsInRange } from "./bests";
import type { Achievement } from "./achievements";
import { EFFORT_WINDOWS, longEffortWindows } from "./ride";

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

// ---------- Fahrt-Details fuers Handy ----------
/**
 * Details einer Fahrt fuer die Web-Ansicht: Kennzahlen, Zeit je Leistungszone und Bestleistung je Intervall im Vergleich
 * zur Bestleistung der 90 Tage davor (zum Fahrtdatum, ohne die Fahrt selbst; Bestwerte zaehlen nur Indoor-Fahrten).
 * Sichtbar nur fuer dich selbst – bei in der Community geteilten Fahrten auch fuer verbundene Mitglieder (Server).
 * Nie: Gewicht, W/kg, FTP, GPS, Rohdaten. HF (Ø, Max, Zeit je HF-Zone) nur mit Freigabe. Simulator/Demo nie.
 */
/** Dieselben Dauern wie im Tagebuch: 5 s bis 90 min, dazu 120, 150, 180 … min, wenn die Fahrt so lang war */
export const detailWindows = (durationSec: number): number[] => [...EFFORT_WINDOWS, ...longEffortWindows(durationSec)];
/** HF fuers eigene Handy: mit „Herzfrequenz mitteilen“ oder mit freigegebenem HF-Verlauf (daraus ergeben sich die Werte ohnehin) */
export const hrForOwnPhone = (p: HrPrefs) => p.shareHr || (!!p.shareCurves && !!p.shareCurvesHr);
export interface HrPrefs { shareHr: boolean; shareCurves?: boolean; shareCurvesHr?: boolean }
/** Fahrten der letzten 12 Monate werden hochgeladen */
export const DETAIL_MAX_AGE_MS = 365 * 86_400_000;
/** Version des Formats – steigt sie, werden die Details neu hochgeladen */
export const DETAIL_VERSION = 2;
const DETAIL_LOOKBACK_MS = 90 * 86_400_000;

export interface RideEffort { sec: number; watts: number | null; best90: number | null }
export interface RideDetail {
  clientId: string; startedAt: number; name: string; category: string; kind: "indoor" | "outdoor" | "import"; app?: string;
  durationSec: number; distanceKm: number; gainM: number; workKj: number;
  avgPower: number; maxPower: number; np: number; if: number; tss: number; avgSpeed: number;
  avgCadence?: number; avgHr?: number; maxHr?: number;
  /** Sekunden je HF-Zone (Z1 … Z5) */
  hrZones?: number[];
  /** HF auch fuer Verbundene (nur mit „Herzfrequenz mitteilen“); nur gesetzt, wenn HF dabei ist */
  hrShared?: boolean;
  /** Outdoor ohne Leistungsmesser: Leistung aus dem Physikmodell geschaetzt */
  powerEstimated?: boolean;
  /** Sekunden je Leistungszone (Z1 … Z7) */
  zones: number[];
  efforts: RideEffort[];
  v: number;
}

export function rideDetail(r: RideRecord, rides: RideRecord[], p: HrPrefs): RideDetail | null {
  if (!isRealRide(r)) return null;
  const s = r.summary;
  const windows = detailWindows(s.durationSec);
  const prior = bestEffortsInRange(rides.filter((x) => x.id !== r.id), r.startedAt - DETAIL_LOOKBACK_MS, r.startedAt, windows);
  const w = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? null : Math.round(v));
  const d: RideDetail = {
    clientId: r.id, startedAt: r.startedAt, name: r.name.slice(0, 80), category: r.category,
    kind: r.source === "outdoor" ? "outdoor" : r.source === "import" ? "import" : "indoor",
    ...(r.source === "import" && r.external?.kind ? { app: r.external.kind === "zwift" ? "Zwift" : r.external.kind.slice(0, 20) } : {}),
    durationSec: Math.round(s.durationSec), distanceKm: r1(s.distanceKm), gainM: Math.round(s.elevation?.gainM ?? 0), workKj: Math.round(s.workKj ?? 0),
    avgPower: Math.round(s.avgPower), maxPower: Math.round(s.maxPower ?? 0), np: Math.round(s.np),
    if: Math.round((s.intensityFactor ?? 0) * 100) / 100, tss: Math.round(s.tss), avgSpeed: r1(s.avgSpeed ?? 0),
    zones: Array.from({ length: 7 }, (_, i) => Math.round(s.powerZoneSec?.[i] ?? 0)),
    efforts: windows.map((sec) => ({ sec, watts: w(s.bestEfforts?.[sec]), best90: w(prior[sec]?.watts) })),
    v: DETAIL_VERSION,
  };
  if (s.avgCadence) d.avgCadence = Math.round(s.avgCadence);
  if (hrForOwnPhone(p) && s.avgHr) {
    d.avgHr = Math.round(s.avgHr);
    if (s.maxHr) d.maxHr = Math.round(s.maxHr);
    if (s.hrZoneSec?.some((v) => v > 0)) d.hrZones = Array.from({ length: 5 }, (_, i) => Math.round(s.hrZoneSec[i] ?? 0));
    d.hrShared = p.shareHr;
  }
  if ((r as { outdoor?: { powerEstimated?: boolean } }).outdoor?.powerEstimated) d.powerEstimated = true;
  return d;
}
