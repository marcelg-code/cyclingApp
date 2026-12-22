import { useEffect, useRef } from "react";
import { DEFAULT_RIDER, gateDistance, routeAt, type RiderLook, type VirtualRoute } from "@rideapp/core";

/**
 * Pseudo-3D-Welt (klassische Segment-Projektion): Die Strasse folgt Kurven und Hoehenprofil der virtuellen Strecke.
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
  /** Naechstes Tor (Blockwechsel): Restzeit bis zum Wechsel, Farbe/Beschriftung der naechsten Belastung */
  gate?: { remainingSec: number; color: string; label: string } | null;
}

/** Hoechster Richtungswinkel, der gezeichnet wird – Kehren laufen seitlich aus dem Bild statt rueckwaerts. */
const MAX_TURN = 1.15;

const SEG = 5;          // m je Segment
const VIEW = 180;       // Segmente Sichtweite (~0,9 km)
const ROAD = 4.2;       // halbe Strassenbreite m
const CAM_H = 3.0;      // Kamerahoehe ueber der Strasse m (etwas erhoeht: Kurven sind frueher zu sehen)
const CAM_BACK = 5;     // Kamera m hinter dem Fahrer (Verfolgerperspektive)

type RGB = [number, number, number];
// Farben werden pro Frame hundertfach gebraucht: geparst und gemischt nur einmal (Nebel in 64 Stufen – unsichtbarer Unterschied)
const hexCache = new Map<string, RGB>();
const hex = (h: string): RGB => {
  let c = hexCache.get(h);
  if (!c) { c = [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; hexCache.set(h, c); }
  return c;
};
// Cache je Farbobjekt (hex() liefert immer dasselbe Array) – keine Schluessel-Strings pro Aufruf
const mixCache = new WeakMap<RGB, WeakMap<RGB, string[]>>();
const mix = (a: RGB, b: RGB, t: number) => {
  const q = Math.round(Math.max(0, Math.min(1, t)) * 64);
  let byB = mixCache.get(a);
  if (!byB) { byB = new WeakMap(); mixCache.set(a, byB); }
  let arr = byB.get(b);
  if (!arr) { arr = []; byB.set(b, arr); }
  let c = arr[q];
  if (!c) {
    const u = q / 64;
    c = arr[q] = `rgb(${Math.round(a[0] + (b[0] - a[0]) * u)},${Math.round(a[1] + (b[1] - a[1]) * u)},${Math.round(a[2] + (b[2] - a[2]) * u)})`;
  }
  return c;
};
const hash = (k: number) => { let x = (k * 2654435761) >>> 0; x ^= x >>> 13; x = Math.imul(x, 1274126177) >>> 0; return (x >>> 0) / 4294967296; };

const THEMES = {
  lake: { sky: ["#1b3d73", "#7fb4e0"], fog: "#9cc3e6", grass: ["#3f8f4e", "#3a8548"], far: "#4d6f9a", side: "water" as const, tree: 0.25 },
  forest: { sky: ["#244b6e", "#a7c9d9"], fog: "#a9c4cc", grass: ["#2f7a3c", "#2b7037"], far: "#2e5a46", side: "grass" as const, tree: 0.75 },
  alpine: { sky: ["#18365e", "#9fc2e8"], fog: "#b7cde3", grass: ["#5e8f4a", "#578645"], far: "#6c7f99", side: "rock" as const, tree: 0.35 },
} as const;

export function World({ route, distM, speedMs, cadence, color, moving, look, gate }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const state = useRef({
    base: distM, at: performance.now(), speedMs, cadence, color, moving, route, crank: 0, bgShift: 0, lean: 0,
    look: look ?? DEFAULT_RIDER, gate: gate ?? null, gateD: null as number | null, gateLabel: "",
  });

  // Neue 1-Hz-Werte uebernehmen; die Bewegung dazwischen wird interpoliert
  useEffect(() => {
    const s = state.current;
    s.base = distM; s.at = performance.now(); s.speedMs = speedMs; s.cadence = cadence; s.color = color; s.moving = moving; s.route = route;
    s.look = look ?? DEFAULT_RIDER; s.gate = gate ?? null;
  }, [distM, speedMs, cadence, color, moving, route, look, gate]);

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
      const ahead = s.moving && !reduced ? Math.min(1.2, (now - s.at) / 1000) * s.speedMs : 0;
      const D = s.base + ahead;
      s.crank = (s.crank + (s.moving ? (s.cadence / 60) * Math.PI * 2 * dt : 0)) % (Math.PI * 2);

      const horizon = H * 0.48, f = H * 0.95, cx = W / 2; // Horizont unter der Zielbox, damit Strasse und Tore sichtbar bleiben
      const camD = D - CAM_BACK;
      const camEle = routeAt(r, r.profile.ele, camD) + CAM_H;

      // Himmel und Hintergrund (verschiebt sich mit den Kurven: Grad je Meter × Tempo → Grad je Sekunde)
      const curveNow = routeAt(r, r.curve, D);
      const degPerM = curveNow / r.profile.step;
      if (s.moving && !reduced) s.bgShift = (s.bgShift + degPerM * s.speedMs * dt * (W / 70)) % (W * 4);
      // Schraeglage: tan(φ) = v²·κ (κ in 1/m), weich nachgefuehrt, hoechstens ~25°
      const kappa = (degPerM * Math.PI) / 180;
      const leanTarget = s.moving && !reduced ? Math.max(-0.45, Math.min(0.45, Math.atan(s.speedMs * s.speedMs * kappa))) : 0;
      s.lean += (leanTarget - s.lean) * Math.min(1, dt * 3);
      const sky = ctx.createLinearGradient(0, 0, 0, horizon);
      sky.addColorStop(0, theme.sky[0]); sky.addColorStop(1, theme.sky[1]);
      ctx.fillStyle = sky; ctx.fillRect(0, 0, W, horizon + 2);
      ctx.fillStyle = "rgba(255,244,200,0.85)";
      ctx.beginPath(); ctx.arc(W * 0.78 - s.bgShift * 0.1, horizon * 0.35, 22, 0, Math.PI * 2); ctx.fill();
      drawMountains(ctx, W, horizon, s.bgShift, theme.far, r.scenery === "alpine");

      // Projektion der Segmente
      type P = { x: number; y: number; w: number; z: number; k: number };
      const pts: P[] = [];
      // Echte Geometrie: Richtung relativ zur Kamera aufsummieren, Querversatz = Σ SEG·sin(θ)
      let x = 0, theta = 0;
      // Segmentgrenzen ab der Kamera: erste Grenze 0–5 m vor der Kamera, damit die Strasse am unteren Rand beginnt
      const first = (Math.floor(camD / SEG) + 1) * SEG;
      for (let n = 0; n <= VIEW; n++) {
        const d = first + n * SEG;
        const z = Math.max(0.4, d - camD);
        theta = Math.max(-MAX_TURN, Math.min(MAX_TURN, theta + ((routeAt(r, r.curve, d) * (SEG / r.profile.step)) * Math.PI) / 180));
        x += SEG * Math.sin(theta);
        const y = routeAt(r, r.profile.ele, d) - camEle;
        pts.push({ x: cx + (x * f) / z, y: horizon - (y * f) / z, w: (ROAD * f) / z, z, k: Math.floor(d / SEG) });
      }
      // Boden bis zum Horizont
      ctx.fillStyle = theme.grass[0];
      ctx.fillRect(0, horizon, W, H - horizon);

      // Tor: Position aus Tempo × Restzeit, weich nachgefuehrt (kein Springen bei Tempowechsel)
      const g = s.gate;
      let gateAt: number | null = null;
      if (g && s.moving) {
        const rem = g.remainingSec - (reduced ? 0 : Math.min(1.2, (now - s.at) / 1000));
        const target = gateDistance(D, s.speedMs, rem);
        if (s.gateD === null || g.label !== s.gateLabel || Math.abs(target - s.gateD) > 400) s.gateD = target;
        else s.gateD += (target - s.gateD) * Math.min(1, dt * 1.5);
        s.gateD = Math.max(s.gateD, D - 1); // nie hinter dem Fahrer
        s.gateLabel = g.label;
        gateAt = s.gateD;
      } else { s.gateD = null; }

      const fogRGB = hex(theme.fog);
      // Ferne Segmente sind oft < 0,5 px hoch: zu einem Streifen zusammenfassen statt je 5 unsichtbare Flaechen zu fuellen
      let far: P | null = null;
      for (let n = VIEW - 1; n >= 0; n--) {
        const a = pts[n]!, b0 = pts[n + 1]!;
        const b: P = far ?? b0;
        const merge: boolean = n > 0 && Math.abs(a.y - b.y) < 0.5;
        far = merge ? b : null;
        const t = Math.min(1, b0.z / (VIEW * SEG));
        const fog = t * t;
        const stripe = a.k % 6 < 3;
        // Seitenstreifen (Gras/Wasser/Fels)
        const sideL: string = stripe ? theme.grass[0] : theme.grass[1];
        let sideR: string = sideL;
        if (theme.side === "water") sideR = stripe ? "#3e7fb8" : "#3b79b0";
        if (theme.side === "rock") sideR = stripe ? "#7b8a7a" : "#748272";
        if (!merge) {
          quad(ctx, 0, a.y, a.x, b.y, b.x, mix(hex(sideL), fogRGB, fog), W, true);
          quad(ctx, 0, a.y, a.x, b.y, b.x, mix(hex(sideR), fogRGB, fog), W, false);
          // Rand (Rumble) und Strasse
          trap(ctx, a.x, a.y, a.w * 1.12, b.x, b.y, b.w * 1.12, mix(hex(stripe ? "#d9dde5" : "#c0392b"), fogRGB, fog));
          trap(ctx, a.x, a.y, a.w, b.x, b.y, b.w, mix(hex(stripe ? "#4a4f5a" : "#474c57"), fogRGB, fog));
          if (a.k % 4 < 2 && a.w * 0.025 > 0.15) trap(ctx, a.x, a.y, a.w * 0.025, b.x, b.y, b.w * 0.025, mix(hex("#f2f2f2"), fogRGB, fog));
        }

        // Objekte am Rand (deterministisch je Segment)
        const h = hash(a.k);
        if (h < theme.tree && a.z > 6) {
          const side = hash(a.k + 7) < 0.5 ? -1 : 1;
          if (!(theme.side === "water" && side === 1)) {
            const off = (ROAD + 3 + hash(a.k + 3) * 10) * side;
            const sx = a.x + (off / ROAD) * a.w, sz = (f / a.z);
            drawTree(ctx, sx, a.y, sz, mix(hex(r.scenery === "lake" ? "#2f6b3c" : "#1f5a3a"), fogRGB, fog), r.scenery !== "lake");
          }
        }
        // Kilometerschild
        const dHere = a.k * SEG;
        if (Math.floor(dHere / 1000) !== Math.floor((dHere - SEG) / 1000) && a.z > 5) {
          drawSign(ctx, a.x + a.w * 1.5, a.y, f / a.z, `${Math.round(((dHere % r.lengthM) + r.lengthM) % r.lengthM / 1000)} km`, fog);
        }
        // Bogen bei Orten (POIs)
        for (const p of r.pois) {
          const lap = Math.floor(dHere / r.lengthM) * r.lengthM;
          const at = lap + p.atM;
          if (at >= dHere && at < dHere + SEG && a.z > 6) drawArch(ctx, a.x, a.y, a.w, f / a.z, p.name, p.kind, fog);
        }
        if (g && gateAt !== null && gateAt >= dHere - SEG && gateAt < dHere + SEG && a.z > 1) {
          // Band ueber die ganze Strasse (2 Segmente = 10 m) – bleibt auch nah am Fahrer gut sichtbar
          trap(ctx, a.x, a.y, a.w, b0.x, b0.y, b0.w, mix(hex(g.color), fogRGB, fog * 0.6));
          const cells = 8;
          for (let i = 0; i < cells; i += 2) {
            const l = -1 + (2 * i) / cells, r2 = l + 2 / cells;
            ctx.fillStyle = "rgba(255,255,255,0.55)";
            ctx.beginPath();
            ctx.moveTo(a.x + l * a.w, a.y + 0.7); ctx.lineTo(a.x + r2 * a.w, a.y + 0.7);
            ctx.lineTo(b0.x + r2 * b0.w, b0.y); ctx.lineTo(b0.x + l * b0.w, b0.y); ctx.closePath(); ctx.fill();
          }
          if (gateAt >= dHere && a.z > CAM_BACK + 0.5) drawGate(ctx, a.x, a.y, a.w, f / a.z, g.label, g.color, fog);
        }
      }

      drawRider(ctx, cx, H - 8, H * 0.32, s.crank, s.look, s.color, s.moving, s.lean);
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return <canvas ref={canvas} className="world-canvas" role="img" aria-label={`Virtuelle Strecke ${route.name}`} />;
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
function drawMountains(ctx: CanvasRenderingContext2D, W: number, horizon: number, shift: number, color: string, snowy: boolean) {
  const period = 520;
  const off = -(((shift * 0.25) % period) + period) % period;
  for (let x0 = off - period; x0 < W + period; x0 += period) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x0, horizon);
    const peaks = [[60, 0.45], [150, 0.75], [240, 0.5], [330, 0.9], [430, 0.55], [520, 0]] as const;
    for (const [px, ph] of peaks) ctx.lineTo(x0 + px, horizon - ph * horizon * 0.55);
    ctx.lineTo(x0 + period, horizon);
    ctx.closePath(); ctx.fill();
    if (snowy) {
      ctx.fillStyle = "rgba(240,246,255,0.85)";
      for (const [px, ph] of peaks) {
        if (ph < 0.7) continue;
        const tx = x0 + px, ty = horizon - ph * horizon * 0.55;
        ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(tx - 22, ty + 26); ctx.lineTo(tx + 22, ty + 26); ctx.closePath(); ctx.fill();
      }
    }
  }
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

/** Fahrer von hinten im eigenen Look: Helm, Trikot mit Muster, Haut, Brille; Leuchten in Zonenfarbe, Schraeglage in Kurven. */
function drawRider(ctx: CanvasRenderingContext2D, x: number, ground: number, size: number, crank: number, look: RiderLook, zone: string, moving: boolean, lean: number) {
  const s = size / 100;
  const sway = moving ? Math.sin(crank) * 2.2 * s : 0;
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
  ctx.rotate(lean);
  // Hinterrad
  ctx.fillStyle = "#15181f";
  ctx.beginPath(); ctx.ellipse(0, -22 * s, 4.5 * s, 22 * s, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#9aa3b5"; ctx.fillRect(-1.2 * s, -42 * s, 2.4 * s, 38 * s);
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
  // Sattel/Hose
  ctx.fillStyle = "#1c2230";
  ctx.beginPath(); ctx.ellipse(0, -66 * s, 12 * s, 7 * s, 0, 0, Math.PI * 2); ctx.fill();
  // Trikot (Rumpf) mit Muster
  const torso = () => { ctx.beginPath(); ctx.moveTo(-12 * s, -68 * s); ctx.lineTo(12 * s, -68 * s); ctx.lineTo(16 * s, -98 * s); ctx.lineTo(-16 * s, -98 * s); ctx.closePath(); };
  ctx.fillStyle = look.jersey; torso(); ctx.fill();
  ctx.save(); torso(); ctx.clip();
  ctx.fillStyle = look.accent;
  if (look.pattern === "stripes") for (let i = 0; i < 4; i++) ctx.fillRect(-18 * s, (-95 + i * 7) * s, 36 * s, 2.6 * s);
  else if (look.pattern === "band") ctx.fillRect(-18 * s, -90 * s, 36 * s, 7 * s);
  else if (look.pattern === "chevron") { ctx.beginPath(); ctx.moveTo(-18 * s, -96 * s); ctx.lineTo(0, -84 * s); ctx.lineTo(18 * s, -96 * s); ctx.lineTo(18 * s, -90 * s); ctx.lineTo(0, -78 * s); ctx.lineTo(-18 * s, -90 * s); ctx.closePath(); ctx.fill(); }
  else if (look.pattern === "dots") { for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { ctx.beginPath(); ctx.arc((-12 + c * 8 + (r % 2) * 4) * s, (-94 + r * 7) * s, 1.8 * s, 0, Math.PI * 2); ctx.fill(); } }
  else if (look.pattern === "rainbow") { ["#3da5ff", "#e5304a", "#1f2937", "#f6d32d", "#33d17a"].forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(-18 * s, (-90 + i * 1.8) * s, 36 * s, 1.8 * s); }); }
  ctx.restore();
  // Arme (Aermel in Trikotfarbe, Unterarme Haut)
  ctx.lineWidth = 6 * s;
  ctx.strokeStyle = look.jersey;
  ctx.beginPath(); ctx.moveTo(-15 * s, -95 * s); ctx.lineTo(-18 * s, -87 * s); ctx.moveTo(15 * s, -95 * s); ctx.lineTo(18 * s, -87 * s); ctx.stroke();
  ctx.strokeStyle = look.skin; ctx.lineWidth = 4.5 * s;
  ctx.beginPath(); ctx.moveTo(-18 * s, -87 * s); ctx.lineTo(-20 * s, -78 * s); ctx.moveTo(18 * s, -87 * s); ctx.lineTo(20 * s, -78 * s); ctx.stroke();
  // Kopf, Brille (Buegel von hinten sichtbar), Helm
  ctx.fillStyle = look.skin; ctx.beginPath(); ctx.arc(0, -104 * s, 7 * s, 0, Math.PI * 2); ctx.fill();
  if (look.glasses) { ctx.fillStyle = "#11151c"; ctx.fillRect(-8 * s, -106 * s, 16 * s, 1.8 * s); }
  ctx.fillStyle = look.helmet; ctx.beginPath(); ctx.ellipse(0, -108 * s, 9.5 * s, 7 * s, 0, Math.PI, 0); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.25)"; ctx.fillRect(-1.2 * s, -115 * s, 2.4 * s, 6 * s);
  ctx.restore();
}
