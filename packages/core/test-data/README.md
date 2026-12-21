# Outdoor-Testdatensatz (synthetisch)

Frei erfundene Runde (keine echte Strecke), erzeugt mit `testCourse()` / `testRide()` aus `src/outdoorDemo.ts`.
Neu erzeugen: `WRITE_FIXTURES=1 pnpm --filter @rideapp/core test` (PowerShell: `$env:WRITE_FIXTURES=1; pnpm --filter @rideapp/core test`).

| Datei | Inhalt |
|---|---|
| `testrunde-route.gpx` | Geplante Route ohne Zeit (wie aus Komoot/Strava-Routen) – für die Planung |
| `testfahrt.gpx` | Gefahrene Tour, 1 Hz: Zeit, Position, Höhe, Leistung, HF, Kadenz, Temperatur |
| `testfahrt-wahoo.fit` | Dieselbe Fahrt als FIT-Datei mit Hersteller „Wahoo“ (wie vom ELEMNT BOLT) |

**Wahre Bedingungen** (die Schätzung soll sie wiederfinden): 12 °C, Wind 5 m/s aus 250° (WSW),
1016 hPa, Systemgewicht 85,5 kg, CdA 0,32 m², Crr 0,005.

Strecke: Flachstück → Wellen → Anstieg mit 6 Kehren (r = 12 m) → Hochebene → kurvige Abfahrt (r = 28 m) →
Talweg zurück mit Gegenwind → kurze Rampe 9 % → Ziel. ≈ 25 km, ≈ 500 Hm.

Rauschen wie bei echten Geräten: GPS ±2 m (korreliert), barometrische Höhe ±0,3 m mit Drift,
Leistung ±3 % Tretschwankung, Kadenz 0 beim Rollen, Temperatur sinkt mit der Höhe.
