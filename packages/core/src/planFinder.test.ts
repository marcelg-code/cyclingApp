import { describe, expect, it } from "vitest";
import {
  GOAL_LABEL, KNOWLEDGE, PLAN_TEMPLATES, WORKOUT_LIBRARY, adaptPlan, createPlan, findPlans, isHardKind, isValidPlan, matchesPlanText, planForQuery, planSummary,
  planWorkoutInfo, sessionDate, templateById, weeksUntil, type PlanGoal, type PlanQuery,
} from "./index";

const lib = WORKOUT_LIBRARY, info = planWorkoutInfo(lib);
const NOW = new Date(2026, 0, 7, 12).getTime(); // Mittwoch
const q = (o: Partial<PlanQuery> = {}): PlanQuery => ({ goal: "ftp", level: "intermediate", days: [1, 3, 5, 6], hours: 6, ...o });
const LEVELS = ["beginner", "intermediate", "advanced"] as const;

describe("Plan-Datenbank", () => {
  it("mindestens 20 verschiedene Pläne, alle Angaben vollständig, jedes Ziel mehrfach abgedeckt", () => {
    expect(PLAN_TEMPLATES.length).toBeGreaterThanOrEqual(30);
    expect(JSON.stringify(KNOWLEDGE)).toContain(`${PLAN_TEMPLATES.length} Vorlagen`); // Wissen nennt die richtige Zahl (ohne Import: haelt die Web-Ansicht klein)
    expect(new Set(PLAN_TEMPLATES.map((t) => t.id)).size).toBe(PLAN_TEMPLATES.length);
    expect(new Set(PLAN_TEMPLATES.map((t) => t.name)).size).toBe(PLAN_TEMPLATES.length);
    for (const t of PLAN_TEMPLATES) {
      expect(t.weekOptions, t.id).toContain(t.weeks);
      expect(t.weeks, t.id).toBeGreaterThanOrEqual(4);
      expect(Math.max(...t.weekOptions)).toBeLessThanOrEqual(16);
      for (const sl of [t.slots, ...(t.phases ?? []).map((p) => p.slots)]) expect(sl.map((x) => x.prio).sort(), t.id).toEqual([1, 2, 3, 4, 5, 6]);
      for (const ids of Object.values(t.progressions ?? {})) for (const id of ids) expect(info.has(id), `${t.id}: ${id}`).toBe(true);
      if (t.pro) expect(t.source?.url, t.id).toMatch(/^https:\/\//);
      expect(t.testAtEnd && t.taper, t.id).toBeFalsy();
    }
    for (const g of Object.keys(GOAL_LABEL) as PlanGoal[]) expect(PLAN_TEMPLATES.filter((t) => t.goal === g || t.also?.includes(g)).length, g).toBeGreaterThanOrEqual(2);
  });
  it("die Pläne unterscheiden sich wirklich", () => {
    const sig = PLAN_TEMPLATES.map((t) => JSON.stringify(createPlan({ id: "x", template: t, level: "intermediate", daysPerWeek: 5, weeks: 8, start: NOW, ftp: 250, lib, now: NOW }).weeks.map((w) => w.sessions)));
    expect(new Set(sig).size).toBe(PLAN_TEMPLATES.length);
  });
  it("harte Tage liegen nicht nebeneinander (außer in der Blockwoche)", () => {
    for (const t of PLAN_TEMPLATES) for (const level of LEVELS) for (let d = 2; d <= 7; d++) {
      const p = createPlan({ id: "x", template: t, level, daysPerWeek: d, weeks: t.weeks, start: NOW, ftp: 250, lib, now: NOW });
      for (const w of p.weeks) {
        if (t.blockFirstWeek && w.index === 0) continue;
        const hard = w.sessions.filter((x) => isHardKind(x.kind) && x.kind !== "durability").map((x) => x.day);
        for (const day of hard) expect(hard.includes(day + 1), `${t.id} ${level} ${d} Tage, Woche ${w.index + 1}`).toBe(false);
      }
    }
  });
  it("Zuspitzung: deutlich weniger Umfang nach Aufbauwochen, Intensität bleibt", () => {
    for (const t of PLAN_TEMPLATES.filter((x) => x.taper)) {
      const p = createPlan({ id: "x", template: t, level: "intermediate", daysPerWeek: 5, weeks: t.weeks, start: NOW, ftp: 250, lib, now: NOW });
      const mins = p.weeks.map((w) => w.sessions.reduce((a, x) => a + info.get(x.workoutId)!.min, 0));
      const first = p.weeks.findIndex((w) => w.focus === "taper");
      expect(p.weeks[first - 1]!.focus, t.id).toBe("build");
      expect(mins.at(-1)!, t.id).toBeLessThan(mins[first - 1]! * 0.7);
      if (t.slots.some((x) => x.kind !== "longdur" && isHardKind(x.kind) && x.prio <= 5)) expect(p.weeks.at(-1)!.sessions.some((x) => isHardKind(x.kind)), t.id).toBe(true);
    }
  });
  it("Phasen laufen der Reihe nach", () => {
    const p = createPlan({ id: "x", template: templateById("roadrace")!, level: "intermediate", daysPerWeek: 5, weeks: 12, start: NOW, ftp: 250, lib, now: NOW });
    expect([...new Set(p.weeks.map((w) => w.phase))]).toEqual(["Grundlage", "Aufbau", "Rennhärte", undefined]);
  });
  it("Suche im Text: Profi, Ziel, ohne Sonderzeichen", () => {
    const hits = (x: string) => PLAN_TEMPLATES.filter((t) => matchesPlanText(t, x)).map((t) => t.id);
    expect(hits("pogacar")).toEqual(["pro-pogacar"]);
    expect(hits("ronnestad 30/15")).toEqual(["short3015"]);
    expect(hits("profi").length).toBeGreaterThanOrEqual(6);
    expect(hits("")).toHaveLength(PLAN_TEMPLATES.length);
    expect(hits("xyz")).toEqual([]);
  });
});

describe("Plan-Finder", () => {
  it("jedes Ziel × Level × Umfang liefert gültige, begründete Vorschläge; Bestes zuerst", () => {
    for (const goal of Object.keys(GOAL_LABEL) as PlanGoal[]) for (const level of LEVELS) for (const [hours, days] of [[3, [1, 3]], [6, [0, 2, 4, 6]], [12, [0, 1, 2, 3, 5, 6]]] as [number, number[]][]) {
      const r = findPlans(q({ goal, level, hours, days, weekdayMax: 90 }), { lib, ftp: 250, now: NOW });
      expect(r.length, goal).toBeGreaterThanOrEqual(2);
      expect(r.map((x) => x.score)).toEqual([...r.map((x) => x.score)].sort((a, b) => b - a));
      for (const m of r) {
        expect(isValidPlan(m.plan), m.template.id).toBe(true);
        expect(m.reasons.length).toBeGreaterThan(0);
        expect(m.score).toBeLessThanOrEqual(100);
      }
    }
  });
  it("sinnvolle Treffer", () => {
    const top = (o: Partial<PlanQuery>) => findPlans(q(o), { lib, ftp: 250, now: NOW })[0]!.template.id;
    expect(top({ goal: "ftp" })).toBe("ftp");
    expect(top({ goal: "sprint" })).toBe("sprint");
    expect(top({ goal: "comeback", hours: 3, days: [2, 5] })).toMatch(/comeback|maintain/);
    expect(top({ goal: "fitness", hours: 3, days: [1, 3, 5], style: "hard" })).toBe("timecrunched");
    expect(top({ goal: "endurance", level: "beginner", hours: 5 })).toBe("first100");
    expect(top({ goal: "race", hours: 9, days: [1, 2, 3, 5, 6], event: "2026-04-05" })).toBe("roadrace");
  });
  it("Zuschnitt: Wochentage, Zeitlimits und Stunden werden eingehalten", () => {
    for (const t of PLAN_TEMPLATES) {
      const p = planForQuery(t, q({ days: [0, 2, 4, 6], hours: 6, weekdayMax: 65, weekendMax: 180 }), { lib, ftp: 250, id: "a", now: NOW });
      for (const w of p.weeks) for (const x of w.sessions) {
        expect([0, 2, 4, 6]).toContain(x.day);
        expect(info.get(x.workoutId)!.min, `${t.id} ${x.workoutId}`).toBeLessThanOrEqual(x.day === 6 ? 180 : 65);
      }
      // die lange Einheit liegt am Sonntag
      for (const w of p.weeks.filter((v) => v.focus === "build")) { const l = w.sessions.find((x) => x.kind === "long"); if (l) expect(l.day, t.id).toBe(6); }
    }
    for (const t of PLAN_TEMPLATES) for (const w of planForQuery(t, q({ days: [0, 2, 4], hours: 2, weekdayMax: 45 }), { lib, ftp: 250, id: "a", now: NOW }).weeks) for (const x of w.sessions) expect(info.get(x.workoutId)!.min, `${t.id} ${x.workoutId}`).toBeLessThanOrEqual(45);
    const at = (hours: number) => planSummary(planForQuery(templateById("base")!, q({ hours, days: [1, 2, 3, 5, 6] }), { lib, ftp: 250, id: "a", now: NOW }), lib).hoursPerWeek;
    expect(Math.abs(at(5) - 5)).toBeLessThan(0.6);
    expect(Math.abs(at(9) - 9)).toBeLessThan(1);
  });
  it("die lange Fahrt wächst über den Plan und ist die längste Einheit", () => {
    for (const id of ["first100", "base", "ultra", "granfondo"]) for (const level of LEVELS) for (const hours of [5, 8]) {
      const p = planForQuery(templateById(id)!, q({ level, hours, days: [1, 2, 3, 5, 6] }), { lib, ftp: 250, id: "a", now: NOW });
      const longs = p.weeks.filter((w) => w.focus === "build").map((w) => w.sessions.filter((x) => x.kind === "long").map((x) => info.get(x.workoutId)!.min)[0]).filter((x): x is number => x !== undefined);
      expect(longs.at(-1)!, `${id} ${level}`).toBeGreaterThan(longs[0]!);
      expect(longs[0]!, `${id} ${level} Start`).toBeLessThanOrEqual(hours * 60 * 0.4);
      for (const w of p.weeks.filter((v) => v.focus === "build")) { const l = w.sessions.find((x) => x.kind === "long"); if (l) for (const x of w.sessions.filter((y) => !isHardKind(y.kind))) expect(info.get(x.workoutId)!.min).toBeLessThanOrEqual(info.get(l.workoutId)!.min); }
    }
  });
  it("zusätzlicher Schwerpunkt kommt vor, die wichtigste Einheit bleibt", () => {
    const p = planForQuery(templateById("ftp")!, q({ emphasis: "anaerobic" }), { lib, ftp: 250, id: "a", now: NOW });
    const kinds = p.weeks[1]!.sessions.map((x) => x.kind);
    expect(kinds).toContain("anaerobic");
    expect(kinds).toContain("threshold");
  });
  it("Event: Plan endet am Tag davor mit Vorbelastung, zu viel Zeit → späterer Start, zu wenig → Hinweis", () => {
    expect(weeksUntil("2026-01-11", NOW)).toBe(1);
    expect(weeksUntil("2026-01-12", NOW)).toBe(2);
    const event = "2026-04-04"; // Samstag
    const p = planForQuery(templateById("granfondo")!, q({ goal: "endurance", event, days: [1, 3, 4, 6] }), { lib, ftp: 250, id: "a", now: NOW });
    expect(p.weeks).toHaveLength(13);
    const last = p.weeks.at(-1)!;
    expect(last.focus).toBe("taper");
    expect(last.sessions.at(-1)).toMatchObject({ day: 4, kind: "openers" });
    expect(sessionDate(p, 12, 5)).toBe(new Date(2026, 3, 4).getTime());
    const late = planForQuery(templateById("alpine")!, q({ event: "2026-09-06" }), { lib, ftp: 250, id: "a", now: NOW });
    expect(late.weeks).toHaveLength(10);
    expect(sessionDate(late, 9, 6)).toBe(new Date(2026, 8, 6).getTime());
    const short = findPlans(q({ goal: "endurance", event: "2026-01-25" }), { lib, ftp: 250, now: NOW });
    expect(short[0]!.plan.weeks).toHaveLength(3);
    expect(findPlans(q({ goal: "climb", event: "2026-02-01" }), { lib, ftp: 250, now: NOW }).some((m) => m.cautions.some((c) => /Nur 4/.test(c)))).toBe(true);
  });
  it("Warnung, wenn der Einstieg weit über dem bisherigen Pensum liegt", () => {
    const c = (ctl: number) => findPlans(q({ hours: 10, days: [1, 2, 3, 5, 6] }), { lib, ftp: 250, ctl, now: NOW })[0]!.cautions.join();
    expect(c(5)).toMatch(/bisherigen Pensum/);
    expect(c(80)).not.toMatch(/bisherigen Pensum/);
  });
  it("Anpassung behält den Zuschnitt; kaputter Zuschnitt wird abgelehnt", () => {
    const p = planForQuery(templateById("ftp")!, q({ days: [0, 2, 4, 6], weekdayMax: 60 }), { lib, ftp: 250, id: "a", now: NOW });
    const a = adaptPlan(p, [], lib, 250, NOW + 7 * 86_400_000);
    expect(a.shift).toBe(-1);
    for (const w of a.weeks) for (const x of w.sessions) { expect([0, 2, 4, 6]).toContain(x.day); if (x.day < 5) expect(info.get(x.workoutId)!.min).toBeLessThanOrEqual(60); }
    for (const custom of [{ days: [9, 1] }, { days: [1, 1] }, { hours: -1 }, { event: "morgen" }, { emphasis: "toString" }, { weekdayMax: "60" }]) expect(isValidPlan({ ...p, custom }), JSON.stringify(custom)).toBe(false);
  });
});
