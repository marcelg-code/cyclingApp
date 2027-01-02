import { describe, expect, it } from "vitest";
import { WORKOUT_LIBRARY, courseBlocks, courseMatch, rideCourse, seededRandom, simulateWorkout, type Workout } from "./index";

const W = (id: string) => WORKOUT_LIBRARY.find((w) => w.id === id)!;
const course = (w: Workout, o: { seed?: number; ftp?: number; lead?: number; factor?: number; plan?: boolean } = {}) => {
  const ftp = o.ftp ?? 250, s = simulateWorkout(w, { ftp: ftp * (o.factor ?? 1), maxHr: 190, rand: seededRandom(o.seed ?? 1) });
  const lead = new Array<number>(o.lead ?? 0).fill(Math.round(ftp * 0.5));
  return rideCourse({ power: [...lead, ...Array.from(s.power)], ...(o.plan ? { target: s.target } : {}) }, ftp);
};
const kind = (a: ReturnType<typeof course>, b: ReturnType<typeof course>) => courseMatch(a, b)?.kind ?? null;

describe("Gleicher Intensitätsverlauf (% FTP)", () => {
  it("jedes Training erkennt sich wieder: andere FTP, anderes Rauschen, 40 s Vorlauf", () => {
    const missed = WORKOUT_LIBRARY.filter((w) => w.steps.length && kind(course(w), course(w, { seed: 2, ftp: 290, lead: 40 })) !== "same").map((w) => w.id);
    expect(missed).toEqual([]);
  }, 60_000);
  it("Versatz wird gemessen", () => {
    expect(courseMatch(course(W("vo2-4x4")), course(W("vo2-4x4"), { seed: 2, lead: 40 }))!.shiftSec).toBe(40);
    expect(courseMatch(course(W("vo2-4x4"), { lead: 40 }), course(W("vo2-4x4"), { seed: 2 }))!.shiftSec).toBe(-40);
  });
  it("Plan gegen Messung: in RideApp gefahren und importiert passen zusammen", () => {
    expect(kind(course(W("ss-2x15"), { plan: true }), course(W("ss-2x15"), { seed: 4 }))).toBe("same");
  });
  it("andere Trainings sind nicht gleich – auch nicht bei gleicher Dauer oder gleichem Aufbau mit anderer Intensität", () => {
    for (const [a, b] of [["ss-2x20", "thr-2x20"], ["tempo-3x12", "r-climb-surges"], ["z2-60", "ss-2x20"], ["thr-2x20", "vo2-4x4"], ["z2-60", "z2-90"]] as const)
      expect(kind(course(W(a)), course(W(b), { seed: 2 })), `${a}/${b}`).not.toBe("same");
  });
  it("dasselbe Training deutlich leichter gefahren ist höchstens ähnlich; abgebrochen gar nicht", () => {
    expect(kind(course(W("thr-2x20")), course(W("thr-2x20"), { seed: 2, factor: 0.88 }))).toBe("similar");
    const c = course(W("thr-2x20"));
    expect(courseMatch(c, { ...c, pct: c.pct.slice(0, Math.floor(c.pct.length * 0.6)) })).toBeNull();
  });
  it("frei weitergefahren nach dem Workout: der Anhang zählt nicht zum Verlauf", () => {
    const s = simulateWorkout(W("ss-2x15"), { ftp: 250, maxHr: 190, rand: seededRandom(1) }), extra = 1200;
    const longer = rideCourse({ power: [...Array.from(s.power), ...new Array<number>(extra).fill(150)], target: [...Array.from(s.target), ...new Array<null>(extra).fill(null)] }, 250);
    expect(longer.from).toBe("target");
    expect(kind(longer, course(W("ss-2x15"), { seed: 3, plan: true }))).toBe("same");
  });
  it("Blöcke aus der Messung entsprechen dem Plan; ruhige Fahrt in Vierteln", () => {
    for (const [id, n] of [["thr-2x20", 2], ["vo2-4x4", 4], ["ss-3x10", 3], ["r-vo2-3x13-3015", 3]] as const)
      for (const plan of [true, false]) expect(courseBlocks(course(W(id), { plan })), id).toHaveLength(n);
    for (const x of WORKOUT_LIBRARY) if (x.steps.length) expect(courseBlocks(course(x)).length, x.id).toBeGreaterThan(0);
    expect(courseBlocks(course(W("z2-60"))).map((b) => b.label)).toEqual(["1. Viertel", "2. Viertel", "3. Viertel", "4. Viertel"]);
  });
  it("ohne FTP oder zu kurz: nichts zu vergleichen", () => {
    expect(rideCourse({ power: [1, 2, 3] }, 0).pct).toEqual([]);
    const c = rideCourse({ power: new Array(120).fill(200) }, 250); expect(courseMatch(c, c)).toBeNull();
  });
});
