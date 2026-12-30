import type { PlacedItem, SpecialModel } from "@rideapp/core";

/**
 * Sondermodelle bekannter Bauwerke (Repertoire, nicht Teil des Basis-Setups): wird nur geladen, wenn eine Strecke eines
 * dieser Bauwerke enthaelt (siehe core/specialLandmarks.ts). Einfache, aber wiedererkennbare Silhouetten.
 * x = Mitte, y = Boden, s = Pixel je Meter.
 */
export interface SpecialApi {
  ctx: CanvasRenderingContext2D;
  /** Farbe mit Nebel/Nacht */
  paint: (col: string, k?: number) => string;
  night: boolean;
  now: number;
  reduced: boolean;
  /** Namensschild ueber der Spitze vormerken */
  label: (yTop: number) => void;
}

type Item = PlacedItem & { top: number };
type Draw = (g: SpecialApi, it: Item, x: number, y: number, s: number) => void;

const rect = (g: SpecialApi, x0: number, y0: number, w: number, h: number, col: string, k = 0) => { g.ctx.fillStyle = g.paint(col, k); g.ctx.fillRect(x0, y0, w, h); };
const poly = (g: SpecialApi, pts: [number, number][], col: string, k = 0) => {
  const { ctx } = g; ctx.fillStyle = g.paint(col, k); ctx.beginPath();
  pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py))); ctx.closePath(); ctx.fill();
};
const windows = (g: SpecialApi, x0: number, y0: number, w: number, h: number, n: number, col = "#2f3440") => {
  if (w / n < 3) return;
  for (let i = 0; i < n; i++) rect(g, x0 + (w * (i + 0.3)) / n, y0 + h * 0.25, (w * 0.4) / n, h * 0.55, g.night ? "#e8b860" : col);
};
/** Gotischer Turmhelm: Spitze mit Masswerk-Linien */
function gothicSpire(g: SpecialApi, x: number, base: number, top: number, w: number, col: string) {
  poly(g, [[x - w / 2, base], [x + w / 2, base], [x, top]], col, 0.08);
  if (w < 6) return;
  const { ctx } = g;
  ctx.strokeStyle = g.paint("#3d3833"); ctx.lineWidth = Math.max(0.6, w * 0.03);
  ctx.beginPath();
  for (let i = 1; i < 7; i++) { const t = i / 7, yy = base + (top - base) * t, hw = (w / 2) * (1 - t); ctx.moveTo(x - hw, yy); ctx.lineTo(x + hw, yy); }
  ctx.moveTo(x, base); ctx.lineTo(x, top);
  ctx.stroke();
}
/** Gotisches Kirchenschiff mit steilem Dach und Strebepfeilern */
function gothicNave(g: SpecialApi, x0: number, w: number, y: number, h: number, roofH: number, wall: string, roof: string) {
  rect(g, x0, y - h, w, h, wall, 0.04);
  poly(g, [[x0 - w * 0.02, y - h], [x0 + w * 1.02, y - h], [x0 + w * 0.5, y - h - roofH]], roof, 0.1);
  const n = Math.max(3, Math.round(w / 14));
  for (let i = 0; i <= n; i++) rect(g, x0 + (w * i) / n - w * 0.012, y - h * 1.05, w * 0.024, h * 1.05, wall, 0.12);
  windows(g, x0, y - h * 0.9, w, h * 0.7, n, "#3a4a6a");
}
/** Fernsehturm: Schaft, Korb/Kugel, Antenne */
function tvTower(g: SpecialApi, x: number, y: number, s: number, H: number, kind: "basket" | "sphere" | "disc") {
  const shaftTop = kind === "sphere" ? 0.55 : 0.72, sh = H * shaftTop * s;
  poly(g, [[x - 9 * s, y], [x + 9 * s, y], [x + 3.5 * s, y - sh], [x - 3.5 * s, y - sh]], "#d9dbde", 0.04);
  if (kind === "basket") {
    rect(g, x - 7 * s, y - sh - 16 * s, 14 * s, 16 * s, "#b9bec4");
    for (let i = 0; i < 4; i++) rect(g, x - 7 * s, y - sh - 16 * s + i * 4 * s, 14 * s, Math.max(1, 1.2 * s), g.night ? "#ffd27a" : "#3c4a5a");
    rect(g, x - 2 * s, y - sh - 34 * s, 4 * s, 18 * s, "#d9dbde");
  } else if (kind === "sphere") {
    const r = 16 * s;
    rect(g, x - 2.5 * s, y - sh - 2 * r - 30 * s, 5 * s, 2 * r + 30 * s, "#d9dbde");
    g.ctx.fillStyle = g.paint("#c9ced6", -0.05); g.ctx.beginPath(); g.ctx.arc(x, y - sh - r, r, 0, Math.PI * 2); g.ctx.fill();
    rect(g, x - r * 0.95, y - sh - r * 1.05, r * 1.9, Math.max(1, 2 * s), g.night ? "#ffd27a" : "#5a6878");
  } else {
    for (const [dy, w] of [[0, 15], [8, 19], [14, 13]] as const) rect(g, x - (w / 2) * s, y - sh - (dy + 4) * s, w * s, 4 * s, "#c4c8ce");
  }
  const at = y - H * s, from = y - sh - (kind === "sphere" ? 62 : 34) * s;
  for (let i = 0; i < 6; i++) rect(g, x - Math.max(0.6, 0.8 * s), from + ((at - from) * (i + 1)) / 6, Math.max(1.2, 1.6 * s), (from - at) / 6, i % 2 ? "#f4f4f4" : "#d83a3a");
  if (!g.reduced) { g.ctx.fillStyle = "#ff4040"; g.ctx.globalAlpha *= 0.5 + 0.5 * Math.abs(Math.sin(g.now / 700)); g.ctx.beginPath(); g.ctx.arc(x, at, Math.max(1.5, 1 * s), 0, Math.PI * 2); g.ctx.fill(); g.ctx.globalAlpha = 1; }
  g.label(at);
}

const MODELS: Record<SpecialModel, Draw> = {
  // Ulmer Muenster: hoechster Kirchturm der Welt, ein Westturm mit durchbrochenem Helm, zwei schlanke Chortuerme
  "ulm-minster": (g, it, x, y, s) => {
    const w = 70 * s, H = it.h, T = it.top ?? 161;
    gothicNave(g, x - w / 2, w, y, H * s, 18 * s, "#d8cfbe", "#6f6a66");
    for (const ex of [x + w * 0.38, x + w * 0.46]) { rect(g, ex - 3 * s, y - 70 * s, 6 * s, 70 * s, "#d8cfbe", 0.06); gothicSpire(g, ex, y - 70 * s, y - 86 * s, 6 * s, "#cfc5b2"); }
    const tw = 22 * s, shaft = T * 0.5 * s;
    rect(g, x - w / 2 - tw * 0.3, y - shaft, tw, shaft, "#d8cfbe", 0.02);
    rect(g, x - w / 2 - tw * 0.1, y - shaft - 18 * s, tw * 0.6, 18 * s, "#d8cfbe", 0.06); // Achteck
    gothicSpire(g, x - w / 2 + tw * 0.2, y - shaft - 18 * s, y - T * s, tw * 0.6, "#d2c8b4");
    g.label(y - T * s);
  },
  // Koelner Dom: zwei maechtige Westtuerme, dunkler Stein
  "cologne-cathedral": (g, it, x, y, s) => {
    const w = 80 * s, T = it.top ?? it.h * 2;
    gothicNave(g, x - w * 0.2, w, y, it.h * s, 20 * s, "#6e6862", "#4c4a48");
    for (const dx of [-0.5, -0.18]) {
      const tx = x + w * dx, tw = 18 * s, shaft = T * 0.62 * s;
      rect(g, tx - tw / 2, y - shaft, tw, shaft, "#6e6862", 0.02);
      windows(g, tx - tw / 2, y - shaft, tw, shaft * 0.5, 2, "#2b2f38");
      gothicSpire(g, tx, y - shaft, y - T * s, tw, "#6a645e");
    }
    g.label(y - T * s);
  },
  // Freiburger Muenster: roter Sandstein, ein Turm mit filigranem Masswerkhelm
  "freiburg-minster": (g, it, x, y, s) => {
    const w = 60 * s, T = it.top ?? it.h * 2;
    gothicNave(g, x - w * 0.35, w, y, it.h * s, 16 * s, "#b56a52", "#5d4a44");
    const tx = x - w * 0.45, tw = 16 * s, shaft = T * 0.52 * s;
    rect(g, tx - tw / 2, y - shaft, tw, shaft, "#b56a52", 0.02);
    rect(g, tx - tw * 0.4, y - shaft - 14 * s, tw * 0.8, 14 * s, "#b56a52", 0.08);
    gothicSpire(g, tx, y - shaft - 14 * s, y - T * s, tw * 0.8, "#b0634b");
    g.label(y - T * s);
  },
  // Muenchner Frauenkirche: Backstein, zwei Tuerme mit gruenen „welschen Hauben“
  "munich-frauenkirche": (g, it, x, y, s) => {
    const w = 60 * s, T = it.top ?? it.h * 2;
    rect(g, x - w * 0.25, y - it.h * s, w, it.h * s, "#a8553d", 0.03);
    poly(g, [[x - w * 0.27, y - it.h * s], [x + w * 0.77, y - it.h * s], [x + w * 0.25, y - (it.h + 28) * s]], "#8b3e2d", 0.1);
    for (const dx of [-0.42, -0.2]) {
      const tx = x + w * dx, tw = 12 * s, shaft = (T - 16) * s;
      rect(g, tx - tw / 2, y - shaft, tw, shaft, "#a8553d");
      windows(g, tx - tw / 2, y - shaft, tw, shaft * 0.3, 1);
      const { ctx } = g; ctx.fillStyle = g.paint("#5d9180"); ctx.beginPath();
      ctx.ellipse(tx, y - shaft - 5 * s, tw * 0.55, 7 * s, 0, Math.PI, 0); ctx.fill();
      poly(g, [[tx - tw * 0.2, y - shaft - 10 * s], [tx + tw * 0.2, y - shaft - 10 * s], [tx, y - T * s]], "#5d9180");
    }
    g.label(y - T * s);
  },
  // Dresdner Frauenkirche: steinerne Glocke (Kuppel) mit Laterne, vier Ecktuermchen
  "dresden-frauenkirche": (g, it, x, y, s) => {
    const w = 44 * s, body = it.h * s, T = it.top ?? it.h * 2;
    rect(g, x - w / 2, y - body, w, body, "#d9cdb5", 0.03);
    windows(g, x - w / 2, y - body, w, body * 0.7, 4);
    const { ctx } = g;
    ctx.fillStyle = g.paint("#cfc1a3"); ctx.beginPath();
    ctx.moveTo(x - w * 0.42, y - body); ctx.bezierCurveTo(x - w * 0.42, y - body - 24 * s, x - w * 0.12, y - body - 34 * s, x - w * 0.1, y - (T - 22) * s);
    ctx.lineTo(x + w * 0.1, y - (T - 22) * s); ctx.bezierCurveTo(x + w * 0.12, y - body - 34 * s, x + w * 0.42, y - body - 24 * s, x + w * 0.42, y - body); ctx.closePath(); ctx.fill();
    rect(g, x - 4 * s, y - (T - 4) * s, 8 * s, 18 * s, "#cfc1a3", 0.06);
    poly(g, [[x - 4.5 * s, y - (T - 4) * s], [x + 4.5 * s, y - (T - 4) * s], [x, y - T * s]], "#3d3a36");
    for (const dx of [-0.5, 0.5]) { rect(g, x + w * dx - 3 * s, y - body - 12 * s, 6 * s, 12 * s, "#d0c3a8"); poly(g, [[x + w * dx - 3.5 * s, y - body - 12 * s], [x + w * dx + 3.5 * s, y - body - 12 * s], [x + w * dx, y - body - 20 * s]], "#3d3a36"); }
    g.label(y - T * s);
  },
  // Hamburger Michel: Backstein, barocker Turm mit gruener Kupferhaube, weisse Uhr
  "hamburg-michel": (g, it, x, y, s) => {
    const w = 52 * s, T = it.top ?? it.h * 2;
    rect(g, x - w * 0.3, y - it.h * s, w, it.h * s, "#9b4a35", 0.03);
    poly(g, [[x - w * 0.32, y - it.h * s], [x + w * 0.72, y - it.h * s], [x + w * 0.2, y - (it.h + 14) * s]], "#4d7a6a");
    const tx = x - w * 0.4, tw = 15 * s, shaft = 72 * s;
    rect(g, tx - tw / 2, y - shaft, tw, shaft, "#9b4a35");
    g.ctx.fillStyle = g.paint("#f4f1e8"); g.ctx.beginPath(); g.ctx.arc(tx, y - shaft + 9 * s, 4.5 * s, 0, Math.PI * 2); g.ctx.fill();
    let yy = y - shaft;
    for (const [hh, ww] of [[14, 0.95], [12, 0.75], [10, 0.55], [9, 0.38]] as const) { rect(g, tx - (tw * ww) / 2, yy - hh * s, tw * ww, hh * s, "#5c8f7c", 0.04); yy -= hh * s; }
    poly(g, [[tx - tw * 0.15, yy], [tx + tw * 0.15, yy], [tx, y - T * s]], "#5c8f7c");
    g.label(y - T * s);
  },
  "stuttgart-tvtower": (g, it, x, y, s) => tvTower(g, x, y, s, (it.top ?? it.h), "basket"),
  "berlin-tvtower": (g, it, x, y, s) => tvTower(g, x, y, s, (it.top ?? it.h), "sphere"),
  "munich-olympiaturm": (g, it, x, y, s) => tvTower(g, x, y, s, (it.top ?? it.h), "disc"),
  // Stuttgarter Hauptbahnhof (Bonatzbau): langer Steinbau, wuchtiger Turm mit drehendem Mercedes-Stern
  "stuttgart-hbf": (g, it, x, y, s) => {
    const w = 80 * s, T = (it.top ?? it.h), tH = (T - 6) * s, tw = 16 * s, tx = x - w * 0.35;
    rect(g, x - w / 2, y - it.h * s, w, it.h * s, "#c9bfa8", 0.03);
    windows(g, x - w / 2, y - it.h * s, w, it.h * s * 0.6, 8);
    rect(g, tx - tw / 2, y - tH, tw, tH, "#c4b9a1", 0.02);
    for (let i = 0; i < 3; i++) rect(g, tx - tw * 0.35, y - tH + (6 + i * 8) * s, tw * 0.7, 4 * s, g.night ? "#e8b860" : "#3a3f48");
    const r = 4.5 * s, cy = y - tH - r - 1 * s, rot = g.reduced ? 0 : g.now / 2400;
    const { ctx } = g;
    ctx.strokeStyle = g.paint("#e9edf2"); ctx.lineWidth = Math.max(1, 0.7 * s);
    ctx.beginPath(); ctx.ellipse(x - w * 0.35, cy, r * Math.abs(Math.cos(rot)) + 0.5, r, 0, 0, Math.PI * 2);
    for (let k = 0; k < 3; k++) { const an = -Math.PI / 2 + (k * 2 * Math.PI) / 3; ctx.moveTo(tx, cy); ctx.lineTo(tx + Math.cos(an) * r * Math.abs(Math.cos(rot)), cy + Math.sin(an) * r); }
    ctx.stroke();
    g.label(cy - r);
  },
  // Brandenburger Tor: sechs Saeulen, Attika, Quadriga
  "brandenburg-gate": (g, it, x, y, s) => {
    const w = 62 * s, H = 20 * s;
    rect(g, x - w / 2, y - H - 6 * s, w, 6 * s, "#e3d9c3", 0.04);
    for (let i = 0; i < 6; i++) rect(g, x - w / 2 + (w * (i + 0.2)) / 6, y - H, (w * 0.12) / 6 * 3, H, "#e3d9c3", 0.06);
    rect(g, x - w * 0.22, y - H - 11 * s, w * 0.44, 5 * s, "#e3d9c3", 0.02);
    poly(g, [[x - 5 * s, y - H - 11 * s], [x + 5 * s, y - H - 11 * s], [x + 3 * s, y - H - 16 * s], [x, y - it.top * s], [x - 3 * s, y - H - 16 * s]], "#4f7d6b");
    g.label(y - it.top * s);
  },
  // Neuschwanstein: weisses Maerchenschloss, viele schlanke Tuerme mit spitzen Daechern
  "neuschwanstein": (g, it, x, y, s) => {
    const w = 60 * s, H = it.h * s;
    poly(g, [[x - w * 0.7, y], [x + w * 0.7, y], [x + w * 0.5, y - 14 * s], [x - w * 0.5, y - 14 * s]], "#6f7d5a"); // Fels
    const by = y - 14 * s;
    rect(g, x - w / 2, by - H, w, H, "#ece9e2", 0.02);
    poly(g, [[x - w / 2, by - H], [x + w / 2, by - H], [x + w * 0.3, by - H - 12 * s], [x - w * 0.3, by - H - 12 * s]], "#5d6f86");
    windows(g, x - w / 2, by - H, w, H * 0.6, 6);
    for (const [dx, hh, tw] of [[-0.45, it.top - 14, 7], [-0.15, it.top - 22, 6], [0.25, it.top - 30, 6], [0.48, it.top - 26, 5]] as const) {
      const tx = x + w * dx, th = hh * s;
      rect(g, tx - (tw / 2) * s, by - th, tw * s, th, "#f1eee8");
      poly(g, [[tx - (tw / 2 + 1) * s, by - th], [tx + (tw / 2 + 1) * s, by - th], [tx, by - th - 10 * s]], "#5d6f86");
    }
    g.label(by - (it.top - 4) * s);
  },
};

export function drawSpecial(g: SpecialApi, it: PlacedItem, x: number, y: number, s: number): boolean {
  const d = it.special ? MODELS[it.special] : undefined;
  if (!d) return false;
  d(g, { ...it, top: it.top ?? it.h }, x, y, s);
  return true;
}
