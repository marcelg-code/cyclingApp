import type { RiderLook } from "./avatar";
import { RAINBOW_COLORS, glassesById, sockColors, socksById, type Glasses, type Socks } from "./kit";

/**
 * Zeichnung des Fahrers als reine Formenliste – App (React) und Handy-Ansicht (DOM) zeichnen daraus dasselbe Bild.
 * `riderBust`: Kopf und Schultern fuer runde Avatare. `riderFigure`: ganze Figur mit Hose, Socken und Schuhen fuer Umkleide und Profil.
 */
export interface Shape { t: "path" | "rect" | "circle" | "ellipse" | "g"; a: Record<string, string | number>; /** Name eines Ausschnitts aus `clips` */ clip?: string; c?: Shape[] }
export interface Art { viewBox: string; clips: Record<string, Shape>; shapes: Shape[] }

const path = (d: string, a: Shape["a"] = {}): Shape => ({ t: "path", a: { d, ...a } });
const rect = (x: number, y: number, width: number, height: number, fill: string, a: Shape["a"] = {}): Shape => ({ t: "rect", a: { x, y, width, height, fill, ...a } });
const circle = (cx: number, cy: number, r: number, fill: string, a: Shape["a"] = {}): Shape => ({ t: "circle", a: { cx, cy, r, fill, ...a } });
const line = (d: string, stroke: string, strokeWidth: number, a: Shape["a"] = {}): Shape => path(d, { fill: "none", stroke, strokeWidth, strokeLinecap: "round", strokeLinejoin: "round", ...a });
const group = (c: Shape[], transform: string): Shape => ({ t: "g", a: { transform }, c });

/** Brille, von vorn (Koordinaten des Kopfs: Augen auf y = 30, x = 28 und 36) */
export function glassesShapes(g: Glasses): Shape[] {
  switch (g.shape) {
    case "shield": {
      const d = "M20.6 26.2 H43.4 L43 30.6 C42.4 34.2 36.6 34.8 34 32.4 L32 30.9 L30 32.4 C27.4 34.8 21.6 34.2 21 30.6 Z";
      return [path(d, { fill: g.lens, stroke: g.frame, strokeWidth: 0.9, strokeLinejoin: "round" }), path("M23 27.4 H35 L29.5 31.4 C27.5 32.8 23.6 32.2 23 30 Z", { fill: g.glint, opacity: 0.55 }), path("M39 27.4 H41.6 L39.6 31.8 L37.6 32 Z", { fill: g.glint, opacity: 0.4 })];
    }
    case "round":
      return [...[27.2, 36.8].map((x) => circle(x, 30.2, 3.9, g.lens, { stroke: g.frame, strokeWidth: 1.1 })), line("M31 29.6 Q32 28.8 33 29.6 M23.3 29.6 L21.6 29 M40.7 29.6 L42.4 29", g.frame, 1.1), ...[26, 35.6].map((x) => circle(x, 28.9, 1, g.glint, { opacity: 0.8 }))];
    case "pilot":
      return [...[1, -1].map((m) => group([path("M22.4 27.4 C25 26.6 29 26.8 31 27.8 C31.2 31 29.4 34.2 26.6 34.2 C23.6 34.2 22.2 31 22.4 27.4 Z", { fill: g.lens, stroke: g.frame, strokeWidth: 0.9 }), path("M24 28.4 L27.6 28 L24.6 32 Z", { fill: g.glint, opacity: 0.6 })], m === 1 ? "translate(0 0)" : "translate(64 0) scale(-1 1)")), line("M29.5 27.2 H34.5", g.frame, 1)];
    case "pixel":
      return [path("M20 27 H44 V29 H42 V31 H40 V33 H36 V31 H34 V29 H30 V31 H28 V33 H24 V31 H22 V29 H20 Z", { fill: g.lens }), ...[[24, 29], [26, 31], [36, 29], [38, 31]].map(([x, y]) => rect(x!, y!, 2, 2, g.glint, { opacity: 0.9 })), ...[[26, 29], [38, 29]].map(([x, y]) => rect(x!, y!, 2, 2, g.glint, { opacity: 0.35 }))];
    default:
      return [rect(21.6, 26.8, 20.8, 5.9, g.lens, { rx: 2.9, stroke: g.frame, strokeWidth: 0.8, ...(g.id === "clear" ? { fillOpacity: 0.55 } : {}) }), rect(24, 28, 6, 1.6, g.glint, { rx: 0.8, opacity: 0.6 })];
  }
}

/** Kopf mit Helm und Brille (Bereich 20–44 × 11–44) */
function head(look: RiderLook): Shape[] {
  return [
    rect(28, 36, 8, 8, look.skin, { rx: 3 }), path("M28 40.6 Q32 43 36 40.6 L36 42 Q32 44.4 28 42 Z", { fill: "#000000", opacity: 0.12 }),
    { t: "ellipse", a: { cx: 32, cy: 29, rx: 10.5, ry: 11.5, fill: look.skin } },
    path("M19.5 27 C19.5 15 26 11 32 11 C38 11 44.5 15 44.5 27 C40 24.5 24 24.5 19.5 27 Z", { fill: look.helmet }),
    line("M27 14 L28 22 M32 12.5 L32 21.5 M37 14 L36 22", "#ffffff", 1.6, { strokeOpacity: 0.33 }),
    ...(look.glasses ? glassesShapes(glassesById(look.glassesStyle)) : [circle(28, 30, 1.3, "#1f2937"), circle(36, 30, 1.3, "#1f2937")]),
    line("M28.5 36 Q32 38.3 35.5 36", "#7c4a2d", 1.3),
  ];
}

/** Trikotmuster auf einer Flaeche x0–x1 × y0–y1 (wird vom Trikot-Umriss beschnitten) */
function pattern(look: RiderLook, x0: number, y0: number, x1: number, y1: number): Shape[] {
  const w = x1 - x0, h = y1 - y0, c = look.accent, m = (x0 + x1) / 2;
  switch (look.pattern) {
    case "stripes": return [0.27, 0.64].map((f) => rect(x0 + w * f, y0, w * 0.09, h, c));
    case "band": return [rect(x0, y0 + h * 0.4, w, h * 0.22, c)];
    case "chevron": return [path(`M${x0} ${y0 + h * 0.2} L${m} ${y0 + h * 0.68} L${x1} ${y0 + h * 0.2} V${y0 + h * 0.44} L${m} ${y0 + h * 0.92} L${x0} ${y0 + h * 0.44} Z`, { fill: c })];
    case "dots": {
      const r = w / 22, out: Shape[] = [];
      for (let row = 0, y = y0 + r * 1.6; y < y1 + r; row++, y += r * 3.6) for (let x = x0 + (row % 2 ? r * 3.6 : r * 1.6); x < x1 + r; x += r * 4) out.push(circle(Math.round(x * 10) / 10, Math.round(y * 10) / 10, r, c));
      return out;
    }
    case "rainbow": return RAINBOW_COLORS.map((col, i) => rect(x0, y0 + h * (0.34 + i * 0.085), w, h * 0.087, col));
    default: return [];
  }
}

const BUST_JERSEY = "M6 64 C8 48 18 42 32 42 C46 42 56 48 58 64 Z";
export function riderBust(look: RiderLook, bg: string): Art {
  return {
    viewBox: "0 0 64 64", clips: { round: circle(32, 32, 32, "#000"), jersey: path(BUST_JERSEY) },
    shapes: [{ t: "g", a: {}, clip: "round", c: [
      rect(0, 0, 64, 64, bg), path(BUST_JERSEY, { fill: look.jersey }),
      { t: "g", a: {}, clip: "jersey", c: [...pattern(look, 6, 42, 58, 66), line("M26 42 L32 50 L38 42", "#000000", 1.4, { strokeOpacity: 0.4 })] },
      ...head(look),
    ] }],
  };
}

/** Socken in einem Feld von 14 × 28 (oben Bund, unten Schuh) */
export function sockShapes(s: Socks, side: -1 | 1): Shape[] {
  const { base, accent } = sockColors(s, side), out: Shape[] = [rect(0, 0, 14, 28, base)];
  if (s.pattern === "rings") out.push(...[4, 11, 18].map((y) => rect(0, y, 14, 3, accent)));
  else if (s.pattern === "dots") out.push(...[[3, 7], [10.5, 7], [6.8, 12.5], [3, 18], [10.5, 18], [6.8, 23.5]].map(([x, y]) => circle(x!, y!, 1.7, accent)));
  else if (s.pattern === "check") for (let r = 0; r < 5; r++) for (let c = 0; c < 4; c++) { if ((r + c) % 2 === 0) out.push(rect(c * 3.5, 4 + r * 3.5, 3.5, 3.5, accent)); }
  else if (s.pattern === "flames") out.push(path("M0 28 V15 Q2 18 2.6 9 Q6 13 6 18 Q8 14 7.6 5 Q12 11 11.6 17 Q13 15 14 11 V28 Z", { fill: accent }), path("M0 28 V22 Q3 22 4 17 Q7 20 7.4 23 Q9 20 9.4 15 Q12 19 14 20 V28 Z", { fill: "#f6d32d" }));
  else if (s.pattern === "bolt") out.push(path("M9 4 L3.4 15 H6.8 L5 24 L11 12.4 H7.4 Z", { fill: accent }));
  else if (s.pattern === "pretzel") out.push(...[7.5, 18].map((y) => line(`M4.4 ${y + 4.6} Q12.6 ${y + 1} 9.6 ${y - 1.4} Q7 ${y - 2.6} 7 ${y + 1} Q7 ${y - 2.6} 4.4 ${y - 1.4} Q1.4 ${y + 1} 9.6 ${y + 4.6}`, accent, 1.7)));
  else if (s.pattern === "rainbow") out.push(...RAINBOW_COLORS.map((c, i) => rect(0, 5 + i * 2.8, 14, 2.8, c)));
  out.push(rect(0, 0, 14, 2, "#000000", { opacity: 0.12 }), rect(10.5, 0, 3.5, 28, "#000000", { opacity: 0.1 }));
  return out;
}

const TORSO = "M44 62 C52 58 68 58 76 62 L83 74 L79.5 129 Q60 134 40.5 129 L37 74 Z";
const SLEEVES = "M44 62 Q33 64 29.5 73 L25.5 96 L37 99 L41 82 Z M76 62 Q87 64 90.5 73 L94.5 96 L83 99 L79 82 Z";
/** Ganze Figur von vorn */
export function riderFigure(look: RiderLook): Art {
  const socks = socksById(look.socks), bib = "#1c2230";
  const leg = (x: number, side: -1 | 1): Shape[] => [
    line(`M${x} 158 L${x} 203`, look.skin, 14, { strokeLinecap: "butt" }),
    { t: "ellipse", a: { cx: x, cy: 172, rx: 7.6, ry: 7, fill: look.skin } },
    group([{ t: "g", a: {}, clip: "sock", c: sockShapes(socks, side) }], `translate(${x - 7} 180)`),
    path(`M${x - 8} 205 Q${x} 201 ${x + 8} 205 L${x + 9 + side} 215 Q${x + side * 3} 220 ${x - 9 + side} 215 Z`, { fill: "#eef2fb" }),
    path(`M${x - 9 + side} 215 Q${x + side * 3} 220 ${x + 9 + side} 215 L${x + 9 + side} 217.5 Q${x + side * 3} 222 ${x - 9 + side} 217.5 Z`, { fill: "#11151c" }),
    line(`M${x - 5} 208 H${x + 5} M${x - 5.5} 211.5 H${x + 5.5}`, "#8d99b3", 1.3),
  ];
  return {
    viewBox: "0 0 120 226",
    clips: { torso: path(TORSO), sleeves: path(SLEEVES), sock: rect(0, 0, 14, 28, "#000", { rx: 1.5 }) },
    shapes: [
      { t: "ellipse", a: { cx: 60, cy: 219, rx: 40, ry: 5, fill: "#000000", opacity: 0.3 } },
      ...leg(48, -1), ...leg(72, 1),
      path("M40 126 Q60 131 80 126 L82.5 166 Q72 169 63 166 L60 142 L57 166 Q48 169 37.5 166 Z", { fill: bib }),
      line("M38 163.5 Q48 166.5 57 163.5 M63 163.5 Q72 166.5 82 163.5", look.accent, 2),
      line("M31.5 97 L29 122 M88.5 97 L91 122", look.skin, 8.5),
      circle(28.4, 126, 5.6, bib), circle(91.6, 126, 5.6, bib),
      path(SLEEVES, { fill: look.jersey }),
      { t: "g", a: {}, clip: "sleeves", c: look.pattern === "dots" ? pattern(look, 24, 62, 96, 100) : look.pattern === "plain" ? [] : [rect(20, 91, 80, 10, look.accent)] },
      path(TORSO, { fill: look.jersey }),
      { t: "g", a: {}, clip: "torso", c: [...pattern(look, 37, 58, 83, 132), path("M76 58 L90 58 L90 134 L72 134 Z", { fill: "#000000", opacity: 0.08 }), line("M60 66 V130", "#000000", 1, { strokeOpacity: 0.28 })] },
      line("M52 60.5 Q60 68 68 60.5", "#000000", 1.6, { strokeOpacity: 0.35 }),
      group(head(look), "translate(5.6 -13.4) scale(1.7)"),
    ],
  };
}
