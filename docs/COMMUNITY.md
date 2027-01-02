# Community: Fahrten und Erfolge mit Freunden teilen

Feed, Wochen-Dashboard, Mitglieder und Folgen auf einem eigenen, kleinen Server. Der gemeinsame Server läuft unter
**`https://myrideapp.duckdns.org`** (kostenlos bei Oracle Cloud, [Betrieb](COMMUNITY-SERVER.md)). Zum Ausprobieren geht er
auch lokal auf dem Laptop.
Beitreten geht mit Einladungscode – oder ohne Code per **Anfrage an den Verwalter** ([Beitritt ohne Code](#beitritt-ohne-code-anfrage)).

## Mitmachen in 3 Schritten
1. RideApp (Desktop-App) → **Community** → Einladungscode und Anzeigename eingeben → **Beitreten** (kein Code? → **Ohne Code anfragen**). Die Adresse
   `https://myrideapp.duckdns.org` ist schon vorausgefüllt (`DEFAULT_COMMUNITY_URL` in `app/community/CommunityScreen.tsx`).
2. Den **Wiederherstellungscode** aufschreiben – nur damit kommst du auf einem neuen Rechner wieder an dein Konto.
3. Profil → Einstellungen → **Community** → „Fahrten in der Community teilen“ einschalten. **Teilen ist anfangs aus.**
   Danach erscheinen neue Fahrten (bis 14 Tage zurück) automatisch im Feed; Simulator- und Demo-Fahrten nie,
   importierte (Zwift) nur mit eigenem Häkchen.

„X von Y aktiv“ im Dashboard zählt, wer seit Montag mindestens eine Fahrt geteilt hat. Wer in einer lokalen Test-Community ist,
bekommt im Community-Bereich einen Hinweis zum Wechsel (Community verlassen, neu beitreten).

```
RideApp (Seite) ──nur lokal──▶ lokaler Dienst ──HTTPS──▶ Community-Server (server/)
                                Zugang verschlüsselt (DPAPI)
```
Die App-Seite spricht weiterhin nur mit dem lokalen Dienst. Nur der Dienst spricht mit der eingetragenen Community-Adresse.

## Lokal ausprobieren
1. `pnpm community` – startet den Server auf `http://127.0.0.1:5280` (Daten in `server/community-data/`). Beim ersten Start
   wird eine Einladung für 5 Beitritte erzeugt und angezeigt.
2. RideApp (Desktop-App bzw. `pnpm desktop`) → **Community** → Server von Hand auf `http://127.0.0.1:5280` ändern, Einladungscode, Name → **Beitreten**.
3. Den **Wiederherstellungscode** aufschreiben (wird nur einmal angezeigt).
4. Profil → Einstellungen → **Community**: festlegen, was geteilt wird.

Als Verwalter (siehe [Kreise und Verwaltung](#kreise-und-verwaltung-nur-der-verwalter)) erzeugst du Einladungen in der App. Ohne Verwaltung: `pnpm community invite` (optional `--uses 3 --note "Radgruppe"`), während der Server läuft.
Welche Codes noch frei sind: `pnpm community invites` (Code, freie Beitritte, genutzt/gesamt, Datum, Notiz; `--all` zeigt auch
verbrauchte). Auf dem eigenen Server: `invites.sh` ([COMMUNITY-SERVER.md](COMMUNITY-SERVER.md#schritt-10--freunde-einladen)).

## Identität
- **Community-ID** (`RA-XXXX-XXXX-XX`): vergibt der Server beim Beitritt, bleibt **für immer gleich**, **nur du siehst sie**
  (Community-Willkommen und Profil → Einstellungen → Community). Vorher braucht man keine.
- Andere sehen nur **Anzeigename** und **Avatar** (mit Trikot, Brille und Socken aus der Umkleide; beides jederzeit änderbar) sowie eine nichtssagende öffentliche Kennung zum Folgen.
- Kein Passwort: Der lokale Dienst erhält beim Beitritt einen geheimen Zugangsschlüssel (Token), verschlüsselt gespeichert
  (`%APPDATA%\RideApp\community.secrets.json`), nie an die Seite. Der Server speichert Token und Wiederherstellungscode nur als SHA-256.
- **Neuer Rechner:** Community → „Ich habe schon eine ID“ → Community-ID + Wiederherstellungscode. Danach gilt ein neuer Zugang,
  der alte und der alte Code werden ungültig. Neuen Code erzeugen: Profil → Einstellungen → Community.

## Was geteilt wird
Standard: **nichts**. Schalter in Profil → Einstellungen → Community:

| Schalter | Inhalt |
|---|---|
| Fahrten teilen | Datum, Name, Kategorie, Dauer, km, Hm, Ø W, NP, TSS, Tropfen, Indoor/Outdoor/Import – automatisch für neue Fahrten (bis 14 Tage zurück), ältere einzeln im Fahrt-Detail („In Community teilen“) |
| Erfolge teilen | neue Bestwerte, Level-Aufstieg, Wochenziel, Meilensteine – nur frische (max. 7 Tage alt), kein Nachfluten nach einem Import |
| Herzfrequenz | Ø HF, in den Fahrt-Details auch Max-HF und Zeit je HF-Zone – Gesundheitsdaten, nur auf Wunsch |
| W/kg | nur auf Wunsch (zusammen mit Watt wäre das Gewicht berechenbar) |
| Importierte Fahrten | Zwift u. a. – sonst nur RideApp- und Outdoor-Fahrten |

**Eigene Trainings** teilt man je Training per Haken in Trainings → ⭐ Meine („👥 Mit Verbundenen teilen“): nur Name, Beschreibung,
Kollektion und Ablauf in % FTP, sichtbar nur für gegenseitig Verbundene (und nur, wenn beider Kreis die Community freigeschaltet hat).
Sie erscheinen dort in den Trainings mit „👥 von …“ zum Fahren oder Anpassen (Kopie).

**Nie geteilt:** Rohdaten, GPS-Spur/Ort, Gewicht, FTP, Profil-Details, Demo-Fahrten. Der lokale Dienst filtert ein zweites Mal
(nur erlaubte Felder; HF/W/kg nur bei Freigabe). Fahrt löschen nimmt sie auch aus der Community. **Austreten** löscht alle deine
Daten auf dem Server (Fahrten, Erfolge, Follower).

## Community-Seite
- **Vor dem Beitritt:** Willkommensseite mit den Vorteilen (Feed, Wochen-Dashboard, Gemeinsam fahren, Datenschutz) und dem Einladungsfeld.
- **Kopfbereich:** Begrüßung, deine Woche im Satz („3 Fahrten, 92 km – Platz 2“), aktive Mitglieder als Gesichter, Schnellzugriff
  auf Mitglieder und „Teilen einschalten“.
- **Feed:** „Alle“ (die ganze Community – nur eingeladene Mitglieder) oder „Gefolgt“ (wem du folgst + du), nach Tagen gruppiert
  (Heute, Gestern, …). Fahrtkarten mit Kategorie-Streifen und großen Werten, Erfolgskarten farbig je Art. Seitenleiste: Woche der
  Community mit gemeinsamem km-Ziel (Ring), die drei Fleißigsten der Woche, Tipps.
- **Dashboard:** diese Woche (Mo–So in der Zeitzone des Servers, `TZ`) Fahrten, Stunden, km, Höhenmeter, aktive Mitglieder; Podium
  und Bestenliste mit Balken (Stunden/km/TSS); neueste Erfolge (14 Tage).
- **Mitglieder:** Karten mit Avatar, Level, Wochenbalken, folgen/entfolgen, Kennzeichen **verbunden** und **Admin** (der Verwalter der Community – genau einer, auch am Handy sichtbar).

| Feed | Dashboard | Mitglieder |
|---|---|---|
| ![Feed](images/community-feed.jpg) | ![Dashboard](images/community-dashboard.jpg) | ![Mitglieder](images/community-members.jpg) |

## Am Handy ansehen (Web, nur lesen)
Der Community-Server liefert eine kleine Web-Seite aus: **`https://myrideapp.duckdns.org/`** (bzw. die Adresse des eigenen
Servers). Feed (Alle/Gefolgt), **Woche** (km, Stunden, Fahrten, Höhenmeter, Podium und Bestenliste nach Stunden/km/TSS,
Erfolge der letzten 14 Tage) und **Mitglieder** – im Browser des Handys, auch als Symbol auf dem Startbildschirm
(*Zum Home-Bildschirm*). Nur lesen: Teilen, Folgen, Einstellungen und „Gemeinsam fahren“ bleiben in der Desktop-App.

**Start: Reiter „Home“** (Dashboard, nur für dich) – nach dem Anmelden:
- **Wochen-Streak:** wie viele Wochen in Folge du mindestens einmal gefahren bist, dein Rekord und ob die Serie diese Woche schon
  gesichert ist („Noch 3 Tage: eine Fahrt hält die Serie“). Darunter die Wochen als Punkte Mo–So (weiß = gefahren, 🔥 = Woche der
  Serie); vier Wochen sind sichtbar, ältere (bis 12) per Scrollen nach oben.
- **Diese Woche:** Fahrzeit gegen dein Wochenziel (Stunden, km oder TSS aus dem Profil; läuft ein Trainingsplan, der Umfang der Planwoche), darunter ein Balken nach Leistungszonen
  (grau = Zeit ohne Leistungsdaten, z. B. Outdoor ohne Leistungsmesser), km und TSS, und Mo–So als Säulen nach Zonen gestapelt;
  ☾ = Ruhetag. Mit ‹ › blätterst du bis zu 52 Wochen zurück. **Tag antippen** öffnet die Fahrt; an Tagen mit mehreren Fahrten
  erscheint darunter die Liste (Uhrzeit, Dauer, TSS, Zonen) – antippen öffnet die Details.
- **Fitness & Form:** Fitness (CTL) und Ermüdung (ATL) als Verlauf über 6 Wochen, 3 Monate oder 1 Jahr, dazu die Form (TSB) mit
  Einordnung nach Friel (Sehr frisch, Frisch, Neutral, Produktiv, Hohes Risiko) – dieselbe Rechnung wie in der Auswertung der App
  (`core/statsSeries.ts` `pmcFromDays`, per Test gegen `pmcSeries` geprüft). Tippen zeigt die Werte eines Tages.
- **Letzte Fahrten** (die drei neuesten, „Alle Fahrten ›“ führt zu „Ich“) und **Meine Statistik** (siehe unten).

**Trainingsplan** (ab RideApp 1.15.0, ganz oben auf Home, solange ein Plan läuft): nächste Einheit mit Verlauf, Dauer und TSS, die Planwoche,
„Danach im Plan“ und **Erinnern lassen**. Letzteres erzeugt im Handy-Browser eine Kalenderdatei (.ics) mit Uhrzeit und Vorlauf; der Server verschickt nichts.
Dafür lädt RideApp Name und Wochen des Plans sowie je Einheit Datum, Art, Name, Dauer, TSS, Status und den Verlauf in % FTP hoch
(laufende Woche und vier weitere). Keine Watt, keine FTP, keine Trainingstage oder Zeitlimits aus dem Plan-Finder. Nur du siehst das.
Plan beendet = beim nächsten Abgleich entfernt. Pausiert der Plan, steht dort „Pause“ und bis wann; der **Grund** (z. B. krank) wird nie übertragen.

![Trainingsplan am Handy: nächste Einheit, danach, Erinnerung](images/community-web-plan.jpg)

**Reiter „Ich“** – deine Fahrten und das Konto auf diesem Gerät:
- **Meine Fahrten:** jede Kachel mit einem Zonen-Balken (Zeit in Z1–Z7), dazu Suche nach Name, Filter nach Indoor/Outdoor,
  Trainingsart, Dauer und Belastung (TSS) sowie Sortierung nach Datum, Dauer, TSS, IF, Strecke oder Ø Leistung. Filter bleiben
  beim Öffnen einer Fahrt erhalten.

![Home am Handy: Wochen-Streak, Woche, Fitness & Form, letzte Fahrten](images/community-web-home.jpg)

![Home mit Wochen-Streak, „Ich“ mit allen Fahrten und Konto](images/community-web-streak.jpg)

**Fahrt-Details und Statistik (Reiter „Ich“)** – nur wenn du in RideApp unter Profil → Einstellungen → Community **„Fahrt-Details und Statistik am Handy“**
einschaltest (Standard: aus). Dann lädt RideApp zu jeder echten Fahrt der letzten 12 Monate eine Detail-Zusammenfassung hoch:
- **Key Facts:** Dauer, km, Hm, Ø Tempo, Ø/NP/Max Watt, IF, TSS, Arbeit (kJ), Ø Trittfrequenz; Ø/Max HF nur mit HF-Freigabe (siehe unten)
- **Leistung vs. 90-Tage-Best:** deine beste Leistung über dieselben Dauern wie im Tagebuch (5, 15, 30 s, 1, 5, 10, 20, 30, 60,
  90 min, bei längeren Fahrten 120, 150, 180 … min) im Vergleich zur Bestleistung
  der 90 Tage davor (wie in RideApp: gemessene Leistung), mit ⭐ für neue Bestwerte
- **Zeit in Leistungszonen** Z1–Z7
- **Zeit in HF-Zonen** Z1–Z5, nur mit HF-Freigabe: Für dich reicht „Herzfrequenz-Verlauf mit hochladen“; **Verbundene** sehen
  Ø/Max HF und HF-Zonen nur mit „Herzfrequenz mitteilen“ (legt der lokale Dienst fest, der Server prüft es beim Anzeigen)

![Alle Dauern, HF-Zonen je Fahrt und je Woche am Handy](images/community-web-hr.jpg)

Sichtbar für **dich** – und für **verbundene** Mitglieder (gegenseitig gefolgt) nur bei Fahrten, die du ohnehin in der Community
teilst („Details ›“ im Feed). Alle anderen bekommen „nicht gefunden“. Nie dabei: Gewicht, W/kg, FTP, GPS, Rohdaten, Simulator-
und Demo-Fahrten. Hinweis: Aus NP und IF lässt sich deine FTP ungefähr ablesen – deshalb nur für Verbundene. **Ausschalten löscht
alle Details auf dem Server**, Austreten ebenso; Details älter als 400 Tage löscht der Server selbst (max. 600 je Mitglied).

**Verläufe und FIT-Download** – mit dem Häkchen **„Verläufe am Handy“** (nur zusammen mit den Fahrt-Details, Standard: aus) lädt
RideApp zu den Fahrten mit Details zusätzlich den Verlauf Sekunde für Sekunde hoch: Leistung, Trittfrequenz, Tempo und Höhe;
die **Herzfrequenz nur mit dem eigenen Häkchen „Herzfrequenz-Verlauf mit hochladen“**. Am Handy zeigt die Fahrt dann drei Diagramme
(Leistung, HF, Trittfrequenz) mit gemeinsamer Zeitachse; Antippen zeigt die Werte an dieser Stelle. **„FIT herunterladen“** gibt es
nur bei eigenen Fahrten – die Datei entsteht im Browser des Handys aus den Verläufen (Leistung, HF, Kadenz, Tempo, Höhe, NP/TSS/IF;
ohne FTP und ohne GPS). Verbundene sehen Verläufe nur mit **„Verbundene dürfen Verläufe sehen“** und nur bei geteilten Fahrten,
die HF dabei zusätzlich nur mit „Herzfrequenz mitteilen“. Gespeichert werden sie je Fahrt in eigenen Dateien (höchstens 8 h je
Fahrt, die neuesten 400 Fahrten, nur zu vorhandenen Details; eine Fahrt über 3 h braucht rund 115 KB, der Proxy muss dafür
400 KB je Verlauf durchlassen, siehe `server/deploy/Caddyfile`); **Ausschalten löscht alle Verläufe auf dem Server**, ebenso das
Abschalten des HF-Verlaufs (RideApp lädt sie dann ohne HF neu), das Löschen der Details und der Austritt.

![Verläufe und FIT-Download am Handy](images/community-web-curves.jpg)

**Meine Statistik** (im Reiter „Home“, nur für dich): Level mit Fortschritt zum nächsten, und für **Gesamt / 90 Tage / 7 Tage**
je **Gesamt, Indoor, Outdoor**: Fahrten, Fahrzeit, Kilometer, Höhenmeter, deine Spaß-Einheiten (z. B. 🥨 Brezn) und wie oft du
deinen Berg (z. B. Mont Blanc) hochgefahren bist – so wie im Profil eingestellt. Dafür lädt RideApp Tagessummen hoch (Datum,
Indoor/Outdoor, Anzahl, Sekunden, km, Hm, kJ, TSS und Sekunden je Leistungszone – keine einzelnen Fahrten, kein Gewicht; mit HF-Freigabe
für die letzten 53 Wochen auch Sekunden je HF-Zone, auf Home in der Wochenkarte)
sowie dein Wochenziel und deine **Bestwerte** (je Dauer Watt, Datum und Fahrt, Allzeit und 90 Tage; ohne W/kg, weil sich daraus das
Gewicht ablesen ließe). Nur du siehst sie, auf Home in der Karte „Bestwerte“ (ab RideApp 1.14.0); importierte Indoor-Fahrten zählen als Indoor. TSS und Zonen pro Tag (ab RideApp 1.3.0) braucht die Wochen- und
Fitness-Karte; ältere Versionen zeigen dort einen Hinweis. Ausschalten löscht auch die Statistik auf dem Server.
Kalorien und Spaß-Einheiten kommen aus der Trittarbeit: 1 kJ Arbeit ≈ 1 kcal verbrannt (Wirkungsgrad ≈ 24 %, wie in der App);
die Umrechnung steht unter der Tabelle (z. B. 1 Brezn ≈ 220 kcal). In den Fahrt-Details steht neben der Arbeit „Verbrannt ≈ … kcal“.

**Wissen** (43 Themen, inkl. Trainingslehre mit Studien): ⓘ oben (bzw. neben Kennzahlen in „Meine Statistik“ und den Fahrt-Details) erklärt alle Kennzahlen – wie in der Desktop-App.

**Aktualisieren:** am Handy einfach **nach unten ziehen** (wie in anderen Apps) oder ↻ tippen.

**Zurück:** in Fahrt-Details, im Wissen und in Feed/Woche/Mitglieder **zur Seite wischen** (nach links oder rechts – die Seite folgt
dem Finger) oder die Zurück-Taste bzw. -Geste des Handys benutzen (Android-Zurück, iOS-Randgeste, Alt+← bzw. Esc am Rechner).
Die Ansichten liegen im Browser-Verlauf: Zurück führt immer eine Ebene höher (Details → Liste → „Home“), Reiter-Wechsel stapeln sich
nicht, und du landest an derselben Stelle der Liste – ohne Neuladen. Erneut auf den aktiven Reiter tippen = nach oben; Neu laden
behält die geöffnete Seite. Feed-Kacheln mit Details sind ganz antippbar. **Abmelden** steht unten im Reiter „Ich“.

![Tag antippen (mehrere Fahrten) und zur Seite wischen = zurück](images/community-web-navigation.jpg)

![Statistik, Bestwerte und Fahrten am Handy](images/community-web-stats.jpg)

Fehlt „Meine Statistik“, obwohl deine Fahrten am Handy erscheinen: RideApp am Rechner ist älter als v0.6.1 oder hat seitdem noch
nicht abgeglichen – RideApp (aktuelle Version) starten, der Abgleich läuft dann automatisch.

![Community am Handy: Anmelden, Feed, Woche](images/community-web.jpg)

**Verbinden:**
1. RideApp → Profil → Einstellungen → Community → **„📱 Handy verbinden“**. Es erscheint ein **QR-Code** (10 Minuten gültig, nur einmal verwendbar).
2. Mit der Handy-Kamera scannen und den Link öffnen – das Handy meldet sich **von selbst** an. Ohne Kamera: „Code eintippen“ aufklappen, Adresse
   am Handy öffnen und den Code (z. B. `K7QM-2XHT`) eingeben. „Link kopieren“ liefert `https://…/#code=K7QM-2XHT` zum Selbst-Schicken. RideApp zeigt danach „Verbunden: Safari auf iPhone“.
3. Unter „Am Handy ansehen“ stehen alle verbundenen Geräte – einzeln oder alle **abmelden**. Am Handy: „Abmelden“ unten im Reiter „Ich“.

**Sicherheit:**
- Der QR-Code wird in der App gezeichnet (kein fremder Dienst). Der Code steht im Link hinter dem `#`: Browser senden diesen Teil nie mit, er landet in
  keinem Zugriffsprotokoll, und die Seite entfernt ihn sofort aus Adresszeile und Verlauf. Ein schon angemeldetes Handy behält seine Anmeldung.
  Verschickte Links (`#code=`) füllen den Code weiterhin nur vor. Wer den QR-Code in den 10 Minuten vor dir scannt, bekäme deine Handy-Ansicht (nur lesen) –
  also niemandem zeigen; verbundene Geräte siehst du in der Liste und kannst sie abmelden.
- Das Handy bekommt **nie** den Zugang der Desktop-App, sondern einen eigenen **Web-Zugang nur zum Lesen** (256 Bit) im Cookie
  `__Host-rideapp` (`HttpOnly`, `Secure`, `SameSite=Strict` – für Skripte unsichtbar, nur an die eigene Adresse). Der Server
  speichert ihn nur als SHA-256, dazu eine grobe Gerätebezeichnung („Chrome auf Android“), nie den ganzen User-Agent.
- Höchstens **5 Geräte** je Mitglied (das älteste fällt weg). Ein Web-Zugang **bleibt angemeldet, solange er genutzt wird**: jede
  Nutzung verlängert ihn um 90 Tage (höchstens stündlich gespeichert). Nur nach 90 Tagen ganz ohne Nutzung läuft er aus. Abmelden in
  RideApp oder am Handy, **Wiederherstellen** (neuer Rechner) und **Austreten** beenden Web-Zugänge sofort.
- Kopplungscode: 40 Bit, 10 min, einmalig, nur im Arbeitsspeicher des Servers (als Hash); ein neuer Code ersetzt den alten.
  Anmelden höchstens 10-mal pro Minute je IP.
- Anmelden/Abmelden nur von der eigenen Seite (`Origin`/`Sec-Fetch-Site` geprüft, nur JSON, kein CORS). Alle anderen
  Web-Routen nur `GET`; der Web-Zugang gilt nicht für die API `/v1` und umgekehrt.
- Strenge CSP (`default-src 'none'; script-src 'self'; connect-src 'self'` …), keine Inline-Skripte, keine fremden Dateien,
  Schriften oder Tracker; Inhalte werden nur als Text eingesetzt (kein `innerHTML`). Die Seite wird beim Bauen in
  `server.mjs` eingebettet (`server/web/`, `scripts/web.mjs`), es gibt keinen Zugriff auf Dateien des Servers.
- Die Seite zeigt nur, was du als Mitglied in der Desktop-App ohnehin siehst (geteilte Zusammenfassungen, keine Community-IDs).

## Kreise und Verwaltung (nur der Verwalter)
Einladungscodes erzeugen, Gruppen steuern und Mitglieder entfernen geht **direkt in RideApp**, ohne SSH. Das darf **genau eine
Person**: der Verwalter (Betreiber des Servers).

**Einmal einrichten** (einziger Schritt auf dem Server):
1. Auf dem Server `sudo /opt/rideapp-community/owner-code.sh` (lokal: `pnpm community owner-code`). Er zeigt einen
   Einmal-Code (`XXXXX-XXXXX-XXXXX-XXXXX-XXXXX`), **15 Minuten gültig, nur einmal, 5 Fehlversuche je Mitglied** (50 insgesamt), nur im Arbeitsspeicher.
2. RideApp → Profil → Einstellungen → Community → „Verwaltung übernehmen (nur Betreiber des Servers)“ → Code → **Übernehmen**.
3. Der Server gibt dem lokalen Dienst einmalig einen **Verwalter-Schlüssel** (256 Bit). Der Dienst speichert ihn verschlüsselt
   (DPAPI, `%APPDATA%\RideApp\community.owner.json`), die App-Seite sieht ihn nie. Der Server speichert nur den SHA-256.

Danach erscheint im selben Bereich **„Community verwalten“**:

| Bereich | Was geht |
|---|---|
| Einladung erzeugen | Kreis wählen, für 1–20 Personen, 1–30 Tage gültig, Notiz (nur für dich) → Code `RIDE-XXXX-XXXX` + fertige Nachricht zum Kopieren |
| Offene Einladungen | Code, Kreis, genutzt/gesamt, gültig bis, **Widerrufen** |
| Kreise | Vorlagen „Engster Kreis“ (alles), „Freunde“ (Community, Gemeinsam fahren, Handy), „Bekannte“ (nur Community, nur untereinander) oder eigener Name; max. 10 |
| je Kreis | Freischaltungen an/aus, Sichtbarkeit, **Pausieren** (alle im Kreis sofort gesperrt), **Auflösen** (nur mit Eingabe des Namens; entfernt alle Mitglieder des Kreises) |
| Mitglieder | in einen anderen Kreis verschieben, **Entfernen** (mit Rückfrage; löscht alle Daten des Mitglieds auf dem Server) |

**Freischaltungen je Kreis:**

| Funktion | Bedeutung, wenn aus |
|---|---|
| Community | Feed, Mitglieder und Wochen-Übersicht unsichtbar – und man selbst taucht dort bei anderen nicht auf |
| Gemeinsam fahren | kein Live-Teilen, keine Live-Anzeige der anderen, kein Zuwinken |
| Fahrt-Details | keine Details geteilter Fahrten (Austausch nur, wenn **beide** Kreise es dürfen) |
| Handy-Ansicht | kein Koppeln, bestehende Handy-Zugänge werden beim nächsten Aufruf abgewiesen |

**Sichtbarkeit:** „alle Kreise“ = sieht und wird gesehen von allen anderen Kreisen mit derselben Einstellung; „nur eigener Kreis“ =
nur untereinander. Sichtbarkeit ist immer **gegenseitig**. Der Verwalter sieht alle aktiven Mitglieder und wird von allen gesehen,
die „Community“ haben.

**Was der Verwalter sieht:** je Mitglied Anzeigename, Avatar, Level, Kreis, Beitritt und „zuletzt aktiv“ – keine Community-IDs,
keine Zugänge, keine Fahrten außerhalb dessen, was ohnehin im Feed geteilt ist.

**Was Mitglieder merken:** Sie sehen nie Kreis-Namen oder wer in welchem Kreis ist – nur unter Profil → Einstellungen → Community
„Für dich freigeschaltet: …“. Gesperrte Schalter sind ausgegraut. In einem pausierten Kreis steht „Dein Zugang ist pausiert“;
alle Anfragen außer „eigenen Status ansehen“ und „eigene Daten löschen“ (Teilen zurücknehmen, Details/Statistik ausschalten,
Live beenden, Handys abmelden, austreten) lehnt der Server ab (403). Ein gesperrtes Handy zeigt einen Hinweis mit „Dieses Handy abmelden“.

**Wie lange gilt was?**
- **Mitgliedschaft:** unbegrenzt, bis auf Widerruf. Beigetretene bleiben Mitglied, auch wenn ihr Einladungscode längst abgelaufen
  ist und sie lange nicht aktiv waren. Beenden können sie nur du (Entfernen, Kreis auflösen), ein pausierter Kreis (nur gesperrt,
  nicht gelöscht) oder sie selbst (Austreten).
- **Einladungscode:** so lange, wie du ihn beim Erzeugen einstellst (1–30 Tage, 1–20 Plätze), oder bis du ihn widerrufst.
  Codes über `invite.sh` bzw. `pnpm community invite` gelten ohne Ablauf, bis alle Plätze vergeben sind.
- **Handy-Zugang:** solange er genutzt wird (siehe oben).

**Warum nicht auch am Handy verwalten?** Geprüft und bewusst nicht umgesetzt:
- Der Verwalter-Schlüssel liegt nur verschlüsselt (DPAPI) im lokalen Dienst und erreicht nie eine Webseite. Am Handy müsste er im
  Browser einer öffentlich erreichbaren Seite liegen. Eine einzige Lücke dort (XSS, fremde Erweiterung, entsperrtes Handy) wäre
  dann sofort die volle Kontrolle über die Community: Codes für Fremde, alle entfernen, Kreise auflösen.
- Die Handy-Ansicht ist absichtlich **nur lesend**. Schreibende Verwaltungs-Routen am öffentlichen Server vergrößern die
  Angriffsfläche (CSRF, Sitzungsdiebstahl). Ein Handy-Zugang bleibt außerdem bis zu 90 Tage nach der letzten Nutzung gültig, das
  ist für Verwaltungsrechte zu lang.
- Der Nutzen ist klein: Einladungscodes lassen sich vorab am Rechner mit bis zu 30 Tagen Gültigkeit und 20 Plätzen erzeugen. Die
  fertige Nachricht kopierst du einfach aufs Handy und schickst sie von dort.

**Bestehende Mitglieder** landen beim Update automatisch im Kreis **„Standard“** mit allen Funktionen – es ändert sich für sie nichts,
bis du sie verschiebst. „Standard“ kann nicht aufgelöst werden. Alte Codes (`RIDE-7KX2QM`) bleiben gültig; `invite.sh` erzeugt weiter
Codes für „Standard“.

**Sicherheit:** Jede Verwaltungs-Anfrage braucht den Mitglieds-Zugang **und** den Verwalter-Schlüssel (Header `X-Owner-Key`,
Vergleich in konstanter Zeit). Falsche Schlüssel zählen auf das Anmelde-Limit der IP (10/min → 429). Der Handy-Zugang (Cookie) kann
nie verwalten. Der Verwalter kann sich nicht selbst entfernen. Wiederherstellen auf einem neuen Rechner behält die Verwaltung, der
alte Schlüssel ist dann aber nötig – sonst einfach mit `owner-code.sh` neu übernehmen (der alte Schlüssel wird damit ungültig).
Wer austritt, gibt die Verwaltung ab. Server-Protokolle nennen keine Namen oder Codes („Verwaltung: Einladung erstellt.“).

## Beitritt ohne Code (Anfrage)
Wer keinen Einladungscode hat, wählt auf der Community-Seite **„Ohne Code anfragen“**: Anzeigename und optional eine kurze
Nachricht an den Verwalter (max. 140 Zeichen) → **Beitritt anfragen**. Die App zeigt ein **Prüfwort** (z. B. `K7W-RAD`) – dasselbe Wort
sieht der Verwalter neben der Anfrage. Über einen anderen Weg (Chat, Telefon) abgleichen, dann weiß der Verwalter, dass die Anfrage
wirklich von dir ist.

- Der **Verwalter** sieht unter Profil → Einstellungen → Community → Verwaltung die offenen Anfragen (Name, Nachricht, Prüfwort, Alter),
  wählt den Kreis und klickt **Freischalten** oder **Ablehnen**. Auf der Community-Seite erinnert ihn ein Hinweis „N Beitrittsanfragen warten“.
  Mit dem Schalter **„Anfragen ohne Code erlauben“** schließt er die Tür jederzeit (dann geht nur noch der Einladungscode).
- Die App des Anfragenden fragt alle 30 s nach (oder sofort mit „Jetzt prüfen“). Nach der Freischaltung ist man ohne weiteren
  Schritt Mitglied und bekommt wie beim Code-Beitritt den **Wiederherstellungscode**. Ein Code wird intern erzeugt und nie angezeigt.
- Ablehnen, Zurückziehen oder Ablauf (7 Tage) löschen die Anfrage auf dem Server.

**Sicherheit:** Der Server kennt nur den SHA-256 eines 256-Bit-Geheimnisses, das ausschließlich der lokale Dienst des Anfragenden
verschlüsselt (DPAPI) hält – die App-Seite sieht weder Geheimnis noch Anfrage-ID. Ohne Verwalter oder bei geschlossener Tür nimmt der
Server keine Anfragen an. Höchstens 20 offene Anfragen insgesamt, 3 je IP und Stunde, dazu das allgemeine Anmelde-Limit; ein falsches
Geheimnis sieht aus wie eine unbekannte Anfrage (404). Das Mitglied wird erst beim Abholen angelegt, genau einmal. Wurde der Kreis
inzwischen gelöscht oder pausiert, gilt die Anfrage als abgelehnt. Protokolle nennen keine Namen.

## Gemeinsam fahren (live)
Wer sich gegenseitig folgt, ist **verbunden** (Kennzeichen in der Mitgliederliste). Mit dem Schalter
**Profil → Einstellungen → Community → „Gemeinsam fahren: live mit Verbundenen teilen“** zeigt das Fahrbild links unter den Bestwerten,
welche Verbundenen gerade fahren – mit km, Tempo, Fahrzeit und Training, **auf welcher Strecke** (📍), auf Wunsch auch Watt. Ein 👋 winkt zu.

- **Schon vor dem Start** (Fahrbild offen, Schalter an) zeigt das Feld links, wer gerade fährt und wo – noch ohne Werte. Die Werte
  kommen erst, wenn du selbst losfährst und teilst (Gegenseitigkeit).
- **Mitfahren:** Fährt jemand eine eingebaute Strecke, wechselt „Mitfahren“ vor dem Start auf dieselbe Strecke. „deine Strecke“
  markiert, wer schon auf deiner Strecke ist.
- **Minikarte:** Verbundene auf derselben Strecke erscheinen oben rechts als Punkt in ihrer Avatar-Farbe. Mit der Maus darüber
  erscheint der Name; ein Klick auf den Punkt oder auf den Eintrag links hebt die Person hervor und zeigt den Namen dauerhaft.
- **Eigene Strecken** (aus GPS) bleiben privat: übertragen wird nur „Eigene Strecke“, keine ID, kein Name, keine Koordinaten –
  sie erscheinen deshalb nie auf fremden Minikarten.
- Nicht Mitglied? Das Feld bietet „Zur Community“ an.

- Gesendet wird alle 15 s ein kleines Paket (km, km/h, Fahrzeit, Modus, Pause, Name des Trainings, ID der eingebauten Strecke; Watt nur mit „Leistung live zeigen“) – nie HF, Gewicht oder GPS.
- Nur Verbundene sehen es; die Werte nur, wenn sie selbst gerade teilen (vorher nur Name, Strecke, Modus, Pause). Der Server hält die Werte nur im Arbeitsspeicher, 60 s nach dem
  letzten Update sind sie weg; Fahrtende oder Ausschalten löschen sofort.
- Fahrten mit dem Simulator senden nichts.
- Details und Entscheidungen: [LIVE-FAHREN-KONZEPT.md](LIVE-FAHREN-KONZEPT.md)

![Gemeinsam fahren (Beispieldaten)](images/live-panel.jpg)
![Verbundene auf der Minikarte (Beispieldaten)](images/minimap-friends.jpg)

## Erfolge (lokal, unabhängig von der Community)
Berechnet aus deinen Fahrten (`packages/core/src/achievements.ts`), sichtbar im Profil („Erfolge“) und als Hinweis nach der Fahrt:
- neuer **Allzeit-** bzw. **90-Tage-Bestwert** (5 s, 1, 5, 20, 60 min; erst ab 3 früheren Werten)
- **Level-Aufstieg** · **Wochenziel erreicht** (Profil → Einstellungen → Wochenziel: Stunden, km oder TSS)
- **Meilensteine:** km gesamt (100 … 40.075), Stunden (10 … 2000), Anzahl Fahrten (10 … 1000), erste Fahrt, längste Fahrt

## Server betreiben (für Freunde)
**Schritt-für-Schritt-Anleitung: [COMMUNITY-SERVER.md](COMMUNITY-SERVER.md)**: kleiner Linux-Server, Domain, Caddy für HTTPS,
systemd-Dienst. Fertige Dateien liegen in [`server/deploy/`](../server/deploy):

| Datei | Zweck |
|---|---|
| `rideapp-community.service` | systemd-Dienst: eigener Benutzer, nur der Datenordner beschreibbar, keine Root-Rechte |
| `Caddyfile` | HTTPS mit automatischem Zertifikat, nur `/v1/*`, `/web/*`, `/` und das Manifest werden weitergereicht, HSTS, kein Zugriffs-Log |
| `community.env.example` | Einstellungen (siehe unten) → `/etc/rideapp-community.env` |
| `invite.sh` | Einladung auf dem Server erzeugen: `invite.sh 1 "Anna"` |
| `invites.sh` | offene Einladungen mit freien Beitritten anzeigen (`--all`: auch verbrauchte) |
| `owner-code.sh` | Einmal-Code, um in RideApp Verwalter zu werden (danach Einladungen/Kreise in der App) |
| `backup.sh` | tägliche Kopie von `community.json`, 14 Tage aufbewahrt |

Der Server ist eine einzelne Datei ohne Abhängigkeiten (Node ≥ 22): `pnpm build:server` erzeugt `server/dist/server.mjs`.
Jedes GitHub-Release enthält sie als `rideapp-community-server.mjs` (mit SHA-256), inklusive Web-Ansicht.

| Umgebungsvariable | Standard | Bedeutung |
|---|---|---|
| `COMMUNITY_HOST` | `127.0.0.1` | nur lokal lauschen, nach außen spricht nur der Reverse-Proxy |
| `COMMUNITY_PORT` | `5280` | Port des Servers |
| `COMMUNITY_DATA_DIR` | `./community-data` | Daten (`community.json`) und Admin-Schlüssel (`admin.token`) |
| `COMMUNITY_ADMIN_TOKEN` | – | Admin-Schlüssel statt Datei (mind. 32 Zeichen) |
| `COMMUNITY_TRUST_PROXY` | aus | `1` hinter Caddy/nginx: Client-IP aus `X-Forwarded-For` |
| `TZ` | Systemzeit | Wochengrenze (Mo 00:00), z. B. `Europe/Berlin` |

RideApp akzeptiert als Community-Adresse nur `https://…` (bzw. `http://127.0.0.1` zum Testen). **Vom lokalen auf den
Internet-Server wechseln:** Profil → Einstellungen → Community → „Community verlassen“ (löscht nur die Testdaten), dann mit der
neuen Adresse und einer neuen Einladung beitreten.

**Schutz im Server:** nur mit Einladung; Token/Code nur gehasht; Eingaben geprüft (Typen, Bereiche, Längen, Steuerzeichen);
max. 64 KB je Anfrage (Verläufe 400 KB, Statistik 1 MB, Trainings 256 KB); keine CORS-Freigaben; die API (`/v1`) setzt keine Cookies und liefert kein HTML – nur die Web-Ansicht
hat ein eigenes HttpOnly-Cookie und eine strenge CSP (siehe oben); Admin-Schnittstelle nur mit
Admin-Schlüssel (`community-data/admin.token` bzw. `COMMUNITY_ADMIN_TOKEN`).

**Anfragen-Begrenzung:** 240 Anfragen/min je Mitglied (nach erfolgreicher Anmeldung); Anfragen ohne oder mit falschem Zugang
zählen auf die IP (240/min); Beitreten/Wiederherstellen höchstens 10/min je IP (gegen Durchprobieren von Einladungs- und
Wiederherstellungscodes). Hinter einem Reverse-Proxy `COMMUNITY_TRUST_PROXY=1` setzen, damit die echte Client-IP aus
`X-Forwarded-For` genommen wird. Ohne Proxy nicht setzen, sonst lässt sich der Header fälschen. Es zählt der **letzte** Eintrag (den hängt
der eigene Proxy an), ein vom Client vorgeschobener erster Eintrag umgeht das Limit nicht. Die Wochengrenze folgt der Zeitzone des Servers
(z. B. `TZ=Europe/Berlin`).

## API (v1, Server zu Server)
`POST /v1/join` · `POST /v1/join-requests` · `GET|DELETE /v1/join-requests/:id` (Header `X-Request-Secret`) · `POST /v1/recover` · `GET|PUT|DELETE /v1/me` · `POST /v1/me/recovery` · `PUT|DELETE /v1/activities/:clientId` ·
`PUT /v1/achievements/:key` · `PUT|DELETE /v1/follow/:publicId` · `GET /v1/feed?scope=all|following&before=` · `GET /v1/members` ·
`GET /v1/dashboard` · `GET|PUT|DELETE /v1/live` (`?peek=1`: wer/wo ohne Werte) · `POST /v1/live/wave/:publicId` · `POST /v1/web/pair` · `GET /v1/web/sessions` ·
`DELETE /v1/web/sessions[/:id]` · `GET|PUT|DELETE /v1/details` (max. 25 je Anfrage) · `DELETE /v1/details/:clientId` · `GET|DELETE /v1/curves` · `PUT|DELETE /v1/curves/:clientId` (Verläufe 1 Hz als Base64, max. 8 h, Anfrage max. 400 kB; nur zu vorhandenen Details) · `PUT|DELETE /v1/stats` (Tagessummen, max. 512 kB) · `GET|PUT|DELETE /v1/workouts` (geteilte eigene Trainings, max. 30, Anfrage max. 256 kB; lesen = eigene IDs + Trainings der Verbundenen) · `GET /v1/health` · `GET|POST /v1/admin/invites` (Admin: auflisten mit freien Plätzen / erzeugen, optional `circleId`) · `POST /v1/admin/owner-code` (Admin: Einmal-Code) · `POST /v1/owner/claim` · Verwalter (Token + `X-Owner-Key`): `GET /v1/owner/overview` · `POST /v1/owner/circles` · `PATCH|DELETE /v1/owner/circles/:id` · `POST /v1/owner/invites` · `DELETE /v1/owner/invites/:code` · `PATCH|DELETE /v1/owner/members/:publicId` · `POST /v1/owner/requests/:id/approve|reject` · `PATCH /v1/owner/settings` (`requestsOpen`). Code: `server/src/app.ts`, Tests: `server/test`.

**Web-Ansicht** (Cookie, nur lesen): `GET /` · `/web/app.js|app.css|icon.svg` · `/manifest.webmanifest` · `POST /web/api/login` ·
`POST /web/api/logout` · `GET /web/api/me|feed|dashboard|members` · `GET /web/api/rides?before=` (eigene) ·
`GET /web/api/rides/:publicId/:clientId` (Detail; eigene oder verbunden + geteilt, sonst 404) · `GET /web/api/rides/:publicId/:clientId/curves` (Verläufe; eigene mit HF, fremde nur wie Details + freigegeben, HF nur mit HF-Freigabe) · `GET /web/api/stats` (nur eigene). Code: `server/web/`, Tests: `server/test/web.test.ts`.
