# Fahrmodell: wie RideApp die Geschwindigkeit berechnet

Der Trainer misst nur die Leistung *P* an der Kurbel. Wie schnell du in der virtuellen Welt fährst, ergibt sich aus dem
Kräftegleichgewicht am Rad – so wie draußen. Code: `packages/core/src/physics.ts` (`forces`, `stepSpeed`),
`packages/core/src/bike.ts` (Garage), `packages/core/src/virtualRoutes.ts` (`advanceVirtual`).

## Kräfte

| Kraft | Formel | Bemerkung |
|---|---|---|
| Hangabtrieb | F<sub>H</sub> = m · g · sin θ | θ = arctan(Steigung); bergab negativ (treibt an) |
| Rollwiderstand | F<sub>R</sub> = m · g · cos θ · (C<sub>rr</sub> + C<sub>rr,v</sub> · v) | steigt leicht mit dem Tempo (Walkarbeit des Reifens) |
| Lagerreibung | F<sub>B</sub> = (91 + 8,7 · v) · 10⁻³ N | Radnaben, nach Dahn et al. |
| Luftwiderstand | F<sub>L</sub> = ½ · ρ · C<sub>d</sub>A · v² | quadratisch: doppeltes Tempo = vierfacher Widerstand |
| Antrieb | F<sub>A</sub> = η · P / v | η = Wirkungsgrad Kette/Schaltung; beim Anfahren v ≥ 1 m/s und F<sub>A</sub> ≤ ½ · m · g (Traktion) |

## Bewegungsgleichung (mit Trägheit)

(m + m<sub>rot</sub>) · a = F<sub>A</sub> − F<sub>H</sub> − F<sub>R</sub> − F<sub>B</sub> − F<sub>L</sub>

- **m** = Fahrer + Rad + 1,5 kg (Kleidung, Flaschen)
- **m<sub>rot</sub>** = Σ I / r² – die drehenden Laufräder wirken beim Beschleunigen wie zusätzliche Masse
  (≈ Masse von Felge + Reifen + Schlauch: leicht 1,0 kg, Standard 1,5 kg, schwer 2,4 kg). Für Hangabtrieb und Rollwiderstand zählt
  nur die echte Masse m.

Numerische Integration (explizites Euler-Verfahren, Δt = 0,25 s):

v<sub>t+Δt</sub> = v<sub>t</sub> + a · Δt  ·  s<sub>t+Δt</sub> = s<sub>t</sub> + ½ · (v<sub>t</sub> + v<sub>t+Δt</sub>) · Δt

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
Luftdichte in der virtuellen Welt: ρ = 1,2 kg/m³ (Meereshöhe, 20 °C). Draußen (Outdoor-Analyse) aus Temperatur, Höhe und Luftdruck: ρ = p / (R · T).

Das **Rad-Bild** (`packages/core/src/bikeArt.ts`, `bikeLook`) leitet sich aus denselben Einstellungen ab: Laufräder → Felgenhöhe/
Scheibe, Reifen → Reifenbreite, Sitzposition → Oberkörper und Aufleger. Die Rahmenfarbe ist rein optisch und ändert nichts an der Physik.

## Plausibilität (Tests in `packages/core/src/bike.test.ts`)

Fahrer 75 kg, Meereshöhe, windstill:

| Rad | 200 W Ebene | 300 W Ebene | 250 W bei 7 % | 0 → 30 km/h mit 400 W | Ausrollen 35 → 20 km/h |
|---|---|---|---|---|---|
| Rennrad | 33,6 km/h | 39,1 km/h | 13,6 km/h | ~9 s | 178 m |
| Zeitfahrrad | 38,7 km/h | 45,0 km/h | 13,9 km/h | ~9 s | 258 m |
| Mountainbike | 27,8 km/h | 33,1 km/h | 12,0 km/h | ~12 s | 116 m |

## Höhe und Steigung in der Aufzeichnung

Jede Sekunde werden Höhe (m) und Steigung (%) der virtuellen Position gespeichert. Daraus entstehen
Höhenmeter (mit 0,5-m-Hysterese gegen Rauschen), steilste Stelle (10-s-Mittel), Kletterzeit (≥ 2 %) und Ø-Steigung beim Klettern –
sichtbar im Fahr-HUD, im Tagebuch, in der Detailansicht, im Vergleich, in der Auswertung und im Profil. Beim Strava-Upload
wird die Höhe als `AltitudeMeters` mitgeschickt.
