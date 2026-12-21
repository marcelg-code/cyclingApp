# Wahoo ELEMNT BOLT verbinden

Outdoor-Fahrten vom BOLT (und anderen Wahoo-Geräten) landen automatisch im Tagebuch – mit Höhenmetern, Zonen, Bestwerten.
Hast du keinen Leistungsmesser, schätzt RideApp die Leistung aus dem Physikmodell (markiert als „geschätzt“, siehe [OUTDOOR.md](OUTDOOR.md)).

Nur in der Desktop-App (`RideApp.exe`) – die Zugangsdaten bleiben verschlüsselt auf deinem Rechner.

## Einrichtung (einmalig)
1. Auf <https://developers.wahooligan.com> anmelden und eine App anlegen:
   - **Confidential?** → **No** (öffentlicher Client mit PKCE – es gibt kein Secret, das gestohlen werden könnte)
   - **Redirect URI** → `http://127.0.0.1:5178/wahoo/callback`
   - **Scopes** → `user_read`, `workouts_read`, `offline_data` (nur Lesen)
2. RideApp → Profil → Einstellungen → Verbindungen → Wahoo: **Client-ID** eintragen.
3. **Mit Wahoo verbinden** → bei Wahoo anmelden und zustimmen.

Neue Wahoo-Apps starten im „Sandbox“-Modus (begrenzte Anfragen). Für dich allein reicht das.

## Nutzung
- **Fahrten abholen** importiert die neuesten 30 Workouts, die eine FIT-Datei haben. Schon importierte werden übersprungen.
- **Automatisch beim Start** (Schalter): holt nur Workouts, die neuer als der letzte Import sind.
- **Liste anzeigen**: Workouts mit Status „Im Tagebuch“ / „Importieren“.
- **Trennen** entzieht RideApp den Zugriff bei Wahoo (`DELETE /v1/permissions`) und löscht die Tokens.

Ohne Verbindung geht es auch: FIT-Datei vom BOLT (USB oder ELEMNT-App → Teilen) unter **Outdoor** öffnen → „Ins Tagebuch übernehmen“.

## Sicherheit
OAuth 2 mit PKCE (S256) und Einmal-State · nur Lese-Scopes · Tokens mit DPAPI verschlüsselt · API nur `https://api.wahooligan.com`,
FIT-Downloads nur von `https://*.wahooligan.com` (ohne Token, max. 30 MB, Format wird geprüft) · keine Weiterleitungen.
Tests: `packages/desktop/test/wahoo.test.ts`.
