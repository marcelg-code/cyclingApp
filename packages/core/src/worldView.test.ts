import { describe, expect, it } from "vitest";
import { FOLLOW_SNAP_M, MAX_LEAN, elevationAhead, followDistance, leanAngle, roadAhead, visualRise } from "./worldView";
import { buildVirtualRoute, courseFromLegs, despikeProfile, trimEdgeArtifacts, virtualRoute } from "./virtualRoutes";

/** Fahrt mit unregelmaessigen 1-Hz-Messwerten (0,85–1,2 s) und wechselndem Tempo, 60 Bilder/s. */
function simulate(speeds: (t: number) => number, seconds: number) {
  let dist = 0, t = 0, nextTick = 1, base = 0, baseAt = 0, v = speeds(0), shown: number | null = null;
  const frames: { t: number; shown: number; truth: number }[] = [];
  const dt = 1 / 60;
  let k = 0;
  while (t < seconds) {
    t += dt;
    dist += speeds(t) * dt; // "wahre" Bewegung
    if (t >= nextTick) {
      base = dist; baseAt = t; v = speeds(t);
      nextTick = t + 0.85 + ((k++ * 37) % 36) / 100; // Takt schwankt wie bei React-Renders unter Last
    }
    shown = followDistance(shown, base, v, t - baseAt, dt);
    frames.push({ t, shown, truth: dist });
  }
  return frames;
}

describe("followDistance", () => {
  it("laeuft nie rueckwaerts und springt nicht – auch bei Tempowechseln und schwankendem Takt", () => {
    const speed = (t: number) => 9 + 4 * Math.sin(t / 3) + (t > 20 && t < 22 ? -6 : 0); // Sprint, Bremsen, Anstieg
    const f = simulate(speed, 60);
    let maxStep = 0;
    for (let i = 1; i < f.length; i++) {
      const step = f[i]!.shown - f[i - 1]!.shown;
      expect(step).toBeGreaterThanOrEqual(0);
      maxStep = Math.max(maxStep, step);
    }
    // hoechstens ~1,5-faches Tempo je Bild (13 m/s · 1/60 s · 1,5 ≈ 0,33 m) – kein Satz nach vorn
    expect(maxStep).toBeLessThan(0.4);
    // bleibt nahe an der Wahrheit (Messung ist bis zu 1 s alt)
    const late = f.filter((x) => x.t > 5);
    expect(Math.max(...late.map((x) => Math.abs(x.shown - x.truth)))).toBeLessThan(8);
  });

  it("die alte lineare Hochrechnung sprang dagegen zurueck (Referenz)", () => {
    // gleiche Fahrt, alte Logik: base + v · min(1,2 s, Zeit seit Messung)
    let back = 0, prev = 0;
    const dt = 1 / 60; let t = 0, dist = 0, base = 0, at = 0, v = 10, next = 1, k = 0;
    while (t < 30) {
      t += dt; const s = 8 + 5 * Math.sin(t / 2); dist += s * dt;
      if (t >= next) { base = dist; at = t; v = s; next = t + 0.85 + ((k++ * 37) % 36) / 100; }
      const shown = base + v * Math.min(1.2, t - at);
      if (shown < prev - 0.05) back++;
      prev = shown;
    }
    expect(back).toBeGreaterThan(3);
  });

  it("setzt bei grossen Abweichungen (Streckenwechsel) direkt und bleibt bei Stillstand stehen", () => {
    expect(followDistance(0, 500, 10, 0, 1 / 60)).toBe(500);
    expect(FOLLOW_SNAP_M).toBeGreaterThan(10);
    let d: number | null = 100;
    for (let i = 0; i < 300; i++) d = followDistance(d, 101, 0, 0, 1 / 60);
    expect(d).toBeCloseTo(101, 1);
    expect(followDistance(102, 101, 0, 0, 1 / 60)).toBe(102); // nie zurueck
  });
});

describe("roadAhead", () => {
  const opts = { seg: 5, count: 180, maxTurn: 1.15, behind: 2 };

  it("beginnt genau beim Fahrer: Strassenmitte, Hoehe 0", () => {
    for (const r of [virtualRoute("kehrenberg"), virtualRoute("neonstadt")]) {
      for (const D of [0, 1234.5, 3001.2]) {
        const p = roadAhead(r, D, opts).find((q) => q.fwd === 0)!;
        expect(p.lat).toBe(0);
        expect(p.h).toBe(0);
      }
    }
  });

  it("ist stetig: 1 cm weiter → jeder Punkt bewegt sich nur wenig (auch ueber Segmentgrenzen und in Kehren)", () => {
    const r = virtualRoute("kehrenberg");
    let worst = 0;
    for (let D = 2400; D < 6000; D += 0.37) {
      const a = roadAhead(r, D, opts), b = roadAhead(r, D + 0.01, opts);
      const byD = new Map(b.map((q) => [q.d, q]));
      for (const p of a) {
        const q = byD.get(p.d);
        if (!q || p.fwd <= 0 || p.fwd > 200) continue; // fern dreht das Bild in Kehren stetig mit (Hebel)
        worst = Math.max(worst, Math.abs(p.lat - q.lat), Math.abs(p.h - q.h));
      }
    }
    // 1 cm Bewegung darf hoechstens wenige cm Verschiebung bewirken (vorher: bis zu Metern beim Segmentwechsel)
    expect(worst).toBeLessThan(0.12);
  });

  it("macht Steigungen sichtbar: 6 % voraus → Strasse steigt ueberhoeht an, Abfahrt faellt ab", () => {
    const legs = [{ len: 500, grade: 0, turn: 0 }, { len: 1500, grade: 0.06, turn: 0 }, { len: 1500, grade: -0.06, turn: 0 }];
    const r = buildVirtualRoute("t", "t", "", "alpine", courseFromLegs(legs));
    const up = roadAhead(r, 600, opts).find((p) => p.fwd >= 100)!;
    expect(up.h / up.fwd).toBeGreaterThan(0.1); // sichtbar steiler als echt (6 %)
    expect(up.h / up.fwd).toBeLessThanOrEqual(0.22 + 1e-9);
    const down = roadAhead(r, 2100, opts).find((p) => p.fwd >= 100)!;
    expect(down.h).toBeLessThan(0);
  });

  it("visualRise: monoton, begrenzt, flach bleibt flach", () => {
    expect(visualRise(0, 100)).toBe(0);
    expect(visualRise(1, 100)).toBeGreaterThan(visualRise(0.5, 100));
    expect(visualRise(1000, 100)).toBeLessThanOrEqual(22 + 1e-9);
    expect(visualRise(-1000, 100)).toBeGreaterThanOrEqual(-22 - 1e-9);
  });
});

describe("leanAngle", () => {
  it("folgt tan φ = v²κ/g: 90°-Ecke auf 40 m mit 36 km/h ≈ 20°, Gerade = 0", () => {
    const legs = [{ len: 400, grade: 0, turn: 0 }, { len: 40, grade: 0, turn: 90 }, { len: 400, grade: 0, turn: 0 }];
    const r = buildVirtualRoute("t", "t", "", "city", courseFromLegs(legs));
    const deg = (leanAngle(r, 420, 10) * 180) / Math.PI;
    expect(deg).toBeGreaterThan(12);
    expect(deg).toBeLessThan(26);
    expect(leanAngle(r, 200, 10)).toBeCloseTo(0, 3);
    expect(leanAngle(r, 650, 10)).toBeCloseTo(0, 3); // nach der Kurve wieder aufrecht
  });

  it("sanfter Bogen (Radius ~1 km) bei 30 km/h: kaum Schraeglage, begrenzt auf MAX_LEAN", () => {
    const legs = [{ len: 2000, grade: 0, turn: 115 }];
    const r = buildVirtualRoute("t", "t", "", "lake", courseFromLegs(legs));
    expect(Math.abs((leanAngle(r, 1000, 8.3) * 180) / Math.PI)).toBeLessThan(1);
    expect(Math.abs(leanAngle(r, 1000, 40))).toBeLessThanOrEqual(MAX_LEAN);
  });
});

describe("elevationAhead", () => {
  it("liefert 2 km Vorschau ab dem Fahrer", () => {
    const p = elevationAhead(virtualRoute("waldmauer"), 1500);
    expect(p).toHaveLength(81);
    expect(p[0]!.s).toBe(0);
    expect(p.at(-1)!.s).toBe(2000);
    expect(Math.max(...p.map((x) => x.grade))).toBeGreaterThan(0.07); // die Mauer liegt voraus
  });
});

describe("echte GPS-Spuren fuer die Welt", () => {
  it("Barometer-Einschwingen am Start (+89 m auf 100 m) wird geglaettet, echte Anstiege bleiben", () => {
    const ele = [360, 377, 389, 397, 414, 427, 439, 449, 449.5, 450, 451, 452, ...Array.from({ length: 200 }, (_, i) => 452 + i * 0.6)];
    const out = trimEdgeArtifacts(ele, 10);
    expect(out[0]).toBe(449); // erste plausible Hoehe
    expect(out.slice(7)).toEqual(ele.slice(7)); // dahinter unveraendert (6 % Anstieg bleibt)
  });

  it("Ausreisser in der Hoehe verschwinden, Gesamtanstieg bleibt; Kehren behalten ihren Gesamtwinkel", () => {
    const pts = courseFromLegs([{ len: 1000, grade: 0.03, turn: 0 }, { len: 40, grade: 0, turn: 170 }, { len: 1000, grade: 0.03, turn: 0 }]);
    pts[100] = { ...pts[100]!, ele: (pts[100]!.ele ?? 0) + 15 }; // GPS-Sprung
    const r = buildVirtualRoute("t", "t", "", "alpine", pts, [], true);
    const g = r.profile.grade.map(Math.abs);
    expect(Math.max(...g)).toBeLessThan(0.08); // vorher ±30 % am Sprung
    expect(r.profile.gain).toBeGreaterThan(55);
    expect(r.profile.gain).toBeLessThan(70);
    const total = r.curve.reduce((a, c) => a + c, 0);
    expect(Math.abs(total)).toBeGreaterThan(150); // Kehre bleibt eine Kehre (vorher bei 25° je 10 m gekappt)
    expect(despikeProfile(r.profile).ele.length).toBe(r.profile.ele.length);
  });
});
