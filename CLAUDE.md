# RideApp – Projektkontext für Claude Code

Trainings-App für das Rad auf dem Laptop. Läuft im Browser (Chrome/Edge) via Web Bluetooth.
Sprache der UI und der Doku: Deutsch. Code und Bezeichner: Englisch.

## Hardware
- Trainer: Wahoo KICKR Core v1 (BLE, FTMS; ERG-Zielwatt, Widerstand, Simulation)
- Controller: Zwift Click/Play (proprietäres BLE-Protokoll, Modell noch festzulegen)
- Herzfrequenz: Garmin-Uhr im HF-Broadcast-Modus (Standard-BLE-Heart-Rate-Service 0x180D)

## Stack
TypeScript, pnpm-Monorepo, Vite, React, Vitest. Persistenz: IndexedDB (Dexie). Charts: Recharts (Dashboards), uPlot (Zeitreihen einer Fahrt).

## Befehle
- `pnpm install` · `pnpm dev` · `pnpm test` · `pnpm typecheck`
- `pnpm check` (Typecheck, Tests, App- und Server-Build) · `pnpm docs:shots` (Doku-Bilder neu, nur Demo-Daten; `nur=app,ride,worlds`) · `pnpm community` (Community-Server lokal, `pnpm community invite` = Einladung; Betrieb im Internet: `docs/COMMUNITY-SERVER.md`) · `pnpm desktop` (App + lokaler Dienst wie in der EXE, mit Strava) · `pnpm build:exe` (→ `packages/desktop/release/RideApp.exe`, Node ≥ 22)
- Smoke-Tests gegen die EXE immer mit eigenem Datenordner: Umgebungsvariable `RIDEAPP_DATA_DIR` (Achtung: `--app-dir` ist der Ordner der Web-App, nicht der Daten) und eigenem `--port`.
- App-Tests laufen in jsdom mit fake-indexeddb (`packages/app/src/test`), inkl. Fahrt-Simulation mit Fake-Timern.

## Struktur
- `packages/core` – reine Logik ohne IO (Physik/Rad: `physics.ts`, `bike.ts`, `virtualRoutes.ts`, eigene Strecken: `userRoutes.ts`): Profil, Zonen, Metriken (NP/TSS/IF/Mean-Max/CTL/ATL), Workout-Schema, später GPX + Physik
- `packages/devices` – DeviceManager, BLE-Treiber (Trainer: FTMS/Tacx FE-C/Wahoo/Cycling Power in `ftms.ts` + `trainerProtocols.ts`, HR, Zwift) und Simulatoren
- `packages/app` – UI, Session Engine, Persistenz, Import/Export, Strava-Client (`src/desktop`, spricht nur mit dem lokalen Dienst)
- `packages/desktop` – lokaler Dienst (nur 127.0.0.1): liefert App aus, öffnet Edge/Chrome im App-Modus, kapselt Strava (OAuth, Upload), Geheimnisse per DPAPI; Build zur EXE (Node SEA)
- `packages/core/test-data` – synthetischer Outdoor-Testdatensatz (GPX/FIT), siehe `docs/OUTDOOR.md`
- `server/` – Community-Server (`@rideapp/server`, ohne Laufzeit-Abhängigkeiten, `pnpm community`): Einladungen, Community-ID, Feed, Folgen, Dashboard, Web-Ansicht fürs Handy (`server/web/`, nur lesen) – `docs/COMMUNITY.md`; später: Multiplayer (WebSocket-Räume)

## Architekturregeln (verbindlich)
1. **Hinter Interfaces**: Session Engine kennt nur `Device`, `CommandSource`, `RoomClient`. Jede Hardware hat einen Simulator, die App muss ohne Rad laufen.
2. **Rollen statt Gerätetypen**: trainer, controller, heartRate, power, cadence. Pro Rolle eine aktive Quelle.
3. **Commands**: Tastatur und Zwift Controller melden Drücken/Loslassen (`bus.press/release`) und erzeugen dieselben Commands (`shiftUp/Down`, `bigUp/Down`, `startPause`, `back`, `nextBlock`, `toggleMode`) über den `CommandBus`; die Bedeutung legt `useRide.command` je Fahrmodus fest. Keine Logik in den Eingabequellen.
4. **Workouts in % FTP**, nie in absoluten Watt. Free Ride = Workout ohne Schritte.
5. **Snapshot pro Session**: FTP und Gewicht zum Zeitpunkt der Fahrt speichern. Zusammenfassung vorberechnen, Rohdaten (1 Hz, spaltenweise) behalten.
6. **core bleibt rein**: keine Browser-APIs, keine Seiteneffekte, alles per Unit-Test abgedeckt.
7. **RiderState** (Watt, HF, Cadence, Distanz, W/kg) ist das Objekt, das später über das Netz gesendet wird. Nutzer-ID im Profil von Anfang an.
8. **Security zuerst** (Details `docs/SECURITY.md`):
   - Die App-Seite spricht nur mit dem lokalen Dienst (CSP `connect-src 'self'`). Keine CDNs, externen Fonts/Skripte; Kartenkacheln, Routing, Wetter und Untergrund nur über den lokalen Dienst (Proxy mit Allowlist). CSP nie aufweichen.
   - Externe Dienste (Strava, Wahoo) nur im lokalen Dienst, nur HTTPS, feste Host-Allowlist, keine Redirects. Secrets/Tokens nie an die Seite, nie in Logs, nur verschlüsselt speichern (`SecretStore`).
   - Jede API-Route im Dienst: Session-Token + Origin/Host-Prüfung, Eingaben validieren. Neue Routen bekommen Tests in `packages/desktop/test`.
   - Minimale Scopes. Gesundheitsdaten (HF) nur nach Freigabe senden. Demo-Daten nie hochladen.
9. **Fahr-Ablauf** (`useRide`): idle → armed → running (erster Tritt) → autoPaused (10 s; bergab rollen ≥ 2 %/10 km/h zählt als Fahren, `rollsDownhill`) → confirmEnd (+20 s) → Ende (+30 s). Verwerfen nur über `hold()` + Rückfrage → `discard()` (nichts gespeichert). Workout-Ziele = Plan × Intensität %. Aufgezeichnetes Tempo = in der Sekunde gefahrene virtuelle Strecke (Summe = km in Karte/Welt).
10. **Importierte Indoor-Fahrten** (Zwift u. a.): `source: "import"`, `external.kind` = App, Snapshot-FTP per `ftpAt` zum Fahrtdatum; nie zu Strava hochladen.
11. **Community**: nur über den lokalen Dienst; teilen nur nach Häkchen und nur Zusammenfassungen (`core/community.ts`: kein GPS, kein Gewicht, HF/W/kg nur nach Freigabe); Community-ID vergibt der Server, nur für das Mitglied sichtbar; Erfolge lokal (`core/achievements.ts`), nur frische teilen.
12. **Outdoor-Quellen** (Wahoo BOLT, weitere Radcomputer) implementieren `ActivitySource` und liefern Dateien → `importActivityFile`.

## Web-Bluetooth-Einschränkungen
- Kein freier Scan: `requestDevice` zeigt den Browser-Dialog. Jede Rolle bekommt einen Verbinden-Button.
- Verbinden nur aus einer Nutzergeste (Klick) heraus.
- Gekoppelte Geräte per `getDevices()` wiederfinden, mit Fallback auf Button.
- Der KICKR akzeptiert nur wenige parallele Verbindungen. Zwift, Wahoo-App usw. beim Testen schließen.
- Reconnect mit Backoff bei `gattserverdisconnected`. Live-Werte als „veraltet" markieren, wenn >3 s kein Update.

## MVP
Device Hub (KICKR, Garmin-Uhr, Tastatur) · Free Ride ERG per Tastatur · Profil (Gewicht, FTP, W/kg) · Recorder · Historie · Dashboard A (Umfang/Leistung) und B (Zeit pro Wattzone).

## Später
FIT-Export der Indoor-Fahrten (bisher TCX), Multiplayer (Gruppen-Dashboard ✅ über „Gemeinsam fahren“, dann gemeinsames Workout, dann virtuelle Strecke über WebSocket-Räume). Erledigt: Workout-Builder, CTL/ATL/TSB, FTP-Test, FIT-Import, GPX + Physik-Modell, SIM-Modus, Trainingsdatei-Import (ZWO/MRC/ERG), geplante Einheiten (intervals.icu/TrainingPeaks).

## Reihenfolge
1. ✅ Setup + core + DeviceManager + Hub-UI mit Simulatoren + HR-Treiber
2. **FTMS-Spike (KICKR)**: Daten lesen (Power, Cadence, Speed), ERG-Zielwatt setzen
3. HR-Spike mit echter Garmin-Uhr
4. ✅ Session Engine + Tastatur + Live-Dashboard (Zielbox, Ø-Leistungen, W/kg, Animation, Workout-Profil)
5. ✅ Recorder + Persistenz (Dexie) + Tagebuch + Session-Detail + Vergleich + Kategorien
6. ✅ Auswertung Woche/Monat/Jahr + User-Profil (Level/Schweißtropfen als Dummy)
7. Workout-Builder/Player
8. Zwift-Controller-Spike
8a. ✅ Bestleistungen im Profil, Strava-Upload (Desktop-Dienst), Windows-EXE, Outdoor-Vorschau (GPX/FIT, Physik-Schätzung, Testdaten)
8c. ✅ Trainingskollektion (Kategorien, Chilis), Geräte-Hub oben rechts (Wiederverbinden, Reconnect), Level-Kurve (50 Titel), Fahrmodus v3 (virtuelle Strecke, Blöcke/Sterne, Intensität %, Aufmerksamkeitsmodus)
8d. ✅ Garage + Fahrmodell (Trägheit m_rot, Crr(v), Lager, CdA; `docs/PHYSICS.md`), Höhe/Steigung aufzeichnen und anzeigen, Profil: Track Record / Einstellungen, Alter
8b. ✅ Wahoo ELEMNT BOLT anbinden (Wahoo Cloud API, PKCE) – `docs/WAHOO.md`; Outdoor-Fahrten ins Tagebuch
8e. ✅ Zwift Click/Play/Ride (`devices/zwift.ts`, Befehls-Bus `app/controls/commands.ts`), Strecken-Modus mit virtuellen Gängen (FTMS-Simulation), Verpflegungsplan (`core/fueling.ts`), Tropfen ×100, Track Record nach Zeitraum, `pnpm audit` ohne Befund, Lazy Loading
8f. ✅ Fitness & Form (`core/pmc.ts`, CTL/ATL/TSB in der Auswertung), Datensicherung/Einspielen (`app/backup.ts`), TCX-Export je Fahrt, Veraltet-Markierung (> 3 s)
8g. ✅ Automatische Sicherung (`desktop/backupStore.ts`, `app/desktop/autoBackup.ts`): je Nutzer-ID, DPAPI-Schlüssel + AES-GCM, Start/nach Fahrt/täglich, Wiederherstellen, Profil wieder koppeln
8h. ✅ Zwift Play mit beiden Seiten (zwei Controller-Plätze, Seitenerkennung, Hebel), Verbindungsmenü als Symbol neben der Garage
8i. ✅ Training ohne Speichern beenden (Rückfrage, Fahrt angehalten; Leiste, Pause, Nachfrage, Abschluss), Doku/Anleitungen auf Verbindungs-Symbol aktualisiert
8j. ✅ Halte-Befehle im CommandBus (`HOLD_MS`): Block überspringen nur nach 5 s Halten (Z/N), Ring-Anzeige im Fahrbild
8k. ✅ Zwift-Sammel-Import (`core/zwiftImport.ts`, `app/diary/ZwiftImport.tsx`): Ordner/Dateien, Vorschau, Duplikate per Startzeit, FTP zum Datum – `docs/ZWIFT-IMPORT.md`
8l. ✅ Outdoor: Tour planen (Leaflet + OSM-Kacheln + BRouter über den lokalen Dienst, `desktop/mapServices.ts`), Meine Strecken (`core/userRoutes.ts`, Dexie v3 `routes`/`tracks`), Indoor nachfahren (virtuelle Welt aus GPS), FIT-Kurs-Export, Wahoo-Routen (optional `routes_write`)
8m. ✅ Wahoo-Anmeldung über HTTPS-Brücke (GitHub Pages `docs/oauth/wahoo/`, Port im `state`, Einstellung `wahoo.bridge`) – Wahoo verlangt https-Redirect
8n. ✅ Community (Server `server/`, Dienst `desktop/community.ts`, App `community/`): Einladung, dauerhafte Community-ID, Feed/Dashboard/Mitglieder/Folgen, Teilen mit Datenschutz-Filter; Erfolge (Bestwerte 90 T/Allzeit, Level, Wochenziel, Meilensteine)
8o. ✅ Home (Startseite: Empfehlung `core/suggest.ts`, Wochenziel, Level, Form, Links), Avatar-Baukasten (`core/avatar.ts`, Sondertrikots), Bestwerte mit Datum/Sprung zur Fahrt, Auswertung „Gesamt“, Doku-Bilder (`docs/images`, `docs/RUNDGANG.md`)
8p. ✅ Gamification: Wochen-Challenges (`core/challenges.ts`, Erfolg „gemeistert“), Feier bei Level/Trikot (`components/Celebration.tsx`, „Jetzt tragen“), Bilanz nach der Fahrt (`diary/RideRecap.tsx`), Live-Bestwert-Hinweis, fairer Vorzeitraum-Vergleich, Bestwerte nur bei sichtbarer Steigerung (+1 W), Home in Haupt-/Seitenspalte, Dexie v5 (`achievements.rideId`)
8q. ✅ Welt mit echten Kurven (Blickwinkel folgt), Tore in der Zonenfarbe des nächsten Blocks (`core/virtualRoutes.ts` `gateDistance`), Minikarte (`routeOutline`), Avatar-Look in der Welt, neue Zielbox (Zeitbalken, „Danach“), größere Werte rechts; Freischaltungen nach Level (`core/unlocks.ts`: Muster/Farben/Trikots/Räder, alles Basis bis L30, Superbike/Retro ab L35/L40); Berge als Höhen-Einheit (`MOUNTAINS`, Profil); Auto-Import aus Zwift-Ordner und intervals.icu (`desktop/zwiftFolder.ts`, `desktop/intervals.ts`)
8r. ✅ Gemeinsam fahren (`core/live.ts`, Server `server/src/live.ts` nur RAM, Dienst `filterLive`, App `community/useLiveRide.ts` + `LivePanel.tsx`): verbunden = gegenseitig folgen, Opt-in, 15 s/20 s-Takt, Gegenseitigkeit, 👋 Zuwinken – `docs/LIVE-FAHREN-KONZEPT.md`
8s. ✅ Smoke-/Performance-Tests gegen die EXE; Welt-Renderer fasst Segmente < 0,5 px zusammen + Farb-Cache (Skriptzeit beim Fahren −61 %), `fmtNum` mit Formatter-Cache, Wahoo/Strava/Sicherung per dynamischem Import (Start-Bundle −18 kB), Track Record in einer Zeile; Doku-Bilder erneuert (Garage, Import, Mitglieder, Gemeinsam fahren)
8t. ✅ Drei neue Welten (Küste, Canyon, Stadt bei Nacht; `Scenery`, `SCENERY_LABEL`) und 17 Kurse von 3–60 km (lazy gebaut, `gainM`), Strecken-Übersicht + Welt-Wahl für eigene Strecken; 100 Trainings mit `science` (`core/libraryResearch.ts`, Kollektionen `durability`/`race`); Trainingspläne (`core/plans.ts`: Vorlagen, `fitnessLevel`, 3:1, `adaptPlan`, `profile.plan`); Workout-Baukasten mit Drag & Drop (`core/customWorkout.ts`, `app/trainings/WorkoutBuilder.tsx`, `profile.customWorkouts`); Outdoor-Auswertung O(n²) → O(n) (200 km: 42 s → 0,08 s) – `docs/TRAINING.md`
8u. ✅ Rad-Bilder (`core/bikeArt.ts` `bikeLook`, `app/components/BikeArt.tsx`, Rahmenfarbe `bike.color`), Rad im Fahrbild (Rückansicht in `ride/World.tsx`); Community neu gestaltet (Willkommen, Kopfbereich, Feed nach Tagen, Podium, Mitglieder-Karten); Fehler-Review: Simulator-Fahrten `simulated` + `isRealRide`, Fahrt-Entwurf (`rideapp.rideDraft.v1`), Tick-Nachholen, veraltete Werte = 0, Workout beim ersten Tritt eingefroren, Pausen in Outdoor-Schätzung, `adaptPlan` behält die laufende Woche, Server-Rate-Limit je IP/Mitglied + Beitritt 10/min (`COMMUNITY_TRUST_PROXY`), Fehlertexte geschwärzt, Token-Refresh single-flight
8v. ✅ Physik-Prüfung (`core/physicsModel.test.ts`): Heun-Integration, η = 1 für Trainerleistung (`wheelPowerSetup`), ρ aus Streckenhöhe (`virtualRho`), FTMS-Simulation mit Crr/Cw des Rads (`trainerSimParams`); Trainer-Steuerung robust (Zeitgrenze je Befehl, Wiederholung, Steuerung neu anfordern, nur bestätigte Werte zählen, Hinweis im Fahrbild), Schaltschritt im Workout ±1 %/±5 % (groß); Server-Betrieb (`server/deploy/`, `docs/COMMUNITY-SERVER.md`), X-Forwarded-For letzter Eintrag, CI mit Builds/Audit/Server-Start
8y. ✅ Community am Handy (Web, nur lesen): Server liefert `server/web/` eingebettet aus (`scripts/web.mjs`), Kopplungscode aus der Desktop-App (`/v1/web/pair`, `profile/WebAccess.tsx`), eigener Web-Zugang im `__Host-`-Cookie (HttpOnly/Secure/SameSite=Strict, max. 5 Geräte/90 Tage), Origin-Prüfung, strenge CSP – `docs/COMMUNITY.md`
8x. ✅ Gemeinsamer Community-Server `https://myrideapp.duckdns.org` (Oracle Always Free) als Standard (`DEFAULT_COMMUNITY_URL`), Hinweis bei lokaler Test-Community, Oracle-Variante in `docs/COMMUNITY-SERVER.md`
8z. ✅ Wahoo-Posteingang (`app/desktop/wahooSync.ts`): beim Start nur Hinweis, Fahrten erst nach „Übernehmen“ ins Tagebuch, „Ablehnen“ lokal gemerkt; Scope ohne `offline_data`; Wahoo-Client-ID je Nutzer nur lokal (nie ins Repo); intervals.icu in Profil → Verbindungen
8z1. ✅ Fahrt-Details am Handy (`core/community.ts` `rideDetail`, Server `/v1/details` + `/web/api/rides`, Web-Reiter „Ich“): Key Facts, Leistung 5 s–60 min vs. 90-Tage-Best, Zonen; Häkchen `shareDetails`, eigene + verbunden/geteilt, Abgleich per Signatur (`community/sync.ts`)
8z2. ✅ v0.6.1: Sicherung repariert (`desktop/backupStore.ts`: Schlüssel doppelt `backup.key(.bak)`, fehlt er ganz → Alt-Sicherung nach `_ohne-schluessel-*`, Hinweis `notice`), „Meine Statistik“ am Handy (`core/personalStats.ts`, Server `/v1/stats` + `/web/api/stats`, Gesamt/90/7 Tage × Gesamt/Indoor/Outdoor), Runterziehen zum Aktualisieren, Trainings-Vorschau (`core/workoutPreview.ts`, `trainings/WorkoutPreviewDialog.tsx`), 8 neue Erholungstrainings (`RECOVERY_WORKOUTS`), Zwift: Y = nächster Block (halten), Z = Modus; bekannte Geräte ohne Klick (`watchAdvertisements`, Browser-Flag `WebBluetoothNewPermissionsBackend` in `desktop/browser.ts`, Hinweis im Verbindungsmenü)
8z3. ✅ v1.0.0 – erste vollständige, mit echtem Rad getestete Version: Verpflegungs-Hinweis mit A/Leertaste quittieren (`RideScreen` `fuelAckRef`), Bestwerte-Kopf „heute/90 Tage“ über den Spalten, Web-Hinweis wenn Statistik fehlt, Doku überarbeitet
8z4. ✅ Wissen (`core/knowledge.ts`: 39 Themen in 8 Gruppen (inkl. „Kompatible Geräte“) inkl. „Trainingslehre & Studien“ mit Quellen bis 2025, `COLLECTION_TOPIC` für ⓘ an Kollektionen, Zonen/Form-Tabellen aus dem Code, Test gleicht Zahlen ab; App `knowledge/KnowledgeScreen.tsx`, ⓘ-Links per `InfoLink`/Event `rideapp:info`, Kpi `info`; Web-Ansicht ⓘ mit denselben Inhalten)
8w. ✅ Trainings-Filter Dauer + Art kombiniert (`core/catalog.ts` `filterWorkouts`), Intensität ±1 %/±5 %; Bestwerte nur Indoor (`countsForBests`); Outdoor: Wegpunkte umordnen/einfügen (`core/waypoints.ts`, Klick auf die Route), erlaubte Untergründe beim Routing (eigenes BRouter-Profil, `desktop/mapServices.ts` `buildSurfaceProfile`), Untergrund automatisch aus OSM (`core/surface.ts`, Crr je Abschnitt `crrAt`, Anteile in %), Datum/Startzeit → Wetter von Open-Meteo (`core/outdoorWeather.ts`); Dienst `desktop/outdoorServices.ts` (Overpass ohne Start/Ziel 500 m, Ort ~1 km gerundet)
8z5. ✅ Fahrbild überarbeitet (`core/worldView.ts`): Anzeige-Distanz weich nachgeführt (kein Vor-/Zurückspringen), Straße vom Fahrer aus aufsummiert (Fahrer immer auf der Straße, gleiche Breite), Steigung sichtbar (Überhöhung 2,5×, Rampe über dem Gelände, Wiegetritt, Höhenvorschau 2 km), Schräglage tan φ = v²κ/g; GPS-Spuren: `despikeProfile`/`trimEdgeArtifacts`; Doku-Bilder per `pnpm docs:shots` (`scripts/docshots.mjs`)
8z6. ✅ Web-Ansicht: „Ich“ ist Start (Wochenkarte mit Zonen, Mo–So, Wochenziel; Fitness & Form als Verlauf), Fahrt-Kacheln mit Zonen-Balken, Suche/Filter/Sortierung (`/web/api/rides?all=1` mit `zones`/`if`); Statistik v2 (`core/personalStats.ts`: `tss`, `z` je Tag, `goal`), `core/statsSeries.ts` (`pmcFromDays` = `pmcSeries`, `weekSummary`), Dienst `filterStats` + Server `parseStats` erweitert (`MAX_STATS_BODY` 1 MiB)
8z7. ✅ Home: Wochen-Säulen nach Leistungszonen gestapelt + Wochen-Zonenbalken (`dayZoneSeconds`), Klick auf Empfehlung/Plan-Einheit öffnet `WorkoutPreviewDialog` (lazy); Fahrbild-Anzeigen per Container-Query nach Breite des Fahrbilds (`.world-wrap` `container: world`, kompakt ≤ 920 px, Karte aus ≤ 640 px) – keine Überlappung von Steigung, Zielbox und Minikarte bei kleinen Fenstern
8z8. ✅ v1.4.0 Web-Ansicht: Navigation über den Browser-Verlauf (`server/web/ui.ts`: `Route`, `parentRoute`, `tabMode`, `readNav`; Tests `server/test/webui.test.ts`) – Zurück-Taste/-Geste, Wischen links/rechts = zurück (`lockAxis`, `swipeCommits`, Rand 24 px bleibt dem System), Esc/Alt+←, Scrollposition + Zwischenspeicher beim Zurück, Neu laden behält die Seite; Wochen-Tage antippbar (`ridesByDay`, mehrere Fahrten → Liste), Feed-Kacheln ganz antippbar, Abmelden unten in „Ich“
8z9. ✅ v1.5.0: TrainingPeaks über intervals.icu (`desktop/intervals.ts` `listPlanned`, Route `/api/intervals/planned` ≤ 14 Tage, `home/PlannedToday.tsx`, `my-plan-<id>` per `trainings/workoutImport.ts` `upsertCustomWorkout`, max. 30) – offizielle TP-API nur für Partner; Trainingsdateien ZWO/MRC/ERG (`core/workoutFile.ts`: `parseWorkoutFile`, `compressRepeats`), Import in Trainings; Herkunft eigener Strecken (`userRoutes.ts` `RouteSource`/`routeSourceLabel`, `activityImport` `gpxCreator`, `db.ts` `backfillRouteSources`); Takt 0,5 s (`useRide` `TICK_MS`, Aufzeichnung 1 Hz, `virtRef`); Steigung im Fahrbild streckenfest (`worldView.ts` `visualProfile`/`visualHeight`, `worldScale.ts` `visualSlope`, max. 32 %); Home-Wochensäulen klickbar; Formel-Prüfung: FTMS Cw = CdA·ρ (vorher ½ → halber Luftwiderstand), PMC 1/τ wie TrainingPeaks (`pmcWeight`), Form-Zonen nach Friel (`formState` inkl. `transition`), CTL/ATL/TSB und Wochenziel mit einer Nachkommastelle (`fmtPmc`/`fmtForm`, `roundGoal`), Quellen in `docs/PHYSICS.md`
8z10. ✅ Trainingsberatung (`core/trainingAdvice.ts`: `formContext`, `trainingFocus`, `workoutImpact`, `workoutAdvice` – Wirkung, Nutzen, Form morgen, Erholungstage, Passt heute; App `trainings/Advice.tsx`: Etikett je Karte, Filter „Passend zu meiner Form“, „Für dich heute“ in der Vorschau); Zurück-Knopf in der Kopfleiste (`App.tsx` Verlauf über `history.pushState`, Alt+←/Maus-Zurück, Scrollposition); bekannte Geräte: sofort beobachten statt Blindversuch, nach Fehler nach 4 s erneut, Rückfall direkt nach 6 s, „sucht …“ im Verbindungsmenü (`useAutoReconnect` liefert `WaitingDevice[]`); Halte-Ring: Countdown exakt mittig (`.hold-dial`)
8z11. ✅ Community verwalten ohne SSH (v1.7.0): genau ein Verwalter (`server.mjs owner-code` / `deploy/owner-code.sh` → Einmal-Code 125 Bit, 15 min, 5 Fehlversuche je Mitglied → `POST /v1/owner/claim` → Verwalter-Schlüssel nur als SHA-256 auf dem Server, im Dienst DPAPI `community.owner.json`, nie an die Seite); Routen `/v1/owner/*` brauchen Token + `X-Owner-Key`; Kreise (`store.ts` `Circle`, `policy`, `canSee` gegenseitig, `standard` für Bestand), Freischaltungen feed/live/details/web, Sichtbarkeit alle/eigener Kreis, Pausieren (nur Status ansehen + eigene Daten löschen), Einladungen `RIDE-XXXX-XXXX` je Kreis mit Ablauf/Plätzen/Widerruf (`normalizeInvite` tolerant), Mitglieder verschieben/entfernen; App `profile/OwnerPanel.tsx`, „Für dich freigeschaltet“ in `CommunitySection.tsx`, Web-Ansicht 403 mit Abmelden; Trainings-Karten memoisiert (`WorkoutCard`)
8z12. ✅ v1.8.0: Watt-Lock in der freien Fahrt (Standard jetzt Strecke; `toggleMode` = Watt-Lock an/aus, Startwert aktuelle Leistung auf 5 W, `wattLockStep` 1 W / gehalten 5 W / groß 10 W; `CommandBus` mit Wiederholung beim Halten (`REPEAT_*`, Tastatur folgt e.repeat, Controller max. 10 s) und Kombination Hoch+Runter 3 s (`WATT_LOCK_COMBO_MS`), Taste L, Knopf, Rahmen `.hud-card.locked`); Trainer-Protokolle `devices/trainerProtocols.ts` (FTMS → Tacx FE-C → Wahoo → Cycling Power, automatisch erkannt, `info.protocol`), Zwift Ride/Click v2 über Dienst 0xFC82, `docs/GERAETE.md`; Fahrbild ohne Nachhängen (`core/worldView.ts` `DistanceFollower`: Zeitanker nur bei neuer Messung; `curvatureAt` +½ Rasterschritt), Tempo sichtbar (Leitpfosten 25 m, Fahrtwind); Profil getrennt: Track Record · Fahrerprofil · Einstellungen (Sprungleiste, `focus`); Handy-Zugang gleitend (`touchWebSession`), Mitgliedschaft unbegrenzt bis Widerruf (Test); Tag „Admin“ beim Verwalter in der Mitgliederliste (`memberView` `admin`, Desktop + Handy); Verwaltung am Handy geprüft und bewusst nicht umgesetzt (Begründung `docs/COMMUNITY.md`)
8z13. ✅ v1.9.0: Restzeit im rechten Fahr-Dashboard (`CompactStats`, Rest = Plan − planT, `data-elapsed`); Gemeinsam fahren mit Strecke (`LiveUpdate.route` nur IDs eingebauter Strecken, eigene = `OWN_ROUTE_LABEL`), Vorschau vor der Fahrt ohne Werte (Server-Peek), Verbundene auf derselben Strecke in der Minikarte (`ridersOnRoute`/`livePosM`, Name bei Hover/Klick, Auswahl auch links), „Mitfahren“ wählt die Strecke vor dem Start, Feld links immer da (sonst „Zur Community“); Beitritt ohne Code (`/v1/join-requests`, Prüfwort, Geheimnis nur gehasht/DPAPI, max. 20 offen, 3/h je IP, Verwalter: Freischalten mit Kreis/Ablehnen/Tür zu `requestsOpen`, `OwnerPanel` `RequestsSection`)
8z14. ✅ Strecken geometrisch geschlossen (`closeGeometry`: Gauss-Newton mit minimaler Norm, Ende = Start, ±360°; vorher bis 27 km Lücke → Karte „falsch herum“), km-Schilder je Runde, „Runde N“ in der Minikarte, km rechts = Karte (Tempo je Sekunde aus gefahrener Strecke, kein Auto-Pause beim Rollen bergab), Zieleinfahrt im letzten Block (Zielbogen, Absperrgitter, Schachbrett-Linie, Konfetti, „Danach 🏁 Ziel“)
9. ✅ Erste Fahrt mit echtem Rad erfolgreich (gespeichert, v1.0.0). Weiter: FIT-Export; Multiplayer

## Konventionen
- **Nach jedem erfolgreichen Lauf** (alle Tests grün): Doku aktualisieren (README, `docs/RUNDGANG.md`, Fach-Doku, Wissen, Roadmap hier) und Bilder mit `pnpm docs:shots` erneuern, ansehen, dann Commit + Push – Ablauf im Skill `.claude/skills/doku-update/SKILL.md`.
- Kleine, testbare Funktionen. Für neue core-Logik zuerst Tests.
- Vor größeren Änderungen kurz den Plan zeigen.
- Demo-Daten-Generator (z. B. 6 Monate Fahrten) für Historie/Dashboards einplanen.
