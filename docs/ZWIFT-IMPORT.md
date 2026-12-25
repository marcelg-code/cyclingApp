# Bisherige Zwift-Fahrten übernehmen

RideApp übernimmt deine Zwift-Fahrten aus den FIT-Dateien, die Zwift selbst anlegt – viele auf einmal, mit Vorschau und ohne Duplikate.
Die Dateien werden **nur lokal im Browser gelesen**, nichts wird hochgeladen. Zwift-Zugangsdaten sind nicht nötig.

## Wo liegen die Dateien?
- Auf dem Rechner, auf dem Zwift läuft: `Dokumente\Zwift\Activities` (mit OneDrive: `OneDrive\Dokumente\Zwift\Activities`).
  Jede Fahrt ist eine `.fit`-Datei, benannt nach Datum und Uhrzeit.
- Einzeln auf zwift.com → Profil → Aktivitäten → Fahrt → Datei herunterladen.

## So geht's
1. **Tagebuch** → **Zwift-Fahrten importieren**.
2. **Ordner „Activities“ wählen** (oder einzelne Dateien wählen bzw. per Drag & Drop hineinziehen).
3. Die Vorschau zeigt je Datei Datum, Welt (z. B. „Zwift · Watopia“), Dauer, km, Ø Watt und den Status:
   *neu*, *schon im Tagebuch*, *doppelt in der Auswahl* (gleiche Fahrt aus Ordner und zwift.com), *nicht von Zwift*, *nicht lesbar*.
4. **„N Fahrten übernehmen“** – danach zeigt das Tagebuch alle Zeiträume, die Fahrten tragen den Hinweis „Zwift“.

Ein erneuter Import desselben Ordners übernimmt nur, was neu dazugekommen ist – praktisch, um regelmäßig nachzuziehen.

## Automatisch holen (Desktop-App) – ohne Export von Hand
![Import-Dialog](images/import.jpg)

Im Import-Dialog gibt es in der Desktop-App zwei Quellen, die das Suchen und Exportieren ersparen:

**Zwift-Ordner (empfohlen, wenn Zwift auf diesem Rechner läuft).** Der lokale Dienst findet `Dokumente\Zwift\Activities`
(auch unter OneDrive) selbst; ein anderer Ordner lässt sich eintragen. „Neue Fahrten aus dem Zwift-Ordner holen" liest nur Dateien,
die seit dem letzten Import dazugekommen sind (Häkchen „alle Dateien prüfen" für einen vollständigen Abgleich). Nichts verlässt den Rechner.

**intervals.icu (für Rouvy, Zwift von anderen Rechnern, Garmin u. a.).** Zwift und Rouvy haben keine öffentliche Schnittstelle,
synchronisieren aber auf Wunsch zu [intervals.icu](https://intervals.icu). Dort unter *Settings → Developer Settings* einen persönlichen
API-Schlüssel erzeugen und in RideApp einfügen – unter **Profil → Einstellungen → Verbindungen → intervals.icu** (neben Strava und
Wahoo) oder direkt hier im Import-Dialog. „Fahrten holen“ in den Verbindungen öffnet diesen Dialog. RideApp holt dann nur **Indoor-Fahrten** (VirtualRide bzw. Rollentrainer) ab dem gewählten
Datum als FIT-Datei – die Vorschau und Duplikat-Erkennung sind dieselben wie oben. Fahrten, die intervals.icu von Strava hat,
gibt intervals.icu nicht als Datei heraus; sie werden mit Hinweis übersprungen.
Dieselbe Verbindung liefert auch die **geplanten Einheiten** aus dem intervals.icu-Kalender – auch aus TrainingPeaks – auf Home
(siehe [TRAINING.md](TRAINING.md#trainings-aus-trainingpeaks-intervalsicu-zwift--co)).

Sicherheit: Der Schlüssel wird beim Verbinden geprüft und nur im lokalen Dienst verschlüsselt gespeichert (DPAPI), nie an die Seite
zurückgegeben. Abfragen nur per HTTPS an `intervals.icu`, keine Umleitungen, 30 s Zeitlimit, max. 30 MB je Datei, Dateiformat geprüft.
„Trennen" (Verbindungen oder Import-Dialog) löscht den Schlüssel.

## Was übernommen wird
- **Leistung, Herzfrequenz, Trittfrequenz, Tempo, Strecke und Höhe** genau so, wie Zwift sie aufgezeichnet hat – nichts wird geschätzt.
  Die Steigung wird aus Höhe und Strecke berechnet (geglättet über 50 m).
- **Pausen** (> 5 s ohne Messpunkt) werden ausgelassen, wie bei Fahrten in RideApp; kurze Lücken werden aufgefüllt.
- **FTP zum Fahrtdatum:** TSS, IF und Zonen rechnen mit der FTP, die laut deinem FTP-Verlauf im Profil an dem Tag galt
  (vor dem ersten Eintrag: der erste Eintrag). Trag ältere FTP-Werte also am besten vorher im Profil nach.
- Kategorie, Bestwerte, Tropfen, Fitness & Form und die automatische Sicherung berücksichtigen die Fahrten wie eigene.
- **Nicht** zu Strava hochgeladen – Zwift lädt dort meist selbst hoch.

Indoor-FIT-Dateien anderer Apps (z. B. Garmin) erscheinen als „nicht von Zwift“ und lassen sich per Häkchen ebenfalls übernehmen,
sofern sie Leistungsdaten enthalten. Outdoor-Fahrten gehören in den Bereich **Outdoor**.

## Grenzen
- Fahrten unter 1 Minute und Dateien ohne Leistungsdaten werden nicht übernommen. Max. 50 MB je Datei, 5000 Dateien je Import.
- Der Workout-Name aus Zwift steht nicht in der FIT-Datei; die Fahrt heißt nach der Welt („Zwift · Watopia“) und kann umbenannt werden.
- Zwift und Rouvy haben keine öffentliche Schnittstelle zum Abholen von Fahrten – deshalb der Weg über die Dateien bzw. intervals.icu.

Code: `packages/core/src/zwiftImport.ts` (Auswertung, Tests in `zwiftImport.test.ts`), `packages/app/src/diary/ZwiftImport.tsx`, `saveImportedRides` in `db.ts`; Dienst: `packages/desktop/src/zwiftFolder.ts`, `intervals.ts` (Tests in `packages/desktop/test/imports.test.ts`).
