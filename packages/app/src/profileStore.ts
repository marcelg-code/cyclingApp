import { defaultProfile, localYmd, type UserProfile } from "@rideapp/core";

const KEY = "rideapp.profile.v1";

export function saveProfile(p: UserProfile) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* Speicher nicht verfuegbar */ }
}

export function loadProfile(): UserProfile {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const v = JSON.parse(raw) as Partial<UserProfile> | null;
      // Grundform pruefen: ein kaputter Eintrag darf den Start nicht verhindern
      if (v && typeof v === "object" && !Array.isArray(v)) {
        const d = defaultProfile();
        const ftpOk = Array.isArray(v.ftpHistory) && v.ftpHistory.length > 0 && v.ftpHistory.every((e) => e && typeof e.date === "string" && Number.isFinite(e.watts) && e.watts > 0);
        return {
          ...d, ...v,
          id: typeof v.id === "string" && v.id ? v.id : d.id,
          name: typeof v.name === "string" ? v.name : d.name,
          weightKg: Number.isFinite(v.weightKg) && v.weightKg! > 20 && v.weightKg! < 300 ? v.weightKg! : d.weightKg,
          ftpHistory: ftpOk ? v.ftpHistory! : d.ftpHistory,
          bikes: Array.isArray(v.bikes) ? v.bikes : undefined,
        } as UserProfile;
      }
    }
  } catch { /* ignorieren */ }
  const p = defaultProfile();
  saveProfile(p);
  return p;
}

/** Setzt die FTP fuer heute (ersetzt einen Eintrag von heute, sonst neuer Eintrag). */
export function withFtp(p: UserProfile, watts: number): UserProfile {
  const today = localYmd();
  const rest = p.ftpHistory.filter((e) => e.date !== today);
  return { ...p, ftpHistory: [...rest, { date: today, watts }] };
}
