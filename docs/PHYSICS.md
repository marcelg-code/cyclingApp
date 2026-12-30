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

Spielwerte, Upgrade-Tipps und Rad-Duell in der Garage (`core/bikeGarage.ts`) rechnen mit demselben Modell. Die Spielwerte
übertragen CdA, Crr, das Tempo bei 7 %/250 W und die Zeit 0 → 30 km/h linear auf 0–100; die Spanne reicht vom schwersten
Stadtrad mit Stollenreifen bis zum leichtesten Zeitfahr-Setup. Das Duell nutzt `lapTimeEstimate` mit η = 1 wie in der virtuellen Welt.

| Einstellung | wirkt auf | Vorlagen |
|---|---|---|
| Sitzposition | C<sub>d</sub>A | aufrecht 0,42 · Oberlenker 0,32 · Unterlenker 0,285 · Aero 0,255 · Zeitfahren 0,225 m² |
| Laufräder | m<sub>rot</sub>, C<sub>d</sub>A | Hochprofil −0,012 m², schwer +0,01 m² |
| Reifen | C<sub>rr</sub>, C<sub>rr,v</sub> | Rennreifen 0,0032 · Allround 0,0042 · Training 0,0055 · Gravel 0,0065 · MTB 0,0095 |
| Antrieb | η | gepflegt 97,7 % · normal 97 % · verschmutzt 95 % |
| Gewicht | m | – |

Eigene Messwerte (Windkanal, Rolltest) können C<sub>d</sub>A und C<sub>rr</sub> überschreiben.
Luftdichte in der virtuellen Welt aus der Höhe der Strecke (Standardatmosphäre, 20 °C): Meereshöhe 1,20 · 400 m 1,14 ·
1000 m 1,06 · 2000 m 0,94 kg/m³. Draußen (Outdoor-Analyse) aus Temperatur, Höhe, Luftdruck auf Meereshöhe und Luftfeuchte:

- Luftdruck (Standardatmosphäre, ISO 2533): p = p₀ · (1 − 2,25577 · 10⁻⁵ · h)^5,25588
- feuchte Luft: ρ = (p − p<sub>v</sub>) / (R<sub>d</sub> · T) + p<sub>v</sub> / (R<sub>v</sub> · T) mit R<sub>d</sub> = 287,05 und R<sub>v</sub> = 461,5 J/(kg·K),
  Dampfdruck p<sub>v</sub> = φ · 610,78 Pa · 10^(7,5·t / (t + 237,3)) (Tetens-Formel)
- Wind auf Fahrerhöhe: Wetterdaten gelten für 10 m Höhe. Logarithmisches Windprofil u(z) = u₁₀ · ln(z/z₀) / ln(10/z₀) mit
  z₀ ≈ 0,01 m (offenes Gelände) → auf ~1 m etwa 0,7 × u₁₀. Gegenwindanteil = u · cos(Windrichtung − Fahrtrichtung).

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
Reifens (bei ~30 km/h) und Wind-Widerstandskoeffizient **C<sub>w</sub> = C<sub>d</sub>A · ρ** in kg/m – passend zum aktiven Rad
(`trainerSimParams`). Die Definition stammt aus ANT+ FE-C („Frontal Surface Area × Drag Coefficient × Air Density“), FTMS übernimmt
sie mit derselben Einheit; der Trainer rechnet daraus selbst F<sub>L</sub> = ½ · C<sub>w</sub> · v². Der übliche Standardwert 0,51 kg/m
ist genau 0,40 m² × 1,275 kg/m³.

**Korrektur (Dezember 2026, v1.5.0):** Bis v1.4 ging ½ · ρ · C<sub>d</sub>A raus, also nur die Hälfte. Der KICKR hat im
Strecken-Modus deshalb nur den halben Luftwiderstand simuliert, und die Ebene fühlte sich zu leicht an. Jetzt stimmt der Wert:
Oberlenker (0,32 m²) auf Meereshöhe ergibt 0,38 kg/m.

Die Masse des Fahrers kennt der Trainer über FTMS nicht. Er rechnet mit seiner eigenen Annahme (Wahoo-App). Die Geschwindigkeit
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
| **FTMS-Windkoeffizient** (zweite Prüfung, v1.5.0) | Fehler: ½ · ρ · C<sub>d</sub>A gesendet, laut FE-C/FTMS gilt C<sub>d</sub>A · ρ → Trainer simulierte halben Luftwiderstand | C<sub>w</sub> = C<sub>d</sub>A · ρ, Test: 0,40 m² × 1,275 = 0,51 kg/m |
| Takt der Fahrt-Simulation 1 s | Anzeige etwas ruckig | Physik und Anzeige 2× pro Sekunde (0,5 s, je 2 Teilschritte à 0,25 s), Aufzeichnung bleibt 1 Hz; Bahn identisch |
| Luftdruck, Luftfeuchte, Windprofil | korrekt (ISO 2533, Tetens, log. Profil) | Formeln und Annahmen dokumentiert |
| Schräglage tan φ = v² / (g · r) | korrekt (Kräftegleichgewicht, ohne Reifenbreite) | – |
| Kurven-Grenztempo v = √(μ · g · r) | korrekt, μ<sub>eff</sub> 0,45 (Reserve statt Haftgrenze ≈ 0,8) | – |

## Fahrbild (`packages/core/src/worldView.ts`)

Das Fahrbild rechnet nicht selbst, es zeigt das Fahrmodell an. Damit es ruhig bleibt und Steigungen erkennbar sind:

| Thema | Umsetzung |
|---|---|
| Takt | Leistung und virtuelle Position werden 2× pro Sekunde fortgeschrieben (`TICK_MS` = 500 in `useRide`). Gemessen über 4 min Kehrenberg bei 60 Bildern/s: mittlere Tempo-Abweichung der Anzeige 0,014 statt 0,033 m/s, höchstens 0,07 statt 0,18 m/s, nie rückwärts. |
| Zwischen den Werten | `followDistance`: Die Anzeige fährt mit leicht angepasstem Tempo auf die gemessene Distanz zu (Abweichung baut sich mit 1,5/s ab), nie rückwärts; bei > 40 m Abweichung (Streckenwechsel) wird gesetzt. Vorher: lineare Hochrechnung, beim nächsten Wert Sprung vor oder zurück. |
| Straße unter dem Fahrer | `roadAhead`: Lage der Straße wird **vom Fahrer aus** aufsummiert (Start: Mitte, Höhe 0). Die Kamera steht so weit hinter dem Fahrer, dass die Straße genau an seinen Rädern liegt. Vorher begann die Summe an der nächsten 5-m-Grenze und die Kamerahöhe kam von einem Punkt hinter dem Fahrer – in Kurven ruckte die Straße seitlich, an Kuppen lag sie über oder unter dem Fahrer und wirkte je nach Strecke unterschiedlich breit. |
| Steigung sichtbar | `visualSlope(g) = 0,32 · tanh(2,5 · g / 0,32)`: sanfte Steigungen 2,5-fach überhöht, steile weich begrenzt (scheinbar höchstens 32 %). Die Kurve steigt streng monoton – 12 % sieht steiler aus als 8 %, 18 % steiler als 12 %. Die gezeichnete Höhe `visualHeight` ist die Summe dieser Neigungen entlang der **Strecke** (je 5-m-Abschnitt seine echte mittlere Steigung), nicht relativ zum Fahrer. So hat jeder Abschnitt immer dieselbe Neigung, egal wo der Fahrer steht – auch bei importierten GPS-Strecken (Test mit GPX/FIT aus `test-data`). Vorher (`visualRise`) hing die gezeichnete Neigung vom Abstand zum Fahrer ab, 12 % und 18 % sahen fast gleich aus. Das Gelände neben der Straße bleibt bergauf auf Höhe des Fahrers (bis 12 m Böschung), die Straße steigt als Rampe; bergab folgt es ins Tal. Ab 5 % Wiegetritt (voll ab 9 %), Höhenvorschau 2 km (`elevationAhead`). |
| Schräglage | `leanAngle`: tan φ = v² · κ / g mit κ (1/m) über ±10 m gemittelt, höchstens 29°. Vorher fehlte das g – fast jede Kurve lag sofort am Anschlag (25°) und blieb dort, solange die über 50 m geglätteten Kurvenwerte reichten. |
| Echte GPS-Spuren | `despikeProfile`: Median über 50 m gegen Höhensprünge, `trimEdgeArtifacts`: steiler als 20 % in den ersten/letzten 500 m = Barometer schwingt ein (Beispiel: +89 m auf 105 m am Start) → erste plausible Höhe. Kurven: nur Ausreißer > 40° je 10 m begrenzt, Rest auf die Nachbarn verteilt (Kehren behalten ihren Winkel). |

Tests: `worldView.test.ts` (kein Rückwärtslaufen, kein Sprung je Bild bei schwankendem Takt; Stetigkeit über Segmentgrenzen und in
Kehren; Rampe sichtbar; Schräglage einer 90°-Ecke; GPS-Ausreißer).

## Höhe und Steigung in der Aufzeichnung

Jede Sekunde werden Höhe (m) und Steigung (%) der virtuellen Position gespeichert. Daraus entstehen
Höhenmeter (mit 0,5-m-Hysterese gegen Rauschen), steilste Stelle (10-s-Mittel), Kletterzeit (≥ 2 %) und Ø-Steigung beim Klettern –
sichtbar im Fahr-HUD, im Tagebuch, in der Detailansicht, im Vergleich, in der Auswertung und im Profil. Beim Strava-Upload
wird die Höhe als `AltitudeMeters` mitgeschickt.

## Quellen

- Martin, J. C. et al. (1998): Validation of a mathematical model for road cycling power. J. Appl. Biomech. 14, 276–291 – Kräfte, η = 0,977, Lagerreibung (nach Dahn et al.)
- ISO 2533:1975 Standardatmosphäre – Luftdruck über der Höhe
- Tetens, O. (1930), in der Form von Murray, F. W. (1967): On the computation of saturation vapor pressure. J. Appl. Meteor. 6, 203–204 – Dampfdruck
- Wieringa, J. (1993): Representative roughness parameters for homogeneous terrain. Boundary-Layer Meteorol. 63, 323–363 – Rauigkeitslänge z₀
- ANT+ Device Profile Fitness Equipment (FE-C), Track Resistance / Wind Resistance (Garmin/Dynastream) – Definition C<sub>w</sub> = C<sub>d</sub>A · ρ, Standard 0,51 kg/m; Bluetooth SIG Fitness Machine Service 1.0, „Set Indoor Bike Simulation Parameters“ (Auflösung C<sub>rr</sub> 0,0001, C<sub>w</sub> 0,01 kg/m)
- Allen, H. & Coggan, A. (2019): Training and Racing with a Power Meter, 3. Aufl. – NP, IF, TSS, Leistungszonen
- TrainingPeaks Help Center: Fitness (CTL), Artikel 204071884 – CTL heute = CTL gestern + (TSS − CTL gestern) / 42; Friel, J.: Applying the Numbers, Part 3: Training Stress Balance (TrainingPeaks) – Form-Bereiche
