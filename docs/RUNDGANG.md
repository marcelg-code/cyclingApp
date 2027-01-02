# Rundgang: So sieht RideApp aus

Alle Bilder stammen aus der laufenden App (Desktop-Version) mit 6 Monaten Beispieldaten und zwei Test-Mitgliedern in der Community.

## Zurück
Ganz links oben in der Kopfleiste führt **‹** zur vorherigen Ansicht – z. B. nach einem Blick ins Wissen zurück zur Fahrt im
Tagebuch oder zur Trainingsliste. Auch **Alt + ←** und die Zurück-Taste der Maus funktionieren; die Scrollposition bleibt erhalten.

## Updates
Gibt es eine neue Version, erscheint oben in der Leiste **⬆ Update**. Der Klick zeigt alle Änderungen seit deiner Version; **Update** sichert deine
Fahrten, lädt und prüft die neue Version, ersetzt die alte und startet neu. Details: [INSTALL-WINDOWS.md](INSTALL-WINDOWS.md#6-updates).

![Update mit den Änderungen](images/update.jpg)

## Wissen
Oben rechts das **ⓘ** (und kleine ⓘ neben Kennzahlen wie NP, IF, TSS, Fitness & Form, Zonen, Chilis): 43 Themen in acht Gruppen –
je Thema eine kurze Erklärung, Theorie mit Formel, **„So rechnet RideApp“** (welche Werte, welche Grenzen) und Quellen. Mit Suche
(„TSS“, „Form“, „Brezn“) und Querverweisen. Dieselben Inhalte gibt es am Handy (ⓘ oben in der Web-Ansicht). Code: `core/knowledge.ts`.

**Trainingslehre & Studien**: Belastung und Anpassung, Grundlage/„Zone 2“ (mit der Debatte von 2025), Schwellen und Critical Power,
VO2max-Intervalle (30/15, 4 × 4, Blockperiodisierung), Ermüdungsresistenz, Tapering, Trainingspause, Krafttraining, Erholung/Schlaf/HRV,
Indoor und Hitze, Kohlenhydrate periodisieren – jeweils mit Studien als Quellen (bis 2025). In **Trainings** führt das ⓘ neben einer
gewählten Kollektion direkt zur passenden Theorie, bei den **Plänen** zu Belastung/Anpassung.

![Wissen: Trainingslehre](images/wissen.jpg)

## Home
Der Start: Begrüßung, Level mit den nötigen Tropfen bis zum nächsten Level, **Wochen-Streak** (rechts oben: Wochen in Folge mit
mindestens einer Fahrt, Rekord, „Noch 3 Tage: eine Fahrt hält die Serie“; darunter die letzten Wochen als Punkte Mo–So – weiß =
gefahren, 🔥 links = Woche der Serie, heute blau umrandet; vier Wochen sichtbar, ältere per Scrollen, ein weißer Punkt öffnet die Fahrt), **Empfehlung für heute** (aus Form und
den letzten Tagen – „Los geht's“ startet sie direkt, ein Klick aufs Training bzw. „Aufbau ›“ zeigt Profil, Blöcke und Verpflegung),
Wochenziel in Minuten mit Zonen-Balken für die Woche und Säulen je Tag, nach Leistungszonen gestapelt (grau = ohne Leistungsdaten), **Wochen-Challenges**
(drei Aufgaben, jede Woche neu und an deine letzten vier Wochen angepasst – alle drei geschafft gibt einen Erfolg), Form (Fitness/Ermüdung/Form),
nächste Ziele (Meilenstein, nächstes Trikot, Level), letzte Fahrten, neueste Erfolge, Bestwerte der letzten 90 Tage und
die Community. Jede Kachel führt per Klick an die passende Stelle. Ist intervals.icu verbunden, steht ganz oben die **geplante Einheit
des Tages** – auch aus TrainingPeaks, wenn dort der Kalender mit intervals.icu verbunden ist (siehe [TRAINING.md](TRAINING.md)).
**Zeit heute** (wie üblich, 30–120 min) passt die Empfehlung an die Zeit an, die du hast.
Fitness, Ermüdung und Form stehen mit einer Nachkommastelle da, das Wochenziel lässt sich auf Zehntel genau einstellen (z. B. 6,5 h).

![Home](images/home.jpg)

**FTP-Hinweis**: Rechnet die App noch mit dem Startwert, schlägt Home als Erstes einen FTP-Test vor (Rampentest, 20-Minuten-Test oder
„Ich kenne meine FTP“). Später meldet sich die Karte nur, wenn es einen Grund gibt: Deine Fahrten belegen mindestens 3 % mehr, du hast
harte Trainings mehrfach reduziert, oder der Wert ist älter als acht Wochen. „Später“ blendet sie eine Woche aus.

![FTP-Hinweis auf Home](images/home-ftp.jpg)

**Trainingsplan aktiv?** Dann steht ganz oben, was als Nächstes kommt: *Heute*, *Morgen* oder der Wochentag, das Training mit Verlauf
(Klick zeigt den Aufbau), die Planwoche Mo–So mit Status (✓ erledigt, ↺ ersetzt, – verpasst) und die Einheiten danach.
Gestern verpasst und heute frei? Dann bietet RideApp das Nachholen an, außer morgen steht nach einem harten Training gleich das nächste harte an.
**📅 Erinnern** lädt die nächsten Einheiten als Kalenderdatei mit Uhrzeit und Vorlauf. Solange der Plan läuft, ersetzt er die Empfehlung für heute.
**Wochenziel und Challenges** kommen dann aus dem Plan: Wer den Plan fährt, schafft beides. Keine Zeit? **Auf morgen verschieben**
tauscht die Tage. **⏸ Pausieren** hält den Plan bei Krankheit, Urlaub oder Zeitmangel an; nichts gilt dann als verpasst.

![Nächste Einheit im Trainingsplan](images/home-plan.jpg)

![Plan pausieren](images/plan-pause.jpg)

**Woche**: Jede Säule ist ein Knopf – ein Klick öffnet die Fahrt des Tages, bei mehreren Fahrten klappt eine Liste auf. Heute ist
gestrichelt umrandet.

![Wochen-Säulen nach Zonen](images/home-week.jpg)

## Fahren
Virtuelle Strecke mit Physik und echten Kurven (hier der Anstieg am Gipfelsturm) – dein Avatar fährt mit Trikot, Socken und Helm aus der Umkleide.
**Steigungen sieht man**: Die Straße steigt als Rampe über das Gelände (Höhen 2,5-fach überhöht), ab etwa 5 % geht der Fahrer in den
Wiegetritt, und oben links zeigt die **Höhenvorschau** die nächsten 2 km in Steigungsfarben mit Höhenmetern und steilster Stelle – so
ist klar, warum es gleich langsamer wird. Jeder Abschnitt ist so steil gezeichnet, wie es seiner echten Steigung entspricht (12 % steiler als
8 %, 18 % steiler als 12 %) – auch bei importierten GPS-Strecken. Physik und Bild werden zweimal pro Sekunde fortgeschrieben, dazwischen
gleitet die Anzeige weich nach – ohne nachzuhängen: Kilometerschilder, Kurven und Steigung erscheinen genau an der Stelle, die Distanz
und Steigungsanzeige melden. In Kurven legt sich der Fahrer so weit, wie es Tempo und Radius verlangen. **Das Tempo sieht man**:
Leitpfosten alle 25 m und die Mittellinie ziehen vorbei, ab etwa 25 km/h kommen feine Fahrtwind-Streifen an den Rändern dazu
(bei „Bewegung reduzieren“ im System aus).
Oben die **Zielbox**: Zielleistung in der Zonenfarbe, Restzeit mit Balken, der sich von links nach rechts füllt, und was **danach** kommt.
Am Ende jedes Blocks steht ein **Tor in der Farbe des nächsten Blocks** auf der Strecke; oben rechts die **Minikarte** mit Position,
Runde („Runde 2“) und Abstand zum nächsten Tor. Alle Strecken sind geschlossene Runden – Karte und Kurven im Bild passen zueinander,
die km-Schilder zählen je Runde. Belastungsblöcke mit Sternen und Intensität,
Bestwerte heute vs. 90 Tage (Klick auf den 90-Tage-Wert öffnet die Fahrt mit dem Bestwert; ein neuer Bestwert wird während der
Fahrt sofort eingeblendet), große, aus der Entfernung lesbare Werte rechts, Verpflegungsplan. Zur Einnahmezeit erscheint ein Verpflegungs-Hinweis – quittieren mit
**A** am Zwift-Controller, der Leertaste oder per Klick.

![Fahrmodus](images/ride.jpg)

**Schalten** (Zwift-Controller oder ↑/↓): im Workout ±1 % Intensität (großer Schritt ±5 %). Die **freie Fahrt** startet im
**Strecken-Modus**: Der Widerstand folgt der Steigung, die Gänge 1–24 verschieben sie um je 0,6 %. Der Trainer bekommt dazu Roll- und
Luftwiderstand des aktiven Rads. Bis der Trainer einen neuen Wert bestätigt, steht in der Zielbox „Trainer übernimmt …“; lehnt er ab,
erklärt ein roter Hinweis den Grund, und die App sendet automatisch erneut.

![Strecken-Modus mit Gang und Widerstand](images/ride-gears.jpg)

**Watt-Lock** – feste Watt wie im Training, ohne ein Workout zu wählen: **Hoch und Runter gemeinsam 3 s halten** (Zwift Click + und −,
beide Play-Schalttasten oder ↑+↓ auf der Tastatur; ein Ring zählt herunter), alternativ **L**, **Z** oder der Knopf „🔓 Watt-Lock“.
Start ist deine aktuelle Leistung (auf 5 W gerundet). Danach ändert jeder Schaltschritt das Ziel um **1 W**, gehalten springt es alle
0,25 s um **5 W**, das Steuerkreuz bzw. Shift+↑/↓ um 10 W. Aktiv: Schloss „🔒 Watt-Lock“ und farbiger Rahmen an der Zielbox. Dieselbe
Kombination löst den Lock wieder. Details: [CONTROLLER.md](CONTROLLER.md#watt-lock-freie-fahrt).

![Watt-Lock in der freien Fahrt](images/ride-wattlock.jpg)

**Geräte verbinden:** Das Verbindungs-Symbol oben rechts hat je einen Platz für Trainer, Steuerung und Herzfrequenz. Erkannt werden
Trainer mit FTMS (die meisten aktuellen: Wahoo KICKR, Zwift Hub, Tacx NEO 2T, Elite, Saris …), ältere Tacx (FE-C) und ältere KICKR
(Wahoo-Protokoll); Leistungsmesser liefern nur Messwerte. Das erkannte Protokoll steht beim verbundenen Trainer.
Liste aller Geräte: [GERAETE.md](GERAETE.md).

![Verbindungsmenü](images/connections.jpg)

Am Berg: Rampe, Wiegetritt und Höhenvorschau.

![Anstieg im Fahrbild](images/world-climb.jpg)

Im letzten Block wartet die **Zieleinfahrt**: Zielbogen mit Zielflagge, Absperrgitter auf den letzten 250 m, „Danach: 🏁 Ziel“ in der Zielbox und
„🏁 Ziel 110 m“ in der Minikarte. Wer genau zum Trainingsende über die Linie fährt, bekommt Konfetti:

![Zieleinfahrt](images/ride-finish.jpg)
![Im Ziel](images/ride-finish-done.jpg)

Im Ziel geht es mit **„🚴 Frei weiterfahren“** in derselben Fahrt weiter (oder Leertaste). Nach dem Speichern öffnet sich die
**Zusammenfassung** als Fenster: Kernzahlen, Highlights (Bestwerte, beste Werte seit 90 Tagen), Verlauf in Zonenfarben mit Ziel-Linie,
Zeit in Zonen, Plan gegen Ist, Form morgen und die Bilanz. Nach einem **FTP-Test** steht hier die neue FTP mit „FTP übernehmen“
(Beispiel mit dem Simulator):

![Zusammenfassung nach der Fahrt](images/ride-summary.jpg)

Eigene **A→B-Strecken** (aus GPX/FIT, Planung oder Outdoor-Fahrt) fährst du indoor hin und zurück. Den **Wendepunkt** siehst du
kommen: Schilder „↶ Wende 500 m / 200 m“ am Rand, ab 500 m der Hinweis „↶ Wendepunkt in … m“ direkt unter der Zielbox (er verdeckt keine anderen Anzeigen), dann Banner, blaues Wende-Schild und
Pylonen auf der rechten Fahrbahn – die Straße macht eine Kehre nach links. Danach „↩ Rückweg · noch … km bis zum Start“, in der
Minikarte ist die Wende als ↶ markiert und der Punkt läuft den Weg zurück. Am Start wendet die Straße wieder in die Startrichtung.

![Wendepunkt einer A→B-Strecke](images/ride-turnaround.jpg)

**Echte Umgebung** bei eigenen Strecken: Die Desktop-App holt Gebäude, Kirchen, Burgen, Denkmäler, Brunnen, Parks, Wald, Felder,
Wasser, Brücken, Windräder und Türme aus OpenStreetMap und zeichnet sie einfach, aber erkennbar an ihre echte Stelle – mit Namensschildern
und dem Hinweis „⛪ St. Martin · rechts in 70 m“ rechts unter der Minikarte. Start und Ziel (je 500 m) bleiben privat. Die Bilder zeigen eine erfundene Ortschaft:

| Durchs Dorf | Felder, Burg und Windräder |
|---|---|
| ![Echte Umgebung: Dorf mit Kirche und Brunnen](images/ride-surroundings.jpg) | ![Echte Umgebung: Burg und Windrad](images/ride-landmarks.jpg) |

**Ortsschilder** zeigen, wo du bist: gelb am Ortseingang, durchgestrichen am Ortsausgang mit dem nächsten Ort und seiner Entfernung.
Die Minikarte nennt den Ort („📍 Lindenau“) bzw. den nächsten („→ Seehausen 170 m“). Geplante Routen fährst du **1:1** – jede Kurve
wie geplant, ohne Glättung. Bekannte Bauwerke wie das Ulmer Münster oder der Stuttgarter Fernsehturm haben eigene Modelle.

![Ortsausgang mit Ortsschild und nächstem Ort](images/ride-townsign.jpg)

Rechts oben steht im Training die **Restzeit** („Rest · von 1:00:00“), die gefahrene Zeit klein darüber; in der freien Fahrt die Fahrzeit.

Links: **Gemeinsam fahren** – verbundene Mitglieder, die gerade fahren, mit ihrer Strecke (📍). Schon vor dem Start siehst du, wer
wo unterwegs ist; **Mitfahren** wechselt auf dieselbe Strecke. Die Werte (km, Tempo, Zeit) erscheinen, sobald du selbst fährst
(Beispieldaten):

![Gemeinsam fahren vor dem Start](images/live-panel.jpg)

Wer auf derselben Strecke fährt, erscheint als Punkt in der **Minikarte** oben rechts – Name beim Überfahren mit der Maus, ein Klick
auf den Punkt oder auf den Eintrag links hebt die Person hervor:

![Verbundene auf der Minikarte](images/minimap-friends.jpg)

![Gemeinsam fahren während der Fahrt](images/ride-together.jpg)

**Sechs Welten**: Seenland, Wald und Alpen, dazu **Küste** (Palmen, Meer, Inseln), **Canyon** (Tafelberge, Kakteen, Abendsonne) und
**Stadt bei Nacht** (Sterne, Mond, Skyline mit erleuchteten Fenstern, Laternen). Die Streckenauswahl ist nach Welten gruppiert.

| Stadt bei Nacht | Küste | Canyon |
|---|---|---|
| ![Stadt bei Nacht](images/world-city.jpg) | ![Küste](images/world-coast.jpg) | ![Canyon](images/world-desert.jpg) |

## Garage
Zwei Bereiche: **🚲 Räder** und **👕 Umkleide**.

### Räder
Oben stehen deine Räder als **Radstall**, jedes mit Kilometern, Tempo bei 200 W und einer **Gesamtwertung** (Alltag, Touring,
Sport, Pro, Elite). Darunter steht das gewählte Rad im **Showroom**: auf einer beleuchteten Bühne mit Spiegelung, mit vier
**Spielwerten** von 0 bis 100 (Aero = CdA, Klettern = Tempo bei 7 %, Rollen = Crr, Antritt = 0 → 30 km/h). Die Werte kommen
direkt aus dem Fahrmodell, nichts ist ausgedacht. Daneben stehen der **Kilometerzähler** (km, Stunden, Fahrten, längste Fahrt)
und ein Hinweis, wenn eine Wartung fällig ist.
Neue Indoor-Fahrten zählen automatisch für das aktive Rad. Outdoor-, importierte und ältere Fahrten ordnest du im Tagebuch über das
Feld **🚲 Rad** zu.

Räder mit Typ, Gewicht, Laufrädern, Reifen, Sitzposition und Antrieb – das Fahrmodell zeigt sofort, was das an Tempo bringt.
Neue Radtypen kommen mit den Levels (Aero ab L8, Zeitfahrrad ab L15, Superbike ab L35, Retro-Stahlrad ab L40).
Jedes Rad hat ein **eigenes Bild**: Rahmenform je Typ, Laufräder (Hochprofil, Scheibe), Reifenbreite, Lenker (Rennlenker, Flatbar,
Aufleger), Schutzbleche und Gepäckträger beim Stadtrad. Die **Rahmenfarbe** ist frei wählbar (12 Farben oder Vorlage). Das aktive Rad
steht oben im Kopf und unten im Fahrbild (Klick öffnet die Garage).

![Garage](images/garage.jpg)

In der **Werkstatt** stellst du das Rad ein und lackierst es: **Uni, Verlauf oder Streifen**, mit Rahmen- und Akzentfarbe.
Rechts daneben:
- **Upgrade-Tipps** nennen die Änderungen, die am meisten bringen (z. B. „Reifen: Rennreifen +0,6 km/h Ebene“). „Einbauen“
  übernimmt sie mit einem Klick.
- **Wartung** führt Buch über Kette ölen (300 km), Schweiß abwischen (15 h), Kette messen (3000 km) und Kassette (9000 km).
  „Erledigt“ setzt den Zähler zurück. Gezählt werden alle Fahrten mit diesem Rad, dazu der Kilometerstand bei Übernahme.
- **Fahrten ohne Rad** stehen direkt darunter: ankreuzen und dem Rad zuordnen, ohne Umweg über das Tagebuch. Neue Indoor-Fahrten
  bekommen das aktive Rad automatisch.
- **Leistungsmesser am Rad** (Standard: aus): Für Outdoor-Räder mit Kurbel-, Pedal- oder Nabenmesser. Eingeschaltet zählen Fahrten
  mit diesem Rad für deine Bestwerte, wenn ihre Datei gemessene Leistung enthält ([OUTDOOR.md](OUTDOOR.md#leistungsmesser-am-outdoor-rad)).

![Werkstatt mit Lackierung, Upgrade-Tipps und Wartung](images/garage-shop.jpg)

![Fahrten einem Rad zuordnen](images/garage-assign.jpg)

Im **Rad-Duell** fahren zwei Räder (deine oder Vorlagen) mit derselben Leistung über eine eingebaute Strecke. Das Ergebnis zeigt
die Zeiten und den Vorsprung im Ziel:

![Rad-Duell](images/garage-duel.jpg)

![Alle Radtypen](images/bikes.jpg)

Im Fahrbild sitzt der Avatar auf genau diesem Rad (Ansicht von hinten): Rahmenfarbe, Reifenbreite, Scheibenrad, Aufleger mit
Zeitfahrhelm und tiefer Haltung, aufrecht auf dem Stadtrad; nachts leuchtet das Rücklicht.

![Räder im Fahrbild](images/ride-bikes.jpg)

### Umkleide
Links steht dein Fahrer im aktuellen Outfit, rechts wählst du **Trikots, Brillen, Socken und Helm**. Zehn Brillen (vom Klarglas bis zum
Gold-Visier) und zwölf Paar Socken (Biene, Bergziege, Heiße Waden, Brezn …) kommen nach und nach mit den Levels dazu; gesperrte Teile
zeigen, ab wann es sie gibt. **Sondertrikots** – Weiß, Grün, Gelb, Berg, Rosa, Meister, Regenbogen, Retro, Gold – verdienst du dir durch
Fortschritt und Level, das eigene Trikot gestaltest du mit Farbe, Muster und Akzent.
Was du hier anziehst, trägt dein Avatar überall: Kopfzeile, Home, Profil, Community, Handy und Fahrbild.

![Umkleide](images/wardrobe.jpg)

## Trainings
Vier Bereiche: **Workouts · Pläne · Strecken · Baukasten**. Details: [TRAINING.md](TRAINING.md).

**Workouts**: 149 Trainings in Kategorien mit Dauer, TSS, Verpflegung und Anstrengung in Chilis. 100 davon beruhen auf der
Trainingswissenschaft (z. B. 30/15 nach Rønnestad, 4 × 8 nach Seiler, Ermüdungsresistenz) und tragen eine kurze Einordnung 📚.
Dauer und Art lassen sich kombiniert filtern (z. B. 30–60 min + VO2max); unter **„Weitere Filter“** kommen alle Kennzahlen der
Karten dazu – TSS, Intensität (IF), Spitze (% FTP), Wirkung, Erholungszeit, „Passt heute“ und Herkunft (Bibliothek, Studien,
Baukasten, Datei, Plan) –, und **„Sortieren nach“** ordnet nach Dauer, TSS, IF, Chilis, Spitze, Energie (kJ), Erholung, Passung
oder Name, auf- oder absteigend. Jede Karte zeigt, ob das Training **zu deiner heutigen Form
passt** (★ ideal, ✓ passt, ! mit Vorsicht, ✕ heute eher nicht); „Passend zu meiner Form“ filtert danach. Ein Klick auf eine Karte öffnet die **Vorschau**: Ablauf Block
für Block mit Watt zu deiner FTP, Zeit je Zone, Kennzahlen und Verpflegung – direkt fahren oder anpassen. Erholung gibt es in jedem
Zeitrahmen von 15 min bis 2 h. In der Vorschau erklärt **„Für dich heute“** Wirkung, Nutzen und die Auswirkung auf deine Form
(Form morgen, Fitness, Ermüdung, Erholungstage).

![Trainings](images/trainings.jpg)

![Weitere Filter und Sortierung](images/trainings-filter.jpg)

![Für dich heute](images/training-advice.jpg)

**Datei importieren**: Trainings aus TrainingPeaks, intervals.icu, Zwift oder TrainerRoad als ZWO, MRC oder ERG – sie landen unter
⭐ Meine und öffnen sich in der Vorschau.

![Importiertes Training](images/workout-import.jpg)

**Pläne**: Der **Plan-Finder** fragt nach Ziel, Trainingstagen, Stunden pro Woche, längster Einheit, Level und auf Wunsch nach einem
Termin. Er zeigt die passendsten Pläne mit Übereinstimmung in Prozent und Begründung, schon auf deine Tage und Zeiten zugeschnitten.

![Plan-Finder](images/plan-setup.jpg)

Darunter steht der fertige Plan: Umfang, Belastung je Woche und jede Woche zum Durchblättern.

![Zugeschnittener Plan](images/plan-detail.jpg)

Unter **Alle Pläne** liegen alle 35 Pläne mit Suche und Filter nach Ziel, sechs davon **von Profis inspiriert** (mit Quelle).

![Alle Pläne](images/plan-library.jpg)

Der aktive Plan läuft im 3:1-Rhythmus und passt sich nach jeder Woche an Erfüllung, Form und FTP an.

![Aktiver Plan](images/plan-active.jpg)

An jeder kommenden Einheit legst du über die Tagesauswahl einen anderen Tag derselben Woche fest. Liegen danach zwei harte Tage
hintereinander, warnt die App.

**Baukasten**: eigene Workouts per Drag & Drop aus Bausteinen, alle Ziele in % FTP mit Watt-Anzeige für deine FTP.

![Baukasten](images/builder.jpg)

**Strecken**: 17 Kurse von 3 bis 60 km in sechs Welten, filterbar nach Länge und Gelände, mit Höhenprofil.

![Welten & Strecken](images/routes.jpg)

## Tagebuch und Fahrt-Detail
Alle Fahrten mit Kategorien, Zonen, Höhenmetern und TSS. Im Detail: Kennzahlen, Workout-Profil, Verlauf, Bestwerte dieser Fahrt
im Vergleich zum Bestwert davor (mit Datum und Sprung zur Bestwert-Fahrt), Teilen in die Community, Export als **FIT** (Leistung, HF,
Trittfrequenz, Tempo, Höhe sekundengenau, dazu NP/TSS/IF und FTP der Fahrt – für Garmin Connect, Strava, TrainingPeaks, intervals.icu) oder TCX.
Die **Art der Fahrt** (Grundlage, Tempo, Schwelle …) bestimmt RideApp aus der Zeit in jeder Intensität und nennt den Grund dazu
(„39 min ab 95 % FTP“). Passt sie nicht, wählst du im Fahrt-Detail selbst eine andere ([so wird gerechnet](TRAINING.md)).
Direkt nach einer Fahrt zeigt die **Bilanz** oben verdiente Tropfen, Level-Fortschritt, Wochenziel, Challenges und die neuen Erfolge.

![Tagebuch](images/diary.jpg)

**Zwift-Fahrten importieren**: in der Desktop-App direkt aus dem Zwift-Ordner oder über intervals.icu (auch Rouvy) – ohne Export von Hand.
intervals.icu verbindest du wie Strava und Wahoo unter Profil → Einstellungen → **Verbindungen**; „Fahrten holen“ springt in den Import.
**Wahoo-Fahrten** (ELEMNT BOLT): Beim Start zeigt RideApp „2 neue Fahrten bei Wahoo“; in der Liste übernimmst oder lehnst du jede
Fahrt ab – ins Tagebuch kommt nur, was du übernimmst.

![Import](images/import.jpg)
![Fahrt-Detail](images/ride-detail.jpg)

**Wie hat es sich angefühlt?** Ein Tipp von 1 bis 10, auf Wunsch mit Notiz – in der Zusammenfassung oder später im Detail. Empfehlung und
Plan berücksichtigen die Angabe; sie bleibt auf deinem Rechner.

**Was sagt der Puls?** Drei Antworten: Steigt der Puls bei gleicher Leistung (**Entkopplung**)? Wie viel Watt je Herzschlag gegenüber
ähnlichen Fahrten (**Tagesform**)? Wie viel der **Herzfrequenzreserve** hast du genutzt? Hinweise, keine Diagnose.

![Was sagt der Puls?](images/ride-heart.jpg)

**Vergleichen:** „⇄ 4“ vor einer Fahrt heißt: Vier Fahrten haben denselben **Intensitätsverlauf** (in % FTP), diese mitgezählt. Ein Klick
öffnet den Vergleich, alle sind sofort gewählt. Der Name spielt keine Rolle, auch Importe aus Zwift werden erkannt. Antippen nimmt eine
Fahrt heraus oder wieder dazu, „Nur erste und letzte“ zeigt die Entwicklung auf einen Blick. Fahrten mit nur ähnlichem Verlauf stehen
eingeklappt darunter und lassen sich dazunehmen. Oben steht das Fazit in einem Satz („Gleiche Leistung bei 6 Schlägen weniger – du bist
fitter geworden“), darunter Leistung, Puls und Trittfrequenz Block für Block und als Verlauf übereinander, in % FTP oder Watt.

![Fahrten mit gleichem Verlauf im Vergleich](images/compare.jpg)

![Leistung, Puls und Trittfrequenz Block für Block](images/compare-blocks.jpg)

## Auswertung
Woche, Monat, Jahr oder **Gesamt** – mit Trainingszeit, Spaß-Einheiten, Fitness & Form (CTL/ATL/TSB), Zonen und Kategorien.
Der Vergleich mit dem Vorzeitraum ist fair: In einer laufenden Woche zählt vom Vorzeitraum nur derselbe Zeitabschnitt.
Bestwerte im Zeitraum und Allzeit-Werte öffnen per Klick die Fahrt.

![Auswertung](images/period.jpg)

**Effizienz**: Watt je Herzschlag aus deinen ruhigen Indoor-Fahrten über ein halbes Jahr. Steigt die Linie, wird deine Grundlage besser.

![Verlauf der Effizienz](images/efficiency.jpg)

## Profil: Track Record, Fahrerprofil, Einstellungen
Das Profil hat drei Bereiche:
- **🏆 Track Record** – was du geleistet hast: Gesamtwerte, nächstes Ziel, Wochenfortschritt, Bestleistungen, Erfolge, Level.
- **🧍 Fahrerprofil** – wer du bist: Name, Avatar, Alter, Körper & Leistung (Gewicht, Größe, FTP, Herzfrequenz), deine Leistungs- und
  HF-Zonen und das Wochenziel. Daraus rechnet die App Zonen, W/kg, Kalorien, Tempo und Empfehlungen.
- **⚙ Einstellungen** – wie die App arbeitet: Anzeige & Einheiten, Verpflegung, Verbindungen (Strava, Wahoo, intervals.icu),
  Community und Datensicherung. Eine Sprungleiste oben führt direkt zum Bereich.

Track Record: Gesamtwerte, nächstes Ziel, Wochenziel; Bestleistungen je Dauer mit Datum (Klick öffnet die Fahrt), Erfolge und Level-System.
Bestleistungen gibt es von 5 s bis 90 min. Bist du schon einmal mindestens 2 h mit gemessener Leistung gefahren, kommen 120, 150, 180 … min dazu.
Es zählen Indoor-Fahrten (dort misst der Trainer) und Outdoor-Fahrten mit einem Rad, bei dem du in der Garage „Leistungsmesser am Rad“
eingeschaltet hast. Geschätzte Leistung zählt nie. Der Vergleichswert „Stand am …“ hängt nur vom gewählten Datum ab (Bestwerte der 90 Tage davor), nicht vom
Zeitraum links daneben.
**Leistung in Ermüdung** zeigt, was nach 1.000, 1.500, 2.000 und 2.500 kJ noch geht, verglichen mit dem frischen Wert:

![Leistung in Ermüdung](images/fatigue.jpg)

Im Fahrerprofil wählst du die Grundlagen deines Avatars: Fahrer, Emoji, Initialen oder eigenes Foto (bleibt lokal). Kleidung gibt es in der
[Umkleide](#umkleide). Auch Muster, Farben und Räder (Aero ab L8, Zeitfahrrad ab L15, Superbike ab L35, Retro-Stahlrad ab L40) kommen mit den Levels;
bis Level 30 ist alles Grundlegende frei. Höhenmeter zeigt das Profil auf Wunsch als Berge („12× Zugspitze“, Everest, Mont Blanc …).
Level-Aufstiege und neue Trikots werden mit einer kleinen Feier angekündigt; ein neues Trikot ziehst du dort mit „Jetzt tragen“ an.

![Profil](images/profile.jpg)
![Fahrerprofil](images/profile-rider.jpg)
![Einstellungen](images/profile-settings.jpg)

## Outdoor: Tour planen
Pins auf der Karte, Rennrad-Routing (Straße statt Schotter), Höhenprofil, Fahrzeit; speichern, indoor nachfahren, GPX/FIT, an Wahoo senden.
In der Liste rechts ordnest du Punkte mit ↑/↓ oder per Ziehen um, „+ Punkt“ setzt einen neuen dazwischen – oder einfach auf die blaue
Route klicken. Unter „Untergrund erlauben“ wählst du, worauf du fahren willst (z. B. nur Asphalt) – die Route meidet alles andere.
Unten zeigt der Balken, wie viel Asphalt, Pflaster, Schotter oder Naturweg die Tour hat (aus OpenStreetMap).

![Tour planen](images/outdoor-plan.jpg)

**Meine Strecken**: gespeicherte Touren und Strecken aus Fahrten. Ein Etikett zeigt die Herkunft – etwa „Fahrt mit Wahoo · ELEMNT BOLT“,
„GPX von Komoot“ oder „FIT-Datei von Wahoo“ – daneben „bei Wahoo“, wenn die Strecke schon an den Radcomputer geschickt wurde.

![Meine Strecken mit Herkunft](images/my-routes.jpg)

Darunter steht je Strecke, was die **echte Umgebung** enthält („🏘️ Echte Umgebung: 🏠 312 Gebäude · ⛪ 9 Wahrzeichen · Wald 38 % ·
unterwegs: …“) – neue Strecken laden sie automatisch, „Laden“/„Aktualisieren“ holt sie neu.

## Outdoor: Analyse mit Wetter und Untergrund
Datum und Startzeit wählen – Temperatur, Luftdruck und Wind kommen von Open-Meteo (Vorhersage oder Archiv) und bleiben anpassbar.
Den Untergrund musst du nicht mehr auswählen: er wird aus OpenStreetMap bestimmt und je Abschnitt in die Physik gerechnet.

![Wetter zu Datum und Startzeit](images/outdoor-weather.jpg)

Am Ende stehen die Anteile je Untergrund in % und km, daneben die Energieaufteilung und die Anstiege.

![Untergrund-Auswertung](images/outdoor-surface.jpg)

## Community
Mit Einladungscode – oder ohne Code per **Anfrage an den Verwalter**. Vor dem Beitritt erklärt eine Willkommensseite, was die Community bietet und was **nie** geteilt wird.
Danach begrüßt dich oben ein Kopfbereich mit deiner Woche, deinem Rang und den aktiven Mitgliedern. Der **Feed** (Alle/Gefolgt) ist
nach Tagen gruppiert, mit großen Kennzahlen je Fahrt und farbigen Erfolgskarten; rechts daneben die Woche der Community mit
gemeinsamem km-Ziel und die Fleißigsten der Woche. Das **Dashboard** zeigt ein Podium und Bestenlisten (Stunden/km/TSS), die
**Mitglieder** erscheinen als Karten mit Avatar, Level und Wochenbalken.
Der Verwalter der Community trägt in der Liste den Tag **Admin**. Wer sich gegenseitig folgt, ist **verbunden** und sieht sich beim Fahren links im Fahrbild unter „Gemeinsam fahren“
(Strecke, km, Tempo, Fahrzeit, Training – Watt nur auf Wunsch), auf derselben Strecke auch in der Minikarte, und kann sich mit 👋 zuwinken. Standardmäßig aus.
Der gemeinsame Server `https://myrideapp.duckdns.org` ist beim Beitreten schon eingetragen – du brauchst nur einen
Einladungscode.

**Kein Code?** „Ohne Code anfragen“ → Name und kurze Nachricht → **Beitritt anfragen**. Die App zeigt ein **Prüfwort**, das der Verwalter
neben deiner Anfrage sieht – kurz abgleichen, dann schaltet er dich frei, und du bist ohne weiteren Schritt Mitglied:

![Anfrage ohne Code](images/community-request-form.jpg)
![Anfrage wartet auf Freischaltung](images/community-request-pending.jpg)

**Teilen ist anfangs aus:** erst unter Profil → Einstellungen → Community „Fahrten in der Community teilen“
einschalten, dann erscheinen deine Fahrten im Feed. Eigenen Server betreiben: [Anleitung](COMMUNITY-SERVER.md).

![Community-Feed](images/community-feed.jpg)
![Community-Dashboard](images/community-dashboard.jpg)
![Community-Mitglieder](images/community-members.jpg)

**Am Handy:** Profil → Einstellungen → Community → „📱 Handy verbinden“ zeigt einen **QR-Code** für 10 Minuten. Mit der
Handy-Kamera scannen, Link öffnen – schon siehst du Home, deine Fahrten, Feed, Woche und Mitglieder (nur lesen). Ohne Kamera geht es per Code.
Verbundene Geräte meldest du dort auch wieder ab. Details: [COMMUNITY.md](COMMUNITY.md#am-handy-ansehen-web-nur-lesen).

![Community am Handy](images/community-web.jpg)

Mit dem Häkchen **„Fahrt-Details und Statistik am Handy“** wird **Home** zum Dashboard: ganz oben der **Wochen-Streak**
(Wochen in Folge, Punkte je Tag), dann **Diese Woche** (Fahrzeit vs. Wochenziel, Zeit je Zone, Mo–So als Säulen) und **Fitness & Form** (Verlauf von Fitness und Ermüdung,
Form-Einordnung), die letzten Fahrten und **Meine Statistik**. Der Reiter **Ich** enthält alle deine Fahrten mit Zonen-Balken,
Suche, Filter und Sortierung sowie das Abmelden. Einen Tag der Woche antippen öffnet
die Fahrt (bei mehreren Fahrten erst eine kurze Liste); zurück geht es durch **Wischen zur Seite** oder mit der Zurück-Taste des Handys –
an dieselbe Stelle, ohne Neuladen.

![Start am Handy](images/community-web-home.jpg)

Läuft ein **Trainingsplan**, steht die nächste Einheit ganz oben, mit „Danach im Plan“ und **Erinnern lassen** (Kalenderdatei).

![Trainingsplan am Handy](images/community-web-plan.jpg)

![Tag antippen und zurück wischen](images/community-web-navigation.jpg)

Danach folgt **Meine Statistik** (Level, Fahrzeit, km, Hm,
Brezn und Berg – Gesamt/Indoor/Outdoor für Gesamt, 90 Tage oder 7 Tage), darunter deine Fahrten der letzten 12 Monate, je Fahrt die
Key Facts, die beste Leistung je Dauer wie im Tagebuch (5 s bis 90 min, bei längeren Fahrten 120, 150, 180 … min) im Vergleich zum
Bestwert der 90 Tage davor (⭐ = neuer Bestwert) und die Zeit in den Leistungs- und HF-Zonen (HF nur mit deiner Freigabe;
die Wochenkarte auf Home zeigt die HF-Zonen der Woche). Verbundene Mitglieder sehen die Details nur zu Fahrten, die du teilst. Aktualisieren: nach unten ziehen.

![Fahrt-Details am Handy](images/community-web-details.jpg)

![Alle Dauern, HF-Zonen je Fahrt und je Woche](images/community-web-hr.jpg)

Mit dem zusätzlichen Häkchen **„Verläufe am Handy“** zeigt jede eigene Fahrt ihre **Verläufe** – Leistung, Herzfrequenz (nur mit
dem eigenen Häkchen „Herzfrequenz-Verlauf mit hochladen“) und Trittfrequenz untereinander mit gemeinsamer Zeitachse. Antippen zeigt
die Werte zu diesem Zeitpunkt. **„FIT herunterladen“** baut die FIT-Datei direkt im Handy-Browser – zum Weitergeben an Garmin
Connect, Strava oder TrainingPeaks. Verbundene sehen Verläufe nur, wenn du es erlaubst, und nur bei Fahrten, die du teilst.

![Verläufe und FIT-Download am Handy](images/community-web-curves.jpg)

**Meine Statistik** (im Reiter **Home**, nur für dich):

![Statistik, Bestwerte und Fahrten am Handy](images/community-web-stats.jpg)

Die Karte **Bestwerte** auf Home stellt je Dauer die letzten 90 Tage und die Allzeit nebeneinander; Antippen öffnet die Fahrt.

**Community verwalten (nur der Verwalter):** Wer den Server betreibt, übernimmt einmal mit einem Einmal-Code vom Server die
Verwaltung (Profil → Einstellungen → Community → „Verwaltung übernehmen“). Danach erzeugst du Einladungscodes direkt in der App –
je **Kreis** (z. B. „Engster Kreis“, „Freunde“, „Bekannte“), für 1–20 Personen und 1–30 Tage, mit fertiger Nachricht zum Kopieren.
Je Kreis schaltest du Community, Gemeinsam fahren, Fahrt-Details und Handy-Ansicht frei, legst fest, ob der Kreis alle sieht oder
nur sich selbst, **pausierst** ihn mit einem Klick oder löst ihn auf. Mitglieder verschiebst du zwischen Kreisen oder entfernst sie.
Mitglieder sehen keine Kreis-Namen, nur was für sie freigeschaltet ist. Details: [COMMUNITY.md](COMMUNITY.md#kreise-und-verwaltung-nur-der-verwalter).

![Community verwalten](images/community-owner.jpg)

Offene **Beitrittsanfragen** stehen oben in der Verwaltung – mit Prüfwort, Nachricht und Kreis-Auswahl; **Freischalten** oder
**Ablehnen**. „Anfragen ohne Code erlauben“ schließt die Tür jederzeit:

![Beitrittsanfragen verwalten](images/community-requests-owner.jpg)

> Die Bilder stammen aus der EXE (Stand Januar 2027) und lassen sich neu erzeugen: App und Community lokal starten
> (`pnpm desktop`, `pnpm community`) und die Ansichten aufnehmen. Namen in den Bildern sind Beispielnamen.
