import { countsForBests, isRealRide, type RideRecord } from "./aggregate";
import { REDUCED_INTENSITY } from "./effort";
import { bestEffortsLastDays, ftpFrom20Min } from "./bests";
import { currentFtp, ftpAt, localYmd, type UserProfile } from "./profile";

/**
 * Passt die eingetragene FTP noch? Alle Trainings, Zonen und TSS haengen an diesem Wert. Hoechstens ein Hinweis, wichtigster zuerst:
 *  1. noch nie bestimmt (Startwert der App) → FTP-Test zum Start
 *  2. Fahrten der letzten 6 Wochen belegen deutlich mehr (≥ 3 %) → Wert uebernehmen oder testen
 *  3. harte Trainings wurden mehrfach reduziert → FTP vermutlich zu hoch, neu testen
 *  4. letzter Stand aelter als 8 Wochen und seitdem trainiert → Test faellig
 */
export const FTP_TEST_EVERY_DAYS = 56;
export const FTP_ESTIMATE_DAYS = 42;
export type FtpHint =
  | { kind: "first"; ftp: number }
  | { kind: "higher"; ftp: number; estimate: number; basis: string; rideId: string }
  | { kind: "tooHigh"; ftp: number; intensity: number; rides: number }
  | { kind: "due"; ftp: number; weeks: number };

/** Startwert der App? Aeltere Profile haben keine Markierung: ein einziger Eintrag mit genau 200 W. */
export function ftpIsAssumed(p: Pick<UserProfile, "ftpHistory">): boolean {
  const h = p.ftpHistory;
  return !h.length || h.every((e) => e.assumed) || (h.length === 1 && h[0]!.watts === 200 && h[0]!.assumed === undefined);
}

/**
 * Import- oder Outdoor-Fahrt, die mit dem Startwert der App (200 W) gespeichert wurde, bevor die echte FTP eingetragen war:
 * liefert die FTP zum Fahrtdatum, mit der sie neu gerechnet werden soll, sonst null. In RideApp gefahrene Einheiten bleiben,
 * wie sie sind – dort galten die Zielwerte wirklich fuer diese FTP.
 */
export function placeholderFtpFix(r: Pick<RideRecord, "source" | "snapshot" | "startedAt">, p: UserProfile): number | null {
  if ((r.source !== "import" && r.source !== "outdoor") || r.snapshot.ftp !== 200) return null;
  if (ftpIsAssumed(p) || p.ftpHistory.some((e) => e.watts === 200 && !e.assumed)) return null;
  const ftp = ftpAt({ ...p, ftpHistory: p.ftpHistory.filter((e) => !e.assumed) }, r.startedAt);
  return ftp > 0 && ftp !== 200 ? ftp : null;
}

export interface FtpEstimate { watts: number; basis: string; rideId: string }
/** Vorsichtige Schaetzung aus echten Bestwerten: 95 % der besten 20 min oder die beste Stunde – was hoeher ist. */
export function estimateFtp(rides: RideRecord[], now: number, days = FTP_ESTIMATE_DAYS): FtpEstimate | null {
  const b = bestEffortsLastDays(rides.filter((r) => isRealRide(r) && countsForBests(r)), days, now, [1200, 3600]);
  const list: FtpEstimate[] = [];
  if (b[1200]) list.push({ watts: ftpFrom20Min(b[1200].watts), basis: `95 % deiner besten 20 min (${Math.round(b[1200].watts)} W)`, rideId: b[1200].rideId });
  if (b[3600]) list.push({ watts: Math.round(b[3600].watts), basis: "deine beste Stunde", rideId: b[3600].rideId });
  return list.sort((x, y) => y.watts - x.watts)[0] ?? null;
}

export function ftpHint(p: Pick<UserProfile, "ftpHistory">, rides: RideRecord[], now = Date.now()): FtpHint | null {
  const ftp = currentFtp(p as UserProfile);
  if (ftpIsAssumed(p)) return { kind: "first", ftp };
  const real = rides.filter((r) => isRealRide(r) && r.startedAt <= now);
  const est = estimateFtp(real, now);
  if (est && ftp > 0 && est.watts >= ftp * 1.03) return { kind: "higher", ftp, estimate: est.watts, basis: est.basis, rideId: est.rideId };
  const since = [...p.ftpHistory].sort((a, b) => a.date.localeCompare(b.date)).at(-1)!.date;
  const after = real.filter((r) => localYmd(r.startedAt) >= since).sort((a, b) => b.startedAt - a.startedAt);
  // nur harte Trainings mit gemessener Ausfuehrung; drei der letzten fuenf deutlich reduziert
  const hard = after.filter((r) => r.execution && !r.execution.estimated && r.execution.doneSec >= 600 && ["sweetspot", "threshold", "vo2max", "mixed"].includes(r.category)).slice(0, 5);
  const low = hard.filter((r) => r.execution!.intensity < REDUCED_INTENSITY);
  if (low.length >= 3) return { kind: "tooHigh", ftp, rides: low.length, intensity: Math.round(low.reduce((a, r) => a + r.execution!.intensity, 0) / low.length) };
  const [y, m, d] = since.split("-").map(Number), age = Math.floor((now - new Date(y!, m! - 1, d!).getTime()) / 86_400_000);
  if (age >= FTP_TEST_EVERY_DAYS && after.length >= 6) return { kind: "due", ftp, weeks: Math.floor(age / 7) };
  return null;
}

/** Neue FTP eintragen (ein Eintrag je Tag; der Startwert der App faellt weg, sobald es einen echten Wert gibt). */
export function withFtp(p: UserProfile, watts: number, date = localYmd()): UserProfile {
  const rest = ftpIsAssumed(p) ? [] : p.ftpHistory.filter((e) => e.date !== date);
  return { ...p, ftpHistory: [...rest, { date, watts: Math.round(watts), ...(Math.round(watts) === 200 ? { assumed: false } : {}) }].sort((a, b) => a.date.localeCompare(b.date)) };
}

/** Anteil (0..1) der Belastung der letzten 42 Tage, der nur geschaetzt ist (Outdoor ohne Leistungsmesser) */
export function estimatedLoadShare(rides: readonly RideRecord[], now = Date.now()): number {
  let all = 0, est = 0;
  for (const r of rides) {
    if (r.startedAt > now || r.startedAt < now - 42 * 86_400_000) continue;
    all += r.summary.tss;
    if (r.outdoor?.powerEstimated) est += r.summary.tss;
  }
  return all > 0 ? est / all : 0;
}
