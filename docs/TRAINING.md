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
| Gestern > 100 TSS oder Form < −30 (hohes Risiko) | Erholung | Grundlage (kurz, sehr locker) | alles ab Sweet Spot |
| Form < −20 oder harte Einheit in den letzten 48 h | Erholung, Grundlage | Sweet Spot | Schwelle, VO2max, anaerob, Test |
| Pause > 10 Tage oder noch keine Fahrt | Erholung, Grundlage, Sweet Spot | Schwelle, VO2max, anaerob, Test | – |
| Sehr frisch (> +25) | alles außer Erholung | Erholung (zu wenig Reiz) | – |
| Frisch (+5 … +25) | alles, FTP-Test ideal | Erholung (kaum nötig) | – |
| Neutral/produktiv (−20 … +5) | alles | FTP-Test bei Form < −10 | – |

Zusätzlich: Drückt ein Training die Form morgen unter −30, steht es auf *Mit Vorsicht* („morgen locker einplanen“).
Die Rechnung für morgen ist dieselbe wie bei Fitness & Form: Fitness + TSS/42, Ermüdung + TSS/7, Form morgen = Fitness − Ermüdung.
Der Schwerpunkt eines Trainings kommt aus seiner Kategorie, bei eigenen und importierten Trainings aus dem Zonenprofil.

**Beim Fahren** verschiebt Schalten (Zwift-Controller, ↑/↓) die Intensität des ganzen Workouts um ±1 % (Shift bzw. großer Schritt:
±5 %, Bereich 50–150 %); die Zielwatt folgen sofort, der Trainer bestätigt sie im ERG-Modus. Einen Block überspringen: Y (Zwift Controller) bzw. N 5 s halten – ein Ring mit Countdown in der Mitte zeigt die verbleibenden Sekunden.

## Pläne: mehrwöchig und lernend

| Plan einrichten | Aktiver Plan |
|---|---|
| ![Plan einrichten](images/plan-setup.jpg) | ![Aktiver Plan](images/plan-active.jpg) |

1. **Vorlage** wählen:

   | Vorlage | Inhalt |
   |---|---|
   | Grundlage aufbauen | viel ruhige Ausdauer, etwas Tempo |
   | FTP steigern | Sweet Spot und Schwelle, am Ende ein FTP-Test |
   | Polarisiert 80/20 | locker oder richtig hart, kaum Mittelbereich |
   | VO2max-Block | Blockperiodisierung: eine Woche mit vielen harten Intervallen |
   | Berge & Gran Fondo | Kraftausdauer am Berg, Sweet Spot, lange Ausfahrten mit hartem Finale |
   | Wiedereinstieg | nach Pause oder Krankheit, sanft zurück |

2. **Level** wird erkannt aus W/kg (FTP ÷ Gewicht) und Fitness (CTL). Du kannst es ändern.
   - **Einsteiger**: unter 2,5 W/kg oder CTL unter 20.
   - **Ambitioniert**: ab 3,6 W/kg und CTL ab 50.
   - Sonst **Fortgeschritten**.
3. **Trainingstage** (2–7), **Dauer** (4–12 Wochen) und **Start** (diese oder nächste Woche) wählen.
   Die Vorschau zeigt die Belastung (TSS) je Woche und die erste Woche.

**Aufbau**
- Mesozyklus **3:1**: drei Aufbauwochen, dann eine Entlastungswoche. Einsteiger trainieren im Rhythmus **2:1**.
- Jede Aufbauwoche wird eine Stufe anspruchsvoller, zum Beispiel Sweet Spot 3 × 10 → 4 × 8 → 2 × 15 → 3 × 15 min.
- Harte Tage liegen nicht direkt hintereinander.
- In der letzten Woche steht der FTP-Test, mit Vorbelastung am Vortag.

**Anpassung nach jeder abgeschlossenen Woche** (nachvollziehbare Regeln, keine Blackbox):

| Beobachtung | Folge |
|---|---|
| weniger als die Hälfte der Einheiten gefahren | die nächsten Wochen werden eine Stufe leichter |
| stark ermüdet (Form/TSB unter −30) | die nächste Woche wird zur Entlastungswoche |
| alles gefahren, Form ok und Intervalle im Ziel (mindestens 90 % der geplanten Intensität) | die nächsten Wochen werden eine Stufe anspruchsvoller |
| FTP gestiegen | Hinweis; die Watt steigen ohnehin automatisch mit |

- Eine Einheit gilt als **erledigt**, wenn am Tag (oder am Folgetag) das geplante Training gefahren wurde.
- Sie gilt als **ersetzt**, wenn stattdessen eine andere Fahrt mit mindestens 60 % der geplanten Belastung stattfand.
- Vergangene Wochen bleiben unverändert. Jede Anpassung steht mit Begründung unter „Anpassungen“.
- Auf **Home** steht die heutige Plan-Einheit über der Tagesempfehlung; ein Klick auf das Training (bzw. „Aufbau ›“) öffnet die Vorschau mit Profil, Blöcken in % FTP und Watt sowie Verpflegung.

Umsetzung: `packages/core/src/plans.ts` (rein, mit Unit-Tests). Der Plan liegt im Profil und ist damit Teil der Sicherung.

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
