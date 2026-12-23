# Strava verbinden

RideApp lädt deine Indoor-Fahrten nach dem Training automatisch zu Strava hoch.
Die Verbindung gibt es nur in der Desktop-App (`RideApp.exe` bzw. `pnpm desktop`), weil Strava ein geheimes
Client-Secret verlangt, das nie im Browser liegen darf.

## Einmalige Einrichtung (ca. 5 Minuten)

### 1. Eigene Strava-API-Anwendung anlegen
Jede Person nutzt ihre **eigene** API-Anwendung – so liegen keine fremden Schlüssel in der App, und niemand
außer dir hat Zugriff.

1. Bei Strava anmelden und <https://www.strava.com/settings/api> öffnen.
2. Anwendung erstellen:
   - **Anwendungsname:** z. B. `RideApp privat`
   - **Kategorie:** Training
   - **Website:** `http://127.0.0.1`
   - **Autorisierungs-Callback-Domain:** `127.0.0.1`
3. Nach dem Speichern zeigt Strava **Client-ID** (Zahl) und **Client-Secret** (40 Zeichen, „anzeigen“ klicken).

### 2. In RideApp eintragen
1. RideApp starten → Avatar oben rechts (**Profil**) → **Einstellungen** → **Verbindungen** → Strava.
2. Client-ID und Client-Secret eintragen → *Speichern*.
   Das Secret wird im lokalen Dienst verschlüsselt gespeichert (Windows DPAPI, an dein Benutzerkonto gebunden) und nie wieder angezeigt.

### 3. Verbinden
1. *Mit Strava verbinden* → du landest auf strava.com.
2. Anmelden und **„Aktivitäten hochladen“** erlauben. Mehr fragt RideApp nicht an (Scope `activity:write`) –
   RideApp kann deine Aktivitäten, dein Profil oder private Daten nicht lesen.
3. Strava leitet zurück zu RideApp: „Strava ist verbunden.“

## Einstellungen
| Schalter | Standard | Bedeutung |
|---|---|---|
| Nach jedem Training automatisch hochladen | an | Nach „Speichern & analysieren“ wird die Fahrt hochgeladen. Nie: Demo-, Simulator- und importierte Fahrten (Zwift u. a.). |
| Herzfrequenz mitsenden | **aus** | Gesundheitsdaten – erst nach deiner Freigabe. |
| Im Strava-Feed ausblenden | aus | Setzt bei Strava „Im Feed ausblenden“ (`hide_from_home`). |

Die **Sichtbarkeit** (Jeder / Follower / Nur ich) bestimmt Strava über deine Standard-Privatsphäre:
Strava → Einstellungen → Privatsphäre → *Aktivitäten*. Die Upload-Schnittstelle kann sie nicht setzen.

Manuell hochladen oder erneut versuchen: Tagebuch → Fahrt öffnen → *Zu Strava hochladen*.
Ist die Fahrt schon dort, erkennt Strava das Duplikat.

## Was wird gesendet?
Eine TCX-Datei mit **Zeit, Leistung, Trittfrequenz, Geschwindigkeit, Distanz** (Herzfrequenz nur, wenn freigegeben),
dazu Name der Fahrt und eine kurze Beschreibung (Kategorie, NP, Ø-Leistung, IF, TSS). Indoor-Fahrten werden als
*Virtual Ride* / Trainer markiert. **Nicht** gesendet werden: Gewicht, Größe, Alter, FTP, Bio, Avatar, andere Fahrten.

## Trennen und löschen
- **Trennen:** widerruft den Zugriff bei Strava (`/oauth/revoke`) und löscht die Tokens. Client-ID und Secret bleiben für ein späteres Verbinden.
- **Alle Strava-Daten löschen:** widerruft und löscht zusätzlich Client-ID und Secret von diesem Rechner.
- Zusätzlich jederzeit möglich: <https://www.strava.com/settings/apps> → RideApp → *Zugriff widerrufen*.

## Gut zu wissen
- Neue Strava-API-Anwendungen sind auf **einen Athleten** (dich) beschränkt. Freunde legen ihre eigene Anwendung an (siehe Schritt 1).
- Rate-Limits von Strava: Uploads laufen nacheinander; bei Fehlern einfach später erneut hochladen.

## Fehlermeldungen
| Meldung | Ursache / Lösung |
|---|---|
| „Die Anmeldung ist abgelaufen …“ | Zwischen Klick und Rückkehr lagen > 10 min oder RideApp wurde neu gestartet. Erneut verbinden. |
| „Bitte … Aktivitäten hochladen erlauben“ | Bei Strava wurde das Häkchen entfernt. Erneut verbinden und zulassen. |
| „Verbindung fehlgeschlagen“ | Client-ID/Secret prüfen; Callback-Domain muss `127.0.0.1` sein. |
| „Strava nicht erreichbar“ | Keine Internetverbindung – später erneut hochladen. |
