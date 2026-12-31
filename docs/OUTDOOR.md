# Outdoor: Touren planen, analysieren und indoor nachfahren

Der Bereich **Outdoor** hat drei Teile:

| Teil | Wofür |
|---|---|
| **Analyse** | GPX/FIT laden: Leistung einer gefahrenen Tour schätzen bzw. eine geplante Route mit Pacing durchrechnen (siehe unten). Datum + Startzeit wählen → Wetter kommt automatisch, der Untergrund wird aus OpenStreetMap bestimmt. „Als Strecke speichern“ macht sie indoor fahrbar. |
| **Tour planen** | Pins auf der Karte setzen, umordnen, dazwischen einfügen → Rennrad-Route wird berechnet → Untergrund-Anteile → speichern, indoor fahren, exportieren, an Wahoo senden. |
| **Meine Strecken** | Alle eigenen Strecken: indoor fahren, Analyse, bearbeiten, GPX/FIT, an Wahoo senden, umbenennen, löschen. |

### Herkunft jeder Strecke

![Meine Strecken mit Herkunft](images/my-routes.jpg)

Jede Strecke trägt ein Etikett, woher sie kommt (`core/userRoutes.ts` `routeSourceLabel`):

| Etikett | bedeutet |
|---|---|
| „Fahrt mit Wahoo · ELEMNT BOLT“ | aus einer Fahrt, die über die Wahoo-Cloud kam (Dienst + Gerät) |
| „Fahrt mit intervals.icu“, „Fahrt mit Strava“ … | aus einer Fahrt dieses Dienstes |
| „Fahrt aus FIT-Datei“ | aus einer Fahrt, die als Datei importiert wurde, ohne bekannten Hersteller |
| „GPX von Komoot“, „GPX von Strava“ … | GPX-Datei; die erstellende App steht im `creator` der Datei |
| „FIT-Datei von Wahoo“, „FIT-Datei von Garmin“ | FIT-Datei; der Hersteller steht in der Datei |
| „Geplant“ | im Planer erstellt |

Daneben zeigt **„bei Wahoo“**, dass die Strecke schon an den Radcomputer geschickt wurde. Strecken aus älteren Fahrten bekommen das Etikett
beim ersten Öffnen nachträglich (`db.ts` `backfillRouteSources`).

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
- **A→B-Strecken** werden indoor als Hin- und Rückweg gefahren, Rundkurse laufen als Runde. Der Rückweg ist exakt die Gegenrichtung
  des Hinwegs (Richtung je 10 m gespiegelt, `core/virtualRoutes.ts` `buildVirtualRoute(…, "outAndBack")`), die Wende ist eine Kehre nach
  links über ~50 m (höchstens 40° je 10 m), am Start wendet die Straße zurück in die Startrichtung; bei Rundkursen gehört die Schlusskurve
  vom Ziel in die Startrichtung zur Runde. Im Fahrbild: Schilder 500/200 m, Wendemarke (Banner, Wende-Schild, Pylonen), Hinweis
  „Wendepunkt in … m“ / „Rückweg“ direkt unter der Zielbox, nie breiter als sie (`outAndBackState`), ↶ in der Minikarte.
- **Geplante Routen 1:1:** Strecken aus dem Planer (und GPX-Dateien ohne Zeitstempel, also Routen statt aufgezeichneter Fahrten) werden
  ohne Glättung übernommen: Punkte alle 10 m, keine gemittelte Position, keine gemittelten Kurven – jede Kehre und jedes Abbiegen wie
  geplant (`UserRoute.exact`, `isExactRoute`, `buildVirtualRoute(…, "exact")`). Nur die Höhe wird von Ausreißern befreit, und Kurven
  bleiben auf höchstens 40° je 10 m begrenzt. In Meine Strecken steht dann „Straßenverlauf 1:1“. Aufgezeichnete Fahrten werden weiter
  leicht geglättet (GPS-Zittern).
- **Ortsschilder:** Fährt die Strecke durch Orte, stehen am Ortseingang gelbe Ortsschilder mit dem Namen, am Ausgang das durchgestrichene
  Schild mit dem nächsten Ort und der Entfernung („Seehausen 1,5 km“). Die Minikarte zeigt immer, wo du bist: „📍 Lindenau · Oberdorf“
  bzw. „→ Seehausen 420 m“. Siehe nächster Abschnitt.
- **Echte Umgebung** – siehe nächster Abschnitt: Gebäude, Kirchen, Denkmäler, Parks, Wald, Wasser entlang der Strecke.
- Ältere Outdoor-Fahrten ohne gespeicherte GPS-Spur (vor dieser Version importiert) werden aus Strecke und Höhe nachgebildet –
  Höhenprofil echt, Kurven nachgebildet (gekennzeichnet). Neu importierte Fahrten speichern die Spur (alle ~15 m).

## Echte Umgebung (Gebäude, Wahrzeichen, Parks)

Neue eigene Strecken (gespeichert aus Datei/Planer oder „Indoor nachfahren“) bekommen in der Desktop-App automatisch ihre **echte
Umgebung aus OpenStreetMap**. Die Welt bleibt bewusst einfach gezeichnet, aber man erkennt, wo man ist:

| Was | Woher (OSM) | Im Fahrbild |
|---|---|---|
| Gebäude bis 60 m neben der Strecke | `building`, Höhe aus `height`/`building:levels`, Dachform, Farben | Häuserzeilen mit Fenstern (nachts beleuchtet), Satteldach, Giebel |
| Kirchen, Kapellen | `amenity=place_of_worship` + `religion=christian`, `building=church/chapel` | Kirchenschiff mit Turm (Höhe aus OSM, sonst 45 m), Kapelle mit Dachreiter |
| Burgen, Schlösser, Ruinen, Stadttore | `historic=castle/ruins/city_gate`, `building=castle` | Zinnen, Ecktürme, gezackte Ruine; ein Tor über der Straße wird zum Torbogen |
| Denkmäler, Skulpturen, Brunnen, Kreuze, Bildstöcke, Maibaum | `historic=monument/memorial`, `tourism=artwork`, `amenity=fountain`, `man_made=cross` … | eigene Figur + Name |
| Türme, Windräder, Fernsehtürme, Wassertürme, Schornsteine, Leuchttürme, Windmühlen | `man_made=*`, `generator:source=wind`, `tower:type=communication` | weithin sichtbar (bis 650 m abseits), Windräder drehen sich |
| Aussichtspunkte, Sehenswürdigkeiten | `tourism=viewpoint/attraction` | braunes Hinweisschild |
| Flächen links/rechts | `landuse`, `natural`, `leisure`, `water`, `waterway` (auch wenn die Strecke mitten durch einen Wald führt) | Boden und Bewuchs: Wald (Laub/Nadel), Park, Wiese, Acker, Obst, Weinberg, Friedhof, Wasser, Sport, Wohn-/Gewerbegebiet |
| Bäche/Flüsse unter der Strecke | `waterway` | Brücke mit Geländer und Namensschild |
| benannte Flächen | `name` | Ortsschild-artige Tafel am Rand („Kurpark“, „Stadtwald“) |

- **Unterwegs:** Hinweis „⛪ St. Martin · rechts in 170 m“ rechts unter der Minikarte (endet, sobald das Objekt seitlich aus dem Bild ist),
  bis zu fünf Namensschilder ohne Überlappung, wichtige Wahrzeichen in der Minikarte. Vor benannten Wahrzeichen bleibt eine Lichtung, damit
  z. B. ein Aussichtsturm im Wald sichtbar ist. A→B-Strecken: auf dem Rückweg kommt alles in umgekehrter Reihenfolge auf der anderen Seite.
- **Meine Strecken** zeigt je Strecke „🏘️ Echte Umgebung: 🏠 312 Gebäude · ⛪ 9 Wahrzeichen · Wald 38 % … · unterwegs: …“ mit
  Laden/Aktualisieren; Fehler (z. B. Overpass überlastet) stehen dort.
- **Auswahl, was zählt:** Stolpersteine, Gedenktafeln, namenlose Gedenksteine, Wandbilder, Dachantennen und kleine Masten werden weggelassen;
  kleine Objekte höchstens eines je Seite und 25 m; doppelte Einträge (Punkt + Gebäude derselben Kirche) nur einmal.
- **Datenschutz wie beim Untergrund:** gesendet wird nur die vereinfachte Linie ohne die ersten/letzten **500 m** – rund um Start und Ziel
  zeigt die Welt die gewählte Landschaft. Ergebnis nur lokal (IndexedDB-Tabelle `surroundings`, Dexie v6), nicht in der Sicherung (wird bei
  Bedarf neu geladen), beim Löschen der Strecke mit gelöscht.
- **Technik:** Overpass-Abfrage je ≤ 400 Punkte (Gebäude 60 m, Wahrzeichen 300 m, Windräder/Fernsehtürme 650 m, Flächen 45 m + umgebende
  Fläche am ersten Punkt), der Dienst übernimmt nur erlaubte Merkmale (`SURROUND_TAG_KEYS`, Namen ohne Steuerzeichen, max. 60 Zeichen).
  core rechnet alles in Strecken-Koordinaten um (s = Meter entlang, d = seitlich; `buildSurroundings`), Flächen alle 10 m in 12 und 30 m
  Abstand. 30 km mit 6000 Gebäuden < 3 s (Test); München-Altstadt-Probe: 472 Objekte, Umrechnen 15 ms.
- Strecken ohne GPS-Spur (nachgebildet) und die Browser-Version ohne Dienst bekommen keine echte Umgebung.

### Orte und Ortsschilder

- **Woher:** OSM-Ortspunkte (`place=city/town` bis 6 km, `village/hamlet/suburb/quarter/borough` bis 2,5 km neben der Linie) und die
  Bebauung entlang der Strecke (mindestens 4 Gebäude in ±60 m oder Wohngebiet am Rand). Lücken bis 200 m werden geschlossen, Stücke unter
  120 m fallen weg. Jeder bebaute Abschnitt gehört zum nächsten Ort (Städte zählen stärker als Weiler), Stadtteile erscheinen als Zusatz.
- **Im Fahrbild:** Ortsschild am Ortseingang rechts, am Ortsausgang durchgestrichen mit dem nächsten Ort und km; auf dem Rückweg einer
  A→B-Strecke in umgekehrter Reihenfolge. Rund um den privaten Start/Ziel (500 m) steht kein Schild.
- **Meine Strecken:** Zeile „🪧 Orte: Lindenau → Seehausen …“. Strecken von vor dieser Version bekommen die Orte beim nächsten
  Fahren oder per „Ortsschilder laden“ automatisch nachgeladen.
- **Code:** `core/surroundings.ts` (`townZones`, `townAt`, Gegenstände `townsign`), Fahrbild `app/ride/worldSurroundings.ts` (`townSign`),
  Minikarte `RideScreen.tsx` (`whereText`). Probe mit einer geplanten 8-km-Strecke am See: 5 Orte erkannt, 215 Gebäude, 24 Wahrzeichen,
  Umgebung in ≈ 1 s geladen, keine Seitenfehler, keine externen Anfragen der Seite.

### Sondermodelle bekannter Bauwerke

Basis-Objekte (Haus, Kirche, Baum, Windrad, Turm …) passen überall. Für ein paar weltbekannte Bauwerke gibt es zusätzlich **eigene
Modelle**, getrennt vom Basis-Satz in einem eigenen Repertoire (`core/specialLandmarks.ts`, Zeichnung `app/ride/specialModels.ts`, wird nur
geladen, wenn eines davon an der Strecke liegt): Ulmer Münster, Kölner Dom, Freiburger Münster, Frauenkirche München, Frauenkirche Dresden,
Michel Hamburg, Fernsehturm Stuttgart, Fernsehturm Berlin, Olympiaturm München, Stuttgart Hauptbahnhof (Turm mit Stern), Brandenburger Tor,
Schloss Neuschwanstein. Erkannt werden sie an ihrer Lage (öffentliche Koordinaten) und am OSM-Namen bzw. der Art; fehlt das Bauwerk in
den OSM-Daten, wird es ergänzt, wenn es von der Strecke aus sichtbar ist. Sie gelten als Wahrzeichen (Hinweis doppelt so früh, bis 600 m
vorher). Neue Modelle: Eintrag in `SPECIAL_LANDMARKS` + Zeichenfunktion in `MODELS`.

## Tour planen
1. **Outdoor → Tour planen.** Klick in die Karte setzt Pins (S = Start, Z = Ziel), Ziehen verschiebt, Rechtsklick oder × entfernt.
   **Reihenfolge ändern:** in der Liste rechts mit **↑/↓** oder per Ziehen (⠿). **Punkt dazwischen:** „+ Punkt“ zwischen zwei Pins setzt einen
   neuen Pin in die Mitte (danach auf der Karte an die gewünschte Stelle ziehen) – oder direkt **auf die blaue Route klicken**: der Punkt
   landet automatisch zwischen den richtigen Pins.
2. Die Route wird automatisch berechnet – **Rennrad:** Straßen bevorzugt, Schotter und Feldwege gemieden; alternativ **Ruhiger** (mehr Radwege).
   „Rundkurs“ führt zum Start zurück.
   **Untergrund erlauben:** Asphalt, Pflaster, Kopfstein, Schotter, Naturweg einzeln an- oder abwählen (z. B. nur Asphalt, oder Asphalt +
   Schotter). Nicht gewählte Untergründe sind für das Routing gesperrt; gibt es keine Verbindung nur damit, kommt ein Hinweis. Die Auswahl
   wird mit der Strecke gespeichert und für die nächste Planung gemerkt. Technik: Der lokale Dienst holt das Profil des BRouter-Servers
   (`profiles2/fastbike.brf` bzw. `trekking.brf` und die Lookup-Tabelle), sperrt darin die abgewählten Untergründe (gleiche Zuordnung wie
   die Auswertung unten) und lädt es als eigenes Profil hoch – es enthält nur die Auswahl, keine Koordinaten. Liegen laut OSM trotzdem
   Abschnitte auf nicht gewähltem Untergrund (z. B. Start abseits), zeigt der Planer den Anteil.
3. Sofort sichtbar: km, Höhenmeter, Höhenprofil, Anstiege, **Untergrund in %** (Asphalt, Pflaster, Schotter, Naturweg – aus OpenStreetMap)
   und die geschätzte Fahrzeit mit deinem Rad aus der Garage und dem Untergrund (70 % FTP, ohne Wind/Pausen).
   Genauer planen (Wetter zu Datum/Startzeit, Pacing, Leistung je Anstieg): „Meine Strecken“ → **Analyse**.
4. **Speichern** → **Indoor fahren**, **GPX ⬇** (Komoot, Garmin & Co.), **FIT ⬇** (Kurs für den Radcomputer per USB) oder **An Wahoo senden**.

Karte und Routing gibt es in der Desktop-App (`RideApp.exe`). Technik und Datenschutz:
- Kartenkacheln von **OpenStreetMap** (© OpenStreetMap-Mitwirkende), Routing mit **BRouter** (brouter.de, Profil `fastbike`).
- Beides läuft nur über den lokalen Dienst (feste Host-Allowlist, HTTPS, keine Umleitungen). Gesendet werden Kachelnummern bzw. die
  Pin-Koordinaten – kein Konto, keine persönlichen Daten. Kacheln werden 30 Tage lokal zwischengespeichert (`%APPDATA%\RideApp\tiles`).
- Max. 30 Pins. Ist der öffentliche BRouter-Server ausgelastet, versucht RideApp es einmal erneut, sonst kommt ein Hinweis.

## Wetter und Untergrund – automatisch
- **Datum und Startzeit** wählen (Analyse, Abschnitt Wetter). Gefahrene Touren übernehmen ihr Datum, geplante starten mit der nächsten vollen Stunde.
- **Wetter** kommt von **Open-Meteo** (offene Wetterdaten, ohne Konto): Temperatur, Luftdruck, Feuchte, Wind und Windrichtung, gemittelt
  über die Fahrzeit am Ort der Strecke (Wind als Vektor, 350° und 10° ergeben Nord). Bis 15 Tage voraus aus der Vorhersage, ältere Tage
  aus dem Archiv (ab 1950). Die Felder werden gefüllt und bleiben anpassbar; Windschutz wählst du selbst. Gesendet werden nur der auf
  ~1 km gerundete Ort und das Datum.
- **Untergrund** wird ohne Auswahl aus **OpenStreetMap** bestimmt (Overpass-API): Wege im Umkreis von 25 m, Zuordnung mit Fahrtrichtung
  (Kreuzungen „stehlen“ keinen Abschnitt), Ausreißer unter 30 m geglättet. Klassen und Rollwiderstand relativ zum Reifen des Rads:

  | Untergrund | OSM (`surface`, sonst `highway`/`tracktype`) | Crr-Faktor |
  |---|---|---|
  | Asphalt / Beton | asphalt, concrete, paved; Straßen, Radwege, `track` grade1 | × 1,0 |
  | Pflaster / Platten | paving_stones, concrete:plates, Gehwege | × 1,6 |
  | Kopfsteinpflaster | sett, cobblestone | × 2,4 |
  | Schotter / Wassergebunden | compacted, fine_gravel, gravel, unpaved; `track` grade2 | × 2,2 |
  | Naturweg / Erde | dirt, ground, grass, sand; `path`, `track` grade3–5 | × 3,5 |
  | Unbekannt | kein Weg in 25 m | wie Asphalt |

  Ergebnis am Ende: Anteile in % und km (Balken), Kennzahl „Befestigt“; die Physik rechnet je 10-m-Abschnitt mit dem passenden Crr.
- **Datenschutz:** Die ersten und letzten **500 m** der Strecke werden nicht gesendet (Wohnort bleibt privat) – dort gilt der Untergrund
  des Nachbarabschnitts. Gesendet wird eine vereinfachte Linie (Abweichung < 8 m, max. 3000 Punkte), keine Zeiten, kein Name, kein Konto.
  Alles läuft über den lokalen Dienst (feste Hosts `api.open-meteo.com`, `archive-api.open-meteo.com`, `overpass-api.de`).
- Performance: 200 km Strecke mit ~3000 Wegen → Linie + Zuordnung ≈ 0,1 s (Test `outdoorPerf.test.ts`).
- In der Browser-Version ohne Dienst: Wetter selbst eintragen, gerechnet wird mit Asphalt. Testdaten behalten ihr festes Wetter
  („Wetter für Datum/Startzeit laden“ holt es auf Wunsch).

## An den Radcomputer senden (Wahoo ELEMNT)
Einmalig: Profil → Einstellungen → Verbindungen → Wahoo → **„Routen an Wahoo senden erlauben“**, im Wahoo-Entwicklerportal für deine App
die Berechtigung `routes_write` aktivieren und Wahoo neu verbinden. Danach „An Wahoo senden“ – die Route erscheint in der Wahoo-App und
nach dem Synchronisieren auf dem ELEMNT. Ohne diese Berechtigung: **FIT ⬇** per USB auf den Radcomputer kopieren (Ordner `routes`)
oder **GPX ⬇** in die ELEMNT-App bzw. Komoot laden.

## Analyse: Leistung entlang der Strecke schätzen

### Zwei Modi
| Modus | Eingabe | Ergebnis |
|---|---|---|
| **Gefahrene Tour** | GPX/FIT mit Zeitstempeln (z. B. vom BOLT) | geschätzte Leistung je Sekunde, Ø/NP/kJ, Anstiege mit W, W/kg, VAM; Vergleich mit Leistungsmesser, falls vorhanden |
| **Geplante Route** | GPX ohne Zeit (Komoot, Strava-Route, …) | Simulation mit Pacing-Strategie: Fahrzeit, Tempo und Leistung entlang der Route |

### Leistungsmesser am Outdoor-Rad
Ein Leistungsmesser (Kurbel, Pedal, Nabe) funkt seine Werte an den Radcomputer. Der Radcomputer schreibt sie Sekunde für Sekunde in die
**FIT-Datei** (Feld `power` je Messpunkt) – RideApp braucht dafür keine eigene Verbindung zum Leistungsmesser. GPX-Dateien enthalten
Leistung nur manchmal; nimm im Zweifel die FIT-Datei. Beim Import prüft RideApp:

| In der Datei | Leistung im Tagebuch | Zählt für Bestwerte |
|---|---|---|
| Leistungswerte vorhanden | gemessen | ja, wenn beim Rad „Leistungsmesser am Rad“ eingeschaltet ist |
| keine Leistungswerte | aus dem Modell geschätzt (markiert) | nie |

**Einschalten:** Garage → Rad auswählen → **Leistungsmesser am Rad**. Standard ist aus. Die Einstellung gilt auch für ältere Fahrten,
die diesem Rad zugeordnet sind (Garage → „Fahrten ohne Rad“ oder Tagebuch → 🚲 Rad). Haben neue Outdoor-Fahrten gemessene Leistung und
nur ein Rad hat einen Leistungsmesser, bekommen sie dieses Rad automatisch. Ausschalten nimmt die Fahrten wieder aus den Bestwerten.

### Modell
Kurbelleistung = v · (Hangabtrieb + Rollwiderstand + Luftwiderstand + m·a) / η

| Größe | Quelle |
|---|---|
| Steigung | GPS-/Barometer-Höhe, auf 10 m resampelt, geglättet, Steigung über ±20 m |
| Tempo, Beschleunigung | Zeitstempel bzw. Geschwindigkeitssensor (FIT), geglättet |
| Masse | Profil: Fahrer + Rad + 1,5 kg Ausrüstung |
| CdA (Luftwiderstandsfläche) | Sitzposition: aufrecht 0,40 · Oberlenker 0,32 · Unterlenker 0,28 · Aero 0,24 m² |
| Crr (Rollwiderstand) | Reifen des Rads (Garage) × Faktor des Untergrunds je Abschnitt (OpenStreetMap, siehe oben) |
| Luftdichte ρ | Temperatur (vom Radcomputer je Punkt, sonst Wetter zu Datum/Startzeit), Höhe (barometrische Formel), Luftdruck, Feuchte |
| Wind | Geschwindigkeit/Richtung (10 m Höhe) → Projektion auf die Fahrtrichtung, Abschwächung auf Fahrerhöhe (offen 0,7 · teils geschützt 0,5 · Wald/Ort 0,35) |
| Kurven | Radius aus drei Punkten → Grenztempo √(μ·g·r), μ = 0,45 (mit Reserve); in der Planung vorausschauendes Bremsen mit 2,5 m/s² |
| Wirkungsgrad η | 97,7 % |

Rollen und Bremsen ergeben 0 W. **Pausen** (Lücke > 10 s mit < 1 m/s, z. B. Ampel, Café, Auto-Pause des Radcomputers) werden übersprungen und
nicht mit erfundenen Werten gefüllt. GPS-Lücken während der Fahrt (Tunnel) werden linear überbrückt. Die Sitzposition wählst du
in der Analyse, der Untergrund kommt automatisch aus OpenStreetMap, Masse, Reifen und Antrieb aus der Garage. Die Energieaufteilung zeigt, wofür die getretene Energie draufging (Steigung, Luft, Rollen, Beschleunigen).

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
- `estimateRidePower`, `simulateRoute` (Option `crrAt` = Crr je Distanz), `buildProfile`, `detectClimbs` – Analyse
- `classifyWay`, `matchSurfaces`, `fillPrivateEnds`, `surfaceShares`, `crrAlong`, `surfaceQueryLine` – Untergrund (`core/surface.ts`)
- `buildSurroundings`, `placeSurroundings`, `surroundingsInfo`, `nextHighlight`, `TrackFrame`, `classifyOsm`, `demoOsmFeatures` – echte Umgebung
  (`core/surroundings.ts`, `core/surroundingsDemo.ts`); App: `outdoor/surroundings.ts`, Zeichnen `ride/worldSurroundings.ts`
- `weatherForWindow`, `weatherDays`, `parseLocalStart` – Wetter (`core/outdoorWeather.ts`); Dienst: `desktop/outdoorServices.ts`
- `moveWaypoint`, `insertWaypoint`, `insertIndexOnTrack` – Wegpunkte im Planer (`core/waypoints.ts`)

## Wahoo ELEMNT BOLT (umgesetzt)
Outdoor-Fahrten kommen automatisch ins Tagebuch: OAuth mit PKCE über den lokalen Dienst (Anmeldung über eine HTTPS-Brücke, weil
Wahoo eine https-Weiterleitung verlangt), Tokens verschlüsselt, `WahooSource` liefert neue Workouts als FIT → `importActivityFile`.
Geplante Touren lassen sich als FIT-Kurs an den BOLT senden. Einrichtung und Details: [WAHOO.md](WAHOO.md).

Ohne Wahoo-Zugang: FIT per USB vom BOLT kopieren oder in der ELEMNT-App exportieren und unter „Outdoor“ öffnen.
Weitere Geräte (Garmin Edge, Hammerhead Karoo) liefern ebenfalls FIT und passen in dieselbe Schnittstelle.

Ideen für später: Wetter je Stunde entlang der Strecke (statt Mittel), Windschatten-Faktor, Untergrund farbig auf der Karte,
Pacing-Optimierung für eine Zielzeit.
