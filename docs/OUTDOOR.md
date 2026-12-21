# Outdoor: Leistung entlang der Strecke schätzen

Status: **Vorschau.** Modell, Import (GPX/FIT) und Testdatensatz sind fertig und getestet. Die automatische Verbindung
zum Radcomputer (Wahoo ELEMNT BOLT) folgt als nächster Schritt.

## Zwei Modi
| Modus | Eingabe | Ergebnis |
|---|---|---|
| **Gefahrene Tour** | GPX/FIT mit Zeitstempeln (z. B. vom BOLT) | geschätzte Leistung je Sekunde, Ø/NP/kJ, Anstiege mit W, W/kg, VAM; Vergleich mit Leistungsmesser, falls vorhanden |
| **Geplante Route** | GPX ohne Zeit (Komoot, Strava-Route, …) | Simulation mit Pacing-Strategie: Fahrzeit, Tempo und Leistung entlang der Route |

## Modell
Kurbelleistung = v · (Hangabtrieb + Rollwiderstand + Luftwiderstand + m·a) / η

| Größe | Quelle |
|---|---|
| Steigung | GPS-/Barometer-Höhe, auf 10 m resampelt, geglättet, Steigung über ±20 m |
| Tempo, Beschleunigung | Zeitstempel bzw. Geschwindigkeitssensor (FIT), geglättet |
| Masse | Profil: Fahrer + Rad + 1,5 kg Ausrüstung |
| CdA (Luftwiderstandsfläche) | Sitzposition: aufrecht 0,40 · Oberlenker 0,32 · Unterlenker 0,28 · Aero 0,24 m² |
| Crr (Rollwiderstand) | Untergrund: glatt 0,004 · normal 0,005 · rau 0,007 · Schotter 0,011 |
| Luftdichte ρ | Temperatur (vom Radcomputer je Punkt, sonst Eingabe), Höhe (barometrische Formel), Luftdruck, Feuchte |
| Wind | Geschwindigkeit/Richtung (10 m Höhe) → Projektion auf die Fahrtrichtung, Abschwächung auf Fahrerhöhe (offen 0,7 · teils geschützt 0,5 · Wald/Ort 0,35) |
| Kurven | Radius aus drei Punkten → Grenztempo √(μ·g·r), μ = 0,45 (mit Reserve); in der Planung vorausschauendes Bremsen mit 2,5 m/s² |
| Wirkungsgrad η | 97,7 % |

Rollen und Bremsen ergeben 0 W. Die Energieaufteilung zeigt, wofür die getretene Energie draufging (Steigung, Luft, Rollen, Beschleunigen).

## Validierung (synthetischer Testdatensatz)
`packages/core/test-data/` enthält eine erfundene ~25-km-Runde mit 6 Kehren, kurviger Abfahrt und Gegenwind-Rückweg,
gefahren mit bekannter „wahrer“ Leistung und realistischem Geräterauschen (GPS ±2 m, Höhe, Tretschwankung).

| Prüfung | Ergebnis |
|---|---|
| Ø-Leistung geschätzt vs. gemessen | 203 W vs. 200 W (+1,4 %) |
| Fehler 30-s-Mittel | 4,7 % |
| Korrelation 30 s | 0,98 |
| Ohne Windmodell | Fehler steigt auf 18,6 % – der Wind ist relevant und wird richtig erfasst |
| Hauptanstieg | 6,7 km, 362 Hm, Kat. 2, Ø 251 W, VAM 882 m/h |
| FIT-Weg (wie vom BOLT) | gleiche Genauigkeit |

Grenzen bei echten Daten: Windböen, Windschatten in Gruppen, Bremsen ohne Tempoverlust im GPS, ungenaue GPS-Höhe
ohne Barometer. Mit Leistungsmesser lässt sich die Schätzung kalibrieren (z. B. CdA/Crr anpassen, bis der Bias ≈ 0 ist).

## Daten und Schnittstellen
- `parseGpx`, `toGpx`, `decodeFit`, `encodeFitActivity` – Formate (rein, ohne Browser-APIs)
- `importActivityFile(name, bytes)` → `OutdoorActivity` – gemeinsames Format für alle Quellen
- `ActivitySource` – Schnittstelle für Radcomputer/Cloud-Dienste (`listSince`, `fetchFile`)
- `estimateRidePower`, `simulateRoute`, `buildProfile`, `detectClimbs` – Analyse

## Nächster Schritt: Wahoo ELEMNT BOLT
Geplanter Weg (Sicherheitskonzept wie bei Strava – alles im lokalen Dienst):
1. Wahoo-Entwicklerzugang beantragen (<https://developers.wahooligan.com>), App mit Redirect `http://127.0.0.1:5178/wahoo/callback`.
2. OAuth mit PKCE, Scope `workouts_read` (nur lesen); Tokens verschlüsselt wie bei Strava.
3. `WahooSource implements ActivitySource`: neue Workouts seit letzter Synchronisierung auflisten, FIT-Datei laden → `importActivityFile`.
4. Speicherung der Outdoor-Fahrten in IndexedDB neben den Indoor-Fahrten, Anzeige im Tagebuch.

Alternativen ohne Wahoo-Freischaltung: FIT per USB vom BOLT kopieren oder in der ELEMNT-App exportieren und unter „Outdoor“ öffnen (funktioniert schon).
Weitere Geräte (Garmin Edge, Hammerhead Karoo) liefern ebenfalls FIT und passen in dieselbe Schnittstelle.

Ideen für später: Wetter je Zeitpunkt/Ort aus einem Wetterdienst (über den lokalen Dienst, optional), Windschatten-Faktor,
Untergrund aus OpenStreetMap, Pacing-Optimierung für eine Zielzeit.
