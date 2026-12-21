import { useEffect, useRef } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { fmtTime } from "../theme";

export interface SeriesDef { label: string; color: string; values: (number | null)[]; width?: number; dash?: number[] }
export interface Band { from: number; to: number; color: string }

interface Props {
  /** Sekunden seit Start */
  x: number[];
  series: SeriesDef[];
  height?: number;
  unit: string;
  /** gleicher Key = synchronisierter Cursor zwischen Charts */
  syncKey?: string;
  /** horizontale Hintergrundbaender (z.B. Leistungszonen) */
  bands?: Band[];
  yMin?: number;
  yMax?: number;
  ariaLabel: string;
  /** Beschriftung der x-Achse (Standard: Zeit mm:ss) */
  xFormat?: (v: number) => string;
  xName?: string;
}

/** Zeitreihen-Chart mit uPlot: eine y-Achse, Crosshair + Legende mit Werten unter dem Cursor. */
export function TimeSeries({ x, series, height = 180, unit, syncKey, bands, yMin, yMax, ariaLabel, xFormat = fmtTime, xName = "Zeit" }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !x.length) return;
    const opts: uPlot.Options = {
      width: el.clientWidth || 800,
      height,
      legend: { show: true, live: true },
      cursor: { sync: syncKey ? { key: syncKey } : undefined, drag: { x: true, y: false } },
      scales: { x: { time: false }, y: { range: (_u, lo, hi) => [yMin ?? Math.min(0, lo), yMax ?? hi * 1.05] } },
      axes: [
        { stroke: "#8d99b3", grid: { stroke: "#26324d", width: 1 }, ticks: { stroke: "#26324d" }, values: (_u, v) => v.map((s) => xFormat(s)) },
        { stroke: "#8d99b3", grid: { stroke: "#26324d", width: 1 }, ticks: { stroke: "#26324d" }, size: 50, values: (_u, v) => v.map((n) => `${n}`) },
      ],
      series: [
        { label: xName, value: (_u, v) => (v == null ? "–" : xFormat(v)) },
        ...series.map((s) => ({
          label: s.label, stroke: s.color, width: s.width ?? 1.5, dash: s.dash, points: { show: false },
          value: (_u: uPlot, v: number | null) => (v == null ? "–" : `${Math.round(v)} ${unit}`),
        })),
      ],
      hooks: {
        drawClear: [(u) => {
          if (!bands) return;
          const ctx = u.ctx;
          ctx.save();
          for (const b of bands) {
            const top = u.valToPos(b.to, "y", true), bottom = u.valToPos(b.from, "y", true);
            ctx.fillStyle = b.color;
            ctx.globalAlpha = 0.1;
            ctx.fillRect(u.bbox.left, Math.max(u.bbox.top, top), u.bbox.width, Math.min(u.bbox.top + u.bbox.height, bottom) - Math.max(u.bbox.top, top));
          }
          ctx.restore();
        }],
      },
    };
    let plot: uPlot | null = null;
    try {
      plot = new uPlot(opts, [x, ...series.map((s) => s.values)] as uPlot.AlignedData, el);
    } catch { return; } // z.B. ohne Canvas (Tests)
    const ro = new ResizeObserver(() => plot?.setSize({ width: el.clientWidth, height }));
    ro.observe(el);
    return () => { ro.disconnect(); plot?.destroy(); };
  }, [x, series, height, unit, syncKey, bands, yMin, yMax, xFormat, xName]);

  return <div ref={ref} className="uplot-wrap" role="img" aria-label={ariaLabel} />;
}

/** 1-Hz-Daten fuer die Anzeige glaetten (gleitender Mittelwert). 0-Werte bei HF/Kadenz -> null. */
export function smoothForChart(values: ArrayLike<number>, window: number, zeroAsNull = false): (number | null)[] {
  const out: (number | null)[] = new Array(values.length);
  let sum = 0, cnt = 0;
  const q: number[] = [];
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    const ok = !(zeroAsNull && v <= 0);
    q.push(ok ? v : NaN);
    if (ok) { sum += v; cnt++; }
    if (q.length > window) { const old = q.shift()!; if (!Number.isNaN(old)) { sum -= old; cnt--; } }
    out[i] = ok && cnt ? sum / cnt : null;
  }
  return out;
}
