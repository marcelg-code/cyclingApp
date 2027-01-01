import { useEffect, useMemo, useState } from "react";
import { blockValues, compareBlocks, compareTotals, compareVerdict, powerZone, type CompareBlock, type RideRecord, type UserProfile } from "@rideapp/core";
import { getStreams, workoutById, type UnpackedStreams } from "../db";
import { TimeSeries, smoothForChart } from "../components/TimeSeries";
import { InfoLink } from "../knowledge/InfoLink";
import { SERIES_COLORS, ZONE_COLORS, fmtDate, fmtDur, fmtHours, fmtNum, fmtTime } from "../theme";

interface Props { rides: RideRecord[]; profile: UserProfile; onBack: () => void; onOpen: (id: string) => void }

type Row = { label: string; get: (r: RideRecord) => number | null; fmt: (v: number) => string };
/** Rahmen der Fahrt – zum Einordnen, nicht zum Werten */
const ROWS: Row[] = [
  { label: "Dauer", get: (r) => r.summary.durationSec, fmt: fmtHours },
  { label: "FTP an dem Tag", get: (r) => r.snapshot.ftp, fmt: (v) => `${v} W` },
  { label: "Eingestellte Intensität", get: (r) => r.execution && !r.execution.estimated ? r.execution.intensity : null, fmt: (v) => `${Math.round(v)} %` },
  { label: "Normalized Power", get: (r) => r.summary.np, fmt: (v) => `${Math.round(v)} W` },
  { label: "TSS", get: (r) => r.summary.tss, fmt: (v) => fmtNum(v) },
  { label: "Ziel-Treue", get: (r) => r.compliance, fmt: (v) => `${Math.round(v * 100)} %` },
  { label: "Ø Herzfrequenz", get: (r) => r.summary.avgHr, fmt: (v) => `${Math.round(v)} bpm` },
  { label: "Max. Herzfrequenz", get: (r) => r.summary.maxHr, fmt: (v) => `${Math.round(v)} bpm` },
  { label: "Ø Trittfrequenz", get: (r) => r.summary.avgCadence, fmt: (v) => `${Math.round(v)} rpm` },
  { label: "Gefühl (1–10)", get: (r) => r.feel?.rpe ?? null, fmt: (v) => String(v) },
];
const letter = (i: number) => String.fromCharCode(65 + i);
const Key = ({ i }: { i: number }) => <span className="series-key sm" style={{ ["--series" as string]: SERIES_COLORS[i] }}>{letter(i)}</span>;
const num = (v: number | null | undefined, d = 0) => (v === null || v === undefined ? "–" : fmtNum(v, d));
/** Unterschied zur aeltesten Fahrt, ohne Wertung durch Farbe */
const Diff = ({ v, base, d = 0 }: { v: number | null | undefined; base: number | null | undefined; d?: number }) => {
  if (v === null || v === undefined || base === null || base === undefined) return null;
  const f = 10 ** d, x = Math.round(v * f) / f - Math.round(base * f) / f;
  return <small className="cmp-diff">{Math.abs(x) < 0.5 / f ? "±0" : `${x > 0 ? "+" : "−"}${fmtNum(Math.abs(x), d)}`}</small>;
};

/** Dasselbe Training, mehrere Fahrten: Fazit, Bloecke, Leistung, Puls und Trittfrequenz uebereinander. */
export function CompareView({ rides: input, profile, onBack, onOpen }: Props) {
  // A = aelteste Fahrt: Unterschiede lesen sich als Entwicklung
  const rides = useMemo(() => [...input].sort((a, b) => a.startedAt - b.startedAt), [input]);
  const [streams, setStreams] = useState<(UnpackedStreams | null)[] | null>(null);
  const key = rides.map((r) => r.id).join();
  useEffect(() => {
    let on = true;
    setStreams(null);
    void Promise.all(key.split(",").map((id) => getStreams(id))).then((s) => on && setStreams(s));
    return () => { on = false; };
  }, [key]);

  const workout = workoutById(rides[0]!.workoutId, profile.customWorkouts);
  const skipped = rides.map((r) => (r.execution?.skippedSec ?? 0) > 0);
  const data = useMemo(() => {
    if (!streams) return null;
    const len = Math.min(...streams.map((s) => s?.power.length ?? 0));
    const quarters: CompareBlock[] = Array.from({ length: 4 }, (_, i) => ({ label: `${i + 1}. Viertel`, from: Math.floor((len * i) / 4), to: Math.floor((len * (i + 1)) / 4), pct: 0 }));
    const blocks = workout ? compareBlocks(workout) : len >= 240 ? quarters : [];
    // Uebersprungene Bloecke verschieben den Ablauf – diese Fahrt liegt dann nicht mehr uebereinander
    const use = rides.map((_, i) => i).filter((i) => streams[i] && !skipped[i]);
    const rows = use.map((i) => blocks.map((b) => blockValues(streams[i]!, b)));
    return { blocks, use, rows, totals: use.length ? compareTotals(blocks, rows) : [] };
  }, [streams, workout, key]); // eslint-disable-line react-hooks/exhaustive-deps

  const charts = useMemo(() => {
    if (!streams) return null;
    const n = Math.max(1, ...streams.map((s) => s?.power.length ?? 0)), x = Array.from({ length: n }, (_, i) => i);
    const make = (k: "power" | "hr" | "cadence") => rides.flatMap((r, i) => {
      const src = streams[i]?.[k];
      if (!src || !src.some((v) => v > 0)) return [];
      const sm = smoothForChart(src, k === "power" ? 30 : 15, k !== "power");
      return [{ label: `${letter(i)} · ${fmtDate(r.startedAt)}`, color: SERIES_COLORS[i]!, values: x.map((t) => sm[t] ?? null) }];
    });
    return { x, power: make("power"), hr: make("hr"), cadence: make("cadence") };
  }, [streams, rides]);

  const t = data?.totals ?? [], usable = t.length >= 2 && t.every((v) => v.watts > 0);
  return (
    <div className="detail compare-view">
      <div className="toolbar">
        <button className="btn" onClick={onBack}>← Tagebuch</button>
        <h2>Vergleich: {workout?.name ?? rides[0]!.name}</h2>
        <span className="muted">{rides.length}× dasselbe Training</span>
      </div>

      <section className="compare-heads">
        {rides.map((r, i) => (
          <button key={r.id} className="panel compare-head" onClick={() => onOpen(r.id)} style={{ ["--series" as string]: SERIES_COLORS[i] }} title="Fahrt öffnen">
            <span className="series-key">{letter(i)}</span>
            <div><strong>{fmtDate(r.startedAt)}</strong><div className="muted small">{i === 0 ? "ältere Fahrt" : i === rides.length - 1 ? "neueste Fahrt" : "dazwischen"} · {fmtDur(r.summary.durationSec)}</div></div>
          </button>
        ))}
      </section>

      {data && (
        <section className="panel cmp-verdict" aria-label="Fazit">
          <span className="dev-sub">Fazit{usable ? ` · ${letter(data.use.at(-1)!)} gegen ${letter(data.use[0]!)}` : ""}</span>
          {usable ? <p>{compareVerdict(t[0]!, t.at(-1)!)}</p> : <p>{skipped.some(Boolean) ? "Für ein Fazit fehlen zwei Fahrten ohne übersprungene Blöcke." : "Die Fahrten haben zu wenig gemeinsame Abschnitte für ein Fazit."}</p>}
          {skipped.some(Boolean) && <p className="muted small">Fahrt {rides.map((_, i) => (skipped[i] ? letter(i) : "")).filter(Boolean).join(", ")}: Blöcke übersprungen – der Ablauf liegt nicht mehr übereinander, deshalb ohne Blockwerte.</p>}
        </section>
      )}

      {data && data.blocks.length > 0 && data.use.length > 0 && (
        <section className="panel table-wrap" aria-label="Blöcke im Vergleich">
          <h3>Block für Block <InfoLink topic="compare" label="Trainings vergleichen" /></h3>
          <table className="compare cmp-blocks">
            <thead>
              <tr><th rowSpan={2}>Abschnitt</th><th colSpan={data.use.length} className="grp">Leistung (W)</th><th colSpan={data.use.length} className="grp">Puls (bpm)</th><th colSpan={data.use.length} className="grp">Trittfrequenz (rpm)</th></tr>
              <tr>{[0, 1, 2].flatMap((g) => data.use.map((i, j) => <th key={`${g}${i}`} className={`num ${j === 0 ? "grp" : ""}`}><Key i={i} /></th>))}</tr>
            </thead>
            <tbody>
              {data.blocks.map((b, bi) => (
                <tr key={b.from}>
                  <td>{b.pct > 0 && <span className="zdot" style={{ background: ZONE_COLORS[powerZone(b.pct, 100)] }} />}{b.label} <small className="muted">{fmtTime(b.from)} · {fmtDur(b.to - b.from)}{b.pct ? ` · ${Math.round(b.pct)} % FTP` : ""}</small></td>
                  {(["watts", "hr", "cadence"] as const).flatMap((k) => data.use.map((i, j) => (
                    <td key={`${k}${i}`} className={`num ${j === 0 ? "grp" : ""}`}>{num(data.rows[j]![bi]?.[k])}{j > 0 && <Diff v={data.rows[j]![bi]?.[k]} base={data.rows[0]![bi]?.[k]} />}</td>
                  )))}
                </tr>
              ))}
              <tr className="total"><td>Mittel der gemeinsamen Abschnitte</td>
                {(["watts", "hr", "cadence"] as const).flatMap((k) => data.use.map((i, j) => <td key={`${k}${i}`} className={`num ${j === 0 ? "grp" : ""}`}>{num(t[j]?.[k])}{j > 0 && <Diff v={t[j]?.[k]} base={t[0]?.[k]} />}</td>))}</tr>
            </tbody>
          </table>
          {t.some((x) => x.ef !== null) && <p className="cmp-ef">Watt je Herzschlag: {data.use.map((i, j) => <span key={i}><Key i={i} /> <b>{num(t[j]!.ef, 2)}</b>{j > 0 && <Diff v={t[j]!.ef} base={t[0]!.ef} d={2} />}</span>)}</p>}
          <p className="muted small">Kleine Zahl = Unterschied zur ältesten Fahrt (A). Mehr Watt je Herzschlag heißt: mehr Leistung bei gleichem Aufwand.</p>
        </section>
      )}

      <section className="panel series" aria-label="Verläufe im Vergleich">
        <h3>Verläufe übereinander</h3>
        {!charts ? <p className="muted">Lade Rohdaten…</p> : (
          <>
            <h4>Leistung <span className="muted small">30 s geglättet</span></h4>
            <TimeSeries x={charts.x} series={charts.power} unit="W" syncKey="compare" height={220} ariaLabel="Leistungsverlauf der verglichenen Fahrten" />
            <h4>Herzfrequenz</h4>
            {charts.hr.length ? <TimeSeries x={charts.x} series={charts.hr} unit="bpm" syncKey="compare" height={170} yMin={60} ariaLabel="Herzfrequenz der verglichenen Fahrten" /> : <p className="muted small">Keine der Fahrten hat Pulswerte.</p>}
            <h4>Trittfrequenz</h4>
            {charts.cadence.length ? <TimeSeries x={charts.x} series={charts.cadence} unit="rpm" syncKey="compare" height={150} yMin={40} ariaLabel="Trittfrequenz der verglichenen Fahrten" /> : <p className="muted small">Keine Trittfrequenz aufgezeichnet.</p>}
          </>
        )}
      </section>

      <section className="panel table-wrap">
        <h3>Rahmen der Fahrten</h3>
        <table className="compare">
          <thead><tr><th>Kennzahl</th>{rides.map((r, i) => <th key={r.id} className="num"><Key i={i} /></th>)}</tr></thead>
          <tbody>{ROWS.map((row) => ({ row, vals: rides.map(row.get) })).filter((x) => x.vals.some((v) => v !== null)).map(({ row, vals }) => (
            <tr key={row.label}><td>{row.label}</td>{vals.map((v, i) => <td key={i} className="num">{v === null ? "–" : row.fmt(v)}</td>)}</tr>
          ))}</tbody>
        </table>
      </section>
    </div>
  );
}
