import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  CATEGORY_LABELS, effortWindows, RIDE_CATEGORIES, aggregateRides, allTimeByYear, inMountains, mountain, allTimeRange, bestEffortsAllTime, bestEffortsInRange, funUnit, inFunUnit, periodRange, shiftPeriod,
  type Period, type PeriodRange, type RideRecord, type UserProfile,
} from "@rideapp/core";
import { CategoryBadge, Kpi, Segmented, ZoneDistribution, ZoneMiniBar } from "../components/ui";
import { EfficiencyChart } from "./EfficiencyChart";
import { FitnessChart } from "./FitnessChart";
import { ChartTip, axisProps, gridProps } from "../components/chartTheme";
import { CATEGORY_COLORS, ZONES, ZONE_COLORS, ZONE_NAMES, fmtDateTime, fmtHours, fmtNum, fmtTimes, windowLabel } from "../theme";

const PERIODS: { id: Period; label: string }[] = [{ id: "week", label: "Woche" }, { id: "month", label: "Monat" }, { id: "year", label: "Jahr" }, { id: "all", label: "Gesamt" }];

function isoWeek(d: Date): number {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((+t - +y0) / 86_400_000 + 1) / 7);
}

export function periodLabel(r: PeriodRange): string {
  if (r.period === "all") return `Gesamt · seit ${r.start.toLocaleDateString("de-DE", { month: "long", year: "numeric" })}`;
  if (r.period === "year") return String(r.start.getFullYear());
  if (r.period === "month") return r.start.toLocaleDateString("de-DE", { month: "long", year: "numeric" });
  const last = new Date(r.end.getFullYear(), r.end.getMonth(), r.end.getDate() - 1);
  return `KW ${isoWeek(r.start)} · ${r.start.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })}–${last.toLocaleDateString("de-DE")}`;
}

function bucketLabel(d: Date, p: Period, byYear = false): string {
  if (p === "all") return byYear ? String(d.getFullYear()) : d.toLocaleDateString("de-DE", { month: "short", year: "2-digit" });
  if (p === "year") return d.toLocaleDateString("de-DE", { month: "short" });
  if (p === "week") return d.toLocaleDateString("de-DE", { weekday: "short", day: "2-digit" });
  return String(d.getDate());
}

function deltaText(now: number, prev: number, suffix: string): string | undefined {
  if (!prev) return undefined;
  const p = Math.round(((now - prev) / prev) * 100);
  return `${p >= 0 ? "+" : ""}${p} % ${suffix}`;
}

interface Props { rides: RideRecord[]; profile: UserProfile; onOpenRide: (id: string) => void }

export function PeriodScreen({ rides, profile, onOpenRide }: Props) {
  const [period, setPeriod] = useState<Period>("month");
  const [anchor, setAnchor] = useState(() => new Date());
  const range = useMemo(() => (period === "all" ? allTimeRange(rides) : periodRange(period, anchor)), [period, anchor, rides]);
  const byYear = period === "all" && allTimeByYear(range);
  const agg = useMemo(() => aggregateRides(rides, range), [rides, range.start.getTime(), period]); // eslint-disable-line react-hooks/exhaustive-deps
  // Gesamt hat keinen Vorzeitraum → leerer Vergleich (keine Prozentangaben)
  // Vergleich fair: laeuft der Zeitraum noch, nur bis zum gleichen Zeitpunkt im Vorzeitraum (22 Tage Dezember vs. 22 Tage November)
  const nowMs = Date.now();
  const running = period !== "all" && range.start.getTime() <= nowMs && nowMs < range.end.getTime();
  const prev = useMemo(() => {
    if (period === "all") return aggregateRides(rides, { start: new Date(0), end: new Date(0), period: "week" });
    const p = shiftPeriod(range, -1);
    return aggregateRides(rides, running ? { ...p, end: new Date(p.start.getTime() + (nowMs - range.start.getTime())) } : p);
  }, [rides, range.start.getTime(), period, running]); // eslint-disable-line react-hooks/exhaustive-deps
  const allBest = useMemo(() => bestEffortsAllTime(rides), [rides]);
  const rangeBest = useMemo(() => bestEffortsInRange(rides, range.start.getTime(), range.end.getTime()), [rides, range.start.getTime(), range.end.getTime()]); // eslint-disable-line react-hooks/exhaustive-deps
  const dLabel = (t: number) => new Date(t).toLocaleDateString("de-DE");
  // ausfuehrlich nur im Hauptwert, in den Kacheln kurz (Erklaerung steht im Tooltip)
  const delta = (a: number, b: number) => deltaText(a, b, running ? "zum Vorzeitraum (gleicher Stand)" : "zum Vorzeitraum");
  const shortDelta = (a: number, b: number) => deltaText(a, b, "zum Vorzeitraum");
  const u1 = funUnit(profile.funUnit ?? "brezn"), u2 = funUnit(profile.funUnit2 ?? "phone");
  const mtn = mountain(profile.mountain);
  const weeks = (range.end.getTime() - range.start.getTime()) / (7 * 86_400_000);

  const chartData = agg.buckets.map((b) => {
    const row: Record<string, number | string> = { label: bucketLabel(b.start, period, byYear) };
    ZONES.forEach((z, i) => { row[`z${z}`] = Math.round((b.powerZoneSec[i]! / 3600) * 100) / 100; });
    row.total = b.durationSec / 3600;
    return row;
  });
  const inRange = rides.filter((r) => r.startedAt >= range.start.getTime() && r.startedAt < range.end.getTime());
  const catTotal = Math.max(1, ...RIDE_CATEGORIES.map((c) => agg.categories[c]?.durationSec ?? 0));

  return (
    <div className="period">
      <div className="toolbar">
        <h2>Auswertung</h2>
        <Segmented label="Zeitraum" value={period} options={PERIODS} onChange={setPeriod} />
        {period === "all" ? <div className="pager"><strong className="period-label">{periodLabel(range)}</strong></div> : (
          <div className="pager">
            <button className="btn" onClick={() => setAnchor(shiftPeriod(range, -1).start)} aria-label="Vorheriger Zeitraum">‹</button>
            <strong className="period-label">{periodLabel(range)}</strong>
            <button className="btn" onClick={() => setAnchor(shiftPeriod(range, 1).start)} aria-label="Nächster Zeitraum">›</button>
            <button className="btn" onClick={() => setAnchor(new Date())}>Heute</button>
          </div>
        )}
      </div>

      <section className="hero panel">
        <div className="hero-main">
          <div className="hero-label">Trainingszeit</div>
          <div className="hero-value">
            {Math.floor(Math.round(agg.durationSec / 60) / 60)}<span>h</span> {String(Math.round(agg.durationSec / 60) % 60).padStart(2, "0")}<span>min</span>
          </div>
          <div className="muted">{period === "all" ? `${agg.rides} Fahrten` : delta(agg.durationSec, prev.durationSec) ?? "kein Vorzeitraum"}{period !== "week" && agg.durationSec > 0 ? ` · Ø ${fmtHours(agg.durationSec / weeks)} pro Woche` : ""}</div>
          <ZoneMiniBar seconds={agg.powerZoneSec} height={14} />
        </div>
        <div className="hero-kpis">
          <Kpi label="Fahrten" value={agg.rides} sub={shortDelta(agg.rides, prev.rides)} />
          <Kpi label="Distanz" value={fmtNum(agg.distanceKm)} unit="km" sub={shortDelta(agg.distanceKm, prev.distanceKm)} />
          <Kpi label="Höhenmeter" value={`↑ ${fmtNum(agg.gainM)}`} unit="m" sub={shortDelta(agg.gainM, prev.gainM)} />
          <Kpi label="Arbeit" value={fmtNum(agg.kwh, 2)} unit="kWh" sub={`${fmtNum(agg.workKj)} kJ`} />
          <Kpi label="Trainingsbelastung" value={fmtNum(agg.tss)} unit="TSS" sub={shortDelta(agg.tss, prev.tss)} info="tss" />
          <Kpi label={u1.plural} value={`${u1.icon} ${fmtNum(inFunUnit(u1, agg.workKj))}`} sub={u1.hint} info="fun-units" />
          <Kpi label={u2.plural} value={`${u2.icon} ${fmtNum(inFunUnit(u2, agg.workKj))}`} sub={u2.hint} />
          <Kpi label={`× ${mtn.name}`} value={`${mtn.icon} ${fmtTimes(inMountains(agg.gainM, mtn))}`} sub={`${fmtNum(mtn.heightM)} m · ${mtn.region}`} />
          <Kpi label="Schweißtropfen" value={`💧 ${fmtNum(agg.drops)}`} info="drops" />
        </div>
      </section>

      {rides.length > 0 && <FitnessChart rides={rides} />}
      <EfficiencyChart rides={rides} onOpenRide={onOpenRide} />

      <section className="panel">
        <div className="chart-head">
          <h3>Stunden pro {period === "all" ? (byYear ? "Jahr" : "Monat") : period === "year" ? "Monat" : "Tag"} nach Zone</h3>
          <div className="legend">{ZONES.map((z) => <span key={z}><span className="zchip" style={{ ["--zone" as string]: ZONE_COLORS[z] }}>Z{z}</span>{ZONE_NAMES[z]}</span>)}</div>
        </div>
        <div className="chart-box" style={{ height: 260 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap={period === "month" ? 2 : 8}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="label" {...axisProps} interval={period === "month" ? 1 : 0} />
              <YAxis {...axisProps} unit=" h" width={48} />
              <Tooltip cursor={{ fill: "#ffffff10" }} content={<ChartTip fmt={(v) => fmtHours(v * 3600)} />} />
              {ZONES.map((z, i) => (
                <Bar key={z} dataKey={`z${z}`} name={`Z${z} ${ZONE_NAMES[z]}`} stackId="zones" fill={ZONE_COLORS[z]} stroke="#141c2e" strokeWidth={1}
                  radius={i === ZONES.length - 1 ? [4, 4, 0, 0] : 0} isAnimationActive={false} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <div className="two-col">
        <section className="panel">
          <h3>Zonenverteilung</h3>
          {agg.durationSec ? <ZoneDistribution seconds={agg.powerZoneSec} /> : <p className="muted">Keine Fahrten im Zeitraum.</p>}
          {agg.hrZoneSec.some((v) => v > 0) && (<><h3 style={{ marginTop: 16 }}>Herzfrequenz-Zonen</h3><ZoneDistribution seconds={agg.hrZoneSec} kind="hr" /></>)}
        </section>
        <section className="panel">
          <h3>Trainingsarten</h3>
          {RIDE_CATEGORIES.filter((c) => agg.categories[c]).map((c) => {
            const v = agg.categories[c]!;
            return (
              <div key={c} className="cat-row">
                <CategoryBadge category={c} />
                <div className="zdist-track"><i style={{ width: `${(v.durationSec / catTotal) * 100}%`, background: CATEGORY_COLORS[c] }} /></div>
                <span className="muted">{v.rides}×</span>
                <span className="num">{fmtHours(v.durationSec)}</span>
              </div>
            );
          })}
          {!agg.rides && <p className="muted">–</p>}
          <h3 style={{ marginTop: 16 }}>Bestwerte im Zeitraum</h3>
          <table className="mini">
            <thead><tr><th>Dauer</th><th className="num">Zeitraum</th><th className="num">W/kg</th><th className="num">Allzeit</th></tr></thead>
            <tbody>
              {effortWindows(rides).filter((w) => rangeBest[w]).map((w) => {
                const b = rangeBest[w]!, v = b.watts, ab = allBest[w], a = ab?.watts ?? v;
                return (
                  <tr key={w}>
                    <td>{windowLabel(w)} {Math.round(v) >= Math.round(a) && <span className="chip pr">PR</span>}</td>
                    <td className="num"><button className="lb-ref strong" onClick={() => onOpenRide(b.rideId)} title={`Fahrt vom ${dLabel(b.startedAt)} öffnen`}>{Math.round(v)} W</button></td>
                    <td className="num">{fmtNum(v / profile.weightKg, 2)}</td>
                    <td className="num">{ab ? <button className="lb-ref" onClick={() => onOpenRide(ab.rideId)} title={`Allzeit-Bestwert vom ${dLabel(ab.startedAt)} öffnen`}>{Math.round(a)} W</button> : <span className="muted">{Math.round(a)} W</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      </div>

      <section className="panel">
        <h3>Fahrten im Zeitraum</h3>
        {inRange.length === 0 ? <p className="muted">Keine Fahrten. Unter „Tagebuch“ oder „Profil“ kannst du Demo-Daten laden.</p> : (
          <ul className="ride-list">
            {inRange.map((r) => (
              <li key={r.id}>
                <button onClick={() => onOpenRide(r.id)}>
                  <span className="nowrap">{fmtDateTime(r.startedAt)}</span>
                  <span>{r.name}</span>
                  <CategoryBadge category={r.category} />
                  <ZoneMiniBar seconds={r.summary.powerZoneSec} />
                  <span className="num">{fmtHours(r.summary.durationSec)}</span>
                  <span className="num">{Math.round(r.summary.tss)} TSS</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="muted small">Kategorien: {RIDE_CATEGORIES.map((c) => CATEGORY_LABELS[c]).join(" · ")}. Einordnung automatisch aus Leistungsdaten.</p>
    </div>
  );
}
