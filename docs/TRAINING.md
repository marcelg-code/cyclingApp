# Trainings, Pläne, Baukasten und Welten

Alles unter **Trainings** in vier Bereichen: **Workouts · Pläne · Strecken · Baukasten**.
Alle Ziele sind in **% FTP** angegeben. Steigt deine FTP (Profil oder FTP-Test), steigen alle Watt-Ziele automatisch mit, auch in Plänen und eigenen Workouts.

## Workouts: 149 Trainings

![Workout-Karte](images/workout-card.jpg)

- **Vorschau:** Klick auf eine Karte öffnet Profil, Kennzahlen (Dauer, TSS, IF, Ø/Spitze in Watt zu deiner FTP, Arbeit), Zeit je Zone,
  den Ablauf Block für Block und die Verpflegung – mit *Fahren* und *Anpassen*.
- **Erholung in jedem Zeitrahmen:** 16 sehr lockere Einheiten von 15 min bis 2 h (Z1, teils mit Kadenz-Elementen).
- 41 Grundtrainings, **100 Trainings auf Basis der Trainingswissenschaft** und 8 zusätzliche Erholungseinheiten. Jedes zeigt unter 📚 eine kurze Einordnung, zum Beispiel:
  - **30/15-Intervalle** nach Rønnestad et al. (2020): 3 × 13 × 30 s hart / 15 s locker
  - **30/30** nach Billat (2001), **4 × 4 min** nach Helgerud et al. (2007), **4 × 8 min** nach Seiler et al. (2013)
  - **Intervalle mit hartem Start** nach Bossi et al. (2020): erst kurz über VO2max, dann halten
  - **Tabata 20/10** (Tabata et al. 1996), **Sprint-Intervalle 4–6 × 30 s** (Burgomaster & Gibala 2005)
  - **Ermüdungsresistenz** („Durability“, Maunder et al. 2021): harte Blöcke erst nach langer Vorbelastung
  - **Kraftausdauer** mit niedriger Trittfrequenz (Rønnestad et al. 2015)
  - **Polarisierte** bzw. pyramidale Grundlage (Seiler 2010; Stöggl & Sperlich 2014)
- Die Angaben sind Kurzverweise zur Einordnung, keine wörtlichen Studienprotokolle.
- Neue Kategorien: **Ermüdungsresistenz** 🔋 und **Rennsimulation** 🏁 (Kriterium, Zeitfahren, Straßenrennen, Gruppenausfahrt, Bergrennen, Ausreißer).
- Weitere Tests: 5-min-Test (MAP), Critical-Power-Test (3 + 12 min), Sprinttest, FTP-Bestätigung.
- **Anpassen** öffnet ein eingebautes Training als Vorlage im Baukasten.
- **Filter kombinierbar**: eine Zeile für die **Dauer** (unter 30 min … über 90 min, ⭐ Meine) und eine für die **Art** (Grundlage, VO2max, Schwelle …), dazu Anstrengung (Chilis) und Suche. Die Zahl an jedem Knopf zeigt, wie viele Trainings mit der jeweils anderen Auswahl übrig bleiben; „Filter zurücksetzen“ hebt alles auf.
- **Weitere Filter** (aufklappbar, mit Zähler der aktiven Gruppen): *Passt heute* (★/✓/!/✕), *Wirkung* (Grundlage, Schwelle, VO2max …), *TSS* (unter 40 / 40–60 / 60–90 / 90–120 / über 120), *Intensität (IF)*, *Spitze (% FTP)*, *Erholt in* (Stunden bis zur Erholung) und *Herkunft* (Bibliothek, Studien 📚, Baukasten, Datei, Plan). Innerhalb einer Gruppe gilt „oder“, zwischen den Gruppen „und“; jede Gruppe hat ein ⓘ zur Erklärung.
- **Sortieren nach** Dauer, TSS, IF, Chilis, Spitze, Energie (kJ bei 100 % FTP), Erholung, Passung oder Name – auf- oder absteigend (Pfeil daneben). „Passend zu meiner Form“ sortiert automatisch nach Passung.
- Logik in `core/workoutQuery.ts` (`queryWorkouts`, `matchesExtra`, `sortWorkouts`, Tests in `workoutQuery.test.ts`).

### Chilis: wie anstrengend ist ein Training?
Die Chilis (1–5) messen, wie viel du geben musst, nicht wie lange es dauert. Zwei Teile (`core/catalog.ts` `strainScore`):

- **Verbrauchte Kapazität** × 6: je Minute die Zeit geteilt durch die Zeit, die man diese Leistung höchstens schafft (z. B. 65 % FTP: 9 h,
  100 %: rund 1 h, 120 %: 21 min, jeweils mit Pausen gesammelt). 1 = alles gegeben.
- **Härte** × 9: Normalized Power der härtesten 20 min über 55 % FTP.

Unter 1,5 = 🌶, unter 3,5 = 🌶🌶, unter 5,5 = 🌶🌶🌶, unter 8 = 🌶🌶🌶🌶, sonst 🌶🌶🌶🌶🌶. Bis 1.15 zählte vor allem der TSS; damit wurde jede lange Grundlagenfahrt „schwer“.
Jetzt bleiben auch 3 h Grundlage leichter als 2 × 20 min an der Schwelle.

### Welches Training passt heute?

Jede Karte trägt ein Etikett, ob das Training zu deiner **heutigen Form** passt: ★ *Ideal heute* (die heutige Empfehlung),
✓ *Passt heute*, ! *Mit Vorsicht*, ✕ *Heute eher nicht* – mit dem Grund als Tooltip. Oben steht deine Form mit Einordnung und
die empfohlene Trainingsart; **„Passend zu meiner Form“** blendet alles aus, was heute nicht passt, und sortiert die besten nach vorn.
In der Vorschau erklärt **„Für dich heute“**:

- **Wirkung**: was das Training im Körper bewirkt (z. B. Grundlage: Mitochondrien, Kapillaren, Fettstoffwechsel; VO2max: Herz und Sauerstoffaufnahme)
- **Hilfreich für**: wozu es dir nützt (lange Ausdauer, FTP, kurze Anstiege, Sprints …)
- **Auswirkung auf deine Form**: Form morgen mit und ohne Training, Zuwachs an Fitness und Ermüdung, und wie viele Ruhetage es dauert,
  bis die Form wieder auf dem heutigen Stand ist (höchstens bis „frisch“, +5)

![Für dich heute](images/training-advice.jpg)

Die Regeln sind nachvollziehbar und dieselben wie bei der Empfehlung auf Home (`core/trainingAdvice.ts`):

| Lage | Passt | Mit Vorsicht | Heute eher nicht |
|---|---|---|---|
| Heute und gestern zusammen > 100 TSS oder Form < −30 (hohes Risiko) | Erholung | Grundlage (kurz, sehr locker) | alles ab Sweet Spot |
| Form < −20 oder harte Einheit heute oder gestern | Erholung, Grundlage | Sweet Spot | Schwelle, VO2max, anaerob, Test |
| Schon zwei intensive Einheiten (ab Tempo) in 7 Tagen; sieht der Plan mehr vor, gilt der Plan | Erholung, Grundlage | alles ab Sweet Spot | – |
| Pause > 10 Tage oder noch keine Fahrt | Erholung, Grundlage, Sweet Spot | Schwelle, VO2max, anaerob, Test | – |
| Sehr frisch (> +25) | alles außer Erholung | Erholung (zu wenig Reiz) | – |
| Frisch (+5 … +25) | alles, FTP-Test ideal | Erholung (kaum nötig) | – |
| Neutral/produktiv (−20 … +5) | alles | FTP-Test bei Form < −10 | – |

Gerechnet wird in Kalendertagen. **Hart** heißt: Schwelle, VO2max, anaerob, Test, IF ab 0,9 oder ein Gefühl von 9–10.
Zusätzlich: Drückt ein Training die Form morgen unter −30, steht es auf *Mit Vorsicht* („morgen locker einplanen“).
Die Rechnung für morgen ist dieselbe wie bei Fitness & Form: Fitness + TSS/42, Ermüdung + TSS/7, Form morgen = Fitness − Ermüdung.
Die Empfehlung auf Home richtet sich nach deiner üblichen Fahrtdauer oder nach **„Zeit heute“**, und wer wenig trainiert, bekommt keine sehr harten Einheiten.
Der Schwerpunkt eines Trainings kommt aus seiner Kategorie, bei eigenen und importierten Trainings aus dem Zonenprofil.

**Beim Fahren** verschiebt Schalten (Zwift-Controller, ↑/↓) die Intensität des ganzen Workouts um ±1 % (Shift bzw. großer Schritt:
±5 %, Bereich 50–150 %); die Zielwatt folgen sofort, der Trainer bestätigt sie im ERG-Modus. Einen Block überspringen: Y (Zwift Controller) bzw. N 5 s halten – ein Ring mit Countdown in der Mitte zeigt die verbleibenden Sekunden.

## Pläne: 35 Vorlagen, Plan-Finder, wöchentliche Anpassung

| Plan-Finder | Aktiver Plan |
|---|---|
| ![Plan-Finder](images/plan-setup.jpg) | ![Aktiver Plan](images/plan-active.jpg) |

### Plan-Finder
Du beantwortest wenige Fragen, die Vorschläge ändern sich sofort mit:

| Frage | Wirkung |
|---|---|
| Ziel (10 zur Wahl) | bestimmt, welche Pläne infrage kommen |
| Trainingstage (Mo–So antippen) | Einheiten liegen genau auf diesen Tagen; harte Tage möglichst nicht nebeneinander, die lange Fahrt am Wochenende |
| Stunden pro Woche | ruhige Einheiten werden länger oder kürzer, die lange Fahrt wächst über den Plan |
| Längste Einheit werktags/am Wochenende | kein Training ist länger als angegeben |
| Level | erkannt aus W/kg und Fitness, änderbar |
| Termin (optional) | der Plan endet mit ein bis zwei Wochen Zuspitzung vor diesem Tag; am Vortag kurze Vorbelastung |
| Trainingsstil, Dauer | bevorzugt lockere, ausgewogene oder intervallreiche Pläne bzw. die Wochenzahl |
| Zusätzlicher Schwerpunkt | ersetzt die unwichtigste passende Einheit, z. B. durch Berg oder Sprint |

Die **Übereinstimmung** ist eine einfache Punktzahl: Ziel 40, Level 15, Umfang 15, Trainingstage 10, Dauer bzw. Termin 10, Stil 10.
Unter dem Plan steht, was passt (✓) und worauf du achten solltest (⚠), etwa wenn der Start deutlich über deinem bisherigen Pensum liegt.

### Alle Pläne

![Alle Pläne](images/plan-library.jpg)

Level: E = Einsteiger, F = Fortgeschritten, A = Ambitioniert.

| Ziel | Plan | Inhalt | Wochen | h/Woche | Level | Grundlage |
|---|---|---|---|---|---|---|
| 💚 Fit & gesund | **Fit & gesund** | 2–3 überschaubare Einheiten pro Woche für Herz, Kreislauf und Alltag | 6–12 | 2–5 | E F | 150–300 min moderate oder 75–150 min intensive Bewegung pro Woche (WHO-Leitlinie 2020) |
| 💚 Fit & gesund | **Wenig Zeit, viel Wirkung** | Drei bis vier kurze Einheiten unter einer Stunde, dafür mit klarem Reiz | 6–8 | 2–4,5 | E F A | Kurze intensive Intervalle erzielen ähnliche Anpassungen wie deutlich mehr moderater Umfang (Gibala et al. 2006) |
| 💚 Fit & gesund | **Stark ab 50** | Zwei Aufbauwochen, dann Entlastung: Intensität bleibt, die Erholung bekommt mehr Platz | 6–12 | 3–8 | E F A | Regelmäßige Intensität bremst den Rückgang der Ausdauerleistung im Alter (Reaburn & Dascombe 2008); längere Erholung ist eine Praxisempfehlung |
| 🫁 Grundlage | **Grundlage aufbauen** | Viel ruhige Ausdauer, etwas Tempo – das Fundament für jede Saison | 6–12 | 4–12 | E F A | Pyramidale Verteilung mit hohem Z2-Anteil (Stöggl & Sperlich 2014) |
| 🫁 Grundlage | **Sweet-Spot-Basis** | Aerobe Basis mit wenig Zeit: Sweet Spot statt vieler ruhiger Stunden | 6–12 | 3,5–8 | E F A | Praxismodell: hoher Reiz je Stunde bei tragbarer Ermüdung. Direkte Vergleichsstudien zu mehr Z2-Umfang sind rar |
| 🫁 Grundlage | **Winter auf der Rolle** | Drei Phasen von Trittfrequenz und Grundlage bis zur Schwelle – abwechslungsreich, ohne Monsterfahrten | 10–16 | 3,5–9 | E F A | Pyramidaler Aufbau: erst Umfang, dann Intensität (Stöggl & Sperlich 2015) |
| 🫁 Grundlage | **Viel Zone 2 – nach Pogačar** | Mehrere ruhige Zone-2-Tage und eine Einheit mit 20-min-Blöcken | 6–12 | 5–16 | E F A | Pogačar fährt gern bis zu fünf Stunden in Zone 2; UAE-Trainer warnen, dass Amateure sein Pensum nicht kopieren sollten ([Quelle](https://cyclingweekly.com/fitness/11-ways-to-train-more-like-tadej-pogacar)) |
| 🫁 Grundlage | **Jahr für Jahr mehr – nach Pinot** | Geduldiger Aufbau: Der Umfang wächst langsam, die Intensität kommt dosiert dazu | 12–16 | 4–12 | E F A | Über sechs Jahre stiegen Umfang (+79 %) und Leistung gemeinsam, am deutlichsten von 5 min bis 4 h (Pinot & Grappe 2015). Das Wochenmuster ist abgeleitet ([Quelle](https://doi.org/10.1080/02640414.2014.969296)) |
| 📈 FTP steigern | **FTP steigern** | Sweet Spot und Schwelle im 3:1-Rhythmus, am Ende ein FTP-Test | 6–12 | 4–10 | E F A | Schwellen- und Sweet-Spot-Intervalle verschieben die Laktatschwelle (Laursen & Jenkins 2002) |
| 📈 FTP steigern | **Pyramidal, dann polarisiert** | Erste Hälfte Umfang und Schwelle, zweite Hälfte locker oder sehr hart | 8–16 | 6–14 | F A | Diese Reihenfolge brachte bei gut trainierten Läufern über 16 Wochen die größten Zuwächse (Filipas et al. 2022) |
| 📈 FTP steigern | **Schwelle verlängern** | Nicht höher, sondern länger: von 3 × 12 auf 40 min am Stück nahe FTP | 4–8 | 5–10 | F A | Die Zeit bis zur Erschöpfung an der Schwelle ist trainierbar und unterscheidet Fahrer mit gleicher FTP (Coyle et al. 1988) |
| 📈 FTP steigern | **Plateau durchbrechen** | Steht die FTP? Erst den Deckel anheben (VO2max), dann die Schwelle nachziehen | 7–11 | 5–11 | F A | Die VO2max begrenzt, wie hoch die Schwelle steigen kann (Joyner & Coyle 2008) |
| 🫀 VO2max | **Polarisiert 80/20** | Locker oder richtig hart – kaum Mittelbereich. Bewährt bei gut trainierten Fahrern | 6–12 | 5–14 | F A | ~80 % locker, ~20 % hart (Seiler 2010; Stöggl & Sperlich 2014). Vorteil für die VO2max vor allem unter 12 Wochen (Oliveira et al. 2024) |
| 🫀 VO2max | **VO2max-Block** | Eine Woche mit vielen harten Intervallen, danach je eine Intervall-Einheit pro Woche | 4–8 | 5–10 | F A | Blockperiodisierung: 5 HIT-Einheiten in einer Woche (Rønnestad et al. 2014) |
| 🫀 VO2max | **30/15-Intervalle** | Zweimal pro Woche 30 s hart, 15 s locker – viel Zeit nahe der VO2max | 4–8 | 4,5–10 | F A | 30/15 s brachten mehr als aufwandsgleiche 5-min-Intervalle (Rønnestad et al. 2015; Elite 2020) |
| 🫀 VO2max | **4 × 8 Minuten** | Lange, sehr harte Intervalle bei ~105–108 % FTP, dazwischen konsequent locker | 5–9 | 5–12 | F A | 4 × 8 min war 4 × 4 min und 4 × 16 min überlegen, bei Freizeitfahrern über 7 Wochen (Seiler et al. 2013) |
| ⛰ Berge | **Berge & Gran Fondo** | Kraftausdauer am Berg, Sweet Spot und lange Ausfahrten mit hartem Finale | 8–12 | 5–12 | F A | Ermüdungsresistenz entscheidet lange Rennen (Maunder et al. 2021) |
| ⛰ Berge | **Alpenpass bezwingen** | Für den ersten großen Anstieg: gleichmäßig fahren, 60–90 min Dauerdruck aushalten | 6–10 | 3–8 | E F | Lange Anstiege liegen knapp unter der Schwelle – genau dort setzt der Plan an (Spezifität) |
| ⛰ Berge | **Schwelle am Berg – nach Wiggins 2012** | Erst ruhige Basis, dann lange Anstiege an der Schwelle, zuletzt schwere Bergtage | 8–16 | 6–14 | F A | Winter mit viel lockerem Umfang, im Frühjahr bis zu 3 × 25 min an der Schwelle bergauf, danach lange Bergtage ([Quelle](https://www.cyclingweekly.com/fitness/training/bradley-wigginss-tour-de-france-training-40924)) |
| 🛣 Lange Strecken | **Meine ersten 100 km** | Die lange Fahrt wächst Schritt für Schritt, dazu zwei kurze Einheiten unter der Woche | 8–12 | 3–7 | E F | Spezifität und Progression: lange Dauer trainiert man mit langer Dauer; Zuspitzung nach Bosquet et al. (2007) |
| 🛣 Lange Strecken | **Radmarathon 150–250 km** | Grundlage, Kraftausdauer und späte Belastung, dann zwei Wochen zuspitzen | 10–16 | 6–14 | F A | Ermüdungsresistenz (Maunder et al. 2021) und Zuspitzung mit 41–60 % weniger Umfang (Bosquet et al. 2007) |
| 🛣 Lange Strecken | **Etappenfahrt & Transalp** | Zwei fordernde Tage am Stück am Wochenende – so wie später auf der Tour | 8–12 | 7–15 | F A | Spezifität: aufeinanderfolgende Belastungstage schulen Verpflegung und Erholung zwischen den Etappen |
| 🛣 Lange Strecken | **Ultra & Bikepacking** | Lange ruhige Fahrten, stabile Sitzposition, ein Tempo-Reiz pro Woche | 10–16 | 7–18 | F A | Hoher Anteil lockeren Umfangs; Leistungserhalt nach Stunden als eigene Fähigkeit (Maunder et al. 2021) |
| 🛣 Lange Strecken | **Stark im Finale** | Intervalle erst nach langer Vorbelastung: Leistung halten, wenn andere einbrechen | 6–10 | 7–14 | F A | Der Leistungsabfall nach 2–3 h unterscheidet Fahrer mit gleicher frischer Leistung (Maunder et al. 2021) |
| 🛣 Lange Strecken | **Umfang in Blöcken – nach van Vleuten** | Wiederkehrende Umfangsblöcke mit langen Bergfahrten, dazwischen deutlich entlasten | 6–15 | 7–18 | F A | Belegt sind sehr lange Fahrten im Trainingslager und ein Höhenblock alle fünf bis sechs Wochen. Hier als Umfangsblock ohne Höhe ([Quelle](https://nos.nl/artikel/2293276-mentale-hardheid-en-herhaalde-hoogtestages-maken-van-vleuten-superieur-op-de-fiets)) |
| 🛣 Lange Strecken | **Grand-Tour-Muster (Giro-Fallstudie)** | Sehr viel locker, wenig Schwelle, noch weniger VO2max – pyramidal bis zum Höhepunkt | 12–16 | 8–18 | F A | 22 Wochen vor dem Giro: 84–91 % locker, 7–11 % mittel, 2–6 % hart bei 15–20 h pro Woche (Gallo et al. 2022) ([Quelle](https://pmc.ncbi.nlm.nih.gov/articles/PMC9796663)) |
| 🏁 Rennen | **Straßenrennen** | Von der Grundlage zur Rennhärte: Schwelle, VO2max, Rennsimulation, Zuspitzung | 8–16 | 6–14 | F A | Klassische Periodisierung mit Zuspitzung (Mujika & Padilla 2003; Bosquet et al. 2007) |
| 🏁 Rennen | **Kriterium & Cyclocross** | Ständige Antritte: anaerobe Kapazität, 30/15 und Rennsimulation | 6–10 | 4,5–10 | F A | Kurze Rennen bestehen aus wiederholten Spitzen; Sprint-Intervalle verbessern Kapazität und Erholung dazwischen (Burgomaster et al. 2005) |
| 🏁 Rennen | **Letzter Schliff vor dem Event** | Du bist schon fit? Ein letzter Reiz, dann frisch an den Start | 3–4 | 3–10 | E F A | Umfang 41–60 % senken, Intensität halten – bis etwa zwei Wochen vor dem Start (Bosquet et al. 2007) |
| 🏁 Rennen | **Intervall-Blöcke – nach van der Poel** | Einstieg mit einem harten Intervall-Block, danach Antritte, Rennsimulation und lange Fahrten | 4–8 | 7–15 | A | Berichtet sind drei Intervall-Tage in Folge, eingebettet in 4–6 h lange Fahrten. Nur mit guter Grundlage sinnvoll ([Quelle](https://velo.outsideonline.com/road/road-training/how-mathieu-van-der-poel-came-back-from-season-ending-injuries-to-win-the-tour-of-flanders/)) |
| ⏱ Zeitfahren & Triathlon | **Zeitfahren 20–40 km** | Lange Schwellenblöcke und Rennsimulation in Zeitfahrposition | 6–10 | 5–11 | F A | 40-km-Zeitfahrleistung hängt eng mit der Leistung an der Laktatschwelle zusammen (Coyle et al. 1991) |
| ⏱ Zeitfahren & Triathlon | **Triathlon-Radsplit** | Zwei bis vier Radeinheiten für Mittel- und Langdistanz, damit Platz für Laufen und Schwimmen bleibt | 8–16 | 3–8 | E F A | Spezifität: gleichmäßiger Druck im Bereich 70–85 % FTP, so wie im Wettkampf |
| ⚡ Sprint | **Sprint & Antritt** | Maximale Antritte mit voller Pause, dazu Kraft im Tritt und genug Grundlage | 4–8 | 3,5–9 | E F A | Kurze maximale Sprints verbessern Spitzenleistung und Sprint-Ausdauer (Burgomaster et al. 2005) |
| 🌱 Wiedereinstieg & Formerhalt | **Wiedereinstieg** | Nach Pause oder Krankheit: sanft zurück, ohne Überlastung | 4–6 | 2–6 | E F A | Schrittweise steigern statt springen: abrupte Belastungssprünge vermeiden (Gabbett 2016) |
| 🌱 Wiedereinstieg & Formerhalt | **Form halten** | Urlaub, Stress, Saisonpause: mit zwei bis drei Einheiten kaum etwas verlieren | 4–8 | 1,5–5 | E F A | Weniger Umfang ist verkraftbar, solange die Intensität bleibt (Hickson et al. 1985; Rønnestad et al. 2014) |

Ein Teil der Quellen untersucht Läufer oder kleine Gruppen; wo eine direkte Studie fehlt, steht das beim Plan.

**Von Profis inspiriert** heißt: Öffentlich bekannte Prinzipien sind auf Hobby-Umfänge übertragen. Es sind keine Originalpläne und sie sind
nicht mit den Personen abgestimmt. Die Quelle steht bei jedem Plan.

### Level
- **Einsteiger**: unter 2,5 W/kg oder CTL unter 20.
- **Ambitioniert**: ab 3,6 W/kg und CTL ab 50.
- Sonst **Fortgeschritten**.

**Aufbau**
- Mesozyklus **3:1**: drei Aufbauwochen, dann eine Entlastungswoche. Einsteiger trainieren im Rhythmus **2:1**.
- Jede Aufbauwoche wird eine Stufe anspruchsvoller, zum Beispiel Sweet Spot 3 × 10 → 4 × 8 → 2 × 15 → 3 × 15 min.
- Harte Tage liegen nicht direkt hintereinander.
- Am Ende steht je nach Plan ein FTP-Test (mit Vorbelastung am Vortag) oder eine **Zuspitzung**: etwa halber Umfang, kurze intensive Reize bleiben.
- Manche Pläne haben **Phasen** (z. B. Grundlage → Aufbau → Rennhärte), jede mit eigenem Wochenmuster.

**Anpassung nach jeder abgeschlossenen Woche** (nachvollziehbare Regeln, keine Blackbox):

| Beobachtung | Folge |
|---|---|
| weniger als die Hälfte der Einheiten gefahren | die nächsten Wochen werden eine Stufe leichter |
| stark ermüdet (Form/TSB unter −30) | die nächste Woche wird zur Entlastungswoche |
| Intervalle im Schnitt unter 90 % der geplanten Intensität | die nächsten Wochen werden eine Stufe leichter |
| zwei oder mehr Einheiten fühlten sich deutlich härter an als für die Art üblich (mindestens 2 Punkte) | die nächsten Wochen werden eine Stufe leichter |
| eine solche Einheit oder Intervalle mit 90–94 % | die Stufe bleibt |
| alles gefahren, Form ok und Intervalle im Ziel (mindestens 95 % der geplanten Intensität) | die nächsten Wochen werden eine Stufe anspruchsvoller |
| FTP gestiegen | Hinweis; die Watt steigen ohnehin automatisch mit |

- Eine Einheit gilt als **erledigt**, wenn das geplante Training am Tag selbst, am Folgetag (nachgeholt) oder am Vortag (vorgezogen) zu mindestens 80 % gefahren wurde (Dauer oder TSS). Abgebrochene Einheiten zählen für die Woche mit ihrem Anteil. Jede Fahrt zählt nur einmal.
- Sie gilt als **ersetzt**, wenn am selben Tag stattdessen eine andere Fahrt mit mindestens 60 % der geplanten Belastung stattfand.
- Eine Aufbauwoche wächst höchstens um 20 % gegenüber der bisher härtesten.
- Trainingstage, Zeitlimits und Termin gelten auch nach einer Anpassung weiter.
- Vergangene Wochen bleiben unverändert. Jede Anpassung steht mit Begründung unter „Anpassungen“.
- Auf **Home** steht die nächste Plan-Einheit anstelle der Tagesempfehlung; ein Klick auf das Training (bzw. „Aufbau ›“) öffnet die Vorschau mit Profil, Blöcken in % FTP und Watt sowie Verpflegung.

### Verschieben und pausieren

![Plan pausieren](images/plan-pause.jpg)

- **Verschieben**: auf Home „Auf morgen verschieben“, im Plan über die Tagesauswahl an jeder kommenden Einheit. Nur innerhalb der Woche; liegt am
  Zieltag schon eine Einheit, tauschen beide. Bei zwei harten Tagen hintereinander erscheint eine Warnung.
- **Pausieren**: Grund (krank, Urlaub, keine Zeit) und auf Wunsch der letzte Pausentag. Einheiten in der Pause gelten nicht als verpasst.

| Pause | Folge |
|---|---|
| kürzer als eine Kalenderwoche | der Plan läuft danach normal weiter |
| mindestens eine Woche ausgefallen | der Plan rückt nach hinten; bei Plänen auf einen Termin bleibt der Termin, die Einheiten entfallen |
| krank ab 4 Tagen, sonst ab 10 Tagen | Wiedereinstieg mit einer Entlastungswoche |
| ab 14 bzw. 28 Tagen | danach eine bzw. zwei Stufen leichter |

Bei „krank“ gibt Home keine Trainingsempfehlung. Der Grund der Pause bleibt auf dem Rechner, das Handy zeigt nur „Pause“.

### Ein Ziel statt drei
Solange ein Plan läuft, kommen **Wochenziel** und **Wochen-Challenges** aus dem Plan: alle Einheiten der Woche, 95 % der geplanten Minuten und die
längste Einheit (in Entlastungswochen stattdessen: wirklich locker fahren). Dein eigenes Wochenziel ruht so lange, in einer Pausenwoche gibt es keines.
Ohne Plan richten sich die Challenges nach deinen letzten vier Wochen, jede vierte Woche ist leichter.
**Tropfen**: Arbeit, Zeit und TSS zählen wie bisher. Statt des früheren Bonus für harte Minuten gibt es 1.500 Tropfen für jede wie geplant
gefahrene Plan-Einheit, für eine lockere genauso viel wie für eine harte. Ältere Fahrten behalten ihre Tropfen.

### Nächste Einheit: Home, Handy, Kalender
- **Home** zeigt die nächste offene Einheit, die Planwoche Mo–So und was danach kommt. Am Ruhetag vor einer Einheit gibt es „Schon heute fahren“, außer du kommst gerade von einem harten Tag und die nächste Einheit ist wieder hart.
- **Nachholen** schlägt RideApp nur für gestern vor, nur an einem freien Tag und nie so, dass zwei harte Tage aufeinander folgen.
- **Am Handy** steht dieselbe Karte ganz oben auf Home. Voraussetzung: „Fahrt-Details und Statistik am Handy“ ist eingeschaltet.
  Übertragen werden die laufende Woche und die vier danach. Das Handy rechnet selbst, was heute dran ist, auch wenn RideApp am Rechner ein paar Tage aus war.
  Tage seit dem letzten Abgleich zeigt es mit **?** statt „verpasst“.
- **Erinnern** lädt eine Kalenderdatei (.ics) mit Uhrzeit und Vorlauf. Die Erinnerung kommt dann vom Kalender des Geräts. Ändert sich der Plan,
  die Datei neu laden: Die Termine haben feste Kennungen, viele Kalender aktualisieren sie dann. Entfallene Termine löschst du selbst.

![Nächste Einheit auf Home](images/home-plan.jpg)

Umsetzung: `packages/core/src/planAgenda.ts` (Anzeige und Kalender, für Rechner und Handy gleich), `planDigest.ts` (Auszug); `packages/core/src/planTemplates.ts` (Datenbank), `planFinder.ts` (Suche), `plans.ts` (Aufbau und Anpassung) – rein, mit Unit-Tests. Der Plan liegt im Profil und ist damit Teil der Sicherung.

## Baukasten: eigene Workouts per Drag & Drop

![Baukasten](images/builder.jpg)

- **Bausteine** aus der Palette in den Ablauf **ziehen**, zum Beispiel Einfahren, Grundlage, Sweet Spot, Schwelle, VO2max, Sprint, Rampe,
  Intervalle oder 30/15. Ein Klick hängt den Baustein ans Ende.
- **Umsortieren** per Ziehen am Griff ⠿ oder mit ↑ ↓. Mit ⧉ duplizieren, mit ✕ entfernen.
- Jeder Abschnitt hat Dauer, Ziel in **% FTP** und optional eine Zielkadenz. Daneben steht der Watt-Wert für deine FTP.
- Bei Intervallen stellst du Wiederholungen sowie Belastung und Erholung ein.
- **Watt-Vorschau bei FTP**: zeigt, wie das Workout bei einer anderen FTP aussähe (nur Anzeige).
- Oben siehst du Profil, Dauer, TSS, IF, NP und Chilis live.
- **Speichern** legt das Workout unter Workouts → ⭐ Meine ab. **Speichern & fahren** startet es direkt.
- Grenzen: höchstens 60 Bausteine, 6 h und 200 eigene Workouts. Beim Laden und Einspielen wird jedes Workout geprüft
  (`core/customWorkout.ts`): nur bekannte Felder, Werte begrenzt, keine tiefe Verschachtelung.

### Eigene Trainings mit Verbundenen teilen
- An jedem eigenen Training steht der Haken **„👥 Mit Verbundenen teilen“**. Geteilt werden nur Name, Beschreibung, Kollektion und der
  Ablauf in % FTP – keine Watt, keine Fahrten, kein Profil. Sichtbar ist es nur für **gegenseitig verbundene** Mitglieder der Community.
- Trainings der Verbundenen stehen in der Liste mit „👥 von Anna“ (Knopf **„👥 Von Verbundenen“** bzw. Filter Herkunft). Man kann sie
  fahren oder per **Anpassen** als eigene Kopie in den Baukasten übernehmen; bearbeiten und löschen kann nur der Autor.
- Haken weg = auf dem Server zurückgenommen. Höchstens 30 geteilte Trainings je Mitglied (`core/customWorkout.ts` `shareableWorkouts`,
  `communityWorkouts`; Server prüft jeden Schritt wie die App).

## Nach dem Training

![Zusammenfassung nach der Fahrt](images/ride-summary.jpg)

- **Zusammenfassung als Fenster** direkt nach dem Speichern. Oben steht ein Kopf in der Farbe der Trainingsart: Ring mit dem Anteil im
  Zielkorridor, Status („Training geschafft ✓“, „FTP-Test ausgewertet“ …) und groß Zeit, km, TSS und kJ. Darunter folgen:
  - **Highlights**: neue Bestwerte gesammelt in einer Plakette mit Wert und Steigerung je Zeitfenster, dazu die besten Werte seit 90 Tagen,
    die meiste Belastung bzw. längste Fahrt seit 30 Tagen und „präzise gefahren“.
  - **Verlauf** als Fläche, deren Farbe der Leistungszone folgt. Das Ziel ist eine weiße Linie, die FTP eine gestrichelte. Mit der Maus
    zeigt er Zeit, Watt und Ziel.
  - **Karten**: Leistung (Ø, NP, IF, Max, HF, Kadenz, Tempo), Zeit in Zonen als Balken, **Plan gegen Ist** (Belastungen und Rest, je Ø
    Leistung gegen Ø Ziel auf einer Skala) und **Form morgen** (TSB auf der Form-Skala, heute früh als Kreis, Fitness-Zuwachs).
  - **Bilanz** unten: Tropfen, Level-Balken, Challenges und der Sprung zur ausführlichen Analyse im Tagebuch.

  Logik: `core/rideReview.ts`, Fenster: `app/diary/RideSummaryDialog.tsx`.
- **Gefühl (RPE):** „Wie hat es sich angefühlt?“ von 1 (sehr leicht) bis 10 (alles gegeben), auf Wunsch mit Notiz. Ab 9 zählt die Fahrt als harter Tag,
  und der Plan wird leichter, wenn sich Einheiten deutlich härter anfühlen als gedacht. Die Angabe bleibt auf dem Rechner.
- **Art der Fahrt** (`core/classify.ts`): Ein Training mit benannter Art, zu mindestens 80 % wie geplant gefahren (Intensität 90–110 %), behält diese Art. Rennen,
  Berge, eigene Trainings, Importe und freie Fahrten zählen so, wie sie gefahren wurden – nach **einer** Regel: Zeit je Intensität zusammenzählen (auch in
  Stücken, Leistung über 30 s geglättet) und von hart nach locker die erste Stufe mit genug Zeit nehmen.

  | Art | ab | mindestens | Anteil der Fahrt |
  |---|---|---|---|
  | VO2max | 106 % FTP | 8 min | 12 % |
  | Schwelle | 95 % | 10 min | 15 % |
  | Sweet Spot | 86 % | 12 min | 20 % |
  | Tempo | 76 % | 18 min | 30 % |

  Darunter: IF unter 0,60 = Erholung, sehr wechselhaft (VI ab 1,2) = Gemischt, sonst Grundlage. Kurze Intervalle werden eigens gesucht: kurze Pausen =
  VO2max (30/15, 40/20), lange Pausen = Anaerob/Sprint. FTP-Test ist nur ein als Test gefahrener Test. Geschätzte Outdoor-Leistung zählt nie als VO2max oder
  Sprint. Geprüft an der Bibliothek ohne Kenntnis des Plans: 92 % richtig.
  Im Fahrt-Detail lässt sich die Art **von Hand ändern** („Automatisch bestimmen“ setzt sie zurück). Importe und Outdoor-Fahrten, die noch mit dem Startwert
  200 W gespeichert wurden, rechnet die App einmalig mit deiner FTP zum Fahrtdatum neu (IF, TSS, Zonen; Tropfen bleiben).
- **Puls-Auswertung** (`core/heart.ts`): **Entkopplung** = Abfall von Watt je Herzschlag von der ersten zur zweiten Hälfte, ohne 10 min Einfahren, nur bei gleichmäßigen
  Fahrten ab 40 min (unter 5 % stabil, ab 10 % deutlich). **Tagesform** = Watt je Herzschlag gegen mindestens drei ähnliche Fahrten der letzten
  sechs Wochen. **Herzfrequenzreserve** nach Karvonen, sobald der Ruhepuls im Profil steht.
- **Leistung in Ermüdung** (`core/fatigue.ts`): beste 1, 5 und 20 min, die erst nach 1.000, 1.500, 2.000 oder 2.500 kJ beginnen.
- **Vergleich** (`core/rideCourse.ts`, `core/rideCompare.ts`): findet Fahrten mit gleichem **Intensitätsverlauf**, unabhängig von Name, FTP und Herkunft. Der Verlauf
  ist % FTP alle 5 s (Zielwerte, sonst Leistung, über 15 s gemittelt), Versatz bis 90 s wird ausgeglichen. **Gleich** = mindestens 90 % Überlappung, mittlere
  Abweichung ≤ 6 Prozentpunkte, in den Belastungen ab 76 % ≤ 7 (zwei Pläne: ≤ 5), Korrelation ≥ 0,88 (bei gleichmäßigen Fahrten zählt nur das Niveau).
  **Ähnlich** = Abweichung ≤ 13. Je Block Leistung, Puls und Trittfrequenz, dazu Watt je Herzschlag und eine Einordnung; nur Blöcke, die alle Fahrten
  enthalten. Ohne Belastungen ab 76 % (Grundlage) werden die vier Viertel verglichen. Höchstens 8 Fahrten.
- **FTP-Hinweis** auf Home (`core/ftpHint.ts`), höchstens einer: FTP noch nie bestimmt → Test; die letzten 6 Wochen belegen ≥ 3 % mehr (95 % der besten 20 min oder beste Stunde) →
  übernehmen; drei der letzten fünf harten Trainings unter 95 % gefahren → vermutlich zu hoch; Wert älter als 8 Wochen und seitdem trainiert → Test fällig.
- **FTP nach einem FTP-Test:** Nach Rampentest (75 % der besten Minute), 20-min-Test (95 %) oder 2 × 8 min (90 % vom Mittel beider Blöcke)
  zeigt das Fenster die neue FTP mit Unterschied zur bisherigen und **„FTP übernehmen“**. Übernommen gilt sie ab heute (neuer Eintrag im
  FTP-Verlauf, Zonen und Trainings passen sich an); die Testfahrt selbst behält ihre FTP. Unplausible Werte (±50 %, zu kurz gefahren)
  und Simulator-Fahrten bekommen keinen Vorschlag.
- **Frei weiterfahren:** Ist das Workout geschafft, bietet das Fahrbild neben „Speichern & analysieren“ **„🚴 Frei weiterfahren“**
  (auch Leertaste/A am Controller). Es bleibt dieselbe Fahrt; ab dann gilt die freie Fahrt (Strecke mit Gängen, Watt-Lock per Modus-Taste),
  Ende wie gewohnt per Pause oder automatisch.

## Trainings aus TrainingPeaks, intervals.icu, Zwift & Co.

Trainings aus anderen Apps kannst du auf zwei Wegen fahren.

### 1. Datei importieren (ZWO, MRC, ERG)

![Importiertes Training in der Vorschau](images/workout-import.jpg)

Trainings → Workouts → **📄 Datei importieren**. Mehrere Dateien auf einmal gehen auch. Die Dateien bleiben auf dem Rechner, nichts wird gesendet.

| Format | Woher | Umrechnung |
|---|---|---|
| **ZWO** | TrainingPeaks (Download im Workout), intervals.icu, Zwift, What's on Zwift | Leistung ist schon ein Anteil der FTP (0,9 = 90 %). Einfahren, Ausfahren, Rampen, Intervalle (Wiederholungen) und Kadenz werden übernommen. „Frei fahren“ wird mit 60 % FTP gefahren, „Maximal“ mit 150 %. |
| **MRC** | TrainingPeaks, TrainerRoad, Golden Cheetah | Minuten und % FTP: Punkte werden zu Rampen und gleichmäßigen Abschnitten, wiederkehrende Blöcke zu Wiederholungen. |
| **ERG** | wie MRC, aber in Watt | Watt geteilt durch die FTP aus der Datei, ohne Angabe durch deine FTP. Das Ergebnis ist wieder in % FTP. |

Das importierte Training landet unter **⭐ Meine** und öffnet sich in der Vorschau. Dieselbe Datei zweimal ergibt kein Duplikat.
Es gelten dieselben Grenzen wie im Baukasten (60 Abschnitte, 6 h, bis 300 % FTP). Code: `core/workoutFile.ts`.

### 2. Geplante Einheit des Tages (intervals.icu, auch aus TrainingPeaks)

| ![Geplant auf Home](images/home-planned.jpg) | ![Aufbau der geplanten Einheit](images/planned-preview.jpg) |
|---|---|

Ist **intervals.icu** verbunden (Profil → Einstellungen → Verbindungen), zeigt Home über der Empfehlung die Karte
**„📅 Geplant · intervals.icu / TrainingPeaks“**. Sie enthält die Einheit von heute, sonst die nächste in den kommenden 7 Tagen, mit Dauer,
TSS und der Notiz des Trainers. **Aufbau ›** zeigt den Ablauf in Watt für deine FTP.
**▶ Geplante Einheit fahren** übernimmt sie als eigenes Workout und startet den Fahrmodus. Hat eine Einheit keine Intervall-Schritte, bietet die
Karte freies Fahren an.

**Warum über intervals.icu?** TrainingPeaks hat eine offizielle Schnittstelle nur für Partnerfirmen, nicht für den persönlichen
Gebrauch. Ein Zugriff über Anmelde-Cookies wäre gegen die Nutzungsbedingungen und gegen unsere Sicherheitsregeln. Der Weg:

1. In intervals.icu unter Settings → Connections **TrainingPeaks** verbinden. Dann landen deine geplanten TrainingPeaks-Einheiten im
   intervals.icu-Kalender. Für den Abgleich geplanter Einheiten verlangt TrainingPeaks je nach Konto Premium.
2. In RideApp intervals.icu mit dem API-Schlüssel verbinden. Diese Verbindung nutzt auch der Fahrten-Import.

Sicherheit: Der lokale Dienst fragt nur `GET /api/v1/athlete/0/events` (Kategorie WORKOUT, höchstens 14 Tage) bei intervals.icu ab, nur
über HTTPS und ohne Umleitungen. Der Schlüssel bleibt verschlüsselt im Dienst. Weitergegeben werden nur Name, Datum, Notiz, Dauer, Last und die
Trainingsdatei (geprüft, höchstens 256 KB). Übernommene Einheiten heißen intern `my-plan-<Nummer>`. Es werden höchstens 30 behalten, die
ältesten fallen zuerst weg.

## Strecken: 6 Welten, 17 Kurse

| Stadt bei Nacht | Küste | Canyon |
|---|---|---|
| ![Stadt bei Nacht](images/world-city.jpg) | ![Küste](images/world-coast.jpg) | ![Canyon](images/world-desert.jpg) |

![Welten & Strecken](images/routes.jpg)

| Welt | Kurse |
|---|---|
| 🏞 Seenland | Seenrunde 12 km flach · Uferweg lang 34 km flach |
| 🌲 Wald | Waldmauer 7 km (1 km mit 8–10 %) · Waldwellen 12 km wellig · Hügelmarathon 46 km mit zwölf Hügeln |
| 🏔 Alpen | Kehrenberg 19 km (7 km Anstieg) · Gipfelsturm 24 km (11 km, Ø 7 %) · Doppelpass 46 km (1150 Hm) |
| 🌴 Küste | Hafensprint 5 km flach · Küstenstraße 17 km mit Leuchtturm-Anstieg · Küstenklassiker 60 km mit elf Rampen |
| 🏜 Canyon | Dünenwellen 10 km Achterbahn · Canyon-Pass 22 km (5 km Pass) · Canyon-Treppe 32 km in fünf Stufen |
| 🌃 Stadt bei Nacht | Stadtpark-Kriterium 3 km · Neonstadt 9 km Kriterium mit 90°-Ecken · Ringstraße 20 km mit Brücken |

- Unter **Strecken** lassen sich die Kurse nach Welt, Länge (bis 12 / 12–30 / über 30 km) und Gelände (flach / wellig / bergig) filtern.
  Jeder Kurs zeigt sein Höhenprofil.
- Im Fahrbild ist die Streckenauswahl nach Welten gruppiert.
- **Eigene Strecken** (Outdoor-Fahrten, GPX/FIT, geplante Touren): unter Outdoor → Meine Strecken lässt sich die **Welt frei wählen**.
  Standard ist automatisch passend zum Gelände.
- Die Welten zeichnet derselbe Renderer: Sterne, Skyline und Fenster werden gebündelt bzw. einmal vorgerendert.
  Die Kurse werden erst beim ersten Fahren berechnet, das spart Startzeit.
