/** Wetter fuer eine Tour aus Stundenwerten (z. B. Open-Meteo ueber den lokalen Dienst) – rein, ohne IO. */
import type { Weather } from "./course";

/** Ein Stundenwert. t = ms seit Epoch (UTC), Wind in 10 m Hoehe. */
export interface WeatherHour { t: number; tempC: number; rh: number; hpa: number; windMs: number; windFromDeg: number }

export interface WindowWeather { weather: Weather; fromMs: number; toMs: number; hours: number }

const H = 3_600_000;

/**
 * Mittel ueber das Fahrtfenster [start, start + Dauer] (volle Stunden, mindestens die naechste Stunde).
 * Wind: Richtung als Vektormittel (350° und 10° → 0°), Staerke als Mittel der Betraege.
 */
export function weatherForWindow(hours: readonly WeatherHour[], startMs: number, durationS: number, windFactor = 0.7): WindowWeather | null {
  if (!hours.length) return null;
  const from = Math.round(startMs / H) * H;
  const to = durationS < 3600 ? from : Math.max(from, Math.round((startMs + durationS * 1000) / H) * H);
  let sel = hours.filter((h) => h.t >= from && h.t <= to && Number.isFinite(h.tempC));
  if (!sel.length) {
    const near = hours.reduce((a, b) => (Math.abs(b.t - startMs) < Math.abs(a.t - startMs) ? b : a));
    if (Math.abs(near.t - startMs) > H) return null;
    sel = [near];
  }
  const avg = (f: (h: WeatherHour) => number) => sel.reduce((s, h) => s + f(h), 0) / sel.length;
  const rad = Math.PI / 180;
  const u = avg((h) => Math.sin(h.windFromDeg * rad)), v = avg((h) => Math.cos(h.windFromDeg * rad));
  const dir = ((Math.atan2(u, v) / rad) + 360) % 360;
  return {
    weather: {
      temperatureC: avg((h) => h.tempC), seaLevelHpa: avg((h) => h.hpa), relHumidity: avg((h) => h.rh) / 100,
      windSpeedMs: avg((h) => h.windMs), windFromDeg: Math.round(dir), windFactor,
    },
    fromMs: sel[0]!.t, toMs: sel[sel.length - 1]!.t, hours: sel.length,
  };
}

const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** UTC-Tage, die fuer das Fahrtfenster abgefragt werden (hoechstens zwei). */
export function weatherDays(startMs: number, durationS: number): { start: string; end: string } {
  const start = ymd(startMs);
  const endMs = Math.min(startMs + durationS * 1000, Date.parse(`${start}T00:00:00Z`) + 2 * 24 * H - 1);
  return { start, end: ymd(endMs) };
}

/** "2026-07-04" + "09:30" (Ortszeit) → ms; ungueltig → null. */
export function parseLocalStart(date: string, time: string): number | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date), t = /^(\d{2}):(\d{2})$/.exec(time);
  if (!d || !t) return null;
  const [Y, M, D, h, m] = [+d[1]!, +d[2]!, +d[3]!, +t[1]!, +t[2]!];
  if (M < 1 || M > 12 || D < 1 || D > 31 || h > 23 || m > 59) return null;
  const x = new Date(Y, M - 1, D, h, m);
  return x.getMonth() === M - 1 ? x.getTime() : null;
}

/** ms → Datum/Uhrzeit fuer Eingabefelder (Ortszeit). */
export function localDateTime(ms: number): { date: string; time: string } {
  const x = new Date(ms), p = (n: number) => String(n).padStart(2, "0");
  return { date: `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`, time: `${p(x.getHours())}:${p(x.getMinutes())}` };
}
