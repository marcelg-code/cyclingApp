import { describe, expect, it } from "vitest";
import { DEFAULT_RIDER, KIT_COLORS, SPECIAL_JERSEYS, effectiveLook, initials, randomRider, shareableAvatar } from "./avatar";
import { seededRandom } from "./demo";

const p0 = { level: 1, rides: 0, km: 0, gainM: 0, prs: 0 };

describe("Avatar", () => {
  it("Initialen", () => {
    expect(initials("Marcel Grabher")).toBe("MG");
    expect(initials("marcel")).toBe("MA");
    expect(initials("  ")).toBe("?");
    expect(initials("Élise de la Tour")).toBe("ÉT");
  });
  it("Sondertrikots nur nach Freischaltung, mit Fortschritt", () => {
    const yellow = SPECIAL_JERSEYS.find((j) => j.id === "yellow")!;
    expect(yellow.unlocked({ ...p0, level: 9 })).toBe(false);
    expect(yellow.progress({ ...p0, level: 5 })).toBe(0.5);
    expect(yellow.unlocked({ ...p0, level: 10 })).toBe(true);
    const look = { ...DEFAULT_RIDER, special: "polka" };
    expect(effectiveLook(look, { ...p0, gainM: 9000 })).toMatchObject({ jersey: DEFAULT_RIDER.jersey, special: undefined });
    expect(effectiveLook(look, { ...p0, gainM: 12_000 })).toMatchObject({ special: undefined }); // Hoehenmeter reichen, Level 15 fehlt
    expect(effectiveLook(look, { ...p0, level: 15, gainM: 12_000 })).toMatchObject({ jersey: "#f5f7fb", accent: "#e5304a", pattern: "dots", special: "polka" });
  });
  it("Trikots: Bedingung UND Level, ab Level 30 alle klassischen frei, Premium nur ueber das Level", () => {
    const j = (id: string) => SPECIAL_JERSEYS.find((x) => x.id === id)!;
    expect(j("white").unlocked({ ...p0, rides: 50, level: 2 })).toBe(false);
    expect(j("white").unlocked({ ...p0, rides: 10, level: 3 })).toBe(true);
    expect(j("white").progress({ ...p0, rides: 10, level: 1 })).toBeCloseTo(1 / 3);
    expect(j("pink").unlocked({ ...p0, level: 29, km: 100 })).toBe(false);
    for (const id of ["white", "green", "yellow", "polka", "pink", "champion", "rainbow"]) expect(j(id).unlocked({ ...p0, level: 30 })).toBe(true);
    expect(j("retro").unlocked({ ...p0, level: 39, rides: 999, km: 99_999 })).toBe(false);
    expect(j("retro").unlocked({ ...p0, level: 40 })).toBe(true);
    expect(j("gold").progress({ ...p0, level: 25 })).toBe(0.5);
  });
  it("Zufallsfahrer: gueltige Farben, Akzent nie gleich dem Trikot", () => {
    const r = seededRandom(7);
    for (let i = 0; i < 50; i++) { const x = randomRider(r); expect(x.accent).not.toBe(x.jersey); expect(x.helmet).toMatch(/^#[0-9a-f]{6}$/i); }
  });
  it("Zufallsfahrer fuer Anfaenger: nur freigeschaltete Farben und Muster", () => {
    const r = seededRandom(3);
    for (let i = 0; i < 80; i++) {
      const x = randomRider(r, 1);
      expect(["plain", "stripes"]).toContain(x.pattern);
      expect(KIT_COLORS.slice(0, 6)).toEqual(expect.arrayContaining([x.jersey, x.accent, x.helmet]));
    }
  });
  it("Community: Foto wird nie geteilt, Sondertrikot nur wenn verdient", () => {
    expect(shareableAvatar({ style: "image", color: "#33d17a", image: "data:image/jpeg;base64,AAAA" }, p0)).toEqual({ style: "initials", color: "#33d17a" });
    expect(shareableAvatar({ style: "rider", color: "#000000", rider: { ...DEFAULT_RIDER, special: "rainbow" } }, p0).rider!.special).toBeUndefined();
    expect(shareableAvatar(undefined, p0)).toEqual({ style: "emoji", color: "#3da5ff" });
    expect(shareableAvatar({ emoji: "🦊", color: "javascript:alert(1)" }, p0)).toEqual({ style: "emoji", color: "#3da5ff", emoji: "🦊" });
  });
});
