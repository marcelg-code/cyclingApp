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

Erneuter Doppelklick, während RideApp läuft, öffnet einfach ein weiteres Fenster.

**Beenden:** App-Fenster schließen und im Konsolenfenster `Strg+C` drücken (oder es schließen).

## 3. Geräte koppeln
1. Zwift, die Wahoo-App und andere Trainings-Apps schließen (der KICKR erlaubt nur wenige Verbindungen).
2. In RideApp unter **Geräte** → *KICKR suchen* → Gerät im Browser-Dialog auswählen.
3. Garmin-Uhr: auf der Uhr *Herzfrequenz übertragen* (Broadcast) starten → *Garmin-Uhr oder HF-Sensor suchen*.

## 4. Wo liegen meine Daten?
| Was | Wo |
|---|---|
| Fahrten, Profil | im Browser-Speicher von Edge/Chrome für die Adresse `http://127.0.0.1:5178` |
| Strava-Zugang (verschlüsselt), Einstellungen | `%APPDATA%\RideApp` |

Wichtig:
- Die Fahrten sind an **Browser und Adresse** gebunden. Nutze immer denselben Browser und starte RideApp ohne `--port` (Port 5178).
- Wird der Browser-Verlauf inkl. „Cookies und Websitedaten“ gelöscht, sind auch die Fahrten weg. Bei Strava hochgeladene Fahrten bleiben natürlich dort.

## 5. Updates
Neue `RideApp.exe` herunterladen und die alte Datei ersetzen. Fahrten, Profil und Strava-Verbindung bleiben erhalten
(gleicher Browser, gleiche Adresse, gleicher `%APPDATA%`-Ordner).

## 6. Deinstallieren
1. `RideApp.exe` löschen.
2. Ordner `%APPDATA%\RideApp` löschen (vorher in RideApp unter Profil → Strava *Alle Strava-Daten löschen*, damit auch bei Strava der Zugriff widerrufen wird).
3. Optional im Browser die Websitedaten für `127.0.0.1` löschen.

## Fehlerbehebung
| Problem | Lösung |
|---|---|
| „Port belegt“ | Ein anderes Programm nutzt Port 5178. Dieses beenden – oder `RideApp.exe --port 5179` (Achtung: andere Adresse = getrennte Datenablage). |
| Fenster öffnet sich nicht | Im Konsolenfenster steht die Adresse – im Edge/Chrome `http://127.0.0.1:5178` öffnen. |
| „Bluetooth nicht verfügbar“ | Edge oder Chrome verwenden (nicht Firefox). Bluetooth in Windows einschalten. |
| KICKR nicht gefunden | Andere Apps schließen, KICKR aus- und einschalten, näher ran. |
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
