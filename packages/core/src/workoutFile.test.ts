import { describe, expect, it } from "vitest";
import { compressRepeats, detectWorkoutFile, parseWorkoutFile } from "./workoutFile";
import { flattenSteps, workoutDuration, type WorkoutStep } from "./workout";

const ZWO = `<?xml version="1.0"?>
<workout_file>
  <author>Coach</author>
  <name>Sweet Spot 3 &amp; 2</name>
  <description>3 x 10 min SST</description>
  <sportType>bike</sportType>
  <tags><tag name="SST"/></tags>
  <workout>
    <Warmup Duration="600" PowerLow="0.45" PowerHigh="0.75" />
    <SteadyState Duration="300" Power="0.65" Cadence="90"/>
    <IntervalsT Repeat="3" OnDuration="600" OffDuration="300" OnPower="0.9" OffPower="0.55" Cadence="88" CadenceResting="85">
      <textevent timeoffset="10" message="Los!"/>
    </IntervalsT>
    <Ramp Duration="120" PowerLow="0.8" PowerHigh="0.6"/>
    <FreeRide Duration="60" FlatRoad="1"/>
    <Cooldown Duration="300" PowerLow="0.4" PowerHigh="0.65"/>
  </workout>
</workout_file>`;

const MRC = `[COURSE HEADER]
VERSION = 2
UNITS = ENGLISH
DESCRIPTION = VO2 4x4
FILE NAME = VO2max 4x4.mrc
MINUTES PERCENT
[END COURSE HEADER]
[COURSE DATA]
0.00\t50
10.00\t70
10.00\t115
14.00\t115
14.00\t50
18.00\t50
18.00\t115
22.00\t115
22.00\t50
26.00\t50
26.00\t115
30.00\t115
30.00\t50
34.00\t50
34.00\t115
38.00\t115
38.00\t50
43.00\t50
[END COURSE DATA]`;

const ERG = `[COURSE HEADER]
VERSION = 2
UNITS = ENGLISH
FILE NAME = Tempo
FTP = 250
MINUTES WATTS
[END COURSE HEADER]
[COURSE DATA]
0\t125
10\t125
10\t200
30\t200
[END COURSE DATA]`;

describe("Trainingsdateien einlesen", () => {
  it("erkennt das Format aus Name oder Inhalt", () => {
    expect(detectWorkoutFile("a.zwo", "")).toBe("zwo");
    expect(detectWorkoutFile("x.txt", ZWO)).toBe("zwo");
    expect(detectWorkoutFile("x", MRC)).toBe("mrc");
    expect(detectWorkoutFile("x", ERG)).toBe("erg");
    expect(detectWorkoutFile("x.gpx", "<gpx/>")).toBeNull();
  });

  it("ZWO: Bausteine, Wiederholungen, Kadenz und Name", () => {
    const r = parseWorkoutFile(ZWO, "sst.zwo");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const w = r.workout;
    expect(w.name).toBe("Sweet Spot 3 & 2");
    expect(w.custom).toBe(true);
    expect(w.id).toMatch(/^my-file-/);
    expect(w.steps[0]).toMatchObject({ type: "ramp", durationSec: 600, fromPercent: 45, toPercent: 75 });
    expect(w.steps[1]).toMatchObject({ type: "steady", percentFtp: 65, cadence: 90 });
    expect(w.steps[2]).toMatchObject({ type: "repeat", times: 3 });
    const rep = w.steps[2] as Extract<WorkoutStep, { type: "repeat" }>;
    expect(rep.steps).toEqual([
      { type: "steady", durationSec: 600, percentFtp: 90, label: "Belastung", cadence: 88 },
      { type: "steady", durationSec: 300, percentFtp: 55, label: "Erholung", cadence: 85 },
    ]);
    // Rampe darf auch fallen, wie geschrieben
    expect(w.steps[3]).toMatchObject({ type: "ramp", fromPercent: 80, toPercent: 60 });
    expect(w.steps[4]).toMatchObject({ type: "steady", percentFtp: 60, label: "Frei fahren" });
    // Ausfahren wird leichter, auch wenn PowerLow/PowerHigh vertauscht sind
    expect(w.steps[5]).toMatchObject({ type: "ramp", fromPercent: 65, toPercent: 40 });
    expect(workoutDuration(w)).toBe(600 + 300 + 3 * 900 + 120 + 60 + 300);
    expect(r.warnings.join(" ")).toMatch(/Frei fahren/);
  });

  it("ZWO: gleiche Datei = gleiche ID, eigene ID möglich, kein Rad-Training wird abgelehnt", () => {
    const a = parseWorkoutFile(ZWO, "a.zwo"), b = parseWorkoutFile(ZWO, "b.zwo");
    expect(a.ok && b.ok && a.workout.id === b.workout.id).toBe(true);
    const c = parseWorkoutFile(ZWO, "a.zwo", { id: "my-plan-42", source: "intervals.icu" });
    expect(c.ok && c.workout.id).toBe("my-plan-42");
    expect(c.ok && c.workout.description).toMatch(/intervals\.icu/);
    const run = parseWorkoutFile(ZWO.replace("<sportType>bike", "<sportType>run"), "a.zwo");
    expect(run.ok).toBe(false);
  });

  it("MRC: Punkte werden zu Rampen/Dauerabschnitten, Intervalle zu Wiederholungen", () => {
    const r = parseWorkoutFile(MRC, "vo2.mrc");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.kind).toBe("mrc");
    expect(r.workout.name).toBe("VO2max 4x4");
    expect(r.workout.steps[0]).toMatchObject({ type: "ramp", durationSec: 600, fromPercent: 50, toPercent: 70 });
    expect(r.workout.steps[1]).toMatchObject({ type: "repeat", times: 3 });
    expect(workoutDuration(r.workout)).toBe(43 * 60);
    expect(flattenSteps(r.workout.steps).filter((s) => s.type === "steady" && s.percentFtp === 115)).toHaveLength(4);
  });

  it("ERG: Watt mit der FTP aus der Datei, sonst mit der eigenen FTP", () => {
    const r = parseWorkoutFile(ERG, "t.erg", { ftp: 300 });
    expect(r.ok && r.workout.steps).toEqual([
      { type: "steady", durationSec: 600, percentFtp: 50 },
      { type: "steady", durationSec: 1200, percentFtp: 80 },
    ]);
    const own = parseWorkoutFile(ERG.replace("FTP = 250\n", ""), "t.erg", { ftp: 200 });
    expect(own.ok && own.workout.steps[1]).toMatchObject({ percentFtp: 100 });
    expect(parseWorkoutFile(ERG.replace("FTP = 250\n", ""), "t.erg").ok).toBe(false);
  });

  it("lehnt Unsinn ab und hält die Grenzen ein", () => {
    expect(parseWorkoutFile("", "a.zwo").ok).toBe(false);
    expect(parseWorkoutFile("hallo", "a.txt").ok).toBe(false);
    expect(parseWorkoutFile("<workout_file><workout></workout></workout_file>", "a.zwo").ok).toBe(false);
    expect(parseWorkoutFile("x".repeat(600_000), "a.zwo").ok).toBe(false);
    const long = `<workout_file><workout><SteadyState Duration="30000" Power="0.5"/></workout></workout_file>`;
    expect(parseWorkoutFile(long, "a.zwo").ok).toBe(false);
    const hot = parseWorkoutFile(`<workout_file><workout><SteadyState Duration="30" Power="4.0"/></workout></workout_file>`, "a.zwo");
    expect(hot.ok && hot.workout.steps[0]).toMatchObject({ percentFtp: 300 });
    // Steuerzeichen/Tags im Namen landen nicht im Workout
    const evil = parseWorkoutFile(ZWO.replace("Sweet Spot 3 &amp; 2", "A\u0007&lt;script&gt;"), "a.zwo");
    expect(evil.ok && evil.workout.name).toBe("A <script>");
  });

  it("compressRepeats fasst A B A B A B zusammen und lässt Einzelnes stehen", () => {
    const A: WorkoutStep = { type: "steady", durationSec: 60, percentFtp: 120 };
    const B: WorkoutStep = { type: "steady", durationSec: 60, percentFtp: 50 };
    const C: WorkoutStep = { type: "steady", durationSec: 600, percentFtp: 65 };
    expect(compressRepeats([C, A, B, A, B, A, B, C])).toEqual([C, { type: "repeat", times: 3, steps: [A, B] }, C]);
    expect(compressRepeats([A, B, C])).toEqual([A, B, C]);
  });
});
