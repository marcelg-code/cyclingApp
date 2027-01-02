# RideApp unter Windows installieren und nutzen

RideApp ist eine einzelne Datei (`RideApp.exe`). Sie braucht keine Installation, kein Node.js, kein pnpm und kein VS Code.

## Voraussetzungen
- Windows 10 oder 11 mit Bluetooth (für KICKR und Garmin-Uhr)
- Microsoft Edge (bei Windows dabei) oder Google Chrome – nur diese Browser unterstützen Web Bluetooth

## 1. Herunterladen
1. Im GitHub-Repository rechts auf **Releases** klicken und beim neuesten Release `RideApp.exe` herunterladen.
2. Optional, aber empfohlen: Prüfsumme kontrollieren. In PowerShell im Download-Ordner:
   ```powershell
   Get-FileHash .\RideApp.exe -Algorithm SHA256
   ```
   Der Wert muss mit dem Inhalt von `RideApp.exe.sha256` aus demselben Release übereinstimmen.
3. Die Datei an einen festen Ort legen, z. B. `C:\Users\<Name>\Apps\RideApp\RideApp.exe`.
   Tipp: Rechtsklick → *Senden an* → *Desktop (Verknüpfung erstellen)*.

## 2. Erster Start
Doppelklick auf `RideApp.exe`.

- **SmartScreen-Warnung** („Der Computer wurde durch Windows geschützt“): Die Datei ist nicht kostenpflichtig signiert.
  Auf *Weitere Informationen* → *Trotzdem ausführen* klicken. Nur bei einer Datei aus dem offiziellen Release mit passender Prüfsumme!
- Ein kleines **Konsolenfenster** zeigt „Bereit: http://127.0.0.1:5178“. Es ist der lokale RideApp-Dienst – offen lassen, solange du trainierst.
- Die App öffnet sich als **eigenes Fenster** (Edge/Chrome im App-Modus).
- Eine Windows-Firewall-Abfrage sollte nicht kommen: der Dienst lauscht nur auf `127.0.0.1` (nicht im Netzwerk erreichbar).
  Falls doch eine kommt, darfst du sie ablehnen.

Erneuter Doppelklick, während RideApp läuft, öffnet einfach ein weiteres Fenster – und zwar der **schon laufenden** Version
(Konsole: „Läuft bereits – öffne das Fenster.“). Nach einem Update deshalb zuerst die alte RideApp beenden.

**Beenden:** App-Fenster schließen und im Konsolenfenster `Strg+C` drücken (oder es schließen).

## 3. Geräte koppeln
Oben rechts sitzt neben dem Fahrrad (Garage) das **Verbindungs-Symbol**. Die drei Punkte darunter zeigen
Trainer · Steuerung · Herzfrequenz – blau = verbunden, blau blinkend = sucht, orange = fehlt bzw. keine Daten. Klick öffnet das Verbindungsmenü.
1. Zwift, die Wahoo-App und andere Trainings-Apps schließen (der KICKR erlaubt nur wenige Verbindungen).
2. **Trainer** → *Trainer suchen* → Trainer (z. B. KICKR) im Browser-Dialog auswählen. Welche Geräte gehen: [GERAETE.md](GERAETE.md).
3. **Herzfrequenz**: auf der Garmin-Uhr *Herzfrequenz übertragen* (Broadcast) starten → *HF-Sensor / Uhr suchen*.
4. **Steuerung** (optional): Zwift Play – *Links verbinden* und *Rechts verbinden*, je eine Seite pro Browser-Dialog;
   Zwift Click/Ride nur ein Platz. Details: [CONTROLLER.md](CONTROLLER.md).

Bekannte Geräte verbinden sich beim nächsten Start automatisch – ohne Klick, sobald sie eingeschaltet sind: RideApp lauscht
sofort auf ihr Signal, ein eingeschaltetes Gerät verbindet meist nach etwa einer Sekunde. Solange RideApp sucht, **blinkt der
Punkt des Geräts blau** (durchgehend blau = verbunden, nach 30 s ohne Fund wieder orange – gelauscht wird weiter), im Menü steht z. B. „sucht KICKR CORE – antreten“ – dann einfach antreten bzw. an der Uhr „HF übertragen“
starten, kein Klick nötig. Schlägt ein Versuch fehl, lauscht RideApp nach wenigen Sekunden erneut. Ein Gerät, das du mit *Trennen* abmeldest, bleibt bis zum nächsten *Verbinden* getrennt.
Zum Ausprobieren ohne Rad gibt es im Menü je einen Simulator.

> **Eigenes Browser-Profil (ab 1.14.0):** RideApp öffnet Edge/Chrome mit einem eigenen Profil unter
> `%LOCALAPPDATA%\RideApp\browser`, getrennt von deinem normalen Browser. Nur so ist die Funktion zum Wiederfinden der Geräte
> immer aktiv, auch wenn Edge schon offen ist. *Startboost* und `edge://flags` musst du dafür nicht mehr ändern.

### Einmaliger Umzug beim Update auf 1.14.0
1. Die alte RideApp beenden, dann die neue `RideApp.exe` starten. Es öffnen sich kurz hintereinander zwei Fenster: Das alte übergibt
   Fahrten, Profil, Räder, Strecken und Einstellungen, das neue übernimmt sie und zählt nach. Beide offen lassen, bis „Fertig“ erscheint.
2. Trainer, Uhr und Controller **einmal neu** verbinden. Danach verbinden sie sich von selbst.

Die alten Daten bleiben unverändert im bisherigen Browser liegen. Klappt der Umzug nicht, kannst du ihn wiederholen oder mit
„Später“ wie bisher weiterfahren; beim nächsten Start fragt RideApp erneut.

## 4. Training fahren
- Workout oder *Freies Fahren* und eine Strecke wählen → **▶ Training starten** (oder Leertaste) – die Aufzeichnung beginnt mit dem ersten Tritt.
- Hörst du auf zu treten: nach 10 s Auto-Pause (bergab rollen ab 2 % Gefälle und 10 km/h zählt als Fahren), nach weiteren 20 s die Nachfrage „Training beenden?“, nach weiteren 30 s wird
  automatisch beendet und **gespeichert**.
- **Schwerer/leichter**: Zwift-Schalter bzw. ↑/↓ – im Workout ±1 % Intensität (Shift: ±5 %), in der freien Fahrt (Strecke) ein virtueller Gang.
  **Watt-Lock** in der freien Fahrt: Taste **L**, Knopf oder ↑+↓ 3 s halten; dann ±1 W je Schritt, gehalten ±5 W, Shift ±10 W. Bis der Trainer den neuen Wert bestätigt, steht in der Zielbox „Trainer übernimmt …“.
- **Nächster Block** im Workout: Zwift-Taste **Y** bzw. **N** auf der Tastatur **5 s halten** (Ring zählt herunter, loslassen bricht ab).
- **Verpflegung:** Zur Einnahmezeit erscheint „Jetzt verpflegen“ – mit **A** (Zwift) bzw. der Leertaste quittieren; die Fahrt läuft dabei weiter.
- **Abgebrochen?** Stürzt der Rechner ab oder wird das Fenster geschlossen, ist die Fahrt bis auf höchstens 30 s gesichert. Beim nächsten
  Öffnen von *Fahren* erscheint „Unterbrochene Fahrt gefunden“ → *Fahrt speichern* oder *Verwerfen*.
- **Beenden & speichern**: Fahrt landet im Tagebuch (und wird – falls eingerichtet – zu Strava hochgeladen und gesichert).
  Fahrten unter 30 s werden nicht gespeichert.
- **Ohne Speichern beenden** (unten, im Pausen-Fenster und bei der Nachfrage): die Fahrt wird sofort angehalten, eine Rückfrage zeigt,
  was verloren geht. *Ja, verwerfen* speichert nichts – kein Tagebuch, keine Tropfen, kein Upload. *Zurück* lässt die Fahrt pausiert.

## 5. Wo liegen meine Daten?
| Was | Wo |
|---|---|
| Fahrten, Profil | im Browser-Speicher von Edge/Chrome für die Adresse `http://127.0.0.1:5178` |
| Zwischenstand der laufenden Fahrt | ebenda (LocalStorage), wird nach dem Speichern/Verwerfen gelöscht |
| Strava-/Wahoo-/Community-Zugang (verschlüsselt), Einstellungen | `%APPDATA%\RideApp` |
| Automatische Sicherung (verschlüsselt, je Nutzer) | `%APPDATA%\RideApp\backups` |

Wichtig:
- Die Fahrten sind an **Browser und Adresse** gebunden. Nutze immer denselben Browser und starte RideApp ohne `--port` (Port 5178).
- **Automatische Sicherung:** beim Start, nach jeder Fahrt und täglich. In der App gelöschte Fahrten bleiben dort erhalten und lassen sich
  unter Profil → Einstellungen → *Daten & Sicherung* wiederherstellen. Nach dem Löschen der Browserdaten („Cookies und Websitedaten“)
  dort das alte Profil mit *Profil & Fahrten übernehmen* wieder koppeln.
- Die automatische Sicherung ist an dein Windows-Konto gebunden. Für einen neuen Rechner: *Sicherung herunterladen* (Datei) und dort *einspielen*.
- Meldung „Die bisherige Sicherung war nicht mehr lesbar … beiseitegelegt“: Der Sicherungsschlüssel fehlte. RideApp legt die alte Sicherung
  unverändert in `backups\_ohne-schluessel-…` ab und beginnt eine neue – deine Fahrten in der App sind nicht betroffen und werden neu gesichert.
- Meldung „… lässt sich mit diesem Windows-Konto nicht öffnen“: Die Sicherung stammt von einer anderen Windows-Anmeldung. Dort anmelden
  oder RideApp neu starten, falls es nur ein kurzer Fehler war.

## 6. Updates
**In der App:** Gibt es eine neuere Version, erscheint oben rechts in der Leiste der Knopf **⬆ Update**. Ein Klick zeigt, was sich seit deiner
Version geändert hat. **Update** erledigt dann alles:

1. Fahrten sichern
2. neue Version von GitHub laden
3. Prüfsumme (SHA-256) vergleichen und die neue Datei kurz probestarten
4. alte `RideApp.exe` durch die neue ersetzen (gleicher Ordner, gleicher Name – Verknüpfungen funktionieren weiter)
5. neu starten; die Seite lädt sich von selbst neu, die alte Datei wird gelöscht

Startet die neue Version nicht, kommt nach etwa einer Minute automatisch die bisherige zurück. Während einer Fahrt ist das Update gesperrt.
Gekoppelte Geräte bleiben bekannt und verbinden sich nach dem Neustart wieder von selbst.
Unter **Profil → Einstellungen → Updates** kannst du sofort nachsehen oder die automatische Suche (höchstens alle 6 Stunden) ausschalten.

![Update mit den Änderungen](images/update.jpg)

**Von Hand** – nötig bei Version 1.16.0 und älter (dort gibt es den Knopf noch nicht) oder wenn in den Ordner nicht geschrieben werden darf:

1. Alte RideApp beenden: App-Fenster schließen **und** das Konsolenfenster schließen (sonst läuft die alte Version weiter).
2. Neue `RideApp.exe` aus dem Release herunterladen (Prüfsumme wie oben prüfen) und die alte Datei ersetzen.
3. Starten – die erste Zeile im Konsolenfenster zeigt die Version (z. B. „RideApp 1.17.0“).

Fahrten, Profil, Strava-/Wahoo-/Community-Verbindung bleiben erhalten (gleicher Browser, gleiche Adresse, gleicher `%APPDATA%`-Ordner).

## 7. Deinstallieren
1. `RideApp.exe` löschen.
2. Ordner `%APPDATA%\RideApp` löschen – enthält auch die automatische Sicherung (vorher ggf. *Sicherung herunterladen*; und unter
   Profil → Einstellungen → Verbindungen Strava/Wahoo/intervals.icu trennen, damit der Zugriff dort widerrufen wird).
3. Optional im Browser die Websitedaten für `127.0.0.1` löschen.

## Fehlerbehebung
| Problem | Lösung |
|---|---|
| „Port belegt“ | Ein anderes Programm nutzt Port 5178. Dieses beenden – oder `RideApp.exe --port 5179` (Achtung: andere Adresse = getrennte Datenablage). |
| Fenster öffnet sich nicht | Im Konsolenfenster steht die Adresse – im Edge/Chrome `http://127.0.0.1:5178` öffnen (Notlösung: dort liegen eigene Daten, und Geräte verbinden sich nicht von selbst). |
| „Bluetooth nicht verfügbar“ | Edge oder Chrome verwenden (nicht Firefox). Bluetooth in Windows einschalten. |
| KICKR nicht gefunden | Andere Apps schließen, KICKR aus- und einschalten, näher ran. |
| Schalten ändert den Widerstand nicht / roter Hinweis „Trainer übernimmt den Widerstand nicht“ | Der Grund steht im Hinweis. Meist hält eine andere App die Steuerung: Zwift, Wahoo-App (auch auf dem Handy) schließen. RideApp sendet alle 2 s erneut und holt sich die Steuerung zurück; sonst Trainer im Verbindungsmenü trennen und neu verbinden. Im ERG-Modus bzw. mit Watt-Lock regelt der Trainer 2–3 s nach. |
| „Trainer übernimmt …“ bleibt stehen | Der Trainer antwortet nicht: Verbindung prüfen (Abstand, Strom), ggf. neu verbinden. |
| Verbindungs-Punkt orange, obwohl verbunden | Seit > 3 s keine Daten (Werte werden als „veraltet“ markiert) – Abstand/Akku prüfen; RideApp verbindet automatisch neu. |
| Bekannte Geräte verbinden sich nicht von selbst | RideApp über `RideApp.exe` starten, nicht als Tab im normalen Browser. Nach dem Update auf 1.14.0 jedes Gerät einmal neu verbinden. Trainer antreten, an der Uhr „HF übertragen“ starten, andere Trainings-Apps schließen. Mit *Trennen* abgemeldete Geräte bleiben bis zum nächsten *Verbinden* getrennt. |
| „Meine Statistik“ fehlt am Handy | Häkchen „Fahrt-Details und Statistik am Handy“ setzen und RideApp (ab v0.6.1) einmal starten – der Abgleich läuft automatisch. |
| Zweite Zwift Play lässt sich nicht wählen | Im Dialog die noch nicht verbundene „Zwift Play“ wählen und an ihr eine Taste drücken. |
| Neue Funktionen fehlen nach einem Update | Die alte Version läuft noch (Konsole zeigte „Läuft bereits“). Alle RideApp-Konsolenfenster schließen bzw. im Task-Manager „RideApp“ beenden, dann neu starten. |
| Community zeigt „0 von N aktiv“ | „Aktiv“ = hat seit Montag eine Fahrt geteilt. Teilen ist anfangs aus: Profil → Einstellungen → Community → „Fahrten in der Community teilen“. Simulator-Fahrten werden nie geteilt. |
| Strava-Bereich sagt „Desktop-App nötig“ | Die App wurde nicht über `RideApp.exe` geöffnet (z. B. `pnpm dev`). |

## Für Entwickler: aus dem Quellcode starten
```powershell
corepack enable
pnpm install
pnpm desktop          # wie die EXE, aus dem Repository
pnpm build:exe        # baut packages\desktop\release\RideApp.exe (Node >= 22)
```
Technik: [Node.js Single Executable Application](https://nodejs.org/api/single-executable-applications.html) –
Node, der lokale Dienst und die gebaute Web-App stecken in einer Datei.
