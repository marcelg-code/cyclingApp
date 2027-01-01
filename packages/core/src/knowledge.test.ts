import { describe, expect, it } from "vitest";
import { KNOWLEDGE, KNOWLEDGE_GROUPS, knowledgeTopic, searchKnowledge, topicLabel, topicText } from "./knowledge";
import { chilliesFromStrain } from "./catalog";
import { formState } from "./pmc";
import { levelStep, sweatDrops } from "./gamification";
import { POSITIONS, TYRES } from "./bike";

describe("Wissen: Kennzahlen erklärt", () => {
  it("jedes Thema vollständig, eindeutige IDs, Querverweise gültig, Gruppen bekannt", () => {
    const ids = KNOWLEDGE.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(KNOWLEDGE.length).toBeGreaterThanOrEqual(25);
    const groups = new Set(KNOWLEDGE_GROUPS.map((g) => g.id));
    for (const t of KNOWLEDGE) {
      expect(t.title, t.id).toBeTruthy();
      expect(t.short.length, t.id).toBeGreaterThan(20);
      expect(t.body.length, t.id).toBeGreaterThan(0);
      expect(t.inApp.length, t.id).toBeGreaterThan(20);
      expect(groups.has(t.group), t.id).toBe(true);
      for (const r of t.related ?? []) expect(ids, `${t.id} → ${r}`).toContain(r);
    }
    for (const g of KNOWLEDGE_GROUPS) expect(KNOWLEDGE.some((t) => t.group === g.id), g.id).toBe(true);
  });

  it("Leistungszonen-Tabelle entspricht den Zonen der App (aus zones.ts erzeugt)", () => {
    const rows = knowledgeTopic("power-zones")!.body.flatMap((b) => ("table" in b ? b.table.rows : []));
    expect(rows).toHaveLength(7);
    expect(rows[0]![1]).toBe("bis 55 %");
    expect(rows[3]![1]).toBe("91–105 %");
    expect(rows[6]![1]).toBe("über 150 %");
  });

  it("Zahlen im Text stimmen mit der Berechnung überein (Chilis, Form, Tropfen, Level)", () => {
    // Chili-Grenzen 2/4/6/8
    expect([1.4, 1.5, 3.4, 3.5, 5.4, 5.5, 7.9, 8].map(chilliesFromStrain)).toEqual([1, 2, 2, 3, 3, 4, 4, 5]);
    expect(topicText(knowledgeTopic("chillies")!)).toMatch(/unter 1,5 → 1 .* unter 3,5 → 2 .* unter 5,5 → 3 .* unter 8 → 4/);
    // Form-Grenzen +15/+5/−10/−30
    expect([26, 25, 6, 5, -10, -11, -30, -31].map(formState)).toEqual(["transition", "fresh", "fresh", "neutral", "neutral", "optimal", "optimal", "overreached"]);
    expect(topicText(knowledgeTopic("tsb")!)).toMatch(/über \+25.*\+5 bis \+25.*−10 bis \+5.*−30 bis −10.*unter −30/s);
    // Tropfen: 1 h, 600 kJ, 60 TSS → 3000 + 2000 + 3000; harte Zeit ohne Zuschlag
    expect(sweatDrops({ workKj: 600, durationSec: 3600, tss: 60, powerZoneSec: [0, 0, 0, 600, 0, 0, 0] })).toBe(8000);
    expect(topicText(knowledgeTopic("drops")!)).toMatch(/8\.000 Tropfen, als Plan-Einheit 9\.500/);
    expect(levelStep(1)).toBe(5000);
    expect(topicText(knowledgeTopic("levels")!)).toMatch(/5\.000/);
  });

  it("Fahrmodell: CdA- und Crr-Tabellen kommen aus der Garage", () => {
    const tables = knowledgeTopic("physics")!.body.flatMap((b) => ("table" in b ? [b.table] : []));
    expect(tables[0]!.rows.map((r) => r[0])).toEqual(Object.values(POSITIONS).map((p) => p.label));
    expect(tables[1]!.rows.map((r) => r[0])).toEqual(Object.values(TYRES).map((t) => t.label));
    expect(tables[0]!.rows.find((r) => r[0] === POSITIONS.hoods.label)![1]).toBe("0,320 m²");
  });

  it("Suche findet Themen über Titel, Kürzel und Text", () => {
    expect(searchKnowledge("tss")[0]!.id).toBe("tss");
    expect(searchKnowledge("Normalized")[0]!.id).toBe("np");
    expect(searchKnowledge("brezn").map((t) => t.id)).toContain("fun-units");
    expect(searchKnowledge("")).toHaveLength(KNOWLEDGE.length);
    expect(searchKnowledge("xyzunbekannt")).toEqual([]);
    expect(topicLabel(knowledgeTopic("tss")!)).toBe("TSS");
    expect(topicLabel(knowledgeTopic("drops")!)).toBe("Schweißtropfen");
  });
});

describe("Wissen: Fahrbild und Berg", () => {
  it("Text nennt die Werte, mit denen Welt und Physik rechnen", async () => {
    const { knowledgeTopic, topicText, CLIMB_EXAMPLE } = await import("./knowledge");
    const { steadySpeed } = await import("./physics");
    const t = topicText(knowledgeTopic("elevation")!);
    expect(t).toContain("2,5-fach");
    expect(t).toContain("höchstens 32 %");
    expect(t).toContain("29°");
    const flat = Math.round(steadySpeed(250, 0, CLIMB_EXAMPLE.rider, 1.2) * 3.6), steep = Math.round(steadySpeed(250, 0.07, CLIMB_EXAMPLE.rider, 1.2) * 3.6);
    expect(t).toContain(`etwa ${flat} km/h`);
    expect(t).toContain(`rund ${steep} km/h`);
    expect(flat).toBeGreaterThan(33); expect(flat).toBeLessThan(42); // plausibel
    expect(steep).toBeGreaterThan(11); expect(steep).toBeLessThan(17);
  });
});

describe("Wissen: Trainingsdateien", () => {
  it("nennt die Ersatzwerte aus dem Import-Code", async () => {
    const { knowledgeTopic, topicText } = await import("./knowledge");
    const { FREE_RIDE_PERCENT, MAX_EFFORT_PERCENT } = await import("./workoutFile");
    const t = topicText(knowledgeTopic("workout-files")!);
    expect(t).toContain(`„Frei fahren“ ${FREE_RIDE_PERCENT} % FTP`);
    expect(t).toContain(`„Maximal“ ${MAX_EFFORT_PERCENT} % FTP`);
    expect(t).toMatch(/nur Partnerfirmen/);
  });
});

describe("Wissen: Trainingslehre", () => {
  it("eigene Gruppe mit Quellen; App-Angaben passen zum Code", async () => {
    const { KNOWLEDGE, knowledgeTopic, topicText, ctlAfterBreak } = await import("./knowledge");
    const { formState } = await import("./pmc");
    const lehre = KNOWLEDGE.filter((t) => t.group === "lehre");
    expect(lehre.length).toBeGreaterThanOrEqual(10);
    for (const t of lehre) expect(t.sources?.length ?? 0).toBeGreaterThan(0); // jede Aussage belegt
    expect(topicText(knowledgeTopic("zone2")!)).toContain("Z2 = 56–75 % FTP");
    expect(topicText(knowledgeTopic("vo2-intervals")!)).toContain("Z5 = 106–120 % FTP");
    expect(ctlAfterBreak(14)).toBe(71);
    expect(topicText(knowledgeTopic("detraining")!)).toContain("etwa 71 %");
    // Taper: +5 … +25 heisst „Frisch“, darueber „Uebergang“ (Friel)
    expect(formState(6)).toBe("fresh");
    expect(formState(26)).toBe("transition");
    // aktuelle Studien sind verlinkt
    const all = KNOWLEDGE.flatMap((t) => t.sources ?? []).join(" ");
    for (const y of ["2024", "2025"]) expect(all).toContain(`(${y})`);
  });
});

describe("Wissen: Kollektionen", () => {
  it("jede Trainings-Kollektion mit Thema zeigt auf ein vorhandenes Thema", async () => {
    const { COLLECTION_TOPIC, knowledgeTopic } = await import("./knowledge");
    const { COLLECTIONS } = await import("./library");
    for (const c of COLLECTIONS.filter((x) => !x.auto)) {
      expect(COLLECTION_TOPIC[c.id], c.id).toBeTruthy();
      expect(knowledgeTopic(COLLECTION_TOPIC[c.id]!), c.id).toBeTruthy();
    }
  });
});
