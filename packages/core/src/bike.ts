import { SIM_DT, airDensity, powerAt, steadySpeed, stepSpeed, type RiderSetup } from "./physics";

/** Ein Rad aus der Garage. Alle Werte physikalisch interpretierbar, Vorlagen je Typ. */
export interface Bike {
  id: string;
  name: string;
  type: BikeType;
  /** Rad inkl. Pedale, Flaschenhalter (kg) */
  weightKg: number;
  wheels: WheelsetId;
  tyres: TyreId;
  position: PositionId;
  drivetrain: DrivetrainId;
  /** Optional eigene Werte statt Vorlage (z.B. aus einem Rolltest/Windkanal) */
  cdaOverride?: number;
  crrOverride?: number;
  /** Eigene Rahmenfarbe (#rrggbb), sonst Farbe der Vorlage – siehe bikeArt.ts */
  color?: string;
  /** Zweite Farbe (#rrggbb) fuer Schriftzug, Verlauf und Streifen */
  accent?: string;
  /** Lackierung: uni, Verlauf (Rahmenfarbe → Akzent) oder Streifen */
  finish?: FrameFinish;
  /** Kilometerstand bei Uebernahme in die Garage (km, die das Rad schon hatte) */
  startKm?: number;
  /** Leistungsmesser am Rad (fuer Outdoor-Fahrten; Standard: keiner). Nur dann zaehlt gemessene Outdoor-Leistung fuer Bestwerte. */
  powerMeter?: boolean;
  /** Letzte Wartung je Punkt als Zaehlerstand (km bzw. Fahrstunden), siehe bikeGarage.ts */
  service?: Partial<Record<"chainLube" | "chain" | "cassette" | "sweat", number>>;
}

export type FrameFinish = "solid" | "fade" | "stripes";
export const FRAME_FINISHES: Record<FrameFinish, string> = { solid: "Uni", fade: "Verlauf", stripes: "Streifen" };

export type BikeType = "road" | "aero" | "tt" | "gravel" | "mtb" | "city" | "superbike" | "retro";
export type WheelsetId = "light" | "standard" | "deep" | "heavy";
export type TyreId = "race" | "allround" | "training" | "gravel" | "mtb" | "city";
export type PositionId = "upright" | "hoods" | "drops" | "aero" | "tt";
export type DrivetrainId = "clean" | "normal" | "dirty";

export const BIKE_TYPES: Record<BikeType, { label: string; defaults: Omit<Bike, "id" | "name" | "type"> }> = {
  road: { label: "Rennrad", defaults: { weightKg: 8.2, wheels: "standard", tyres: "allround", position: "hoods", drivetrain: "clean" } },
  aero: { label: "Aero-Rennrad", defaults: { weightKg: 7.9, wheels: "deep", tyres: "race", position: "drops", drivetrain: "clean" } },
  tt: { label: "Zeitfahrrad", defaults: { weightKg: 9.0, wheels: "deep", tyres: "race", position: "tt", drivetrain: "clean" } },
  gravel: { label: "Gravelbike", defaults: { weightKg: 9.5, wheels: "standard", tyres: "gravel", position: "hoods", drivetrain: "normal" } },
  mtb: { label: "Mountainbike", defaults: { weightKg: 12.5, wheels: "heavy", tyres: "mtb", position: "upright", drivetrain: "normal" } },
  city: { label: "Stadt-/Trekkingrad", defaults: { weightKg: 15, wheels: "heavy", tyres: "city", position: "upright", drivetrain: "normal" } },
  // Belohnungen fuer viel Fahrpraxis (siehe unlocks.ts)
  superbike: { label: "Superbike (Premium)", defaults: { weightKg: 6.8, wheels: "deep", tyres: "race", position: "drops", drivetrain: "clean" } },
  retro: { label: "Stahl-Klassiker (Retro)", defaults: { weightKg: 10.4, wheels: "standard", tyres: "training", position: "hoods", drivetrain: "normal" } },
};

/** Drehende Masse: aequivalente Zusatzmasse beim Beschleunigen, m_rot = Σ I/r² ≈ Masse von Felge+Reifen+Schlauch. */
export const WHEELSETS: Record<WheelsetId, { label: string; rotatingKg: number; cdaDelta: number }> = {
  light: { label: "Leicht (Carbon, flach)", rotatingKg: 1.0, cdaDelta: 0.004 },
  standard: { label: "Standard (Alu)", rotatingKg: 1.5, cdaDelta: 0 },
  deep: { label: "Hochprofil (Carbon, 50–65 mm)", rotatingKg: 1.4, cdaDelta: -0.012 },
  heavy: { label: "Schwer (MTB/Trekking)", rotatingKg: 2.4, cdaDelta: 0.01 },
};

/** Reifen: Grund-Rollwiderstand Crr₀ und geschwindigkeitsabhaengiger Anteil Crr_v (s/m). */
export const TYRES: Record<TyreId, { label: string; crr: number; crrV: number }> = {
  race: { label: "Rennreifen (Latex/TPU, 25–28 mm)", crr: 0.0032, crrV: 0.00006 },
  allround: { label: "Allround-Straßenreifen", crr: 0.0042, crrV: 0.00008 },
  training: { label: "Trainingsreifen (pannensicher)", crr: 0.0055, crrV: 0.0001 },
  gravel: { label: "Gravelreifen 40 mm", crr: 0.0065, crrV: 0.00012 },
  mtb: { label: "MTB-Stollenreifen", crr: 0.0095, crrV: 0.00018 },
  city: { label: "Trekking-/Stadtreifen", crr: 0.0075, crrV: 0.00015 },
};

/** Sitzposition: Luftwiderstandsflaeche CdA (m²) fuer eine Person ~1,80 m. */
export const POSITIONS: Record<PositionId, { label: string; cda: number }> = {
  upright: { label: "Aufrecht", cda: 0.42 },
  hoods: { label: "Oberlenker / Bremsgriffe", cda: 0.32 },
  drops: { label: "Unterlenker", cda: 0.285 },
  aero: { label: "Aero-Haltung (Unterarme auf dem Lenker)", cda: 0.255 },
  tt: { label: "Zeitfahrposition (Aufleger)", cda: 0.225 },
};

export const DRIVETRAINS: Record<DrivetrainId, { label: string; eta: number }> = {
  clean: { label: "Gepflegt & geölt", eta: 0.977 },
  normal: { label: "Normal", eta: 0.97 },
  dirty: { label: "Verschmutzt / trocken", eta: 0.95 },
};

export function newBike(type: BikeType, id: string, name?: string): Bike {
  return { id, name: name ?? BIKE_TYPES[type].label, type, ...BIKE_TYPES[type].defaults };
}

/** Physik-Parameter fuer Fahrer + Rad. extraKg = Kleidung, Schuhe, Flaschen. */
export function bikeSetup(bike: Bike, riderKg: number, extraKg = 1.5): RiderSetup {
  const w = WHEELSETS[bike.wheels], t = TYRES[bike.tyres];
  return {
    massKg: riderKg + bike.weightKg + extraKg,
    cda: bike.cdaOverride ?? Math.max(0.15, POSITIONS[bike.position].cda + w.cdaDelta),
    crr: bike.crrOverride ?? t.crr,
    crrV: t.crrV,
    eta: DRIVETRAINS[bike.drivetrain].eta,
    rotatingKg: w.rotatingKg,
    bearings: true,
  };
}

export interface BikePerformance {
  /** km/h in der Ebene bei 200 / 300 W */
  flat200: number;
  flat300: number;
  /** km/h bei 7 % Steigung und 250 W */
  climb7: number;
  /** Sekunden von 0 auf 30 km/h mit 400 W */
  accel0to30: number;
  /** Meter Ausrollen von 35 auf 20 km/h ohne Treten */
  coast35to20: number;
  /** Leistung, die fuer 30 km/h in der Ebene noetig ist, nach Anteilen (W) */
  at30: { aero: number; rolling: number; total: number };
}

/** Kennzahlen, die zeigen, was die Einstellungen bewirken (Meereshoehe, 20 °C, windstill). */
export function bikePerformance(setup: RiderSetup): BikePerformance {
  const rho = airDensity(20, 0, 1013.25, 0.5);
  const kmh = (v: number) => v * 3.6;
  let v = 0, t = 0;
  const target = 30 / 3.6;
  while (v < target && t < 120) {
    const prev = v;
    v = stepSpeed(v, 400, 0, setup, rho, SIM_DT).v;
    t += SIM_DT;
    if (v >= target) t -= (SIM_DT * (v - target)) / (v - prev); // Zeitpunkt innerhalb des Schritts interpolieren
  }
  let c = 35 / 3.6, d = 0, guard = 0;
  while (c > 20 / 3.6 && guard++ < 10000) { const n = stepSpeed(c, 0, 0, setup, rho, SIM_DT).v; d += ((c + n) / 2) * SIM_DT; c = n; }
  const p30 = powerAt(30 / 3.6, 0, 0, setup, rho);
  return {
    flat200: kmh(steadySpeed(200, 0, setup, rho)),
    flat300: kmh(steadySpeed(300, 0, setup, rho)),
    climb7: kmh(steadySpeed(250, 0.07, setup, rho)),
    accel0to30: t,
    coast35to20: d,
    at30: { aero: p30.aero, rolling: p30.rolling, total: p30.total },
  };
}

/** Leistungsbedarf ueber dem Tempo (Ebene, windstill) fuer das Diagramm in der Garage. */
export function powerCurve(setup: RiderSetup, fromKmh = 10, toKmh = 50, step = 2) {
  const rho = airDensity(20, 0, 1013.25, 0.5);
  const out: { kmh: number; aero: number; rolling: number; total: number }[] = [];
  for (let k = fromKmh; k <= toKmh; k += step) {
    const p = powerAt(k / 3.6, 0, 0, setup, rho);
    out.push({ kmh: k, aero: p.aero, rolling: p.rolling, total: p.total });
  }
  return out;
}
