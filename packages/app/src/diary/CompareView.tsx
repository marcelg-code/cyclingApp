import { useEffect, useMemo, useState } from "react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CATEGORY_LABELS, EFFORT_WINDOWS, longEffortWindows, type RideRecord } from "@rideapp/core";
import { getStreams, type UnpackedStreams } from "../db";
import { CategoryBadge, ZoneMiniBar } from "../components/ui";
import { TimeSeries, smoothForChart } from "../components/TimeSeries";
import { ChartTip, axisProps, gridProps } from "../components/chartTheme";
import { SERIES_COLORS, ZONES, ZONE_COLORS, fmtDate, fmtHours, fmtNum, windowLabel } from "../theme";

interface Props { rides: RideRecord[]; onBack: () => void; onOpen: (id: string) => void }

type Row = { label: string; get: (r: RideRecord) => number | null; fmt: (v: number) => string; better?: "high" | "low" };
const ROWS: Row[] = [
  { label: "Dauer", get: (r) => r.summary.durationSec, fmt: fmtHours },
  { label: "Distanz", get: (r) => r.summary.distanceKm, fmt: (v) => `${fmtNum(v, 1)} km` },
  { label: "Höhenmeter", get: (r) => r.summary.elevation?.gainM ?? null, fmt: (v) => `↑ ${Math.round(v)} m` },
  { label: "Max. Steigung", get: (r) => r.summary.elevation?.maxGradePct ?? null, fmt: (v) => `${fmtNum(v, 1)} %` },
  { label: "Ø Leistung", get: (r) => r.summary.avgPower, fmt: (v) => `${Math.round(v)} W`, better: "high" },
  { label: "Normalized Power", get: (r) => r.summary.np, fmt: (v) => `${Math.round(v)} W`, better: "high" },
  { label: "Ø W/kg", get: (r) => r.summary.avgWkg, fmt: (v) => fmtNum(v, 2), better: "high" },
  { label: "Max. Leistung", get: (r) => r.summary.maxPower, fmt: (v) => `${Math.round(v)} W`, better: "high" },
  { label: "IF", get: (r) => r.summary.intensityFactor, fmt: (v) => fmtNum(v, 2) },
  { label: "TSS", get: (r) => r.summary.tss, fmt: (v) => fmtNum(v) },
  { label: "Arbeit", get: (r) => r.summary.workKj, fmt: (v) => `${fmtNum(v)} kJ`, better: "high" },
  { label: "Ø HF", get: (r) => r.summary.avgHr, fmt: (v) => `${Math.round(v)} bpm` },
  { label: "Watt pro Herzschlag", get: (r) => (r.summary.avgHr ? r.summary.avgPower / r.summary.avgHr : null), fmt: (v) => fmtNum(v, 2), better: "high" },
  { label: "Ø Trittfrequenz", get: (r) => r.summary.avgCadence, fmt: (v) => `${Math.round(v)} rpm` },
  { label: "Ziel-Treue", get: (r) => r.compliance, fmt: (v) => `${Math.round(v * 100)} %`, better: "high" },
  { label: "FTP (damals)", get: (r) => r.snapshot.ftp, fmt: (v) => `${v} W` },
  { label: "Schweißtropfen", get: (r) => r.drops, fmt: (v) => `💧 ${v}`, better: "high" },
];

export function CompareView({ rides, onBack, onOpen }: Props) {
  const [streams, setStreams] = useState<(UnpackedStreams | null)[] | null>(null);
  useEffect(() => {
    let on = true;
    void Promise.all(rides.map((r) => getStreams(r.id))).then((s) => on && setStreams(s));
    return () => { on = false; };
  }, [rides]);

  const keyOf = (i: number) => `r${i}`;
  const mm = [...EFFORT_WINDOWS, ...longEffortWindows(Math.max(0, ...rides.map((r) => r.summary.durationSec)))].map((w) => {
    const row: Record<string, string | number | undefined> = { label: windowLabel(w) };
    rides.forEach((r, i) => { row[keyOf(i)] = r.summary.bestEfforts[w] ?? undefined; });
    return row;
  }).filter((row) => rides.some((_, i) => row[keyOf(i)] !== undefined));

  const overlay = useMemo(() => {
    if (!streams) return null;
    const n = Math.max(...streams.map((s) => s?.power.length ?? 0));
    const x = Array.from({ length: n }, (_, i) => i);
    const series = rides.map((r, i) => {
      const sm = streams[i] ? smoothForChart(streams[i]!.power, 30) : [];
      return { label: `${String.fromCharCode(65 + i)} · ${fmtDate(r.startedAt)}`, color: SERIES_COLORS[i]!, values: x.map((t) => sm[t] ?? null) };
    });
    return { x, series };
  }, [streams, rides]);

  return (
    <div className="detail">
      <div className="toolbar">
        <button className="btn" onClick={onBack}>← Tagebuch</button>
        <h2>Vergleich</h2>
      </div>

      <section className="compare-heads">
        {rides.map((r, i) => (
          <button key={r.id} className="panel compare-head" onClick={() => onOpen(r.id)} style={{ ["--series" as string]: SERIES_COLORS[i] }}>
            <span className="series-key">{String.fromCharCode(65 + i)}</span>
            <div>
              <strong>{r.name}</strong>
              <div className="muted">{fmtDate(r.startedAt)}</div>
            </div>
            <CategoryBadge category={r.category} title={r.categoryReason} />
          </button>
        ))}
      </section>

      <section className="panel table-wrap">
        <table className="compare">
          <thead>
            <tr><th>Kennzahl</th>{rides.map((r, i) => <th key={r.id} className="num"><span className="series-key sm" style={{ ["--series" as string]: SERIES_COLORS[i] }}>{String.fromCharCode(65 + i)}</span></th>)}</tr>
          </thead>
          <tbody>
            <tr><td>Kategorie</td>{rides.map((r) => <td key={r.id} className="num">{CATEGORY_LABELS[r.category]}</td>)}</tr>
            {ROWS.map((row) => {
              const vals = rides.map(row.get);
              const nums = vals.filter((v): v is number => v !== null);
              const best = row.better === "high" ? Math.max(...nums) : row.better === "low" ? Math.min(...nums) : null;
              return (
                <tr key={row.label}>
                  <td>{row.label}</td>
                  {vals.map((v, i) => <td key={i} className={`num ${best !== null && v === best && nums.length > 1 ? "best" : ""}`}>{v === null ? "–" : row.fmt(v)}</td>)}
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="muted small">Fett = bester Wert der Auswahl.</p>
      </section>

      <div className="two-col">
        <section className="panel">
          <h3>Bestwerte (Mean-Max)</h3>
          <div className="chart-box" style={{ height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={mm} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="label" {...axisProps} />
                <YAxis {...axisProps} unit=" W" width={60} />
                <Tooltip content={<ChartTip fmt={(v) => `${Math.round(v)} W`} />} cursor={{ stroke: "#8d99b3" }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {rides.map((r, i) => (
                  <Line key={r.id} dataKey={keyOf(i)} name={`${String.fromCharCode(65 + i)} · ${fmtDate(r.startedAt)}`} stroke={SERIES_COLORS[i]} strokeWidth={2} dot={{ r: 4 }} activeDot={{ r: 6 }} connectNulls />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
        <section className="panel">
          <h3>Zonenverteilung</h3>
          <div className="compare-zones">
            {rides.map((r, i) => (
              <div key={r.id} className="cz-row">
                <span className="series-key sm" style={{ ["--series" as string]: SERIES_COLORS[i] }}>{String.fromCharCode(65 + i)}</span>
                <ZoneMiniBar seconds={r.summary.powerZoneSec} height={18} />
              </div>
            ))}
          </div>
          <table className="mini">
            <thead><tr><th />{ZONES.map((z) => <th key={z} className="num"><span className="zchip" style={{ ["--zone" as string]: ZONE_COLORS[z] }}>Z{z}</span></th>)}</tr></thead>
            <tbody>
              {rides.map((r, i) => {
                const sum = r.summary.powerZoneSec.reduce((a, b) => a + b, 0) || 1;
                return (
                  <tr key={r.id}>
                    <td><span className="series-key sm" style={{ ["--series" as string]: SERIES_COLORS[i] }}>{String.fromCharCode(65 + i)}</span></td>
                    {r.summary.powerZoneSec.map((v, zi) => <td key={zi} className="num">{Math.round((v / sum) * 100)} %</td>)}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      </div>

      <section className="panel series">
        <h3>Leistung im Zeitverlauf (30 s geglättet)</h3>
        {!overlay ? <p className="muted">Lade Rohdaten…</p> : <TimeSeries x={overlay.x} series={overlay.series} unit="W" height={240} ariaLabel="Leistungsverlauf der verglichenen Fahrten" />}
      </section>
    </div>
  );
}
