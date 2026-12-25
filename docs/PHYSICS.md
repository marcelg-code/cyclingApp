# Fahrmodell: wie RideApp die Geschwindigkeit berechnet

Der Trainer misst nur die Leistung *P* – der KICKR Core an der Kassette, also schon hinter Kette und Schaltung. Wie schnell du in der virtuellen Welt fährst, ergibt sich aus dem
Kräftegleichgewicht am Rad – so wie draußen. Code: `packages/core/src/physics.ts` (`forces`, `stepSpeed`),
`packages/core/src/bike.ts` (Garage), `packages/core/src/virtualRoutes.ts` (`advanceVirtual`).

## Kräfte

| Kraft | Formel | Bemerkung |
|---|---|---|
| Hangabtrieb | F<sub>H</sub> = m · g · sin θ | θ = arctan(Steigung); bergab negativ (treibt an) |
| Rollwiderstand | F<sub>R</sub> = m · g · cos θ · (C<sub>rr</sub> + C<sub>rr,v</sub> · v) | steigt leicht mit dem Tempo (Walkarbeit des Reifens) |
| Lagerreibung | F<sub>B</sub> = (91 + 8,7 · v) · 10⁻³ N | Radnaben, nach Dahn et al. |
| Luftwiderstand | F<sub>L</sub> = ½ · ρ · C<sub>d</sub>A · v² | quadratisch: doppeltes Tempo = vierfacher Widerstand |
| Antrieb | F<sub>A</sub> = η · P / v | η = Wirkungsgrad Kette/Schaltung – nur draußen (Kurbelleistung); mit Trainerleistung η = 1. Beim Anfahren v ≥ 1 m/s und F<sub>A</sub> ≤ ½ · m · g (Traktion) |

## Bewegungsgleichung (mit Trägheit)

(m + m<sub>rot</sub>) · a = F<sub>A</sub> − F<sub>H</sub> − F<sub>R</sub> − F<sub>B</sub> − F<sub>L</sub>

- **m** = Fahrer + Rad + 1,5 kg (Kleidung, Flaschen)
- **m<sub>rot</sub>** = Σ I / r² – die drehenden Laufräder wirken beim Beschleunigen wie zusätzliche Masse
  (≈ Masse von Felge + Reifen + Schlauch: leicht 1,0 kg, Standard 1,5 kg, schwer 2,4 kg). Für Hangabtrieb und Rollwiderstand zählt
  nur die echte Masse m.

Numerische Integration (Heun-Verfahren, 2. Ordnung, Δt = 0,25 s):

a₁ = a(v<sub>t</sub>) · a₂ = a(v<sub>t</sub> + a₁ · Δt) · v<sub>t+Δt</sub> = v<sub>t</sub> + ½ · (a₁ + a₂) · Δt · s<sub>t+Δt</sub> = s<sub>t</sub> + ½ · (v<sub>t</sub> + v<sub>t+Δt</sub>) · Δt

Die Steigung θ wird an der aktuellen Position s der virtuellen Strecke abgelesen. Damit gilt:
- Nach einem Antritt dauert es, bis das Tempo steht (Trägheit).
- Hörst du auf zu treten, rollst du mit Schwung weiter und wirst durch Luft- und Rollwiderstand langsamer; bergab wirst du schneller.
- Kein Rückwärtsrollen: Steht das Rad am Berg, bleibt es stehen.

## Parameter aus der Garage

| Einstellung | wirkt auf | Vorlagen |
|---|---|---|
| Sitzposition | C<sub>d</sub>A | aufrecht 0,42 · Oberlenker 0,32 · Unterlenker 0,285 · Aero 0,255 · Zeitfahren 0,225 m² |
| Laufräder | m<sub>rot</sub>, C<sub>d</sub>A | Hochprofil −0,012 m², schwer +0,01 m² |
| Reifen | C<sub>rr</sub>, C<sub>rr,v</sub> | Rennreifen 0,0032 · Allround 0,0042 · Training 0,0055 · Gravel 0,0065 · MTB 0,0095 |
| Antrieb | η | gepflegt 97,7 % · normal 97 % · verschmutzt 95 % |
| Gewicht | m | – |

Eigene Messwerte (Windkanal, Rolltest) können C<sub>d</sub>A und C<sub>rr</sub> überschreiben.
Luftdichte in der virtuellen Welt aus der Höhe der Strecke (Standardatmosphäre, 20 °C): Meereshöhe 1,20 · 400 m 1,14 ·
1000 m 1,06 · 2000 m 0,94 kg/m³. Draußen (Outdoor-Analyse) aus Temperatur, Höhe und Luftdruck: ρ = p / (R · T).

Das **Rad-Bild** (`packages/core/src/bikeArt.ts`, `bikeLook`) leitet sich aus denselben Einstellungen ab: Laufräder → Felgenhöhe/
Scheibe, Reifen → Reifenbreite, Sitzposition → Oberkörper und Aufleger. Die Rahmenfarbe ist rein optisch und ändert nichts an der Physik.

## Plausibilität (Tests in `packages/core/src/bike.test.ts`)

Fahrer 75 kg, Meereshöhe, windstill:

| Rad | 200 W Ebene | 300 W Ebene | 250 W bei 7 % | 0 → 30 km/h mit 400 W | Ausrollen 35 → 20 km/h |
|---|---|---|---|---|---|
| Rennrad | 33,6 km/h | 39,1 km/h | 13,6 km/h | ~9 s | 178 m |
| Zeitfahrrad | 38,7 km/h | 45,0 km/h | 13,9 km/h | ~9 s | 258 m |
| Mountainbike | 27,8 km/h | 33,1 km/h | 12,0 km/h | ~12 s | 116 m |

## Strecken-Modus: was der Trainer bekommt

FTMS „Indoor Bike Simulation“ mit Steigung (Strecke + Gang-Versatz 0,6 %/Gang), Wind 0, Rollwiderstand C<sub>rr</sub> des
Reifens (bei ~30 km/h) und C<sub>w</sub> = ½ · ρ · C<sub>d</sub>A in kg/m – passend zum aktiven Rad (`trainerSimParams`). Früher
gingen feste Werte raus (C<sub>rr</sub> 0,004, C<sub>w</sub> 0,51 kg/m, wie bei vielen Apps üblich). Nach der FTMS-Einheit kg/m
entspricht 0,51 einer C<sub>d</sub>A von ≈ 0,85 m², das ist doppelt so viel wie bei aufrechter Haltung. In der Ebene war der
Widerstand also zu hoch. Mit dem echten KICKR gegenprüfen: Fühlt sich die Ebene im Strecken-Modus zu leicht an, sind 1–2 Gänge
schwerer der Ausgleich. Die Masse des Fahrers kennt der Trainer über FTMS nicht, er rechnet mit seiner eigenen Annahme (Wahoo-App). Die Geschwindigkeit
in der Welt rechnet RideApp selbst, aus der gemessenen Leistung.

## Prüfung Dezember 2026 (`packages/core/src/physicsModel.test.ts`)

| Prüfpunkt | Ergebnis | Maßnahme |
|---|---|---|
| Kräfte: Hang sin θ, Roll cos θ, Luft mit Relativwind v·\|v\|, Lager nach Dahn | korrekt (Martin et al. 1998) | – |
| Leistungsbilanz im Gleichgewicht (P = Σ F · v / η) | geschlossen, < 1 W | Test |
| **Kettenverlust doppelt**: Trainer misst hinter der Kette, App zog η noch einmal ab | Fehler: −0,8 bis −1,7 % Tempo | η = 1 für Trainerleistung (`wheelPowerSetup`) |
| **Integration** (Euler, Δt 0,25 s) | bis 0,9 km/h Abweichung beim Anfahren | Heun-Verfahren: max. 0,1 km/h |
| **Luftdichte** fest 1,2 kg/m³ | auf 400–2000 m 5–22 % zu viel Luftwiderstand | ρ aus der Höhe der Strecke |
| **FTMS-Simulation** mit festen 0,004 / 0,51 kg/m | Ebene am Trainer zu schwer | Werte vom Rad |
| FTMS-Werte außerhalb des Bereichs (uint8/sint16) | konnte überlaufen | begrenzt, NaN-sicher |
| Grenzfälle: Stillstand am Berg, −0,2 % ohne Treten, NaN-/negative Leistung, Tempo > 108 km/h | stabil | Tests |
| Ausrollen bei −6 % ohne Treten | 50–65 km/h (Oberlenker) | Test |
| Virtuelle Gänge als Steigungs-Versatz | bewusst vereinfacht: ±0,6 %/Gang ≈ ±40 W bei 30 km/h | dokumentiert |

## Fahrbild (`packages/core/src/worldView.ts`)

Das Fahrbild rechnet nicht selbst, es zeigt das Fahrmodell an. Damit es ruhig bleibt und Steigungen erkennbar sind:

| Thema | Umsetzung |
|---|---|
| Messwerte kommen nur 1× pro Sekunde | `followDistance`: Die Anzeige fährt mit leicht angepasstem Tempo auf die gemessene Distanz zu (Abweichung baut sich mit 1,5/s ab), nie rückwärts; bei > 40 m Abweichung (Streckenwechsel) wird gesetzt. Vorher: lineare Hochrechnung, beim nächsten Wert Sprung vor oder zurück. |
| Straße unter dem Fahrer | `roadAhead`: Lage der Straße wird **vom Fahrer aus** aufsummiert (Start: Mitte, Höhe 0). Die Kamera steht so weit hinter dem Fahrer, dass die Straße genau an seinen Rädern liegt. Vorher begann die Summe an der nächsten 5-m-Grenze und die Kamerahöhe kam von einem Punkt hinter dem Fahrer – in Kurven ruckte die Straße seitlich, an Kuppen lag sie über oder unter dem Fahrer und wirkte je nach Strecke unterschiedlich breit. |
| Steigung sichtbar | `visualRise`: Höhenunterschiede 2,5-fach überhöht, weich begrenzt auf scheinbar 22 %. Das Gelände neben der Straße bleibt bergauf auf Höhe des Fahrers (bis 12 m Böschung), die Straße steigt als Rampe; bergab folgt es ins Tal. Ab 5 % Wiegetritt (voll ab 9 %), Höhenvorschau 2 km (`elevationAhead`). |
| Schräglage | `leanAngle`: tan φ = v² · κ / g mit κ (1/m) über ±10 m gemittelt, höchstens 29°. Vorher fehlte das g – fast jede Kurve lag sofort am Anschlag (25°) und blieb dort, solange die über 50 m geglätteten Kurvenwerte reichten. |
| Echte GPS-Spuren | `despikeProfile`: Median über 50 m gegen Höhensprünge, `trimEdgeArtifacts`: steiler als 20 % in den ersten/letzten 500 m = Barometer schwingt ein (Beispiel: +89 m auf 105 m am Start) → erste plausible Höhe. Kurven: nur Ausreißer > 40° je 10 m begrenzt, Rest auf die Nachbarn verteilt (Kehren behalten ihren Winkel). |

Tests: `worldView.test.ts` (kein Rückwärtslaufen, kein Sprung je Bild bei schwankendem Takt; Stetigkeit über Segmentgrenzen und in
Kehren; Rampe sichtbar; Schräglage einer 90°-Ecke; GPS-Ausreißer).

## Höhe und Steigung in der Aufzeichnung

Jede Sekunde werden Höhe (m) und Steigung (%) der virtuellen Position gespeichert. Daraus entstehen
Höhenmeter (mit 0,5-m-Hysterese gegen Rauschen), steilste Stelle (10-s-Mittel), Kletterzeit (≥ 2 %) und Ø-Steigung beim Klettern –
sichtbar im Fahr-HUD, im Tagebuch, in der Detailansicht, im Vergleich, in der Auswertung und im Profil. Beim Strava-Upload
wird die Höhe als `AltitudeMeters` mitgeschickt.
