# Steuerung: Zwift Click, Play, Ride und Tastatur

Tastatur und Zwift-Controller erzeugen **dieselben Befehle** – die Bedeutung hängt vom Fahrmodus ab, wie in Zwift:

| Befehl | Workout (ERG) | Freie Fahrt · ERG | Freie Fahrt · Strecke |
|---|---|---|---|
| **Schwerer** (Click +, Hochschalten rechts, ↑) | Intensität +1 % (bei 200 W = +2 W) | Ziel +10 W | virtueller Gang +1 |
| **Leichter** (Click −, Runterschalten links, ↓) | Intensität −1 % | Ziel −10 W | Gang −1 |
| **Viel schwerer/leichter** (Pfeil hoch/runter links, Shift+↑/↓) | ±5 % | ±25 W | ±3 Gänge |
| **A** / Leertaste | Start (Bereit) / Pause / Fortsetzen; bei sichtbarem Verpflegungs-Hinweis: quittieren | ← | ← |
| **B** / Esc | Weiterfahren (Pause, Nachfrage) | ← | ← |
| **Y** / N – **5 s halten** | nächster Block | – | – |
| **Z** / M | – | → Strecken-Modus | → ERG |

**Strecken-Modus** (freie Fahrt): Der Trainer bekommt per FTMS „Indoor Bike Simulation“ die Steigung der virtuellen Strecke
plus den Gang-Versatz (je Gang ±0,6 %, Gang 12 = neutral, 1–24), dazu Rollwiderstand C<sub>rr</sub> und Luftwiderstandsbeiwert
C<sub>w</sub> = ½·ρ·C<sub>d</sub>A des aktiven Rads aus der Garage. So fühlt sich der Anstieg schwerer an – wie in Zwift ohne
Smart-Frame. Im Workout bleibt der Trainer immer im ERG-Modus.

**Kommt der Widerstand am Trainer an?** Ein Wert gilt erst als übernommen, wenn der Trainer ihn bestätigt.
- Bis dahin steht in der Zielbox „Trainer übernimmt …“.
- Lehnt der Trainer ab oder antwortet nicht, erscheint im Fahrbild ein roter Hinweis mit dem Grund (z. B. „Steuerung nicht erlaubt –
  läuft noch Zwift oder die Wahoo-App?“). Die App sendet dann alle 2 s erneut.
- Hat eine andere App kurz die Steuerung übernommen, fordert die App sie selbst zurück.
- Kein Befehl kann die folgenden blockieren: Jeder wartet höchstens 2 s auf die Antwort und wird einmal wiederholt.

Hilft das nicht: Zwift, die Wahoo-App und andere Trainer-Apps (auch auf dem Handy) schließen, dann den Trainer über das
Verbindungs-Symbol trennen und neu verbinden. Im ERG-Modus regelt der KICKR die Leistung über 2–3 s nach – das ist normal.

**Block überspringen nur mit Halten:** Damit kein Block versehentlich übersprungen wird, muss **Y** (bzw. **N** auf der
Tastatur) **5 Sekunden gehalten** werden. Im Fahrbild füllt sich dabei ein Ring und zählt die Sekunden herunter; wer vorher
loslässt, bricht ab („Abgebrochen – Y 5 s halten …“). Gilt für jede Taste, der „Nächster Block“ zugeordnet ist. Der Knopf
„Block überspringen“ am Bildschirm ist ein bewusster Klick und wirkt sofort.

**Zwift Play = zwei Controller:** Die **linke** Seite schaltet runter (leichter) und hat das Steuerkreuz (Pfeiltasten),
die **rechte** Seite schaltet hoch (schwerer) und hat A, B, Y, Z. Welche Seite meldet, steht in jeder Meldung – die Funktion
stimmt also immer, egal in welchem Platz die Seite verbunden ist. Die analogen Hebel und die Zwift-Tasten sind standardmäßig
ohne Funktion und frei belegbar.

Die Belegung jeder Taste lässt sich im Verbindungsmenü ändern („Steuerung“ → „Tastenbelegung“) und wird lokal gespeichert.

## Koppeln
1. Zwift-App schließen (zwei Apps gleichzeitig blockieren den Controller).
2. Oben rechts das **Verbindungs-Symbol** (neben dem Fahrrad) → **Steuerung**. Die drei Punkte am Symbol zeigen
   Trainer · Steuerung · Herzfrequenz (blau = verbunden, orange = fehlt).
3. **Links verbinden** → linke Play kurz drücken → im Browser-Dialog wählen. Dann **Rechts verbinden** → rechte Play drücken →
   die noch nicht verbundene „Zwift Play“ wählen. Web Bluetooth erlaubt nur ein Gerät pro Dialog; wird dieselbe Seite
   nochmals gewählt, weist RideApp darauf hin. Zwift Click und Ride brauchen nur einen Platz.
4. „Letzte Taste“ zeigt, was ankommt; je Platz stehen Akku und erkannte Seite.

Bekannte Controller werden beim Start ohne Dialog wiederverbunden – beide Seiten jeweils in ihren Platz; bei Abbruch versucht RideApp es nach 1, 2, 4, 8, 16 s erneut. Schaltest du einen Controller erst später ein, verbindet ihn RideApp, sobald er sich meldet (kein Klick nötig). Voraussetzung: „Geräte merken“ im Browser, siehe [INSTALL-WINDOWS.md](INSTALL-WINDOWS.md#3-geräte-koppeln).

## Technik
Protokoll aus Community-Reverse-Engineering (zwiftplay, BikeControl/SwiftControl, zwift-joypad):
Service `00000001-19CA-4651-86E5-FA29DCDD09D1`, Handshake „RideOn“ auf `…0003`, Meldungen auf `…0002`/`…0004`
(Typ `0x37` Click, `0x07` Play, `0x23` Ride, `0x19` Akku) als Protobuf; Tasten „active low“. Keepalive alle 3 s.
Code: `packages/devices/src/zwift.ts`, Tests mit Rohbytes in `zwift.test.ts`. Der Treiber meldet Drücken und Loslassen;
die Halte-Logik liegt im Befehls-Bus (`app/src/controls/commands.ts`, `HOLD_MS`) und gilt damit für alle Eingabequellen.

**Grenzen:** Unterstützt wird die unverschlüsselte Variante aktueller Firmware. Sehr alte, verschlüsselte Firmware wird nicht
unterstützt – Controller in der Zwift Companion App aktualisieren. Analoge Hebel der Play werden als Taste erkannt (ab 40 % Ausschlag),
nicht stufenlos. Ohne Controller: „Simulierte Zwift Play + Click“ im Verbindungsmenü zum Ausprobieren.
