import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DistanceFollower, FOLLOW_SNAP_M, MAX_LEAN, MAX_VISUAL_SLOPE, elevationAhead, followDistance, leanAngle, roadAhead, visualHeight, visualSlope } from "./worldView";
import { buildVirtualRoute, courseFromLegs, despikeProfile, routeAt, trimEdgeArtifacts, virtualRoute, VIRTUAL_ROUTES, type VirtualRoute } from "./virtualRoutes";
import { importActivityFile } from "./activityImport";
import { makeUserRoute, virtualFromUserRoute } from "./userRoutes";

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

describe("DistanceFollower: Fahrbild haengt nicht nach", () => {
  /**
   * 30 km/h, Messwert alle 0,5 s (Takt), dazwischen viele andere Aktualisierungen (Trittfrequenz/HF alle ~0,13 s),
   * die denselben Messwert noch einmal melden. 60 Bilder/s. Gemessen: Abstand Anzeige ↔ wahre Distanz.
   */
  function run(extraUpdates: boolean, speed = (_t: number) => 8.33, seconds = 60) {
    const f = new DistanceFollower();
    let truth = 0, t = 0, nextTick = 0.5, lastDist = 0, lastSpeed = speed(0), nextExtra = 0.13;
    const dt = 1 / 60;
    f.measure(0, lastSpeed, 0);
    const errs: number[] = [];
    while (t < seconds) {
      t += dt;
      truth += speed(t) * dt;
      if (t >= nextTick) { lastDist = truth; lastSpeed = speed(t); f.measure(lastDist, lastSpeed, t * 1000); nextTick += 0.5; }
      if (extraUpdates && t >= nextExtra) { f.measure(lastDist, lastSpeed, t * 1000); nextExtra += 0.13; }
      const shown = f.frame(t * 1000, dt, true);
      if (t > 5) errs.push(shown - truth);
    }
    const mean = errs.reduce((a, e) => a + e, 0) / errs.length;
    return { mean, maxBehind: -Math.min(...errs), maxAhead: Math.max(...errs) };
  }

  it("andere Aktualisierungen (gleicher Messwert) verschieben den Zeitanker nicht – kein Rueckstand", () => {
    const a = run(false), b = run(true);
    expect(Math.abs(a.mean)).toBeLessThan(0.3);
    expect(Math.abs(b.mean)).toBeLessThan(0.3);
    expect(b.maxBehind).toBeLessThan(0.6);
    expect(b.mean).toBeCloseTo(a.mean, 5);
  });

  it("Referenz: neuer Zeitanker bei jeder Aktualisierung (alter Fehler) liess das Bild Meter zurueckfallen", () => {
    // Nachbau des alten Verhaltens: bei jeder Aktualisierung base/at neu setzen, auch ohne neuen Messwert
    let truth = 0, t = 0, nextTick = 0.5, base = 0, at = 0, nextExtra = 0.13, shown: number | null = null;
    const dt = 1 / 60, errs: number[] = [];
    while (t < 60) {
      t += dt; truth += 8.33 * dt;
      if (t >= nextTick) { base = truth; at = t; nextTick += 0.5; }
      if (t >= nextExtra) { at = t; nextExtra += 0.13; }
      shown = followDistance(shown, base, 8.33, t - at, dt);
      if (t > 5) errs.push(shown - truth);
    }
    const mean = errs.reduce((a, e) => a + e, 0) / errs.length;
    expect(mean).toBeLessThan(-1); // im Mittel ~1,5 m hinten, mit mehr Geraeten (haeufigere Updates) bis ~4 m
  });

  it("Tempowechsel (Antritt/Abbremsen): Anzeige folgt dicht, nie rueckwaerts", () => {
    const sp = (t: number) => (t % 20 < 10 ? 6 : 12);
    const r = run(true, sp);
    expect(r.maxBehind).toBeLessThan(4);
    expect(r.maxAhead).toBeLessThan(4);
    expect(Math.abs(r.mean)).toBeLessThan(0.8);
  });

  it("Stillstand: bleibt stehen; reset setzt nach Streckenwechsel neu", () => {
    const f = new DistanceFollower();
    f.measure(100, 0, 0);
    expect(f.frame(16, 0.016, false)).toBe(100);
    expect(f.frame(5000, 0.016, false)).toBe(100);
    f.reset();
    f.measure(5, 0, 6000);
    expect(f.frame(6016, 0.016, true)).toBe(5);
    expect(f.frame(6032, 0.016, true, true)).toBe(5);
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
    expect(up.h / up.fwd).toBeLessThanOrEqual(MAX_VISUAL_SLOPE + 1e-9);
    const down = roadAhead(r, 2100, opts).find((p) => p.fwd >= 100)!;
    expect(down.h).toBeLessThan(0);
  });

  it("visualSlope: ungerade, streng monoton, flach bleibt flach, steil bleibt unterscheidbar", () => {
    expect(visualSlope(0)).toBe(0);
    expect(visualSlope(-0.06)).toBeCloseTo(-visualSlope(0.06), 12);
    for (let g = -0.3; g < 0.3; g += 0.005) expect(visualSlope(g + 0.005)).toBeGreaterThan(visualSlope(g));
    expect(visualSlope(0.02) / 0.02).toBeCloseTo(2.5, 1); // sanft: 2,5-fach
    expect(visualSlope(0.18) / visualSlope(0.12)).toBeGreaterThan(1.15); // 18 % sichtbar steiler als 12 %
    expect(visualSlope(1)).toBeLessThanOrEqual(MAX_VISUAL_SLOPE);
  });
});

/** Gezeichnete Neigung eines Abschnitts [d, d+ds], gesehen vom Fahrer an D */
function drawnSlope(r: VirtualRoute, D: number, d: number, ds = 10) {
  const pts = roadAhead(r, D, { seg: 5, count: Math.ceil((d + ds - D) / 5) + 2, maxTurn: 1.15, behind: 0 });
  const h = (x: number) => { const i = pts.findIndex((p) => p.d >= x); if (pts[i]!.d === x) return pts[i]!.h; const a = pts[i - 1]!, b = pts[i]!; return a.h + ((b.h - a.h) * (x - a.d)) / (b.d - a.d); };
  return (h(d + ds) - h(d)) / ds;
}
/** Steigung, mit der Widerstand und Anzeige rechnen (gemittelt ueber denselben Abschnitt) */
function shownGrade(r: VirtualRoute, d: number, ds = 10) {
  let s = 0;
  for (let k = 0; k <= 10; k++) s += routeAt(r, r.profile.grade, d + (ds * k) / 10);
  return s / 11;
}

describe("Steigung im Fahrbild = Steigung der Strecke", () => {
  const legs = [{ len: 400, grade: 0, turn: 0 }, { len: 800, grade: 0.03, turn: 0 }, { len: 600, grade: 0.12, turn: 20 }, { len: 500, grade: 0.18, turn: 0 },
    { len: 900, grade: -0.08, turn: -30 }, { len: 700, grade: 0.06, turn: 0 }, { len: 1500, grade: -0.04, turn: 0 }];
  const r = buildVirtualRoute("t", "t", "", "alpine", courseFromLegs(legs));

  it("jeder Abschnitt hat die scheinbare Steigung seiner echten Steigung – egal wo der Fahrer steht", () => {
    for (const d of [600, 1000, 1500, 2000, 2400, 2800, 3500, 4500]) {
      const want = visualSlope(shownGrade(r, d));
      for (const back of [0, 120, 400, 800]) {
        const D = d - back;
        if (D < 0) continue;
        expect(drawnSlope(r, D, d)).toBeCloseTo(want, 2);
      }
    }
  });

  it("Reihenfolge bleibt: flach < 3 % < 6 % < 12 % < 18 %, Abfahrten zeigen nach unten", () => {
    const at = (d: number) => drawnSlope(r, d - 50, d);
    const flat = at(200), g3 = at(800), g12 = at(1500), g18 = at(2050), down8 = at(2600), g6 = at(3300), down4 = at(4200);
    expect(Math.abs(flat)).toBeLessThan(0.005);
    expect(g3).toBeGreaterThan(0.06);
    expect(g6).toBeGreaterThan(g3);
    expect(g12).toBeGreaterThan(g6);
    expect(g18).toBeGreaterThan(g12 * 1.1);
    expect(down8).toBeLessThan(down4);
    expect(down4).toBeLessThan(-0.07);
  });

  it("eingebaute Strecken: ueberall Neigung = visualSlope(Steigung), auch ueber die Rundengrenze stetig", () => {
    for (const id of VIRTUAL_ROUTES.map((x) => x.id).slice(0, 8)) {
      const vr = virtualRoute(id);
      for (let d = 50; d < vr.lengthM - 50; d += vr.lengthM / 37) expect(drawnSlope(vr, d - 30, d)).toBeCloseTo(visualSlope(shownGrade(vr, d)), 2);
      const L = vr.lengthM;
      expect(Math.abs(visualHeight(vr, L + 0.01) - visualHeight(vr, L - 0.01))).toBeLessThan(0.05);
      expect(Math.abs(visualHeight(vr, 2 * L + 3) - visualHeight(vr, L + 3) - (visualHeight(vr, L + 3) - visualHeight(vr, 3)))).toBeLessThan(1e-6);
    }
  });

  it("importierte Strecken (GPX/FIT): Neigung folgt der beruhigten GPS-Steigung, Vorzeichen stimmt", () => {
    const dir = join(__dirname, "..", "test-data");
    for (const f of ["testfahrt.gpx", "testrunde-route.gpx", "testfahrt-wahoo.fit"]) {
      const act = importActivityFile(f, new Uint8Array(readFileSync(join(dir, f))));
      const vr = virtualFromUserRoute(makeUserRoute({ id: "testroute-1", name: f, origin: "file", points: act.points }));
      let n = 0;
      for (let d = 60; d < vr.lengthM - 60; d += 47) {
        const g = shownGrade(vr, d), s = drawnSlope(vr, d - 80, d);
        expect(s).toBeCloseTo(visualSlope(g), 2);
        if (Math.abs(g) > 0.01) { expect(Math.sign(s)).toBe(Math.sign(g)); n++; }
      }
      expect(n).toBeGreaterThan(5);
    }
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
