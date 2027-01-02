# Sicherheit und Datenschutz

Grundsatz: **Deine Trainingsdaten bleiben auf deinem Rechner.** Nach außen geht nur, was du ausdrücklich freigibst
(Strava-Upload, Wahoo, intervals.icu, Community, Gemeinsam fahren) bzw. was eine Funktion zwingend braucht (Kartenkacheln, Routing,
Wetter, Untergrund – ohne persönliche Daten) – und nur an den jeweiligen Dienst, immer über den lokalen Dienst.

## Architektur

```
┌────────────── dein Rechner ──────────────────────────────────────────┐
│  App-Fenster (Edge/Chrome)       lokaler Dienst (RideApp.exe)        │
│  http://127.0.0.1:5178           nur 127.0.0.1                       │
│  ┌────────────────────────┐      ┌──────────────────────────────┐    │
│  │ UI, Fahrten (IndexedDB)│ API+ │ Zugänge verschlüsselt (DPAPI)│    │
│  │ CSP: nur 'self'        │Token▶│ feste Host-Allowlist         │    │
│  └────────────────────────┘      │ keine Umleitungen            │    │
│     ▲ Web Bluetooth:             └──────────────┬───────────────┘    │
│     KICKR, Garmin-Uhr, Zwift-Controller         │ nur HTTPS          │
└─────────────────────────────────────────────────┼────────────────────┘
                                                  ├──▶ Strava, Wahoo, intervals.icu (nach Freigabe)
                                                  ├──▶ OSM-Kacheln, BRouter, Open-Meteo, Overpass
                                                  └──▶ Community-Server (nur Zusammenfassungen)

Handy-Browser ──HTTPS, eigenes Cookie, nur lesen──▶ Community-Server (Web-Ansicht)
```

## Was verlässt den Rechner – und wer sieht es?

Alles läuft über den lokalen Dienst. Ohne Desktop-App (z. B. `pnpm dev`) geht nichts davon nach außen.

| Ziel | Wann | Was genau | Wer sieht es | Nie |
|---|---|---|---|---|
| **Strava** | nach dem Verbinden; automatisch nach jeder Fahrt (abschaltbar) oder per Klick | TCX: Zeit, Leistung, Trittfrequenz, Tempo, Distanz; Name und Kurzbeschreibung (Kategorie, NP, Ø W, IF, TSS); HF nur mit Häkchen | je nach deiner Strava-Privatsphäre | Gewicht, Alter, FTP, Avatar; Demo-, Simulator-, importierte und Outdoor-Fahrten |
| **Wahoo** | nach dem Verbinden | Abruf deiner Workout-Liste (nur lesen), FIT-Dateien erst nach „Übernehmen“; Routen nur, wenn „Routen an Wahoo senden“ an ist (dann die geplante Strecke als FIT-Kurs) | nur du | Indoor-Fahrten, Profil |
| **intervals.icu** | nach dem Eintragen deines API-Schlüssels | Abruf deiner Indoor-Fahrten ab dem gewählten Datum (nur lesen) | nur du | – (es wird nichts hochgeladen) |
| **Kartenkacheln** (`tile.openstreetmap.org`) | beim Anzeigen der Karte | Kachelnummern (Kartenausschnitt) | OSM-Betreiber | Fahrten, Name |
| **Routing** (`brouter.de`) | beim Planen einer Tour | Koordinaten deiner Wegpunkte, Profil/Untergrund-Auswahl | BRouter-Betreiber | Fahrten, Name |
| **Wetter** (Open-Meteo) | beim Analysieren/Planen mit Datum | Ort auf ~1 km gerundet, Datum | Open-Meteo | genaue Strecke, Uhrzeit, Name |
| **Untergrund** (Overpass/OSM) | beim Analysieren/Planen | vereinfachte Linie **ohne** die ersten/letzten 500 m (Start/Ziel bleiben privat) | Overpass-Betreiber | Start, Ziel, Name |
| **Echte Umgebung** (Overpass/OSM) | einmal beim Speichern einer eigenen Strecke (oder „Laden“ in Meine Strecken) | dieselbe vereinfachte Linie ohne Start/Ziel (je 500 m); daraus auch Ortsnamen für die Ortsschilder | Overpass-Betreiber | Start, Ziel, Name, Zeiten |
| **Updates** (`api.github.com`, `github.com` und dessen Dateispeicher) | beim Start und höchstens alle 6 h (abschaltbar), Download nur nach Klick auf „Update“ | Abruf der Versionsliste bzw. der neuen `RideApp.exe`; wie bei jedem Abruf sieht GitHub die IP-Adresse | GitHub | installierte Version, Name, Fahrten, Kennungen |
| **Community: Profil** | beim Beitreten und bei Änderungen | Anzeigename, Avatar (Farbe/Emoji/Initialen/gezeichneter Fahrer – **nie ein Foto**), Level, Beitrittsdatum | alle Mitglieder | Community-ID (nur du), E-Mail, Gewicht, Alter |
| **Community: Fahrten** | nur mit Häkchen „Fahrten teilen“ (Standard: aus); neue automatisch, ältere einzeln | Zusammenfassung: Datum, Name, Kategorie, Art (Indoor/Outdoor/Import), Dauer, km, Hm, Ø W, NP, TSS, Tropfen; Ø HF und W/kg nur mit eigenem Häkchen | alle Mitglieder (Feed, Woche, auch am Handy) | Rohdaten, GPS-Spur, Gewicht, FTP; Simulator-/Demo-Fahrten; Importe ohne eigenes Häkchen |
| **Community: Erfolge** | nur mit Häkchen „Erfolge teilen“ (Standard: aus) | frische Erfolge (≤ 7 Tage): Titel, Symbol, kurzer Text | alle Mitglieder | ältere Erfolge, Werte dahinter |
| **Community: Trainings** | nur mit Haken je eigenem Training („Mit Verbundenen teilen“, Standard: aus) | Name, Beschreibung, Kollektion, Ablauf in % FTP (Dauer, Ziel, Kadenz) | nur **verbundene** Mitglieder (gegenseitig gefolgt) | Watt, FTP, Fahrten, Profil; Haken weg nimmt es vom Server |
| **Community: Folgen** | wenn du jemandem folgst | wem du folgst | nur du; folgt ihr euch gegenseitig, seht ihr beide „verbunden“ | – |
| **Gemeinsam fahren** | nur mit Häkchen (Standard: aus), pro Fahrt abschaltbar | alle 15 s: km (0,1), km/h, Fahrzeit (10 s), Modus, Pause, Name des Trainings, ID der eingebauten Strecke (eigene Strecken nur als „Eigene Strecke“); Watt (auf 5 W) nur mit eigenem Häkchen | nur **verbundene** Mitglieder (gegenseitig gefolgt), die selbst Live eingeschaltet haben; Werte erst, wenn sie selbst fahren (vorher nur Name/Strecke/Modus) | HF, Gewicht, W/kg, GPS, Koordinaten eigener Strecken; Simulator-Fahrten; wird nicht gespeichert |
| **Beitrittsanfrage** | nur auf Klick „Beitritt anfragen“ | Anzeigename, Avatar, optionale Nachricht (≤ 140 Zeichen) | nur der Verwalter (mit Prüfwort) | E-Mail, Daten; nach 7 Tagen, Ablehnen oder Abholen gelöscht |
| **Community: Fahrt-Details** | nur mit Häkchen „Fahrt-Details und Statistik am Handy“ (Standard: aus) | je echter Fahrt der letzten 12 Monate: Key Facts (Dauer, km, Hm, Tempo, Ø/NP/Max W, IF, TSS, kJ, Trittfrequenz), Zeit je Leistungszone, beste Leistung je Dauer (5 s–90 min, bei längeren Fahrten bis 12 h) und Bestwert der 90 Tage davor; Ø/Max HF und Zeit je HF-Zone nur mit HF-Häkchen („Herzfrequenz mitteilen“ oder „Herzfrequenz-Verlauf mit hochladen“; **Verbundene** sehen sie nur mit „Herzfrequenz mitteilen“). Dazu die Statistik: Tagessummen und Bestwerte je Dauer (Watt, Datum, Fahrt-Kennung, Indoor/Outdoor) | nur du (Statistik und Bestwerte immer nur du); **verbundene** Mitglieder nur bei Fahrten, die du auch teilst | Gewicht, W/kg, FTP, GPS, Rohdaten; Simulator-/Demo-Fahrten. Ausschalten löscht alles auf dem Server |
| **Community: Verläufe** | nur mit Häkchen „Verläufe am Handy“ (setzt Fahrt-Details voraus, Standard: aus) | je Fahrt mit Details: Leistung, Trittfrequenz, Tempo, Höhe Sekunde für Sekunde (max. 8 h); **HF-Verlauf nur mit eigenem Häkchen** „Herzfrequenz-Verlauf mit hochladen“ | nur du (Diagramm, FIT-Download im Handy-Browser); **verbundene** Mitglieder nur mit „Verbundene dürfen Verläufe sehen“ und nur bei geteilten Fahrten, HF dann zusätzlich nur mit „Herzfrequenz mitteilen“ | GPS, Position, Gewicht, FTP; Simulator-/Demo-Fahrten. Ausschalten (auch nur HF) löscht alle Verläufe auf dem Server |
| **Community: Statistik** | mit demselben Häkchen | Level, Titel, Tropfen; Tagessummen (Datum, Indoor/Outdoor, Anzahl, Sekunden, km, Hm, kJ, TSS, Sekunden je Leistungszone) der echten Fahrten; gewählte Spaß-Einheiten, Berg und Wochenziel; bei laufendem Trainingsplan die Einheiten dieser und der nächsten vier Wochen (Datum, Art, Name, Dauer, TSS, Status, Verlauf in % FTP); mit HF-Häkchen Sekunden je HF-Zone der letzten 53 Wochen | nur du | einzelne Fahrten, HF-Werte, Gewicht, W/kg, FTP, GPS. Ausschalten löscht sie auf dem Server |
| **Handy-Ansicht** | nach „Handy verbinden“ | nichts Neues – das Handy liest dieselben Community-Daten (nur lesen) | nur du auf deinem Handy | Desktop-Zugang, Rohdaten |

## Maßnahmen

| Risiko | Schutz |
|---|---|
| Daten fließen unbemerkt ins Netz (Tracker, CDNs, Fremd-Skripte) | Content-Security-Policy `connect-src 'self'`, `script-src 'self'`: die App-Seite kann technisch nur mit dem lokalen Dienst sprechen. Keine externen Schriften, Karten oder Bibliotheken zur Laufzeit. Getestet: 0 externe Anfragen. |
| Strava-Secret/Tokens werden gestohlen | Liegen nur im lokalen Dienst, verschlüsselt mit Windows DPAPI (an dein Benutzerkonto gebunden; andere Benutzer/Rechner können sie nicht entschlüsseln). Unter Linux/macOS AES-256-GCM mit Schlüsseldatei (0600). Werden nie an die App-Seite zurückgegeben und nie geloggt. |
| Manipuliertes Update | Feste Adressen (ein Repository, nur HTTPS). Genau **eine** Umleitung ist erlaubt: von `github.com` auf den Dateispeicher von GitHub (feste Liste); überall sonst bleiben Umleitungen verboten. Größe und **SHA-256** müssen zur Angabe der GitHub-API passen, sonst wird die Datei verworfen. Danach Probestart, der die erwartete Version nennen muss. Antwortet die neue Version nicht, wird zurückgetauscht. Die Versionshinweise werden als reiner Text angezeigt (kein HTML, keine Links). Installiert wird nur nach Klick, mit Sitzungs-Token, nie während einer Fahrt. **Restrisiko:** Das Vertrauen hängt am GitHub-Konto des Projekts; eine eigene Code-Signatur gibt es nicht. |
| Zugriff aus dem Netzwerk | Dienst lauscht ausschließlich auf `127.0.0.1`. |
| Fremde Webseite missbraucht den lokalen Dienst (CSRF) | Jede API-Anfrage braucht ein zufälliges Sitzungs-Token (256 Bit, pro Start neu, zeitkonstanter Vergleich), das nur in der eigenen Seite steckt. Zusätzlich Prüfung von `Origin` und `Sec-Fetch-Site`; kein CORS – Browser blockieren fremde Seiten. Getestet. |
| DNS-Rebinding | `Host`-Header muss `127.0.0.1:<port>` oder `localhost:<port>` sein, sonst 421. |
| Untergeschobene Strava-Anmeldung | OAuth-`state` ist ein Einmalwert (192 Bit, 10 min gültig). Fehlender Scope wird abgelehnt. |
| Daten an falsche Server | Der Dienst sendet nur per HTTPS an feste Host-Listen je Dienst (Strava, Wahoo, intervals.icu, Karten/Routing, Wetter/Untergrund; Community nur an die eingetragene https-Adresse), folgt keinen Umleitungen, mit Zeit- und Größenlimits. |
| Zu viele Rechte | Strava-Scope nur `activity:write` (keine Lese-Rechte). Wahoo nur Lese-Scopes (`user_read`, `workouts_read`; `routes_write` nur auf Wunsch). Wahoo-Client-ID je Nutzer, nur lokal verschlüsselt. |
| Wahoo: Token-Diebstahl, untergeschobene Downloads | OAuth mit PKCE (S256, kein Secret nötig), Einmal-State. API nur `api.wahooligan.com`; FIT-Downloads nur von `*.wahooligan.com` per HTTPS, **ohne** Token, max. 30 MB, Dateiformat geprüft (Schutz vor SSRF). Workout-IDs streng validiert. |
| Bekannte Schwachstellen in Abhängigkeiten | `pnpm audit` ohne Befund (Stand Dezember 2026). Die App selbst hat nur React, Dexie, Recharts, uPlot als Laufzeit-Abhängigkeiten; der lokale Dienst keine (nur Node-Standardbibliothek). |
| Gesundheitsdaten | Herzfrequenz geht nur nach ausdrücklicher Freigabe an Strava bzw. in die Community. Gewicht, Alter, Größe, FTP nie. Demo-Daten werden nie hochgeladen. |
| Test- und Fantasiedaten landen in echten Konten | Fahrten mit dem **simulierten Trainer** werden als `simulated` gespeichert (Tagebuch-Chip „Simulator“): nie zu Strava, nie in die Community, keine Erfolge, zählen nicht im Trainingsplan. Zu einem echten Trainer wird nie die simulierte HF gemischt. Veraltete Sensorwerte (> 3 s ohne Update) werden als 0 aufgezeichnet statt weitergeschrieben. |
| Fehlermeldungen verraten Geheimnisse | Fehlertexte von Strava/Wahoo werden vor Anzeige und Log bereinigt (kein HTML, token-artige Zeichenketten ≥ 24 Zeichen geschwärzt, gekürzt). Token-Erneuerung läuft nur einmal gleichzeitig (Strava/Wahoo tauschen das Refresh-Token bei jeder Erneuerung). |
| Manipulierte Eingaben | Validierung aller API-Eingaben (Format, Typ, Größe max. 16 MB), Pfad-Traversal-Schutz, kaputte %-Kodierung → 400, JSON-Pflicht. Profil, Pläne, eigene Workouts und Räder werden beim Laden geprüft (kaputte Einträge verhindern den Start nicht; Rahmenfarbe nur `#rrggbb`). |
| Community-Server: Durchprobieren von Einladungs-/Wiederherstellungscodes | Rate-Limit für Anfragen ohne oder mit ungültigem Zugang je **IP** (nicht je frei wählbarem Header), für angemeldete Mitglieder je Mitglieds-ID; Beitreten/Wiederherstellen max. 10 je IP und Minute; abgelaufene Zähler werden einzeln entfernt (kein globales Zurücksetzen). Hinter einem Reverse Proxy `COMMUNITY_TRUST_PROXY=1` setzen (Client-IP = letzter Eintrag in `X-Forwarded-For`, nicht vom Client fälschbar) – sonst teilen sich alle die Proxy-IP. |
| Community am Handy (Web-Ansicht): Kontoübernahme, CSRF, XSS | Eigener Web-Zugang **nur zum Lesen** statt des Desktop-Tokens, ausgestellt gegen einen einmaligen Kopplungscode (40 Bit, 10 min, als Hash im RAM, Anmelden max. 10/min je IP). Cookie `__Host-rideapp` `HttpOnly; Secure; SameSite=Strict`, serverseitig nur SHA-256, max. 5 Geräte, gültig solange genutzt (gleitend 90 Tage ab letzter Nutzung, danach abgelaufen), in RideApp einzeln abmeldbar; Wiederherstellen/Austreten beendet alle. Login/Logout nur mit passender `Origin` (und `Sec-Fetch-Site`), nur JSON, kein CORS; alle anderen Web-Routen nur `GET`. CSP `default-src 'none'; script-src 'self'; connect-src 'self'`, keine Inline-Skripte, Inhalte nur als Text (kein `innerHTML`). Getestet (`server/test/web.test.ts`, 8 Tests). |
| Clickjacking, Referrer-Leaks | `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `Referrer-Policy: no-referrer`, `Permissions-Policy` (App: nur Bluetooth; Web-Ansicht: Kamera, Mikrofon, Standort, Zahlung aus). |
| Manipulierte EXE | Releases werden nachvollziehbar aus dem Quellcode per GitHub Actions gebaut (Build-Log öffentlich), mit SHA-256-Prüfsumme. Nur Original-Releases verwenden. |

## Was liegt wo?
- Fahrten, Profil: IndexedDB/LocalStorage für `http://127.0.0.1:5178` im **eigenen Browser-Profil** `%LOCALAPPDATA%\RideApp\browser`
  (ab 1.14.0, getrennt vom normalen Browser: keine Erweiterungen, keine Synchronisierung mit einem Microsoft-/Google-Konto)
- Einmaliger Umzug aus dem alten Browser-Profil: Die alte Seite übergibt die Daten an den lokalen Dienst, die neue holt sie dort ab. Sie liegen
  dabei nur im Arbeitsspeicher (max. 800 MB), nie auf der Platte und nie im Netz. Routen `/api/move*` und `/api/window/open`: Session-Token +
  Origin-Prüfung, Teile und Zahlen validiert. Der Umzug gilt erst, wenn die nachgezählten Datensätze übereinstimmen. Die alten Daten
  bleiben im bisherigen Browser-Profil, bis du sie dort selbst löschst (Websitedaten für `127.0.0.1`).
- Zwischenstand der laufenden Fahrt (`rideapp.rideDraft.v1`, LocalStorage, alle 30 s und beim Schließen): enthält die Rohdaten inkl. HF,
  bleibt lokal und wird nach dem Speichern oder Verwerfen gelöscht. Nach einem Absturz bietet die App „Fahrt speichern / Verwerfen“ an.
- `%APPDATA%\RideApp\backups\<Nutzer-ID>\`: automatische Sicherung (`rides\<Fahrt-ID>.rab`, `profile.rab`, `index.rab`).
  Jede Datei AES-256-GCM-verschlüsselt (gzip vor der Verschlüsselung), Pfad „Nutzer-ID/Fahrt-ID“ als AAD – vertauschte oder manipulierte Dateien
  werden erkannt. Der zufällige Schlüssel `backups\backup.key` ist per DPAPI an das Windows-Konto gebunden: Sicherungen sind nur unter diesem
  Konto auf diesem Rechner lesbar (für einen Rechnerwechsel die manuelle Sicherung nutzen). Der Schlüssel liegt doppelt (`backup.key` und
  `backup.key.bak`, beide DPAPI); fehlt einer, wird er aus dem anderen ergänzt. Fehlen beide, sind alte Sicherungen nicht mehr lesbar: sie werden
  **nicht gelöscht**, sondern nach `backups\_ohne-schluessel-<Zeit>` verschoben, und eine neue Sicherung beginnt (Hinweis in der App). Ist ein
  Schlüssel da, aber nicht zu öffnen (andere Windows-Anmeldung), wird nichts verschoben und die App meldet das. Routen `/api/backup/*`: Session-Token + Origin-Prüfung, IDs per Regex (kein Pfad-Traversal),
  nur Quellen live/outdoor (keine Demo-Daten), Rohdaten nur Base64 bekannter Kanäle, Profil-ID muss zur Nutzer-ID passen. Gelöschte Fahrten bleiben in der Sicherung.
- Community (nur Desktop-App, Details `docs/COMMUNITY.md`): Seite → lokaler Dienst → eingetragene Community-Adresse (nur https,
  zum Testen http://127.0.0.1), keine Umleitungen, Zeit-/Größenlimits. Token verschlüsselt im Dienst, nie an die Seite; Server speichert
  Token/Wiederherstellungscode nur gehasht. Teilen standardmäßig aus; geteilt werden nur Zusammenfassungen (keine Rohdaten, kein GPS,
  kein Gewicht); HF und W/kg nur nach Freigabe – der Dienst filtert zusätzlich. Austreten löscht alles auf dem Server. Beitritt nur mit Einladung oder per Anfrage, die der Verwalter freischaltet: Geheimnis (256 Bit) nur
  verschlüsselt im Dienst, auf dem Server nur als SHA-256; Seite sieht nur das Prüfwort; max. 20 offene Anfragen, 3 je IP und Stunde, ohne Verwalter
  oder bei geschlossener Tür abgelehnt; Mitglied entsteht erst beim Abholen (genau einmal).
  Web-Ansicht am Handy: Server speichert je Gerät nur den SHA-256 des Web-Zugangs, Gerätename aus dem Browser (z. B. „Safari auf iPhone“),
  max. 5 Geräte, gleitend 90 Tage ab letzter Nutzung; Kopplungscodes nur im Arbeitsspeicher.
- Karte & Tourenplanung (nur Desktop-App): Kacheln von `tile.openstreetmap.org` und Routing über `brouter.de` holt ausschließlich der lokale
  Dienst (HTTPS, feste Allowlist, `redirect: error`, Zeitlimits, Größenlimits, max. 2 bzw. 1 parallele Anfragen, Kennung `RideApp/<Version>`
  ohne persönliche Daten). Gesendet werden nur Kachelnummern bzw. Pin-Koordinaten. Kacheln liegen 30 Tage unter `%APPDATA%\RideApp\tiles`.
  Die Kachel-Route ist die einzige mit Sitzungs-Token als URL-Parameter (Bilder können keine Header senden); sie prüft zusätzlich
  `Sec-Fetch-Site`, liefert nur PNG und ist durch Host-Prüfung vor DNS-Rebinding geschützt. CSP der Seite unverändert (`img-src 'self'`).
- Wetter & Untergrund (nur Desktop-App, `desktop/outdoorServices.ts`, Routen `/api/outdoor/weather` und `/api/outdoor/surface` mit
  Session-Token + Origin-Prüfung): Hosts fest `api.open-meteo.com`, `archive-api.open-meteo.com`, `overpass-api.de` (HTTPS,
  `redirect: error`, Zeitlimits, Antwort max. 256 KB bzw. 40 MB, Overpass eine Anfrage gleichzeitig, eine Wiederholung bei 429/504, Cache).
  Wetter: Ort im Dienst auf 0,01° (~1 km) gerundet, nur Datum, Eingaben geprüft (Datum, ≤ 2 Tage, ≤ 15 Tage voraus).
  Untergrund: die App sendet eine vereinfachte Linie **ohne die ersten/letzten 500 m** (Start/Ziel privat), max. 3000 Punkte; vom
  Server werden nur `surface`/`highway`/`tracktype` mit geprüftem Wertebereich und gültige Koordinaten übernommen (keine Namen,
  Adressen). Ins Log kommen keine Koordinaten. Tests: `packages/desktop/test/outdoor.test.ts`.
- Echte Umgebung (Route `/api/outdoor/surroundings`, Session-Token + Origin-Prüfung, gleiche Linienprüfung, gleicher Host
  `overpass-api.de`): übernommen werden nur Merkmale aus einer festen Liste (`SURROUND_TAG_KEYS`: Gebäude, Höhe, Dach, Farben,
  Wahrzeichen-Arten, Flächen, `name`), Werte geprüft (Zahlen, Farben, Wertemuster), Namen ohne Steuer-/Bidi-/Nullbreite-Zeichen und
  max. 60 Zeichen; keine Adressen, keine Personen-/Kontaktmerkmale. Höchstens 80 000 Objekte / 3 Mio. Punkte, Antwort max. 40 MB, Cache der
  letzten 5 Linien, eine Abfrage gleichzeitig. Gespeichert nur lokal (IndexedDB), im Log nur Anzahlen. Namen werden im Fahrbild als
  Canvas-Text gezeichnet (kein HTML) – keine Einschleusung möglich. Ortspunkte (`place`) nur mit erlaubtem Wert (city/town/village/hamlet/
  suburb/quarter/borough) und Namen.
- Geteilte Trainings (Route `/api/community/workouts`, Session-Token + Origin-Prüfung): der Dienst übernimmt nur eigene Trainings
  (`my-…`) mit Name, Beschreibung, Kollektionen und Schritten (Dauer, % FTP, Kadenz, Bezeichnung) – alles andere fällt weg (`filterWorkouts`);
  der Server prüft Bereiche wie die App (max. 30 Trainings, 60 Schritte, 6 h, Ziel 0–300 %), zeigt sie nur Verbundenen mit Freischaltung
  „feed“ und löscht sie beim Austreten. Tests: `packages/desktop/test/community.test.ts`, `server/test/workouts.test.ts`.
- Erlaubte Untergründe beim Routing: der Dienst lädt `profiles2/<profil>.brf` und `lookups.dat` von `brouter.de` (gleicher Host,
  Größenlimits), baut daraus ein Profil (nur die Auswahl, keine Koordinaten, nur dem Server bekannte Werte) und lädt es per
  `POST /brouter/profile` hoch; akzeptiert wird nur eine ID der Form `custom_<Ziffern>`. Eingabe `surfaces` geprüft (bekannte Klassen).
- Wahoo-Anmeldung über die HTTPS-Brücke (`docs/oauth/wahoo/index.html`, GitHub Pages): statisch, CSP `default-src 'none'` mit
  Skript-Hash, `no-referrer`, leitet nur `code`/`state`/`error` an `127.0.0.1:<Port aus state>` weiter. Schutz durch PKCE (S256) und
  einmaligen, 10 min gültigen `state`; der Token-Tausch nutzt dieselbe Redirect-URI. Details: `docs/WAHOO.md`.
- Wahoo-Routen: zusätzlicher Scope `routes_write` nur, wenn „Routen senden“ eingeschaltet ist; Upload nur als geprüfte FIT-Datei (≤ 5 MB).
- Zwift-Import: FIT-Dateien werden nur lokal im Browser gelesen (kein Upload, keine Zwift-Zugangsdaten); max. 50 MB je Datei,
  5000 Dateien je Import, unbekannte/kaputte Dateien werden übersprungen. Importierte Fahrten werden nicht zu Strava hochgeladen.
- Zwift-Ordner (Desktop): `/api/zwift/*` liest nur `.fit`-Dateien direkt im erkannten bzw. eingetragenen Ordner (nur absolute Pfade);
  Dateiname ohne Pfadtrenner, aufgelöster Ordner muss exakt passen (kein Pfad-Traversal), max. 30 MB, FIT-Kopf geprüft.
- intervals.icu (Desktop): persönlicher API-Schlüssel wird vor dem Speichern geprüft, liegt verschlüsselt in
  `%APPDATA%\RideApp\intervals.secrets.json`, nie an die Seite/in Logs; Status zeigt nur „verbunden" und den Namen. Nur HTTPS an
  `intervals.icu`, keine Umleitungen, Zeit-/Größenlimits, IDs/Datum/Schlüssel streng validiert, nur Indoor-Fahrten, nur lesend.
- Gemeinsam fahren (Live): standardmäßig aus. Nur km, Tempo, Fahrzeit, Modus, Pause, Name des Trainings und ID einer eingebauten Strecke (Server prüft `^[a-z0-9][a-z0-9-]{0,39}$`;
  eigene GPS-Strecken nur als „Eigene Strecke“); vor der eigenen Fahrt nur wer/wo ohne Werte; Watt nur mit eigener Freigabe,
  HF/Gewicht/GPS nie (die App erzeugt sie nicht, der Dienst filtert sie zusätzlich, der Server nimmt nur das Schema an). Sichtbar nur für
  gegenseitig Verbundene, die selbst teilen; Server hält die Werte nur im RAM (60 s), nie auf der Platte oder im Log. Rate-Limits:
  ein Update je 10 s, ein Winken je Paar und Minute. Simulator-Fahrten senden nichts. Details: `docs/LIVE-FAHREN-KONZEPT.md`.
- **Gefühl nach der Fahrt** (1–10 und Notiz), Puls-Auswertung und der **Grund einer Planpause** (z. B. krank) bleiben auf dem Rechner: Sie gehen weder an Strava noch in
  die Community noch ans Handy. Beim Handy-Abgleich entfernt der Dienst den Grund, und der Server speichert nur Beginn und Ende der Pause (Tests auf beiden Seiten).
- Eigene Workouts und Trainingspläne liegen im Profil (lokal, Teil der Sicherung). Im Netz landet nur der Plan-Auszug fürs Handy (siehe Tabelle oben) und was du selbst teilst. Beim Laden/Einspielen werden sie geprüft:
  Workouts per `sanitizeWorkout` (nur bekannte Felder, IDs `my-…` – eingebaute Trainings sind nicht überschreibbar, Werte begrenzt,
  Steuerzeichen entfernt, max. eine Verschachtelungsebene, ≤ 6 h, ≤ 200 Stück), Pläne per `isValidPlan`; Ungültiges wird ignoriert.
  Eigene Strecken: gewählte Welt nur aus der festen Liste.
- Sicherungsdateien (Profil → Einstellungen → Daten & Sicherung) sind **unverschlüsselt** und enthalten Gesundheitsdaten (HF) – sicher aufbewahren. Beim Einspielen wird jede Fahrt geprüft (Format, ID, Quelle, Rohdaten passend zur Dauer, max. 300 MB); ungültige oder bereits vorhandene Fahrten werden übersprungen, nichts wird überschrieben. Keine Geheimnisse/Tokens in der Sicherung.
- `%APPDATA%\RideApp\strava.secrets.json`: Client-ID, Client-Secret, Tokens, Vorname/ID des Athleten – **verschlüsselt**
- `%APPDATA%\RideApp\wahoo.secrets.json`: Wahoo-Client-ID, Tokens, PKCE-Verifier – **verschlüsselt**
- `%APPDATA%\RideApp\settings.json`: Schalter (Auto-Upload, HF, Feed, Wahoo-Auto-Import) – keine Geheimnisse

## Sicherheitsprüfung Dezember 2026
Geprüft wurden alle Routen des lokalen Dienstes, der Community-Server, die Datenflüsse der neuen Funktionen (Räder, Welten, Pläne,
Baukasten, Community-Oberfläche) und die Fahrt-Aufzeichnung. Ergebnis und Änderungen:
- CSP `connect-src 'self'` unverändert; neue Oberflächen (Rad-Bilder als SVG, Community-Banner) laden nichts von außen. Smoke-Test gegen die EXE: 0 externe Anfragen.
- Behoben: Rate-Limit des Community-Servers war über wechselnde `Authorization`-Header umgehbar (jetzt je IP + je Mitglied, eigenes Limit für Beitreten/Wiederherstellen).
- Behoben: Simulator-Fahrten wurden wie echte Fahrten hochgeladen/geteilt („Demo-Daten nie hochladen“).
- Behoben: kaputte %-Kodierung führte zu 500 + Log-Eintrag; parallele Token-Erneuerung konnte Zugänge ungültig machen; Wahoo-Fehlertexte wurden ungefiltert geloggt.
- Behoben (Datenintegrität): Fahrzeit ging bei gedrosselten Timern im Hintergrund verloren, Outdoor-Pausen wurden mit erfundenen Werten gefüllt, Workout/Strecke konnten während der Fahrt wechseln, ein fehlgeschlagenes Speichern vermischte zwei Fahrten.
- Community-Wochen beginnen Montag 00:00 in der Zeitzone des Servers (`TZ`, z. B. `TZ=Europe/Berlin`).
- `pnpm audit`: keine bekannten Schwachstellen.

**Nachprüfung (Betrieb im Internet):**
- Behoben: Hinter nginx (hängt an `X-Forwarded-For` an) ließ sich die IP-Erkennung mit einem gefälschten ersten Eintrag umgehen.
  Jetzt zählt der letzte Eintrag, den der eigene Proxy setzt. Dazu gibt es einen Test.
- Neu: Betriebsanleitung [COMMUNITY-SERVER.md](COMMUNITY-SERVER.md) mit gehärtetem systemd-Dienst (eigener Benutzer, `ProtectSystem=strict`,
  keine Capabilities, nur der Datenordner beschreibbar), Caddy nur für die API (`/v1/*`) und die Web-Ansicht, HSTS, kein Zugriffs-Log, Firewall nur 22/80/443,
  SSH nur mit Schlüssel, automatische Sicherheitsupdates und Sicherung.
- Trainer-Steuerung: Ein hängender BLE-Schreibbefehl blockierte alle folgenden Befehle (Widerstand änderte sich nicht mehr).
  Jetzt hat jeder Befehl eine Zeitgrenze und wird einmal wiederholt. Hat der Trainer die Steuerung verloren, fordert die App sie neu
  an. Abgelehnte Werte erscheinen im Fahrbild.
- Behoben: `COMMUNITY_ADMIN_TOKEN` wurde in beliebiger Länge akzeptiert. Kürzer als 32 Zeichen startet der Server jetzt nicht.
- CI: Audit (`--prod`, ab „high“) als eigener Job; App- und Server-Build sowie ein Start-Test des Community-Servers bei jedem Push.

## Community-Server und Web-Ansicht

Der gemeinsame Server `https://myrideapp.duckdns.org` läuft auf einer Oracle-Cloud-VM in Frankfurt (Always Free). Aufbau und
Härtung: [COMMUNITY-SERVER.md](COMMUNITY-SERVER.md).

**Betrieb**
- Nach außen nur Caddy (HTTPS mit Let's-Encrypt-Zertifikat, HSTS, **kein Zugriffs-Log**). Weitergereicht werden nur die API (`/v1/*`)
  und die Web-Ansicht (`/`, `/web/*`, Manifest), alles andere → 404. Der Server selbst lauscht nur auf `127.0.0.1:5280`.
- systemd-Dienst als eigener Benutzer ohne Login und Root-Rechte, `ProtectSystem=strict`, keine Capabilities, nur der Datenordner
  beschreibbar. Eine Datei ohne Abhängigkeiten (`server.mjs`, Node 22), aus dem Quellcode gebaut, im Release mit SHA-256.
- Firewall nur 22/80/443 (Oracle Security List + iptables), SSH nur mit Schlüssel, kein Root-Login, automatische Sicherheitsupdates.

**Was auf dem Server liegt** (`/var/lib/rideapp-community/community.json`)
- je Mitglied: Community-ID, öffentliche Kennung, Anzeigename, Avatar, Level, Beitritts- und letzter Kontakt-Zeitpunkt;
  Zugang und Wiederherstellungscode **nur als Hash**
- geteilte Fahrt-Zusammenfassungen und Erfolge (siehe Tabelle oben), Folgen-Beziehungen, Einladungen (mit Kreis, Ablaufdatum, Notiz des Verwalters)
- Kreise (Name, Freischaltungen, Sichtbarkeit, pausiert) und der Kreis je Mitglied; Verwalter: Community-ID und **nur der SHA-256 des Verwalter-Schlüssels**
- Fahrt-Details nur bei eingeschaltetem Häkchen (max. 600 je Mitglied, älter als 400 Tage wird gelöscht; Ausschalten/Austreten löscht sofort)
- Verläufe nur mit eigenem Häkchen, je Fahrt eine Datei unter `curves/<SHA-256 der Community-ID>/` (Ordnername ohne Community-ID, Dateirechte 600): max. 8 h je Fahrt, nur zu vorhandenen Details, die neuesten 400 Fahrten; Base64 mit exakt passender Länge geprüft, unbekannte Felder (z. B. GPS) verworfen. Wer sie sehen darf, legt der lokale Dienst aus deinen Einstellungen fest – nicht die Seite. Ausschalten, Details löschen und Austreten löschen sie sofort
- „Meine Statistik“ mit demselben Häkchen: Level/Titel/Tropfen und Tagessummen (Datum, Indoor/Outdoor, Anzahl, Sekunden, km, Hm, kJ, TSS, 7 Zonen-Sekunden; max. 5.500 Tage, Anfrage max. 1 MiB) und Wochenziel, dazu der Auszug des Trainingsplans (max. 42 Einheiten, feste Listen für Art und Status, echte Datumswerte) – nur für das Mitglied selbst lesbar, Ausschalten/Austreten löscht sofort
- Erinnerung an Plan-Einheiten: Kalenderdatei, im Browser gebaut (Blob). Bewusst kein Kalender-Abo: Das bräuchte eine Adresse ohne Anmeldung. Bewusst kein Push: Das liefe über Dienste von Google/Apple
- Web-Ansicht: je Gerät nur SHA-256 des Web-Zugangs, Gerätename aus dem Browser (z. B. „Safari auf iPhone“), Zeitpunkte; max. 5 Geräte, gleitend 90 Tage ab letzter Nutzung
- **nur im Arbeitsspeicher:** Live-Werte (verfallen nach 60 s), Kopplungscodes (10 min), Verwalter-Einmal-Code (15 min, 5 Versuche), Anfragen-Zähler je IP/Mitglied
- **nie gespeichert:** IP-Adressen (nur kurz als Zähler im Arbeitsspeicher), E-Mail, Rohdaten, GPS, Gewicht. Das Server-Log enthält nur Ereignisse ohne Namen und Werte
  („Neues Mitglied“, „Mitglied ausgetreten“).
- Austreten löscht Profil, Fahrten, Erfolge, Folgen und Web-Geräte sofort. Die tägliche Sicherung (`backup.sh`) hält ältere Stände
  **14 Tage**; danach sind die Daten auch dort weg.

**Web-Ansicht am Handy**
- Nur lesen: Feed, Ich (eigene Statistik, Fahrt-Details und Verläufe), Woche, Mitglieder. Die FIT-Datei entsteht im Handy-Browser (Blob, kein Upload, keine fremde Verbindung). Fremde Details nur bei verbunden + geteilt, sonst 404. Kein Teilen, Folgen, Austreten oder Ändern vom Handy aus.
- Anmelden nur mit einem Einmal-Code aus der Desktop-App (10 min gültig, einmal verwendbar, 40 Bit, Anmeldeversuche max. 10/min je IP).
  Das Handy bekommt einen eigenen Zugang im Cookie `__Host-rideapp` (`HttpOnly; Secure; SameSite=Strict`) – für JavaScript unsichtbar,
  nicht der Zugang der Desktop-App.
- Strenge CSP (`default-src 'none'`, nur eigene Skripte/Styles, keine Inline-Skripte, keine fremden Quellen), Inhalte nur als Text,
  `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy` ohne Kamera, Mikrofon, Standort, Zahlung.
- Geräte in RideApp (Profil → Einstellungen → Community) einzeln oder alle abmelden; Wiederherstellen und Austreten melden alle ab.

**Verwaltung (Kreise, Einladungen, Mitglieder entfernen)** – Details: [COMMUNITY.md](COMMUNITY.md#kreise-und-verwaltung-nur-der-verwalter)
- Genau ein Verwalter. Einrichten nur mit Server-Zugang: `owner-code.sh` braucht den Admin-Schlüssel (nur auf dem Server lesbar) und
  erzeugt einen Einmal-Code (125 Bit, 15 min, 5 Fehlversuche je Mitglied und 50 insgesamt, nur im Arbeitsspeicher – andere Mitglieder können den Code so nicht unbrauchbar machen). Übernehmen zählt auf das Anmelde-Limit (10/min je IP).
- Der Verwalter-Schlüssel (256 Bit) geht einmal an den lokalen Dienst, liegt dort DPAPI-verschlüsselt (`community.owner.json`) und nie in
  der App-Seite. Der Server speichert nur den SHA-256 und vergleicht in konstanter Zeit.
- Jede Verwaltungs-Route braucht **beides**: Mitglieds-Zugang und `X-Owner-Key`. Falsche Schlüssel zählen auf das Anmelde-Limit (→ 429).
  Der Handy-Zugang (Cookie) erreicht keine Verwaltungs-Route. Lokale Dienst-Routen `/api/community/owner/*`: Session-Token,
  Origin/Host-Prüfung, Eingaben geprüft (Kreis-ID, Code-, Kennungs-Format, Zahlenbereiche), Tests in `packages/desktop/test/owner.test.ts`.
- Rechte wirken auf dem **Server**, nicht nur in der App: Feed, Mitglieder, Dashboard, Folgen, Live, Details und Web-Ansicht
  prüfen Kreis-Freischaltung und gegenseitige Sichtbarkeit bei jeder Anfrage. Pausierte Kreise: alles 403 außer eigenen Status ansehen und eigene Daten löschen (Löschen geht immer).
- Mitglieder sehen keine Kreis-Namen, keine Einladungen und keine Community-IDs anderer – auch der Verwalter nicht (nur öffentliche Kennungen).
- **Keine Verwaltung am Handy** (geprüft, bewusst nicht umgesetzt): Der Verwalter-Schlüssel müsste dafür im Browser einer öffentlichen
  Seite liegen. Jede Lücke dort wäre volle Kontrolle über die Community. Die Handy-Ansicht bleibt nur lesend. Begründung:
  [COMMUNITY.md](COMMUNITY.md#kreise-und-verwaltung-nur-der-verwalter).
- Mitgliedschaften laufen nicht ab (nur Entfernen, Pausieren oder Austreten beendet sie). Einladungscodes laufen nach der
  eingestellten Zeit ab. Getestet in `server/test/circles.test.ts` (drei Jahre ohne Nutzung → Zugang gilt, nach Entfernen → 401).

**Geräte (Bluetooth):** Die Trainer-Treiber (`packages/devices`) prüfen eingehende Daten auf Länge und, bei Tacx FE-C, auf die
Prüfsumme. Kaputte Meldungen werden verworfen, Zielwerte auf gültige Bereiche begrenzt (0–2000 W, Steigung ±40 % bei FTMS bzw.
±100 % beim Wahoo-Protokoll). Nur von der Seite aus, nach einem Klick im Browser-Dialog, gibt es Zugriff auf ein Gerät (Web Bluetooth).

## Grenzen (ehrlich)
- Wer dein Windows-Benutzerkonto nutzen kann (oder Schadsoftware darin), kann DPAPI-Daten entschlüsseln. Das gilt für jede lokale App.
- Die EXE ist nicht mit einem kostenpflichtigen Zertifikat signiert (SmartScreen-Hinweis). Prüfsumme vergleichen.
- Der lokale Dienst ist für eine Person auf einem Rechner gedacht, nicht als Server.
- Der Community-Server ist für einen Freundeskreis gebaut (Daten in einer JSON-Datei, Live-Werte im Arbeitsspeicher), nicht für
  Tausende Mitglieder. Wer ihn betreibt, ist für den Server verantwortlich (Updates, Sicherung, Datenschutz gegenüber den Mitgliedern).

## Tests
`packages/desktop/test/server.test.ts` prüft u. a.: CSP/Sicherheits-Header, DNS-Rebinding, fehlendes/falsches Token,
fremde Herkunft, Preflight, Pfad-Traversal, Eingabevalidierung, kompletten OAuth-Ablauf gegen einen nachgebauten Strava-Server
(State-Einmalwert, Scope-Prüfung, Token-Erneuerung, Widerruf mit Basic-Auth), dass weder Secret noch Tokens im Klartext auf der Platte
oder in Logs landen, sowie DPAPI unter Windows, kaputte %-Kodierung und das Schwärzen von Fehlertexten.
`server/test/community.test.ts` prüft Rate-Limits (auch mit wechselnden `Authorization`-Headern und gefälschtem `X-Forwarded-For`),
Sicherheits-Header und Datenlöschung beim Austritt; `server/test/web.test.ts` die Web-Ansicht (Einmal-Code, Cookie-Flags, CSRF,
Geräte-Limit, Ablauf, CSP); `server/test/circles.test.ts` die Verwaltung (Einmal-Code, Schlüssel nur mit Rolle, Brute-Force → 429,
Fehlversuche je Mitglied, Kreise atomar ändern, Sichtbarkeit/Freischaltungen überall, Pausieren mit erlaubtem Löschen, Rauswerfen, Bestand,
Wiederherstellen ohne Schlüssel); `packages/desktop/test/owner.test.ts` die lokalen Verwaltungs-Routen (Token, Herkunft, Formate, Schlüssel nie an die Seite);
`packages/desktop/test/outdoor.test.ts` Wetter/Untergrund (Allowlist, Rundung, Limits);
`packages/app/src/test/rideRobust.test.tsx` die Simulator-Markierung, das Nachtragen verpasster Sekunden und die Wiederherstellung nach Absturz;
`packages/devices/src/ble.test.ts` und `packages/app/src/test/trainerControl.test.tsx`, dass Trainer-Befehle nie hängen bleiben und
abgelehnte Werte sichtbar gemeldet und erneut gesendet werden.

## Sicherheitslücke gefunden?
Bitte nicht öffentlich als Issue melden, sondern direkt an den Repository-Inhaber.
