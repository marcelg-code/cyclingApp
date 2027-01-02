import { useEffect, useMemo, useState } from "react";
import { COMPARE_MAX, blockValues, compareTotals, compareVerdict, courseBlocks, powerZone, type CompareTotal, type RideCourse, type RideRecord } from "@rideapp/core";
import { getStreams, type UnpackedStreams } from "../db";
import { TimeSeries, smoothForChart } from "../components/TimeSeries";
import { Segmented } from "../components/ui";
import { InfoLink } from "../knowledge/InfoLink";
import { COMPARE_COLORS, ZONE_COLORS, fmtDate, fmtDur, fmtHours, fmtNum, fmtTime } from "../theme";
import { courseOf, thumbnail, useCandidates, type Candidate } from "./compareData";

/** Farbplaetze: Stelle = Farbe. So behaelt jede Fahrt ihre Farbe, auch wenn andere ab- und wieder zugewaehlt werden. */
export type Slots = (string | null)[];
interface Props { base: RideRecord; rides: RideRecord[]; slots: Slots | null; onSlots: (s: Slots) => void; onBack: () => void; onOpen: (id: string) => void }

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
type Metric = "watts" | "hr" | "cadence";
const METRICS: { id: Metric; label: string; unit: string }[] = [{ id: "watts", label: "Leistung", unit: "W" }, { id: "hr", label: "Puls", unit: "bpm" }, { id: "cadence", label: "Trittfrequenz", unit: "rpm" }];

/** So viele Karten stehen hoechstens von selbst da */
const LIST_MAX = 9;
const shortDate = (t: number) => new Date(t).toLocaleDateString("de-DE", { day: "numeric", month: "numeric" });
const num = (v: number | null | undefined, d = 0) => (v === null || v === undefined ? "–" : fmtNum(v, d));
/** Unterschied zur aeltesten Fahrt, ohne Wertung durch Farbe */
const Diff = ({ v, base, d = 0 }: { v: number | null | undefined; base: number | null | undefined; d?: number }) => {
  if (v === null || v === undefined || base === null || base === undefined) return null;
  const f = 10 ** d, x = Math.round(v * f) / f - Math.round(base * f) / f;
  return <small className="cmp-diff">{Math.abs(x) < 0.5 / f ? "±0" : `${x > 0 ? "+" : "−"}${fmtNum(Math.abs(x), d)}`}</small>;
};
const color = (slot: number) => ({ ["--series" as string]: COMPARE_COLORS[slot] });

/** Kleines Bild des Intensitaetsverlaufs in Zonenfarben */
function CourseThumb({ course, shiftSec = 0 }: { course: RideCourse | null; shiftSec?: number }) {
  const bars = useMemo(() => (course ? thumbnail(course, 60, shiftSec) : []), [course, shiftSec]);
  return (
    <svg className="cp-thumb" viewBox="0 0 60 30" preserveAspectRatio="none" aria-hidden>
      {bars.map((v, i) => { const h = Math.max(1, Math.min(30, (v / 140) * 30)); return <rect key={i} x={i} y={30 - h} width={1.05} height={h} fill={ZONE_COLORS[powerZone(Math.round(v), 100)]} />; })}
    </svg>
  );
}

/** Eine waehlbare Fahrt: ganze Karte schaltet sie an oder aus, ↗ oeffnet sie */
function PickCard({ ride, course, match, slot, base, full, onToggle, onOpen }: { ride: RideRecord; course: RideCourse | null; match?: Candidate; slot: number; base: boolean; full: boolean; onToggle: () => void; onOpen: () => void }) {
  const on = slot >= 0, date = fmtDate(ride.startedAt), s = ride.summary;
  return (
    <li className={`cp-card ${on ? "on" : ""}`} style={on ? color(slot) : undefined}>
      <button className="cp-toggle" aria-pressed={on} disabled={!on && full} onClick={onToggle}
        aria-label={`Fahrt vom ${date}${on ? " aus dem Vergleich nehmen" : " in den Vergleich nehmen"}`} title={!on && full ? `Höchstens ${COMPARE_MAX} Fahrten gleichzeitig – erst eine abwählen` : on ? "Abwählen" : "Dazunehmen"}>
        <span className="cp-check" aria-hidden>{on ? "✓" : "+"}</span>
        <span className="cp-when"><strong>{date}</strong></span>
        <CourseThumb course={course} shiftSec={match?.shiftSec} />
        <span className="cp-name"><span>{ride.name}</span>{base && <span className="chip" title="Von dieser Fahrt aus wurde gesucht">Ausgang</span>}</span>
        <span className="cp-facts">{Math.round(s.avgPower)} W{s.avgHr ? ` · ${Math.round(s.avgHr)} bpm` : ""} · {fmtDur(s.durationSec)}{match?.kind === "similar" ? <span className="nowrap" title="Mittlere Abweichung vom Verlauf der Ausgangsfahrt in Prozentpunkten der FTP"> · ±{fmtNum(match.diff, 1)} % FTP</span> : null}</span>
      </button>
      <button className="cp-open" onClick={onOpen} aria-label={`Fahrt vom ${date} öffnen`} title="Fahrt öffnen">↗</button>
    </li>
  );
}

/** Entwicklung ueber alle gewaehlten Fahrten: je Kennzahl ein eigenes kleines Diagramm mit beschrifteten Punkten */
function Trend({ label, unit, d = 0, points }: { label: string; unit: string; d?: number; points: { v: number | null; slot: number; at: number }[] }) {
  const ok = points.filter((p): p is { v: number; slot: number; at: number } => p.v !== null);
  if (ok.length < 2) return null;
  const lo = Math.min(...ok.map((p) => p.v)), hi = Math.max(...ok.map((p) => p.v)), span = hi - lo || 1, W = 300, H = 96;
  const x = (i: number) => 24 + (i * (W - 48)) / (ok.length - 1), y = (v: number) => (hi === lo ? 52 : 74 - ((v - lo) / span) * 42);
  return (
    <figure className="cmp-trend">
      <figcaption>{label} <span className="muted">{unit}</span></figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: ${ok.map((p) => `${shortDate(p.at)} ${num(p.v, d)}`).join(", ")} ${unit}`}>
        <polyline points={ok.map((p, i) => `${x(i)},${y(p.v)}`).join(" ")} fill="none" stroke="#8d99b3" strokeWidth={2} />
        {ok.map((p, i) => <g key={i}><circle cx={x(i)} cy={y(p.v)} r={5.5} fill={COMPARE_COLORS[p.slot]} stroke="var(--panel)" strokeWidth={2} />
          <text x={x(i)} y={y(p.v) - 11} textAnchor="middle" className="v">{num(p.v, d)}</text><text x={x(i)} y={H - 4} textAnchor="middle" className="t">{shortDate(p.at)}</text></g>)}
      </svg>
    </figure>
  );
}

/**
 * Fahrten mit gleichem Intensitaetsverlauf uebereinander. Ausgehend von einer Fahrt sind alle passenden sofort gewaehlt;
 * ein Tipp auf eine Karte nimmt sie heraus oder wieder dazu, der Rest der Seite rechnet sofort mit.
 */
export function CompareView({ base, rides, slots, onSlots, onBack, onOpen }: Props) {
  const found = useCandidates(base, rides);
  const [own, setOwn] = useState<RideCourse | null>(null);
  useEffect(() => { let on = true; void courseOf(base).then((c) => on && setOwn(c)); return () => { on = false; }; }, [base]);

  const same = useMemo(() => (found ?? []).filter((c) => c.kind === "same"), [found]);
  const similar = useMemo(() => (found ?? []).filter((c) => c.kind === "similar").sort((a, b) => b.ride.startedAt - a.ride.startedAt), [found]);
  /** Ausgangsfahrt und die neuesten gleichen; Farben in zeitlicher Reihenfolge */
  const everything = useMemo(() => [base, ...same.map((c) => c.ride).sort((a, b) => b.startedAt - a.startedAt).slice(0, COMPARE_MAX - 1)].sort((a, b) => a.startedAt - b.startedAt).map((r) => r.id), [base, same]);
  const fill = (ids: string[]): Slots => Array.from({ length: COMPARE_MAX }, (_, i) => ids[i] ?? null);
  useEffect(() => { if (found && !slots) onSlots(fill(everything)); }, [found, slots]); // eslint-disable-line react-hooks/exhaustive-deps

  const cur = slots ?? fill([base.id]), full = cur.every(Boolean);
  const toggle = (id: string) => {
    const at = cur.indexOf(id);
    if (at >= 0) return onSlots(cur.map((x, i) => (i === at ? null : x)));
    const free = cur.indexOf(null);
    if (free >= 0) onSlots(cur.map((x, i) => (i === free ? id : x)));
  };
  /** nur diese Fahrten zeigen; schon gewaehlte behalten ihre Farbe */
  const only = (ids: string[]) => {
    const next: Slots = cur.map((x) => (x && ids.includes(x) ? x : null));
    for (const id of ids) if (!next.includes(id)) { const f = next.indexOf(null); if (f >= 0) next[f] = id; }
    onSlots(next);
  };

  const byId = useMemo(() => new Map((found ?? []).map((c) => [c.ride.id, c])), [found]);
  const key = cur.join();
  const chosen = useMemo(() => cur.flatMap((id, slot) => { const r = id === base.id ? base : id ? byId.get(id)?.ride : undefined; return r ? [{ r, slot, shift: byId.get(r.id)?.shiftSec ?? 0, kind: byId.get(r.id)?.kind }] : []; })
    .sort((a, b) => a.r.startedAt - b.r.startedAt), [key, byId, base]); // eslint-disable-line react-hooks/exhaustive-deps

  // Rohdaten je Fahrt einmal laden: Ab- und Zuwaehlen flackert nicht
  const [streams, setStreams] = useState<Record<string, UnpackedStreams | null>>({});
  useEffect(() => {
    let on = true;
    for (const { r } of chosen) if (!(r.id in streams)) void getStreams(r.id).then((s) => on && setStreams((m) => ({ ...m, [r.id]: s })));
    return () => { on = false; };
  }, [chosen]); // eslint-disable-line react-hooks/exhaustive-deps
  const ready = !!own && chosen.every(({ r }) => r.id in streams);

  const data = useMemo(() => {
    if (!own || !ready) return null;
    const blocks = courseBlocks(own), rows = chosen.map(({ r, shift }) => blocks.map((b) => { const s = streams[r.id]; return s ? blockValues(s, b, shift) : null; }));
    return { blocks, rows, totals: chosen.length ? compareTotals(blocks, rows) : ([] as CompareTotal[]) };
  }, [own, ready, chosen, streams]);

  const [powerUnit, setPowerUnit] = useState<"w" | "ftp">("ftp");
  const charts = useMemo(() => {
    if (!ready) return null;
    const n = Math.max(1, ...chosen.map(({ r, shift }) => (streams[r.id]?.power.length ?? 0) - shift)), x = Array.from({ length: n }, (_, i) => i);
    const make = (k: "power" | "hr" | "cadence") => chosen.flatMap(({ r, slot, shift }) => {
      const src = streams[r.id]?.[k];
      if (!src || !src.some((v) => v > 0)) return [];
      const sm = smoothForChart(src, k === "power" ? 30 : 15, k !== "power"), f = k === "power" && powerUnit === "ftp" ? 100 / r.snapshot.ftp : 1;
      return [{ label: fmtDate(r.startedAt), color: COMPARE_COLORS[slot]!, values: x.map((t) => { const v = sm[t + shift]; return v === undefined || v === null ? null : v * f; }) }];
    });
    return { x, power: make("power"), hr: make("hr"), cadence: make("cadence") };
  }, [ready, chosen, streams, powerUnit]);

  const [metric, setMetric] = useState<Metric>("watts");
  const shown = chosen.length <= 3 ? METRICS : METRICS.filter((m) => m.id === metric);
  const t = data?.totals ?? [], enough = chosen.length >= 2, usable = enough && t.length >= 2 && t.every((v) => v.watts > 0);
  const Key = ({ i }: { i: number }) => <span className="cmp-key" style={color(chosen[i]!.slot)}><i />{shortDate(chosen[i]!.r.startedAt)}</span>;
  const group = [base, ...same.map((c) => c.ride)].sort((a, b) => a.startedAt - b.startedAt);
  const ends = [group[0]!.id, group.at(-1)!.id];
  // Viele gleiche Fahrten: erst die neuesten, die aelteste und alle gewaehlten; der Rest auf Wunsch
  const [all, setAll] = useState(false);
  const listed = all || group.length <= LIST_MAX + 2 ? group : group.filter((r, i) => i === 0 || i >= group.length - LIST_MAX || r.id === base.id || cur.includes(r.id));
  const card = (r: RideRecord) => <PickCard key={r.id} ride={r} course={r.id === base.id ? own : byId.get(r.id)?.course ?? null} match={byId.get(r.id)} slot={cur.indexOf(r.id)} base={r.id === base.id} full={full} onToggle={() => toggle(r.id)} onOpen={() => onOpen(r.id)} />;

  return (
    <div className="detail compare-view">
      <div className="toolbar">
        <button className="btn" onClick={onBack}>← Tagebuch</button>
        <h2>Vergleich: {base.name}</h2>
      </div>

      <section className="panel cmp-pick" aria-label="Fahrten im Vergleich">
        <header>
          <div>
            <h3>{!found ? "Suche Fahrten mit gleichem Verlauf …" : same.length ? `${group.length} Fahrten mit gleichem Intensitätsverlauf` : "Noch keine zweite Fahrt mit diesem Verlauf"} <InfoLink topic="compare" label="Gleiche Trainings vergleichen" /></h3>
            {found && <p className="muted small">{same.length ? `Antippen nimmt eine Fahrt heraus oder wieder dazu · ${chosen.length} gewählt${group.length > COMPARE_MAX ? ` (höchstens ${COMPARE_MAX})` : ""}` : similar.length ? "Unten stehen Fahrten mit ähnlichem Verlauf – du kannst sie dazunehmen." : "Fährst du dieses Training noch einmal, erscheint es hier von selbst."}</p>}
          </div>
          {same.length >= 2 && <div className="row-btns">
            <button className="btn sm" onClick={() => only(everything)}>{group.length > COMPARE_MAX ? `Neueste ${COMPARE_MAX}` : "Alle"}</button>
            <button className="btn sm" onClick={() => only(ends)}>Nur erste und letzte</button>
          </div>}
        </header>
        <ul className="cp-list">{listed.map(card)}</ul>
        {listed.length < group.length && <button className="btn sm cp-more" onClick={() => setAll(true)}>{group.length - listed.length} weitere zeigen</button>}
        {similar.length > 0 && (
          <details className="cp-similar" open={!same.length}>
            <summary>{similar.length} {similar.length === 1 ? "Fahrt" : "Fahrten"} mit ähnlichem Verlauf <span className="muted small">– nicht von selbst dabei, Abschnitte können leicht abweichen</span></summary>
            <ul className="cp-list">{similar.map((c) => card(c.ride))}</ul>
          </details>
        )}
      </section>

      {found && !enough && <section className="panel empty"><p>{same.length ? "Wähle oben mindestens zwei Fahrten." : similar.length ? "Nimm oben eine ähnliche Fahrt dazu, dann erscheint der Vergleich." : "Zum Vergleichen braucht es eine zweite Fahrt mit demselben Verlauf."}</p></section>}

      {enough && data && (
        <section className="panel cmp-verdict" aria-label="Fazit">
          <span className="dev-sub">Fazit{usable ? ` · ${fmtDate(chosen.at(-1)!.r.startedAt)} gegen ${fmtDate(chosen[0]!.r.startedAt)}` : ""}</span>
          <p>{usable ? compareVerdict(t[0]!, t.at(-1)!) : "Die Fahrten haben zu wenig gemeinsame Abschnitte für ein Fazit."}</p>
          {usable && t.length >= 3 && (
            <div className="cmp-trends">
              <Trend label="Leistung" unit="W" points={t.map((v, i) => ({ v: v.watts, slot: chosen[i]!.slot, at: chosen[i]!.r.startedAt }))} />
              <Trend label="Puls" unit="bpm" points={t.map((v, i) => ({ v: v.hr, slot: chosen[i]!.slot, at: chosen[i]!.r.startedAt }))} />
              <Trend label="Watt je Herzschlag" unit="W/bpm" d={2} points={t.map((v, i) => ({ v: v.ef, slot: chosen[i]!.slot, at: chosen[i]!.r.startedAt }))} />
            </div>
          )}
        </section>
      )}

      {enough && data && data.blocks.length > 0 && (
        <section className="panel table-wrap" aria-label="Blöcke im Vergleich">
          <div className="cmp-h"><h3>Block für Block</h3>{chosen.length > 3 && <Segmented label="Kennzahl" value={metric} options={METRICS} onChange={setMetric} />}</div>
          <table className="compare cmp-blocks">
            <thead>
              <tr><th rowSpan={2}>Abschnitt</th>{shown.map((m) => <th key={m.id} colSpan={chosen.length} className="grp">{m.label} ({m.unit})</th>)}</tr>
              <tr>{shown.flatMap((m) => chosen.map((_, j) => <th key={`${m.id}${j}`} className={`num ${j === 0 ? "grp" : ""}`}><Key i={j} /></th>))}</tr>
            </thead>
            <tbody>
              {data.blocks.map((b, bi) => (
                <tr key={b.from}>
                  <td>{b.pct > 0 && <span className="zdot" style={{ background: ZONE_COLORS[powerZone(Math.round(b.pct), 100)] }} />}{b.label} <small className="muted">{fmtTime(b.from)} · {fmtDur(b.to - b.from)}{b.pct ? ` · ${Math.round(b.pct)} % FTP` : ""}</small></td>
                  {shown.flatMap((m) => chosen.map((_, j) => <td key={`${m.id}${j}`} className={`num ${j === 0 ? "grp" : ""}`}>{num(data.rows[j]![bi]?.[m.id])}{j > 0 && <Diff v={data.rows[j]![bi]?.[m.id]} base={data.rows[0]![bi]?.[m.id]} />}</td>))}
                </tr>
              ))}
              <tr className="total"><td>Mittel der gemeinsamen Abschnitte</td>
                {shown.flatMap((m) => chosen.map((_, j) => <td key={`${m.id}${j}`} className={`num ${j === 0 ? "grp" : ""}`}>{num(t[j]?.[m.id])}{j > 0 && <Diff v={t[j]?.[m.id]} base={t[0]?.[m.id]} />}</td>))}</tr>
            </tbody>
          </table>
          {t.length === 2 && t.some((x) => x.ef !== null) && <p className="cmp-ef">Watt je Herzschlag: {t.map((v, i) => <span key={i}><Key i={i} /> <b>{num(v.ef, 2)}</b>{i > 0 && <Diff v={v.ef} base={t[0]!.ef} d={2} />}</span>)}</p>}
          <p className="muted small">Kleine Zahl = Unterschied zur ältesten gewählten Fahrt. Mehr Watt je Herzschlag heißt: mehr Leistung bei gleichem Aufwand.</p>
        </section>
      )}

      {enough && (
        <section className="panel series" aria-label="Verläufe im Vergleich">
          <div className="cmp-h"><h3>Verläufe übereinander</h3><Segmented label="Einheit der Leistung" value={powerUnit} options={[{ id: "ftp", label: "% FTP" }, { id: "w", label: "Watt" }]} onChange={setPowerUnit} /></div>
          {!charts ? <p className="muted">Lade Rohdaten…</p> : (
            <>
              <h4>Leistung <span className="muted small">30 s geglättet</span></h4>
              <TimeSeries x={charts.x} series={charts.power} unit={powerUnit === "ftp" ? "% FTP" : "W"} syncKey="compare" height={220} ariaLabel="Leistungsverlauf der verglichenen Fahrten" />
              <h4>Herzfrequenz</h4>
              {charts.hr.length ? <TimeSeries x={charts.x} series={charts.hr} unit="bpm" syncKey="compare" height={170} yMin={60} ariaLabel="Herzfrequenz der verglichenen Fahrten" /> : <p className="muted small">Keine der Fahrten hat Pulswerte.</p>}
              <h4>Trittfrequenz</h4>
              {charts.cadence.length ? <TimeSeries x={charts.x} series={charts.cadence} unit="rpm" syncKey="compare" height={150} yMin={40} ariaLabel="Trittfrequenz der verglichenen Fahrten" /> : <p className="muted small">Keine Trittfrequenz aufgezeichnet.</p>}
            </>
          )}
        </section>
      )}

      {enough && (
        <section className="panel table-wrap">
          <h3>Rahmen der Fahrten</h3>
          <table className="compare">
            <thead><tr><th>Kennzahl</th>{chosen.map(({ r }, i) => <th key={r.id} className="num"><Key i={i} /></th>)}</tr></thead>
            <tbody>{ROWS.map((row) => ({ row, vals: chosen.map(({ r }) => row.get(r)) })).filter((x) => x.vals.some((v) => v !== null)).map(({ row, vals }) => (
              <tr key={row.label}><td>{row.label}</td>{vals.map((v, i) => <td key={i} className="num">{v === null ? "–" : row.fmt(v)}</td>)}</tr>
            ))}</tbody>
          </table>
        </section>
      )}
    </div>
  );
}
