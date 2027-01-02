import { powerZoneRanges } from "./zones";
import { CTL_DAYS, FORM_LABELS, formState, pmcWeight, type FormState } from "./pmc";
import { POSITIONS, TYRES } from "./bike";
import { CATEGORY_LABELS, LEVELS } from "./classify";
import { ELEVATION_EXAGGERATION, MAX_LEAN, MAX_VISUAL_SLOPE } from "./worldScale";
import { steadySpeed, type RiderSetup } from "./physics";
import { FREE_RIDE_PERCENT, MAX_EFFORT_PERCENT } from "./workoutFile";

/**
 * Wissen: Theorie und Hintergründe zu allen Kennzahlen der App – eine Quelle für Desktop-App und Web-Ansicht.
 * Rein (keine IO). Zahlen, die die App rechnet, werden wo möglich aus dem Code erzeugt bzw. per Test abgeglichen.
 */

export type KnowledgeBlock =
  | { p: string }
  | { list: string[] }
  | { formula: string; note?: string }
  | { table: { head: string[]; rows: string[][] } };

export type KnowledgeGroupId = "leistung" | "fitness" | "hf" | "fahren" | "training" | "lehre" | "motivation" | "energie";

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
  { id: "lehre", title: "Trainingslehre & Studien", icon: "🧠" },
  { id: "energie", title: "Energie & Verpflegung", icon: "🍌" },
  { id: "motivation", title: "Level & Motivation", icon: "💧" },
];

const ALLEN_COGGAN = "Allen, H. & Coggan, A. (2019): Training and Racing with a Power Meter, 3. Aufl. VeloPress";
const TP_CTL = "TrainingPeaks Help Center: Fitness (CTL) – CTL heute = CTL gestern + (TSS heute − CTL gestern) × 1/Zeitkonstante (help.trainingpeaks.com, Artikel 204071884)";
const FRIEL_TSB = "Friel, J.: Applying the Numbers, Part 3: Training Stress Balance. TrainingPeaks (trainingpeaks.com/learn/articles)";
const BANISTER = "Banister, E. W. et al. (1975): A systems model of training for athletic performance. Aust. J. Sports Med. 7, 57–61";
const SEILER = "Seiler, S. (2010): What is best practice for training intensity and duration distribution in endurance athletes? IJSPP 5, 276–291";
const COYLE = "Coyle, E. F. et al. (1992): Cycling efficiency is related to the percentage of type I muscle fibers. Med. Sci. Sports Exerc. 24, 782–788";
const MARTIN = "Martin, J. C. et al. (1998): Validation of a mathematical model for road cycling power. J. Appl. Biomech. 14, 276–291";
const JEUKENDRUP = "Jeukendrup, A. (2014): A step towards personalized sports nutrition: carbohydrate intake during exercise. Sports Med. 44 (Suppl 1), 25–33";
const TANAKA = "Tanaka, H. et al. (2001): Age-predicted maximal heart rate revisited. J. Am. Coll. Cardiol. 37, 153–156";
// Trainingslehre (Stand Dezember 2026; neuere Arbeiten per Recherche geprueft)
const OLIVEIRA = "Oliveira, P. S., Boppre, G. & Fonseca, H. (2024): Comparison of polarized versus other types of endurance training intensity distribution on athletes’ endurance performance: a systematic review with meta-analysis. Sports Med. 54, 2071–2095";
const ROSENBLAT = "Rosenblat, M. A. et al. (2025): Netzwerk-Metaanalyse individueller Teilnehmerdaten zur Intensitätsverteilung (polarisiert vs. pyramidal). Sports Med. 55";
const STOEGGL = "Stöggl, T. & Sperlich, B. (2014): Polarized training has greater impact on key endurance variables than threshold, high intensity, or high volume training. Front. Physiol. 5, 33";
const BOUCHARD = "Bouchard, C. & Rankinen, T. (2001): Individual differences in response to regular physical activity. Med. Sci. Sports Exerc. 33 (6 Suppl), S446–S451";
const IMPELLIZZERI = "Impellizzeri, F. M., Marcora, S. M. & Coutts, A. J. (2019): Internal and external training load: 15 years on. IJSPP 14, 270–273";
const HOLLOSZY = "Holloszy, J. O. & Coyle, E. F. (1984): Adaptations of skeletal muscle to endurance exercise and their metabolic consequences. J. Appl. Physiol. 56, 831–838";
const MACINNIS = "MacInnis, M. J. & Gibala, M. J. (2017): Physiological adaptations to interval training and the role of exercise intensity. J. Physiol. 595, 2915–2930";
const SITKO = "Sitko, S. et al. (2025): What is “Zone 2 training”? Experts’ viewpoint on definition, training methods, and expected adaptations. IJSPP";
const STOROSCHUK = "Storoschuk, K. L. et al. (2025): Much ado about zone 2: a narrative review assessing the efficacy of zone 2 training for improving mitochondrial capacity and cardiorespiratory fitness in the general population. Sports Med. 55, 1611–1624";
const JONES_MMSS = "Jones, A. M. et al. (2019): The maximal metabolic steady state: redefining the ‘gold standard’. Physiol. Rep. 7, e14098";
const POOLE_CP = "Poole, D. C. et al. (2016): Critical power: an important fatigue threshold in exercise physiology. Med. Sci. Sports Exerc. 48, 2320–2334";
const BORSZCZ = "Borszcz, F. K. et al. (2018): Functional threshold power in cyclists: validity of the concept and physiological responses. Int. J. Sports Med. 39, 737–742";
const RONN_3015 = "Rønnestad, B. R. et al. (2020): Superior performance improvements in elite cyclists following short-interval vs effort-matched long-interval training. Scand. J. Med. Sci. Sports 30, 849–857";
const RONN_BLOCK = "Rønnestad, B. R., Hansen, J. & Ellefsen, S. (2014): Block periodization of high-intensity aerobic intervals provides superior training effects in trained cyclists. Scand. J. Med. Sci. Sports 24, 34–42";
const BUCHHEIT = "Buchheit, M. & Laursen, P. B. (2013): High-intensity interval training, solutions to the programming puzzle. Part I. Sports Med. 43, 313–338";
const HELGERUD_4X4 = "Helgerud, J. et al. (2007): Aerobic high-intensity intervals improve VO2max more than moderate training. Med. Sci. Sports Exerc. 39, 665–671";
const SMYTH = "Smyth, B. et al. (2022): Decoupling of internal and external workload during a marathon: an analysis of durability in 82,303 recreational runners. Sports Med. 52, 2283–2295";
const FOSTER = "Foster, C. et al. (2001): A new approach to monitoring exercise training. J. Strength Cond. Res. 15, 109–115";
const MAUNDER = "Maunder, E. et al. (2021): The importance of ‘durability’ in the physiological profiling of endurance athletes. Sports Med. 51, 1619–1628";
const SPRAGG = "Spragg, J., Leo, P. & Swart, J. (2023): The relationship between physiological characteristics and durability in male professional cyclists. Med. Sci. Sports Exerc. 55, 133–140";
const BOSQUET = "Bosquet, L. et al. (2007): Effects of tapering on performance: a meta-analysis. Med. Sci. Sports Exerc. 39, 1358–1365";
const MUJIKA_TAPER = "Mujika, I. & Padilla, S. (2003): Scientific bases for precompetition tapering strategies. Med. Sci. Sports Exerc. 35, 1182–1187";
const MUJIKA_DETRAIN = "Mujika, I. & Padilla, S. (2000): Detraining: loss of training-induced physiological and performance adaptations. Part I. Sports Med. 30, 79–87";
const RONN_STRENGTH = "Rønnestad, B. R. & Mujika, I. (2014): Optimizing strength training for running and cycling endurance performance: a review. Scand. J. Med. Sci. Sports 24, 603–612";
const HANSEN_CAD = "Hansen, E. A. & Rønnestad, B. R. (2017): Effects of cycling training at imposed low cadences: a systematic review. IJSPP 12, 1127–1136";
const WALSH_SLEEP = "Walsh, N. P. et al. (2021): Sleep and the athlete: narrative review and 2021 expert consensus recommendations. Br. J. Sports Med. 55, 356–368";
const PLEWS = "Plews, D. J. et al. (2013): Training adaptation and heart rate variability in elite endurance athletes: opening the door to effective monitoring. Sports Med. 43, 773–781";
const MANRESA = "Manresa-Rocamora, A. et al. (2021): Heart rate variability-guided training for enhancing cardiac-vagal modulation, aerobic fitness, and endurance performance: a methodological systematic review with meta-analysis. IJERPH 18, 10299";
const PERIARD = "Périard, J. D., Eijsvogels, T. M. H. & Daanen, H. A. M. (2021): Exercise under heat stress: thermoregulation, hydration, performance implications, and mitigation strategies. Physiol. Rev. 101, 1873–1979";
const RONN_HEAT = "Rønnestad, B. R. et al. (2021): Five weeks of heat training increases haemoglobin mass in elite cyclists. Exp. Physiol. 106, 316–327";
const PODLOGAR = "Podlogar, T. et al. (2022): Increased exogenous but unaltered endogenous carbohydrate oxidation with combined fructose-maltodextrin ingested at 120 g/h versus 90 g/h at different ratios. Eur. J. Appl. Physiol. 122";
const IMPEY = "Impey, S. G. et al. (2018): Fuel for the work required: a theoretical framework for carbohydrate periodization and the glycogen threshold hypothesis. Sports Med. 48, 1031–1048";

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
/** Bereich einer Leistungszone als Text, z. B. „56–75 % FTP“ */
const zoneRange = (z: number) => { const r = powerZoneRanges(100)[z - 1]!; return `${r.from}–${r.to} % FTP`; };
/** Passendes Wissens-Thema je Trainings-Kollektion (ⓘ in Trainings) */
export const COLLECTION_TOPIC: Record<string, string> = {
  recovery: "recovery", endurance: "zone2", "tempo-sweetspot": "thresholds", threshold: "thresholds", vo2max: "vo2-intervals",
  anaerobic: "power-zones", "ftp-tests": "ftp", climb: "strength", durability: "durability", race: "taper", cadence: "cadence",
};
/** Rest der Fitness nach d Tagen Pause (%) */
export const ctlAfterBreak = (days: number) => Math.round((1 - pmcWeight(CTL_DAYS)) ** days * 100);
const zoneRows = (): string[][] => powerZoneRanges(100).map((r, i) => [
  `Z${r.zone} ${ZONE_NAMES[i]}`,
  r.zone === 1 ? `bis ${pct(r.to!)}` : r.to === null ? `über ${r.from - 1} %` : `${r.from}–${r.to} %`,
  ZONE_EFFECT[i]!,
]);

const FORM_ORDER: { range: string; state: FormState; at: number }[] = [
  { range: "über +25", state: "transition", at: 30 },
  { range: "+5 bis +25", state: "fresh", at: 15 },
  { range: "−10 bis +5", state: "neutral", at: 0 },
  { range: "−30 bis −10", state: "optimal", at: -20 },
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
    inApp: "Die FTP steht im Profil mit Verlauf (Datum je Wert). Jede Fahrt speichert die FTP zum Fahrtzeitpunkt, damit alte Auswertungen stimmen. Workouts sind in % FTP angelegt – die Watt passen sich automatisch an. Liegt dein 20-min-Bestwert über 103 % der FTP, ordnet RideApp die Fahrt als FTP-Test ein. Nach einem Test der Kollektion „FTP-Tests“ zeigt die Zusammenfassung die neue FTP (Faktoren wie oben) mit „FTP übernehmen“ – sie gilt ab heute, die Testfahrt behält ihre alte FTP. Home meldet sich, wenn noch kein Wert bestimmt ist (Test zum Start), deine Bestwerte mindestens 3 % mehr belegen, du harte Trainings mehrfach herunterstellst oder der Wert acht Wochen alt ist.",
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
    inApp: "Die Farbe der Zielleistung, der Tore auf der Strecke und der Balken in Tagebuch, Auswertung und am Handy (Wochenübersicht, Zonen-Balken je Fahrt) folgt diesen Zonen. „Zeit in Zonen“ zählt jede Sekunde der Fahrt in ihre Zone.",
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
    short: "Deine höchste Durchschnittsleistung über ein festes Zeitfenster – von 5 s bis 90 min, nach langen Fahrten auch darüber.",
    body: [
      { p: "Für jedes Fenster (5 s, 15 s, 30 s, 1, 5, 10, 20, 30, 60, 90 min) sucht RideApp die beste Durchschnittsleistung, egal wo in der Fahrt. Bist du schon einmal so lange gefahren, kommen 120 min und danach alle weiteren 30 min dazu. Zusammen ergibt das deine Leistungskurve: kurze Fenster zeigen Sprint und anaerobe Stärke, 5 min die VO2max-Leistung, 20–60 min die Schwelle." },
      { p: "Der Vergleich mit den letzten 90 Tagen zeigt den aktuellen Formstand besser als Allzeit-Werte, die Jahre zurückliegen können. „Stand am …“ im Track Record sind die besten Werte der 90 Tage bis zu diesem Datum – unabhängig vom gewählten Zeitfenster." },
    ],
    inApp: "Indoor-Fahrten (am Trainer gemessen) zählen für Bestwerte – Outdoor-Schätzungen ohne Leistungsmesser würden sie verfälschen. Hat dein Outdoor-Rad einen Leistungsmesser, schaltest du ihn in der Garage beim Rad ein (Standard: aus); dann zählen Fahrten mit diesem Rad, deren Datei gemessene Leistung enthält. Im Fahrbild: heute vs. 90 Tage für 5 s, 1, 5, 20 und 60 min; ein neuer Bestwert wird sofort gemeldet, aber nur bei sichtbarer Steigerung (+1 W).",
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
      { formula: "CTL heute = CTL gestern + (TSS heute − CTL gestern) × 1/42" },
      { p: "Das ist die Rechnung von TrainingPeaks; dadurch sind die Werte mit TrainingPeaks und WKO vergleichbar. Manche Programme nehmen statt 1/42 den Faktor 1 − e^(−1/42) – der Unterschied liegt bei gut 1 %." },
      { p: "Faustregel: eine Steigerung um etwa 5–8 Punkte pro Woche ist für die meisten gut verkraftbar; deutlich mehr erhöht das Risiko für Übermüdung. Eine CTL von 50 entspricht im Mittel 50 TSS pro Tag, also rund 350 TSS pro Woche – etwa 8 Stunden lockeres Training." },
    ],
    inApp: "Auswertung → Fitness & Form, Home („Form“) und am Handy im Reiter „Ich“ (Verlauf über 6 Wochen bis 1 Jahr). Tage ohne Fahrt zählen als 0 TSS. Die Rechnung startet 120 Tage vor dem angezeigten Zeitraum, damit die Werte eingeschwungen sind.",
    sources: [BANISTER, ALLEN_COGGAN, TP_CTL], related: ["atl", "tsb", "tss"],
  },
  {
    id: "atl", title: "Ermüdung", abbr: "ATL", group: "fitness",
    short: "Akute Trainingsbelastung: dieselbe Rechnung wie die Fitness, aber mit 7 Tagen Zeitkonstante.",
    body: [
      { formula: "ATL heute = ATL gestern + (TSS heute − ATL gestern) × 1/7" },
      { p: "Die ATL reagiert schnell: Nach einer harten Woche steigt sie deutlich über die Fitness, nach ein paar ruhigen Tagen fällt sie wieder. Genau dieser Unterschied ist die Form." },
    ],
    inApp: "Auswertung → Fitness & Form. Auch die Verpflegung nutzt sie: liegt die Belastung der letzten 7 Tage deutlich über der der letzten 6 Wochen, empfiehlt RideApp mehr Kohlenhydrate.",
    sources: [BANISTER, ALLEN_COGGAN, TP_CTL], related: ["ctl", "tsb"],
  },
  {
    id: "tsb", title: "Form", abbr: "TSB", group: "fitness",
    short: "Fitness minus Ermüdung: positiv = frisch, negativ = im Training belastet.",
    body: [
      { formula: "TSB = CTL − ATL (jeweils vom Vortag)" },
      { table: { head: ["TSB", "Einordnung in RideApp"], rows: formRows() } },
      { p: "Die Bereiche stammen von Joe Friel (TrainingPeaks) und werden auch von intervals.icu verwendet. Im Aufbau ist eine Form zwischen −10 und −30 gewollt: So entsteht der Trainingsreiz. Unter −30 sollte man nur wenige Tage bleiben. Vor einem Wettkampf oder Test reduziert man die Umfänge (Tapering), damit die Form positiv wird, ohne viel Fitness zu verlieren. Über +25 ist der Reiz zu klein, und die Fitness geht zurück." },
    ],
    inApp: "Auswertung → Fitness & Form und Home. Die Empfehlung für heute und die Anpassung der Trainingspläne berücksichtigen die Form.",
    sources: [ALLEN_COGGAN, FRIEL_TSB], related: ["ctl", "atl", "plans"],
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
    sources: [TANAKA], related: ["power-zones", "hr-drift"],
  },
  {
    id: "hr-drift", title: "Puls und Leistung: Entkopplung, Effizienz, Tagesform", abbr: "Pw:Hr", group: "hf",
    short: "Dieselbe Leistung kostet nicht jeden Tag gleich viel Puls – daran erkennst du Ausdauer, Ermüdung und Hitze.",
    body: [
      { formula: "Effizienz = Leistung ÷ Herzfrequenz · Entkopplung (%) = (Effizienz 1. Hälfte − Effizienz 2. Hälfte) ÷ Effizienz 1. Hälfte × 100" },
      { list: [
        "Entkopplung: unter 5 % = aerob stabil, 5–10 % = leichter Anstieg, darüber = zu lang, zu hart, zu warm oder zu wenig getrunken. Faustregel nach Joe Friel, keine scharfe Grenze.",
        "Tagesform: Effizienz heute gegen den Median ähnlicher Fahrten der letzten sechs Wochen. Sechs Prozent darunter sind ein deutliches Zeichen für Ermüdung, Hitze oder einen beginnenden Infekt.",
        "Effizienz über Monate: Steigt sie bei ruhigen Fahrten, leistest du bei gleichem Puls mehr – die Grundlage wird besser.",
        "Herzfrequenzreserve = (Puls − Ruhepuls) ÷ (Maximum − Ruhepuls): berücksichtigt deinen eigenen Ruhepuls.",
      ] },
      { p: "Bei über 82.000 Marathonläufern begann die Entkopplung bei den schnelleren später und fiel kleiner aus (Smyth et al. 2022) – sie ist auch ein Maß für Ermüdungsresistenz." },
    ],
    inApp: "Fahrt-Detail → „Was sagt der Puls?“. Entkopplung nur bei gleichmäßigen Fahrten ab 40 min (ohne 10 min Einfahren), Tagesform ab drei ähnlichen Fahrten. Der Verlauf der Effizienz steht in der Auswertung. Hinweise, keine Diagnose: Koffein, Schlaf und Medikamente verändern den Puls ebenfalls.",
    sources: [SMYTH], related: ["hr-zones", "durability", "heat", "recovery"],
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
    id: "erg-sim", title: "ERG-Modus, Watt-Lock, Strecken-Modus und Gänge", group: "fahren",
    short: "Im ERG-Modus (im Workout und beim Watt-Lock) hält der Trainer die Zielwatt fest; im Strecken-Modus fühlt sich die Steigung echt an und du schaltest selbst.",
    body: [
      { list: [
        "ERG: Der Trainer regelt den Widerstand so, dass genau die Zielleistung herauskommt – unabhängig von Gang und Trittfrequenz. Ideal für Intervalle. Nach einer Änderung braucht der KICKR 2–3 s zum Nachregeln.",
        "Strecken-Modus (Simulation): Der Trainer bekommt Steigung, Rollwiderstand und Luftwiderstand des aktiven Rads und verhält sich wie draußen. Du bestimmst die Leistung über Gang und Trittfrequenz.",
        "Virtuelle Gänge 1–24 (Gang 12 = neutral) verschieben die Steigung um je 0,6 %.",
        "Watt-Lock (freie Fahrt): feste Watt wie im Training. Startwert ist deine aktuelle Leistung (auf 5 W gerundet); danach je Schaltschritt ±1 W, gehalten ±5 W in Sprüngen, großer Schritt ±10 W.",
      ] },
    ],
    inApp: "Workouts laufen immer im ERG-Modus. Die freie Fahrt startet im Strecken-Modus; den Watt-Lock schaltest du mit L (oder M), ↑+↓ bzw. am Zwift-Controller Hoch + Runter 3 s gemeinsam halten, mit Z oder dem Knopf „Watt-Lock“ ein und aus. Aktiv: Schloss und farbiger Rahmen an der Zielbox. Ein Wert gilt erst, wenn der Trainer ihn bestätigt („Trainer übernimmt …“).",
    related: ["physics", "intensity", "devices"],
  },
  {
    id: "devices", title: "Kompatible Geräte: Trainer, Controller, Pulsmesser", group: "fahren",
    short: "RideApp spricht die offenen Bluetooth-Standards – damit laufen fast alle aktuellen smarten Trainer, Pulsmesser und die Zwift-Controller.",
    body: [
      { p: "Trainer: Das Protokoll wird beim Verbinden erkannt – zuerst FTMS (offener Standard), dann Tacx FE-C über Bluetooth, dann das Wahoo-Protokoll älterer KICKR, zuletzt reine Leistungsmessung (Cycling Power)." },
      { list: [
        "FTMS (ERG + Strecke): Wahoo KICKR / KICKR CORE / KICKR SNAP / KICKR MOVE / KICKR BIKE (Firmware ab 2020), Zwift Hub, Tacx NEO 2T/Flux 2/Flow (aktuelle Firmware), Elite Suito/Direto/Justo/Avanti, Saris H3/M2, JetBlack, Wattbike Atom, Magene, Van Rysel D500, ThinkRider u. v. m.",
        "Wahoo-Protokoll (ERG + Strecke): ältere KICKR, KICKR SNAP und KICKR CORE ohne FTMS-Firmware.",
        "Tacx FE-C über Bluetooth (ERG + Strecke): ältere Tacx NEO, Flux, Vortex, Genius, Bushido.",
        "Nur Leistung: Leistungsmesser (Pedale, Kurbel, Nabe) und Trainer ohne Steuerung – Watt, Trittfrequenz und Tempo werden aufgezeichnet, Ziele aber nicht am Trainer eingestellt.",
      ] },
      { p: "Controller: Zwift Click, Zwift Play (beide Seiten), Zwift Ride und Click v2 – plus die Tastatur. Pulsmesser: jedes Gerät mit dem Bluetooth-Herzfrequenz-Standard (Garmin-Uhren mit „Herzfrequenz übertragen“, Garmin HRM, Polar H9/H10/Verity Sense, Wahoo TICKR, Coros, Suunto, Scosche, Whoop mit Broadcast)." },
    ],
    inApp: "Verbindungs-Symbol oben rechts: je Rolle ein Platz. Das erkannte Protokoll steht beim verbundenen Trainer. ANT+ geht im Browser nicht – nur Bluetooth. Andere Trainingsapps (Zwift, Wahoo-App) vorher schließen, weil Trainer nur wenige gleichzeitige Verbindungen erlauben. Ausführlich: docs/GERAETE.md.",
    related: ["erg-sim", "cadence"],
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
      { p: `Warum man am Berg so viel langsamer wird: Mit 250 W (83 kg mit Rad) rollt man in der Ebene etwa ${kmh(0)} km/h, bei 4 % noch ${kmh(0.04)} km/h und bei 7 % nur rund ${kmh(0.07)} km/h – der Hangabtrieb m·g·sin θ frisst den größten Teil der Leistung. Im Fahrbild sind Steigungen deshalb überhöht – sanfte ${de(ELEVATION_EXAGGERATION, 1)}-fach, steile weich begrenzt (scheinbar höchstens ${de(MAX_VISUAL_SLOPE * 100, 0)} %, steiler bleibt sichtbar steiler). Jeder Abschnitt hat dabei die Neigung seiner echten Steigung – dieselbe, mit der Widerstand und Anzeige rechnen, auch bei importierten Strecken: Die Straße steigt als Rampe über das Gelände, ab etwa 5 % geht der Fahrer in den Wiegetritt, und die Höhenvorschau zeigt die nächsten 2 km in Steigungsfarben.` },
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
    id: "workout-files", title: "Trainings aus TrainingPeaks & Co.", abbr: "ZWO/MRC/ERG", group: "training",
    short: "Trainingsdateien anderer Apps werden in % FTP umgerechnet – geplante Einheiten kommen über intervals.icu.",
    body: [
      { p: "Workouts speichert RideApp immer in % FTP. Darum werden fremde Dateien beim Import umgerechnet:" },
      { table: { head: ["Format", "Inhalt", "Umrechnung"], rows: [
        ["ZWO", "Anteil der FTP (0,9)", "× 100 → 90 %; Einfahren steigt, Ausfahren fällt, Intervalle werden Wiederholungen"],
        ["MRC", "Minuten · % FTP", "Punkte → Rampen und gleichmäßige Abschnitte, gleiche Blöcke → Wiederholungen"],
        ["ERG", "Minuten · Watt", "% FTP = Watt ÷ FTP der Datei (ohne Angabe: deine FTP) × 100"],
      ] } },
      { p: `Abschnitte ohne festes Ziel bekommen eines, weil der Trainer im ERG-Modus eine Leistung braucht: „Frei fahren“ ${FREE_RIDE_PERCENT} % FTP, „Maximal“ ${MAX_EFFORT_PERCENT} % FTP.` },
      { p: "TrainingPeaks bietet seine Programmierschnittstelle nur Partnerfirmen an, nicht für den persönlichen Gebrauch. Geplante Einheiten kommen deshalb über intervals.icu: Dort den TrainingPeaks-Kalender verbinden, in RideApp den intervals.icu-Schlüssel hinterlegen." },
    ],
    inApp: "Trainings → „Datei importieren“ (landet unter ⭐ Meine). Home → „Geplant · intervals.icu / TrainingPeaks“: Einheit von heute mit Aufbau und „Geplante Einheit fahren“. Der Schlüssel bleibt verschlüsselt im lokalen Dienst.",
    related: ["intensity", "plans", "ftp"],
  },
  {
    id: "chillies", title: "Anstrengung in Chilis", abbr: "🌶 1–5", group: "training",
    short: "Wie hart sich ein Workout anfühlen wird – Dauer allein macht ein Training nicht schwer.",
    body: [
      { formula: "Score = 6 × verbrauchte Kapazität + 9 × max(0; härteste 20 min − 0,55)" },
      { p: "Chilis aus dem Score: unter 1,5 → 1 · unter 3,5 → 2 · unter 5,5 → 3 · unter 8 → 4 · sonst 5. Die verbrauchte Kapazität vergleicht die Zeit in jeder Intensität damit, wie lange du sie in einer Einheit höchstens durchhältst (an der FTP gut eine Stunde, bei 65 % neun Stunden). Die härtesten 20 min zählen als Normalized Power im Verhältnis zur FTP. Beispiele: 3 h Grundlage 2, 2 × 20 min Schwelle 4, 4 × 4 min VO2max 5 Chilis." },
    ],
    inApp: "Auf jeder Workout-Karte, im Filter „Anstrengung“ und in der Vorschau. Berechnet aus dem geplanten Verlauf, daher unabhängig von deiner FTP.",
    related: ["tss", "if"],
  },
  {
    id: "categories", title: "Kategorien im Tagebuch", group: "training",
    short: "Jede Fahrt bekommt automatisch eine Trainingsart – nach festen, nachvollziehbaren Regeln.",
    body: [
      { p: "Gezählt wird, wie viel Zeit du insgesamt in jeder Intensität verbracht hast – auch in Stücken. Gerechnet wird mit der über 30 s geglätteten Leistung, damit Kuppen und Antritte nicht zählen. Geprüft wird von hart nach locker; die erste Stufe mit genug Zeit gewinnt:" },
      { list: [
        "Training mit benannter Art (z. B. Sweet Spot), zu mindestens 80 % wie geplant gefahren (Intensität 90–110 %): Art des Trainings. Rennen, Berge und eigene Trainings zählen so, wie du sie gefahren bist",
        "FTP-Test: nur, wenn du ihn als Test gefahren bist",
        "VO2max: viele kurze Intervalle über 110 % FTP mit kurzen Pausen",
        "Anaerob/Sprint: mindestens 3 harte Antritte (Ø ab etwa 130 % FTP) mit langen Pausen, die einen spürbaren Teil der Fahrt ausmachen",
        ...LEVELS.map((l) => `${CATEGORY_LABELS[l.category]}: mindestens ${l.minSec / 60} min ab ${Math.round(l.from * 100)} % FTP und ${Math.round(l.share * 100)} % der Fahrzeit`),
        "Erholung: IF unter 0,60",
        "Gemischt: sehr wechselhaft (VI ab 1,2, IF ab 0,70), ohne dass eine Intensität überwiegt",
        "sonst: Grundlage",
      ] },
      { p: "Ohne Leistungsmesser geschätzte Outdoor-Leistung wird stärker geglättet und nie als VO2max oder Sprint gewertet: Spitzen sind dort Rechenfehler." },
    ],
    inApp: "Die Begründung steht im Fahrt-Detail (z. B. „39 min ab 95 % FTP“). Passt die Art nicht, kannst du sie dort selbst wählen; „Automatisch bestimmen“ setzt sie zurück.",
    related: ["power-zones", "if"],
  },
  {
    id: "polarized", title: "Intensitätsverteilung (80/20)", group: "training",
    short: "Erfolgreiche Ausdauersportler trainieren den Großteil locker und nur einen kleinen Teil wirklich hart.",
    body: [
      { p: "Studien an Spitzenathleten zeigen eine typische Verteilung: etwa 80 % der Einheiten locker (unter der ersten Laktatschwelle, Z1–Z2), etwa 20 % hart (Schwelle und darüber), wenig im mittleren Bereich. „Pyramidal“ heißt: viel locker, etwas Tempo/Sweet Spot, wenig sehr hart. Beide Modelle funktionieren besser als dauerhaft „mittelhart“." },
      { p: "Stand der Forschung: Eine Metaanalyse (Oliveira et al. 2024, 17 Studien) fand für polarisiertes Training einen Vorteil bei der VO2peak – vor allem in Blöcken unter 12 Wochen und bei gut Trainierten; bei Leistungstests war kein Modell klar überlegen. Eine Netzwerk-Metaanalyse mit Einzeldaten (Rosenblat et al. 2025) deutet an: Wettkampfsportler profitieren eher von polarisiert, Freizeitsportler eher von pyramidal. Wichtiger als das Modell sind Umfang, Regelmäßigkeit und dass die lockeren Tage wirklich locker sind." },
    ],
    inApp: "Auswertung → Zeit in Zonen zeigt deine Verteilung. Der Plan „Polarisiert 80/20“ folgt diesem Prinzip: locker oder richtig hart, kaum Mittelbereich.",
    sources: [SEILER, STOEGGL, OLIVEIRA, ROSENBLAT], related: ["power-zones", "plans", "zone2", "vo2-intervals"],
  },
  {
    id: "plans", title: "Trainingspläne: Aufbau, Suche, Anpassung", group: "training",
    short: "Aufbauwochen mit steigender Belastung, dann eine Entlastungswoche – angepasst an das, was du wirklich gefahren bist.",
    body: [
      { p: "Training wirkt durch Belastung plus Erholung (Superkompensation). Ein Mesozyklus aus drei Aufbauwochen und einer Entlastungswoche (Einsteiger 2:1) setzt steigende Reize und gibt dem Körper Zeit, sich anzupassen. Harte Tage liegen nicht direkt hintereinander." },
      { p: "Vor einem Event folgt die Zuspitzung: etwa halber Umfang, kurze intensive Reize bleiben. Eine Metaanalyse fand die größte Wirkung bei 41–60 % weniger Umfang über rund zwei Wochen (Bosquet et al. 2007)." },
      { list: [
        "verpasst oder stark ermüdet → die nächsten Wochen werden leichter bzw. eine Entlastung wird vorgezogen",
        "alles geschafft, Form ok, Intervalle im Ziel → eine Stufe anspruchsvoller",
        "Intensität oft heruntergestellt oder deutlich härter empfunden als üblich → keine Steigerung, bei Häufung leichter",
        "Pause (krank, Urlaub, keine Zeit): nichts gilt als verpasst, der Plan rückt nach hinten. Nach vier Krankheitstagen oder zehn Tagen Pause beginnt er mit einer leichten Woche. Ein Termin bleibt stehen.",
        "Einheit verschieben: innerhalb der Woche; liegt dort schon eine, tauschen beide. Die App warnt vor zwei harten Tagen hintereinander.",
      ] },
    ],
    inApp: `Trainings → Pläne: 35 Vorlagen und ein Plan-Finder, der nach Ziel, Tagen, Zeit und Termin sucht und den Plan zuschneidet. Die nächste Einheit steht auf Home und – mit „Statistik am Handy“ – auch in der Web-Ansicht, mit Erinnerung per Kalenderdatei. Pläne „nach“ einem Profi übertragen öffentlich bekannte Prinzipien, es sind keine Originalpläne. Die Regeln sind bewusst einfach und nachvollziehbar (keine Blackbox) – Details in docs/TRAINING.md.`,
    related: ["tsb", "polarized", "rpe", "week-goals", "detraining"],
  },
  {
    id: "rpe", title: "Anstrengungsempfinden nach der Fahrt", abbr: "RPE", group: "training",
    short: "Wie hart war es wirklich? Eine Zahl von 1 bis 10 – sie zeigt, was Watt und Puls nicht sehen.",
    body: [
      { p: "RPE (Rate of Perceived Exertion) ist dein eigenes Urteil: 1 = sehr leicht, 5 = anstrengend, 7 = hart, 10 = alles gegeben. Zusammen mit der Dauer beschreibt es die Belastung ähnlich gut wie die Herzfrequenz (Foster et al. 2001)." },
      { p: "Aussagekräftig ist die Abweichung: Fühlt sich eine Grundlageneinheit (üblich: 3) wie eine 6 an, stimmt etwas nicht – zu wenig Schlaf, zu wenig gegessen, ein Infekt oder eine zu hohe FTP." },
    ],
    inApp: "Direkt nach der Fahrt und im Fahrt-Detail, mit Notiz. Ab 9 gilt der Tag als hart, morgen kommt etwas Lockeres. Fühlen sich Plan-Einheiten mindestens zwei Stufen härter an als üblich, steigert der Plan nicht weiter. Die Angabe bleibt auf deinem Rechner (und in deiner Sicherung).",
    sources: [FOSTER], related: ["plans", "recovery", "ftp"],
  },
  {
    id: "compare", title: "Gleiche Trainings vergleichen", group: "training",
    short: "Nur bei gleichem Intensitätsverlauf liegen die Intervalle übereinander – dann zeigen Leistung, Puls und Trittfrequenz, ob du besser geworden bist.",
    body: [
      { p: "Zwei verschiedene Einheiten gegenüberzustellen sagt wenig: Andere Intervalle ergeben andere Werte. Die App sucht deshalb Fahrten mit gleichem Intensitätsverlauf in % FTP – egal wie sie heißen, mit welcher FTP sie gefahren wurden und ob sie aus RideApp oder Zwift stammen. Beginnt eine Aufzeichnung bis zu 90 s später, rückt die App sie zurecht." },
      { p: "Als gleich gelten Fahrten, die im Mittel höchstens 6 Prozentpunkte der FTP voneinander abweichen (in den Belastungen höchstens 7) und ähnlich lang sind. Etwas größere Abweichungen stehen als „ähnlich“ darunter und sind nicht von selbst dabei." },
      { p: "Verglichen wird die App jeden Belastungsblock einzeln – Leistung, Puls und Trittfrequenz zusammen." },
      { list: [
        "gleiche Leistung, weniger Puls → fitter geworden",
        "mehr Leistung, Puls steigt im gleichen Maß → härter gefahren, nicht effizienter",
        "weniger Leistung, mehr Puls → an dem Tag fehlte die Frische",
        "höhere Trittfrequenz entlastet die Muskeln und hebt den Puls etwas",
      ] },
    ],
    inApp: "Tagebuch: „⇄“ vor der Fahrt – die Zahl nennt die Fahrten mit gleichem Verlauf – oder „Vergleichen“ im Fahrt-Detail. Alle gleichen sind sofort gewählt (höchstens 8); Antippen nimmt eine heraus oder wieder dazu.",
    related: ["hr-drift", "cadence", "bests"],
  },
  // ---------------- Trainingslehre & Studien ----------------
  {
    id: "adaptation", title: "Belastung, Erholung, Anpassung", group: "lehre",
    short: "Fit wird man nicht im Training, sondern in der Erholung danach – wenn Reiz und Pause zusammenpassen.",
    body: [
      { p: "Jede Einheit ermüdet zuerst. In der Erholung baut der Körper mehr auf als vorher (Mitochondrien, Kapillaren, Blutvolumen, Enzyme). Das Fitness-Ermüdungs-Modell (Banister) beschreibt das als zwei Kurven: Fitness steigt langsam und bleibt lange, Ermüdung steigt schnell und klingt schnell ab – Leistung ≈ Fitness − Ermüdung." },
      { list: [
        "Progression: Der Reiz muss langsam wachsen (Umfang, dann Intensität), sonst stagniert die Anpassung.",
        "Spezifität: Man wird besser in dem, was man trainiert – Berg, lange Dauer, Sprints.",
        "Individualität: Auf dasselbe Programm reagieren Menschen sehr unterschiedlich (Bouchard & Rankinen 2001). Es gibt kaum „Non-Responder“, aber große Unterschiede im Tempo der Anpassung.",
        "Reversibilität: Was nicht genutzt wird, geht zurück (siehe Trainingspause).",
        "Äußere und innere Last: Watt und Dauer (außen) sind nicht dasselbe wie die Beanspruchung (innen: HF, Gefühl). Beides zusammen zeigt, wie eine Einheit wirkt (Impellizzeri et al. 2019).",
      ] },
    ],
    inApp: "Fitness (CTL) und Ermüdung (ATL) sind genau diese beiden Kurven, die Form (TSB) ist ihre Differenz. Pläne steigern die Last schrittweise mit Entlastungswochen; Sterne und Gefühl nach der Fahrt zeigen die innere Seite.",
    sources: [BANISTER, BOUCHARD, IMPELLIZZERI], related: ["ctl", "atl", "tsb", "plans", "detraining"],
  },
  {
    id: "zone2", title: "Grundlagenausdauer und „Zone 2“", abbr: "Z2", group: "lehre",
    short: "Viel lockeres Fahren knapp unter der ersten Schwelle – das Fundament, aber kein Wundermittel.",
    body: [
      { p: "Lange lockere Einheiten erhöhen Mitochondriendichte, Kapillarisierung und Fettverbrennung (Holloszy & Coyle 1984) – bei geringer Ermüdung, also in großer Menge möglich. Darum fahren Profis den Großteil ihrer Stunden so." },
      { p: "Was „Zone 2“ genau ist, ist nicht einheitlich definiert. Ein Expertengremium (Sitko et al. 2025) legt sie knapp unter die erste Laktat- bzw. Ventilationsschwelle (LT1/VT1) und empfiehlt für Profis Einheiten über 2 Stunden – kontinuierlich oder mit kurzen Wechseln." },
      { p: "Die Gegenposition (Storoschuk et al. 2025): Für Menschen mit wenig Zeit ist Zone 2 nicht die beste Intensität für Mitochondrien und Fettstoffwechsel – höhere Intensitäten wirken pro Minute stärker (MacInnis & Gibala 2017). Fazit: Wer 3–5 Stunden pro Woche hat, kombiniert Grundlage mit Intervallen; wer viel fährt, braucht viel Grundlage, damit die harten Einheiten gelingen." },
    ],
    inApp: `Z2 = ${zoneRange(2)}. Kollektion „Grundlage“ (30 min bis 4 h, auch mit Sprints, Kraftblöcken, hoher Kadenz). Die erste Schwelle liegt individuell meist bei etwa 70–80 % FTP, also am oberen Rand von Z2 – wer es genau will, misst sie im Labor.`,
    sources: [HOLLOSZY, SITKO, STOROSCHUK, MACINNIS], related: ["power-zones", "polarized", "thresholds", "durability"],
  },
  {
    id: "thresholds", title: "Schwellen: LT1, LT2, Critical Power und FTP", abbr: "LT / CP", group: "lehre",
    short: "Zwei Übergänge teilen die Belastung in drei Bereiche – FTP ist eine praktische Näherung an den oberen.",
    body: [
      { list: [
        "Moderat (unter LT1/VT1): Laktat bleibt nahe Ruhewert, stundenlang durchhaltbar.",
        "Schwer (zwischen LT1 und LT2/CP): Laktat und Sauerstoffaufnahme stabilisieren sich auf höherem Niveau – lange, aber nicht endlos.",
        "Sehr schwer (über CP): kein Gleichgewicht mehr, die Sauerstoffaufnahme steigt bis zur VO2max, Abbruch nach Minuten. Der Vorrat darüber heißt W′ (einige kJ).",
      ] },
      { p: "Die Grenze zwischen „schwer“ und „sehr schwer“ ist der maximale metabolische Gleichgewichtszustand – am besten beschrieben durch die Critical Power (Jones et al. 2019; Poole et al. 2016)." },
      { p: "FTP („eine Stunde maximal“, praktisch 95 % des 20-min-Tests) liegt meist in der Nähe, ist aber nicht identisch: Je nach Person liegt sie einige Prozent über oder unter Laktatschwelle und CP (Borszcz et al. 2018). Für Zonen reicht das – für sehr lange Intervalle an der Schwelle lohnt sich etwas Vorsicht." },
    ],
    inApp: "RideApp rechnet mit FTP (Zonen, IF, TSS). Bestwerte über 3–20 min im Profil zeigen deine Leistungskurve; die FTP bestimmst du mit den Tests der Kollektion „FTP-Tests“ (20 min, Rampe).",
    sources: [JONES_MMSS, POOLE_CP, BORSZCZ, ALLEN_COGGAN], related: ["ftp", "bests", "zone2", "vo2-intervals"],
  },
  {
    id: "vo2-intervals", title: "VO2max-Intervalle", abbr: "VO2", group: "lehre",
    short: "Möglichst viele Minuten nahe der maximalen Sauerstoffaufnahme – kurz-lang oder lang, ein- bis zweimal pro Woche.",
    body: [
      { p: "Der Reiz entsteht durch Zeit nahe der VO2max (≥ 90 %). Intervalle machen diese Zeit möglich, weil die Pausen den Abbruch hinauszögern (Buchheit & Laursen 2013)." },
      { list: [
        "Lange Intervalle: 4 × 4 min bei ~90–95 % HFmax mit 3 min Pause – klassisch und gut belegt (Helgerud et al. 2007).",
        "Kurze Intervalle: 30 s hart / 15 s locker in 3 Serien à 13 Wiederholungen – bei Elite-Radfahrern bessere Ergebnisse als gleich harte 5-min-Intervalle (Rønnestad et al. 2020).",
        "Blockperiodisierung: eine Woche mit 5 harten Einheiten, danach überwiegend locker – bei Trainierten wirksamer als dieselben Einheiten über Wochen verteilt (Rønnestad et al. 2014).",
      ] },
      { p: "Mehr ist nicht besser: Nach 2–3 Wochen mit vielen VO2-Einheiten braucht es Entlastung, sonst sinkt die Qualität. Der erste Block bringt meist am meisten." },
    ],
    inApp: `Kollektion „VO2max“ (30/15 nach Rønnestad, 30/30 nach Billat, 4 × 4, harter Start 5 × 5), Plan „VO2max-Block“ mit harter erster Woche. Zone Z5 = ${zoneRange(5)}.`,
    sources: [BUCHHEIT, HELGERUD_4X4, RONN_3015, RONN_BLOCK], related: ["power-zones", "polarized", "thresholds", "plans"],
  },
  {
    id: "durability", title: "Ermüdungsresistenz (Durability)", group: "lehre",
    short: "Wie viel Leistung nach Stunden im Sattel noch übrig ist – entscheidet lange Rennen und Gran Fondos.",
    body: [
      { p: "Klassische Werte (FTP, VO2max) werden ausgeruht gemessen. In langen Rennen zählt aber, was nach 2–4 Stunden noch geht. Diese Ermüdungsresistenz unterscheidet Fahrer mit ähnlicher FTP deutlich (Maunder et al. 2021); bei Profis war sie mit der Fettverbrennung und einer hohen ersten Schwelle verbunden (Spragg et al. 2023)." },
      { p: "Neuere Studien (2024/25) zeigen: Nicht nur die Menge, sondern die Intensität der Vorbelastung zählt – Arbeit oberhalb der Critical Power senkt die spätere Leistung schon nach deutlich weniger Kilojoule als lockeres Fahren. Typisch sind 10–20 % Leistungsverlust nach einigen kJ pro kg Körpergewicht harter Vorbelastung." },
      { formula: "Leistungsverlust (%) = (frischer Bestwert − Bestwert nach x kJ/kg) ÷ frischer Bestwert × 100" },
    ],
    inApp: "Kollektion „Ermüdungsresistenz“: harte Blöcke am Ende langer Einheiten. Lange Grundlage (2,5–4 h) und gute Verpflegung sind die Basis. Prüfen: Die Tabelle „Leistung in Ermüdung“ im Track Record und im Fahrt-Detail zeigt deine besten 1, 5 und 20 min nach 1.000, 1.500, 2.000 und 2.500 kJ neben dem frischen Wert.",
    sources: [MAUNDER, SPRAGG], related: ["zone2", "work", "fueling", "thresholds"],
  },
  {
    id: "taper", title: "Tapering vor dem Wettkampf", group: "lehre",
    short: "Vor dem Ziel: Umfang deutlich runter, Intensität halten – dann ist die Form am höchsten.",
    body: [
      { p: "Eine Metaanalyse (Bosquet et al. 2007) fand den größten Effekt bei einem Taper von etwa 2 Wochen, in dem der Umfang um 41–60 % sinkt, die Intensität und die Häufigkeit der Einheiten aber gleich bleiben. Typischer Gewinn: einige Prozent Leistung – genug für eine neue Bestzeit." },
      { list: [
        "Umfang schrittweise reduzieren (z. B. −20 %, −40 %, −60 %), nicht abrupt aufhören.",
        "Kurze harte Reize behalten (z. B. 3 × 1 min Z5), sonst geht die Spritzigkeit verloren.",
        "Am Tag vorher: locker mit kurzen Öffnern.",
        "Zu lang ist auch schlecht: Nach 3–4 Wochen beginnt der Abbau (Mujika & Padilla 2003).",
      ] },
    ],
    inApp: "Die Form (TSB) steigt im Taper über +5 („Frisch“), am Wettkampftag gern auf +10 bis +25; darüber verliert man schon Fitness. Trainings „Vorbelastung 40 min“ (Kollektion Rennsimulation) für den Tag davor.",
    sources: [BOSQUET, MUJIKA_TAPER], related: ["tsb", "ctl", "detraining", "plans"],
  },
  {
    id: "detraining", title: "Trainingspause und Formverlust", group: "lehre",
    short: "Nach 2–4 Wochen ohne Training sinkt die Ausdauer spürbar – mit wenig, aber intensivem Training lässt sie sich halten.",
    body: [
      { p: "Ohne Training sinken zuerst Blutvolumen und Schlagvolumen, später die Enzyme in den Muskeln. Nach 2–4 Wochen Pause gehen Trainierten typischerweise 4–14 % VO2max verloren (Mujika & Padilla 2000). Kurze Pausen von wenigen Tagen schaden nicht – oft im Gegenteil." },
      { p: "Erhalten statt aufbauen: Mit deutlich weniger Umfang (etwa ein Drittel) bleibt die Form erstaunlich lange stabil, solange die Intensität bleibt – zwei kurze Einheiten mit harten Abschnitten pro Woche reichen dafür." },
    ],
    inApp: `Die Fitness (CTL) fällt mit einer Zeitkonstante von ${CTL_DAYS} Tagen: nach 2 Wochen Pause auf etwa ${ctlAfterBreak(14)} %, nach 4 Wochen auf ${ctlAfterBreak(28)} %. Plan „Wiedereinstieg“ startet zwei Stufen leichter.`,
    sources: [MUJIKA_DETRAIN], related: ["ctl", "adaptation", "taper"],
  },
  {
    id: "strength", title: "Krafttraining und niedrige Kadenz", group: "lehre",
    short: "Schweres Krafttraining verbessert Tretökonomie und Sprint – niedrige Kadenz auf dem Rad ist kein vollwertiger Ersatz.",
    body: [
      { p: "Zwei Einheiten pro Woche mit schweren Gewichten (4–10 Wiederholungen, Kniebeuge, Beinpresse, einbeinige Übungen) über 10–12 Wochen verbessern bei Radfahrern Ökonomie, Leistung am Ende langer Fahrten und Sprint – ohne nennenswerte Gewichtszunahme, wenn Ausdauertraining parallel läuft (Rønnestad & Mujika 2014). In der Saison hält eine Einheit pro Woche den Effekt." },
      { p: "Training mit erzwungen niedriger Kadenz (50–70 U/min) gilt oft als „Kraft auf dem Rad“. Eine systematische Übersicht fand aber keinen klaren Vorteil gegenüber freier Kadenz (Hansen & Rønnestad 2017). Es schadet nicht und bereitet auf steile Anstiege vor – ersetzt aber kein Krafttraining." },
    ],
    inApp: "Kollektion „Climb Academy“ (Kraftausdauer, niedrige Kadenz, Bergsimulationen) und „Kadenz & Technik“. Krafttraining selbst zeichnet RideApp nicht auf.",
    sources: [RONN_STRENGTH, HANSEN_CAD], related: ["cadence", "durability", "bests"],
  },
  {
    id: "recovery", title: "Erholung, Schlaf und HRV", group: "lehre",
    short: "Schlaf ist das wirksamste Erholungsmittel; die Herzfrequenzvariabilität zeigt, wie gut der Körper mitkommt.",
    body: [
      { p: "Sportler brauchen eher 8–10 Stunden Schlaf als 7. Schlafmangel senkt Ausdauerleistung, Motivation und Immunabwehr und erhöht die gefühlte Anstrengung (Expertenkonsens, Walsh et al. 2021)." },
      { p: "Die Herzfrequenzvariabilität (HRV, z. B. morgens im Liegen) spiegelt den Zustand des vegetativen Nervensystems. Im Trend über 7 Tage betrachtet zeigt sie, ob die Belastung passt (Plews et al. 2013). HRV-gesteuertes Training (hart nur bei normaler HRV) war in einer Metaanalyse etwas wirksamer als ein fester Plan – der Vorteil ist aber klein (Manresa-Rocamora et al. 2021)." },
      { list: [
        "Lockere Tage wirklich locker (Z1–Z2), harte Tage nicht direkt hintereinander.",
        "Warnzeichen: Ruhepuls dauerhaft erhöht, HRV im 7-Tage-Mittel deutlich unter normal, schlechter Schlaf, Watt bei gewohnter HF sinken.",
      ] },
    ],
    inApp: "Form (TSB) unter −30 = „Hohes Risiko“. Kollektion „Erholung“ (20–60 min unter 55 % FTP). Die Tages-Empfehlung auf Home schlägt nach mehr als 100 TSS am Vortag oder bei Form unter −30 Erholung vor, bei Form unter −20 oder nach einer harten Einheit in den letzten 48 h Grundlage.",
    sources: [WALSH_SLEEP, PLEWS, MANRESA], related: ["tsb", "atl", "adaptation", "hr-zones"],
  },
  {
    id: "heat", title: "Indoor-Training und Hitze", group: "lehre",
    short: "Drinnen fehlt der Fahrtwind – der Körper wird wärmer, das Herz schlägt schneller, die Watt fühlen sich härter an.",
    body: [
      { p: "Bei 30 km/h kühlt draußen der Fahrtwind. Indoor muss der Körper mehr Blut in die Haut schicken, die Herzfrequenz steigt bei gleicher Leistung (kardiovaskulärer Drift), die gefühlte Anstrengung ebenso (Périard et al. 2021)." },
      { list: [
        "Großer Ventilator von vorn, Raum möglichst kühl (16–18 °C).",
        "Schweißverlust indoor 0,5–1,5 l pro Stunde – trinken nach Plan, bei viel Schweiß mit Natrium.",
        "HF-Zonen indoor können höher liegen als draußen: Leistung ist der verlässlichere Maßstab.",
      ] },
      { p: "Gezielt eingesetzt ist Hitze ein Trainingsreiz: Fünf Wochen Hitzetraining (5 × 1 h pro Woche bei 38 °C) erhöhten bei Elite-Radfahrern die Hämoglobinmasse um rund 5 % (Rønnestad et al. 2021) – ähnlich wie ein Höhentrainingslager. Nur gesund, gut hydriert und schrittweise." },
    ],
    inApp: "Verpflegungsplan mit Trinkmenge nach Schweißrate (Profil). Im Tagebuch HF und Watt nebeneinander – steigt die HF bei gleichen Watt über die Fahrt, ist das oft Wärme.",
    sources: [PERIARD, RONN_HEAT], related: ["fueling", "hr-zones", "recovery"],
  },
  {
    id: "carb-periodization", title: "Kohlenhydrate periodisieren", group: "lehre",
    short: "Viel Energie für harte und lange Einheiten, weniger an lockeren Tagen – „Fuel for the work required“.",
    body: [
      { p: "Mit wenig Glykogen trainiert verstärken sich einige Anpassungen im Muskel („train low“). Gleichzeitig leiden harte Einheiten darunter. Das Konzept „Fuel for the work required“ (Impey et al. 2018) verbindet beides: Kohlenhydrate dorthin, wo die Qualität zählt." },
      { list: [
        "Intervalle, Rennen, lange Ausfahrten: vorher gut essen, während der Fahrt nach Plan (60–120 g/h je nach Dauer und Darm).",
        "Lockere, kurze Einheiten: ohne Kohlenhydrate unterwegs möglich.",
        "„Train low“ nur gezielt und selten – nie vor wichtigen harten Einheiten, nicht bei Gewichtsverlust-Druck oder Essstörungs-Risiko.",
        "Nach der Fahrt: Kohlenhydrate und 20–40 g Eiweiß beschleunigen die Erholung, besonders bei zwei Einheiten am Tag.",
      ] },
    ],
    inApp: "Der Verpflegungsplan richtet sich nach Dauer und Intensität (IF): lockere Einheiten bekommen wenig oder nichts, lange harte viel – Obergrenze nach deiner Darmverträglichkeit im Profil.",
    sources: [IMPEY, JEUKENDRUP, PODLOGAR], related: ["fueling", "work", "durability"],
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
      { p: "Neuere Studien gehen höher: Mit Maltodextrin + Fruktose wurden bei trainierten Radfahrern 120 g/h gut vertragen und mehr davon verbrannt als bei 90 g/h (Podlogar et al. 2022) – die körpereigenen Speicher wurden dabei aber nicht stärker geschont. 120 g/h ist deshalb etwas für lange, harte Rennen und einen trainierten Darm, nicht für jede Ausfahrt." },
    ],
    inApp: "Plan auf jeder Karte, im Fahrbild rechts, Erinnerung zur Einnahmezeit (quittieren mit A bzw. Leertaste). Obergrenze nach deiner Darmverträglichkeit im Profil. Richtwerte, keine medizinische Beratung.",
    sources: [JEUKENDRUP, PODLOGAR], related: ["work", "atl", "carb-periodization"],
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
    short: "Belohnung für jede echte Fahrt – aus Arbeit, Dauer und Belastung, mit Bonus für gefahrene Plan-Einheiten.",
    body: [
      { list: ["5 Tropfen je kJ Arbeit", "100 Tropfen je 3 min Fahrzeit", "50 Tropfen je TSS-Punkt", "Bonus: 1.500 Tropfen, wenn du eine Plan-Einheit wie geplant fährst – egal ob locker oder hart"] },
      { p: "Beispiel: 1 h, 600 kJ, 60 TSS → 3.000 + 2.000 + 3.000 = 8.000 Tropfen, als Plan-Einheit 9.500. Harte Zeit gibt keinen Extra-Bonus: Wer an lockeren Tagen locker fährt, trainiert richtig und soll nichts verlieren. Ältere Fahrten behalten ihre Tropfen." },
    ],
    inApp: "Nach jeder Fahrt in der Bilanz, Aufschlüsselung im Fahrt-Detail. Die Tropfen aller Fahrten zusammen ergeben dein Level.",
    related: ["levels", "tss", "work"],
  },
  {
    id: "week-goals", title: "Wochenziel und Challenges", group: "motivation",
    short: "Läuft ein Trainingsplan, gibt er die Ziele der Woche vor – sonst richten sie sich nach deinen letzten vier Wochen.",
    body: [
      { list: [
        "Mit Plan: Wochenziel = 95 % der geplanten Minuten. Die Challenges sind die Plan-Einheiten, der Umfang und die längste Einheit – in Entlastungswochen stattdessen wirklich lockere Fahrten.",
        "Ohne Plan: dein eigenes Wochenziel und drei Challenges, etwa 5 % über deinem Schnitt. Jede vierte Woche liegt bei 80 %, damit du dich erholst.",
        "Plan pausiert: kein Wochenziel, keine Challenges – eine Pause ist keine verpasste Woche.",
      ] },
    ],
    inApp: "Home, Bilanz nach der Fahrt und Track Record. Das eigene Wochenziel stellst du im Profil unter Einstellungen ein.",
    related: ["plans", "drops", "recovery"],
  },
  {
    id: "levels", title: "Level und Titel", group: "motivation",
    short: "Gesammelte Tropfen bringen dich durch 50 Level – am Anfang schnell, später langsamer.",
    body: [
      { formula: "Tropfen für Level k → k+1 ≈ 100 × (50 + 10 × (k − 1)^1,5), auf 500 gerundet" },
      { p: "Von Level 1 auf 2 braucht es 5.000 Tropfen (weniger als eine mittlere Trainingsstunde), später wachsen die Schritte progressiv. Mit den Leveln kommen Trikots, Brillen, Socken, Muster, Farben und Räder in der Garage dazu." },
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
