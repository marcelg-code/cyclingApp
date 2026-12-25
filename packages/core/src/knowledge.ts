import { powerZoneRanges } from "./zones";
import { FORM_LABELS, formState, type FormState } from "./pmc";
import { POSITIONS, TYRES } from "./bike";
import { ELEVATION_EXAGGERATION, MAX_LEAN, MAX_VISUAL_SLOPE } from "./worldScale";
import { steadySpeed, type RiderSetup } from "./physics";

/**
 * Wissen: Theorie und Hintergründe zu allen Kennzahlen der App – eine Quelle für Desktop-App und Web-Ansicht.
 * Rein (keine IO). Zahlen, die die App rechnet, werden wo möglich aus dem Code erzeugt bzw. per Test abgeglichen.
 */

export type KnowledgeBlock =
  | { p: string }
  | { list: string[] }
  | { formula: string; note?: string }
  | { table: { head: string[]; rows: string[][] } };

export type KnowledgeGroupId = "leistung" | "fitness" | "hf" | "fahren" | "training" | "motivation" | "energie";

export interface KnowledgeTopic {
  id: string;
  title: string;
  /** Kürzel, wie es in der App steht (z. B. „NP“) */
  abbr?: string;
  group: KnowledgeGroupId;
  /** Ein Satz: was ist das? */
  short: string;
  /** Theorie und Hintergrund */
  body: KnowledgeBlock[];
  /** So rechnet bzw. zeigt es RideApp */
  inApp: string;
  sources?: string[];
  related?: string[];
}

export const KNOWLEDGE_GROUPS: { id: KnowledgeGroupId; title: string; icon: string }[] = [
  { id: "leistung", title: "Leistung & Belastung", icon: "⚡" },
  { id: "fitness", title: "Fitness & Form", icon: "📈" },
  { id: "hf", title: "Herzfrequenz", icon: "❤️" },
  { id: "fahren", title: "Fahren & Physik", icon: "🚴" },
  { id: "training", title: "Training & Workouts", icon: "🏋️" },
  { id: "energie", title: "Energie & Verpflegung", icon: "🍌" },
  { id: "motivation", title: "Level & Motivation", icon: "💧" },
];

const ALLEN_COGGAN = "Allen, H. & Coggan, A. (2019): Training and Racing with a Power Meter, 3. Aufl. VeloPress";
const BANISTER = "Banister, E. W. et al. (1975): A systems model of training for athletic performance. Aust. J. Sports Med. 7, 57–61";
const SEILER = "Seiler, S. (2010): What is best practice for training intensity and duration distribution in endurance athletes? IJSPP 5, 276–291";
const COYLE = "Coyle, E. F. et al. (1992): Cycling efficiency is related to the percentage of type I muscle fibers. Med. Sci. Sports Exerc. 24, 782–788";
const MARTIN = "Martin, J. C. et al. (1998): Validation of a mathematical model for road cycling power. J. Appl. Biomech. 14, 276–291";
const JEUKENDRUP = "Jeukendrup, A. (2014): A step towards personalized sports nutrition: carbohydrate intake during exercise. Sports Med. 44 (Suppl 1), 25–33";
const TANAKA = "Tanaka, H. et al. (2001): Age-predicted maximal heart rate revisited. J. Am. Coll. Cardiol. 37, 153–156";

const ZONE_NAMES = ["Aktive Erholung", "Grundlagenausdauer", "Tempo", "Schwelle", "VO2max", "Anaerobe Kapazität", "Neuromuskulär / Sprint"];
const ZONE_EFFECT = [
  "Durchblutung, Regeneration",
  "Fettstoffwechsel, Mitochondrien, Kapillaren – das Fundament",
  "zügige Ausdauer, „Brot-und-Butter-Tempo“",
  "Laktatschwelle anheben – FTP-Training",
  "maximale Sauerstoffaufnahme",
  "Laktattoleranz, kurze harte Antritte",
  "Maximalkraft, Sprint (Sekunden)",
];
const pct = (w: number) => `${w} %`;
const zoneRows = (): string[][] => powerZoneRanges(100).map((r, i) => [
  `Z${r.zone} ${ZONE_NAMES[i]}`,
  r.zone === 1 ? `bis ${pct(r.to!)}` : r.to === null ? `über ${r.from - 1} %` : `${r.from}–${r.to} %`,
  ZONE_EFFECT[i]!,
]);

const FORM_ORDER: { range: string; state: FormState; at: number }[] = [
  { range: "über +15", state: "fresh", at: 16 },
  { range: "+5 bis +15", state: "neutral", at: 10 },
  { range: "−10 bis +5", state: "optimal", at: 0 },
  { range: "−30 bis −10", state: "tired", at: -20 },
  { range: "unter −30", state: "overreached", at: -40 },
];
const de = (v: number, d: number) => v.toFixed(d).replace(".", ",");
/** Beispiel fuer den Text „Warum am Berg langsamer“: 83 kg mit Rad, Oberlenker, guter Asphalt, 250 W. */
export const CLIMB_EXAMPLE: { rider: RiderSetup; watts: number } = { rider: { massKg: 83, cda: 0.32, crr: 0.004, eta: 1 }, watts: 250 };
const kmh = (grade: number) => Math.round(steadySpeed(CLIMB_EXAMPLE.watts, grade, CLIMB_EXAMPLE.rider, 1.2) * 3.6);
/** Werte aus der Garage (bike.ts) – so stimmen Text und Fahrmodell immer überein. */
const crrRows = () => Object.values(TYRES).map((t) => [t.label, de(t.crr, 4)]);
const cdaRows = () => Object.values(POSITIONS).map((p) => [p.label, `${de(p.cda, 3)} m²`]);
const formRows = () => FORM_ORDER.map((f) => [f.range, FORM_LABELS[formState(f.at)]]);

export const KNOWLEDGE: KnowledgeTopic[] = [
  // ---------------- Leistung & Belastung ----------------
  {
    id: "ftp", title: "Funktionelle Schwellenleistung", abbr: "FTP", group: "leistung",
    short: "Die höchste Leistung, die du etwa eine Stunde lang halten kannst – der Bezugspunkt für Zonen, Workouts und Belastung.",
    body: [
      { p: "Die FTP (Functional Threshold Power) liegt nahe der Laktatschwelle: darunter stellt sich ein Gleichgewicht zwischen Laktatbildung und -abbau ein, darüber ermüdest du deutlich schneller. Weil fast alle anderen Kennzahlen relativ zur FTP rechnen, lohnt es sich, sie aktuell zu halten (alle 6–8 Wochen testen oder bei klar besseren Werten anpassen)." },
      { list: [
        "20-min-Test: FTP ≈ 95 % der Durchschnittsleistung über 20 min (nach Einfahren und kurzer Vorbelastung).",
        "Rampentest: jede Minute +6 % bis zur Erschöpfung; FTP ≈ 75 % der besten Minute. Kürzer, aber für Fahrer mit starker anaerober Kapazität eher zu hoch.",
        "Eine Stunde voll fahren wäre die direkte Messung – sehr hart und selten sinnvoll.",
      ] },
    ],
    inApp: "Die FTP steht im Profil mit Verlauf (Datum je Wert). Jede Fahrt speichert die FTP zum Fahrtzeitpunkt, damit alte Auswertungen stimmen. Workouts sind in % FTP angelegt – die Watt passen sich automatisch an. Liegt dein 20-min-Bestwert über 103 % der FTP, ordnet RideApp die Fahrt als FTP-Test ein.",
    sources: [ALLEN_COGGAN], related: ["wkg", "power-zones", "if", "bests"],
  },
  {
    id: "wkg", title: "Watt pro Kilogramm", abbr: "W/kg", group: "leistung",
    short: "Leistung geteilt durch Körpergewicht – entscheidet am Berg und macht Fahrer unterschiedlicher Größe vergleichbar.",
    body: [
      { formula: "W/kg = Leistung (W) ÷ Körpergewicht (kg)" },
      { p: "Am Anstieg zählt vor allem, wie viel Masse du pro Watt bewegen musst; in der Ebene dominiert der Luftwiderstand, dort zählen eher absolute Watt und eine gute Sitzposition. Die FTP in W/kg ist eine gängige Einordnung des Leistungsniveaus." },
    ],
    inApp: "Aus FTP und Gewicht im Profil, live im Fahrbild aus der aktuellen Leistung. Für Trainingspläne: unter 2,5 W/kg (oder Fitness unter 20) = Einsteiger, ab 3,6 W/kg und Fitness ab 50 = ambitioniert, sonst fortgeschritten. W/kg wird in der Community nur mit eigener Freigabe gezeigt.",
    sources: [ALLEN_COGGAN], related: ["ftp", "physics"],
  },
  {
    id: "power-zones", title: "Leistungszonen", abbr: "Z1–Z7", group: "leistung",
    short: "Sieben Bereiche in % der FTP, jeder mit eigenem Trainingsreiz.",
    body: [
      { p: "Die Zonen nach Coggan teilen die Leistung in Bereiche, in denen der Körper unterschiedlich arbeitet. So lässt sich ein Training gezielt steuern und hinterher auswerten, wie viel Zeit wo verbracht wurde." },
      { table: { head: ["Zone", "% FTP", "Wirkung"], rows: zoneRows() } },
      { p: "Sweet Spot (etwa 88–94 % FTP) ist kein eigener Bereich, sondern der obere Teil von Z3 bis untere Z4: viel Reiz bei noch moderater Ermüdung." },
    ],
    inApp: "Die Farbe der Zielleistung, der Tore auf der Strecke und der Balken in Tagebuch und Auswertung folgt diesen Zonen. „Zeit in Zonen“ zählt jede Sekunde der Fahrt in ihre Zone.",
    sources: [ALLEN_COGGAN], related: ["ftp", "hr-zones", "polarized"],
  },
  {
    id: "np", title: "Normalized Power", abbr: "NP", group: "leistung",
    short: "Eine „gewichtete“ Durchschnittsleistung, die schwankende Belastung so bewertet, wie der Körper sie empfindet.",
    body: [
      { p: "Der Körper reagiert nicht linear auf Leistung: 30 s mit 400 W belasten mehr als 60 s mit 200 W, obwohl die Arbeit gleich ist. NP glättet die Leistung über 30 s (so lange brauchen Puls und Stoffwechsel, um zu reagieren) und gewichtet hohe Werte über die 4. Potenz stärker." },
      { formula: "NP = ⁴√( Mittelwert( (30-s-Mittel der Leistung)⁴ ) )" },
      { p: "Bei gleichmäßiger Fahrt ist NP ≈ Ø-Leistung; bei Intervallen oder Kriterien liegt NP deutlich darüber. Das Verhältnis NP ÷ Ø-Leistung heißt Variabilitätsindex – nahe 1,0 = sehr gleichmäßig." },
    ],
    inApp: "Aus den Rohdaten mit 1 Hz; bei Fahrten unter 30 s ist NP die Ø-Leistung.",
    sources: [ALLEN_COGGAN], related: ["if", "tss"],
  },
  {
    id: "if", title: "Intensity Factor", abbr: "IF", group: "leistung",
    short: "Wie hart war die Fahrt im Verhältnis zur FTP? NP geteilt durch FTP.",
    body: [
      { formula: "IF = NP ÷ FTP" },
      { table: { head: ["IF", "typisch"], rows: [
        ["unter 0,60", "Erholung"],
        ["0,60–0,75", "Grundlage"],
        ["0,75–0,85", "Tempo, lange Ausfahrt zügig"],
        ["0,85–0,95", "Sweet Spot, Schwellenintervalle"],
        ["0,95–1,05", "Zeitfahren um 1 h, harte Rennen"],
        ["über 1,05", "kurze, sehr harte Einheit (oder FTP zu niedrig)"],
      ] } },
    ],
    inApp: "Je Fahrt aus NP und der FTP zum Fahrtzeitpunkt; bei Workouts vorab aus dem geplanten Verlauf (Karte und Vorschau). Ein IF über 1,05 bei langen Fahrten deutet auf eine zu niedrige FTP hin.",
    sources: [ALLEN_COGGAN], related: ["np", "tss", "ftp"],
  },
  {
    id: "tss", title: "Training Stress Score", abbr: "TSS", group: "leistung",
    short: "Belastung einer Fahrt aus Dauer und Intensität: eine Stunde genau an der FTP = 100.",
    body: [
      { formula: "TSS = Dauer (s) × NP × IF ÷ (FTP × 3600) × 100", note: "gleichwertig: Stunden × IF² × 100" },
      { p: "TSS macht unterschiedliche Fahrten vergleichbar: 2 h locker (IF 0,65) ≈ 85, 1 h Sweet Spot (IF 0,88) ≈ 77. Grobe Orientierung zur Erholung: unter 150 meist bis zum nächsten Tag erholt, 150–300 Restmüdigkeit am Folgetag, darüber mehrere Tage." },
    ],
    inApp: "Je Fahrt mit der FTP zum Fahrtzeitpunkt; importierte Fahrten (Zwift u. a.) bekommen die FTP zum Fahrtdatum. Grundlage für Fitness, Ermüdung und Form, für die Verpflegung und für die Chilis.",
    sources: [ALLEN_COGGAN], related: ["if", "ctl", "atl", "chillies"],
  },
  {
    id: "bests", title: "Bestwerte (Mean-Max-Leistung)", group: "leistung",
    short: "Deine höchste Durchschnittsleistung über ein festes Zeitfenster – von 5 s bis 90 min.",
    body: [
      { p: "Für jedes Fenster (5 s, 15 s, 30 s, 1, 5, 10, 20, 30, 60, 90 min) sucht RideApp die beste Durchschnittsleistung, egal wo in der Fahrt. Zusammen ergibt das deine Leistungskurve: kurze Fenster zeigen Sprint und anaerobe Stärke, 5 min die VO2max-Leistung, 20–60 min die Schwelle." },
      { p: "Der Vergleich mit den letzten 90 Tagen zeigt den aktuellen Formstand besser als Allzeit-Werte, die Jahre zurückliegen können." },
    ],
    inApp: "Nur Indoor-Fahrten (am Trainer gemessen) zählen für Bestwerte – Outdoor-Schätzungen ohne Leistungsmesser würden sie verfälschen. Im Fahrbild: heute vs. 90 Tage für 5 s, 1, 5, 20 und 60 min; ein neuer Bestwert wird sofort gemeldet, aber nur bei sichtbarer Steigerung (+1 W).",
    sources: [ALLEN_COGGAN], related: ["ftp", "work"],
  },
  {
    id: "work", title: "Arbeit und Kalorien", abbr: "kJ / kcal", group: "energie",
    short: "Die mechanische Arbeit an der Kurbel in Kilojoule – und warum sie ungefähr den verbrannten Kilokalorien entspricht.",
    body: [
      { formula: "Arbeit (kJ) = Σ Leistung (W) × 1 s ÷ 1000" },
      { p: "Der Körper setzt beim Radfahren nur etwa 20–25 % der Energie in Vortrieb um, der Rest wird Wärme. Für den Verbrauch heißt das: kcal ≈ kJ ÷ 0,24 ÷ 4,184 ≈ kJ. Die Faustregel „1 kJ Arbeit ≈ 1 kcal verbrannt“ ist deshalb gut begründet; je nach Wirkungsgrad weicht der echte Wert um etwa ±10 % ab." },
    ],
    inApp: "kcal im Fahrbild, Tagebuch und den Spaß-Einheiten (z. B. Brezn) rechnen mit dieser Faustregel. Grundumsatz ist nicht enthalten – es geht um den Mehrverbrauch durchs Fahren.",
    sources: [COYLE], related: ["fun-units", "fueling", "drops"],
  },
  // ---------------- Fitness & Form ----------------
  {
    id: "ctl", title: "Fitness", abbr: "CTL", group: "fitness",
    short: "Chronische Trainingsbelastung: gleitender Durchschnitt deiner täglichen TSS über etwa sechs Wochen.",
    body: [
      { p: "Das Modell geht auf das Fitness-Ermüdungs-Modell von Banister zurück: Jede Einheit baut Fitness auf, die langsam abklingt, und Ermüdung, die schnell abklingt. Die CTL ist der Fitness-Teil – ein exponentiell gewichteter Mittelwert der Tages-TSS mit 42 Tagen Zeitkonstante." },
      { formula: "CTL heute = CTL gestern + (TSS heute − CTL gestern) × (1 − e^(−1/42))" },
      { p: "Faustregel: eine Steigerung um etwa 5–8 Punkte pro Woche ist für die meisten gut verkraftbar; deutlich mehr erhöht das Risiko für Übermüdung. Eine CTL von 50 entspricht im Mittel 50 TSS pro Tag, also rund 350 TSS pro Woche – etwa 8 Stunden lockeres Training." },
    ],
    inApp: "Auswertung → Fitness & Form, Home („Form“). Tage ohne Fahrt zählen als 0 TSS. Die Rechnung startet 120 Tage vor dem angezeigten Zeitraum, damit die Werte eingeschwungen sind.",
    sources: [BANISTER, ALLEN_COGGAN], related: ["atl", "tsb", "tss"],
  },
  {
    id: "atl", title: "Ermüdung", abbr: "ATL", group: "fitness",
    short: "Akute Trainingsbelastung: dieselbe Rechnung wie die Fitness, aber mit 7 Tagen Zeitkonstante.",
    body: [
      { formula: "ATL heute = ATL gestern + (TSS heute − ATL gestern) × (1 − e^(−1/7))" },
      { p: "Die ATL reagiert schnell: Nach einer harten Woche steigt sie deutlich über die Fitness, nach ein paar ruhigen Tagen fällt sie wieder. Genau dieser Unterschied ist die Form." },
    ],
    inApp: "Auswertung → Fitness & Form. Auch die Verpflegung nutzt sie: liegt die Belastung der letzten 7 Tage deutlich über der der letzten 6 Wochen, empfiehlt RideApp mehr Kohlenhydrate.",
    sources: [BANISTER, ALLEN_COGGAN], related: ["ctl", "tsb"],
  },
  {
    id: "tsb", title: "Form", abbr: "TSB", group: "fitness",
    short: "Fitness minus Ermüdung: positiv = frisch, negativ = im Training belastet.",
    body: [
      { formula: "TSB = CTL − ATL (jeweils vom Vortag)" },
      { table: { head: ["TSB", "Einordnung in RideApp"], rows: formRows() } },
      { p: "Vor einem Wettkampf oder Test reduziert man die Umfänge (Tapering), damit die Form positiv wird, ohne viel Fitness zu verlieren. Im Aufbau ist eine leicht negative Form normal und gewollt." },
    ],
    inApp: "Auswertung → Fitness & Form und Home. Die Empfehlung für heute und die Anpassung der Trainingspläne berücksichtigen die Form.",
    sources: [ALLEN_COGGAN], related: ["ctl", "atl", "plans"],
  },
  // ---------------- Herzfrequenz ----------------
  {
    id: "hr-zones", title: "Herzfrequenz-Zonen", abbr: "HF", group: "hf",
    short: "Fünf Bereiche in % deiner maximalen Herzfrequenz – die innere Antwort auf die Belastung.",
    body: [
      { table: { head: ["Zone", "% HFmax"], rows: [["Z1", "bis 60 %"], ["Z2", "61–70 %"], ["Z3", "71–80 %"], ["Z4", "81–90 %"], ["Z5", "über 90 %"]] } },
      { p: "Leistung zeigt, was du tust; die Herzfrequenz zeigt, was es dich kostet. Sie reagiert verzögert (30–60 s), steigt bei gleicher Leistung mit Hitze, Müdigkeit und Flüssigkeitsmangel („kardiale Drift“) und ist morgens nach schlechtem Schlaf oft erhöht. Für kurze Intervalle ist Leistung daher die bessere Steuergröße, für lange lockere Fahrten ist die HF ein guter Wächter." },
    ],
    inApp: "Max-HF aus dem Profil; ohne Eintrag geschätzt mit 208 − 0,7 × Alter, sonst 190. Die HF kommt von der Garmin-Uhr im Broadcast-Modus. Gesundheitsdaten: HF wird nur mit eigener Freigabe geteilt.",
    sources: [TANAKA], related: ["power-zones"],
  },
  // ---------------- Fahren & Physik ----------------
  {
    id: "physics", title: "Virtuelles Tempo und Fahrmodell", group: "fahren",
    short: "Aus deiner Leistung berechnet ein physikalisches Modell, wie schnell du mit deinem Rad auf der Strecke wärst.",
    body: [
      { formula: "P · η = v · [ m·g·(sin θ + Crr·cos θ) + ½·ρ·CdA·v² + m·a ]" },
      { list: [
        "m·g·sin θ – Steigung: am Berg der größte Posten, deshalb zählt dort W/kg.",
        "Crr – Rollwiderstand der Reifen; steigt leicht mit dem Tempo.",
        "½·ρ·CdA·v² – Luftwiderstand: wächst mit dem Quadrat der Geschwindigkeit, die Leistung dafür sogar mit der dritten Potenz. CdA = Stirnfläche × Luftwiderstandsbeiwert.",
        "ρ – Luftdichte: nimmt mit der Höhe ab, in den Bergen rollt es in der Ebene schneller.",
        "m·a – Beschleunigung inklusive Trägheit der Laufräder.",
      ] },
      { table: { head: ["Sitzposition (Fahrer ~1,80 m)", "CdA"], rows: cdaRows() } },
      { table: { head: ["Reifen", "Crr bei 0 km/h"], rows: crrRows() } },
    ],
    inApp: "Gewicht von dir und dem aktiven Rad aus der Garage, Crr und CdA aus Reifen und Sitzposition, ρ aus der Streckenhöhe; aufgezeichnet wird das virtuelle Tempo. Am Trainer gemessene Leistung geht ohne Antriebsverlust ein (η = 1). Ausführlich: docs/PHYSICS.md.",
    sources: [MARTIN], related: ["erg-sim", "wkg", "elevation"],
  },
  {
    id: "erg-sim", title: "ERG-Modus, Strecken-Modus und Gänge", group: "fahren",
    short: "Im ERG-Modus hält der Trainer die Zielwatt fest; im Strecken-Modus fühlt sich die Steigung echt an und du schaltest selbst.",
    body: [
      { list: [
        "ERG: Der Trainer regelt den Widerstand so, dass genau die Zielleistung herauskommt – unabhängig von Gang und Trittfrequenz. Ideal für Intervalle. Nach einer Änderung braucht der KICKR 2–3 s zum Nachregeln.",
        "Strecken-Modus (Simulation): Der Trainer bekommt Steigung, Rollwiderstand und Luftwiderstand des aktiven Rads und verhält sich wie draußen. Du bestimmst die Leistung über Gang und Trittfrequenz.",
        "Virtuelle Gänge 1–24 (Gang 12 = neutral) verschieben die Steigung um je 0,6 %.",
      ] },
    ],
    inApp: "Workouts laufen immer im ERG-Modus; in der freien Fahrt schaltet Z bzw. M zwischen ERG und Strecke. Ein Wert gilt erst, wenn der Trainer ihn bestätigt („Trainer übernimmt …“).",
    related: ["physics", "intensity"],
  },
  {
    id: "cadence", title: "Trittfrequenz", abbr: "U/min", group: "fahren",
    short: "Kurbelumdrehungen pro Minute – bestimmt, ob die Leistung eher aus Kraft oder aus Drehzahl kommt.",
    body: [
      { formula: "Leistung = Drehmoment × Winkelgeschwindigkeit" },
      { p: "Dieselben 250 W lassen sich mit viel Kraft und niedriger Trittfrequenz oder mit wenig Kraft und hoher Trittfrequenz treten. Die meisten fahren effizient zwischen 80 und 100 U/min. Niedrige Trittfrequenz (50–70) trainiert Kraftausdauer, hohe (über 105) den runden Tritt und die Koordination." },
    ],
    inApp: "Vom Trainer (FTMS). Viele Workouts geben eine Zielkadenz vor; die Kollektion „Kadenz & Technik“ und „Climb Academy“ nutzen das gezielt.",
    related: ["erg-sim"],
  },
  {
    id: "elevation", title: "Höhenmeter und Steigung", abbr: "Hm / %", group: "fahren",
    short: "Wie viel Höhe du gewonnen hast und wie steil es gerade ist.",
    body: [
      { formula: "Steigung (%) = Höhenunterschied ÷ waagrechte Strecke × 100" },
      { p: "8 % heißt: 8 m Höhe auf 100 m Strecke. Höhenmeter zählen nur bergauf (Summe aller Anstiege). Schwankungen unter 0,5 m werden ignoriert, damit sich Messrauschen nicht zu Höhenmetern aufaddiert." },
      { p: `Warum man am Berg so viel langsamer wird: Mit 250 W (83 kg mit Rad) rollt man in der Ebene etwa ${kmh(0)} km/h, bei 4 % noch ${kmh(0.04)} km/h und bei 7 % nur rund ${kmh(0.07)} km/h – der Hangabtrieb m·g·sin θ frisst den größten Teil der Leistung. Im Fahrbild sind Höhenunterschiede deshalb ${de(ELEVATION_EXAGGERATION, 1)}-fach überhöht (scheinbar höchstens ${de(MAX_VISUAL_SLOPE * 100, 0)} %): Die Straße steigt als Rampe über das Gelände, ab etwa 5 % geht der Fahrer in den Wiegetritt, und die Höhenvorschau zeigt die nächsten 2 km in Steigungsfarben.` },
      { p: `Die Schräglage in Kurven folgt dem Gleichgewicht aus Fliehkraft und Gewicht: tan φ = v² / (g · r). Eine 90°-Ecke mit 25 m Radius bei 36 km/h ergibt etwa 22°, ein weiter Bogen kaum etwas; gezeichnet werden höchstens ${de((MAX_LEAN * 180) / Math.PI, 0)}°.` },
    ],
    inApp: "Indoor aus der virtuellen Strecke, outdoor aus GPS/Barometer der Datei. Höhenmeter lassen sich als Berg ausdrücken (z. B. „3× Zugspitze“).",
    related: ["fun-units", "physics"],
  },
  // ---------------- Training & Workouts ----------------
  {
    id: "intensity", title: "Intensität in % (Workouts)", group: "training",
    short: "Skaliert ein ganzes Workout: 95 % heißt, jeder Block ist 5 % leichter als geplant.",
    body: [
      { formula: "Zielwatt = geplanter Anteil (% FTP) × FTP × Intensität (%)" },
      { p: "Workouts sind in % FTP gespeichert, nie in Watt. So passen sie zu jeder FTP und wachsen mit deiner Form mit. Die Intensität ist das Feinrad für den Tag: schwere Beine → 95 %, guter Tag → 103 %." },
    ],
    inApp: "Schalten im Workout: ±1 % (Zwift-Schalter, ↑/↓), großer Schritt ±5 %, Bereich 50–150 %. Die Sterne vergleichen mit den angepassten Zielwatt.",
    related: ["ftp", "stars", "erg-sim"],
  },
  {
    id: "stars", title: "Sterne je Block", group: "training",
    short: "Wie genau du einen Block getroffen hast.",
    body: [
      { p: "Für jede Sekunde mit Zielvorgabe prüft RideApp, ob deine Leistung nah genug am Ziel liegt: innerhalb von ±5 % oder ±10 W (der größere Wert zählt). Der Anteil der Treffer ist die Treffgenauigkeit des Blocks." },
      { list: ["goldener Stern: mindestens 80 % der Sekunden im Ziel", "silberner Stern: Block beendet, aber weniger genau", "leerer Stern: Block steht noch aus"] },
    ],
    inApp: "Im Fahrbild in der Blockleiste; im ERG-Modus sind goldene Sterne die Regel, im Strecken-Modus oder nach Pausen sind sie ein Zeichen guter Pacing-Kontrolle.",
    related: ["intensity"],
  },
  {
    id: "chillies", title: "Anstrengung in Chilis", abbr: "🌶 1–5", group: "training",
    short: "Wie hart sich ein Workout anfühlen wird – aus Belastung, Intensität und Zeit weit über der Schwelle.",
    body: [
      { formula: "Score = TSS ÷ 20 + 6 × max(0; IF − 0,55) + (Sekunden über 105 % FTP) ÷ 300 + 1 (wenn Spitze ≥ 150 % FTP)" },
      { p: "Chilis aus dem Score: unter 2 → 1 · unter 4 → 2 · unter 6 → 3 · unter 8 → 4 · sonst 5. Der TSS-Teil erfasst die Gesamtbelastung, der IF-Teil die Härte, die Zeit über 105 % die anaerobe Belastung." },
    ],
    inApp: "Auf jeder Workout-Karte, im Filter „Anstrengung“ und in der Vorschau. Berechnet aus dem geplanten Verlauf, daher unabhängig von deiner FTP.",
    related: ["tss", "if"],
  },
  {
    id: "categories", title: "Kategorien im Tagebuch", group: "training",
    short: "Jede Fahrt bekommt automatisch eine Trainingsart – nach festen, nachvollziehbaren Regeln.",
    body: [
      { p: "Geprüft wird der Reihe nach; die erste passende Regel gewinnt:" },
      { list: [
        "FTP-Test: als Test gefahren oder 20-min-Bestwert ≥ 103 % FTP",
        "VO2max: zusammen ≥ 8 min in Intervallen von 1,5–9 min bei 106–150 % FTP",
        "Anaerob/Sprint: mindestens 3 Spitzen über 125 % FTP (≤ 2 min)",
        "Schwelle: zusammen ≥ 15 min in Blöcken (≥ 8 min) bei 95–106 % FTP",
        "Sweet Spot: zusammen ≥ 20 min in Blöcken (≥ 8 min) bei 86–96 % FTP",
        "Tempo: zusammen ≥ 20 min in Blöcken (≥ 10 min) bei 76–90 % FTP",
        "Erholung: IF unter 0,60 und ≥ 85 % der Zeit in Z1–Z2",
        "Grundlage: IF 0,55–0,78 und die meiste Zeit in Z2",
        "sonst: Gemischt",
      ] },
    ],
    inApp: "Die Begründung steht im Fahrt-Detail (z. B. „3 Schwellenblöcke, zusammen 30 min“).",
    related: ["power-zones", "if"],
  },
  {
    id: "polarized", title: "Intensitätsverteilung (80/20)", group: "training",
    short: "Erfolgreiche Ausdauersportler trainieren den Großteil locker und nur einen kleinen Teil wirklich hart.",
    body: [
      { p: "Studien an Spitzenathleten zeigen eine typische Verteilung: etwa 80 % der Einheiten locker (unter der ersten Laktatschwelle, Z1–Z2), etwa 20 % hart (Schwelle und darüber), wenig im mittleren Bereich. „Pyramidal“ heißt: viel locker, etwas Tempo/Sweet Spot, wenig sehr hart. Beide Modelle funktionieren besser als dauerhaft „mittelhart“." },
    ],
    inApp: "Auswertung → Zeit in Zonen zeigt deine Verteilung. Der Plan „Polarisiert 80/20“ folgt diesem Prinzip: locker oder richtig hart, kaum Mittelbereich.",
    sources: [SEILER], related: ["power-zones", "plans"],
  },
  {
    id: "plans", title: "Trainingspläne: 3:1 und Anpassung", group: "training",
    short: "Aufbauwochen mit steigender Belastung, dann eine Entlastungswoche – angepasst an das, was du wirklich gefahren bist.",
    body: [
      { p: "Training wirkt durch Belastung plus Erholung (Superkompensation). Ein Mesozyklus aus drei Aufbauwochen und einer Entlastungswoche (Einsteiger 2:1) setzt steigende Reize und gibt dem Körper Zeit, sich anzupassen. Harte Tage liegen nicht direkt hintereinander." },
      { list: [
        "verpasst oder stark ermüdet → die nächsten Wochen werden leichter bzw. eine Entlastung wird vorgezogen",
        "alles geschafft, Form ok, Intervalle im Ziel → eine Stufe anspruchsvoller",
      ] },
    ],
    inApp: "Trainings → Pläne. Die Regeln sind bewusst einfach und nachvollziehbar (keine Blackbox) – Details in docs/TRAINING.md.",
    related: ["tsb", "polarized"],
  },
  // ---------------- Energie & Verpflegung ----------------
  {
    id: "fueling", title: "Kohlenhydrate pro Stunde", abbr: "g KH/h", group: "energie",
    short: "Wie viel du während des Trainings essen solltest – abhängig von Dauer und Intensität.",
    body: [
      { table: { head: ["Dauer", "Kohlenhydrate"], rows: [
        ["unter 45 min", "keine (Wasser; bei sehr harten Intervallen Mundspülung)"],
        ["45–75 min", "15–40 g/h je nach Intensität"],
        ["75 min – 2 h", "30–60 g/h"],
        ["2–3 h", "60–80 g/h"],
        ["über 3 h", "90 g/h (Glukose + Fruktose)"],
      ] } },
      { p: "Je intensiver, desto mehr Energie kommt aus Kohlenhydraten (locker ≈ 40 %, an der Schwelle ≈ 95 %). Mehr als etwa 60 g/h kann der Darm nur mit einer Mischung aus Glukose und Fruktose aufnehmen – und das lässt sich trainieren." },
    ],
    inApp: "Plan auf jeder Karte, im Fahrbild rechts, Erinnerung zur Einnahmezeit (quittieren mit A bzw. Leertaste). Obergrenze nach deiner Darmverträglichkeit im Profil. Richtwerte, keine medizinische Beratung.",
    sources: [JEUKENDRUP], related: ["work", "atl"],
  },
  {
    id: "fun-units", title: "Spaß-Einheiten und Berge", group: "energie",
    short: "Brezn, Pizzastücke oder Handyladungen statt nackter Kilojoule – und Höhenmeter als Gipfel.",
    body: [
      { list: [
        "Essens-Einheiten: verbrannte kcal ÷ kcal der Einheit (1 Brezn ≈ 220 kcal, 1 Pizzastück ≈ 280 kcal, 1 Leberkässemmel ≈ 450 kcal).",
        "Energie-Einheiten: mechanische Arbeit in Wh ÷ Energie der Einheit (1 Handyladung ≈ 15 Wh, 1 Wasserkocher ≈ 93 Wh). Hier zählt die Trittarbeit selbst, nicht der Verbrauch.",
        "Berge: Höhenmeter ÷ Gipfelhöhe ab Meer (wie beim „Everesting“: 8.849 Hm = einmal Everest).",
      ] },
    ],
    inApp: "Einheiten und Berg wählst du im Profil; sie erscheinen im Profil, in der Auswertung, im Fahrbild und in „Meine Statistik“ am Handy.",
    related: ["work", "elevation"],
  },
  // ---------------- Level & Motivation ----------------
  {
    id: "drops", title: "Schweißtropfen", abbr: "💧", group: "motivation",
    short: "Belohnung für jede echte Fahrt – aus Arbeit, Dauer, Intensität und harter Zeit.",
    body: [
      { list: ["5 Tropfen je kJ Arbeit", "100 Tropfen je 3 min Fahrzeit", "50 Tropfen je TSS-Punkt", "Bonus: 100 Tropfen je Minute in Z4 und darüber"] },
      { p: "Beispiel: 1 h, 600 kJ, 60 TSS, 10 min in Z4+ → 3.000 + 2.000 + 3.000 + 1.000 = 9.000 Tropfen. Die Mischung belohnt sowohl lange lockere als auch kurze harte Fahrten." },
    ],
    inApp: "Nach jeder Fahrt in der Bilanz, Aufschlüsselung im Fahrt-Detail. Die Tropfen aller Fahrten zusammen ergeben dein Level.",
    related: ["levels", "tss", "work"],
  },
  {
    id: "levels", title: "Level und Titel", group: "motivation",
    short: "Gesammelte Tropfen bringen dich durch 50 Level – am Anfang schnell, später langsamer.",
    body: [
      { formula: "Tropfen für Level k → k+1 ≈ 100 × (50 + 10 × (k − 1)^1,5), auf 500 gerundet" },
      { p: "Von Level 1 auf 2 braucht es 5.000 Tropfen (weniger als eine mittlere Trainingsstunde), später wachsen die Schritte progressiv. Mit den Leveln kommen Trikots, Muster, Farben und Räder in der Garage dazu." },
    ],
    inApp: "Profil, Home und „Meine Statistik“ am Handy zeigen Level, Titel und den Fortschritt zum nächsten Level.",
    related: ["drops"],
  },
];

const byId = new Map(KNOWLEDGE.map((t) => [t.id, t]));
/** Kurzname für Übersichten und Querverweise: Kürzel mit Buchstaben (z. B. „TSS“), sonst der Titel (statt „💧“). */
export const topicLabel = (t: KnowledgeTopic): string => (t.abbr && /[A-Za-z]/.test(t.abbr) ? t.abbr : t.title);
export const knowledgeTopic = (id: string): KnowledgeTopic | undefined => byId.get(id);

/** Gesamter Text eines Themas (für Suche und Tests). */
export function topicText(t: KnowledgeTopic): string {
  const parts = [t.title, t.abbr ?? "", t.short, t.inApp];
  for (const b of t.body) {
    if ("p" in b) parts.push(b.p);
    else if ("list" in b) parts.push(...b.list);
    else if ("formula" in b) parts.push(b.formula, b.note ?? "");
    else parts.push(...b.table.head, ...b.table.rows.flat());
  }
  return parts.join(" ");
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
/** Suche: Treffer in Titel/Kürzel zuerst, dann im Text. Leere Suche = alle Themen. */
export function searchKnowledge(q: string): KnowledgeTopic[] {
  const term = norm(q.trim());
  if (!term) return KNOWLEDGE;
  const score = (t: KnowledgeTopic) => {
    const head = norm(`${t.abbr ?? ""} ${t.title} ${t.id}`);
    if (norm(t.abbr ?? "") === term || t.id === term) return 3;
    if (head.includes(term)) return 2;
    return norm(topicText(t)).includes(term) ? 1 : 0;
  };
  return KNOWLEDGE.map((t) => [t, score(t)] as const).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]).map(([t]) => t);
}
