import { useEffect, useRef } from "react";
import { DEFAULT_RIDER, RAINBOW_COLORS, glassesById, sockColors, socksById, DistanceFollower, bikeLook, curvatureAt, gateDistance, leanAngle, newBike, roadAhead, routeAt, visualHeight, type BikeLook, type PlacedSurroundings, type RiderLook, type VirtualRoute } from "@rideapp/core";
import { hash, hex, mix } from "./worldColors";
import { bucketRows, clearRows, loadSpecialsFor, coverClassAt, coverGround, coverObjects, drawLabels, drawRow, type SurroundCtx } from "./worldSurroundings";

/**
 * Pseudo-3D-Welt: Die Strasse folgt Kurven und Hoehenprofil der virtuellen Strecke (Geometrie aus core/worldView).
 * - Anzeige-Distanz weich nachgefuehrt (DistanceFollower): kein Vor-/Zurueckspringen, kein Nachhaengen – Zeitanker nur bei neuer Messung
 * - Tempo sichtbar: Leitpfosten alle 25 m nah an der Strasse, Fahrbahnmarkierung, Fahrtwind-Streifen ab ~25 km/h
 * - Strasse vom Fahrer aus aufsummiert (roadAhead): Fahrer steht immer auf der Strassenmitte, Bild aendert sich stetig
 * - Hoehen ueberhoeht (visualHeight/visualSlope): jeder Abschnitt hat die scheinbare Steigung seiner echten Steigung; am Berg Wiegetritt
 * - Schraeglage physikalisch (leanAngle, tan φ = v²κ/g)
 * - Eigene Strecken mit echter Umgebung (OpenStreetMap): Gebaeude, Wahrzeichen, Baeume, Bruecken, Flaechen links/rechts
 *   (worldSurroundings.ts); Himmel, Strasse und Horizont bleiben aus der gewaehlten Welt
 * Gezeichnet wird von hinten nach vorne (Maleralgorithmus), Nebel blendet die Ferne aus.
 */
interface Props {
  route: VirtualRoute;
  distM: number;
  speedMs: number;
  cadence: number;
  /** Farbe der aktuellen Zone (Leuchten unter dem Rad) */
  color: string;
  moving: boolean;
  /** Aussehen aus dem Avatar-Baukasten (Helm, Trikot, Muster, Haut, Brille) */
  look?: RiderLook;
  /** Optik des aktiven Rads (Reifen, Felgen, Lenker, Schutzbleche, Rahmenfarbe, Sitzposition) */
  bike?: BikeLook;
  /** Naechstes Tor (Blockwechsel): Restzeit bis zum Wechsel, Farbe/Beschriftung der naechsten Belastung */
  gate?: { remainingSec: number; color: string; label: string; finish?: boolean } | null;
  /** Ziel erreicht: Konfetti (nicht bei reduzierter Bewegung) */
  celebrate?: boolean;
  /** Echte Umgebung der Strecke (auf die Runde gelegt) */
  surroundings?: PlacedSurroundings | null;
}

/** Hoechster Richtungswinkel, der gezeichnet wird – Kehren laufen seitlich aus dem Bild statt rueckwaerts. */
const MAX_TURN = 1.15;

const DEFAULT_BIKE = bikeLook(newBike("road", "default"));

const SEG = 5;          // m je Segment
const VIEW = 180;       // Segmente Sichtweite (~0,9 km)
const ROAD = 4.2;       // halbe Strassenbreite m
const CAM_H = 3.0;      // Kamerahoehe ueber dem Boden unter dem Fahrer m (etwas erhoeht: Kurven sind frueher zu sehen)
const RIDER_FROM_BOTTOM = 8; // Fahrer steht so viele px ueber dem unteren Rand – genau dort liegt die Strasse unter ihm


type Obj = "tree" | "conifer" | "palm" | "cactus" | "building";
type Far = "hills" | "snowy" | "islands" | "mesa" | "skyline";
interface Theme {
  sky: readonly [string, string]; fog: string;
  /** Seitenstreifen links/rechts (je zwei Toene fuer die Bewegung) */
  left: readonly [string, string]; right: readonly [string, string];
  road: readonly [string, string]; rumble: readonly [string, string]; line: string;
  far: string; farKind: Far;
  obj: Obj; objColor: string; density: number;
  /** Boeschung (bergauf, Strasse ueber dem Gelaende) */
  bank: string;
  /** Objekte nur links (rechts liegt Wasser) */
  leftOnly?: boolean;
  night?: boolean;
  /** Laternen alle n Segmente (beide Seiten) */
  lamps?: number;
}
const ROAD_DAY = { road: ["#4a4f5a", "#474c57"], rumble: ["#d9dde5", "#c0392b"], line: "#f2f2f2" } as const;
const THEMES: Record<VirtualRoute["scenery"], Theme> = {
  lake: { bank: "#2f6e3b", sky: ["#1b3d73", "#7fb4e0"], fog: "#9cc3e6", left: ["#3f8f4e", "#3a8548"], right: ["#3e7fb8", "#3b79b0"], ...ROAD_DAY, far: "#4d6f9a", farKind: "hills", obj: "tree", objColor: "#2f6b3c", density: 0.25, leftOnly: true },
  forest: { bank: "#245c2e", sky: ["#244b6e", "#a7c9d9"], fog: "#a9c4cc", left: ["#2f7a3c", "#2b7037"], right: ["#2f7a3c", "#2b7037"], ...ROAD_DAY, far: "#2e5a46", farKind: "hills", obj: "conifer", objColor: "#1f5a3a", density: 0.75 },
  alpine: { bank: "#4a6f3b", sky: ["#18365e", "#9fc2e8"], fog: "#b7cde3", left: ["#5e8f4a", "#578645"], right: ["#7b8a7a", "#748272"], ...ROAD_DAY, far: "#6c7f99", farKind: "snowy", obj: "conifer", objColor: "#1f5a3a", density: 0.35 },
  // Kueste: tuerkises Meer rechts, Sandstreifen links, Palmen, Inseln am Horizont
  coast: { bank: "#b9a36e", sky: ["#1570b8", "#9fe0f5"], fog: "#bfe8f2", left: ["#e3cf98", "#dcc68c"], right: ["#1ba3b8", "#1898ad"], ...ROAD_DAY, far: "#5f97a8", farKind: "islands", obj: "palm", objColor: "#2f8a43", density: 0.3, leftOnly: true },
  // Canyon: Abendhimmel, Sand und roter Fels, Kakteen, Tafelberge
  desert: { bank: "#a8703f", sky: ["#3a3f8f", "#f5a25a"], fog: "#f1b98a", left: ["#d79b5e", "#cf9357"], right: ["#b8623f", "#ad5b3a"], road: ["#5a4f4a", "#564b46"], rumble: ["#efe2cf", "#b03a2e"], line: "#f6e7c8", far: "#a4533a", farKind: "mesa", obj: "cactus", objColor: "#4d7a3c", density: 0.22 },
  // Stadt bei Nacht: Sterne, Mond, beleuchtete Skyline, Gehweg, Hochhaeuser und Laternen
  city: { bank: "#1d2029", sky: ["#050816", "#1c2550"], fog: "#141a36", left: ["#2b2f3d", "#272b38"], right: ["#2b2f3d", "#272b38"], road: ["#23262f", "#21242c"], rumble: ["#8f96a8", "#d94b8c"], line: "#ffd75e", far: "#161b33", farKind: "skyline", obj: "building", objColor: "#2a3150", density: 0.55, night: true, lamps: 8 },
};
// Sterne einmal festlegen (deterministisch), in drei Helligkeitsstufen – je Stufe ein einziger Pfad
const STARS = [0.45, 0.7, 0.95].map((a, k) => ({
  color: `rgba(230,236,255,${a})`,
  pts: Array.from({ length: 24 }, (_, i) => [hash(k * 100 + i * 3 + 1), hash(k * 100 + i * 3 + 2) * 0.9] as const),
}));

export function World({ route, distM, speedMs, cadence, color, moving, look, bike, gate, celebrate, surroundings }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const state = useRef({
    follow: new DistanceFollower(), speedMs, cadence, color, moving, route, crank: 0, bgShift: 0, lean: 0, climb: 0, pitch: 0, wind: 0,
    look: look ?? DEFAULT_RIDER, bike: bike ?? DEFAULT_BIKE, gate: gate ?? null, gateD: null as number | null, gateLabel: "",
    celebrate: false, celebrateAt: 0, sur: surroundings ?? null,
  });

  // Neue Messung (Takt 0,5 s): nur dann den Zeitanker setzen – andere Aenderungen (Trittfrequenz, Farbe, HF …) duerfen
  // die Hochrechnung nicht auf die alte Distanz zuruecksetzen, sonst haengt das Bild hinterher
  useEffect(() => {
    const s = state.current;
    if (route !== s.route) { s.follow.reset(); s.route = route; } // andere Strecke: Anzeige neu setzen
    s.follow.measure(distM, speedMs, performance.now());
    s.speedMs = speedMs;
  }, [distM, speedMs, route]);
  useEffect(() => {
    const s = state.current;
    s.cadence = cadence; s.color = color; s.moving = moving;
    s.look = look ?? DEFAULT_RIDER; s.bike = bike ?? DEFAULT_BIKE; s.gate = gate ?? null;
    if (celebrate && !s.celebrate) s.celebrateAt = performance.now();
    s.celebrate = !!celebrate;
    s.sur = surroundings ?? null;
    loadSpecialsFor(surroundings);
  }, [cadence, color, moving, look, bike, gate, celebrate, surroundings]);

  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    let raf = 0, last = performance.now();
    const reduced = typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const draw = (now: number) => {
      const s = state.current;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      const W = Math.max(320, cv.clientWidth), H = Math.max(200, cv.clientHeight);
      if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const r = s.route;
      const theme = THEMES[r.scenery];
      // Anzeige-Distanz: faehrt weich auf die gemessene Distanz zu, nie rueckwaerts (reduzierte Bewegung: genau der Messwert)
      const v = s.moving ? s.speedMs : 0;
      const D = s.follow.frame(now, dt, s.moving, reduced);
      s.crank = (s.crank + (s.moving ? (s.cadence / 60) * Math.PI * 2 * dt : 0)) % (Math.PI * 2);

      // Blick hebt sich am Berg (Horizont sinkt), bergab senkt er sich: der kommende Anstieg bleibt unter der Zielbox sichtbar
      const lookAhead = (visualHeight(r, D + 150) - visualHeight(r, D)) / 150;
      const pitchTarget = reduced ? 0 : Math.max(-0.06, Math.min(0.13, lookAhead * 0.7));
      s.pitch += (pitchTarget - s.pitch) * Math.min(1, dt * 0.8);
      const horizon = H * (0.48 + s.pitch), f = H * 0.95, cx = W / 2; // Horizont unter der Zielbox, damit Strasse und Tore sichtbar bleiben
      // Kamera so weit hinter dem Fahrer, dass die Strasse unter ihm genau an seinen Raedern liegt (unabhaengig von der Hoehe des Bilds)
      // Abstand fest (gleiche Strassenbreite am Fahrer), Hoehe so, dass die Strasse genau an seinen Raedern liegt
      const camBack = (CAM_H * f) / Math.max(20, H - RIDER_FROM_BOTTOM - H * 0.48);
      const camH = (Math.max(20, H - RIDER_FROM_BOTTOM - horizon) * camBack) / f;

      // Himmel und Hintergrund (verschiebt sich mit den Kurven: Grad je Meter × Tempo → Grad je Sekunde)
      const degPerM = (curvatureAt(r, D) * 180) / Math.PI;
      if (s.moving && !reduced) s.bgShift = (s.bgShift + degPerM * v * dt * (W / 70)) % (W * 4);
      // Schraeglage nur in der Kurve: tan φ = v²κ/g, weich nachgefuehrt
      const leanTarget = s.moving && !reduced ? leanAngle(r, D, v) : 0;
      s.lean += (leanTarget - s.lean) * Math.min(1, dt * 4);
      // Wiegetritt ab ~5 % Steigung (voll ab 9 %)
      const gradeNow = routeAt(r, r.profile.grade, D);
      const climbTarget = s.moving ? Math.max(0, Math.min(1, (gradeNow - 0.05) / 0.04)) : 0;
      s.climb += (climbTarget - s.climb) * Math.min(1, dt * 2);
      const sky = ctx.createLinearGradient(0, 0, 0, horizon);
      sky.addColorStop(0, theme.sky[0]); sky.addColorStop(1, theme.sky[1]);
      ctx.fillStyle = sky; ctx.fillRect(0, 0, W, horizon + 2);
      const sunX = W * 0.78 - s.bgShift * 0.1;
      if (theme.night) {
        for (const g of STARS) {
          ctx.fillStyle = g.color;
          ctx.beginPath();
          for (const [sx, sy] of g.pts) ctx.rect(((sx * W * 1.5 - s.bgShift * 0.05) % W + W) % W, sy * horizon * 0.8, 1.6, 1.6);
          ctx.fill();
        }
        ctx.fillStyle = "rgba(245,243,225,0.95)";
        ctx.beginPath(); ctx.arc(sunX, horizon * 0.3, 16, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = theme.sky[0];
        ctx.beginPath(); ctx.arc(sunX + 7, horizon * 0.3 - 4, 13, 0, Math.PI * 2); ctx.fill(); // Sichelmond
      } else {
        ctx.fillStyle = r.scenery === "desert" ? "rgba(255,214,150,0.9)" : "rgba(255,244,200,0.85)";
        ctx.beginPath(); ctx.arc(sunX, r.scenery === "desert" ? horizon * 0.62 : horizon * 0.35, r.scenery === "desert" ? 30 : 22, 0, Math.PI * 2); ctx.fill();
      }
      drawBackdrop(ctx, W, horizon, s.bgShift, theme.far, theme.farKind);

      // Projektion: Strasse im Blickrahmen des Fahrers, Kamera camBack m dahinter und CAM_H m ueber seinem Boden
      // g = Gelaende neben der Strasse: bleibt bergauf auf Hoehe des Fahrers (Strasse steigt als Rampe sichtbar an),
      // bergab folgt es der Strasse ins Tal
      type P = { x: number; y: number; g: number; w: number; z: number; k: number; d: number };
      const pts: P[] = roadAhead(r, D, { seg: SEG, count: VIEW, maxTurn: MAX_TURN, behind: Math.min(3, camBack - 0.6) }).map((q) => {
        const z = Math.max(0.4, q.fwd + camBack);
        return { x: cx + (q.lat * f) / z, y: horizon - ((q.h - camH) * f) / z, g: horizon - ((groundHeight(q.h) - camH) * f) / z, w: (ROAD * f) / z, z, k: Math.floor(q.d / SEG), d: q.d };
      });
      // Boden bis zum Horizont
      ctx.fillStyle = theme.left[0];
      ctx.fillRect(0, horizon, W, H - horizon);

      // Tor: Position aus Tempo × Restzeit, weich nachgefuehrt (kein Springen bei Tempowechsel)
      const g = s.gate;
      let gateAt: number | null = null;
      if (g && s.moving) {
        const rem = g.remainingSec - (reduced ? 0 : Math.min(1.2, s.follow.sinceMeasure(now)));
        const target = gateDistance(D, s.speedMs, rem);
        if (s.gateD === null || g.label !== s.gateLabel || Math.abs(target - s.gateD) > 400) s.gateD = target;
        else s.gateD += (target - s.gateD) * Math.min(1, dt * 1.5);
        s.gateD = Math.max(s.gateD, D - 1); // nie hinter dem Fahrer
        s.gateLabel = g.label;
        gateAt = s.gateD;
      } else if (g?.finish && s.gateD !== null) {
        gateAt = s.gateD; // im Ziel angekommen: Zielbogen bleibt stehen
      } else { s.gateD = null; }

      const fogRGB = hex(theme.fog);
      // Echte Umgebung: Objekte im Sichtbereich je Segmentreihe
      const sur = s.sur;
      const rows = sur ? bucketRows(sur, pts, SEG) : null;
      const clear = rows ? clearRows(rows) : null;
      const sc: SurroundCtx = { ctx, f, fog: 0, fogRGB, night: theme.night ?? false, now, reduced, W, road: ROAD, labels: [], labelTop: Math.min(H * 0.4, 170) };
      // Ferne Segmente sind oft < 0,5 px hoch: zu einem Streifen zusammenfassen statt je 5 unsichtbare Flaechen zu fuellen
      let far: P | null = null;
      for (let n = pts.length - 2; n >= 0; n--) {
        const a = pts[n]!, b0 = pts[n + 1]!;
        const b: P = far ?? b0;
        const merge: boolean = n > 0 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.g - b.g) < 0.5;
        far = merge ? b : null;
        const t = Math.min(1, b0.z / (VIEW * SEG));
        const grid = a.d % SEG === 0; // Objekte/Schilder nur an festen Rasterpunkten (nicht am Fahrer)
        const fog = t * t;
        const stripe = a.k % 6 < 3;
        // Seitenstreifen (Gras/Wasser/Fels/Sand/Gehweg)
        const si = stripe ? 0 : 1;
        if (!merge) {
          // Boden links/rechts: echte Flaeche (Wald, Wasser, Feld …) oder Landschaft der Welt (unbekannt: beidseits Land)
          const gl = sur ? coverGround(sur, a.d, -1, si as 0 | 1, theme.night ?? false) ?? hex(theme.left[si]) : hex(theme.left[si]);
          const gr = sur ? coverGround(sur, a.d, 1, si as 0 | 1, theme.night ?? false) ?? hex(theme.left[si]) : hex(theme.right[si]);
          quad(ctx, 0, a.g, a.x, b.g, b.x, mix(gl, fogRGB, fog), W, true);
          quad(ctx, 0, a.g, a.x, b.g, b.x, mix(gr, fogRGB, fog), W, false);
          // Bergauf: Boeschung von der Strasse hinunter zum Gelaende, Bankett auf Strassenhoehe
          if (a.g - a.y > 0.5 || b.g - b.y > 0.5) {
            const wall = mix(hex(theme.bank), fogRGB, fog);
            slope(ctx, a, b, -1, wall); slope(ctx, a, b, 1, wall);
            trap(ctx, a.x, a.y, a.w * SHOULDER, b.x, b.y, b.w * SHOULDER, mix(hex(theme.left[si]), fogRGB, fog));
          }
          // Rand (Rumble) und Strasse
          trap(ctx, a.x, a.y, a.w * 1.12, b.x, b.y, b.w * 1.12, mix(hex(theme.rumble[si]), fogRGB, fog));
          trap(ctx, a.x, a.y, a.w, b.x, b.y, b.w, mix(hex(theme.road[si]), fogRGB, fog));
          if (a.k % 4 < 2 && a.w * 0.025 > 0.15) trap(ctx, a.x, a.y, a.w * 0.025, b.x, b.y, b.w * 0.025, mix(hex(theme.line), fogRGB, fog));
        }

        // Objekte am Rand (deterministisch je Segment)
        const h = hash(a.k);
        const rowItems = rows?.[n];
        sc.fog = fog;
        if (sur) {
          // Bewuchs nach echter Flaeche; nicht neben Gebaeuden nah an der Strasse und nicht vor benannten Wahrzeichen (Lichtung)
          if (grid && a.z > 4) {
            for (const side of [-1, 1] as const) {
              if (clear && (clear[n]! & (side < 0 ? 1 : 2))) continue;
              const cls = coverClassAt(sur, a.d, side);
              if (cls === "none") {
                if (h < theme.density * 0.5 && hash(a.k + 7) < 0.5 === (side < 0)) drawObject(ctx, theme.obj, a.x + (ROAD + 3 + hash(a.k + 3) * 10) * side * (f / a.z), a.g, f / a.z, mix(hex(theme.objColor), fogRGB, fog), hash(a.k + 11), fog, side);
              } else coverObjects(sc, cls, side, a, a.k);
            }
          }
          if (rowItems) drawRow(sc, rowItems, n, pts, D);
        } else if (grid && h < theme.density && a.z > 6) {
          const side = hash(a.k + 7) < 0.5 ? -1 : 1;
          if (!(theme.leftOnly && side === 1)) {
            const off = (ROAD + 3 + hash(a.k + 3) * 10) * side;
            const sx = a.x + (off / ROAD) * a.w, sz = (f / a.z);
            drawObject(ctx, theme.obj, sx, a.g, sz, mix(hex(theme.objColor), fogRGB, fog), hash(a.k + 11), fog, side);
          }
        }
        // Laternen (Stadt): beide Seiten, warmes Licht
        if (grid && theme.lamps && a.k % theme.lamps === 0 && a.z > 4) drawLamps(ctx, a.x, a.y, a.w, f / a.z, fog);
        // Leitpfosten alle 25 m beidseits: nah am Fahrer gut sichtbar, zeigen das Tempo (wie an der Landstrasse)
        if (grid && !theme.lamps && a.k % POST_EVERY === 0 && a.z > 2.5 && a.z < 120) drawPosts(ctx, a.x, a.g, a.y, a.w, f / a.z, fog, theme.leftOnly ?? false);
        // Kilometerschild: km der Runde (ab Runde 2 vorher falsch: Schild nach Welt-km gesetzt, nach Runden-km beschriftet)
        const dHere = a.k * SEG;
        const lapHere = ((dHere % r.lengthM) + r.lengthM) % r.lengthM, lapPrev = (((dHere - SEG) % r.lengthM) + r.lengthM) % r.lengthM;
        if (grid && Math.floor(lapHere / 1000) !== Math.floor(lapPrev / 1000) && lapHere >= 1000 && a.z > 5) {
          drawSign(ctx, a.x + a.w * 1.5, a.y, f / a.z, `${Math.floor(lapHere / 1000)} km`, fog);
        }
        // Hin & zurueck: Vorwarnung 500/200 m, Wendemarke (Pylonen + Wende-Schild), danach „Zurück zum Start“
        if (grid && r.turnaroundM !== undefined && a.z > 2) {
          const T = r.turnaroundM;
          const passes = (m: number) => lapPrev < m && lapHere >= m;
          for (const before of [500, 200]) if (passes(T - before) && a.z > 5) drawSign(ctx, a.x + a.w * 1.5, a.y, f / a.z, `↶ Wende ${before} m`, fog);
          // Marke kurz vor der Wende: die Kehre beginnt (geglaettet) schon ~20 m vorher, dort steht sie noch auf gerader Strasse
          if (passes(T - TURN_MARK_BEFORE) && a.z > camBack * 0.6) drawTurnaround(ctx, a.x, a.y, a.w, f / a.z, fog);
          if (passes(T + 150) && a.z > 5) drawSign(ctx, a.x + a.w * 1.5, a.y, f / a.z, "Zurück zum Start", fog);
        }
        // Zieleinfahrt: Absperrgitter auf den letzten 250 m vor dem Ziel
        if (g?.finish && gateAt !== null && grid && a.k % 2 === 0 && dHere <= gateAt && dHere > gateAt - 250 && a.z > 2 && a.z < 160) {
          drawBarriers(ctx, a.x, a.y, a.w, f / a.z, a.k, fog);
        }
        // Bogen bei Orten (POIs)
        for (const p of r.pois) {
          if (p.kind === "turnaround") continue;
          const lap = Math.floor(dHere / r.lengthM) * r.lengthM;
          const at = lap + p.atM;
          if (grid && at >= dHere && at < dHere + SEG && a.z > 6) drawArch(ctx, a.x, a.y, a.w, f / a.z, p.name, p.kind, fog);
        }
        if (g && gateAt !== null && gateAt >= dHere - SEG && gateAt < dHere + SEG && a.z > 1) {
          // Band ueber die ganze Strasse (2 Segmente = 10 m) – bleibt auch nah am Fahrer gut sichtbar
          trap(ctx, a.x, a.y, a.w, b0.x, b0.y, b0.w, g.finish ? "#f4f4f4" : mix(hex(g.color), fogRGB, fog * 0.6));
          const cells = g.finish ? 12 : 8;
          // Ziel: Schachbrett in zwei Reihen; Tor: helle Streifen
          for (let row = 0; row < (g.finish ? 2 : 1); row++) {
            const y1 = g.finish ? a.y + (b0.y - a.y) * (row / 2) : a.y + 0.7, y2 = g.finish ? a.y + (b0.y - a.y) * ((row + 1) / 2) : b0.y;
            const w1 = g.finish ? a.w + (b0.w - a.w) * (row / 2) : a.w, w2 = g.finish ? a.w + (b0.w - a.w) * ((row + 1) / 2) : b0.w;
            const x1 = g.finish ? a.x + (b0.x - a.x) * (row / 2) : a.x, x2 = g.finish ? a.x + (b0.x - a.x) * ((row + 1) / 2) : b0.x;
            for (let i = row % 2; i < cells; i += 2) {
              const l = -1 + (2 * i) / cells, r2 = l + 2 / cells;
              ctx.fillStyle = g.finish ? "#15171c" : "rgba(255,255,255,0.55)";
              ctx.beginPath();
              ctx.moveTo(x1 + l * w1, y1); ctx.lineTo(x1 + r2 * w1, y1);
              ctx.lineTo(x2 + r2 * w2, y2); ctx.lineTo(x2 + l * w2, y2); ctx.closePath(); ctx.fill();
            }
          }
          // Zielbogen bleibt auch ueber dem Fahrer sichtbar (er faehrt hindurch), Tore nur davor
          if (grid && gateAt >= dHere && a.z > (g.finish ? camBack * 0.6 : camBack + 0.5)) {
            if (g.finish) drawFinish(ctx, a.x, a.y, a.w, f / a.z, fog);
            else drawGate(ctx, a.x, a.y, a.w, f / a.z, g.label, g.color, fog);
          }
        }
      }

      if (sur) drawLabels(sc);

      // Fahrtwind: feine Streifen an den Bildraendern, Dichte und Laenge nach Tempo (ab ~25 km/h, nicht bei reduzierter Bewegung)
      const windTarget = reduced || !s.moving ? 0 : Math.max(0, Math.min(1, (v - 7) / 7));
      s.wind += (windTarget - s.wind) * Math.min(1, dt * 2);
      if (s.wind > 0.02) drawWind(ctx, W, H, horizon, cx, D, s.wind);

      drawRider(ctx, cx, H - RIDER_FROM_BOTTOM, H * 0.32, s.crank, s.look, s.bike, s.color, s.moving, s.lean, theme.night ?? false, reduced ? 0 : s.climb);
      if (s.celebrate && !reduced) drawConfetti(ctx, W, H, (now - s.celebrateAt) / 1000);
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return <canvas ref={canvas} className="world-canvas" role="img" aria-label={`Virtuelle Strecke ${route.name}`} />;
}

/** Wendemarke so viele Meter vor dem Wendepunkt (Beginn der Kehre) */
const TURN_MARK_BEFORE = 30;
/** Leitpfosten: alle POST_EVERY Segmente (25 m). */
const POST_EVERY = 5;
/** Weiss-schwarze Leitpfosten mit Reflektor links (weiss) und rechts (orange), knapp neben dem Bankett. */
function drawPosts(ctx: CanvasRenderingContext2D, x: number, gy: number, ry: number, roadW: number, s: number, fog: number, leftOnly: boolean) {
  const h = 1.1 * s, w = Math.max(1, 0.14 * s);
  if (h < 2) return;
  const y = Math.min(gy, ry);
  ctx.globalAlpha = 1 - fog * 0.8;
  for (const side of leftOnly ? [-1] : [-1, 1]) {
    const px = x + side * roadW * 1.32;
    ctx.fillStyle = "#f2f4f8"; ctx.fillRect(px - w / 2, y - h, w, h);
    ctx.fillStyle = "#1b1f27"; ctx.fillRect(px - w / 2, y - h, w, h * 0.22);
    ctx.fillStyle = side < 0 ? "#ffffff" : "#ff9a1f"; ctx.fillRect(px - w * 0.35, y - h * 0.68, w * 0.7, h * 0.14);
  }
  ctx.globalAlpha = 1;
}
/** Fahrtwind-Streifen: ziehen vom Bildrand nach aussen, Position aus der Distanz (bewegt sich also mit dem Tempo). */
function drawWind(ctx: CanvasRenderingContext2D, W: number, H: number, horizon: number, cx: number, D: number, k: number) {
  ctx.strokeStyle = `rgba(255,255,255,${(0.10 + 0.22 * k).toFixed(3)})`;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  const n = Math.round(6 + 10 * k);
  for (let i = 0; i < n; i++) {
    const side = i % 2 ? 1 : -1;
    const lane = hash(i * 7 + 3);
    // Phase laeuft mit der Distanz: alle 6 m ein Durchlauf vom Rand nach aussen
    const ph = ((D / 6 + hash(i * 13 + 1)) % 1 + 1) % 1;
    const y = horizon + (H - horizon) * (0.25 + 0.7 * lane);
    const x0 = cx + side * (W * (0.28 + 0.2 * ph));
    const len = (18 + 50 * k) * (0.4 + ph);
    const dy = (y - horizon) * 0.08 * (0.4 + ph);
    ctx.moveTo(x0, y); ctx.lineTo(x0 + side * len, y + dy);
  }
  ctx.stroke();
}

/** Hoechste Boeschung (m sichtbar): naher Anstieg = Rampe ueber dem Gelaende, weiter vorn steigt der Hang mit. */
const BANK_MAX = 12;
const groundHeight = (h: number) => (h > 0 ? Math.max(0, h - BANK_MAX) : h);
/** Bankett neben der Strasse (Vielfaches der halben Strassenbreite) und Fuss der Boeschung. */
const SHOULDER = 1.45, SLOPE_FOOT = 2.6;
/** Boeschung einer Seite: vom Bankett auf Strassenhoehe hinunter zum Gelaende. */
function slope(ctx: CanvasRenderingContext2D, a: { x: number; y: number; g: number; w: number }, b: { x: number; y: number; g: number; w: number }, side: -1 | 1, color: string) {
  if (b.y >= a.y + 0.7 && b.g >= a.g) return;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(a.x + side * a.w * SHOULDER, a.y + 0.7); ctx.lineTo(b.x + side * b.w * SHOULDER, b.y);
  ctx.lineTo(b.x + side * b.w * SLOPE_FOOT, b.g); ctx.lineTo(a.x + side * a.w * SLOPE_FOOT, a.g + 0.7);
  ctx.closePath(); ctx.fill();
}
/** Flaeche links bzw. rechts der Strasse zwischen zwei Segmentkanten. */
function quad(ctx: CanvasRenderingContext2D, _l: number, y1: number, x1: number, y2: number, x2: number, color: string, W: number, left: boolean) {
  if (y2 >= y1) return;
  ctx.fillStyle = color;
  ctx.beginPath();
  y1 += 0.7; // minimale Ueberlappung gegen Haarlinien zwischen Segmenten
  if (left) { ctx.moveTo(0, y1); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(0, y2); }
  else { ctx.moveTo(x1, y1); ctx.lineTo(W, y1); ctx.lineTo(W, y2); ctx.lineTo(x2, y2); }
  ctx.closePath(); ctx.fill();
}
function trap(ctx: CanvasRenderingContext2D, x1: number, y1: number, w1: number, x2: number, y2: number, w2: number, color: string) {
  if (y2 >= y1) return;
  ctx.fillStyle = color;
  ctx.beginPath();
  y1 += 0.7;
  ctx.moveTo(x1 - w1, y1); ctx.lineTo(x1 + w1, y1); ctx.lineTo(x2 + w2, y2); ctx.lineTo(x2 - w2, y2);
  ctx.closePath(); ctx.fill();
}
/** Hintergrund am Horizont (verschiebt sich langsam mit den Kurven). */
function drawBackdrop(ctx: CanvasRenderingContext2D, W: number, horizon: number, shift: number, color: string, kind: Far) {
  const period = 520;
  const off = -(((shift * 0.25) % period) + period) % period;
  for (let x0 = off - period; x0 < W + period; x0 += period) {
    ctx.fillStyle = color;
    if (kind === "skyline") { drawSkyline(ctx, x0, horizon, color); continue; }
    ctx.beginPath();
    ctx.moveTo(x0, horizon);
    if (kind === "mesa") {
      // Tafelberge: flache Kuppen mit steilen Flanken
      const mesas = [[20, 70, 0.32], [130, 260, 0.5], [300, 360, 0.24], [380, 500, 0.4]] as const;
      for (const [a, b, ht] of mesas) {
        const y = horizon - ht * horizon * 0.55;
        ctx.lineTo(x0 + a, horizon); ctx.lineTo(x0 + a + 12, y); ctx.lineTo(x0 + b - 12, y); ctx.lineTo(x0 + b, horizon);
      }
    } else if (kind === "islands") {
      // flache Inseln weit draussen auf dem Meer
      const isl = [[40, 180, 0.12], [260, 330, 0.07], [390, 500, 0.16]] as const;
      for (const [a, b, ht] of isl) {
        ctx.lineTo(x0 + a, horizon);
        ctx.quadraticCurveTo(x0 + (a + b) / 2, horizon - ht * horizon * 1.1, x0 + b, horizon);
      }
    } else {
      const peaks = [[60, 0.45], [150, 0.75], [240, 0.5], [330, 0.9], [430, 0.55], [520, 0]] as const;
      for (const [px, ph] of peaks) ctx.lineTo(x0 + px, horizon - ph * horizon * 0.55);
      ctx.lineTo(x0 + period, horizon);
      ctx.closePath(); ctx.fill();
      if (kind === "snowy") {
        ctx.fillStyle = "rgba(240,246,255,0.85)";
        for (const [px, ph] of peaks) {
          if (ph < 0.7) continue;
          const tx = x0 + px, ty = horizon - ph * horizon * 0.55;
          ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(tx - 22, ty + 26); ctx.lineTo(tx + 22, ty + 26); ctx.closePath(); ctx.fill();
        }
      }
      continue;
    }
    ctx.lineTo(x0 + period, horizon);
    ctx.closePath(); ctx.fill();
  }
}
/** Skyline mit erleuchteten Fenstern (feste Anordnung je Periode). */
const SKYLINE = Array.from({ length: 14 }, (_, i) => ({ x: i * 37 + hash(i + 40) * 8, w: 24 + hash(i + 50) * 14, h: 0.15 + hash(i + 60) * 0.55 }));
// Einmal gezeichnet und nur noch kopiert (statt hunderter Fenster je Bild)
let skyCache: { key: string; img: HTMLCanvasElement } | null = null;
function drawSkyline(ctx: CanvasRenderingContext2D, x0: number, horizon: number, color: string) {
  const key = `${Math.round(horizon)}|${color}`;
  if (!skyCache || skyCache.key !== key) {
    const img = document.createElement("canvas");
    img.width = 520; img.height = Math.max(1, Math.ceil(horizon));
    const c = img.getContext("2d");
    if (!c) return;
    for (const b of SKYLINE) {
      const top = horizon - b.h * horizon * 0.6;
      c.fillStyle = color;
      c.fillRect(b.x, top, b.w, horizon - top);
      c.fillStyle = "rgba(255,214,120,0.55)";
      for (let wy = top + 5; wy < horizon - 4; wy += 9) {
        for (let wx = 4; wx < b.w - 4; wx += 7) if (hash(Math.round(b.x * 13 + wx * 7 + wy)) < 0.32) c.fillRect(b.x + wx, wy, 2.5, 3);
      }
    }
    skyCache = { key, img };
  }
  ctx.drawImage(skyCache.img, x0, 0);
}
function drawObject(ctx: CanvasRenderingContext2D, kind: Obj, x: number, y: number, s: number, color: string, rnd: number, fog: number, side: number) {
  if (kind === "tree" || kind === "conifer") return drawTree(ctx, x, y, s, color, kind === "conifer");
  if (kind === "palm") return drawPalm(ctx, x, y, s, color, rnd);
  if (kind === "cactus") return rnd < 0.4 ? drawRock(ctx, x, y, s, fog) : drawCactus(ctx, x, y, s, color);
  return drawBuilding(ctx, x, y, s, rnd, fog, side);
}
function drawPalm(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string, rnd: number) {
  const h = (10 + rnd * 4) * s;
  if (h < 3) return;
  const bend = (rnd - 0.5) * 3 * s;
  ctx.strokeStyle = "#8a6a45"; ctx.lineWidth = Math.max(1, 0.4 * s); ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + bend * 0.2, y - h * 0.6, x + bend, y - h); ctx.stroke();
  ctx.fillStyle = color;
  const tx = x + bend, ty = y - h, l = 3.4 * s;
  for (const a of [-2.7, -2.1, -1.3, -0.4, 0.4]) {
    const ex = tx + Math.cos(a) * l * (a < -2 || a > 0 ? 1 : 0.8), ey = ty + Math.sin(a) * l * 0.5 + l * 0.35;
    ctx.beginPath(); ctx.moveTo(tx, ty); ctx.quadraticCurveTo((tx + ex) / 2, ty - l * 0.35, ex, ey); ctx.quadraticCurveTo((tx + ex) / 2, ty - l * 0.1, tx, ty); ctx.fill();
  }
}
function drawCactus(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string) {
  const h = 5 * s, w = 0.7 * s;
  if (h < 3) return;
  ctx.fillStyle = color;
  ctx.fillRect(x - w / 2, y - h, w, h);
  ctx.fillRect(x - w * 2.2, y - h * 0.55, w * 1.7, w * 0.6); ctx.fillRect(x - w * 2.2, y - h * 0.85, w * 0.6, h * 0.32);
  ctx.fillRect(x + w * 0.5, y - h * 0.4, w * 1.6, w * 0.6); ctx.fillRect(x + w * 1.5, y - h * 0.7, w * 0.6, h * 0.32);
}
function drawRock(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, fog: number) {
  const w = 2.6 * s, h = 1.6 * s;
  if (w < 3) return;
  ctx.globalAlpha = 1 - fog * 0.6;
  ctx.fillStyle = "#9b4d33";
  ctx.beginPath(); ctx.moveTo(x - w, y); ctx.lineTo(x - w * 0.7, y - h); ctx.lineTo(x + w * 0.5, y - h * 1.1); ctx.lineTo(x + w, y); ctx.closePath(); ctx.fill();
  ctx.globalAlpha = 1;
}
function drawBuilding(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, rnd: number, fog: number, side: number) {
  const w = (6 + rnd * 6) * s, h = (12 + rnd * 22) * s;
  if (w < 3) return;
  // nach aussen versetzt, damit die Fassade die Strasse nicht verdeckt
  const left = side < 0 ? x - w : x;
  ctx.globalAlpha = 1 - fog * 0.85;
  ctx.fillStyle = rnd < 0.5 ? "#232a45" : "#2c2440";
  ctx.fillRect(left, y - h, w, h);
  if (w > 14) {
    // alle Fenster eines Hauses als ein Pfad (ein fill statt bis zu 28)
    ctx.fillStyle = rnd < 0.3 ? "rgba(120,220,255,0.7)" : "rgba(255,214,120,0.7)";
    const cw = w / 5, ch = h / 9, seed = Math.floor(rnd * 1000);
    ctx.beginPath();
    for (let r = 1; r < 8; r += 1) for (let c = 0; c < 4; c++) if (hash(seed + r * 7 + c) < 0.45) ctx.rect(left + cw * (c + 0.6), y - h + ch * r, cw * 0.5, ch * 0.5);
    ctx.fill();
  }
  if (rnd > 0.8 && w > 10) { ctx.fillStyle = "#d94b8c"; ctx.fillRect(left + w * 0.15, y - h * 0.35, w * 0.7, Math.max(1, s * 0.6)); } // Neonband
  ctx.globalAlpha = 1;
}
function drawLamps(ctx: CanvasRenderingContext2D, x: number, y: number, roadW: number, s: number, fog: number) {
  const h = 5.5 * s;
  if (h < 3) return;
  ctx.globalAlpha = 1 - fog * 0.7;
  // beide Masten, beide Lichthoefe und beide Lampen je als ein Pfad
  const L = x - roadW * 1.35, R = x + roadW * 1.35, pw = Math.max(1, 0.16 * s), r = Math.max(1, 0.4 * s);
  ctx.fillStyle = "#59607a";
  ctx.fillRect(L - pw / 2, y - h, pw, h); ctx.fillRect(R - pw / 2, y - h, pw, h);
  if (s > 1.2) { // Lichthof erst, wenn er sichtbar ist
    ctx.fillStyle = "rgba(255,210,110,0.18)";
    ctx.beginPath(); ctx.arc(L + 0.5 * s, y - h, 2.2 * s, 0, Math.PI * 2); ctx.moveTo(R - 0.5 * s + 2.2 * s, y - h); ctx.arc(R - 0.5 * s, y - h, 2.2 * s, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = "#ffe3a1";
  ctx.beginPath(); ctx.arc(L + 0.5 * s, y - h, r, 0, Math.PI * 2); ctx.moveTo(R - 0.5 * s + r, y - h); ctx.arc(R - 0.5 * s, y - h, r, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
}
function drawTree(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string, conifer: boolean) {
  const h = 9 * s, w = 3.2 * s;
  if (h < 2) return;
  ctx.fillStyle = "#4a3426";
  ctx.fillRect(x - w * 0.08, y - h * 0.25, w * 0.16, h * 0.25);
  ctx.fillStyle = color;
  ctx.beginPath();
  if (conifer) { ctx.moveTo(x, y - h); ctx.lineTo(x + w / 2, y - h * 0.2); ctx.lineTo(x - w / 2, y - h * 0.2); }
  else { ctx.ellipse(x, y - h * 0.6, w * 0.6, h * 0.42, 0, 0, Math.PI * 2); }
  ctx.closePath(); ctx.fill();
}
function drawSign(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, text: string, fog: number) {
  const h = 2.2 * s, w = 1.6 * s;
  if (w < 4) return;
  ctx.globalAlpha = 1 - fog * 0.8;
  ctx.fillStyle = "#cfd5e2"; ctx.fillRect(x - s * 0.05, y - h, s * 0.1, h);
  ctx.fillStyle = "#f4f6fb"; ctx.fillRect(x - w / 2, y - h - w * 0.6, w, w * 0.6);
  ctx.fillStyle = "#1d2a44"; ctx.font = `700 ${Math.max(6, w * 0.28)}px sans-serif`; ctx.textAlign = "center";
  ctx.fillText(text, x, y - h - w * 0.18);
  ctx.globalAlpha = 1;
}
function drawArch(ctx: CanvasRenderingContext2D, x: number, y: number, roadW: number, s: number, text: string, kind: string, fog: number) {
  const h = 6 * s, post = Math.max(1, 0.35 * s), span = roadW * 1.25;
  if (span < 8) return;
  ctx.globalAlpha = 1 - fog * 0.7;
  const col = kind === "summit" ? "#c45bff" : kind === "sprint" ? "#33d17a" : "#ff8519";
  ctx.fillStyle = "#e8ecf5";
  ctx.fillRect(x - span - post / 2, y - h, post, h);
  ctx.fillRect(x + span - post / 2, y - h, post, h);
  ctx.fillStyle = col;
  ctx.fillRect(x - span, y - h - 1.4 * s, span * 2, 1.4 * s);
  ctx.fillStyle = "#07101f"; ctx.font = `800 ${Math.max(7, 0.9 * s)}px sans-serif`; ctx.textAlign = "center";
  ctx.fillText(text.toUpperCase(), x, y - h - 0.38 * s, span * 1.9);
  ctx.globalAlpha = 1;
}
/**
 * Wendepunkt: Pylonen sperren die rechte Fahrbahnhaelfte, in der Mitte ein blaues Schild mit Wende-Pfeil (links herum)
 * und ein Banner „WENDEPUNKT“ – schon von Weitem als Wende erkennbar.
 */
function drawTurnaround(ctx: CanvasRenderingContext2D, x: number, y: number, roadW: number, s: number, fog: number) {
  if (roadW < 6) return;
  ctx.globalAlpha = 1 - fog * 0.6;
  // Pylonen von der Mitte bis an den rechten Rand
  const cones = 5, ch = 0.8 * s, cw = 0.5 * s;
  for (let i = 0; i <= cones; i++) {
    const cx = x + (i / cones) * roadW * 1.05;
    ctx.fillStyle = "#ff6a00";
    ctx.beginPath(); ctx.moveTo(cx, y - ch); ctx.lineTo(cx + cw / 2, y); ctx.lineTo(cx - cw / 2, y); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#f4f4f4"; ctx.fillRect(cx - cw * 0.22, y - ch * 0.55, cw * 0.44, ch * 0.16);
  }
  // Schild auf Pfosten rechts der Mitte
  const px = x + roadW * 0.5, r = 1.15 * s, cy = y - 3.2 * s;
  ctx.fillStyle = "#cfd5e2"; ctx.fillRect(px - 0.06 * s, cy, 0.12 * s, y - cy);
  ctx.fillStyle = "#ffffff"; ctx.beginPath(); ctx.arc(px, cy, r * 1.08, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#1f5fd6"; ctx.beginPath(); ctx.arc(px, cy, r, 0, Math.PI * 2); ctx.fill();
  // Wende-Pfeil: hoch, Bogen nach links, runter mit Spitze
  ctx.strokeStyle = "#ffffff"; ctx.lineWidth = Math.max(1.5, r * 0.22); ctx.lineCap = "round";
  const a = r * 0.3;
  ctx.beginPath(); ctx.moveTo(px + a, cy + r * 0.55); ctx.lineTo(px + a, cy - r * 0.05); ctx.arc(px, cy - r * 0.05, a, 0, Math.PI, true); ctx.lineTo(px - a, cy + r * 0.3); ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.beginPath(); ctx.moveTo(px - a - r * 0.25, cy + r * 0.25); ctx.lineTo(px - a + r * 0.25, cy + r * 0.25); ctx.lineTo(px - a, cy + r * 0.6); ctx.closePath(); ctx.fill();
  // Banner ueber der Strasse
  const span = roadW * 1.25, h = 6 * s, post = Math.max(1, 0.35 * s);
  ctx.fillStyle = "#e8ecf5";
  ctx.fillRect(x - span - post / 2, y - h, post, h);
  ctx.fillRect(x + span - post / 2, y - h, post, h);
  ctx.fillStyle = "#1f5fd6"; ctx.fillRect(x - span, y - h - 1.4 * s, span * 2, 1.4 * s);
  ctx.fillStyle = "#ffffff"; ctx.font = `800 ${Math.max(7, 0.9 * s)}px sans-serif`; ctx.textAlign = "center";
  ctx.fillText("↶ WENDEPUNKT", x, y - h - 0.38 * s, span * 1.9);
  ctx.globalAlpha = 1;
}
/** Tor fuer den Blockwechsel: zwei Pfosten und ein Banner in der Farbe der naechsten Zone. */
function drawGate(ctx: CanvasRenderingContext2D, x: number, y: number, roadW: number, s: number, text: string, color: string, fog: number) {
  const span = roadW * 1.2, h = 5.2 * s, post = Math.max(2, 0.55 * s);
  if (span < 6) return;
  ctx.globalAlpha = 1 - fog * 0.6;
  const bh = 1.5 * s;
  // weisse Kontur: auch graue Zonen (Erholung) heben sich vom Hintergrund ab
  ctx.fillStyle = "rgba(255,255,255,0.9)";
  const o = Math.max(1, post * 0.25);
  ctx.fillRect(x - span - post / 2 - o, y - h - o, post + 2 * o, h + o);
  ctx.fillRect(x + span - post / 2 - o, y - h - o, post + 2 * o, h + o);
  ctx.fillRect(x - span - post / 2 - o, y - h - bh - o, span * 2 + post + 2 * o, bh + 2 * o);
  ctx.fillStyle = color;
  ctx.fillRect(x - span - post / 2, y - h, post, h);
  ctx.fillRect(x + span - post / 2, y - h, post, h);
  ctx.fillRect(x - span - post / 2, y - h - bh, span * 2 + post, bh);
  // Zielflaggen-Kante oben und unten
  const cells = Math.max(4, Math.min(24, Math.round(span / Math.max(2, 0.6 * s))));
  const cw = (span * 2 + post) / cells, ch = Math.max(1, bh * 0.18);
  for (let i = 0; i < cells; i++) {
    ctx.fillStyle = i % 2 ? "rgba(0,0,0,0.55)" : "rgba(255,255,255,0.85)";
    ctx.fillRect(x - span - post / 2 + i * cw, y - h - bh, cw, ch);
    ctx.fillRect(x - span - post / 2 + i * cw, y - h - ch, cw, ch);
  }
  ctx.fillStyle = "#07101f"; ctx.font = `800 ${Math.max(7, 0.85 * s)}px sans-serif`; ctx.textAlign = "center";
  ctx.fillText(text, x, y - h - bh * 0.3, span * 1.9);
  ctx.globalAlpha = 1;
}

/** Zielbogen: schwarz-weisse Pfosten, Schachbrett-Banner mit „ZIEL“ */
function drawFinish(ctx: CanvasRenderingContext2D, x: number, y: number, roadW: number, s: number, fog: number) {
  const span = roadW * 1.25, h = 5.6 * s, post = Math.max(2, 0.6 * s), bh = 1.7 * s;
  if (span < 6) return;
  ctx.globalAlpha = 1 - fog * 0.6;
  for (const px of [x - span, x + span]) {
    const parts = 6;
    for (let i = 0; i < parts; i++) { ctx.fillStyle = i % 2 ? "#15171c" : "#f4f4f4"; ctx.fillRect(px - post / 2, y - (h * (i + 1)) / parts, post, h / parts + 0.5); }
  }
  const left = x - span - post / 2, width = span * 2 + post, top = y - h - bh;
  const cols = Math.max(8, Math.min(40, Math.round(width / Math.max(3, 0.7 * s)))), rows = 3;
  const cw = width / cols, ch = bh / rows;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    ctx.fillStyle = (r + c) % 2 ? "#15171c" : "#f4f4f4";
    ctx.fillRect(left + c * cw, top + r * ch, cw + 0.5, ch + 0.5);
  }
  // Schild in der Mitte
  const fs = Math.max(8, 1.05 * s), tw = Math.min(width * 0.5, fs * 3.6);
  ctx.fillStyle = "#d62f2f"; ctx.fillRect(x - tw / 2, top + bh * 0.12, tw, bh * 0.76);
  ctx.fillStyle = "#ffffff"; ctx.font = `900 ${fs}px sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText("ZIEL", x, top + bh / 2, tw * 0.9);
  ctx.textBaseline = "alphabetic";
  ctx.globalAlpha = 1;
}

/** Absperrgitter beidseits (Zieleinfahrt), mit farbigen Werbebannern */
const BANNER_COLORS = ["#1f6feb", "#d62f2f", "#f2b705", "#2da44e"];
function drawBarriers(ctx: CanvasRenderingContext2D, x: number, y: number, roadW: number, s: number, k: number, fog: number) {
  const h = 1.0 * s, w = 2.0 * s;
  if (h < 1.5) return;
  ctx.globalAlpha = 1 - fog * 0.7;
  for (const side of [-1, 1]) {
    const bx = x + side * roadW * 1.18;
    ctx.fillStyle = BANNER_COLORS[(k / 2 + (side > 0 ? 1 : 0)) % BANNER_COLORS.length]!;
    ctx.fillRect(bx - w / 2, y - h, w, h * 0.7);
    ctx.fillStyle = "rgba(235,238,244,0.95)";
    ctx.fillRect(bx - w / 2, y - h, w, Math.max(1, h * 0.1));
    ctx.fillRect(bx - w / 2, y - h * 0.3, Math.max(1, w * 0.05), h * 0.3);
    ctx.fillRect(bx + w / 2 - Math.max(1, w * 0.05), y - h * 0.3, Math.max(1, w * 0.05), h * 0.3);
  }
  ctx.globalAlpha = 1;
}

/** Konfetti nach der Zieleinfahrt (6 s, deterministisch) */
const CONFETTI = Array.from({ length: 140 }, (_, i) => ({ x: hash(i * 5 + 1), d: hash(i * 5 + 2), v: 0.25 + hash(i * 5 + 3) * 0.35, sway: hash(i * 5 + 4) * Math.PI * 2, c: ["#f2b705", "#d62f2f", "#1f6feb", "#2da44e", "#ffffff", "#c86bfa"][i % 6]! }));
function drawConfetti(ctx: CanvasRenderingContext2D, W: number, H: number, t: number) {
  if (t < 0 || t > 6) return;
  ctx.globalAlpha = t > 5 ? 6 - t : 1;
  for (const p of CONFETTI) {
    const y = (t - p.d * 1.2) * p.v * H;
    if (y < -10 || y > H) continue;
    const x = p.x * W + Math.sin(t * 3 + p.sway) * 18;
    const rot = Math.cos(t * 6 + p.sway);
    ctx.fillStyle = p.c;
    ctx.fillRect(x, y, 7 * Math.abs(rot) + 2, 4);
  }
  ctx.globalAlpha = 1;
}

/** Griffposition je Lenker (x halbe Breite, y) – von hinten gesehen */
const HANDS: Record<BikeLook["bar"], { x: number; y: number; bar: number }> = {
  drop: { x: 20, y: -78, bar: 21 }, flare: { x: 22, y: -77, bar: 24 }, flat: { x: 26, y: -80, bar: 28 }, riser: { x: 26, y: -83, bar: 28 }, aero: { x: 8, y: -84, bar: 17 },
};

/**
 * Fahrer von hinten im eigenen Look auf dem aktiven Rad: Reifenbreite, Felge/Scheibe, Schutzblech, Gepaecktraeger,
 * Sitzstreben in Rahmenfarbe, Lenkerform und Sitzposition (aufrecht bis Aero); Ruecklicht, Leuchten in Zonenfarbe, Schraeglage in Kurven.
 */
function drawRider(ctx: CanvasRenderingContext2D, x: number, ground: number, size: number, crank: number, look: RiderLook, bike: BikeLook, zone: string, moving: boolean, lean: number, night: boolean, climb = 0) {
  const s = size / 100;
  // im Wiegetritt pendelt das Rad im Takt der Kurbel deutlich (±7°), der Oberkoerper kommt hoch und nach vorn
  const sway = moving ? Math.sin(crank) * (2.2 + 3 * climb) * s : 0;
  const rock = moving ? Math.sin(crank) * 0.12 * climb : 0;
  const tw = Math.max(3.2, bike.tyre * 1.55);
  ctx.save();
  ctx.translate(x + sway, ground);
  // Leuchten in der Farbe der aktuellen Zone
  const glow = ctx.createRadialGradient(0, -2 * s, 2 * s, 0, -2 * s, 34 * s);
  glow.addColorStop(0, zone); glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.globalAlpha = 0.55; ctx.fillStyle = glow;
  ctx.beginPath(); ctx.ellipse(0, -2 * s, 34 * s, 8 * s, 0, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.beginPath(); ctx.ellipse(0, -2 * s, 22 * s, 5 * s, 0, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(lean + rock);
  // Hinterrad: Reifenbreite nach Reifenwahl, Hochprofil/Scheibe als Felgenband
  ctx.fillStyle = "#15181f";
  ctx.beginPath(); ctx.ellipse(0, -22 * s, tw * s, 22 * s, 0, 0, Math.PI * 2); ctx.fill();
  if (bike.tyre > 4) { // Stollen
    ctx.fillStyle = "#262b35";
    for (let i = 0; i < 5; i++) ctx.fillRect(-tw * 0.7 * s, (-41 + i * 2.2) * s, tw * 1.4 * s, 1 * s);
  }
  if (bike.discRear || bike.rim > 0.2) {
    ctx.fillStyle = bike.accent; ctx.globalAlpha = 0.55;
    ctx.fillRect(-0.6 * s, -40 * s, 1.2 * s, (bike.discRear ? 36 : 9) * s);
    ctx.globalAlpha = 1;
  }
  // Schutzblech
  if (bike.fenders) {
    ctx.strokeStyle = "#3a4152"; ctx.lineWidth = 2.2 * s;
    ctx.beginPath(); ctx.ellipse(0, -22 * s, (tw + 2) * s, 25 * s, 0, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
  }
  // Sitzstreben in Rahmenfarbe (A-Form vom Ausfallende zur Sattelstuetze), Sattelstuetze
  ctx.strokeStyle = bike.frame; ctx.lineCap = "round"; ctx.lineWidth = 2.4 * bike.tube * s;
  ctx.beginPath(); ctx.moveTo(-(tw + 1.5) * s, -22 * s); ctx.lineTo(-2 * s, -58 * s); ctx.moveTo((tw + 1.5) * s, -22 * s); ctx.lineTo(2 * s, -58 * s); ctx.stroke();
  ctx.fillStyle = "#9aa3b5"; ctx.fillRect(-1.2 * s, -64 * s, 2.4 * s, 8 * s);
  // Gepaecktraeger mit Tasche
  if (bike.rack) {
    ctx.fillStyle = bike.accent; ctx.globalAlpha = 0.9;
    ctx.fillRect(-11 * s, -54 * s, 22 * s, 9 * s);
    ctx.globalAlpha = 1; ctx.fillStyle = "rgba(0,0,0,0.25)"; ctx.fillRect(-11 * s, -47 * s, 22 * s, 2 * s);
  }
  // Ruecklicht (nachts mit Schein)
  if (night) {
    const rl = ctx.createRadialGradient(0, -53 * s, 0, 0, -53 * s, 10 * s);
    rl.addColorStop(0, "rgba(255,40,60,0.7)"); rl.addColorStop(1, "rgba(255,40,60,0)");
    ctx.fillStyle = rl; ctx.beginPath(); ctx.arc(0, -53 * s, 10 * s, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = "#ff2a3c"; ctx.fillRect(-2 * s, bike.rack ? -44 * s : -55 * s, 4 * s, 3 * s);
  // Beine
  const legY = (ph: number) => -40 * s + Math.sin(crank + ph) * 9 * s;
  ctx.strokeStyle = "#1c2230"; ctx.lineCap = "round"; ctx.lineWidth = 8 * s;
  for (const [side, ph] of [[-1, 0], [1, Math.PI]] as const) {
    const ky = legY(ph) - 14 * s;
    ctx.beginPath(); ctx.moveTo(side * 6 * s, -66 * s); ctx.lineTo(side * 9 * s, ky); ctx.lineTo(side * 7 * s, legY(ph) + 8 * s); ctx.stroke();
  }
  // Waden in Hautfarbe
  ctx.strokeStyle = look.skin; ctx.lineWidth = 6 * s;
  for (const [side, ph] of [[-1, 0], [1, Math.PI]] as const) {
    const ky = legY(ph) - 14 * s;
    ctx.beginPath(); ctx.moveTo(side * 9 * s, ky + 3 * s); ctx.lineTo(side * 7 * s, legY(ph) + 6 * s); ctx.stroke();
  }
  // Socken: untere Haelfte der Wade in Grundfarbe, Muster als Ringe angedeutet
  const socks = socksById(look.socks);
  ctx.lineCap = "butt";
  for (const [side, ph] of [[-1, 0], [1, Math.PI]] as const) {
    const ky = legY(ph) - 11 * s, fy = legY(ph) + 8 * s, c = sockColors(socks, side);
    const at = (t: number) => [side * (9 - 2 * t) * s, ky + (fy - ky) * t] as const;
    const part = (a: number, b: number, col: string, w: number) => { ctx.strokeStyle = col; ctx.lineWidth = w * s; ctx.beginPath(); ctx.moveTo(...at(a)); ctx.lineTo(...at(b)); ctx.stroke(); };
    part(0.45, 1, c.base, 6.6);
    if (socks.pattern === "rainbow") RAINBOW_COLORS.forEach((col, i) => part(0.52 + i * 0.07, 0.59 + i * 0.07, col, 6.6));
    else if (socks.pattern !== "plain") { part(0.54, 0.62, c.accent, 6.6); part(0.74, 0.82, c.accent, 6.6); }
  }
  ctx.lineCap = "round";
  // Sattel/Hose
  ctx.fillStyle = "#1c2230";
  ctx.beginPath(); ctx.ellipse(0, (-66 - 4 * climb) * s, 12 * s, 7 * s, 0, 0, Math.PI * 2); ctx.fill();
  // Lenker (seitlich neben dem Oberkoerper sichtbar)
  const h = HANDS[bike.bar] ?? HANDS.drop;
  const hy = h.y, hx = h.x;
  ctx.strokeStyle = "#1c2230"; ctx.lineWidth = 2.6 * s;
  ctx.beginPath(); ctx.moveTo(-h.bar * s, (h.y + 2) * s); ctx.lineTo(h.bar * s, (h.y + 2) * s); ctx.stroke();
  if (bike.bar === "drop" || bike.bar === "flare") { // Unterlenker-Bogen
    ctx.beginPath(); ctx.moveTo(-h.bar * s, (h.y + 2) * s); ctx.quadraticCurveTo(-(h.bar + 3) * s, (h.y + 8) * s, -(h.bar - 1) * s, (h.y + 11) * s);
    ctx.moveTo(h.bar * s, (h.y + 2) * s); ctx.quadraticCurveTo((h.bar + 3) * s, (h.y + 8) * s, (h.bar - 1) * s, (h.y + 11) * s); ctx.stroke();
  }
  // Oberkoerper: Hoehe nach Sitzposition (aufrecht hoeher, Aero/Zeitfahren tiefer)
  const dy = 32 - 32 * bike.torso - 10 * climb;
  const top = -98 + dy;
  const torso = () => { ctx.beginPath(); ctx.moveTo(-12 * s, -68 * s); ctx.lineTo(12 * s, -68 * s); ctx.lineTo(16 * s, top * s); ctx.lineTo(-16 * s, top * s); ctx.closePath(); };
  ctx.fillStyle = look.jersey; torso(); ctx.fill();
  ctx.save(); torso(); ctx.clip(); ctx.translate(0, dy * s);
  ctx.fillStyle = look.accent;
  if (look.pattern === "stripes") for (let i = 0; i < 4; i++) ctx.fillRect(-18 * s, (-95 + i * 7) * s, 36 * s, 2.6 * s);
  else if (look.pattern === "band") ctx.fillRect(-18 * s, -90 * s, 36 * s, 7 * s);
  else if (look.pattern === "chevron") { ctx.beginPath(); ctx.moveTo(-18 * s, -96 * s); ctx.lineTo(0, -84 * s); ctx.lineTo(18 * s, -96 * s); ctx.lineTo(18 * s, -90 * s); ctx.lineTo(0, -78 * s); ctx.lineTo(-18 * s, -90 * s); ctx.closePath(); ctx.fill(); }
  else if (look.pattern === "dots") { for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { ctx.beginPath(); ctx.arc((-12 + c * 8 + (r % 2) * 4) * s, (-94 + r * 7) * s, 1.8 * s, 0, Math.PI * 2); ctx.fill(); } }
  else if (look.pattern === "rainbow") { ["#3da5ff", "#e5304a", "#1f2937", "#f6d32d", "#33d17a"].forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(-18 * s, (-90 + i * 1.8) * s, 36 * s, 1.8 * s); }); }
  ctx.restore();
  // Arme: Aermel in Trikotfarbe bis zur Mitte, Unterarme Haut bis zu den Griffen
  const sy = top + 3;
  for (const side of [-1, 1] as const) {
    if (bike.clipOns) { // Unterarme liegen nach vorn auf dem Aufleger: von hinten nur Oberarm und Ellbogen sichtbar
      ctx.strokeStyle = look.jersey; ctx.lineWidth = 6 * s;
      ctx.beginPath(); ctx.moveTo(side * 15 * s, sy * s); ctx.lineTo(side * 12 * s, (sy + 7) * s); ctx.stroke();
      ctx.fillStyle = look.skin; ctx.beginPath(); ctx.arc(side * 11.5 * s, (sy + 9) * s, 2.6 * s, 0, Math.PI * 2); ctx.fill();
      continue;
    }
    const sx = side * 15, ex = side * hx, mx = sx + (ex - sx) * 0.45, my = sy + (hy - sy) * 0.45;
    ctx.strokeStyle = look.jersey; ctx.lineWidth = 6 * s;
    ctx.beginPath(); ctx.moveTo(sx * s, sy * s); ctx.lineTo(mx * s, my * s); ctx.stroke();
    ctx.strokeStyle = look.skin; ctx.lineWidth = 4.5 * s;
    ctx.beginPath(); ctx.moveTo(mx * s, my * s); ctx.lineTo(ex * s, hy * s); ctx.stroke();
  }
  // Kopf, Brille (Buegel von hinten sichtbar), Helm
  const hd = top - 6;
  ctx.fillStyle = look.skin; ctx.beginPath(); ctx.arc(0, hd * s, 7 * s, 0, Math.PI * 2); ctx.fill();
  if (look.glasses) { ctx.fillStyle = glassesById(look.glassesStyle).frame; ctx.fillRect(-8 * s, (hd - 2) * s, 16 * s, 1.8 * s); }
  ctx.fillStyle = look.helmet; ctx.beginPath(); ctx.ellipse(0, (hd - 4) * s, 9.5 * s, 7 * s, 0, Math.PI, 0); ctx.fill();
  if (bike.clipOns) { // Zeitfahrhelm: Spitze nach hinten
    ctx.beginPath(); ctx.moveTo(-5 * s, (hd - 4) * s); ctx.lineTo(0, (hd + 4) * s); ctx.lineTo(5 * s, (hd - 4) * s); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = "rgba(255,255,255,0.25)"; ctx.fillRect(-1.2 * s, (hd - 11) * s, 2.4 * s, 6 * s);
  ctx.restore();
}
