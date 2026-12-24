import type { Workout, WorkoutStep } from "./workout";

/**
 * 100 weitere Trainings auf Basis der Trainingswissenschaft (alle Ziele in % FTP).
 * Grundlagen u. a.:
 *  - Polarisiertes/pyramidales Training: viel locker, wenig hart (Seiler 2010; Stöggl & Sperlich 2014)
 *  - Kurze Intervalle 30/15 (Rønnestad et al. 2015/2020), 30/30 (Billat 2001), 4 × 4 min (Helgerud et al. 2007),
 *    4 × 8 min (Seiler et al. 2013), Intervalle mit hartem Start (Bossi et al. 2020), Tabata 20/10 (Tabata et al. 1996)
 *  - Sprint-Intervalle 4–6 × 30 s (Burgomaster/Gibala et al. 2005)
 *  - Ermüdungsresistenz/„Durability“: harte Reize nach langer Vorbelastung (Maunder et al. 2021; Spragg et al. 2023)
 *  - Kraftausdauer mit niedriger Trittfrequenz (Rønnestad et al. 2015/2017, Kristoffersen et al. 2014)
 * Die Angaben in `science` sind Kurzverweise zur Einordnung, keine wörtlichen Protokolle.
 */

// ---- Bausteine ----
const warm = (m = 10, to = 75): WorkoutStep => ({ type: "ramp", durationSec: m * 60, fromPercent: 45, toPercent: to, cadence: 88, label: "Einfahren" });
const cool = (m = 5, from = 65): WorkoutStep => ({ type: "ramp", durationSec: m * 60, fromPercent: from, toPercent: 40, cadence: 88, label: "Ausfahren" });
const on = (sec: number, pct: number, label: string, cadence?: number): WorkoutStep => ({ type: "steady", durationSec: sec, percentFtp: pct, label, ...(cadence ? { cadence } : {}) });
const off = (sec: number, pct = 50, cadence = 90): WorkoutStep => ({ type: "steady", durationSec: sec, percentFtp: pct, label: "Erholung", cadence });
const rep = (times: number, ...steps: WorkoutStep[]): WorkoutStep => ({ type: "repeat", times, steps });
const ramp = (sec: number, from: number, to: number, label: string, cadence?: number): WorkoutStep => ({ type: "ramp", durationSec: sec, fromPercent: from, toPercent: to, label, ...(cadence ? { cadence } : {}) });
const min = (m: number) => m * 60;
const z2 = (m: number, pct = 67, cad = 90) => on(min(m), pct, "Ausdauer", cad);

type W = Omit<Workout, "version">;
const w = (o: W): Workout => ({ version: 1, ...o });

const SEILER = "Polarisiertes Training: ~80 % locker (Seiler 2010)";
const RONN = "Kurze Intervalle 30/15 (Rønnestad et al. 2020)";
const BILLAT = "30/30-Intervalle an der VO2max (Billat 2001)";
const HELGERUD = "4 × 4 min an ~90–95 % HFmax (Helgerud et al. 2007)";
const SEILER48 = "4 × 8 min: mehr Gesamtzeit nahe VO2max (Seiler et al. 2013)";
const BOSSI = "Harter Start erhöht die Zeit nahe VO2max (Bossi et al. 2020)";
const GIBALA = "Sprint-Intervalle 4–6 × 30 s (Burgomaster & Gibala 2005)";
const DURA = "Ermüdungsresistenz: Leistung nach Vorbelastung (Maunder et al. 2021)";
const TORQUE = "Kraftausdauer mit niedriger Kadenz (Rønnestad et al. 2015)";
const SST = "Sweet Spot ≈ 88–94 % FTP: viel Reiz bei moderater Ermüdung";

export const RESEARCH_WORKOUTS: Workout[] = [
  // ---------- Erholung (5) + Vorbelastung ----------
  w({ id: "r-rec-20", name: "Kurz-Regeneration 20 min", description: "Nur durchbewegen – für Tage zwischen harten Einheiten", collections: ["recovery"], science: "Aktive Erholung < 55 % FTP fördert die Durchblutung ohne neue Ermüdung",
    steps: [ramp(min(4), 40, 50, "Anrollen", 90), on(min(12), 50, "Locker", 95), ramp(min(4), 50, 40, "Ausrollen", 90)] }),
  w({ id: "r-rec-60", name: "Regeneration 60 min", description: "Lange, sehr lockere Ausfahrt in Z1", collections: ["recovery"], science: SEILER,
    steps: [ramp(min(5), 40, 52, "Anrollen", 90), on(min(50), 53, "Locker", 92), ramp(min(5), 52, 40, "Ausrollen", 90)] }),
  w({ id: "r-rec-flush", name: "Flush-Ride 35 min", description: "Locker mit 4 × 1 min hoher Kadenz – Beine „durchspülen“", collections: ["recovery", "cadence"], science: "Hohe Kadenz bei niedriger Last: neuromuskuläre Aktivierung ohne Belastung",
    steps: [ramp(min(5), 40, 52, "Anrollen", 90), rep(4, on(60, 55, "Spin", 108), on(min(4), 50, "Locker", 90)), on(min(5), 50, "Locker", 90), ramp(min(5), 50, 40, "Ausrollen", 88)] }),
  w({ id: "r-rec-legs", name: "Lockere Beine 45 min", description: "Erholung mit sanften Kadenzwechseln 85–105 rpm", collections: ["recovery", "cadence"], science: SEILER,
    steps: [ramp(min(5), 40, 52, "Anrollen", 90), rep(5, on(min(5), 52, "85 rpm", 85), on(min(2), 52, "105 rpm", 105)), ramp(min(5), 52, 40, "Ausrollen", 90)] }),
  w({ id: "r-rec-after-race", name: "Nach dem Rennen 30 min", description: "Am Tag nach einem Wettkampf: ganz locker, kurze Aktivierungen", collections: ["recovery"], science: "Aktive Erholung beschleunigt die subjektive Regeneration",
    steps: [ramp(min(5), 40, 50, "Anrollen", 90), rep(3, on(min(5), 50, "Locker", 92), on(30, 70, "Öffnen", 100), on(30, 50, "Locker", 92)), ramp(min(4), 50, 40, "Ausrollen", 90)] }),
  w({ id: "r-rec-openers", name: "Vorbelastung 40 min", description: "Am Tag vor dem Rennen: locker mit 3 kurzen Öffnern", collections: ["race"], science: "Kurze Vorbelastung („Openers“) erhält die Spritzigkeit vor Wettkämpfen",
    steps: [warm(10, 65), on(min(8), 62, "Locker", 90), rep(3, on(min(1), 105, "Öffner", 95), on(15, 150, "Antritt", 110), off(min(3), 50)), cool(6, 55)] }),

  // ---------- Grundlage (12) ----------
  w({ id: "r-z2-30", name: "Grundlage 30 min", description: "Kurzer, ruhiger Z2-Block", collections: ["endurance"], science: SEILER, steps: [warm(5, 65), z2(20), cool(5)] }),
  w({ id: "r-z2-75", name: "Grundlage 75 min", description: "Gleichmäßig in Z2 – das Fundament jeder Form", collections: ["endurance"], science: SEILER, steps: [warm(8, 65), z2(62, 68), cool(5)] }),
  w({ id: "r-z2-150", name: "Grundlage 2,5 h", description: "Lange Ausfahrt mit kurzen Lockerungsphasen", collections: ["endurance"], science: SEILER,
    steps: [warm(10, 65), rep(4, z2(30, 68), on(min(4), 60, "Locker", 94)), z2(4, 66), cool(5)] }),
  w({ id: "r-z2-180", name: "Grundlage 3 h", description: "Die große Wochenend-Einheit für Ausdauer und Fettstoffwechsel", collections: ["endurance"], science: "Lange Z2-Einheiten erhöhen Mitochondriendichte und Fettoxidation (Holloszy & Coyle 1984)",
    steps: [warm(10, 65), rep(5, z2(30, 68), on(min(3), 60, "Locker", 94)), z2(10, 66), cool(5)] }),
  w({ id: "r-z2-240", name: "Grundlage 4 h", description: "Gran-Fondo-Vorbereitung: sehr lang und ruhig – Verpflegung nicht vergessen", collections: ["endurance", "durability"], science: DURA,
    steps: [warm(10, 62), rep(7, z2(30, 66), on(min(3), 58, "Locker", 94)), z2(4, 65), cool(5)] }),
  w({ id: "r-z2-progressive", name: "Progressive Grundlage 90 min", description: "Von 60 % langsam auf 78 % steigern – endet im oberen Z2/Tempo", collections: ["endurance", "tempo-sweetspot"], science: "Progressive Dauerbelastung: Reiz steigt mit der Ermüdung",
    steps: [warm(8, 60), ramp(min(25), 60, 68, "Ausdauer", 90), ramp(min(25), 68, 74, "Ausdauer+", 90), ramp(min(25), 74, 78, "Oberes Z2", 90), cool(7)] }),
  w({ id: "r-z2-torque", name: "Grundlage mit Kraftblöcken 75 min", description: "Z2 mit 5 × 4 min niedriger Kadenz (60 rpm)", collections: ["endurance", "climb"], science: TORQUE,
    steps: [warm(10, 65), rep(5, on(min(4), 75, "Kraft 60 rpm", 60), z2(6)), on(min(5), 66, "Ausdauer", 90), cool(5)] }),
  w({ id: "r-z2-spin", name: "Grundlage mit hoher Kadenz 60 min", description: "Z2 mit 6 × 3 min bei 105–110 rpm", collections: ["endurance", "cadence"], science: "Hohe Kadenz verbessert die Tretökonomie bei hohen Drehzahlen",
    steps: [warm(8, 65), rep(6, on(min(3), 66, "108 rpm", 108), z2(4)), on(min(5), 66, "Ausdauer", 90), cool(5)] }),
  w({ id: "r-z2-sprints", name: "Grundlage mit Sprints 90 min", description: "Z2 mit 8 × 10 s Sprint – Spritzigkeit erhalten", collections: ["endurance", "anaerobic"], science: "Kurze Sprints in der Grundlage erhalten die neuromuskuläre Leistung (Rønnestad 2016)",
    steps: [warm(10, 65), z2(15), rep(8, on(10, 200, "Sprint", 115), z2(5)), z2(18), cool(7)] }),
  w({ id: "r-z2-surges", name: "Grundlage mit Antritten 75 min", description: "Z2 mit 10 Antritten à 20 s – wie in der Gruppe", collections: ["endurance", "race"], science: "Variable Belastung simuliert Gruppenfahrten",
    steps: [warm(10, 65), rep(10, on(20, 140, "Antritt", 105), z2(5, 68)), z2(7), cool(5)] }),
  w({ id: "r-z2-steps", name: "Gestufte Grundlage 2 h", description: "Vier 25-min-Stufen 62 – 66 – 70 – 74 %", collections: ["endurance"], science: SEILER,
    steps: [warm(10, 62), on(min(25), 62, "Stufe 1", 90), on(min(25), 66, "Stufe 2", 90), on(min(25), 70, "Stufe 3", 90), on(min(25), 74, "Stufe 4", 88), cool(10, 60)] }),
  w({ id: "r-z2-double", name: "Doppelte Grundlage 105 min", description: "Zwei 45-min-Blöcke mit lockerer Pause dazwischen", collections: ["endurance"], science: SEILER,
    steps: [warm(8, 65), z2(45), on(min(5), 55, "Locker", 94), z2(42), cool(5)] }),

  // ---------- Tempo & Sweet Spot (12) ----------
  w({ id: "r-tempo-2x20", name: "Tempo 2 × 20 min", description: "Zwei lange Blöcke in Z3", collections: ["tempo-sweetspot"], science: "Tempo (76–90 % FTP) als Bindeglied zwischen Grundlage und Schwelle",
    steps: [warm(10, 70), rep(2, on(min(20), 83, "Tempo", 88), off(min(5), 55)), cool(5)] }),
  w({ id: "r-tempo-90", name: "Tempofahrt 90 min", description: "45 min Tempo am Stück, eingebettet in Grundlage", collections: ["tempo-sweetspot", "endurance"], science: DURA,
    steps: [warm(10, 68), z2(15), on(min(45), 82, "Tempo", 88), z2(12), cool(8)] }),
  w({ id: "r-tempo-bursts", name: "Tempo mit Spitzen 60 min", description: "3 × 12 min Tempo, jede 2. Minute 15 s Antritt", collections: ["tempo-sweetspot", "race"], science: "Tempo mit Lastspitzen trainiert Laktat-Clearance unter Rennbedingungen",
    steps: [warm(10, 70), rep(3, rep(6, on(105, 82, "Tempo", 88), on(15, 140, "Spitze", 105)), off(min(4), 55)), cool(5)] }),
  w({ id: "r-ss-4x8", name: "Sweet Spot 4 × 8 min", description: "Kompakte Sweet-Spot-Blöcke mit kurzen Pausen", collections: ["tempo-sweetspot"], science: SST,
    steps: [warm(10), rep(4, on(min(8), 90, "Sweet Spot", 90), off(min(3), 55)), cool(5)] }),
  w({ id: "r-ss-3x15", name: "Sweet Spot 3 × 15 min", description: "45 min Arbeit knapp unter der Schwelle", collections: ["tempo-sweetspot"], science: SST,
    steps: [warm(10), rep(3, on(min(15), 90, "Sweet Spot", 90), off(min(5), 55)), cool(5)] }),
  w({ id: "r-ss-1x45", name: "Sweet Spot 1 × 45 min", description: "Ein langer Block – mentale Stärke und Ermüdungsresistenz", collections: ["tempo-sweetspot"], science: SST,
    steps: [warm(12), on(min(45), 88, "Sweet Spot", 90), cool(8, 60)] }),
  w({ id: "r-ss-2x30", name: "Sweet Spot 2 × 30 min", description: "Fortgeschritten: 60 min Sweet Spot in zwei Blöcken", collections: ["tempo-sweetspot"], science: SST,
    steps: [warm(10), rep(2, on(min(30), 89, "Sweet Spot", 90), off(min(5), 55)), cool(5)] }),
  w({ id: "r-ss-5x6", name: "Sweet Spot 5 × 6 min", description: "Einstieg: kurze Blöcke an der oberen Sweet-Spot-Grenze", collections: ["tempo-sweetspot"], science: SST,
    steps: [warm(10), rep(5, on(min(6), 92, "Sweet Spot", 90), off(min(2), 55)), cool(5)] }),
  w({ id: "r-ss-ladder", name: "Sweet-Spot-Leiter", description: "8 – 10 – 12 – 10 – 8 min mit steigender Intensität zur Mitte", collections: ["tempo-sweetspot"], science: SST,
    steps: [warm(10), on(min(8), 88, "Leiter 1"), off(min(3), 55), on(min(10), 90, "Leiter 2"), off(min(3), 55), on(min(12), 93, "Leiter 3"), off(min(3), 55), on(min(10), 90, "Leiter 4"), off(min(3), 55), on(min(8), 88, "Leiter 5"), cool(5)] }),
  w({ id: "r-ss-torque", name: "Sweet Spot Kraft 4 × 10 min", description: "Sweet Spot bei 65 rpm – Kraftausdauer für Berge und Zeitfahren", collections: ["tempo-sweetspot", "climb"], science: TORQUE,
    steps: [warm(10), rep(4, on(min(10), 88, "Kraft 65 rpm", 65), off(min(4), 55, 95)), cool(5)] }),
  w({ id: "r-ss-progression", name: "Sweet Spot steigend 3 × 12 min", description: "Jeder Block etwas härter: 88 – 91 – 94 %", collections: ["tempo-sweetspot"], science: SST,
    steps: [warm(10), on(min(12), 88, "Block 1"), off(min(4), 55), on(min(12), 91, "Block 2"), off(min(4), 55), on(min(12), 94, "Block 3"), cool(6)] }),
  w({ id: "r-tempo-blocks-2h", name: "Tempoblöcke 2 h", description: "Grundlage mit 3 × 15 min Tempo – Ausdauer mit Biss", collections: ["tempo-sweetspot", "endurance"], science: "Pyramidale Verteilung: viel Z2, etwas Z3 (Stöggl & Sperlich 2014)",
    steps: [warm(10, 65), rep(3, z2(15), on(min(15), 84, "Tempo", 88)), z2(15), cool(5)] }),

  // ---------- Schwelle (14) ----------
  w({ id: "r-thr-3x15", name: "Schwelle 3 × 15 min", description: "45 min an der FTP – der Klassiker für mehr Schwellenleistung", collections: ["threshold"], science: "Intervalle an der Schwelle verschieben die Laktatkurve nach rechts",
    steps: [warm(12), rep(3, on(min(15), 98, "Schwelle", 92), off(min(5), 55)), cool(5)] }),
  w({ id: "r-thr-4x10", name: "Schwelle 4 × 10 min", description: "Vier Blöcke an 100 % FTP", collections: ["threshold"], science: "Intervalle an der Schwelle verschieben die Laktatkurve nach rechts",
    steps: [warm(12), rep(4, on(min(10), 100, "Schwelle", 92), off(min(4), 55)), cool(5)] }),
  w({ id: "r-thr-5x6", name: "Schwelle 5 × 6 min", description: "Einstieg: kurze Schwellenblöcke knapp über FTP", collections: ["threshold"], science: "Kurze Schwellenblöcke: hohe Intensität bei begrenzter Ermüdung",
    steps: [warm(10), rep(5, on(min(6), 102, "Schwelle", 92), off(min(3), 55)), cool(5)] }),
  w({ id: "r-thr-2x25", name: "Schwelle 2 × 25 min", description: "Lange Blöcke knapp unter FTP – fürs Zeitfahren", collections: ["threshold"], science: "Lange Schwellenblöcke erhöhen die Zeit bis zur Erschöpfung an der FTP",
    steps: [warm(12), rep(2, on(min(25), 96, "Schwelle", 92), off(min(6), 55)), cool(6)] }),
  w({ id: "r-thr-1x40", name: "Schwelle 1 × 40 min", description: "40 Minuten am Stück bei 94 % – Zeitfahr-Vorbereitung", collections: ["threshold"], science: "Lange Schwellenblöcke erhöhen die Zeit bis zur Erschöpfung an der FTP",
    steps: [warm(15), on(min(40), 94, "Schwelle", 92), cool(10, 60)] }),
  w({ id: "r-thr-cruise", name: "Cruise-Intervalle 6 × 5 min", description: "Kurze Schwellenblöcke mit nur 1 min Pause", collections: ["threshold"], science: "Kurze Pausen halten Laktat und Atmung hoch (Daniels-Prinzip)",
    steps: [warm(10), rep(6, on(min(5), 100, "Schwelle", 92), off(60, 55)), cool(8)] }),
  w({ id: "r-thr-ou-4x10", name: "Over-Unders 4 × 10 min", description: "2 min 95 % / 1 min 108 % im Wechsel", collections: ["threshold"], science: "Over-Unders: Laktat über der Schwelle bilden und darunter abbauen",
    steps: [warm(12), rep(4, rep(3, on(120, 95, "Under", 90), on(60, 108, "Over", 95)), on(60, 95, "Under", 90), off(min(4), 55)), cool(5)] }),
  w({ id: "r-thr-ou-surges", name: "Schwelle mit Antritten 3 × 12 min", description: "Schwelle mit Antritt (130 %) zu Beginn jeder 3. Minute", collections: ["threshold", "race"], science: "Over-Unders: Laktat über der Schwelle bilden und darunter abbauen",
    steps: [warm(12), rep(3, rep(4, on(20, 130, "Antritt", 100), on(160, 96, "Schwelle", 90)), off(min(5), 55)), cool(5)] }),
  w({ id: "r-thr-ramps", name: "Schwellen-Rampen 4 × 8 min", description: "Jeder Block steigt von 90 auf 108 %", collections: ["threshold"], science: "Steigende Last: zunehmende Ermüdung bei kontrolliertem Start",
    steps: [warm(10), rep(4, ramp(min(8), 90, 108, "Rampe", 92), off(min(4), 55)), cool(5)] }),
  w({ id: "r-thr-crisscross", name: "Criss-Cross 40 min", description: "40 min Sweet Spot mit 10 Spitzen à 1 min auf 110 %", collections: ["threshold", "tempo-sweetspot"], science: "Over-Unders: Laktat über der Schwelle bilden und darunter abbauen",
    steps: [warm(10), rep(10, on(min(3), 90, "Sweet Spot", 90), on(60, 110, "Spitze", 95)), cool(8)] }),
  w({ id: "r-thr-descending-rest", name: "Schwelle mit kürzer werdender Pause", description: "4 × 8 min an FTP, Pausen 5 – 4 – 3 min", collections: ["threshold"], science: "Kürzere Pausen erhöhen die Gesamtbelastung bei gleicher Intensität",
    steps: [warm(10), on(min(8), 100, "Schwelle 1"), off(min(5), 55), on(min(8), 100, "Schwelle 2"), off(min(4), 55), on(min(8), 100, "Schwelle 3"), off(min(3), 55), on(min(8), 100, "Schwelle 4"), cool(6)] }),
  w({ id: "r-thr-hardstart", name: "Schwelle mit hartem Start 4 × 9 min", description: "Je 1 min bei 120 %, dann 8 min an der FTP", collections: ["threshold"], science: BOSSI,
    steps: [warm(12), rep(4, on(60, 120, "Harter Start", 100), on(min(8), 98, "Schwelle", 92), off(min(4), 55)), cool(5)] }),
  w({ id: "r-thr-tempo-combo", name: "Schwelle + Tempo 75 min", description: "2 × 12 min Schwelle, dann 20 min Tempo mit Restermüdung", collections: ["threshold", "durability"], science: DURA,
    steps: [warm(10), rep(2, on(min(12), 100, "Schwelle", 92), off(min(4), 55)), on(min(20), 82, "Tempo", 88), cool(5)] }),
  w({ id: "r-thr-lunch-2", name: "Schwelle kompakt 40 min", description: "3 × 7 min an der FTP – passt in die Mittagspause", collections: ["threshold"], science: "Kurze Schwellenblöcke: hohe Intensität bei begrenzter Ermüdung",
    steps: [warm(7), rep(3, on(min(7), 100, "Schwelle", 92), off(min(2), 55)), cool(6)] }),

  // ---------- VO2max (16) ----------
  w({ id: "r-vo2-3x13-3015", name: "30/15 – 3 × 13 (Rønnestad)", description: "3 Sätze à 13 × 30 s hart / 15 s locker", collections: ["vo2max"], science: RONN,
    steps: [warm(12), rep(3, rep(13, on(30, 120, "Hart", 100), off(15, 50)), off(min(3), 50)), cool(6)] }),
  w({ id: "r-vo2-2x13-3015", name: "30/15 – 2 × 13 (Einstieg)", description: "Zwei Sätze der Rønnestad-Intervalle", collections: ["vo2max"], science: RONN,
    steps: [warm(12), rep(2, rep(13, on(30, 118, "Hart", 100), off(15, 50)), off(min(4), 50)), cool(6)] }),
  w({ id: "r-vo2-4x10-3015", name: "30/15 – 4 × 10", description: "Mehr Sätze, etwas kürzer – viel Zeit nahe VO2max", collections: ["vo2max"], science: RONN,
    steps: [warm(12), rep(4, rep(10, on(30, 120, "Hart", 100), off(15, 50)), off(min(3), 50)), cool(6)] }),
  w({ id: "r-vo2-billat-3x8", name: "30/30 – 3 × 8 (Billat)", description: "Drei Sätze à 8 × 30 s an der vVO2max-Leistung / 30 s locker", collections: ["vo2max"], science: BILLAT,
    steps: [warm(12), rep(3, rep(8, on(30, 125, "Hart", 102), off(30, 50)), off(min(4), 50)), cool(6)] }),
  w({ id: "r-vo2-5x4", name: "VO2max 5 × 4 min", description: "Eine Wiederholung mehr als der norwegische Klassiker", collections: ["vo2max"], science: HELGERUD,
    steps: [warm(12), rep(5, on(min(4), 115, "VO2max", 100), off(min(3), 50)), cool(5)] }),
  w({ id: "r-vo2-4x5", name: "VO2max 4 × 5 min", description: "Längere Intervalle an 112 %", collections: ["vo2max"], science: HELGERUD,
    steps: [warm(12), rep(4, on(min(5), 112, "VO2max", 98), off(min(4), 50)), cool(5)] }),
  w({ id: "r-vo2-seiler-4x8", name: "4 × 8 min (Seiler)", description: "Lange, harte Intervalle knapp über der Schwelle mit 2 min Pause", collections: ["vo2max", "threshold"], science: SEILER48,
    steps: [warm(12), rep(4, on(min(8), 106, "Hart", 95), off(min(2), 50)), cool(6)] }),
  w({ id: "r-vo2-8x2", name: "VO2max 8 × 2 min", description: "Kurz und hart mit gleich langer Pause", collections: ["vo2max"], science: "Kurze VO2max-Intervalle: hohe Leistung, viele Wiederholungen",
    steps: [warm(12), rep(8, on(min(2), 122, "VO2max", 102), off(min(2), 50)), cool(5)] }),
  w({ id: "r-vo2-hardstart-5x5", name: "Harter Start 5 × 5 min", description: "Je 1 min bei 130 %, dann 4 min bei 108 %", collections: ["vo2max"], science: BOSSI,
    steps: [warm(12), rep(5, on(60, 130, "Harter Start", 102), on(min(4), 108, "Halten", 96), off(min(3), 50)), cool(5)] }),
  w({ id: "r-vo2-pyramid", name: "VO2max-Pyramide", description: "1 – 2 – 3 – 4 – 3 – 2 – 1 min, Pause = Belastung", collections: ["vo2max"], science: "Wechselnde Intervalllängen verteilen den Reiz auf alle Energiesysteme",
    steps: [warm(12), ...[1, 2, 3, 4, 3, 2, 1].flatMap((m) => [on(min(m), m <= 2 ? 125 : 115, `${m} min`, 100), off(min(m), 50)]), cool(5)] }),
  w({ id: "r-vo2-descending", name: "Abnehmende Intervalle 5-4-3-2-1", description: "Kürzer werdend, aber immer härter", collections: ["vo2max"], science: "Wechselnde Intervalllängen verteilen den Reiz auf alle Energiesysteme",
    steps: [warm(12), ...[5, 4, 3, 2, 1].flatMap((m, i) => [on(min(m), 110 + i * 5, `${m} min`, 100), off(min(Math.max(2, m - 1)), 50)]), cool(5)] }),
  w({ id: "r-vo2-tabata", name: "Tabata 2 × 8 × 20/10", description: "Original-Protokoll: 20 s maximal / 10 s Pause, zwei Sätze", collections: ["vo2max", "anaerobic"], science: "Tabata et al. 1996: 20/10 bei ~170 % VO2max",
    steps: [warm(12), rep(2, rep(8, on(20, 170, "Maximal", 110), off(10, 40)), off(min(6), 50)), cool(6)] }),
  w({ id: "r-vo2-1515", name: "15/15 – 3 × 12", description: "Mikro-Intervalle: 15 s hart / 15 s locker", collections: ["vo2max"], science: "Mikro-Intervalle halten die Sauerstoffaufnahme hoch bei geringerer Ermüdung",
    steps: [warm(12), rep(3, rep(12, on(15, 135, "Hart", 105), off(15, 50)), off(min(4), 50)), cool(6)] }),
  w({ id: "r-vo2-4020-2x10", name: "40/20 – 2 × 10", description: "40 s hart / 20 s locker, zwei lange Sätze", collections: ["vo2max"], science: "Kurze Intervalle mit kurzen Pausen: hohe VO2-Zeit (Rønnestad/Billat)",
    steps: [warm(12), rep(2, rep(10, on(40, 120, "Hart", 100), off(20, 50)), off(min(5), 50)), cool(6)] }),
  w({ id: "r-vo2-ramps", name: "VO2max-Rampen 5 × 3 min", description: "Jeder Block steigt von 105 auf 125 %", collections: ["vo2max"], science: "Steigende Last führt sicher in den VO2max-Bereich",
    steps: [warm(12), rep(5, ramp(min(3), 105, 125, "Rampe", 100), off(min(3), 50)), cool(5)] }),
  w({ id: "r-vo2-6x3", name: "VO2max 6 × 3 min", description: "Sechs Intervalle à 3 min an 117 %", collections: ["vo2max"], science: HELGERUD,
    steps: [warm(12), rep(6, on(min(3), 117, "VO2max", 100), off(min(3), 50)), cool(5)] }),

  // ---------- Anaerob & Sprint (10) ----------
  w({ id: "r-sit-4x30", name: "Sprint-Intervalle 4 × 30 s", description: "All-out-Sprints mit 4 min Erholung – wenig Zeit, große Wirkung", collections: ["anaerobic"], science: GIBALA,
    steps: [warm(12), rep(4, on(30, 200, "All-out", 110), off(min(4), 45)), cool(8)] }),
  w({ id: "r-sit-6x30", name: "Sprint-Intervalle 6 × 30 s", description: "Die volle Dosis des Gibala-Protokolls", collections: ["anaerobic"], science: GIBALA,
    steps: [warm(12), rep(6, on(30, 190, "All-out", 110), off(min(4), 45)), cool(8)] }),
  w({ id: "r-sprint-standing", name: "Sprints im Stehen 8 × 10 s", description: "Maximale Spitzenleistung, volle Erholung", collections: ["anaerobic"], science: "Kurze Maximalsprints trainieren die neuromuskuläre Spitzenleistung",
    steps: [warm(12), rep(8, on(10, 220, "Sprint", 115), off(min(3), 45)), cool(6)] }),
  w({ id: "r-sprint-torque", name: "Kraftsprints aus dem Rollen 6 × 8 s", description: "Aus niedriger Kadenz (50 rpm) maximal antreten", collections: ["anaerobic", "climb"], science: TORQUE,
    steps: [warm(12), rep(6, on(8, 200, "Kraftsprint", 60), off(min(3), 45)), cool(6)] }),
  w({ id: "r-anaerobic-5x1", name: "Anaerob 5 × 1 min", description: "Je 1 min bei 145 % mit langer Pause", collections: ["anaerobic"], science: "1-min-Belastungen erhöhen die anaerobe Kapazität",
    steps: [warm(12), rep(5, on(60, 145, "Anaerob", 105), off(min(5), 45)), cool(6)] }),
  w({ id: "r-anaerobic-3x2", name: "Anaerob 3 × 2 min", description: "Zwei Minuten bei 130 % – lange anaerobe Belastung", collections: ["anaerobic", "vo2max"], science: "Längere supramaximale Intervalle steigern die Laktattoleranz",
    steps: [warm(12), rep(3, on(min(2), 130, "Anaerob", 102), off(min(6), 45)), cool(6)] }),
  w({ id: "r-sprint-leadout", name: "Leadout-Sprints 6 ×", description: "30 s bei 120 %, direkt in 12 s Sprint", collections: ["anaerobic", "race"], science: "Sprint aus Vorermüdung wie im Rennfinale",
    steps: [warm(12), rep(6, on(30, 120, "Leadout", 100), on(12, 200, "Sprint", 115), off(min(4), 45)), cool(6)] }),
  w({ id: "r-anaerobic-capacity", name: "Anaerobe Kapazität 3 × 3 × 45 s", description: "Drei Sätze à 3 × 45 s bei 140 %", collections: ["anaerobic"], science: "1-min-Belastungen erhöhen die anaerobe Kapazität",
    steps: [warm(12), rep(3, rep(3, on(45, 140, "Hart", 105), off(75, 45)), off(min(5), 45)), cool(6)] }),
  w({ id: "r-sprint-pyramid", name: "Sprint-Pyramide", description: "10 – 15 – 20 – 15 – 10 s Sprints", collections: ["anaerobic"], science: "Kurze Maximalsprints trainieren die neuromuskuläre Spitzenleistung",
    steps: [warm(12), ...[10, 15, 20, 15, 10].flatMap((s) => [on(s, 190, `${s} s`, 112), off(min(3), 45)]), cool(6)] }),
  w({ id: "r-sit-short", name: "Kurze Sprint-Intervalle 10 × 6 s", description: "Sehr kurze Sprints mit 1 min Pause – spritzig ohne Übersäuerung", collections: ["anaerobic"], science: "Sehr kurze Sprints: Kreatinphosphat-System, kaum Laktat",
    steps: [warm(12), rep(10, on(6, 220, "Sprint", 115), off(min(1), 50)), on(min(10), 60, "Locker", 90), cool(5)] }),

  // ---------- Kadenz & Technik (6) ----------
  w({ id: "r-cad-120", name: "Hochfrequenz 120 rpm", description: "8 × 1 min bei 120 rpm, niedrige Last", collections: ["cadence"], science: "Hohe Kadenz verbessert die Tretökonomie bei hohen Drehzahlen",
    steps: [warm(10, 65), rep(8, on(60, 65, "120 rpm", 120), on(min(2), 62, "Locker", 90)), cool(6)] }),
  w({ id: "r-cad-ladder", name: "Kadenzleiter 50 min", description: "Je 2 min 80 – 90 – 100 – 110 rpm bei gleicher Leistung", collections: ["cadence", "endurance"], science: "Gleiche Leistung bei variabler Kadenz verbessert die Koordination",
    steps: [warm(8, 65), rep(4, on(120, 70, "80 rpm", 80), on(120, 70, "90 rpm", 90), on(120, 70, "100 rpm", 100), on(120, 70, "110 rpm", 110)), on(min(5), 65, "Frei", 90), cool(5)] }),
  w({ id: "r-cad-low", name: "Niedrige Kadenz 6 × 5 min", description: "5 min bei 50–55 rpm im Tempo-Bereich", collections: ["cadence", "climb"], science: TORQUE,
    steps: [warm(10), rep(6, on(min(5), 80, "50 rpm", 52), off(min(3), 55, 95)), cool(5)] }),
  w({ id: "r-cad-switch", name: "Kadenzwechsel 30 s", description: "Abwechselnd 30 s 60 rpm / 30 s 110 rpm im Sweet Spot", collections: ["cadence", "tempo-sweetspot"], science: "Kadenzwechsel unter Last trainieren die muskuläre Flexibilität",
    steps: [warm(10), rep(3, rep(8, on(30, 88, "60 rpm", 60), on(30, 88, "110 rpm", 110)), off(min(4), 55)), cool(5)] }),
  w({ id: "r-cad-spinouts", name: "Spin-Outs 40 min", description: "Je 30 s Kadenz bis zum Maximum, ohne zu hüpfen", collections: ["cadence"], science: "Maximalkadenz-Training für einen runden Tritt",
    steps: [warm(10, 65), rep(8, ramp(30, 60, 70, "Spin-Out", 125), off(150, 55, 90)), cool(6)] }),
  w({ id: "r-cad-singlespeed", name: "Eingang-Simulation 60 min", description: "Gleicher Widerstand, Kadenz bestimmt die Leistung (60–110 rpm)", collections: ["cadence", "endurance"], science: "Gleiche Leistung bei variabler Kadenz verbessert die Koordination",
    steps: [warm(8, 65), rep(5, on(min(3), 62, "Rollen 90 rpm", 90), on(min(2), 80, "Drücken 65 rpm", 65), on(min(2), 72, "Kurbeln 105 rpm", 105), on(min(2), 66, "Locker", 90)), on(min(2), 64, "Frei", 90), cool(5)] }),

  // ---------- Climb Academy (8) ----------
  w({ id: "r-climb-3x15", name: "Lange Anstiege 3 × 15 min", description: "Drei Anstiege bei 88 % mit 70 rpm", collections: ["climb", "tempo-sweetspot"], science: TORQUE,
    steps: [warm(10), rep(3, on(min(15), 88, "Anstieg", 70), on(min(5), 55, "Abfahrt", 92)), cool(5)] }),
  w({ id: "r-climb-steep", name: "Steile Rampen 6 × 3 min", description: "3 min bei 105 % mit 62 rpm – wie 10 % Steigung", collections: ["climb", "threshold"], science: TORQUE,
    steps: [warm(12), rep(6, on(min(3), 105, "Rampe", 62), off(min(3), 50, 95)), cool(5)] }),
  w({ id: "r-climb-alpe", name: "Alpenpass 50 min am Stück", description: "Ein langer Anstieg bei 85 % – Kopf und Beine", collections: ["climb", "tempo-sweetspot"], science: "Lange gleichmäßige Belastung nahe der Schwelle (Pass-Simulation)",
    steps: [warm(12, 70), on(min(50), 85, "Pass", 78), on(min(10), 55, "Abfahrt", 92), cool(5, 55)] }),
  w({ id: "r-climb-double", name: "Doppelpass 2 × 25 min", description: "Zwei Pässe, oben jeweils 2 min härter", collections: ["climb", "threshold"], science: "Lange gleichmäßige Belastung nahe der Schwelle (Pass-Simulation)",
    steps: [warm(12), rep(2, on(min(23), 88, "Anstieg", 76), on(min(2), 105, "Passhöhe", 85), on(min(8), 55, "Abfahrt", 92)), cool(5)] }),
  w({ id: "r-climb-seated-standing", name: "Sitzen & Stehen 5 × 6 min", description: "Am Berg: 2 min sitzend 90 %, 1 min stehend 100 %", collections: ["climb"], science: "Wechsel Sitzen/Stehen verteilt die Last auf verschiedene Muskelgruppen",
    steps: [warm(10), rep(5, rep(2, on(120, 90, "Sitzend", 75), on(60, 100, "Stehend", 65)), off(min(3), 55)), cool(5)] }),
  w({ id: "r-climb-10x1", name: "Kurze Hügel 10 × 1 min", description: "Wellige Strecke: 1 min bei 115 %, 2 min Erholung", collections: ["climb", "vo2max"], science: "Kurze Anstiege über der Schwelle wie auf welligen Strecken",
    steps: [warm(12), rep(10, on(60, 115, "Hügel", 80), off(min(2), 55)), cool(5)] }),
  w({ id: "r-climb-surges", name: "Anstieg mit Tempowechseln 3 × 12", description: "Sweet Spot am Berg mit 30-s-Tempoverschärfungen", collections: ["climb", "race"], science: "Variable Belastung am Berg wie im Rennen",
    steps: [warm(10), rep(3, rep(4, on(150, 88, "Berg", 75), on(30, 120, "Tempo", 85)), off(min(4), 55)), cool(5)] }),
  w({ id: "r-climb-tt-30", name: "Bergzeitfahren 30 min", description: "30 min am Limit mit 75 rpm", collections: ["climb", "threshold"], science: "Lange Schwellenblöcke erhöhen die Zeit bis zur Erschöpfung an der FTP",
    steps: [warm(12), on(min(5), 60, "Vorbereiten", 85), on(min(30), 97, "Berg", 75), cool(8, 55)] }),

  // ---------- Ermüdungsresistenz (6) ----------
  w({ id: "r-dur-thr-late", name: "Schwelle nach 2 h", description: "2 h Grundlage, dann 2 × 10 min an der FTP", collections: ["durability", "threshold"], science: DURA,
    steps: [warm(10, 65), z2(110, 67), rep(2, on(min(10), 98, "Schwelle", 92), off(min(4), 55)), cool(6)] }),
  w({ id: "r-dur-vo2-late", name: "Spätes Finale", description: "90 min Grundlage, dann 3 × 4 min VO2max", collections: ["durability", "vo2max"], science: DURA,
    steps: [warm(10, 65), z2(90), rep(3, on(min(4), 112, "VO2max", 98), off(min(3), 50)), cool(6)] }),
  w({ id: "r-dur-ss-end", name: "Ermüdungsresistenz 3 h", description: "Lange Fahrt mit 2 × 20 min Sweet Spot in der letzten Stunde", collections: ["durability", "tempo-sweetspot"], science: DURA,
    steps: [warm(10, 65), z2(115, 67), rep(2, on(min(20), 88, "Sweet Spot", 90), off(min(5), 55)), cool(5)] }),
  w({ id: "r-dur-granfondo", name: "Gran-Fondo-Simulation 3,5 h", description: "Wellige Langdistanz: Tempo-Anstiege, Abfahrten, Finale", collections: ["durability", "endurance"], science: DURA,
    steps: [warm(15, 65), rep(5, z2(25, 68), on(min(10), 85, "Anstieg", 80), on(min(5), 58, "Abfahrt", 92)), on(min(10), 95, "Finale", 90), cool(5)] }),
  w({ id: "r-dur-double", name: "Tempo, dann Sprints", description: "60 min Tempo-Grundlage, danach 6 Sprints aus der Ermüdung", collections: ["durability", "anaerobic"], science: DURA,
    steps: [warm(10, 65), on(min(60), 76, "Tempo-Grundlage", 88), rep(6, on(15, 180, "Sprint", 115), off(min(2), 50)), cool(6)] }),
  w({ id: "r-dur-long-finish", name: "Lange Fahrt mit Finale 2,5 h", description: "2 h Grundlage, 20 min Tempo, 5 min an der Schwelle", collections: ["durability", "endurance"], science: DURA,
    steps: [warm(10, 65), z2(110, 67), on(min(20), 82, "Tempo", 88), on(min(5), 100, "Schwelle", 92), cool(5)] }),

  // ---------- Rennsimulation (6) ----------
  w({ id: "r-race-crit", name: "Kriterium 45 min", description: "Ständige Antritte aus den Kurven, Prämien-Sprints, Schlusssprint", collections: ["race", "anaerobic"], science: "Rennsimulation: stochastische Belastung wie im Kriterium",
    steps: [warm(12), rep(4, rep(6, on(10, 160, "Kurve raus", 110), on(50, 90, "Feld", 92)), on(20, 180, "Prämie", 112), off(min(2), 55)), on(min(3), 100, "Finale", 95), on(15, 200, "Schlusssprint", 115), cool(6)] }),
  w({ id: "r-race-tt", name: "Zeitfahren 30 min", description: "Gleichmäßig an der Schwelle, Schlussminute alles geben", collections: ["race", "threshold"], science: "Gleichmäßige Pace ist im Zeitfahren am schnellsten",
    steps: [warm(15), rep(2, on(60, 110, "Aktivierung", 100), off(min(2), 55)), on(min(29), 100, "Zeitfahren", 92), on(min(1), 115, "Schluss", 100), cool(10, 55)] }),
  w({ id: "r-race-road", name: "Straßenrennen 2 h", description: "Ruhige Phasen, Attacken, Anstiege und ein hartes Finale", collections: ["race", "durability"], science: "Rennsimulation: stochastische Belastung wie im Straßenrennen",
    steps: [warm(12, 65), z2(20, 70), rep(3, on(min(5), 88, "Tempo", 90), on(30, 140, "Attacke", 105), on(min(8), 70, "Feld", 90), on(min(4), 105, "Anstieg", 82), on(min(6), 65, "Feld", 90)), on(min(5), 95, "Finale", 92), on(15, 190, "Sprint", 115), cool(8)] }),
  w({ id: "r-race-group", name: "Schnelle Gruppenausfahrt 90 min", description: "Führungswechsel: 1 min vorn (110 %), 2 min im Windschatten", collections: ["race", "tempo-sweetspot"], science: "Führungsarbeit in der Gruppe: wiederholte Belastung knapp über der Schwelle",
    steps: [warm(10, 65), z2(15, 70), rep(3, rep(5, on(60, 110, "Führung", 95), on(120, 78, "Windschatten", 92)), off(min(4), 55)), z2(8), cool(5)] }),
  w({ id: "r-race-hillclimb", name: "Bergrennen 40 min", description: "Schneller Start, gleichmäßiger Mittelteil, Attacke zum Gipfel", collections: ["race", "climb"], science: BOSSI,
    steps: [warm(15), on(min(2), 115, "Start", 85), on(min(16), 98, "Anstieg", 78), on(min(2), 120, "Attacke", 85), cool(8, 55)] }),
  w({ id: "r-race-breakaway", name: "Ausreißer 75 min", description: "Attacke, dann 20 min an der Schwelle vor dem Feld bleiben", collections: ["race", "threshold"], science: "Rennsimulation: Antritt und lange Schwellenbelastung",
    steps: [warm(12), z2(10, 70), on(30, 160, "Attacke", 105), on(min(2), 115, "Lücke halten", 98), on(min(20), 96, "Ausreißer", 92), on(min(10), 65, "Erholen", 90), rep(3, on(20, 170, "Antritt", 110), off(100, 55)), cool(8)] }),

  // ---------- FTP- und Leistungstests (4) ----------
  w({ id: "r-test-5min", name: "5-min-Test (MAP)", description: "5 min maximal – Schätzwert für die maximale aerobe Leistung", collections: ["ftp-tests"], chillies: 5, science: "5-min-Leistung korreliert eng mit der VO2max",
    steps: [warm(15), rep(2, on(60, 110, "Aktivierung", 100), off(min(2), 50)), on(min(5), 120, "Test", 98), cool(10, 55)] }),
  w({ id: "r-test-cp", name: "Critical-Power-Test 3 + 12 min", description: "3 min und 12 min maximal – daraus Critical Power und W′", collections: ["ftp-tests"], chillies: 5, science: "Critical-Power-Modell aus zwei Maximaltests (Monod & Scherrer; Vanhatalo 2007)",
    steps: [warm(15), on(min(3), 125, "Test 3 min", 100), off(min(20), 50), on(min(12), 105, "Test 12 min", 92), cool(10, 55)] }),
  w({ id: "r-test-sprint", name: "Sprinttest 3 × 10 s", description: "Maximale Spitzenleistung mit voller Erholung", collections: ["ftp-tests", "anaerobic"], chillies: 4, science: "Kurze Maximalsprints trainieren die neuromuskuläre Spitzenleistung",
    steps: [warm(15), rep(3, on(10, 230, "Sprint", 115), off(min(5), 45)), cool(8)] }),
  w({ id: "r-test-ftp-confirm", name: "FTP-Bestätigung 2 × 10 min", description: "2 × 10 min an der aktuellen FTP – fühlt es sich machbar an?", collections: ["ftp-tests", "threshold"], science: "Kontrolltest: FTP ≈ Leistung, die ~40–60 min gehalten werden kann",
    steps: [warm(12), rep(2, on(min(10), 100, "FTP", 92), off(min(5), 55)), cool(6)] }),
];

const REGEN = "Aktive Erholung < 55–60 % FTP: Durchblutung ohne neue Ermüdung (Mika et al. 2016)";
const LSD = "Lange, sehr lockere Ausfahrten: Erholung und Fettstoffwechsel zugleich (Seiler 2010)";

/** Zusätzliche Erholungstrainings, damit jede Dauer-Kollektion lockere Einheiten bietet. */
export const RECOVERY_WORKOUTS: Workout[] = [
  w({ id: "rec-15", name: "Mini-Regeneration 15 min", description: "Viertelstunde locker kurbeln – auch nach einem langen Arbeitstag", collections: ["recovery"], science: REGEN,
    steps: [ramp(min(3), 40, 50, "Anrollen", 90), on(min(9), 50, "Locker", 92), ramp(min(3), 50, 40, "Ausrollen", 90)] }),
  w({ id: "rec-25-spin", name: "Kadenz-Lockerung 25 min", description: "Locker mit 5 × 30 s schneller Kurbel – Beine aufwecken, nicht ermüden", collections: ["recovery", "cadence"], science: "Hohe Kadenz bei niedriger Last: neuromuskuläre Aktivierung ohne Belastung",
    steps: [ramp(min(4), 40, 50, "Anrollen", 90), rep(5, on(30, 52, "Spin", 110), on(min(2) + 30, 50, "Locker", 90)), on(min(2), 50, "Locker", 90), ramp(min(4), 50, 40, "Ausrollen", 88)] }),
  w({ id: "rec-50-breath", name: "Ruhige Atmung 50 min", description: "Gleichmäßig in Z1, ruhige Nasenatmung – ideal nach einer harten Woche", collections: ["recovery"], science: REGEN,
    steps: [ramp(min(5), 40, 52, "Anrollen", 90), rep(3, on(min(12), 54, "Locker", 90), on(min(1), 48, "Lockern", 95)), ramp(min(6), 52, 40, "Ausrollen", 90)] }),
  w({ id: "rec-65-sunday", name: "Sonntagsrunde locker 65 min", description: "Gleichmäßig locker, am Ende 3 × 20 s schnelle Kurbel zum Lockern", collections: ["recovery"], science: REGEN,
    steps: [ramp(min(6), 40, 52, "Anrollen", 90), on(min(45), 55, "Locker", 90), rep(3, on(20, 55, "Spin", 110), on(min(1) + 40, 50, "Locker", 90)), ramp(min(8), 50, 40, "Ausrollen", 88)] }),
  w({ id: "rec-75", name: "Regeneration 75 min", description: "Lange, sehr lockere Einheit mit kurzen Kadenzwechseln", collections: ["recovery"], science: REGEN,
    steps: [ramp(min(6), 40, 52, "Anrollen", 90), rep(4, on(min(13), 54, "Locker", 90), on(min(2), 52, "100 rpm", 100)), ramp(min(9), 52, 40, "Ausrollen", 90)] }),
  w({ id: "rec-90-ladder", name: "Kadenzleiter locker 90 min", description: "Sehr locker, Kadenz wandert 80 → 105 rpm – Technik ohne Belastung", collections: ["recovery", "cadence"], science: "Variierende Kadenz bei niedriger Last schult den runden Tritt",
    steps: [ramp(min(8), 40, 54, "Anrollen", 90), rep(4, on(min(5), 55, "80 rpm", 80), on(min(5), 55, "90 rpm", 90), on(min(5), 55, "100 rpm", 100), on(min(3), 52, "105 rpm", 105)), ramp(min(10), 54, 40, "Ausrollen", 90)] }),
  w({ id: "rec-105-coffee", name: "Kaffeefahrt 1:45 h", description: "Gemütlich und lang – Erholungswoche mit etwas mehr Zeit", collections: ["recovery"], science: LSD,
    steps: [ramp(min(8), 40, 55, "Anrollen", 90), rep(3, on(min(25), 57, "Locker", 90), on(min(3), 50, "Lockern", 92)), ramp(min(13), 55, 40, "Ausrollen", 90)] }),
  w({ id: "rec-120", name: "Regenerative Ausfahrt 2 h", description: "Zwei Stunden ganz locker – hält die Ausdauer, ohne zu ermüden", collections: ["recovery"], science: LSD,
    steps: [ramp(min(10), 40, 55, "Anrollen", 90), rep(4, on(min(22), 57, "Locker", 90), on(min(3), 52, "100 rpm", 100)), ramp(min(10), 55, 40, "Ausrollen", 90)] }),
];
