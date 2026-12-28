const DAY = 86_400_000;

/** ISO-Kalenderwoche (Ortszeit), z. B. "2026-W52" */
export function isoWeek(at: number): string {
  const d = new Date(at);
  const day = (d.getDay() + 6) % 7; // Mo = 0
  const thursday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day + 3);
  const firstThursday = new Date(thursday.getFullYear(), 0, 4);
  const week = 1 + Math.round(((thursday.getTime() - firstThursday.getTime()) / DAY - 3 + ((firstThursday.getDay() + 6) % 7)) / 7);
  return `${thursday.getFullYear()}-W${String(week).padStart(2, "0")}`;
}
