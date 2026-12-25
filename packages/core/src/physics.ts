/**
 * Physik-Modell Radfahren (Martin et al. 1998, vereinfacht):
 *   P_Kurbel · η = v · [ m·g·(sin θ + Crr·cos θ) + ½·ρ·CdA·(v + v_w)²·sign + m·a ]
 * Reine Funktionen, SI-Einheiten (m, s, kg, W, Pa, K).
 */

export const G = 9.80665;
const R_EARTH = 6_371_000;
const R_AIR = 287.05; // J/(kg·K)

export const toRad = (d: number) => (d * Math.PI) / 180;
export const toDeg = (r: number) => (r * 180) / Math.PI;

/** Abstand zweier Koordinaten in Metern (Haversine). */
export function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Kurs von Punkt 1 nach Punkt 2 in Grad (0 = Nord, 90 = Ost). */
export function bearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const y = Math.sin(toRad(lon2 - lon1)) * Math.cos(toRad(lat2));
  const x = Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) - Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lon2 - lon1));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** Zielpunkt bei Start, Kurs (Grad) und Strecke (m). */
export function destination(lat: number, lon: number, bearingDeg: number, dist: number): [number, number] {
  const d = dist / R_EARTH, b = toRad(bearingDeg), la = toRad(lat), lo = toRad(lon);
  const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
  const lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
  return [toDeg(la2), toDeg(lo2)];
}

/** Kleinster Winkelunterschied a−b in Grad (−180..180). */
export const angleDiff = (a: number, b: number) => ((((a - b) % 360) + 540) % 360) - 180;

/** Luftdruck in Pa aus Hoehe (Standardatmosphaere), optional mit gemessenem Druck auf Meereshoehe (hPa). */
export function pressureAt(elevationM: number, seaLevelHpa = 1013.25): number {
  return seaLevelHpa * 100 * Math.pow(1 - 2.25577e-5 * elevationM, 5.25588);
}

/** Luftdichte (kg/m³) aus Temperatur, Hoehe und optional Luftdruck/rel. Feuchte. */
export function airDensity(tempC: number, elevationM: number, seaLevelHpa = 1013.25, relHumidity = 0.5): number {
  const T = tempC + 273.15;
  const p = pressureAt(elevationM, seaLevelHpa);
  // Wasserdampf macht Luft leichter (Tetens-Formel fuer Saettigungsdampfdruck)
  const pv = relHumidity * 610.78 * Math.pow(10, (7.5 * tempC) / (tempC + 237.3));
  return (p - pv) / (R_AIR * T) + pv / (461.495 * T);
}

/**
 * Gegenwindkomponente (m/s, positiv = Gegenwind) fuer Fahrtrichtung `heading` bei Wind AUS Richtung `windFromDeg`.
 * `heightFactor`: Wetterdaten gelten fuer 10 m Hoehe, auf Fahrerhoehe ~1 m ist der Wind schwaecher. Logarithmisches
 * Windprofil u(z) = u₁₀ · ln(z/z₀) / ln(10/z₀): mit z₀ ≈ 0,01 m (offenes, flaches Gelaende) ergibt sich ln(100)/ln(1000) ≈ 0,67 → 0,7.
 */
export function headwind(windSpeedMs: number, windFromDeg: number, heading: number, heightFactor = 0.7): number {
  return windSpeedMs * heightFactor * Math.cos(toRad(angleDiff(windFromDeg, heading)));
}

export interface RiderSetup {
  /** Fahrer + Rad + Ausruestung (kg) */
  massKg: number;
  /** Luftwiderstandsflaeche m² (Oberlenker ~0,32, Unterlenker ~0,28, Zeitfahren ~0,23) */
  cda: number;
  /** Rollwiderstand (guter Asphalt ~0,004, rauer Asphalt ~0,006, Schotter ~0,010) */
  crr: number;
  /** Wirkungsgrad Antrieb (~0,977) */
  eta: number;
  /** Aequivalente Masse der drehenden Teile (Laufraeder, Reifen), m_rot = Σ I/r² (kg). Wirkt nur beim Beschleunigen. */
  rotatingKg?: number;
  /** Geschwindigkeitsabhaengiger Rollwiderstand: Crr(v) = crr + crrV · v (s/m), typ. 0,00005–0,0002 */
  crrV?: number;
  /** Lagerreibung der Radnaben einrechnen (Dahn et al.): F = (91 + 8,7·v)·10⁻³ N */
  bearings?: boolean;
}

export interface Forces { gravity: number; rolling: number; aero: number; inertia: number }

/** Kraefte (N) bei Geschwindigkeit v (m/s), Steigung grade (Anteil, 0.06 = 6 %), Beschleunigung a (m/s²). */
export function forces(v: number, grade: number, a: number, rider: RiderSetup, rho: number, headwindMs = 0): Forces {
  const theta = Math.atan(grade);
  const air = v + headwindMs;
  return {
    gravity: rider.massKg * G * Math.sin(theta),
    rolling: rider.massKg * G * (rider.crr + (rider.crrV ?? 0) * Math.abs(v)) * Math.cos(theta) + (rider.bearings ? (91 + 8.7 * Math.abs(v)) * 1e-3 : 0),
    aero: 0.5 * rho * rider.cda * air * Math.abs(air),
    inertia: (rider.massKg + (rider.rotatingKg ?? 0)) * a,
  };
}

/** Leistungsbeitraege an der Kurbel (W) und Summe. Negative Summe = Rollen/Bremsen. */
export function powerAt(v: number, grade: number, a: number, rider: RiderSetup, rho: number, headwindMs = 0) {
  const f = forces(v, grade, a, rider, rho, headwindMs);
  const k = v / rider.eta;
  const parts = { gravity: f.gravity * k, rolling: f.rolling * k, aero: f.aero * k, inertia: f.inertia * k };
  return { ...parts, total: parts.gravity + parts.rolling + parts.aero + parts.inertia };
}

/** Gleichgewichtsgeschwindigkeit (m/s) fuer konstante Leistung (Bisektion). 0, wenn Leistung nicht reicht. */
export function steadySpeed(powerW: number, grade: number, rider: RiderSetup, rho: number, headwindMs = 0, vMax = 30): number {
  const f = (v: number) => powerAt(v, grade, 0, rider, rho, headwindMs).total - powerW;
  if (f(vMax) < 0) return vMax; // steil bergab: begrenzt durch vMax
  let lo = 0.01, hi = vMax;
  if (f(lo) > 0) return 0;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) > 0) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Hoechstgeschwindigkeit in einer Kurve mit Radius r (m): v = √(μ·g·r).
 * μ ≈ 0,8 trocken; mit Sicherheitsreserve wird ~0,45 effektiv genutzt (normale Fahrer neigen nicht bis ans Limit).
 */
export const cornerSpeedLimit = (radiusM: number, mu = 0.45) => Math.sqrt(mu * G * Math.max(1, radiusM));

/** Radius des Kreises durch drei Punkte in lokalen Metern (Umkreis). Infinity bei gerader Linie. */
export function circumradius(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  const a = Math.hypot(bx - cx, by - cy), b = Math.hypot(ax - cx, ay - cy), c = Math.hypot(ax - bx, ay - by);
  const area2 = Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay));
  return area2 < 1e-9 ? Infinity : (a * b * c) / (2 * area2);
}

/** Zeitschritt fuer die Integration (s). */
export const SIM_DT = 0.25;

/** Beschleunigung (m/s²) aus Antrieb und Widerstaenden; Antrieb beim Anfahren begrenzt (v ≥ 1 m/s, Traktion ≤ 0,5·m·g). */
function accel(v: number, powerW: number, grade: number, rider: RiderSetup, rho: number, headwindMs: number): number {
  const f = forces(v, grade, 0, rider, rho, headwindMs);
  const drive = Math.min((powerW * rider.eta) / Math.max(v, 1), 0.5 * rider.massKg * G);
  return (drive - f.gravity - f.rolling - f.aero) / (rider.massKg + (rider.rotatingKg ?? 0));
}

const clampV = (v: number) => Math.max(0, Math.min(30, v));

/**
 * Ein Integrationsschritt der Bewegungsgleichung (Heun-Verfahren, 2. Ordnung):
 *   (m + m_rot) · a = η·P/v − F_Hang − F_Roll − F_Luft
 * Gegenueber explizitem Euler ist der Fehler beim Anfahren/Sprinten bei Δt = 0,25 s etwa 5× kleiner (siehe physicsModel.test.ts).
 */
export function stepSpeed(v: number, powerW: number, grade: number, rider: RiderSetup, rho: number, dt = SIM_DT, headwindMs = 0): { v: number; a: number } {
  const P = Number.isFinite(powerW) ? Math.max(0, powerW) : 0;
  const a1 = accel(v, P, grade, rider, rho, headwindMs);
  if (v <= 0 && a1 <= 0) return { v: 0, a: 0 }; // stehen bleiben, nicht rueckwaerts rollen
  const a2 = accel(clampV(v + a1 * dt), P, grade, rider, rho, headwindMs);
  const a = (a1 + a2) / 2;
  return { v: clampV(v + a * dt), a };
}

/**
 * Der Trainer (KICKR Core, Direct Drive) misst die Leistung an der Kassette – also schon hinter Kette und Schaltung.
 * In der virtuellen Welt darf der Kettenverlust deshalb nicht ein zweites Mal abgezogen werden: η = 1.
 * (Draussen, mit Leistung an der Kurbel bzw. geschaetzt aus dem Tempo, bleibt η aus der Garage.)
 */
export const wheelPowerSetup = (rider: RiderSetup): RiderSetup => ({ ...rider, eta: 1 });

/**
 * Parameter fuer den FTMS-Simulationsmodus (Strecken-Modus): Rollwiderstand bei ~30 km/h und
 * Wind-Widerstandskoeffizient Cw = CdA · ρ in kg/m – passend zum Rad in der Garage statt fester Werte.
 * Definition wie ANT+ FE-C (Cw = Stirnflaeche × cW-Wert × Luftdichte; Standard 0,51 = 0,40 m² × 1,275 kg/m³),
 * der Trainer rechnet selbst F_Luft = ½ · Cw · v². Auf den FTMS-Wertebereich begrenzt (Aufloesung 0,0001 bzw. 0,01).
 */
export function trainerSimParams(rider: RiderSetup, rho = 1.2): { crr: number; cw: number } {
  const crr = rider.crr + (rider.crrV ?? 0) * 8.3;
  const cw = rho * rider.cda;
  return {
    crr: Math.min(0.0255, Math.max(0.0001, Math.round(crr * 10000) / 10000)),
    cw: Math.min(2.55, Math.max(0.01, Math.round(cw * 100) / 100)),
  };
}
