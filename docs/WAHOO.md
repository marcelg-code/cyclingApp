# Wahoo ELEMNT BOLT verbinden

Outdoor-Fahrten vom BOLT (und anderen Wahoo-Geräten) holst du ins Tagebuch – mit Höhenmetern und Zonen. **Ins Tagebuch kommt eine
Fahrt erst, wenn du sie übernimmst.** In die andere Richtung schickst du geplante Touren an dein Wahoo-Konto.
Hast du keinen Leistungsmesser, schätzt RideApp die Leistung aus dem Physikmodell (markiert als „geschätzt“, siehe [OUTDOOR.md](OUTDOOR.md)).
Ist ein Leistungsmesser mit dem BOLT gekoppelt, steht die gemessene Leistung in der FIT-Datei. Damit sie für Bestwerte zählt, schalte sie beim Rad in der Garage ein ([so geht es](OUTDOOR.md#leistungsmesser-am-outdoor-rad)).

Nur in der Desktop-App (`RideApp.exe`) – die Zugangsdaten bleiben verschlüsselt auf deinem Rechner.

## Einrichtung (einmalig)
1. Auf <https://developers.wahooligan.com> anmelden und eine App anlegen:
   - **Confidential?** → **No** (öffentlicher Client mit PKCE – es gibt kein Secret, das gestohlen werden könnte)
   - **Redirect URI** → `https://marcelg-code.github.io/cyclingApp/oauth/wahoo/` (HTTPS-Brücke, siehe unten –
     Wahoo akzeptiert nur https-Adressen)
   - **Scopes** → `user_read`, `workouts_read` (nur Lesen); optional `routes_write` (Routen senden, siehe unten).
     `offline_data` ist nicht nötig (nur für Webhooks) – RideApp fragt es nicht an.
   - Ein **Secret** braucht RideApp nicht (PKCE). Zeigt das Portal trotzdem eines an: nirgends eintragen, nicht weitergeben.
2. RideApp → Profil → Einstellungen → Verbindungen → Wahoo: **Client-ID** eintragen.
3. **Mit Wahoo verbinden** → bei Wahoo anmelden und zustimmen.

Neue Wahoo-Apps starten im „Sandbox“-Modus (Wahoo: 25 Anfragen je 5 min, 100/h, 250/Tag; Anmeldung, Token und
Datei-Downloads zählen nicht). Für dich allein reicht das. Die Client-ID ist **dein persönlicher Zugang**: Sie liegt nur
verschlüsselt in deinem `%APPDATA%\RideApp` und gehört nicht ins Repository – Freunde legen ihre eigene Wahoo-App an.

## Warum eine HTTPS-Brücke?
Wahoo verlangt für die Redirect-URI eine **https**-Adresse; RideApp läuft aber lokal unter `http://127.0.0.1`. Die Brücke ist eine
statische Seite auf GitHub Pages (Quelle: [`docs/oauth/wahoo/index.html`](oauth/wahoo/index.html)), die nach der Anmeldung bei Wahoo
nur eines tut: den einmaligen Code an `http://127.0.0.1:<Port>/wahoo/callback` – also an RideApp auf **deinem** Rechner – weiterreichen.

- Sie lädt nichts nach (strikte CSP, nur das eigene, per Hash freigegebene Skript), setzt keine Cookies und sendet keinen Referrer.
- Weitergeleitet wird nur an `127.0.0.1`, nur `code`, `state` und `error`; den Port liest sie aus dem `state`, den RideApp erzeugt.
- Der Code allein ist wertlos: Für den Token-Tausch braucht es den geheimen PKCE-Schlüssel, den nur der lokale Dienst kennt; der `state`
  ist einmalig und läuft nach 10 min ab.

**Einmalig aktivieren (Repo-Inhaber):** GitHub → Repository `cyclingApp` → *Settings* → *Pages* → *Build and deployment*:
Source **Deploy from a branch**, Branch **main**, Ordner **/docs** → *Save*. Nach ~1 min zeigt
<https://marcelg-code.github.io/cyclingApp/oauth/wahoo/> die RideApp-Brückenseite.

Eigene Brücke oder ohne Brücke: In RideApp (Wahoo-Einrichtung) lässt sich die Brücke abschalten – dann gilt
`http://127.0.0.1:5178/wahoo/callback`, falls dein Wahoo-Zugang http erlaubt. Die Seite lässt sich auch auf jedem anderen
https-Webspace ablegen (Adresse per `PUT /api/wahoo/settings` `{ "bridge": "https://…/" }`).

## Fahrten übernehmen (erst nach deinem OK)
1. Profil → Einstellungen → Verbindungen → Wahoo → **Neue Fahrten prüfen**. RideApp liest nur die Liste deiner Workouts –
   es werden keine Dateien geladen und nichts gespeichert.
2. Die Liste zeigt neue Fahrten mit Datei (Datum, Name, Dauer, km), die weder im Tagebuch noch abgelehnt sind; alle sind vorausgewählt.
3. Häkchen setzen oder entfernen, dann
   - **Übernehmen** – erst jetzt lädt RideApp die FIT-Dateien und legt die Fahrten im Tagebuch ab (Leistung vom Leistungsmesser,
     sonst aus dem Physikmodell geschätzt und markiert);
   - **Ablehnen** – die Fahrten werden nicht mehr angeboten (nur auf diesem Rechner gemerkt, bei Wahoo ändert sich nichts).
     „Abgelehnte wieder anzeigen“ holt sie zurück.
4. „Ältere Fahrten laden“ blättert weiter zurück (je 30, bis zu 300).

**Beim Start nach neuen Fahrten schauen** (Schalter, Standard an): RideApp fragt beim Start einmal die Liste ab und zeigt
„2 neue Fahrten bei Wahoo – übernehmen oder ablehnen“. **Ansehen** öffnet direkt diese Liste. Der Hinweis erscheint nur für Fahrten,
die neuer sind als beim letzten Ansehen. Importiert wird dabei nichts.

**Trennen** entzieht RideApp den Zugriff bei Wahoo (`DELETE /v1/permissions`) und löscht die Tokens.

Ohne Verbindung geht es auch: FIT-Datei vom BOLT (USB oder ELEMNT-App → Teilen) unter **Outdoor** öffnen → „Ins Tagebuch übernehmen“.

## Sicherheit
OAuth 2 mit PKCE (S256) und Einmal-State · nur Lese-Scopes · Tokens mit DPAPI verschlüsselt · API nur `https://api.wahooligan.com`,
FIT-Downloads nur von `https://*.wahooligan.com` (ohne Token, max. 30 MB, Format wird geprüft) · keine Weiterleitungen.
Tests: `packages/desktop/test/wahoo.test.ts`.

## Routen an den ELEMNT senden (optional)
Geplante Touren (Outdoor → Tour planen / Meine Strecken) schickst du als FIT-Kurs an dein Wahoo-Konto; von dort holt sie der
Radcomputer beim Synchronisieren. Dafür braucht RideApp zusätzlich
den Scope `routes_write` – deshalb nur auf Wunsch:
1. Im Wahoo-Entwicklerportal bei deiner App die Berechtigung **routes_write** aktivieren.
2. RideApp → Profil → Einstellungen → Verbindungen → Wahoo → **„Routen an Wahoo senden erlauben“** einschalten.
3. **Neu verbinden** und zustimmen. Danach gibt es bei jeder Strecke „An Wahoo senden“.

**Auf den Radcomputer bringen:**
- **Neue Geräte** (BOLT 3, ROAM 3, ACE – neue Wahoo-App): Die Route erscheint in der Wahoo-App und wird auf das Gerät synchronisiert.
- **Ältere Geräte** (ELEMNT, BOLT 1/2, ROAM 1/2 – ELEMNT-App): Die ELEMNT-App **zeigt** die Route nicht an, der Radcomputer holt sie
  aber selbst: am Gerät **Routen** öffnen und **synchronisieren** (gekoppelt mit dem Handy oder im WLAN). Mit einem BOLT v1/v2 getestet.
- Klappt das nicht: Strecke als FIT/GPX exportieren und am Handy mit *Teilen → ELEMNT* importieren.
Gleiche Strecke erneut senden aktualisiert dieselbe Route (`external_id`). Ausschalten des Schalters entfernt die Berechtigung beim nächsten Verbinden.
