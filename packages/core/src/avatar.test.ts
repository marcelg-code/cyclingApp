import { describe, expect, it } from "vitest";
import { DEFAULT_RIDER, SPECIAL_JERSEYS, effectiveLook, initials, randomRider, shareableAvatar } from "./avatar";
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
    expect(effectiveLook(look, { ...p0, gainM: 12_000 })).toMatchObject({ jersey: "#f5f7fb", accent: "#e5304a", pattern: "dots", special: "polka" });
  });
  it("Zufallsfahrer: gueltige Farben, Akzent nie gleich dem Trikot", () => {
    const r = seededRandom(7);
    for (let i = 0; i < 50; i++) { const x = randomRider(r); expect(x.accent).not.toBe(x.jersey); expect(x.helmet).toMatch(/^#[0-9a-f]{6}$/i); }
  });
  it("Community: Foto wird nie geteilt, Sondertrikot nur wenn verdient", () => {
    expect(shareableAvatar({ style: "image", color: "#33d17a", image: "data:image/jpeg;base64,AAAA" }, p0)).toEqual({ style: "initials", color: "#33d17a" });
    expect(shareableAvatar({ style: "rider", color: "#000000", rider: { ...DEFAULT_RIDER, special: "rainbow" } }, p0).rider!.special).toBeUndefined();
    expect(shareableAvatar(undefined, p0)).toEqual({ style: "emoji", color: "#3da5ff" });
    expect(shareableAvatar({ emoji: "🦊", color: "javascript:alert(1)" }, p0)).toEqual({ style: "emoji", color: "#3da5ff", emoji: "🦊" });
  });
});
