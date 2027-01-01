import type { RideSummary } from "./ride";

/** Feinere Skala: alle Tropfen-Werte ×100 (ein "alter" Tropfen = 100 neue). */
export const DROP_SCALE = 100;

type DropInput = Pick<RideSummary, "workKj" | "durationSec" | "tss" | "powerZoneSec">;
/**
 * Schweisstropfen fuer eine Fahrt (bewusst einfach und nachvollziehbar), je ×100:
 *  - 5 Tropfen je kJ Arbeit (100 je 20 kJ)
 *  - 100 Tropfen je 3 Minuten Fahrzeit
 *  - 50 Tropfen je TSS-Punkt (Intensitaet)
 * Dazu PLAN_BONUS fuer jede wie geplant gefahrene Plan-Einheit – fuer eine lockere genauso viel wie fuer eine harte.
 * Den frueheren Bonus fuer Z4+ gibt es nicht mehr: Die Intensitaet steckt schon im TSS, er belohnte zu viele harte Tage.
 */
export const sweatDrops = (s: DropInput): number => Math.floor(DROP_SCALE * (s.workKj / 20 + s.durationSec / 180 + s.tss / 2));
export const PLAN_BONUS = 15 * DROP_SCALE;
/** Kennzeichen an der Fahrt: nach der heutigen Regel berechnet (aeltere Fahrten behalten ihre Tropfen und damit das Level). */
export const DROP_RULE = 2;
/** Regel bis v1.15: zusaetzlich 100 Tropfen je Minute in Z4 und darueber */
export function sweatDropsV1(s: DropInput): number {
  return Math.floor(DROP_SCALE * (s.workKj / 20 + s.durationSec / 180 + s.tss / 2 + hardMinutes(s)));
}
const hardMinutes = (s: DropInput) => s.powerZoneSec.slice(3).reduce((a, b) => a + b, 0) / 60;

export interface DropBreakdown { label: string; drops: number }

/** Woraus sich die Tropfen einer Fahrt zusammensetzen – nach der Regel, mit der sie berechnet wurden. */
export function sweatDropBreakdown(r: { summary: DropInput; dropRule?: number; planBonus?: number }): DropBreakdown[] {
  const s = r.summary;
  return [
    { label: "Arbeit (5 je kJ)", drops: (DROP_SCALE * s.workKj) / 20 },
    { label: "Dauer (100 je 3 min)", drops: (DROP_SCALE * s.durationSec) / 180 },
    { label: "Intensität (50 je TSS)", drops: (DROP_SCALE * s.tss) / 2 },
    ...(r.dropRule === DROP_RULE ? [] : [{ label: "Bonus Z4+ (100 je min, bis v1.15)", drops: DROP_SCALE * hardMinutes(s) }]),
    ...(r.planBonus ? [{ label: "Plan-Einheit wie geplant", drops: r.planBonus }] : []),
  ];
}

/** 50 Level-Titel. Danach geht es mit "Radsport-Olymp +n" weiter. */
export const LEVEL_TITLES = [
  "Stützradl", "Laufradl", "Sonntagsradler", "Brötchenholer", "Pendler",
  "Kettenöler", "Schlauchwechsler", "Kurbeldreher", "Grundlagen-Gourmet", "Windkanal-Neuling",
  "Rollentrainer-Held", "Tempomacher", "Kadenzkünstler", "Hügelhüpfer", "Sweet-Spot-Sammler",
  "Bergziege", "Windschattenfuchs", "Kehrenkönig", "Schwellenkönig", "Kilometerfresser",
  "Intervall-Ninja", "Watt-Maschine", "Ausreißer", "Gipfelstürmer", "Passbezwinger",
  "Laktat-Tänzer", "Zeitfahr-Ass", "Kapitän", "Bergfloh", "Edelhelfer",
  "Sprintkanone", "Klassiker-Jäger", "Etappenjäger", "Bergwertungs-Held", "Rouleur",
  "Grand-Tour-Finisher", "Kletterkönig", "Weltmeister der Herzen", "Tour-Legende", "Watt-Titan",
  "Kurbelgott", "Alpenkönig", "Unaufhaltsam", "Laktat-Legende", "Asphaltpoet",
  "Kettenblatt-Kaiser", "Ewiger Ausreißer", "Mythos", "Halbgott in Lycra", "Radsport-Olymp",
];

/**
 * Tropfen fuer den Schritt von Level k auf k+1: am Anfang klein (eine mittlere 1-h-Fahrt ≈ 70–90 Tropfen
 * bringt in den ersten Leveln jeweils ein Level), spaeter progressiv groesser: 50 + 10·(k−1)^1,5, auf 5 gerundet.
 */
export const levelStep = (k: number) => DROP_SCALE * 5 * Math.round((50 + 10 * Math.pow(Math.max(0, k - 1), 1.5)) / 5);

const LEVEL_CACHE: number[] = [0, 0];
/** Benoetigte Gesamttropfen, um Level n zu erreichen (Level 1 = 0). */
export function dropsForLevel(n: number): number {
  for (let k = LEVEL_CACHE.length; k <= n; k++) LEVEL_CACHE[k] = LEVEL_CACHE[k - 1]! + levelStep(k - 1);
  return LEVEL_CACHE[Math.max(1, n)]!;
}

export const levelTitle = (n: number) =>
  n <= LEVEL_TITLES.length ? LEVEL_TITLES[n - 1]! : `${LEVEL_TITLES[LEVEL_TITLES.length - 1]} +${n - LEVEL_TITLES.length}`;

export interface LevelInfo {
  level: number;
  title: string;
  /** Tropfen innerhalb des aktuellen Levels */
  into: number;
  /** Tropfen, die das aktuelle Level insgesamt umfasst */
  span: number;
  progress: number;
  toNext: number;
}

export function levelFor(totalDrops: number): LevelInfo {
  let n = 1;
  while (dropsForLevel(n + 1) <= totalDrops) n++;
  const from = dropsForLevel(n), to = dropsForLevel(n + 1);
  return {
    level: n,
    title: levelTitle(n),
    into: totalDrops - from,
    span: to - from,
    progress: (totalDrops - from) / (to - from),
    toNext: to - totalDrops,
  };
}

/** Spass-Einheiten. basis "kcal": Nahrungsaequivalent, "kwh": mechanische Energie. */
export interface FunUnit { id: string; singular: string; plural: string; icon: string; basis: "kcal" | "kwh"; per: number; hint: string }

export const FUN_UNITS: FunUnit[] = [
  { id: "kcal", singular: "kcal", plural: "kcal", icon: "🔥", basis: "kcal", per: 1, hint: "verbrannte Kilokalorien (≈ mechanische kJ)" },
  { id: "brezn", singular: "Brezn", plural: "Brezn", icon: "🥨", basis: "kcal", per: 220, hint: "1 Brezn ≈ 220 kcal" },
  { id: "phone", singular: "Handyladung", plural: "Handyladungen", icon: "🔋", basis: "kwh", per: 0.015, hint: "1 Handyakku ≈ 15 Wh" },
  { id: "hummus", singular: "Hummusbrot", plural: "Hummusbrote", icon: "🥙", basis: "kcal", per: 250, hint: "1 Hummusbrot ≈ 250 kcal" },
  { id: "leberkaes", singular: "Leberkässemmel", plural: "Leberkässemmeln", icon: "🥪", basis: "kcal", per: 450, hint: "1 Leberkässemmel ≈ 450 kcal" },
  { id: "pizza", singular: "Pizzastück", plural: "Pizzastücke", icon: "🍕", basis: "kcal", per: 280, hint: "1 Stück Pizza ≈ 280 kcal" },
  { id: "kettle", singular: "Wasserkocher", plural: "Wasserkocher", icon: "🫖", basis: "kwh", per: 0.093, hint: "1 l Wasser von 20 auf 100 °C ≈ 93 Wh" },
];

export function funUnit(id: string): FunUnit {
  return FUN_UNITS.find((u) => u.id === id) ?? FUN_UNITS.find((u) => u.id === "brezn")!;
}

/** Menge in der Spass-Einheit. kcal ≈ mechanische kJ (Wirkungsgrad ~24 % hebt den Faktor 4,184 auf). */
export function inFunUnit(u: FunUnit, workKj: number): number {
  return u.basis === "kcal" ? workKj / u.per : workKj / 3600 / u.per;
}

/**
 * Berge als Hoehen-Einheit: „Du bist 10× die Zugspitze hochgefahren“. Gerechnet wird mit der Gipfelhoehe ueber dem
 * Meer (wie beim „Everesting“: 8.849 Hm = einmal Everest). Die Seven Summits plus Alpen-Klassiker.
 */
export interface Mountain { id: string; name: string; heightM: number; icon: string; region: string }

export const MOUNTAINS: Mountain[] = [
  { id: "zugspitze", name: "Zugspitze", heightM: 2962, icon: "⛰️", region: "Deutschland" },
  { id: "grossglockner", name: "Großglockner", heightM: 3798, icon: "⛰️", region: "Österreich" },
  { id: "montblanc", name: "Mont Blanc", heightM: 4806, icon: "🏔️", region: "Alpen" },
  { id: "elbrus", name: "Elbrus", heightM: 5642, icon: "🏔️", region: "Europa" },
  { id: "kilimanjaro", name: "Kilimandscharo", heightM: 5895, icon: "🌋", region: "Afrika" },
  { id: "denali", name: "Denali", heightM: 6190, icon: "🏔️", region: "Nordamerika" },
  { id: "aconcagua", name: "Aconcagua", heightM: 6961, icon: "🏔️", region: "Südamerika" },
  { id: "vinson", name: "Mount Vinson", heightM: 4892, icon: "🧊", region: "Antarktis" },
  { id: "puncakjaya", name: "Puncak Jaya", heightM: 4884, icon: "🏔️", region: "Ozeanien" },
  { id: "everest", name: "Mount Everest", heightM: 8849, icon: "🗻", region: "Asien · höchster Berg der Welt" },
];

export function mountain(id: string | undefined): Mountain {
  return MOUNTAINS.find((m) => m.id === id) ?? MOUNTAINS[0]!;
}

/** Wie oft die Hoehenmeter fuer den Berg reichen (z. B. 29.620 Hm → 10× Zugspitze). */
export function inMountains(gainM: number, m: Mountain): number {
  return Math.max(0, gainM) / m.heightM;
}

/** Fortschritt bis zur naechsten vollen Besteigung. */
export function nextAscent(gainM: number, m: Mountain): { done: number; progress: number; remainingM: number } {
  const x = inMountains(gainM, m), done = Math.floor(x);
  return { done, progress: x - done, remainingM: Math.round((done + 1) * m.heightM - Math.max(0, gainM)) };
}

export interface Milestone { km: number; name: string }

export const RIDE_MILESTONES: Milestone[] = [
  { km: 5, name: "Die ersten 5 km" },
  { km: 10, name: "10 km" },
  { km: 20, name: "20 km" },
  { km: 21.1, name: "Halbmarathon" },
  { km: 30, name: "30 km" },
  { km: 42.2, name: "Marathon" },
  { km: 50, name: "50 km" },
  { km: 75, name: "75 km" },
  { km: 100, name: "100 km – metrisches Century" },
  { km: 160.9, name: "Century (100 Meilen)" },
  { km: 200, name: "200 km – Brevet" },
];

export interface MilestoneProgress { name: string; atKm: number; fromKm: number; remainingM: number; progress: number }

/** Naechster Meilenstein. Nach der Liste: alle 50 km ein weiterer. */
export function nextMilestone(km: number, list: Milestone[] = RIDE_MILESTONES): MilestoneProgress {
  const i = list.findIndex((m) => m.km > km);
  let m: Milestone, from: number;
  if (i >= 0) { m = list[i]!; from = i > 0 ? list[i - 1]!.km : 0; }
  else {
    const last = list[list.length - 1]?.km ?? 0;
    const at = last + Math.floor((km - last) / 50 + 1) * 50;
    m = { km: at, name: `${at} km` };
    from = at - 50;
  }
  return { name: m.name, atKm: m.km, fromKm: from, remainingM: (m.km - km) * 1000, progress: (km - from) / (m.km - from) };
}

/** Naechste volle Kilometermarke. */
export function nextKmMark(km: number, step = 1): MilestoneProgress {
  const at = (Math.floor(km / step + 1e-9) + 1) * step;
  return { name: `km ${at}`, atKm: at, fromKm: at - step, remainingM: (at - km) * 1000, progress: (km - (at - step)) / step };
}

/** Langfristige virtuelle Ziele fuer die Gesamtdistanz. */
export const LIFETIME_MILESTONES: Milestone[] = [
  { km: 100, name: "Die ersten 100 km" },
  { km: 260, name: "Einmal um den Bodensee" },
  { km: 500, name: "Alpencross" },
  { km: 1000, name: "1000-km-Club" },
  { km: 1230, name: "Rhein von der Quelle bis zur Mündung" },
  { km: 2850, name: "Die ganze Donau" },
  { km: 3500, name: "Tour de France" },
  { km: 5000, name: "5000-km-Club" },
  { km: 10000, name: "10.000-km-Club" },
  { km: 40075, name: "Einmal um die Erde" },
];
