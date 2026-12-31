import { describe, expect, it } from "vitest";
import type { RideRecord } from "./aggregate";
import { WORKOUT_LIBRARY as lib } from "./index";
import { DIGEST_MAX_SESSIONS, addDays, agendaHeadline, agendaNote, daysBetween, planAgenda, planIcs, whenLabel, ymdOf, type DigestSession, type PlanDigest } from "./planAgenda";
import { planDigest, workoutSketch } from "./planDigest";
import { createPlan, planStatus, sessionDate } from "./plans";
import { templateById } from "./planTemplates";

const S = (d: string, k: DigestSession["k"], s: DigestSession["s"] = "open"): DigestSession => ({ d, k, n: `Training ${k}`, min: 60, tss: 55, s, p: [50, 90, 50] });
// Montag 4.1.2027
const base: PlanDigest = { name: "FTP steigern", icon: "📈", start: "2027-01-04", focus: ["build", "recovery"], upTo: "2027-01-17",
  sessions: [S("2027-01-05", "threshold"), S("2027-01-07", "endurance"), S("2027-01-09", "vo2"), S("2027-01-12", "recovery"), S("2027-01-16", "test")] };
const withStates = (st: DigestSession["s"][]): PlanDigest => ({ ...base, sessions: base.sessions.map((x, i) => ({ ...x, s: st[i] ?? "open" })) });

describe("Naechste Einheit im Trainingsplan", () => {
  it("heute, morgen, Ruhetag, vor dem Start", () => {
    const t = planAgenda(base, "2027-01-05");
    expect(t).toMatchObject({ status: "today", week: 1, weeks: 2, focus: "build", weekDone: 0, weekTotal: 3 });
    expect(agendaHeadline(t, "2027-01-05")).toBe("Heute: Schwelle");
    const r = planAgenda(withStates(["done"]), "2027-01-06");
    expect(r).toMatchObject({ status: "rest", weekDone: 1, catchUp: null });
    expect(agendaHeadline(r, "2027-01-06")).toBe("Morgen: Grundlage");
    const b = planAgenda(base, "2027-01-01");
    expect(b).toMatchObject({ status: "before", week: 1 });
    expect(agendaNote(b, "2027-01-01")).toBe("Dein Plan startet in 4 Tagen.");
    expect(b.days.map((x) => x.d)).toEqual(["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09", "2027-01-10"]);
  });
  it("erledigt oder ersetzt: zeigt die folgende Einheit", () => {
    for (const s of ["done", "replaced"] as const) {
      const a = planAgenda(withStates([s]), "2027-01-05");
      expect(a.status).toBe("doneToday"); expect(a.next?.d).toBe("2027-01-07"); expect(a.after).toHaveLength(3);
    }
  });
  it("Nachholen nur, wenn morgen keine harte Einheit folgt", () => {
    const d = withStates(["missed"]);
    expect(planAgenda(d, "2027-01-06").catchUp?.d).toBe("2027-01-05");
    const hard = { ...d, sessions: [S("2027-01-05", "threshold", "missed"), S("2027-01-07", "vo2")] };
    expect(planAgenda(hard, "2027-01-06").catchUp).toBeNull();
    // leichte Einheit darf auch vor einem harten Tag nachgeholt werden; aelter als gestern nicht
    expect(planAgenda({ ...hard, sessions: [S("2027-01-05", "endurance", "missed"), S("2027-01-07", "vo2")] }, "2027-01-06").catchUp).not.toBeNull();
    expect(planAgenda(withStates(["missed", "done"]), "2027-01-08").catchUp).toBeNull();
  });
  it("Vorziehen nur am freien Tag und nicht direkt nach einer harten Einheit", () => {
    expect(planAgenda(withStates(["done"]), "2027-01-06").early?.d).toBe("2027-01-07"); // Grundlage nach Schwelle: ok
    expect(planAgenda(withStates(["done", "done"]), "2027-01-08").early?.d).toBe("2027-01-09"); // VO2max nach Grundlage: ok
    expect(planAgenda({ ...base, sessions: [S("2027-01-05", "threshold", "done"), S("2027-01-07", "vo2")] }, "2027-01-06").early).toBeNull();
    expect(planAgenda(base, "2027-01-05").early).toBeNull();
  });
  it("Handy ohne neuen Abgleich: naechste Einheit stimmt, Vergangenes ist unbekannt statt verpasst", () => {
    const a = planAgenda(base, "2027-01-08", "2027-01-05");
    expect(a.next?.d).toBe("2027-01-09");
    expect(a.days.filter((x) => x.item).map((x) => x.item!.state)).toEqual(["unknown", "unknown", "open"]);
    expect(a.catchUp).toBeNull();
  });
  it("Ende des Plans und zu alter Auszug", () => {
    expect(planAgenda(base, "2027-01-18").status).toBe("finished");
    expect(planAgenda(withStates(["done", "done", "done", "done", "done"]), "2027-01-17").status).toBe("finished");
    const old = { ...base, focus: Array(12).fill("build") as PlanDigest["focus"] };
    expect(planAgenda(old, "2027-01-17").status).toBe("stale");
    expect(planAgenda(old, "2027-02-20", "2027-01-05").status).toBe("stale");
    expect(planAgenda(old, "2027-06-20").status).toBe("finished");
  });
  it("Datumstexte, auch ueber Zeitumstellung und Jahreswechsel", () => {
    expect([0, 1, 2, 3, 6, 7, 9, -1].map((n) => whenLabel(addDays("2027-03-26", n), "2027-03-26"))).toEqual(["Heute", "Morgen", "Übermorgen", "Am Montag", "Am Donnerstag", "In 7 Tagen", "In 9 Tagen", "Gestern"]);
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
    expect(addDays("2027-10-30", 2)).toBe("2027-11-01");
  });
});

describe("Auszug aus dem Plan", () => {
  const now = new Date(2027, 0, 13, 12).getTime(); // Mittwoch
  const plan = createPlan({ id: "p", template: templateById("ftp")!, level: "intermediate", daysPerWeek: 4, weeks: 12, start: new Date(2027, 0, 4).getTime(), ftp: 250, lib, now: new Date(2027, 0, 4).getTime() });
  const ride = (t: number, workoutId: string, tss = 60, id = String(t)) => ({ id, startedAt: t, workoutId, source: "live", summary: { tss, durationSec: 3600 } }) as unknown as RideRecord;
  it("laufende Woche + 4, klein und ohne persoenliche Werte", () => {
    const d = planDigest(plan, [], lib, now)!;
    expect(d.sessions[0]!.d >= "2027-01-11").toBe(true);
    expect(d.upTo).toBe("2027-02-14"); expect(d.focus).toHaveLength(12);
    expect(d.sessions.length).toBeLessThanOrEqual(DIGEST_MAX_SESSIONS);
    expect(JSON.stringify(d).length).toBeLessThan(12_000);
    expect(Object.keys(d).sort()).toEqual(["focus", "icon", "name", "sessions", "start", "upTo"]);
    expect(Object.keys(d.sessions[0]!).sort()).toEqual(["d", "k", "min", "n", "p", "s", "tss"]);
    expect(planDigest({ ...plan, templateId: "gibt-es-nicht" }, [], lib, now)).toBeNull();
  });
  it("jedes Training der Kollektion ergibt ein brauchbares Profil", () => {
    for (const w of lib.filter((x) => x.steps.length)) { const s = workoutSketch(w); expect(s.length).toBeGreaterThan(0); expect(s.length).toBeLessThanOrEqual(48); expect(s.every((v) => v >= 0 && v <= 400)).toBe(true); }
  });
  it("montags ist auch der Sonntag davor dabei (nachholbar)", () => {
    const p7 = createPlan({ id: "p", template: templateById("ftp")!, level: "intermediate", daysPerWeek: 7, weeks: 8, start: new Date(2027, 0, 4).getTime(), ftp: 250, lib, now: 0 });
    expect(planDigest(p7, [], lib, new Date(2027, 0, 11, 8).getTime())!.sessions[0]!.d).toBe("2027-01-10");
  });
  it("am Vortag vorgezogen zaehlt als erledigt – die eigene Einheit des Tages geht vor", () => {
    const s = plan.weeks[1]!.sessions.find((x, i, all) => !all.some((y) => y.day === x.day - 1))!;
    const eve = sessionDate(plan, 1, s.day - 1) + 18 * 3600_000;
    const st = planStatus(plan, [ride(eve, s.workoutId)], lib, eve + 3600_000).find((x) => x.week === 1 && x.session.day === s.day)!;
    expect(st.state).toBe("done");
    // zwei Tage vorher zaehlt nicht
    expect(planStatus(plan, [ride(eve - 86_400_000, s.workoutId)], lib, eve).find((x) => x.week === 1 && x.session.day === s.day)!.state).toBe("planned");
    // gleiche Einheit an zwei Tagen hintereinander: eine Fahrt am ersten Tag erledigt nur den ersten
    const twin = { ...plan, weeks: plan.weeks.map((w) => (w.index ? w : { ...w, sessions: [{ day: 1, kind: "endurance" as const, workoutId: "z2-60" }, { day: 2, kind: "endurance" as const, workoutId: "z2-60" }] })) };
    const d1 = sessionDate(twin, 0, 1) + 3600_000;
    expect(planStatus(twin, [ride(d1, "z2-60")], lib, d1).slice(0, 2).map((x) => x.state)).toEqual(["done", "planned"]);
  });
  it("Datum stimmt mit dem Kalender", () => expect(ymdOf(sessionDate(plan, 1, 2))).toBe("2027-01-13"));
});

describe("Kalenderdatei", () => {
  const a = planAgenda(withStates(["done"]), "2027-01-05");
  const ics = planIcs({ ...base, name: "Größer; besser, weiter\nBEGIN:VALARM" }, [a.next!, ...a.after, ...a.days.flatMap((x) => (x.item?.state === "done" ? [x.item] : []))], { time: "18:30", remindMin: 60, now: Date.UTC(2027, 0, 5, 10) });
  it("nur offene Einheiten, Ortszeit, Erinnerung, feste Kennung", () => {
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(4);
    expect(ics).toContain("DTSTART:20270107T183000\r\n"); expect(ics).toContain("DTEND:20270107T193000\r\n");
    expect(ics).toContain("TRIGGER:-PT60M"); expect(new Set(ics.match(/UID:.*/g)).size).toBe(4);
  });
  it("Sonderzeichen geschuetzt, Zeilen hoechstens 75 Byte, keine eingeschleusten Zeilen", () => {
    expect(ics.replace(/\r\n /g, "")).toContain("Größer\\; besser\\, weiter BEGIN:VALARM ·");
    expect(ics.match(/^BEGIN:VALARM/gm)).toHaveLength(4);
    for (const l of ics.split("\r\n")) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    expect(planIcs(base, [a.next!], { time: "99:99", remindMin: 60 })).toContain("T180000");
    expect(planIcs(base, [a.next!], { time: "23:30", remindMin: 60 })).toContain("DTEND:20270108T003000");
  });
});
