# Kompatible Geräte

RideApp verbindet sich über **Bluetooth LE** im Browser (Edge/Chrome, Web Bluetooth). Unterstützt werden die offenen
Bluetooth-Standards und die verbreiteten Hersteller-Protokolle. Damit laufen fast alle aktuellen smarten Trainer,
Pulsmesser und die Zwift-Controller.

**Verbinden:** Verbindungs-Symbol oben rechts → Rolle wählen (Trainer, Steuerung, Herzfrequenz) → „Suchen“. Bekannte Geräte
verbinden sich danach von selbst. Beim verbundenen Trainer steht das erkannte Protokoll, z. B. „verbunden · FTMS“.

**Grenzen:**
- **ANT+** geht im Browser nicht, nur Bluetooth. Fast alle Geräte seit etwa 2018 können beides.
- Trainer erlauben nur wenige gleichzeitige Verbindungen. Zwift, die Wahoo-App und andere Trainings-Apps (auch auf dem Handy)
  deshalb vorher schließen.

**Mit echter Hardware getestet:** Wahoo KICKR CORE (FTMS), Garmin-Uhr im Modus „Herzfrequenz übertragen“, Zwift Play und Click.
Die übrigen Geräte folgen denselben Standards. Ihre Protokolle sind mit nachgebauten Bluetooth-Geräten getestet
(`packages/devices/src/trainerProtocols.test.ts`, `zwift.test.ts`, `ble.test.ts`). Rückmeldungen zu weiteren Geräten sind willkommen.

## Trainer

Beim Verbinden erkennt RideApp das Protokoll automatisch, in dieser Reihenfolge:

| Protokoll | Steuerung | Geräte (Beispiele) |
|---|---|---|
| **FTMS** (Fitness Machine Service, offener Standard) | ERG (Zielwatt) + Strecken-Modus (Steigung, Crr, Cw) | Wahoo KICKR, KICKR CORE, KICKR SNAP, KICKR MOVE, KICKR BIKE (Firmware ab 2020) · Zwift Hub (One) · Tacx NEO 2T, NEO Bike, Flux 2, Flux S, Flow (aktuelle Firmware) · Elite Suito, Direto, Justo, Avanti, Zumo, Tuo · Saris H3, H4, M2 · JetBlack Volt, Victory · Wattbike Atom · Magene T300/T600 · Van Rysel D500 · ThinkRider · Stages SB20 · Kinetic (Smart Control, aktuelle Firmware) |
| **Tacx FE-C über Bluetooth** | ERG + Strecken-Modus | ältere Tacx NEO, NEO 2, Flux, Vortex Smart, Genius Smart, Bushido Smart |
| **Wahoo-Protokoll** (im Cycling Power Service) | ERG + Strecken-Modus | ältere Wahoo KICKR, KICKR SNAP und KICKR CORE ohne FTMS-Firmware |
| **Cycling Power** (nur Messwerte) | keine – Ziele werden nicht am Trainer eingestellt | Leistungsmesser (Pedale wie Garmin Rally/Favero Assioma, Kurbel, Nabe) und Trainer ohne Steuerung |

**FTMS hat Vorrang.** Bietet ein Trainer mehrere Protokolle an (ein aktueller KICKR z. B. FTMS und das Wahoo-Protokoll),
nimmt RideApp FTMS.

Was je Protokoll gesendet wird:
- **FTMS:** Steuerung anfordern, Start, Zielwatt (0x05), Simulation (0x11: Wind, Steigung, Crr, Cw). Jeder Befehl wartet auf die
  Bestätigung des Trainers.
- **Tacx FE-C:** ANT-Seiten im Bluetooth-Dienst `6E40FEC1-…`: Zielleistung (Seite 0x31, 0,25 W), Luftwiderstand (0x32),
  Steigung und Rollwiderstand (0x33). Gelesen werden Leistung und Trittfrequenz (0x19) sowie Tempo und HF (0x10), jeweils mit
  Prüfsumme.
- **Wahoo:** Entsperren, ERG (0x42), Simulationsmodus (0x43: Gewicht, Crr, Cw), Steigung (0x46). Leistung, Trittfrequenz und
  Tempo kommen aus der Cycling Power Measurement.
- **Cycling Power:** Leistung, Trittfrequenz aus den Kurbelumdrehungen, Tempo aus den Radumdrehungen (Umfang 2,096 m).

Bei FE-C und Wahoo gilt ein Befehl als übernommen, wenn das Schreiben bestätigt ist. Er wird einmal wiederholt, dann kommt ein
verständlicher Hinweis. Bei „nur Leistung“ lehnt die App Zielwatt ab und zeigt „Befehl wird vom Trainer nicht unterstützt“.
Die Fahrt läuft und wird aufgezeichnet.

## Controller (Steuerung)

| Gerät | Unterstützung |
|---|---|
| **Zwift Click** (v1) | + / − als Hoch-/Runterschalten |
| **Zwift Click v2** | wie Zwift Ride (Tasten als Bitmaske, Dienst `0xFC82`) |
| **Zwift Play** | beide Seiten als eigene Controller (zwei Plätze), Seitenerkennung, Steuerkreuz, A/B/Y/Z, analoge Hebel (frei belegbar) |
| **Zwift Ride** (Lenker) | alle Tasten (Schalten links/rechts, Steuerkreuz, A/B/Y/Z, Power-Up, An/Aus) |
| **Tastatur** | ↑ ↓ (Shift = groß), Leertaste, Esc, N, M, L |

Der Watt-Lock lässt sich mit allen Controllern bedienen: Hoch + Runter gemeinsam 3 s halten. Belegung und Befehle:
[CONTROLLER.md](CONTROLLER.md).

## Pulsmesser (Herzfrequenz)

Jedes Gerät mit dem Bluetooth-Standard **Heart Rate Service** (0x180D), zum Beispiel:

- **Garmin-Uhren** (Forerunner, fēnix, Venu, epix, Instinct, vívoactive): auf der Uhr „Herzfrequenz übertragen“ starten
- **Brustgurte:** Garmin HRM-Pro/HRM-Dual/HRM 600, Polar H9/H10, Wahoo TICKR/TICKR X, Coros HRM, Suunto Smart Sensor, Magene H64
- **Armbänder:** Polar Verity Sense/OH1, Scosche Rhythm, Whoop (mit „HF übertragen“), Coros HRM
- **Apple Watch** nur über eine App, die den Puls per Bluetooth sendet (z. B. „HeartCast“, „BlueHeart“). Die Uhr selbst sendet nicht.

Die Herzfrequenz kommt immer vom verbundenen Pulsmesser (Rolle „Herzfrequenz“), nicht vom Trainer.
Gesendet wird die Herzfrequenz nur nach Freigabe (Strava, Community), siehe [SECURITY.md](SECURITY.md).
