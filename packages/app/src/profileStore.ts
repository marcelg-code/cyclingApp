import { defaultProfile, type UserProfile } from "@rideapp/core";

const KEY = "rideapp.profile.v1";

export function saveProfile(p: UserProfile) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* Speicher nicht verfuegbar */ }
}

export function loadProfile(): UserProfile {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as UserProfile;
  } catch { /* ignorieren */ }
  const p = defaultProfile();
  saveProfile(p);
  return p;
}

/** Setzt die FTP fuer heute (ersetzt einen Eintrag von heute, sonst neuer Eintrag). */
export function withFtp(p: UserProfile, watts: number): UserProfile {
  const today = new Date().toISOString().slice(0, 10);
  const rest = p.ftpHistory.filter((e) => e.date !== today);
  return { ...p, ftpHistory: [...rest, { date: today, watts }] };
}
