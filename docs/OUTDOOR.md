# Outdoor: Touren planen, analysieren und indoor nachfahren

Der Bereich **Outdoor** hat drei Teile:

| Teil | Wofür |
|---|---|
| **Analyse** | GPX/FIT laden: Leistung einer gefahrenen Tour schätzen bzw. eine geplante Route mit Pacing durchrechnen (siehe unten). „Als Strecke speichern“ macht sie indoor fahrbar. |
| **Tour planen** | Pins auf der Karte setzen → Rennrad-Route wird berechnet → speichern, indoor fahren, exportieren, an Wahoo senden. |
| **Meine Strecken** | Alle eigenen Strecken: indoor fahren, Analyse, bearbeiten, GPX/FIT, an Wahoo senden, umbenennen, löschen. |

## Indoor nachfahren
- **Aus dem Tagebuch:** Outdoor-Fahrt öffnen → **„Indoor nachfahren“**. Aus der GPS-Spur entsteht sofort eine virtuelle Welt mit den echten
  Kurven und dem echten Höhenprofil, Anstiegen mit Bergwertung und einer Landschaft passend zum Gelände (flach → See, wellig → Wald,
  Berge → alpin). Unter Outdoor → Meine Strecken lässt sich die **Welt frei wählen** (auch Küste, Canyon, Stadt bei Nacht).
  Die Strecke steht danach beim Fahren unter „Meine Strecken“.
- **Auch lange Fahrten** sind schnell übernommen: eine 7-h-Ausfahrt (≈ 200 km, 1-Hz-Daten mit Temperatur) wird in ≈ 0,1 s ausgewertet
  und in ≈ 0,06 s zur virtuellen Welt. Vorher waren es ≈ 42 s, weil Temperatur und Tempo je Sekunde neu aufgebaut wurden.
  Auch Spuren mit Hunderttausenden Punkten laufen ohne Stack-Überlauf (Test `core/src/outdoorPerf.test.ts`).
- **Aus Datei oder Planung:** „Als Strecke speichern“ bzw. „Speichern“ im Planer.
- **Im Strecken-Modus** (freie Fahrt, Taste M / Controller Y) stellt der KICKR die echte Steigung ein (plus virtueller Gang, mit Roll- und
  Luftwiderstand des aktiven Rads); im ERG-Modus bestimmt die Leistung das virtuelle Tempo. Die Luftdichte folgt der Höhe der Strecke –
  auf einem Alpenpass fährt es sich in der Ebene etwas leichter (siehe [PHYSICS.md](PHYSICS.md)).
- **A→B-Strecken** werden indoor als Hin- und Rückweg gefahren (Wendepunkt markiert), Rundkurse laufen als Runde.
- Ältere Outdoor-Fahrten ohne gespeicherte GPS-Spur (vor dieser Version importiert) werden aus Strecke und Höhe nachgebildet –
  Höhenprofil echt, Kurven nachgebildet (gekennzeichnet). Neu importierte Fahrten speichern die Spur (alle ~15 m).

## Tour planen
1. **Outdoor → Tour planen.** Klick in die Karte setzt Pins (S = Start, Z = Ziel), Ziehen verschiebt, Rechtsklick oder × entfernt.
2. Die Route wird automatisch berechnet – **Rennrad:** Straßen bevorzugt, Schotter und Feldwege gemieden; alternativ **Ruhiger** (mehr Radwege).
   „Rundkurs“ führt zum Start zurück.
3. Sofort sichtbar: km, Höhenmeter, Höhenprofil, Anstiege und die geschätzte Fahrzeit mit deinem Rad aus der Garage (70 % FTP, ohne Wind/Pausen).
   Genauer planen (Wind, Pacing, Leistung je Anstieg): „Meine Strecken“ → **Analyse**.
4. **Speichern** → **Indoor fahren**, **GPX ⬇** (Komoot, Garmin & Co.), **FIT ⬇** (Kurs für den Radcomputer per USB) oder **An Wahoo senden**.

Karte und Routing gibt es in der Desktop-App (`RideApp.exe`). Technik und Datenschutz:
- Kartenkacheln von **OpenStreetMap** (© OpenStreetMap-Mitwirkende), Routing mit **BRouter** (brouter.de, Profil `fastbike`).
- Beides läuft nur über den lokalen Dienst (feste Host-Allowlist, HTTPS, keine Umleitungen). Gesendet werden Kachelnummern bzw. die
  Pin-Koordinaten – kein Konto, keine persönlichen Daten. Kacheln werden 30 Tage lokal zwischengespeichert (`%APPDATA%\RideApp\tiles`).
- Max. 30 Pins. Ist der öffentliche BRouter-Server ausgelastet, versucht RideApp es einmal erneut, sonst kommt ein Hinweis.

## An den Radcomputer senden (Wahoo ELEMNT)
Einmalig: Profil → Einstellungen → Verbindungen → Wahoo → **„Routen an Wahoo senden erlauben“**, im Wahoo-Entwicklerportal für deine App
die Berechtigung `routes_write` aktivieren und Wahoo neu verbinden. Danach „An Wahoo senden“ – die Route erscheint in der Wahoo-App und
nach dem Synchronisieren auf dem ELEMNT. Ohne diese Berechtigung: **FIT ⬇** per USB auf den Radcomputer kopieren (Ordner `routes`)
oder **GPX ⬇** in die ELEMNT-App bzw. Komoot laden.

## Analyse: Leistung entlang der Strecke schätzen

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

Rollen und Bremsen ergeben 0 W. **Pausen** (Lücke > 10 s mit < 1 m/s, z. B. Ampel, Café, Auto-Pause des Radcomputers) werden übersprungen und
nicht mit erfundenen Werten gefüllt. GPS-Lücken während der Fahrt (Tunnel) werden linear überbrückt. Rollwiderstand und Sitzposition wählst du
in der Analyse selbst (Untergrund, Haltung), Masse und Antrieb kommen aus der Garage. Die Energieaufteilung zeigt, wofür die getretene Energie draufging (Steigung, Luft, Rollen, Beschleunigen).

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

## Wahoo ELEMNT BOLT (umgesetzt)
Outdoor-Fahrten kommen automatisch ins Tagebuch: OAuth mit PKCE über den lokalen Dienst (Anmeldung über eine HTTPS-Brücke, weil
Wahoo eine https-Weiterleitung verlangt), Tokens verschlüsselt, `WahooSource` liefert neue Workouts als FIT → `importActivityFile`.
Geplante Touren lassen sich als FIT-Kurs an den BOLT senden. Einrichtung und Details: [WAHOO.md](WAHOO.md).

Ohne Wahoo-Zugang: FIT per USB vom BOLT kopieren oder in der ELEMNT-App exportieren und unter „Outdoor“ öffnen.
Weitere Geräte (Garmin Edge, Hammerhead Karoo) liefern ebenfalls FIT und passen in dieselbe Schnittstelle.

Ideen für später: Wetter je Zeitpunkt/Ort aus einem Wetterdienst (über den lokalen Dienst, optional), Windschatten-Faktor,
Untergrund aus OpenStreetMap, Pacing-Optimierung für eine Zielzeit.
