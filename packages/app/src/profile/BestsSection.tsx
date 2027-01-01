import { useMemo, useState } from "react";
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  bestEffortTrend, COMPARE_DAYS, bestEffortsAllTime, bestEffortsAsOf, bestEffortsLastDays, effortWindows, ftpFrom20Min, relChange,
  type BestEffort, type BestTable, type RideRecord,
} from "@rideapp/core";
import { Segmented } from "../components/ui";
import { ChartTip, axisProps, gridProps } from "../components/chartTheme";
import { fmtNum, windowLabel } from "../theme";
import { FatigueTable } from "../diary/HeartSection";

type Win = "30" | "90" | "180";
const WINS: { id: Win; label: string }[] = [{ id: "30", label: "30 Tage" }, { id: "90", label: "90 Tage" }, { id: "180", label: "180 Tage" }];
const TREND_WINDOWS = [60, 300, 1200, 3600] as const;
const DAY = 86_400_000;

const isoDate = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const deDate = (t: number) => new Date(t).toLocaleDateString("de-DE");
const shortDate = (t: number) => new Date(t).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit" });

interface Props { rides: RideRecord[]; ftp: number; onOpenRide: (id: string) => void; onAdoptFtp: (watts: number) => void }

export function BestsSection({ rides, ftp, onOpenRide, onAdoptFtp }: Props) {
  const [win, setWin] = useState<Win>("90");
  const [compareAt, setCompareAt] = useState(() => isoDate(Date.now() - 90 * DAY));
  const [trendWin, setTrendWin] = useState<number>(1200);
  const now = useMemo(() => Date.now(), [rides]); // eslint-disable-line react-hooks/exhaustive-deps
  const cmpTime = new Date(`${compareAt}T23:59:59`).getTime();
  const days = Number(win);

  const t = useMemo(() => ({
    d30: bestEffortsLastDays(rides, 30, now),
    d90: bestEffortsLastDays(rides, 90, now),
    d180: bestEffortsLastDays(rides, 180, now),
    all: bestEffortsAllTime(rides),
  }), [rides, now]);
  const sel: BestTable = win === "30" ? t.d30 : win === "90" ? t.d90 : t.d180;
  const then = useMemo(() => (Number.isFinite(cmpTime) ? bestEffortsAsOf(rides, cmpTime) : {}), [rides, cmpTime]) as BestTable;

  const windows = useMemo(() => effortWindows(rides), [rides]);
  const curve = windows.map((w) => ({
    label: windowLabel(w),
    now: sel[w]?.watts, then: then[w]?.watts, all: t.all[w]?.watts,
  })).filter((r) => r.now !== undefined || r.then !== undefined || r.all !== undefined);

  const trend = useMemo(() => bestEffortTrend(rides, trendWin, { end: now, weeks: 52, lookbackDays: days }), [rides, trendWin, now, days]);
  const trendData = trend.map((p) => ({ label: new Date(p.at).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit" }), watts: p.watts ?? undefined }));
  const firstWithData = trend.find((p) => p.watts !== null);
  const lastTrend = trend[trend.length - 1];
  const trendDelta = relChange(lastTrend?.watts, firstWithData?.watts);

  const best20 = sel[1200]?.watts;
  const estFtp = best20 ? ftpFrom20Min(best20) : null;

  if (rides.length === 0) {
    return <section className="panel"><h3>Bestleistungen</h3><p className="muted">Noch keine Fahrten. Fahre eine Runde oder lade Demo-Daten.</p></section>;
  }

  // als Funktion, nicht als Komponente: sonst entsteht je Render ein neuer Typ und alle Zellen werden neu eingehaengt (Fokus/Klick gehen verloren)
  const cell = (b: BestEffort | null | undefined, hl?: boolean) =>
    b ? (
      <td className={`num best-cell ${hl ? "hl" : ""}`}>
        <button onClick={() => onOpenRide(b.rideId)} title={`Fahrt vom ${deDate(b.startedAt)} öffnen`} aria-label={`${Math.round(b.watts)} W vom ${deDate(b.startedAt)} – Fahrt öffnen`}>
          <b>{Math.round(b.watts)}</b><span>{fmtNum(b.wkg, 2)} W/kg</span><small className="bc-date">{shortDate(b.startedAt)} ↗</small>
        </button>
      </td>
    ) : <td className={`num muted ${hl ? "hl" : ""}`}>–</td>;

  return (
    <section className="panel bests">
      <div className="toolbar">
        <h3>Bestleistungen</h3>
        <Segmented label="Zeitfenster" value={win} options={WINS} onChange={setWin} />
        <label className="inline-field">Vergleich mit Stand am
          <input type="date" value={compareAt} max={isoDate(now)} onChange={(e) => e.target.value && setCompareAt(e.target.value)} />
        </label>
      </div>
      <p className="muted small">
        Stand am {deDate(cmpTime)} = beste Werte der {COMPARE_DAYS} Tage bis zu diesem Datum – unabhängig vom gewählten Zeitfenster. Die Veränderung vergleicht die gewählten {days} Tage damit. Werte in W, darunter W/kg mit dem damaligen Gewicht und das Datum der Fahrt – ein Klick öffnet sie. Gezählt werden Indoor-Fahrten (gemessen am Trainer) und Outdoor-Fahrten mit einem Rad, für das in der Garage ein Leistungsmesser eingeschaltet ist. Nach Fahrten ab 2 Stunden kommen 120 min und weitere 30-min-Schritte dazu.
      </p>

      <div className="table-wrap">
        <table className="bests-table">
          <thead>
            <tr>
              <th>Dauer</th>
              <th className={`num ${win === "30" ? "hl" : ""}`}>30 Tage</th>
              <th className={`num ${win === "90" ? "hl" : ""}`}>90 Tage</th>
              <th className={`num ${win === "180" ? "hl" : ""}`}>180 Tage</th>
              <th className="num">Allzeit</th>
              <th className="num cmp">Stand {deDate(cmpTime)}</th>
              <th className="num">Veränderung</th>
            </tr>
          </thead>
          <tbody>
            {windows.map((w) => {
              const d = relChange(sel[w]?.watts, then[w]?.watts);
              return (
                <tr key={w}>
                  <td>{windowLabel(w)}</td>
                  {cell(t.d30[w], win === "30")}
                  {cell(t.d90[w], win === "90")}
                  {cell(t.d180[w], win === "180")}
                  {cell(t.all[w])}
                  {cell(then[w])}
                  <td className={`num delta ${d === null ? "" : d >= 0 ? "up" : "down"}`}>
                    {d === null ? "–" : `${d >= 0 ? "▲ +" : "▼ "}${fmtNum(d * 100, 1)} %`}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {estFtp && (
        <div className="ftp-hint">
          <span>FTP-Schätzung aus dem 20-min-Bestwert der letzten {days} Tage: <b>{estFtp} W</b> (95 % von {Math.round(best20!)} W) · eingetragen: {ftp} W</span>
          {Math.abs(estFtp - ftp) >= 3 && <button className="btn" onClick={() => onAdoptFtp(estFtp)}>{estFtp} W als FTP übernehmen</button>}
        </div>
      )}

      <FatigueTable rides={rides} now={now} days={days} onOpenRide={onOpenRide} />

      <div className="two-col">
        <div>
          <h3>Leistungskurve</h3>
          <div className="chart-box" style={{ height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={curve} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="label" {...axisProps} />
                <YAxis {...axisProps} unit=" W" width={60} />
                <Tooltip content={<ChartTip fmt={(v) => `${Math.round(v)} W`} />} cursor={{ stroke: "#8d99b3" }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line dataKey="all" name="Allzeit" stroke="#8d99b3" strokeDasharray="5 4" strokeWidth={2} dot={false} connectNulls />
                <Line dataKey="then" name={`Stand ${deDate(cmpTime)}`} stroke="#ff8519" strokeWidth={2} dot={{ r: 3 }} connectNulls />
                <Line dataKey="now" name={`Letzte ${days} Tage`} stroke="#3da5ff" strokeWidth={2} dot={{ r: 4 }} activeDot={{ r: 6 }} connectNulls />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div>
          <div className="toolbar">
            <h3>Entwicklung über 12 Monate</h3>
            <Segmented label="Dauer für den Trend" value={String(trendWin)} options={TREND_WINDOWS.map((w) => ({ id: String(w), label: windowLabel(w) }))} onChange={(v) => setTrendWin(Number(v))} />
          </div>
          <div className="chart-box" style={{ height: 230 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trendData} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="label" {...axisProps} interval={8} />
                <YAxis {...axisProps} unit=" W" width={60} domain={["auto", "auto"]} />
                <Tooltip content={<ChartTip fmt={(v) => `${Math.round(v)} W`} />} cursor={{ stroke: "#8d99b3" }} />
                {trendWin === 1200 && <ReferenceLine y={ftp / 0.95} stroke="#8d99b3" strokeDasharray="4 4" label={{ value: `entspricht FTP ${ftp} W`, fill: "#8d99b3", fontSize: 11, position: "insideBottomRight" }} />}
                <Line dataKey="watts" name={`Bestwert ${windowLabel(trendWin)} (rollierend ${days} T)`} stroke="#3da5ff" strokeWidth={2} dot={false} connectNulls={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p className="muted small">
            Jeder Punkt: bester {windowLabel(trendWin)}-Wert der {days} Tage vor dem Stichtag.
            {trendDelta !== null && ` Seit ${deDate(firstWithData!.at)}: ${trendDelta >= 0 ? "+" : ""}${fmtNum(trendDelta * 100, 1)} %.`}
          </p>
        </div>
      </div>
    </section>
  );
}
