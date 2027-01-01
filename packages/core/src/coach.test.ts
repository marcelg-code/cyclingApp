import { describe, expect, it } from "vitest";
import {
  MAX_RAMP, PLAN_BONUS, PLAN_TEMPLATES, WORKOUT_LIBRARY as lib, activePause, activeWeeklyGoal, achievementTimeline, adaptPlan, allChallengesDone, createPlan, currentWeek, defaultProfile, estimateFtp,
  ftpHint, ftpIsAssumed, hardBackToBack, isHardKind, isValidPlan, moveSession, pausePlan, planAgenda, planDigest, planEnd, planStatus, planWeekTarget, resumePlan, sessionDate,
  sweatDropBreakdown, sweatDrops, sweatDropsV1, templateById, weeklyChallenges, withFtp, workoutInfo, ymdOf, agendaHeadline, estimatedLoadShare,
  type RideRecord, type TrainingPlan,
} from "./index";

const byId = new Map(lib.map((w) => [w.id, w]));
const START = new Date(2026, 0, 5, 12).getTime(), DAY = 86_400_000, H = 3600_000;
const at = (d: string, h = 18) => { const [y, m, x] = d.split("-").map(Number); return new Date(y!, m! - 1, x!, h).getTime(); };
const mk = (tpl = "ftp", days = 4, o: { weeks?: number; level?: "beginner" | "intermediate" | "advanced"; event?: string } = {}): TrainingPlan =>
  createPlan({ id: "p", template: templateById(tpl)!, level: o.level ?? "intermediate", daysPerWeek: days, weeks: o.weeks ?? 8, start: START, ftp: 250, lib, now: START, ...(o.event ? { custom: { event: o.event } } : {}) });
const ride = (t: number, workoutId: string | undefined, o: { share?: number; intensity?: number; rpe?: number; est?: boolean } = {}): RideRecord => {
  const i = workoutId ? workoutInfo(byId.get(workoutId)!) : { durationSec: 3600, tss: 50, intensityFactor: 0.7 }, share = o.share ?? 1, k = (o.intensity ?? 100) / 100;
  return {
    id: `r${t}`, userId: "u", startedAt: t, name: "x", workoutId, snapshot: { ftp: 250, weightKg: 75, maxHr: 190 }, category: "endurance", categoryReason: "", drops: 0, compliance: null, source: "live",
    summary: { durationSec: i.durationSec * share, tss: i.tss * share * k * k, intensityFactor: i.intensityFactor * k, distanceKm: 20, powerZoneSec: [0, 0, 0, 0, 0, 0, 0], bestEfforts: {} } as unknown as RideRecord["summary"],
    ...(workoutId ? { execution: { doneSec: Math.round(i.durationSec * share), totalSec: i.durationSec, intensity: o.intensity ?? 100 } } : {}), ...(o.rpe ? { feel: { rpe: o.rpe, at: t } } : {}),
  };
};
const week = (p: TrainingPlan, w: number, o: Parameters<typeof ride>[2] = {}) => p.weeks[w]!.sessions.map((s) => ride(sessionDate(p, w, s.day) + 18 * H, s.workoutId, o));
const states = (p: TrainingPlan, rides: RideRecord[], now: number) => planStatus(p, rides, lib, now);

describe("Plan: erst ab 80 % erledigt", () => {
  it("nach 3 Minuten nicht erledigt, ab 80 % schon; Anteil steht dabei", () => {
    const p = mk(), s = p.weeks[0]!.sessions[0]!, d = sessionDate(p, 0, s.day), now = d + 20 * H;
    const st = (share: number) => states(p, [ride(d + 18 * H, s.workoutId, { share })], now)[0]!;
    expect(st(0.05)).toMatchObject({ state: "today", share: expect.closeTo(0.05, 1) });
    expect(st(0.7).state).toBe("today"); // auch nicht „durch andere Fahrt ersetzt“
    expect(st(0.82).state).toBe("done");
    expect(states(p, [ride(d + 18 * H, s.workoutId, { share: 0.7 })], now + DAY)[0]).toMatchObject({ state: "missed" });
  });
});
describe("Plan: Warnzeichen vor der Steigerung", () => {
  const p = mk(), after = START + 7 * DAY;
  it("alles wie geplant → anspruchsvoller", () => expect(adaptPlan(p, week(p, 0), lib, 250, after).shift).toBe(1));
  it("Intensität auf 92 % gestellt → Stufe bleibt; auf 85 % → leichter", () => {
    const a = adaptPlan(p, week(p, 0, { intensity: 92 }), lib, 250, after);
    expect(a.shift).toBe(0); expect(a.adjustments[0]!.note).toMatch(/92 %/);
    expect(adaptPlan(p, week(p, 0, { intensity: 85 }), lib, 250, after).shift).toBe(-1);
  });
  it("fühlte sich deutlich härter an → leichter; passendes Gefühl bremst nicht", () => {
    const a = adaptPlan(p, week(p, 0, { rpe: 10 }), lib, 250, after);
    expect(a.shift).toBe(-1); expect(a.adjustments[0]!.note).toMatch(/härter an als gedacht/);
    expect(adaptPlan(p, week(p, 0, { rpe: 4 }), lib, 250, after).shift).toBe(1);
  });
});
describe("Plan: Wochen wachsen höchstens um 20 %", () => {
  it("alle Vorlagen, Level und Trainingstage", () => {
    const bad: string[] = [];
    for (const t of PLAN_TEMPLATES) for (const level of t.levels) for (const days of [3, 4, 5]) {
      let ref = 0;
      for (const w of createPlan({ id: "p", template: t, level, daysPerWeek: days, weeks: t.weeks, start: START, ftp: 250, lib, now: START }).weeks) {
        if (w.focus !== "build") continue;
        if (ref && w.tss > ref * MAX_RAMP + 1) bad.push(`${t.id} ${level} ${days}: ${Math.round(ref)} → ${w.tss}`);
        ref = Math.max(ref, w.tss);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe("Plan pausieren", () => {
  const p = mk("ftp", 4); // Di Do Sa So
  it("offene Pause: nichts gilt als verpasst, nichts wird bewertet", () => {
    const q = pausePlan(p, { reason: "ill" }, lib, at("2026-01-13"));
    expect(activePause(q, at("2026-01-20"))?.reason).toBe("ill");
    const st = states(q, week(p, 0), at("2026-01-20"));
    expect(st.filter((s) => s.date >= at("2026-01-13", 0)).every((s) => s.state === "paused")).toBe(true);
    expect(adaptPlan(q, [], lib, 250, at("2026-01-27"))).toBe(q);
    expect(isValidPlan(JSON.parse(JSON.stringify(q)))).toBe(true);
  });
  it("10 Tage krank: Plan rückt nach hinten, Wiedereinstieg mit Entlastungswoche", () => {
    const ill = pausePlan(p, { reason: "ill" }, lib, at("2026-01-13")), back = resumePlan(ill, lib, at("2026-01-23"));
    expect(activePause(back, at("2026-01-23"))).toBeNull();
    // Woche 2 (ab 12.1.) hatte noch nichts vor der Pause → sie beginnt am 19.1. neu
    expect(ymdOf(sessionDate(back, 1, 0))).toBe("2026-01-19");
    expect(planEnd(back)).toBe("2026-03-08"); // eine Woche später als 1.3.
    expect(back.weeks[1]!.focus).toBe("recovery");
    expect(currentWeek(back, at("2026-01-23"))).toBe(1);
    expect(back.adjustments.at(-1)!.note).toMatch(/Krank: 10 Tage Pause .*eine Woche nach hinten/);
    const st = states(back, week(p, 0), at("2026-01-23"));
    expect(st.filter((s) => s.state === "missed")).toEqual([]);
    expect(st.find((s) => s.date > at("2026-01-23", 0) && s.state === "planned")).toBeTruthy();
    expect(isValidPlan(JSON.parse(JSON.stringify(back)))).toBe(true);
  });
  it("2 Tage keine Zeit: nichts verschiebt sich; am selben Tag beendet = ungeschehen", () => {
    const q = resumePlan(pausePlan(p, { reason: "time" }, lib, at("2026-01-13")), lib, at("2026-01-15"));
    expect(planEnd(q)).toBe(planEnd(p));
    expect(q.weeks.map((w) => w.focus)).toEqual(p.weeks.map((w) => w.focus));
    expect(states(q, [], at("2026-01-15")).find((s) => ymdOf(s.date) === "2026-01-13")!.state).toBe("paused");
    expect(resumePlan(pausePlan(p, { reason: "time" }, lib, at("2026-01-13")), lib, at("2026-01-13", 20)).pauses).toEqual([]);
  });
  it("Urlaub mit festem Ende: Kalender steht sofort; früher zurück rechnet neu", () => {
    const q = pausePlan(p, { reason: "holiday", from: "2026-01-12", to: "2026-01-25" }, lib, at("2026-01-12"));
    expect(ymdOf(sessionDate(q, 1, 0))).toBe("2026-01-26");
    expect(q.shift).toBe(-1); // 14 Tage
    const d = planDigest(q, [], lib, at("2026-01-14"))!;
    expect(d.focus.slice(0, 4)).toEqual(["build", "pause", "pause", "recovery"]);
    expect(d.pause).toEqual({ from: "2026-01-12", to: "2026-01-25" });
    expect(JSON.stringify(d)).not.toMatch(/holiday|ill/); // der Grund bleibt auf dem Rechner
    const a = planAgenda(d, "2026-01-14");
    expect(a).toMatchObject({ status: "paused", weeks: 8 });
    expect(agendaHeadline(a, "2026-01-14")).toMatch(/^Plan pausiert – weiter in 1\d Tagen/);
    expect(planAgenda(planDigest(q, [], lib, at("2026-01-27", 8))!, "2026-01-27")).toMatchObject({ status: "today", week: 2 });
    const early = resumePlan(q, lib, at("2026-01-19"));
    expect(ymdOf(sessionDate(early, 1, 0))).toBe("2026-01-19");
    expect(early.shift).toBe(0);
  });
  it("Plan auf einen Termin: der Termin bleibt", () => {
    const e = mk("climb", 4, { weeks: 8, event: "2026-02-28" });
    const q = resumePlan(pausePlan(e, { reason: "holiday" }, lib, at("2026-01-13")), lib, at("2026-01-24"));
    expect(planEnd(q)).toBe(planEnd(e));
    expect(q.adjustments.at(-1)!.note).toMatch(/Termin bleibt/);
  });
  it("Auswertung nach der Pause: pausierte Einheiten machen den Plan nicht leichter", () => {
    const q = resumePlan(pausePlan(p, { reason: "time" }, lib, at("2026-01-15")), lib, at("2026-01-19"));
    const done = [...week(p, 0), ride(at("2026-01-13"), p.weeks[1]!.sessions[0]!.workoutId)];
    const a = adaptPlan(q, done, lib, 250, at("2026-01-20"));
    expect(a.adjustments.some((x) => x.delta < 0)).toBe(false);
  });
});

describe("Einheiten verschieben", () => {
  const p = mk("ftp", 4), now = at("2026-01-05");
  it("auf einen freien Tag, Tausch mit belegtem Tag, nie in die Vergangenheit", () => {
    const [a, b] = p.weeks[0]!.sessions;
    const free = moveSession(p, 0, a!.day, 2, now);
    expect(free.weeks[0]!.sessions.find((s) => s.day === 2)!.workoutId).toBe(a!.workoutId);
    const swap = moveSession(p, 0, a!.day, b!.day, now);
    expect(swap.weeks[0]!.sessions.find((s) => s.day === a!.day)!.workoutId).toBe(b!.workoutId);
    expect(moveSession(p, 0, a!.day, 0, at("2026-01-06"))).toBe(p);
    expect(moveSession(p, 0, 0, 3, now)).toBe(p); // am Montag liegt nichts
    expect(isValidPlan(free)).toBe(true);
  });
  it("bleibt beim Anpassen des Plans erhalten", () => {
    const q = moveSession(p, 2, p.weeks[2]!.sessions[0]!.day, 2, now);
    const a = adaptPlan(q, week(q, 0), lib, 250, START + 7 * DAY);
    expect(a.shift).toBe(1);
    expect(a.weeks[2]!.sessions.map((s) => s.day)).toEqual(q.weeks[2]!.sessions.map((s) => s.day));
  });
  it("warnt bei zwei harten Tagen hintereinander", () => {
    const w = { ...p.weeks[0]!, sessions: [{ day: 1, kind: "vo2" as const, workoutId: "vo2-4x4" }, { day: 2, kind: "threshold" as const, workoutId: "thr-2x20" }] };
    expect(hardBackToBack(w)).toEqual([1, 2]);
    expect(hardBackToBack({ ...w, sessions: [w.sessions[0]!, { ...w.sessions[1]!, day: 3 }] })).toBeNull();
  });
});

describe("Wochenziel und Challenges folgen dem Plan", () => {
  const p = mk("ftp", 4);
  it("Ziele aus der Planwoche; wer den Plan fährt, schafft alles – auch in der Entlastungswoche", () => {
    for (const w of [1, 3]) { // Aufbau, Entlastung
      const rides = week(p, w), end = sessionDate(p, w, 6) + 20 * H, t = planWeekTarget(p, rides, lib, end)!;
      expect(t).toMatchObject({ sessions: 4, done: 4, paused: false });
      const ch = weeklyChallenges(rides, end, t);
      expect(ch.filter((c) => !c.done).map((c) => c.title)).toEqual([]);
      const goal = activeWeeklyGoal({ metric: "hours", value: 12 }, t);
      expect(goal.source).toBe("plan");
      expect(goal.goal!.value * 60).toBeLessThanOrEqual(t.minutes);
      expect(goal.goal!.value * 60).toBeGreaterThan(t.minutes * 0.9);
    }
    const easy = weeklyChallenges([], at("2026-01-27"), planWeekTarget(p, [], lib, at("2026-01-27"))).map((c) => c.metric);
    expect(easy).toContain("easyRides");
  });
  it("Pausenwoche: kein Ziel, keine Challenges, kein geschenkter Erfolg", () => {
    const q = pausePlan(p, { reason: "ill" }, lib, at("2026-01-12"));
    const t = planWeekTarget(q, [], lib, at("2026-01-14"))!;
    expect(t.paused).toBe(true);
    expect(weeklyChallenges([], at("2026-01-14"), t)).toEqual([]);
    expect(allChallengesDone([])).toBe(false);
    expect(activeWeeklyGoal({ metric: "hours", value: 5 }, t)).toEqual({ goal: null, source: "paused" });
    expect(achievementTimeline([ride(at("2026-01-14"), undefined)], { weeklyGoal: { metric: "hours", value: 0.5 }, planWeek: () => t }).map((a) => a.kind)).toEqual(["firstRide"]);
  });
  it("vor und nach dem Plan gilt das eigene Ziel", () => {
    expect(planWeekTarget(p, [], lib, START - 7 * DAY)).toBeNull();
    expect(planWeekTarget(p, [], lib, at(planEnd(p)) + 7 * DAY)).toBeNull();
    expect(activeWeeklyGoal({ metric: "km", value: 100 }, null)).toMatchObject({ source: "own", goal: { value: 100 } });
  });
  it("ohne Plan wachsen die Challenges nicht ohne Ende", () => {
    let rides: RideRecord[] = [], first = 0, last = 0;
    for (let w = 0; w < 16; w++) {
      const mon = START + w * 7 * DAY, target = w < 4 ? 240 : weeklyChallenges(rides, mon).find((c) => c.metric === "minutes")!.target;
      if (w === 4) first = target;
      last = target;
      const r = ride(mon + H, undefined);
      rides = [...rides, { ...r, summary: { ...r.summary, durationSec: target * 60 } }];
    }
    expect(last).toBeLessThan(first * 1.5);
  });
});

describe("Schweißtropfen", () => {
  const s = (o: Partial<RideRecord["summary"]>) => ({ workKj: 600, durationSec: 3600, tss: 60, powerZoneSec: [0, 3600, 0, 0, 0, 0, 0], ...o }) as RideRecord["summary"];
  it("Schwelle bringt mehr als Grundlage, aber nicht doppelt", () => {
    const easy = sweatDrops(s({ workKj: 585, tss: 42 })), hard = sweatDrops(s({ workKj: 750, tss: 72, powerZoneSec: [0, 1200, 0, 2400, 0, 0, 0] }));
    expect(hard / easy).toBeGreaterThan(1.2);
    expect(hard / easy).toBeLessThan(1.45);
  });
  it("Aufschlüsselung passt zu alter und neuer Regel", () => {
    const sum = s({ powerZoneSec: [0, 1800, 0, 1800, 0, 0, 0] });
    const total = (x: Parameters<typeof sweatDropBreakdown>[0]) => Math.floor(sweatDropBreakdown(x).reduce((a, b) => a + b.drops, 0));
    expect(total({ summary: sum })).toBe(sweatDropsV1(sum));
    expect(total({ summary: sum, dropRule: 2 })).toBe(sweatDrops(sum));
    expect(total({ summary: sum, dropRule: 2, planBonus: PLAN_BONUS })).toBe(sweatDrops(sum) + PLAN_BONUS);
  });
});

describe("FTP-Hinweis", () => {
  const now = at("2026-06-15");
  const prof = (date: string, watts = 250) => ({ ftpHistory: [{ date: "2026-01-01", watts: 240 }, { date, watts }] });
  const r = (daysAgo: number, best: Record<number, number>, over: Partial<RideRecord> = {}): RideRecord => { const x = ride(now - daysAgo * DAY, undefined); return { ...x, ...over, summary: { ...x.summary, bestEfforts: best } }; };
  it("Start: noch nie bestimmt; eigener Wert hebt das auf", () => {
    const p = defaultProfile();
    expect(ftpHint(p, [], now)?.kind).toBe("first");
    expect(ftpHint({ ftpHistory: [{ date: "2025-01-01", watts: 200 }] }, [], now)?.kind).toBe("first"); // älteres Profil
    const q = withFtp(p, 200, "2026-06-14");
    expect(ftpIsAssumed({ ftpHistory: [{ date: "2026-06-14", watts: 210 }] })).toBe(false);
    expect(ftpHint(withFtp(p, 231, "2026-06-14"), [], now)).toBeNull();
    expect(q.ftpHistory).toHaveLength(1);
  });
  it("Bestwerte belegen mehr; geschätzte Outdoor-Leistung und Demo zählen nicht", () => {
    expect(ftpHint(prof("2026-06-01"), [r(5, { 1200: 280 })], now)).toMatchObject({ kind: "higher", estimate: 266 });
    expect(ftpHint(prof("2026-06-01"), [r(5, { 1200: 265 })], now)).toBeNull();
    expect(estimateFtp([r(5, { 1200: 400 }, { source: "outdoor", outdoor: { powerEstimated: true } }), r(5, { 1200: 400 }, { source: "demo" })], now)).toBeNull();
  });
  it("mehrfach reduzierte harte Trainings → zu hoch; alter Wert → Test fällig", () => {
    const low = [1, 3, 5, 8].map((d) => ({ ...ride(now - d * DAY, "thr-2x20", { intensity: 90 }), category: "threshold" as const }));
    expect(ftpHint(prof("2026-06-01"), low, now)).toMatchObject({ kind: "tooHigh", intensity: 90, rides: 4 });
    const many = Array.from({ length: 8 }, (_, i) => r(i * 5 + 1, {}));
    expect(ftpHint(prof("2026-04-01"), many, now)).toMatchObject({ kind: "due", weeks: 10 });
    expect(ftpHint(prof("2026-04-01"), many.slice(0, 2), now)).toBeNull();
  });
  it("Anteil geschätzter Belastung", () => {
    expect(estimatedLoadShare([r(1, {}), r(2, {}, { outdoor: { powerEstimated: true } })], now)).toBeCloseTo(0.5);
  });
});
it("isHardKind deckt die Warnung ab", () => expect(isHardKind("recovery")).toBe(false));
