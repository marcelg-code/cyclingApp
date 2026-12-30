import { BIKE_TYPES, FRAME_FINISHES, type Bike, type BikeType, type FrameFinish, type TyreId, type WheelsetId } from "./bike";

/**
 * Optik der Raeder fuer Garage (Seitenansicht) und Fahrbild (von hinten).
 * Rein beschreibend: Typ legt Rahmenform, Lenker und Anbauteile fest,
 * die Garage-Einstellungen (Laufraeder, Reifen, Position, Farbe) sind sichtbar.
 */
export type BarStyle = "drop" | "flare" | "flat" | "riser" | "aero";
export type FrameShape = "classic" | "compact" | "aero" | "sloping" | "step" | "tt";

export interface BikeVisual {
  /** Rahmenfarbe (Vorlage) */
  frame: string;
  /** Akzentfarbe (Schriftzug, Felgenflanke) */
  accent: string;
  frameShape: FrameShape;
  bar: BarStyle;
  /** Rohrstaerke relativ (1 = Rennrad) */
  tube: number;
  fenders: boolean;
  rack: boolean;
  suspension: boolean;
  /** Muffen/Chromteile (Stahlrahmen) */
  lugs: boolean;
}

export const BIKE_VISUALS: Record<BikeType, BikeVisual> = {
  road: { frame: "#e5304a", accent: "#f5f7fb", frameShape: "compact", bar: "drop", tube: 1, fenders: false, rack: false, suspension: false, lugs: false },
  aero: { frame: "#d5dbe6", accent: "#3da5ff", frameShape: "aero", bar: "drop", tube: 1.45, fenders: false, rack: false, suspension: false, lugs: false },
  tt: { frame: "#f6d32d", accent: "#11151c", frameShape: "tt", bar: "aero", tube: 1.5, fenders: false, rack: false, suspension: false, lugs: false },
  gravel: { frame: "#5f7f52", accent: "#e8c07d", frameShape: "sloping", bar: "flare", tube: 1.1, fenders: false, rack: false, suspension: false, lugs: false },
  mtb: { frame: "#ff8519", accent: "#11151c", frameShape: "sloping", bar: "riser", tube: 1.35, fenders: false, rack: false, suspension: true, lugs: false },
  city: { frame: "#2f6fb0", accent: "#f5f7fb", frameShape: "step", bar: "riser", tube: 1.15, fenders: true, rack: true, suspension: false, lugs: false },
  superbike: { frame: "#7b2ff7", accent: "#f6d32d", frameShape: "aero", bar: "drop", tube: 1.4, fenders: false, rack: false, suspension: false, lugs: false },
  retro: { frame: "#1f8a7a", accent: "#e9e3d0", frameShape: "classic", bar: "drop", tube: 0.75, fenders: false, rack: false, suspension: false, lugs: true },
};

/** Auswahl fuer die eigene Rahmenfarbe in der Garage. */
export const FRAME_COLORS = [
  "#e5304a", "#ff8519", "#f6d32d", "#33d17a", "#1f8a7a", "#3da5ff", "#2f6fb0", "#7b2ff7", "#e05ab4", "#f5f7fb", "#9aa3b5", "#1f2937",
];

const HEX = /^#[0-9a-fA-F]{6}$/;
/** Nur #rrggbb – alles andere (Namen, Kurzform, CSS-Ausdruecke) wird verworfen. */
export const isFrameColor = (c: unknown): c is string => typeof c === "string" && HEX.test(c);

/** Felgenhoehe relativ zum Radius */
const RIM: Record<WheelsetId, number> = { light: 0.08, standard: 0.09, deep: 0.3, heavy: 0.07 };
/** Reifenbreite in Zeicheneinheiten (Rad-Radius = 32) */
const TYRE: Record<TyreId, number> = { race: 2.4, allround: 2.8, training: 3.1, gravel: 4.3, mtb: 5.6, city: 4.4 };

export interface BikeLook extends BikeVisual {
  type: BikeType;
  rim: number;
  tyre: number;
  /** Aufleger (Zeitfahrrad oder Zeitfahrposition) */
  clipOns: boolean;
  /** Scheibenrad hinten */
  discRear: boolean;
  /** Hoehe des Oberkoerpers im Fahrbild (1 = Bremsgriffe; aufrecht > 1, Aero < 1) */
  torso: number;
  /** Lackierung (Verlauf/Streifen nutzen die Akzentfarbe) */
  finish: FrameFinish;
}

const TORSO: Record<Bike["position"], number> = { upright: 1.12, hoods: 1, drops: 0.93, aero: 0.86, tt: 0.8 };

/** Vollstaendige Optik eines Rads aus der Garage (robust gegen alte oder kaputte Profile). */
export function bikeLook(b: Bike): BikeLook {
  const type: BikeType = b.type in BIKE_TYPES ? b.type : "road";
  const v = BIKE_VISUALS[type];
  const clipOns = v.bar === "aero" || b.position === "tt";
  return {
    ...v,
    type,
    frame: isFrameColor(b.color) ? b.color : v.frame,
    accent: isFrameColor(b.accent) ? b.accent : v.accent,
    finish: typeof b.finish === "string" && b.finish in FRAME_FINISHES ? b.finish : "solid",
    rim: RIM[b.wheels] ?? RIM.standard,
    tyre: TYRE[b.tyres] ?? TYRE.allround,
    clipOns,
    discRear: type === "tt" && b.wheels === "deep",
    torso: TORSO[b.position] ?? 1,
  };
}
