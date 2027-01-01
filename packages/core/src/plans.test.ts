import { describe, expect, it } from "vitest";
import {
  PLAN_TEMPLATES, PROGRESSIONS, WORKOUT_LIBRARY, adaptPlan, createPlan, currentWeek, fitnessLevel, isHardKind, isValidPlan,
  planStatus, planToday, sessionDate, templateById, workoutInfo, type RideRecord, type TrainingPlan,
} from "./index";

const lib = WORKOUT_LIBRARY;
const byId = new Map(lib.map((w) => [w.id, w]));
const START = new Date(2026, 0, 5, 12).getTime(); // Montag
const DAY = 86_400_000;
const mk = (tpl: string, level: "beginner" | "intermediate" | "advanced" = "intermediate", days = 4, weeks?: number): TrainingPlan =>
  createPlan({ id: "p1", template: templateById(tpl)!, level, daysPerWeek: days, weeks: weeks ?? templateById(tpl)!.weeks, start: START, ftp: 250, lib, now: START });
const ride = (at: number, o: { workoutId?: string; tss?: number; IF?: number; id?: string } = {}): RideRecord => ({
  id: o.id ?? `r${at}`, userId: "u", startedAt: at, name: "x", workoutId: o.workoutId, snapshot: { ftp: 250, weightKg: 75, maxHr: 190 },
  summary: { tss: o.tss ?? 60, intensityFactor: o.IF ?? 0.8 } as RideRecord["summary"], category: "endurance", categoryReason: "", drops: 0, compliance: null, source: "live",
});

describe("Trainingsplaene", () => {
  it("alle Workouts der Progressionen existieren; Progressionen werden schwerer", () => {
    for (const [kind, ids] of Object.entries(PROGRESSIONS)) {
      for (const id of ids) expect(byId.has(id), `${kind}: ${id}`).toBe(true);
      if (kind === "recovery") continue;
      const first = workoutInfo(byId.get(ids[0]!)!), last = workoutInfo(byId.get(ids.at(-1)!)!);
      expect(last.tss, kind).toBeGreaterThan(first.tss);
    }
  });
  it("Fitnesslevel aus W/kg und CTL", () => {
    expect(fitnessLevel({ ftp: 160, weightKg: 75, ctl: 30 })).toBe("beginner");
    expect(fitnessLevel({ ftp: 240, weightKg: 75, ctl: 10 })).toBe("beginner");
    expect(fitnessLevel({ ftp: 240, weightKg: 75, ctl: 40 })).toBe("intermediate");
    expect(fitnessLevel({ ftp: 290, weightKg: 75, ctl: 60 })).toBe("advanced");
  });
  it("jede Vorlage × Level × Tage ergibt einen gueltigen Plan", () => {
    for (const t of PLAN_TEMPLATES) for (const level of ["beginner", "intermediate", "advanced"] as const) for (let d = 2; d <= 7; d++) {
      const p = mk(t.id, level, d);
      expect(isValidPlan(p)).toBe(true);
      expect(p.weeks).toHaveLength(t.weeks);
      for (const w of p.weeks) {
        expect(w.sessions).toHaveLength(d);
        expect(new Set(w.sessions.map((s) => s.day)).size).toBe(d); // ein Training pro Tag
        for (const s of w.sessions) expect(byId.has(s.workoutId), s.workoutId).toBe(true);
      }
      if (t.testAtEnd) expect(p.weeks.at(-1)!.sessions.some((s) => s.kind === "test")).toBe(true);
    }
  });
  it("Mesozyklus: Aufbau steigt, Entlastungswoche hat deutlich weniger TSS", () => {
    const p = mk("ftp", "intermediate", 5, 8);
    expect(p.weeks.map((w) => w.focus)).toEqual(["build", "build", "build", "recovery", "build", "build", "build", "test"]);
    expect(p.weeks[2]!.tss).toBeGreaterThan(p.weeks[0]!.tss);
    expect(p.weeks[3]!.tss).toBeLessThan(p.weeks[2]!.tss * 0.75);
    expect(p.weeks[3]!.sessions.filter((s) => isHardKind(s.kind)).length).toBeLessThanOrEqual(1);
    // Einsteiger 2:1, ambitioniert haertere Einheiten als Einsteiger
    expect(mk("ftp", "beginner", 4, 6).weeks.map((w) => w.focus)).toEqual(["build", "build", "recovery", "build", "build", "test"]);
    expect(mk("ftp", "advanced", 4).weeks[1]!.tss).toBeGreaterThan(mk("ftp", "beginner", 4).weeks[1]!.tss);
    // Blockperiodisierung: erste Woche mit mehreren VO2max-Einheiten
    expect(mk("vo2block", "intermediate", 5).weeks[0]!.sessions.filter((s) => s.kind === "vo2").length).toBeGreaterThanOrEqual(3);
  });
  it("Start mitten in der Woche: vergangene Tage fehlen, gelten nicht als verpasst und machen den Plan nicht leichter", () => {
    const thu = START + 3 * DAY;
    const p = createPlan({ id: "p1", template: templateById("ftp")!, level: "intermediate", daysPerWeek: 4, weeks: 8, start: thu, ftp: 250, lib, now: thu });
    expect(p.weeks[0]!.sessions.map((s) => s.day)).toEqual([3, 5, 6]);
    expect(p.weeks[0]!.partial).toBe(true);
    expect(planStatus(p, [], lib, thu).some((s) => s.state === "missed")).toBe(false);
    expect(createPlan({ id: "p1", template: templateById("ftp")!, level: "intermediate", daysPerWeek: 4, weeks: 8, start: thu + 7 * DAY, ftp: 250, lib, now: thu }).weeks[0]!.sessions).toHaveLength(4);
  });
  it("Status: erledigt, ersetzt, verpasst, heute", () => {
    const p = mk("ftp", "intermediate", 3);
    const [s0, s1, s2] = p.weeks[0]!.sessions;
    const d0 = sessionDate(p, 0, s0!.day), d1 = sessionDate(p, 0, s1!.day), d2 = sessionDate(p, 0, s2!.day);
    const rides = [ride(d0 + 18 * 3600_000, { workoutId: s0!.workoutId }), ride(d1 + 19 * 3600_000, { tss: 200 })];
    const st = planStatus(p, rides, lib, d2 + 8 * 3600_000).filter((s) => s.week === 0);
    expect(st.map((s) => s.state)).toEqual(["done", "replaced", "today"]);
    expect(planToday(p, rides, lib, d2 + 8 * 3600_000)?.session.workoutId).toBe(s2!.workoutId);
    expect(planStatus(p, [], lib, d2 + 8 * 3600_000).filter((s) => s.week === 0).map((s) => s.state)).toEqual(["missed", "missed", "today"]);
  });
  it("Anpassung: verpasste Woche → leichter; alles geschafft → anspruchsvoller; Vergangenes bleibt", () => {
    const p = mk("ftp", "intermediate", 3);
    const week2 = START + 7 * DAY + 3600_000;
    const easier = adaptPlan(p, [], lib, 250, week2);
    expect(easier.shift).toBe(-1);
    expect(easier.evaluated).toBe(1);
    expect(easier.adjustments[0]!.note).toMatch(/0 von 3/);
    expect(easier.weeks[0]).toEqual(p.weeks[0]); // vergangene Woche unveraendert
    expect(easier.weeks[1]!.tss).toBeLessThan(p.weeks[1]!.tss);
    expect(adaptPlan(easier, [], lib, 250, week2)).toBe(easier); // idempotent

    // alle Einheiten mit dem geplanten Workout und passender Intensitaet
    const rides = p.weeks[0]!.sessions.map((s) => ride(sessionDate(p, 0, s.day) + 17 * 3600_000, { workoutId: s.workoutId, tss: workoutInfo(byId.get(s.workoutId)!).tss, IF: workoutInfo(byId.get(s.workoutId)!).intensityFactor }));
    const harder = adaptPlan(p, rides, lib, 250, week2);
    expect(harder.shift).toBe(1);
    expect(harder.weeks[1]!.tss).toBeGreaterThan(p.weeks[1]!.tss);
  });
  it("Anpassung: starke Ermuedung → Entlastungswoche; FTP-Anstieg wird gemeldet", () => {
    const p = mk("ftp", "intermediate", 3);
    // sehr hohe Belastung in Woche 1 → TSB stark negativ
    const rides = Array.from({ length: 7 }, (_, i) => ride(START + i * DAY + 3600_000, { tss: 220, id: `h${i}` }));
    const a = adaptPlan(p, rides, lib, 262, START + 7 * DAY + 3600_000);
    expect(a.forcedRecovery).toContain(1);
    expect(a.weeks[1]!.focus).toBe("recovery");
    expect(a.adjustments[0]!.note).toMatch(/Entlastungswoche/);
    expect(a.adjustments[0]!.note).toMatch(/FTP gestiegen \(250 → 262 W\)/);
    expect(a.ftpAtEval).toBe(262);
  });
  it("aktuelle Woche und Pruefung fremder Daten", () => {
    const p = mk("base");
    expect(currentWeek(p, START - DAY)).toBe(-1);
    expect(currentWeek(p, START + 15 * DAY)).toBe(2);
    expect(isValidPlan({ ...p, templateId: "gibtsnicht" })).toBe(false);
    expect(isValidPlan({ ...p, weeks: "x" })).toBe(false);
    expect(isValidPlan(null)).toBe(false);
  });
  it("Anpassung am Montag: die heute schon gefahrene Einheit bleibt stehen; Simulator-Fahrten zählen nicht", () => {
    const p = mk("ftp", "intermediate", 4);
    // Woche 1 komplett verpasst -> Anpassung, ausgeloest erst durch die Fahrt am Montag der Woche 2
    const monday = sessionDate(p, 1, p.weeks[1]!.sessions[0]!.day);
    const first = p.weeks[1]!.sessions[0]!;
    const rides = [ride(monday + 8 * 3600_000, { workoutId: first.workoutId, tss: 80 })];
    const a = adaptPlan(p, rides, lib, 250, monday + 10 * 3600_000);
    expect(a.shift).toBe(-1);
    expect(a.weeks[1]!.sessions[0]).toEqual(first); // nicht nachtraeglich ausgetauscht
    expect(planStatus(a, rides, lib, monday + 10 * 3600_000).find((s) => s.week === 1 && s.session.day === first.day)!.state).toBe("done");
    // mit dem Simulator gefahren: zaehlt nicht als erledigt
    const sim = [{ ...rides[0]!, simulated: true }];
    expect(planStatus(p, sim, lib, monday + 10 * 3600_000).find((s) => s.week === 1 && s.session.day === first.day)!.state).toBe("today");
  });
  it("Wochenindex über die Zeitumstellung (Kalendertage statt 7 × 24 h)", () => {
    const p = { ...mk("base"), startDate: "2026-03-23" }; // Zeitumstellung am So 29.03.
    expect(currentWeek(p, new Date(2026, 2, 30, 0, 30).getTime())).toBe(1); // Mo 00:30 nach der Umstellung
    expect(currentWeek(p, new Date(2026, 2, 29, 23, 30).getTime())).toBe(0);
    const q = { ...mk("base"), startDate: "2026-10-19" }; // Umstellung So 25.10.
    expect(currentWeek(q, new Date(2026, 9, 25, 23, 30).getTime())).toBe(0); // So 23:30 noch Woche 1
    expect(currentWeek(q, new Date(2026, 9, 26, 0, 10).getTime())).toBe(1);
  });
  it("kaputte Pläne aus Sicherungen werden abgelehnt", () => {
    const p = mk("ftp");
    expect(isValidPlan({ ...p, level: "pro" })).toBe(false);
    expect(isValidPlan({ ...p, daysPerWeek: 9 })).toBe(false);
    expect(isValidPlan({ ...p, weeks: p.weeks.map((w, i) => (i === 1 ? { ...w, index: 5 } : w)) })).toBe(false);
    expect(isValidPlan({ ...p, weeks: p.weeks.map((w, i) => (i === 0 ? { ...w, sessions: [{ ...w.sessions[0]!, day: 9 }] } : w)) })).toBe(false);
    expect(isValidPlan({ ...p, weeks: p.weeks.map((w, i) => (i === 0 ? { ...w, sessions: [{ ...w.sessions[0]!, kind: "x" }] } : w)) })).toBe(false);
    expect(isValidPlan({ ...p, forcedRecovery: "x" })).toBe(false);
    expect(isValidPlan(p)).toBe(true);
  });
});
