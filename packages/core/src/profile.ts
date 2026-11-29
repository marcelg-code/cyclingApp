export interface FtpEntry {
  date: string; // ISO
  watts: number;
}

export interface UserProfile {
  id: string; // fuer spaeteren Multiplayer von Anfang an
  name: string;
  weightKg: number;
  heightCm?: number;
  bikeWeightKg: number;
  maxHr?: number;
  restHr?: number;
  ftpHistory: FtpEntry[];
  cda: number; // m^2
  crr: number;
}

export const defaultProfile = (): UserProfile => ({
  id: crypto.randomUUID(),
  name: "Fahrer",
  weightKg: 75,
  bikeWeightKg: 9,
  ftpHistory: [{ date: new Date().toISOString().slice(0, 10), watts: 200 }],
  cda: 0.32,
  crr: 0.004,
});

export function currentFtp(p: UserProfile): number {
  const sorted = [...p.ftpHistory].sort((a, b) => a.date.localeCompare(b.date));
  return sorted[sorted.length - 1]?.watts ?? 0;
}

export function wattsPerKg(watts: number, weightKg: number): number {
  return weightKg > 0 ? watts / weightKg : 0;
}
