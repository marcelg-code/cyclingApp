# Konzept: Gemeinsam fahren (Live-Werte verbundener Fahrer)

Status: **umgesetzt** (v0.4). Die offenen Fragen sind am Ende entschieden. Bedienung und API: `docs/COMMUNITY.md`.

## Ziel

Während der eigenen Fahrt sieht man links mittig im Fahrbild, wer von den **verbundenen**
Community-Mitgliedern gerade ebenfalls fährt – mit wenigen, schlanken Werten
(z. B. „Kim · 24,1 km · 31 km/h · seit 0:52"). Kein Multiplayer in der Welt, keine Karte.

## Leitplanken

| Thema | Entscheidung |
|---|---|
| Sichtbarkeit | Nur **gegenseitiges Folgen** = „verbunden". Einseitiges Folgen zeigt nichts live. |
| Freiwilligkeit | Live-Teilen ist **aus**, bis man es in den Einstellungen einschaltet; zusätzlich pro Fahrt abschaltbar (Symbol im Fahrbild). |
| Datensparsamkeit | Standard: Distanz, Tempo (virtuell), Fahrzeit, Fahrmodus (Training/Strecke/Free Ride). **Watt nur nach eigenem Häkchen (kein W/kg – daraus ließe sich das Gewicht berechnen), HF nie live** (Gesundheitsdaten; Regel 8/11). Kein Gewicht, kein GPS, keine Strecke im Detail. |
| Flüchtig | Live-Daten liegen beim Server **nur im Arbeitsspeicher**, nie in `data.json`, verfallen nach 60 s ohne Update. Kein Verlauf, keine Logs mit Werten. |
| Demo/Simulator | Fahrten mit Simulator oder Demo-Profil senden **nichts**. |
| Sicherheitsweg | App → lokaler Dienst (Session-Token, Origin-Prüfung) → Server (Mitglieds-Token, HTTPS). Die Seite spricht weiterhin nur mit `'self'`; CSP bleibt unverändert. |

## Datenfluss und Performance („viel schreiben, wenig lesen")

```
App (1 Hz RiderState) ──► lokaler Dienst ──(alle 15 s, ein kleiner POST)──► Server (RAM-Map)
App ◄── lokaler Dienst ◄──(alle 30 s, ein GET, nur wenn Fahrbild offen)── Server
```

- **Schreiben**: alle 15 s ein Paket von ~120 Byte: `{ seq, km, kmh, sec, mode, w? }`.
  Werte gerundet (0,1 km, 1 km/h, 10 s, 5 W) – reicht für die Anzeige, verrät wenig.
  Bei Pause wird nur ein „pausiert"-Flag gesendet; bei Fahrtende ein `DELETE`.
- **Lesen**: ein `GET /live` liefert nur die Einträge der eigenen *verbundenen* Mitglieder
  (Server filtert, nicht der Client). Antwort typ. < 1 KB. Kein Long-Polling.
- **Warum kein WebSocket (jetzt)**: Der Server hat bewusst keine Laufzeit-Abhängigkeiten;
  bei 15/30-s-Takt ist HTTP-Polling einfacher, robuster hinter Proxys und gut genug.
  Für echtes Multiplayer (Regel 7, später) wäre ein WebSocket-Raum der nächste Schritt –
  die Datenform (`RiderState`-Ausschnitt) bleibt dieselbe.
- **Last**: 50 aktive Fahrer ⇒ ~3,3 Schreib- und ~1,7 Lese-Anfragen/s, alles O(1)/O(Verbundene)
  im Speicher. Rate-Limit je Mitglied: max. 1 Schreiben / 10 s, 1 Lesen / 20 s.
- **In der App**: Live-Abgleich läuft außerhalb des 1-Hz-Render-Pfads (eigener Timer,
  `AbortController`, keine Re-Renders der Welt). Fehler führen nur zu „offline", nie zu Ruckeln.

## Bausteine

1. **Server** (`server/`):
   - `connected(m)` = Schnittmenge aus „ich folge" und „folgt mir".
   - `PUT /api/live` (Mitglieds-Token, Schema-Prüfung, Rate-Limit), `DELETE /api/live`,
     `GET /api/live` (nur Verbundene, nur nicht abgelaufene).
   - Mitgliederliste bekommt `connected: true` als Kennzeichen (auch außerhalb des Live-Modus nützlich).
2. **Lokaler Dienst** (`desktop/community.ts`): drei durchgereichte Routen mit Token/Origin-Prüfung
   und Tests in `packages/desktop/test`; prüft serverseitig nochmals das Freigabe-Häkchen.
3. **core**: `liveSnapshot(rider, opts)` – reine Funktion, rundet und filtert nach Freigaben
   (Unit-Tests: keine HF, kein Gewicht, Watt nur mit Häkchen).
4. **App**: Hook `useLiveFriends(active)` + Panel links mittig im Fahrbild
   (max. 5 Einträge, sortiert nach Fahrzeit; „+3 weitere"). Einstellungen im Profil:
   „Live mit Verbundenen teilen" und „Leistung live zeigen".

## Hinterfragt (Challenge)

- *Ist Live-Teilen nötig, wenn es den Feed gibt?* Der Feed zeigt Vergangenes; Live erzeugt den
  „Kollege fährt gerade auch"-Moment und motiviert zum Mitfahren – das ist der eigentliche Nutzen.
  Deshalb genügen wenige Werte; Ranglisten o. Ä. bewusst nicht.
- *Gegenseitig statt einseitig*: verhindert, dass jemand still „mitliest". Kostet etwas Reichweite,
  passt aber zu einer Kollegen-Community.
- *Watt als Standard?* Nein – Leistung ist für manche sensibel (Vergleichsdruck). Opt-in.
- *Tempo ist virtuell* (Physik), also zwischen Fahrern nur bedingt vergleichbar; trotzdem
  verständlicher als Watt. Distanz/Zeit sind die neutralsten Werte.
- *Risiko „Anwesenheit verrät Alltag"* (wer fährt wann): gemildert durch Opt-in, gegenseitige
  Verbindung, Abschalten pro Fahrt und keine Speicherung.

## Entscheidungen

1. **Werte**: Distanz, Tempo, Fahrzeit, Modus und Pause. Watt nur mit Häkchen „Leistung live zeigen“ (auf 5 W gerundet). HF nie.
2. **Workout/Strecke**: ja, nur der Name (max. 60 Zeichen) – gibt Anlass zum Mitfahren und verrät wenig.
3. **Reaktion**: 👋 Zuwinken ohne Text. Je Paar höchstens einmal pro Minute, nur unter Verbundenen, die beide gerade fahren;
   wird einmal ausgeliefert und nicht gespeichert.
4. **Takt**: Schreiben alle 15 s, Lesen alle 20 s. Zwischen den Abrufen schreibt die App die Distanz aus dem Tempo fort
   (max. 30 s) – wirkt live, ohne WebSocket und ohne zusätzliche Last.
5. **Server**: Für den Alltag dauerhaft betreiben (kleiner VPS hinter Caddy/HTTPS, siehe `docs/COMMUNITY.md`). Live-Daten
   brauchen keine Datenbank und keinen Speicherplatz; fällt der Server aus, zeigt das Panel „offline“, die Fahrt läuft normal weiter.

Zusätzlich: **Wer selbst nicht teilt, sieht niemanden** (Gegenseitigkeit) – der Dienst fragt dann gar nicht erst beim Server an.
Ausschalten des Häkchens und Fahrtende nehmen die eigenen Werte sofort vom Server.

## Erweiterung v1.9: Strecke, Minikarte, Mitfahren

- **Strecke**: übertragen wird nur die ID einer **eingebauten** Strecke (`isBuiltInRoute`, Server-Regex). Eigene GPS-Strecken
  erscheinen nur als „Eigene Strecke“ – ohne ID, Name oder Koordinaten (`liveSnapshot`, Test in `core/live.test.ts`).
- **Vorschau vor der Fahrt** (Peek): Wer Live eingeschaltet hat, aber noch nicht fährt, sieht Verbundene mit Name, Strecke, Modus
  und Pause – **ohne** km, Tempo, Zeit, Watt und ohne Winken. Die Werte gibt es weiterhin nur bei Gegenseitigkeit. Der Server liefert diese Vorschau nur auf ausdrücklichen
  Wunsch (`GET /v1/live?peek=1`, ab 1.9); ältere Apps bekommen vor der eigenen Fahrt wie bisher eine leere Liste.
- **Minikarte**: `ridersOnRoute` + `livePosM` (fortgeschriebene km modulo Streckenlänge) setzen Verbundene auf derselben Strecke als
  Punkte; Name beim Überfahren mit der Maus, Klick (Karte oder Liste) markiert dauerhaft.
- **Mitfahren**: nur vor dem Start und nur auf eingebaute Strecken; wechselt die eigene Strecke, nichts wird gesendet.

## Umsetzung

| Teil | Datei |
|---|---|
| Schnappschuss, Rundung, Fortschreiben | `packages/core/src/live.ts` (+ Tests) |
| Server: RAM-Tafel, Verbunden, Routen | `server/src/live.ts`, `server/src/app.ts` (`/v1/live`, `/v1/live/wave/:publicId`), Tests `server/test/live.test.ts` |
| Lokaler Dienst: Freigaben, Filter | `packages/desktop/src/community.ts` (`filterLive`), `server.ts` (`/api/community/live*`), Tests `packages/desktop/test/live.test.ts` |
| App: Takt, Panel, Einstellungen | `community/useLiveRide.ts`, `community/LivePanel.tsx`, `profile/CommunitySection.tsx`, Tests `test/liveRide.test.tsx` |
