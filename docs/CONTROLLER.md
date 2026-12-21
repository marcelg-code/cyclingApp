# Steuerung: Zwift Click, Play, Ride und Tastatur

Tastatur und Zwift-Controller erzeugen **dieselben Befehle** – die Bedeutung hängt vom Fahrmodus ab, wie in Zwift:

| Befehl | Workout (ERG) | Freie Fahrt · ERG | Freie Fahrt · Strecke |
|---|---|---|---|
| **Schwerer** (Click +, rechts schalten, ↑) | Intensität +1 % | Ziel +10 W | virtueller Gang +1 |
| **Leichter** (Click −, links schalten, ↓) | Intensität −1 % | Ziel −10 W | Gang −1 |
| **Viel schwerer/leichter** (Pfeil hoch/runter, Shift+↑/↓) | ±5 % | ±25 W | ±3 Gänge |
| **A** / Leertaste | Start (Bereit) / Pause / Fortsetzen | ← | ← |
| **B** / Esc | Weiterfahren (Pause, Nachfrage) | ← | ← |
| **Z** / N | nächster Block | – | – |
| **Y** / M | – | → Strecken-Modus | → ERG |

**Strecken-Modus** (freie Fahrt): Der Trainer bekommt per FTMS „Indoor Bike Simulation“ die Steigung der virtuellen Strecke
plus den Gang-Versatz (je Gang ±0,6 %, Gang 12 = neutral, 1–24). So fühlt sich der Anstieg schwerer an – wie in Zwift ohne
Smart-Frame. Im Workout bleibt der Trainer immer im ERG-Modus.

Die Belegung jeder Taste lässt sich im Geräte-Fenster ändern („Steuerung“ → „Tastenbelegung“) und wird lokal gespeichert.

## Koppeln
1. Zwift-App schließen (zwei Apps gleichzeitig blockieren den Controller).
2. Oben rechts **Steuerung** → **Zwift Controller suchen** → Controller kurz drücken → im Browser-Dialog auswählen.
3. Zwift Play/Ride: linke und rechte Seite sind eigene Geräte – nacheinander koppeln.
4. „Letzte Taste“ im Geräte-Fenster zeigt, was ankommt. Akku-Stand erscheint im Steuerungsfeld.

Bekannte Controller werden beim Start ohne Dialog wiederverbunden; bei Abbruch versucht RideApp es nach 1, 2, 4, 8, 16 s erneut.

## Technik
Protokoll aus Community-Reverse-Engineering (zwiftplay, BikeControl/SwiftControl, zwift-joypad):
Service `00000001-19CA-4651-86E5-FA29DCDD09D1`, Handshake „RideOn“ auf `…0003`, Meldungen auf `…0002`/`…0004`
(Typ `0x37` Click, `0x07` Play, `0x23` Ride, `0x19` Akku) als Protobuf; Tasten „active low“. Keepalive alle 3 s.
Code: `packages/devices/src/zwift.ts`, Tests mit Rohbytes in `zwift.test.ts`.

**Grenzen:** Unterstützt wird die unverschlüsselte Variante aktueller Firmware. Sehr alte, verschlüsselte Firmware wird nicht
unterstützt – Controller in der Zwift Companion App aktualisieren. Analoge Lenk-/Bremshebel werden nicht ausgewertet.
Ohne Controller: „Simulierter Click“ im Geräte-Fenster zum Ausprobieren.
