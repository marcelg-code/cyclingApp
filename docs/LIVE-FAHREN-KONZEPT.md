# Konzept: Gemeinsam fahren (Live-Werte verbundener Fahrer)

Status: **Entwurf zur Freigabe** – noch nicht umgesetzt. Offene Fragen stehen am Ende.

## Ziel

Während der eigenen Fahrt sieht man links mittig im Fahrbild, wer von den **verbundenen**
Community-Mitgliedern gerade ebenfalls fährt – mit wenigen, schlanken Werten
(z. B. „Kim · 24,1 km · 31 km/h · seit 0:52"). Kein Multiplayer in der Welt, keine Karte.

## Leitplanken

| Thema | Entscheidung |
|---|---|
| Sichtbarkeit | Nur **gegenseitiges Folgen** = „verbunden". Einseitiges Folgen zeigt nichts live. |
| Freiwilligkeit | Live-Teilen ist **aus**, bis man es in den Einstellungen einschaltet; zusätzlich pro Fahrt abschaltbar (Symbol im Fahrbild). |
| Datensparsamkeit | Standard: Distanz, Tempo (virtuell), Fahrzeit, Fahrmodus (Training/Strecke/Free Ride). **Watt und W/kg nur nach eigenem Häkchen, HF nie live** (Gesundheitsdaten; Regel 8/11). Kein Gewicht, kein GPS, keine Strecke im Detail. |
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

## Offene Fragen an dich

1. Welche Werte standardmäßig? Vorschlag: Distanz, Tempo, Fahrzeit (Watt opt-in, HF nie). Passt das?
2. Soll ein Verbundener auch sehen, **welches Workout/welche Strecke** ich fahre (nur Name)?
3. Soll man aus dem Panel heraus etwas tun können (z. B. 👋 „Daumen hoch", ohne Text)?
4. Reicht eine Aktualisierung alle 15–30 s, oder ist „fast live" (≤ 5 s) wichtig?
   (Kürzer ⇒ mehr Last; dann wäre WebSocket sinnvoller.)
5. Läuft der Community-Server dauerhaft erreichbar (z. B. auf einem kleinen VPS), oder nur lokal?
   Davon hängt ab, ob Live in der Praxis überhaupt Partner findet.
