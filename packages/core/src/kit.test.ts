import { describe, expect, it } from "vitest";
import { DEFAULT_RIDER, dress, effectiveLook, randomRider, shownAvatar } from "./avatar";
import { glassesShapes, riderBust, riderFigure, sockShapes, type Shape } from "./avatarArt";
import { DEFAULT_GLASSES, DEFAULT_SOCKS, GLASSES, SOCKS, glassesById, sockColors, socksById } from "./kit";
import { UNLOCKS } from "./unlocks";
import { seededRandom } from "./demo";

const p = (level: number) => ({ level, rides: 0, km: 0, gainM: 0, prs: 0 });
const flat = (l: Shape[]): Shape[] => l.flatMap((s) => [s, ...flat(s.c ?? [])]);
/** Alle Farben und Zahlen gueltig (kein NaN, kein undefined) */
const clean = (l: Shape[]) => flat(l).every((s) => Object.values(s.a).every((v) => v !== undefined && !/NaN|undefined/.test(String(v))));

describe("Brillen und Socken", () => {
  it("eindeutige Kennungen, Grundausstattung ab Level 1, jede Freischaltung in der Liste", () => {
    for (const list of [GLASSES, SOCKS]) { expect(new Set(list.map((x) => x.id)).size).toBe(list.length); expect(list.length).toBeGreaterThanOrEqual(10); }
    expect(glassesById(DEFAULT_GLASSES).level).toBe(1); expect(socksById(DEFAULT_SOCKS).level).toBe(1);
    for (const g of GLASSES.filter((x) => x.level > 1)) expect(UNLOCKS.find((u) => u.kind === "glasses" && u.id === g.id)?.level).toBe(g.level);
    for (const s of SOCKS.filter((x) => x.level > 1)) expect(UNLOCKS.find((u) => u.kind === "socks" && u.id === s.id)?.level).toBe(s.level);
    expect(glassesById("gibtsnicht").id).toBe(DEFAULT_GLASSES); expect(socksById(undefined).id).toBe(DEFAULT_SOCKS);
  });
  it("jede Brille und jede Socke laesst sich zeichnen, auch die ganze Figur", () => {
    for (const g of GLASSES) { expect(glassesShapes(g).length, g.id).toBeGreaterThan(0); expect(clean(riderBust({ ...DEFAULT_RIDER, glasses: true, glassesStyle: g.id }, "#3da5ff").shapes), g.id).toBe(true); }
    for (const s of SOCKS) for (const side of [-1, 1] as const) { expect(clean(sockShapes(s, side)), s.id).toBe(true); expect(sockColors(s, side)).toBeTruthy(); }
    expect(clean(riderFigure({ ...DEFAULT_RIDER, glasses: true, glassesStyle: "gold", socks: "rainbow" }).shapes)).toBe(true);
  });
  it("verschiedene Brillen sehen verschieden aus", () => {
    const art = GLASSES.map((g) => JSON.stringify(glassesShapes(g)));
    expect(new Set(art).size).toBe(GLASSES.length);
  });
  it("gesperrtes wird durch die Grundausstattung ersetzt, freigeschaltetes bleibt", () => {
    const look = { ...DEFAULT_RIDER, glasses: true, glassesStyle: "gold", socks: "gold" };
    expect(effectiveLook(look, p(1))).toMatchObject({ glassesStyle: "classic", socks: "white" });
    expect(effectiveLook(look, p(50))).toMatchObject({ glassesStyle: "gold", socks: "gold" });
  });
  it("Zufalls-Outfit nur mit Freigeschaltetem", () => {
    const r = seededRandom(5);
    for (let i = 0; i < 60; i++) { const x = randomRider(r, 4); expect(glassesById(x.glassesStyle).level).toBeLessThanOrEqual(4); expect(socksById(x.socks).level).toBeLessThanOrEqual(4); }
  });
});

describe("Gezeigter Avatar = was man traegt", () => {
  it("Sondertrikot, Brille und Socken erscheinen; nicht verdientes faellt weg", () => {
    const a = { style: "rider" as const, color: "#3da5ff", rider: { ...DEFAULT_RIDER, special: "yellow", glasses: true, glassesStyle: "fire" } };
    const shown = shownAvatar(a, p(12)).rider!;
    expect(shown.jersey).not.toBe(DEFAULT_RIDER.jersey); expect(shown.glassesStyle).toBe("fire");
    expect(shownAvatar(a, p(1)).rider!).toMatchObject({ jersey: DEFAULT_RIDER.jersey, glassesStyle: "classic" });
  });
  it("Anziehen: aus dem Emoji wird der Fahrer, ein Foto bleibt", () => {
    expect(dress({ emoji: "🦊", color: "#33d17a" }, { socks: "bee" })).toMatchObject({ style: "rider", rider: { socks: "bee" } });
    expect(dress({ style: "image", image: "data:x", color: "#33d17a" }, { socks: "bee" })).toMatchObject({ style: "image", rider: { socks: "bee" } });
  });
});
