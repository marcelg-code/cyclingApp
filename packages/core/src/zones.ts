/** Coggan-Leistungszonen, obere Grenzen in % FTP (Z7 offen). */
const POWER_UPPER = [0.55, 0.75, 0.9, 1.05, 1.2, 1.5] as const;
/** HF-Zonen in % MaxHF (Z5 offen). */
const HR_UPPER = [0.6, 0.7, 0.8, 0.9] as const;

export type PowerZone = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type HrZone = 1 | 2 | 3 | 4 | 5;

export function powerZone(watts: number, ftp: number): PowerZone {
  const r = watts / ftp;
  const i = POWER_UPPER.findIndex((u) => r <= u);
  return ((i === -1 ? 6 : i) + 1) as PowerZone;
}

export function hrZone(hr: number, maxHr: number): HrZone {
  const r = hr / maxHr;
  const i = HR_UPPER.findIndex((u) => r <= u);
  return ((i === -1 ? 4 : i) + 1) as HrZone;
}

export function powerZoneRanges(ftp: number): { zone: PowerZone; from: number; to: number | null }[] {
  return [1, 2, 3, 4, 5, 6, 7].map((z) => ({
    zone: z as PowerZone,
    from: z === 1 ? 0 : Math.round(POWER_UPPER[z - 2]! * ftp) + 1,
    to: z === 7 ? null : Math.round(POWER_UPPER[z - 1]! * ftp),
  }));
}
