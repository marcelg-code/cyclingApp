import { describe, expect, it } from "vitest";
import { localDateTime, parseLocalStart, weatherDays, weatherForWindow, type WeatherHour } from "./outdoorWeather";

const H = 3_600_000;
const t0 = Date.UTC(2026, 6, 4, 0);
const hours: WeatherHour[] = Array.from({ length: 48 }, (_, i) => ({
  t: t0 + i * H, tempC: 10 + i, rh: 60, hpa: 1010 + (i % 2), windMs: 4, windFromDeg: i < 12 ? 350 : 10,
}));

describe("Wetter für Datum und Startzeit", () => {
  it("mittelt über das Fahrtfenster (Wind als Vektor, über Norden hinweg)", () => {
    const w = weatherForWindow(hours, t0 + 10 * H, 4 * 3600, 0.7)!;
    expect(w.hours).toBe(5); // 10–14 Uhr inklusive
    expect(w.weather.temperatureC).toBeCloseTo(22); // Mittel 20..24
    expect(w.weather.seaLevelHpa).toBeCloseTo(1010.4, 1);
    expect(w.weather.relHumidity).toBeCloseTo(0.6);
    expect(w.weather.windSpeedMs).toBeCloseTo(4, 1);
    const dir = w.weather.windFromDeg;
    expect(dir < 15 || dir > 345).toBe(true); // Mittel von 350° und 10° ist ~0°, nicht 180°
    expect(w.weather.windFactor).toBe(0.7);
    expect(w.fromMs).toBe(t0 + 10 * H);
  });

  it("kurze Fahrt: nächste Stunde; außerhalb der Daten: null", () => {
    const w = weatherForWindow(hours, t0 + 5 * H + 20 * 60_000, 600)!;
    expect(w.hours).toBe(1);
    expect(w.weather.temperatureC).toBeCloseTo(15);
    expect(weatherForWindow(hours, t0 + 100 * H, 3600)).toBeNull();
    expect(weatherForWindow([], t0, 3600)).toBeNull();
  });

  it("Tage für die Abfrage (UTC), höchstens zwei", () => {
    expect(weatherDays(Date.UTC(2026, 6, 4, 22), 3 * 3600)).toEqual({ start: "2026-07-04", end: "2026-07-05" });
    expect(weatherDays(Date.UTC(2026, 6, 4, 8), 2 * 3600)).toEqual({ start: "2026-07-04", end: "2026-07-04" });
    expect(weatherDays(Date.UTC(2026, 6, 4, 8), 60 * 3600)).toEqual({ start: "2026-07-04", end: "2026-07-05" });
  });

  it("Datum + Uhrzeit (lokal) ⇄ Zeitpunkt", () => {
    const ms = parseLocalStart("2026-07-04", "09:30")!;
    expect(new Date(ms).getHours()).toBe(9);
    expect(new Date(ms).getMinutes()).toBe(30);
    expect(localDateTime(ms)).toEqual({ date: "2026-07-04", time: "09:30" });
    expect(parseLocalStart("2026-13-04", "09:30")).toBeNull();
    expect(parseLocalStart("2026-07-04", "25:00")).toBeNull();
    expect(parseLocalStart("x", "09:30")).toBeNull();
  });
});
