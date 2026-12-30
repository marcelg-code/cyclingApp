import { COVER_CLASSES, itemsInWindow, type BuildingStyle, type CoverClass, type PlacedItem, type PlacedSurroundings } from "@rideapp/core";
import { hash, hex, mix, shade, type RGB } from "./worldColors";

/**
 * Echte Umgebung im Fahrbild (vereinfacht): Gebaeude als Kloetze mit Fassade, Fenstern und Satteldach, Wahrzeichen als
 * eigene Figuren (Kirchturm, Burg, Stadttor, Funkturm, Windrad …), Baeume, Bruecken, Schilder und Flaechenfarben.
 *
 * Lage: x = Weltdistanz entlang der Strasse, d = seitlicher Abstand (m, + rechts). Gezeichnet wird je Strassensegment
 * (Maler-Algorithmus von hinten nach vorn): Gebaeude als Wand-Scheibe je Segment – so verdecken nahe Dinge die fernen
 * richtig, auch wenn ein Gebaeude ueber viele Segmente reicht. Weit weg (> FAR_Z) als ganzer Block (spart Zeichenaufrufe).
 */

/** Ein Rasterpunkt der Strasse im Bild (aus World): Bildposition der Strassenmitte, Gelaende-y, halbe Strassenbreite, Tiefe */
export interface RowPt { x: number; y: number; g: number; w: number; z: number; d: number }
export interface Vis { it: PlacedItem; x0: number; x1: number; n0: number; n1: number; whole: boolean }

/** Ab dieser Tiefe (m) ganze Bloecke statt Scheiben */
const FAR_Z = 220;
/** Namensschilder nur in diesem Tiefenbereich (m), hoechstens so viele je Bild */
const LABEL_Z: [number, number] = [9, 230];
const MAX_LABELS = 5;

/** Sondermodelle (bekannte Bauwerke): eigene Figuren, erst bei Bedarf geladen – bis dahin als Basis-Objekt gezeichnet */
let specials: typeof import("./specialModels") | null = null;
let specialsLoading = false;
export function loadSpecialsFor(sur: PlacedSurroundings | null | undefined) {
  if (specials || specialsLoading || !sur?.highlights.some((i) => i.special)) return;
  specialsLoading = true;
  void import("./specialModels").then((m) => { specials = m; }).catch(() => { specialsLoading = false; });
}
const isSpecial = (it: PlacedItem) => !!it.special && !!specials;

const isBox = (it: PlacedItem) => !isSpecial(it) && (
  it.kind === "building" || it.kind === "church" || it.kind === "chapel" || it.kind === "castle" || it.kind === "ruins" || (it.kind === "gate" && it.d1 !== 0));

/** Objekte im Sichtbereich, je Segmentreihe einsortiert (Reihe n = Segment zwischen pts[n] und pts[n+1]) */
export function bucketRows(sur: PlacedSurroundings, pts: readonly RowPt[], seg: number): (Vis[] | undefined)[] | null {
  const n = pts.length;
  if (n < 3) return null;
  const rows: (Vis[] | undefined)[] = new Array(n);
  const d1 = pts[1]!.d, d2 = pts[2]!.d;
  const rowOf = (x: number) => (x < d1 ? 0 : x < d2 ? 1 : Math.min(n - 2, 2 + Math.floor((x - d2) / seg)));
  const push = (k: number, v: Vis) => { const l = rows[k]; if (l) l.push(v); else rows[k] = [v]; };
  for (const w of itemsInWindow(sur, pts[0]!.d, pts[n - 1]!.d)) {
    const n0 = rowOf(w.x0), n1 = rowOf(Math.max(w.x0, w.x1 - 0.01));
    if (isBox(w.it) || w.it.kind === "bridge") {
      const whole = isBox(w.it) && pts[n0]!.z > FAR_Z;
      if (whole) push(n0, { ...w, n0, n1, whole });
      else for (let k = n0; k <= n1; k++) push(k, { ...w, n0, n1, whole });
    } else {
      const nc = rowOf((w.x0 + w.x1) / 2);
      push(nc, { ...w, n0: nc, n1: nc, whole: false });
    }
  }
  return rows;
}

/** Lichtung vor benannten Wahrzeichen: je Zeile Bit 1 = links, 2 = rechts kein Bewuchs (bis 45 m davor), damit z. B. ein
 *  Aussichtsturm im Wald nicht hinter Baeumen verschwindet. Zeilen mit Gebaeuden nah an der Strasse ebenso. */
export function clearRows(rows: readonly (Vis[] | undefined)[]): Uint8Array {
  const out = new Uint8Array(rows.length);
  rows.forEach((list, n) => {
    for (const v of list ?? []) {
      const it = v.it;
      if (it.kind === "tree" || it.kind === "sign") continue;
      const bit = it.d0 < 0 ? 1 : 2;
      if (isBox(it) || it.kind === "bridge") { if (Math.abs(it.d0) < 30) out[n]! |= bit; continue; }
      if (!it.name || it.rank < 2) continue;
      for (let k = Math.max(0, n - 9); k <= Math.min(rows.length - 1, n + 1); k++) out[k]! |= bit;
    }
  });
  return out;
}

// ---------------------------------------------------------------- Farben

const WALLS: Record<BuildingStyle, string[]> = {
  house: ["#ece4d2", "#f2e8c8", "#e2d2bd", "#efe0cf", "#d9dcd5", "#f3eee2", "#e9cfaa", "#dfe5cf", "#f0d7c8"],
  apartments: ["#d9d4ca", "#c8ced6", "#e4dccd", "#bcc4ca", "#d6c9b5"],
  commercial: ["#a9bfcc", "#c4cdd3", "#b6c2c9", "#d7d3cb"],
  industrial: ["#a3a8ae", "#b0ab9f", "#9aa3a0", "#b8b9b5"],
  farm: ["#9a7653", "#8a6a4a", "#a88661", "#b49a72"],
  public: ["#e6dcc4", "#d8cfba", "#e9e1cf", "#e3d3b5"],
  shed: ["#b7a88f", "#9e927e", "#c2b8a3"],
};
const ROOFS = ["#9c3b2b", "#8a3527", "#7a3a2a", "#a4472f", "#5b5f66", "#6b4434", "#93402c"];
const STONE = "#d6cdb8", CASTLE = "#aaa394", RUIN = "#958f83", SPIRE = ["#4f8a78", "#3e4651", "#5a6070"];

const COVER_GROUND: Record<CoverClass, readonly [string, string] | null> = {
  none: null,
  water: ["#3d7fb6", "#3a78ab"], forest: ["#2c6b35", "#296331"], park: ["#4e9a46", "#4a9142"], meadow: ["#69a84e", "#64a04a"],
  farmland: ["#b3a55e", "#97a04f"], orchard: ["#5e9e49", "#599545"], vineyard: ["#86a04a", "#6f8a3c"], cemetery: ["#557b4d", "#51744a"],
  scrub: ["#6c8a49", "#668345"], sand: ["#dcc690", "#d4bd86"], wetland: ["#5a8f6e", "#55886a"], sports: ["#3f9b4f", "#3a934a"],
  residential: ["#7f9873", "#7a926f"], industrial: ["#8e9094", "#888a8e"],
};
/** Bodenfarbe einer Seite (null = Landschaft der gewaehlten Welt) */
export function coverGround(sur: PlacedSurroundings, x: number, side: -1 | 1, stripe: 0 | 1, night: boolean): RGB | null {
  const V = sur.lengthM, i = Math.floor((((x % V) + V) % V) / sur.step);
  const arr = side < 0 ? sur.coverL : sur.coverR;
  const cls = COVER_CLASSES[arr[Math.max(0, Math.min(arr.length - 1, i))] ?? 0] ?? "none";
  const c = COVER_GROUND[cls];
  return c ? shade(c[stripe], night ? 0.62 : 0) : null;
}
export function coverClassAt(sur: PlacedSurroundings, x: number, side: -1 | 1): CoverClass {
  const V = sur.lengthM, i = Math.floor((((x % V) + V) % V) / sur.step);
  const arr = side < 0 ? sur.coverL : sur.coverR;
  return COVER_CLASSES[arr[Math.max(0, Math.min(arr.length - 1, i))] ?? 0] ?? "none";
}

interface Label { x: number; y: number; z: number; text: string; fog: number }
interface Ctx {
  ctx: CanvasRenderingContext2D;
  f: number; fog: number; fogRGB: RGB; night: boolean; now: number; reduced: boolean; W: number; road: number;
  /** Namensschilder dieses Bilds (gezeichnet am Ende, naechste zuerst, ohne Ueberlappung) */
  labels: Label[];
  /** Schilder nicht hoeher als hier (unter Zielbox/Hinweis) */
  labelTop: number;
}
const paint = (c: Ctx, col: string, k = 0) => mix(shade(col, c.night ? 0.55 + k * 0.45 : k), c.fogRGB, c.fog);

// ---------------------------------------------------------------- Reihe zeichnen

/** Alle Objekte einer Segmentreihe: aussen zuerst (Maler-Algorithmus quer zur Strasse) */
export function drawRow(c: Ctx, list: Vis[], n: number, pts: readonly RowPt[], D: number) {
  if (list.length > 1) list.sort((p, q) => Math.abs(q.it.d0) - Math.abs(p.it.d0));
  const a = pts[n]!, b = pts[n + 1] ?? a;
  for (const v of list) {
    const it = v.it;
    if (it.kind === "bridge") { drawBridgeSlice(c, a, b); if (n === v.n0 && v.x0 >= D && a.z > 4) drawBridgeSign(c, a, it); continue; }
    if (it.kind === "gate" && it.d1 === 0) { if (a.z > 2 && v.x0 >= D) drawGateArch(c, a, it); continue; }
    if (isBox(it)) {
      if (v.whole) {
        const e = pts[Math.min(pts.length - 1, v.n1 + 1)]!;
        boxSlice(c, it, a, e, n, false);
        boxFront(c, it, a);
      } else {
        if (a.z > 0.6) boxSlice(c, it, a, b, n, a.z < 90);
        if (n === v.n0 && v.x0 >= D && a.z > 1.5) boxFront(c, it, a);
      }
      continue;
    }
    if (a.z > 1.5) drawPoint(c, it, a);
  }
}

// ---------------------------------------------------------------- Gebaeude

function wallColor(it: PlacedItem): string {
  if (it.wall) return it.wall;
  if (it.kind === "church" || it.kind === "chapel") return STONE;
  if (it.kind === "castle" || it.kind === "gate") return CASTLE;
  if (it.kind === "ruins") return RUIN;
  const pal = WALLS[it.style ?? "house"];
  return pal[Math.floor(it.seed * pal.length) % pal.length]!;
}
const roofColor = (it: PlacedItem) => it.roofColor ?? (it.kind === "church" || it.kind === "chapel" ? (it.seed < 0.5 ? "#8b3a2e" : "#4a5058") : ROOFS[Math.floor(it.seed * 997) % ROOFS.length]!);

/** Wand zur Strasse (+ Dachflaeche, Fenster) zwischen zwei Reihen */
function boxSlice(c: Ctx, it: PlacedItem, a: RowPt, b: RowPt, n: number, windows: boolean) {
  const { ctx, f } = c;
  const sa = f / a.z, sb = f / b.z, Ln = it.d0, H = it.h;
  const xa = a.x + Ln * sa, xb = b.x + Ln * sb;
  if ((xa < -400 && xb < -400) || (xa > c.W + 400 && xb > c.W + 400)) return;
  const ya1 = a.g - H * sa, yb1 = b.g - H * sb;
  ctx.fillStyle = paint(c, wallColor(it), 0.16);
  ctx.beginPath(); ctx.moveTo(xa, a.g + 0.5); ctx.lineTo(xb, b.g); ctx.lineTo(xb, yb1); ctx.lineTo(xa, ya1); ctx.closePath(); ctx.fill();
  if (it.kind === "castle") { // Zinnen
    const m = 1.2;
    ctx.beginPath(); ctx.moveTo(xa, ya1); ctx.lineTo(xb, yb1); ctx.lineTo(xb, yb1 - m * sb); ctx.lineTo(xa + (xb - xa) * 0.5, ya1 + (yb1 - ya1) * 0.5 - m * (sa + sb) / 2); ctx.lineTo(xa + (xb - xa) * 0.5, ya1 + (yb1 - ya1) * 0.5); ctx.closePath(); ctx.fill();
  }
  if (it.roof) {
    const Lm = (it.d0 + it.d1) / 2, R = it.roof;
    ctx.fillStyle = paint(c, roofColor(it), 0.05);
    ctx.beginPath(); ctx.moveTo(xa, ya1); ctx.lineTo(xb, yb1); ctx.lineTo(b.x + Lm * sb, b.g - (H + R) * sb); ctx.lineTo(a.x + Lm * sa, a.g - (H + R) * sa); ctx.closePath(); ctx.fill();
  }
  if (windows && it.kind !== "ruins" && 1.4 * sa > 2.5) {
    const floors = Math.max(1, Math.floor((H - 0.6) / 3));
    const lerp = (u: number, h: number): [number, number] => [xa + (xb - xa) * u, a.g - h * sa + (b.g - h * sb - (a.g - h * sa)) * u];
    const lit: number[] = [], dark: number[] = [];
    const big = it.style === "commercial";
    for (let j = 0; j < floors; j++) {
      const h0 = j * 3 + (j === 0 && big ? 0.4 : 1), h1 = h0 + (j === 0 && big ? 2.4 : 1.4);
      ((c.night && hash(Math.floor(it.seed * 1e6) + n * 7 + j) < 0.42) ? lit : dark).push(h0, h1);
    }
    for (const [list, col] of [[dark, c.night ? "#1a2133" : big ? "#8fb6d1" : "#3c4c60"], [lit, "#ffd27a"]] as const) {
      if (!list.length) continue;
      ctx.fillStyle = c.night && col === "#ffd27a" ? col : mix(hex(col), c.fogRGB, c.fog);
      ctx.beginPath();
      for (let k = 0; k < list.length; k += 2) {
        const p1 = lerp(0.28, list[k]!), p2 = lerp(0.72, list[k]!), p3 = lerp(0.72, list[k + 1]!), p4 = lerp(0.28, list[k + 1]!);
        ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.lineTo(p3[0], p3[1]); ctx.lineTo(p4[0], p4[1]); ctx.closePath();
      }
      ctx.fill();
    }
  }
}

/** Stirnseite (zum Fahrer) mit Giebel, Fenstern, Tuer – plus Kirchturm, Burgtuerme, Namensschild */
function boxFront(c: Ctx, it: PlacedItem, a: RowPt) {
  const { ctx, f } = c;
  const s = f / a.z;
  const x1 = a.x + it.d0 * s, x2 = a.x + it.d1 * s, l = Math.min(x1, x2), r = Math.max(x1, x2);
  if (r < -50 || l > c.W + 50) return;
  const H = it.h, top = a.g - H * s, xm = (l + r) / 2;
  ctx.fillStyle = paint(c, wallColor(it));
  if (it.kind === "ruins") {
    // gezackte Oberkante, Fensterhoehlen
    ctx.beginPath(); ctx.moveTo(l, a.g);
    const k = 7;
    for (let i = 0; i <= k; i++) ctx.lineTo(l + ((r - l) * i) / k, top + (hash(Math.floor(it.seed * 1e5) + i) * 0.55 + (i % 2) * 0.15) * H * s);
    ctx.lineTo(r, a.g); ctx.closePath(); ctx.fill();
    ctx.fillStyle = paint(c, "#2b2a28");
    for (let i = 1; i < 4; i++) { const wx = l + ((r - l) * i) / 4; ctx.fillRect(wx - 0.6 * s, a.g - H * 0.55 * s, 1.2 * s, 1.8 * s); }
  } else {
    ctx.fillRect(l, top, r - l, a.g - top + 0.5);
    if (it.roof) { // Giebel in Wandfarbe, Dachkante
      const R = it.roof * s;
      ctx.beginPath(); ctx.moveTo(l, top); ctx.lineTo(r, top); ctx.lineTo(xm, top - R); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = paint(c, roofColor(it), 0.1); ctx.lineWidth = Math.max(1, 0.35 * s);
      ctx.beginPath(); ctx.moveTo(l - 0.3 * s, top + 0.2 * s); ctx.lineTo(xm, top - R); ctx.lineTo(r + 0.3 * s, top + 0.2 * s); ctx.stroke();
    }
    if (it.kind === "castle") { // Zinnen
      const m = Math.max(1, 1.2 * s), cnt = Math.max(3, Math.round((r - l) / (2.4 * s)));
      for (let i = 0; i < cnt; i += 2) ctx.fillRect(l + ((r - l) * i) / cnt, top - m, (r - l) / cnt, m);
    }
    // Fenster (Kirche: hohe Spitzbogenfenster)
    if (1.1 * s > 1.6) {
      const width = Math.abs(it.d1 - it.d0);
      const churchy = it.kind === "church" || it.kind === "chapel";
      const floors = churchy ? 1 : Math.max(1, Math.floor((H - 0.6) / 3));
      const cols = Math.max(1, Math.floor(width / (churchy ? 4 : 3.2)));
      const ww = (churchy ? 1.2 : 1.1) * s, wh = (churchy ? Math.min(H * 0.5, 5) : 1.3) * s;
      ctx.fillStyle = c.night ? "#ffd27a" : mix(hex(churchy ? "#3a4252" : it.style === "commercial" ? "#8fb6d1" : "#3c4c60"), c.fogRGB, c.fog);
      ctx.beginPath();
      for (let j = 0; j < floors; j++) for (let k = 0; k < cols; k++) {
        if (c.night && hash(Math.floor(it.seed * 1e6) + j * 13 + k) > 0.45) continue;
        const wx = l + ((r - l) * (k + 0.5)) / cols - ww / 2, wy = churchy ? a.g - H * 0.75 * s : a.g - (j * 3 + 1 + 1.3) * s;
        ctx.rect(wx, wy, ww, wh);
      }
      ctx.fill();
      if (!churchy && it.style === "house" && s > 3) { ctx.fillStyle = paint(c, "#6b4a33"); ctx.fillRect(xm - 0.5 * s, a.g - 2.1 * s, 1 * s, 2.1 * s); }
    }
  }
  if (it.kind === "church" || it.kind === "chapel") churchTower(c, it, a, xm, top - (it.roof ?? 0) * s, s);
  if (it.kind === "castle") {
    for (const tx of [l, r]) {
      const tw = 5 * s, th = H * 1.45 * s;
      ctx.fillStyle = paint(c, CASTLE, 0.08);
      ctx.fillRect(tx - tw / 2, a.g - th, tw, th);
      ctx.fillStyle = paint(c, "#8b3a2e");
      ctx.beginPath(); ctx.moveTo(tx - tw * 0.6, a.g - th); ctx.lineTo(tx + tw * 0.6, a.g - th); ctx.lineTo(tx, a.g - th - 4.5 * s); ctx.closePath(); ctx.fill();
    }
  }
  if (it.kind === "gate") { // Stadttor neben der Strasse: Walmdach
    ctx.fillStyle = paint(c, "#8b3a2e");
    ctx.beginPath(); ctx.moveTo(l - 0.4 * s, top); ctx.lineTo(r + 0.4 * s, top); ctx.lineTo(xm, top - 5 * s); ctx.closePath(); ctx.fill();
  }
  label(c, it, a, xm, a.g - Math.max(H + (it.roof ?? 0), it.top ?? 0) * s);
}

/** Kirchturm an der Stirnseite (Turm, Uhr, Helm, Kreuz) bzw. Dachreiter bei Kapellen */
function churchTower(c: Ctx, it: PlacedItem, a: RowPt, xm: number, ridgeY: number, s: number) {
  const { ctx } = c;
  const top = it.top ?? it.h * 2;
  if (it.kind === "chapel") {
    const tw = 1.6 * s, ty = a.g - top * s;
    ctx.fillStyle = paint(c, STONE); ctx.fillRect(xm - tw / 2, ty + 2.5 * s, tw, ridgeY - ty - 2.5 * s);
    ctx.fillStyle = paint(c, SPIRE[1]!);
    ctx.beginPath(); ctx.moveTo(xm - tw * 0.7, ty + 2.6 * s); ctx.lineTo(xm + tw * 0.7, ty + 2.6 * s); ctx.lineTo(xm, ty); ctx.closePath(); ctx.fill();
    return;
  }
  const tw = 7 * s, body = top * 0.62, by = a.g - body * s;
  ctx.fillStyle = paint(c, STONE, 0.04);
  ctx.fillRect(xm - tw / 2, by, tw, a.g - by);
  // Schallfenster und Uhr
  ctx.fillStyle = paint(c, "#2f3440");
  ctx.fillRect(xm - tw * 0.18, by + body * 0.06 * s, tw * 0.36, Math.max(1, body * 0.1 * s));
  if (s > 0.25) {
    const r = Math.max(1, tw * 0.2), cy = by + body * 0.24 * s;
    ctx.fillStyle = paint(c, "#f2efe4"); ctx.beginPath(); ctx.arc(xm, cy, r, 0, Math.PI * 2); ctx.fill();
    if (r > 3) { ctx.strokeStyle = "#20242c"; ctx.lineWidth = Math.max(1, r * 0.15); ctx.beginPath(); ctx.moveTo(xm, cy); ctx.lineTo(xm, cy - r * 0.7); ctx.moveTo(xm, cy); ctx.lineTo(xm + r * 0.5, cy); ctx.stroke(); }
  }
  // Helm (Spitze) und Kreuz
  ctx.fillStyle = paint(c, SPIRE[Math.floor(it.seed * 3) % 3]!);
  ctx.beginPath(); ctx.moveTo(xm - tw * 0.56, by); ctx.lineTo(xm + tw * 0.56, by); ctx.lineTo(xm, a.g - top * s); ctx.closePath(); ctx.fill();
  if (s > 0.2) {
    ctx.strokeStyle = paint(c, "#d8b54a"); ctx.lineWidth = Math.max(1, 0.25 * s);
    const ty = a.g - top * s;
    ctx.beginPath(); ctx.moveTo(xm, ty); ctx.lineTo(xm, ty - 2.2 * s); ctx.moveTo(xm - 0.8 * s, ty - 1.5 * s); ctx.lineTo(xm + 0.8 * s, ty - 1.5 * s); ctx.stroke();
  }
}

/** Stadttor ueber der Strasse: Turm mit Durchfahrt, Walmdach */
function drawGateArch(c: Ctx, a: RowPt, it: PlacedItem) {
  const { ctx, f } = c;
  const s = f / a.z, half = c.road * 1.9 * s, open = c.road * 1.2 * s, H = it.h * s, archH = 5.5 * s;
  ctx.fillStyle = paint(c, CASTLE);
  ctx.beginPath();
  ctx.moveTo(a.x - half, a.g); ctx.lineTo(a.x - half, a.g - H); ctx.lineTo(a.x + half, a.g - H); ctx.lineTo(a.x + half, a.g);
  ctx.lineTo(a.x + open, a.g); ctx.lineTo(a.x + open, a.g - archH); ctx.arc(a.x, a.g - archH, open, 0, Math.PI, true); ctx.lineTo(a.x - open, a.g);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = paint(c, "#8b3a2e");
  ctx.beginPath(); ctx.moveTo(a.x - half * 1.08, a.g - H); ctx.lineTo(a.x + half * 1.08, a.g - H); ctx.lineTo(a.x + half * 0.35, a.g - H - 7 * s); ctx.lineTo(a.x - half * 0.35, a.g - H - 7 * s); ctx.closePath(); ctx.fill();
  ctx.fillStyle = c.night ? "#ffd27a" : paint(c, "#3c4c60");
  for (let i = -2; i <= 2; i++) ctx.fillRect(a.x + i * half * 0.36 - 0.5 * s, a.g - H * 0.72, 1 * s, 1.4 * s);
  label(c, it, a, a.x, a.g - H - 7 * s);
}

// ---------------------------------------------------------------- Bruecke, Schilder

function drawBridgeSlice(c: Ctx, a: RowPt, b: RowPt) {
  const { ctx, f } = c;
  if (a.z < 0.6) return;
  const sa = f / a.z, sb = f / b.z, col = paint(c, c.night ? "#7c8496" : "#d3d8e2");
  ctx.fillStyle = col;
  for (const side of [-1, 1]) {
    const xa = a.x + side * a.w * 1.16, xb = b.x + side * b.w * 1.16;
    ctx.beginPath(); ctx.moveTo(xa, a.y - 1.0 * sa); ctx.lineTo(xb, b.y - 1.0 * sb); ctx.lineTo(xb, b.y - 1.15 * sb); ctx.lineTo(xa, a.y - 1.15 * sa); ctx.closePath(); ctx.fill();
    ctx.fillRect(xa - Math.max(0.5, 0.06 * sa), a.y - 1.1 * sa, Math.max(1, 0.12 * sa), 1.1 * sa);
  }
}
function drawBridgeSign(c: Ctx, a: RowPt, it: PlacedItem) {
  if (!it.name) return;
  board(c, a.x + a.w * 1.5, a.y, c.f / a.z, it.name, "#1f5fd6", "#ffffff", 2.2);
}
const SIGN_COLOR: Partial<Record<CoverClass, string>> = { park: "#2e7d32", forest: "#1f5a2e", water: "#1f5fd6", cemetery: "#5c6470", sports: "#2e7d32", vineyard: "#7a4a2a", orchard: "#7a4a2a" };

/** Schild auf Pfosten (Text weiss auf Farbe) */
function board(c: Ctx, x: number, y: number, s: number, text: string, bg: string, fg: string, post: number) {
  const { ctx } = c;
  const fs = Math.max(7, Math.min(15, 0.75 * s));
  if (s < 2.2) return;
  ctx.font = `700 ${fs}px sans-serif`;
  const tw = Math.min(ctx.measureText(text).width + fs, 260), h = fs * 1.6;
  ctx.globalAlpha = 1 - c.fog * 0.8;
  ctx.fillStyle = "#c7ccd6"; ctx.fillRect(x - Math.max(1, 0.06 * s), y - post * s, Math.max(2, 0.12 * s), post * s);
  ctx.fillStyle = bg; ctx.fillRect(x - tw / 2, y - post * s - h, tw, h);
  ctx.strokeStyle = fg; ctx.lineWidth = 1; ctx.strokeRect(x - tw / 2 + 2, y - post * s - h + 2, tw - 4, h - 4);
  ctx.fillStyle = fg; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(text, x, y - post * s - h / 2, tw - fs * 0.6);
  ctx.textBaseline = "alphabetic"; ctx.globalAlpha = 1;
}

/**
 * Ortstafel (gelb, schwarzer Rand) auf zwei Pfosten. Ortsende: Name rot durchgestrichen, darueber der naechste Ort mit km.
 * Etwas groesser als in echt, damit der Name schon von weitem lesbar ist.
 */
function townSign(c: Ctx, x: number, y: number, s: number, it: PlacedItem) {
  if (s < 0.5 || x < -200 || x > c.W + 200) return;
  const { ctx } = c;
  const k = s * 1.6;
  const w = 2.6 * k, hName = 1.15 * k, hNext = it.exit && it.next ? 0.7 * k : 0, post = 1.4 * k, H = hName + hNext;
  const top = y - post - H, lw = Math.max(1, 0.06 * k);
  ctx.globalAlpha = 1 - c.fog * 0.8;
  ctx.fillStyle = "#8f98a3";
  const pw = Math.max(1, 0.09 * k);
  ctx.fillRect(x - w * 0.3 - pw / 2, y - post, pw, post); ctx.fillRect(x + w * 0.3 - pw / 2, y - post, pw, post);
  ctx.fillStyle = "#f5c400"; ctx.fillRect(x - w / 2, top, w, H);
  ctx.strokeStyle = "#151515"; ctx.lineWidth = lw;
  ctx.strokeRect(x - w / 2 + lw * 1.5, top + lw * 1.5, w - lw * 3, H - lw * 3);
  if (hNext) { ctx.beginPath(); ctx.moveTo(x - w / 2 + lw * 1.5, top + hNext); ctx.lineTo(x + w / 2 - lw * 1.5, top + hNext); ctx.stroke(); }
  const fs = Math.min(hName * 0.46, (w * 1.7) / Math.max(4, (it.name ?? "").length));
  if (fs >= 5) {
    ctx.fillStyle = "#151515"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.font = `800 ${fs}px sans-serif`;
    ctx.fillText(it.name ?? "", x, top + hNext + hName / 2, w * 0.86);
    if (hNext && fs >= 6) {
      ctx.font = `700 ${Math.min(hNext * 0.5, fs * 0.8)}px sans-serif`;
      const km = it.nextKm !== undefined ? `  ${String(it.nextKm).replace(".", ",")} km` : "";
      ctx.fillText(`${it.next}${km}`, x, top + hNext / 2, w * 0.86);
    }
    ctx.textBaseline = "alphabetic";
  }
  if (it.exit) {
    // roter Schraegstrich ueber dem Namen
    ctx.strokeStyle = "#d0101e"; ctx.lineWidth = Math.max(1.5, 0.13 * k); ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(x - w * 0.42, top + H - hName * 0.12); ctx.lineTo(x + w * 0.42, top + hNext + hName * 0.12); ctx.stroke();
    ctx.lineCap = "butt";
  }
  ctx.globalAlpha = 1;
}

/** Name ueber einem Wahrzeichen (Rang ≥ 2) vormerken – nur in mittlerer Entfernung und im Bild */
function label(c: Ctx, it: PlacedItem, a: RowPt, x: number, yTop: number) {
  if (!it.name || it.rank < 2 || a.z < LABEL_Z[0] || a.z > LABEL_Z[1] || x < 20 || x > c.W - 20) return;
  c.labels.push({ x, y: yTop - 10, z: a.z, text: it.name, fog: c.fog });
}

/** Vorgemerkte Namensschilder zeichnen: naechste zuerst, keine Ueberlappung, nicht ueber labelTop */
export function drawLabels(c: Ctx) {
  const { ctx } = c;
  if (!c.labels.length) return;
  ctx.font = "600 12px sans-serif";
  const placed: { l: number; r: number; t: number; b: number }[] = [];
  const out: (Label & { tw: number; y2: number })[] = [];
  for (const lb of [...c.labels].sort((p, q) => p.z - q.z)) {
    if (out.length >= MAX_LABELS) break;
    const tw = Math.min(220, ctx.measureText(lb.text).width + 14), y2 = Math.max(c.labelTop + 18, lb.y);
    if (lb.x < -tw / 2 || lb.x > c.W + tw / 2) continue; // Objekt weit ausserhalb
    const x = Math.min(c.W - tw / 2 - 4, Math.max(tw / 2 + 4, lb.x)); // am Rand ganz lesbar
    const box = { l: x - tw / 2 - 4, r: x + tw / 2 + 4, t: y2 - 20, b: y2 + 2 };
    if (placed.some((p) => p.l < box.r && p.r > box.l && p.t < box.b && p.b > box.t)) continue;
    placed.push(box); out.push({ ...lb, x, tw, y2 });
  }
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  for (const lb of out.reverse()) {
    ctx.globalAlpha = Math.max(0.35, 1 - lb.fog * 1.3);
    ctx.fillStyle = "rgba(10,16,30,0.74)";
    ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(lb.x - lb.tw / 2, lb.y2 - 18, lb.tw, 18, 5); else ctx.rect(lb.x - lb.tw / 2, lb.y2 - 18, lb.tw, 18); ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillText(lb.text, lb.x, lb.y2 - 9, lb.tw - 10);
  }
  ctx.textBaseline = "alphabetic"; ctx.globalAlpha = 1;
  c.labels.length = 0;
}

// ---------------------------------------------------------------- Punkt-Wahrzeichen

function drawPoint(c: Ctx, it: PlacedItem, a: RowPt) {
  const { ctx, f } = c;
  const s = f / a.z, L = (it.d0 + it.d1) / 2, x = a.x + L * s, y = a.g, H = it.h * s;
  if (it.special && specials) {
    if (x < -800 || x > c.W + 800) return;
    const api = { ctx, paint: (col: string, k = 0) => paint(c, col, k), night: c.night, now: c.now, reduced: c.reduced, label: (yTop: number) => label(c, it, a, x, yTop) };
    if (specials.drawSpecial(api, it, x, y, s)) return;
  }
  if (x < -300 || x > c.W + 300) return;
  switch (it.kind) {
    case "tree": return tree(c, x, y, s, it.h, it.conifer ?? false, it.seed);
    case "sign": return board(c, a.x + it.d0 * s, a.y, s, it.name ?? "", SIGN_COLOR[it.cover ?? "park"] ?? "#2e7d32", "#ffffff", 2.0);
    case "townsign": return townSign(c, a.x + it.d0 * s, a.y, s, it);
    case "attraction": case "viewpoint":
      return board(c, x, y, s, `${it.kind === "viewpoint" ? "⛰ " : "★ "}${it.name ?? (it.kind === "viewpoint" ? "Aussicht" : "")}`, "#7a4a2a", "#ffffff", 2.0);
    case "windturbine": return windTurbine(c, x, y, s, it);
    case "commtower": return it.h >= 60 ? tvTower(c, it, x, y, s) : mast(c, it, x, y, s);
    case "watertower": {
      const sw = 5 * s, th = it.h * 0.28 * s, tank = 14 * s;
      ctx.fillStyle = paint(c, "#cfcac0", 0.05); ctx.fillRect(x - sw / 2, y - H + th, sw, H - th);
      ctx.fillStyle = paint(c, "#bfb9ae"); ctx.beginPath(); ctx.ellipse(x, y - H + th * 0.5, tank / 2, th * 0.6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = paint(c, "#7d5a48"); ctx.beginPath(); ctx.moveTo(x - tank * 0.45, y - H + th * 0.1); ctx.lineTo(x + tank * 0.45, y - H + th * 0.1); ctx.lineTo(x, y - H - th * 0.4); ctx.closePath(); ctx.fill();
      return label(c, it, a, x, y - H - th * 0.4);
    }
    case "chimney": {
      const b0 = 4 * s, b1 = 2.4 * s;
      ctx.fillStyle = paint(c, "#a2513b"); taper(ctx, x, y, b0, b1, H);
      ctx.fillStyle = paint(c, "#f1f1f1");
      for (let i = 0; i < 2; i++) ctx.fillRect(x - b1 * 0.55, y - H + H * (0.03 + i * 0.07), b1 * 1.1, H * 0.035);
      return label(c, it, a, x, y - H);
    }
    case "lighthouse": {
      const b0 = 7 * s, b1 = 4 * s, bands = 5;
      for (let i = 0; i < bands; i++) {
        ctx.fillStyle = paint(c, i % 2 ? "#f4f4f4" : "#cc2b2b");
        const y0 = y - (H * 0.85 * i) / bands, y1 = y - (H * 0.85 * (i + 1)) / bands;
        const w0 = b0 + ((b1 - b0) * i) / bands, w1 = b0 + ((b1 - b0) * (i + 1)) / bands;
        ctx.beginPath(); ctx.moveTo(x - w0 / 2, y0); ctx.lineTo(x + w0 / 2, y0); ctx.lineTo(x + w1 / 2, y1); ctx.lineTo(x - w1 / 2, y1); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = c.night ? "#ffe9a3" : paint(c, "#f2e7a8"); ctx.fillRect(x - b1 * 0.45, y - H, b1 * 0.9, H * 0.15);
      ctx.fillStyle = paint(c, "#2c3340"); ctx.beginPath(); ctx.moveTo(x - b1 * 0.6, y - H); ctx.lineTo(x + b1 * 0.6, y - H); ctx.lineTo(x, y - H - 2 * s); ctx.closePath(); ctx.fill();
      return label(c, it, a, x, y - H - 2 * s);
    }
    case "tower": {
      const tw = 6 * s;
      ctx.fillStyle = paint(c, it.seed < 0.5 ? STONE : "#9a7b5c", 0.05); ctx.fillRect(x - tw / 2, y - H, tw, H);
      ctx.fillStyle = paint(c, "#2f3440"); ctx.fillRect(x - tw * 0.3, y - H * 0.9, tw * 0.6, Math.max(1, H * 0.06));
      ctx.fillStyle = paint(c, "#7f8a96"); ctx.fillRect(x - tw * 0.7, y - H, tw * 1.4, Math.max(1, 0.8 * s)); // Plattform
      ctx.fillStyle = paint(c, "#8b3a2e"); ctx.beginPath(); ctx.moveTo(x - tw * 0.6, y - H); ctx.lineTo(x + tw * 0.6, y - H); ctx.lineTo(x, y - H - 4 * s); ctx.closePath(); ctx.fill();
      return label(c, it, a, x, y - H - 4 * s);
    }
    case "windmill": {
      ctx.fillStyle = paint(c, "#8a6a4a"); taper(ctx, x, y, 8 * s, 5 * s, H);
      ctx.fillStyle = paint(c, "#5b3d2a"); ctx.beginPath(); ctx.moveTo(x - 3 * s, y - H); ctx.lineTo(x + 3 * s, y - H); ctx.lineTo(x, y - H - 3 * s); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = paint(c, "#e9e2d0"); ctx.lineWidth = Math.max(1, 0.5 * s);
      const hy = y - H + 1 * s, l = H * 0.55;
      ctx.beginPath();
      for (let k = 0; k < 4; k++) { const an = Math.PI / 4 + (k * Math.PI) / 2; ctx.moveTo(x, hy); ctx.lineTo(x + Math.cos(an) * l, hy + Math.sin(an) * l); }
      ctx.stroke();
      return label(c, it, a, x, y - H - 3 * s);
    }
    case "maypole": {
      const pw = Math.max(1.5, 0.4 * s);
      ctx.fillStyle = paint(c, "#f4f4f4"); ctx.fillRect(x - pw / 2, y - H, pw, H);
      ctx.fillStyle = paint(c, "#2f6fd6");
      for (let i = 0; i < 12; i++) ctx.fillRect(x - pw / 2, y - H + (H * i) / 12, pw, H / 24);
      ctx.strokeStyle = paint(c, "#2f7a36"); ctx.lineWidth = Math.max(1, 0.5 * s);
      ctx.beginPath(); ctx.ellipse(x, y - H * 0.88, 2.2 * s, 0.7 * s, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = paint(c, "#2f7a36"); ctx.beginPath(); ctx.moveTo(x, y - H - 2.5 * s); ctx.lineTo(x + 1.2 * s, y - H + 0.5 * s); ctx.lineTo(x - 1.2 * s, y - H + 0.5 * s); ctx.closePath(); ctx.fill();
      return label(c, it, a, x, y - H - 2.5 * s);
    }
    case "fountain": {
      const bw = 6 * s;
      ctx.fillStyle = paint(c, "#bdb6a6"); ctx.beginPath(); ctx.ellipse(x, y - 0.4 * s, bw / 2, Math.max(1, 0.7 * s), 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = paint(c, "#6fb5e0"); ctx.beginPath(); ctx.ellipse(x, y - 0.75 * s, bw * 0.42, Math.max(1, 0.4 * s), 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = paint(c, "#a39c8c"); ctx.fillRect(x - 0.35 * s, y - 2.2 * s, 0.7 * s, 1.6 * s);
      ctx.strokeStyle = "rgba(190,228,255,0.85)"; ctx.lineWidth = Math.max(1, 0.18 * s);
      const sway = c.reduced ? 0 : Math.sin(c.now / 300) * 0.15 * s;
      ctx.beginPath();
      for (const dx of [-1, 1]) { ctx.moveTo(x, y - 2.3 * s); ctx.quadraticCurveTo(x + dx * 1.4 * s + sway, y - 3.6 * s, x + dx * 2.3 * s, y - 0.8 * s); }
      ctx.stroke();
      return label(c, it, a, x, y - 3.6 * s);
    }
    case "statue": case "monument": case "obelisk": case "sculpture": {
      const pw = (it.kind === "obelisk" ? 2.2 : 2.4) * s, ph = (it.kind === "obelisk" ? 1 : 1.5) * s;
      ctx.fillStyle = paint(c, "#cbc4b3"); ctx.fillRect(x - pw / 2, y - ph, pw, ph);
      if (it.kind === "obelisk") { ctx.fillStyle = paint(c, "#b9b1a0"); taper(ctx, x, y - ph, 1.6 * s, 0.9 * s, H - ph - 0.8 * s); ctx.beginPath(); ctx.moveTo(x - 0.45 * s, y - H + 0.8 * s); ctx.lineTo(x + 0.45 * s, y - H + 0.8 * s); ctx.lineTo(x, y - H); ctx.closePath(); ctx.fill(); }
      else if (it.kind === "monument") { ctx.fillStyle = paint(c, "#a79f8f"); ctx.fillRect(x - pw * 0.35, y - H, pw * 0.7, H - ph); }
      else if (it.kind === "statue") {
        const fh = H - ph;
        ctx.fillStyle = paint(c, "#3f5a4f");
        ctx.beginPath(); ctx.arc(x, y - ph - fh * 0.88, fh * 0.1, 0, Math.PI * 2); ctx.fill();
        ctx.fillRect(x - fh * 0.13, y - ph - fh * 0.77, fh * 0.26, fh * 0.45);
        ctx.fillRect(x - fh * 0.12, y - ph - fh * 0.34, fh * 0.09, fh * 0.34); ctx.fillRect(x + fh * 0.03, y - ph - fh * 0.34, fh * 0.09, fh * 0.34);
      } else {
        const fh = H - ph, col = ["#d6452f", "#2f6fd6", "#e3b22b", "#3aa76d"][Math.floor(it.seed * 4)]!;
        ctx.strokeStyle = paint(c, col); ctx.lineWidth = Math.max(1, fh * 0.12);
        ctx.beginPath(); ctx.arc(x, y - ph - fh * 0.5, fh * 0.38, 0, Math.PI * 2); ctx.stroke();
      }
      return label(c, it, a, x, y - H);
    }
    case "cross": {
      const pw = Math.max(1, 0.22 * s);
      ctx.fillStyle = paint(c, "#5a3e2b"); ctx.fillRect(x - pw / 2, y - H, pw, H); ctx.fillRect(x - 0.7 * s, y - H * 0.78, 1.4 * s, pw);
      return;
    }
    case "shrine": {
      ctx.fillStyle = paint(c, "#eeeae0"); ctx.fillRect(x - 0.6 * s, y - H * 0.8, 1.2 * s, H * 0.8);
      ctx.fillStyle = paint(c, "#8b3a2e"); ctx.beginPath(); ctx.moveTo(x - 0.9 * s, y - H * 0.8); ctx.lineTo(x + 0.9 * s, y - H * 0.8); ctx.lineTo(x, y - H); ctx.closePath(); ctx.fill();
      ctx.fillStyle = paint(c, "#3a3f4c"); ctx.fillRect(x - 0.3 * s, y - H * 0.65, 0.6 * s, 0.7 * s);
      return;
    }
    default: return;
  }
}

/** Trapez von unten (Breite b0) nach oben (Breite b1) */
function taper(ctx: CanvasRenderingContext2D, x: number, y: number, b0: number, b1: number, H: number) {
  ctx.beginPath(); ctx.moveTo(x - b0 / 2, y); ctx.lineTo(x + b0 / 2, y); ctx.lineTo(x + b1 / 2, y - H); ctx.lineTo(x - b1 / 2, y - H); ctx.closePath(); ctx.fill();
}

/** Windrad: weisser Turm, Gondel, drei Fluegel (drehen sich langsam) */
function windTurbine(c: Ctx, x: number, y: number, s: number, it: PlacedItem) {
  const { ctx } = c;
  const H = it.h * s, hubY = y - H;
  ctx.fillStyle = paint(c, "#eef1f4", 0.02); taper(ctx, x, y, 4.5 * s, 2.4 * s, H);
  ctx.fillRect(x - 2 * s, hubY - 1.6 * s, 6 * s, 3 * s);
  const ang = it.seed * 6.28 + (c.reduced ? 0 : (c.now / 1000) * (1.1 + it.seed * 0.4));
  const l = it.h * 0.46 * s;
  ctx.strokeStyle = paint(c, "#f4f6f8"); ctx.lineCap = "round"; ctx.lineWidth = Math.max(1, 1.6 * s);
  ctx.beginPath();
  for (let k = 0; k < 3; k++) { const an = ang + (k * Math.PI * 2) / 3; ctx.moveTo(x, hubY); ctx.lineTo(x + Math.cos(an) * l, hubY + Math.sin(an) * l); }
  ctx.stroke(); ctx.lineCap = "butt";
  if (c.night) { ctx.fillStyle = "#ff3b3b"; ctx.beginPath(); ctx.arc(x, hubY - 1.6 * s, Math.max(1.5, 0.8 * s), 0, Math.PI * 2); ctx.fill(); }
}
/** Fernsehturm: Betonschaft, Korb, Antenne */
function tvTower(c: Ctx, it: PlacedItem, x: number, y: number, s: number) {
  const { ctx } = c;
  const H = it.h * s, shaft = H * 0.78;
  ctx.fillStyle = paint(c, "#d7d9dc", 0.04); taper(ctx, x, y, 9 * s, 4 * s, shaft);
  ctx.fillStyle = paint(c, "#bfc3c8"); ctx.beginPath(); ctx.ellipse(x, y - shaft * 0.86, 8 * s, 3.2 * s, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = c.night ? "#ffd27a" : paint(c, "#5d6b7b"); ctx.fillRect(x - 6.5 * s, y - shaft * 0.86 - 0.6 * s, 13 * s, Math.max(1, 1.2 * s));
  ctx.fillStyle = paint(c, "#e14b4b"); ctx.fillRect(x - Math.max(0.6, 0.6 * s), y - H, Math.max(1.2, 1.2 * s), H - shaft);
  ctx.fillStyle = paint(c, "#f4f4f4");
  for (let i = 1; i < 4; i += 2) ctx.fillRect(x - Math.max(0.6, 0.6 * s), y - H + ((H - shaft) * i) / 4, Math.max(1.2, 1.2 * s), (H - shaft) / 4);
  label(c, it, { x, y, g: y, w: 0, z: c.f / s, d: 0 }, x, y - H);
}
/** Gittermast mit rotem Licht */
function mast(c: Ctx, it: PlacedItem, x: number, y: number, s: number) {
  const { ctx } = c;
  const H = it.h * s, b = 3 * s;
  ctx.strokeStyle = paint(c, "#9aa1ab"); ctx.lineWidth = Math.max(1, 0.25 * s);
  ctx.beginPath(); ctx.moveTo(x - b, y); ctx.lineTo(x, y - H); ctx.lineTo(x + b, y);
  for (let i = 1; i < 6; i++) { const t = i / 6, w = b * (1 - t); ctx.moveTo(x - w, y - H * t); ctx.lineTo(x + w * 0.8, y - H * (t + 0.1)); }
  ctx.stroke();
  ctx.fillStyle = "#ff3b3b"; ctx.beginPath(); ctx.arc(x, y - H, Math.max(1.2, 0.5 * s), 0, Math.PI * 2); ctx.fill();
}

/** Baum (Laub- oder Nadelbaum) */
export function tree(c: Ctx, x: number, y: number, s: number, hM: number, conifer: boolean, seed: number) {
  const { ctx } = c;
  const h = hM * s, w = hM * 0.36 * s;
  if (h < 2) return;
  ctx.fillStyle = paint(c, "#4a3426");
  ctx.fillRect(x - w * 0.08, y - h * 0.28, w * 0.16, h * 0.28);
  ctx.fillStyle = paint(c, conifer ? "#1f5a3a" : seed < 0.5 ? "#2f6b3c" : "#3d7a3a");
  ctx.beginPath();
  if (conifer) { ctx.moveTo(x, y - h); ctx.lineTo(x + w / 2, y - h * 0.2); ctx.lineTo(x - w / 2, y - h * 0.2); }
  else ctx.ellipse(x, y - h * 0.62, w * 0.62, h * 0.4, 0, 0, Math.PI * 2);
  ctx.closePath(); ctx.fill();
}

/**
 * Bewuchs passend zur Flaeche (eine Seite, je Segment deterministisch): Wald dicht, Park locker, Friedhof Grabsteine,
 * Obstwiese/Weinberg in Reihen, Gebuesch, Schilf; Wasser/Felder/Gewerbe frei.
 */
export function coverObjects(c: Ctx, cls: CoverClass, side: -1 | 1, a: RowPt, k: number) {
  const s = c.f / a.z;
  const at = (off: number) => a.x + side * off * s;
  const r = (i: number) => hash(k * 13 + i * 101 + (side > 0 ? 7 : 0));
  switch (cls) {
    case "forest":
      if (r(1) < 0.85) tree(c, at(c.road + 2 + r(2) * 8), a.g, s, 9 + r(3) * 6, r(4) < 0.6, r(5));
      if (r(6) < 0.85) tree(c, at(c.road + 14 + r(7) * 20), a.g, s, 10 + r(8) * 6, r(9) < 0.6, r(10));
      return;
    case "park": case "residential": case "sports":
      if (r(1) < (cls === "park" ? 0.38 : cls === "residential" ? 0.12 : 0.04)) tree(c, at(c.road + 3 + r(2) * 18), a.g, s, 7 + r(3) * 6, r(4) < 0.15, r(5));
      return;
    case "orchard":
      if (k % 2 === 0) for (const off of [8, 15]) tree(c, at(c.road + off), a.g, s, 4.5, false, 0.7);
      return;
    case "meadow": case "farmland":
      if (r(1) < 0.04) tree(c, at(c.road + 6 + r(2) * 30), a.g, s, 8 + r(3) * 5, false, r(4));
      return;
    case "cemetery": {
      const { ctx } = c;
      if (s < 1) return;
      ctx.fillStyle = paint(c, "#9aa0a6");
      for (const off of [3, 6, 9]) if (r(off) < 0.7) ctx.fillRect(at(c.road + off) - 0.35 * s, a.g - 0.9 * s, 0.7 * s, 0.9 * s);
      if (r(20) < 0.12) tree(c, at(c.road + 12), a.g, s, 8, true, 0.3);
      return;
    }
    case "vineyard": {
      const { ctx } = c;
      if (s < 0.6) return;
      ctx.fillStyle = paint(c, "#3f6e2c");
      for (const off of [4, 7, 10, 13]) ctx.fillRect(at(c.road + off) - 0.25 * s, a.g - 1.4 * s, 0.5 * s, 1.4 * s);
      return;
    }
    case "scrub": case "wetland": {
      const { ctx } = c;
      if (r(1) > 0.55 || s < 0.6) return;
      ctx.fillStyle = paint(c, cls === "scrub" ? "#3f6b34" : "#5d8f5a");
      ctx.beginPath(); ctx.ellipse(at(c.road + 3 + r(2) * 10), a.g - 0.6 * s, 1.4 * s, 0.8 * s, 0, 0, Math.PI * 2); ctx.fill();
      return;
    }
    default: return;
  }
}

export type { Ctx as SurroundCtx };
