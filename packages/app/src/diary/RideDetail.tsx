import { useEffect, useMemo, useState } from "react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  CATEGORY_LABELS, EFFORT_WINDOWS, RIDE_CATEGORIES, bestEffortsInRange, countsForBests, longEffortWindows, detectEfforts, funUnit, garage, inFunUnit, powerZone, powerZoneRanges, sameWorkoutRides, sweatDropBreakdown,
  type RideCategory, type RideRecord, type UserProfile,
} from "@rideapp/core";
import { deleteRide, getStreams, setRideBike, setRideCategory, workoutById, type UnpackedStreams } from "../db";
import { ConfirmButton, Kpi, ZoneDistribution } from "../components/ui";
import { TimeSeries, smoothForChart, type Band } from "../components/TimeSeries";
import { ChartTip, axisProps, gridProps } from "../components/chartTheme";
import { WorkoutProfile } from "../ride/WorkoutProfile";
import { StravaStatus } from "./StravaStatus";
import { exportRideFit, exportRideTcx } from "../backup";
import { routeFromRide } from "../db";
import { autoLoadSurroundings } from "../outdoor/surroundings";
import { CommunityShare } from "../community/CommunityShare";
import { HeartSection, RideFatigue } from "./HeartSection";
import { RideFeel } from "./RideFeel";
import { RideRecap } from "./RideRecap";
import { unshareRide } from "../community/sync";
import { CATEGORY_COLORS, ZONES, ZONE_COLORS, ZONE_NAMES, fmtDateTime, fmtDur, fmtHours, fmtNum, fmtTime, windowLabel } from "../theme";
import { InfoLink } from "../knowledge/InfoLink";

interface Props { ride: RideRecord; rides: RideRecord[]; profile: UserProfile; onBack: () => void; onRideRoute?: (routeId: string) => void; /** andere Fahrt oeffnen (z. B. die mit dem Bestwert) */ onOpenRide?: (id: string) => void; /** mit anderen Fahrten desselben Trainings vergleichen */ onCompare?: (ids: string[]) => void }

/** Art der Fahrt: automatisch bestimmt, auf Wunsch von Hand geaendert. */
function RideCategoryPicker({ ride, profile }: { ride: RideRecord; profile: UserProfile }) {
  return (
    <label className="cat cat-pick" style={{ ["--cat" as string]: CATEGORY_COLORS[ride.category] }} title={ride.categoryManual ? "Von dir festgelegt – „Automatisch“ setzt es zurück" : "Automatisch bestimmt – anklicken zum Ändern"}>
      <i />
      <select aria-label="Art der Fahrt" value={ride.category} onChange={(e) => void setRideCategory(ride.id, e.target.value === "auto" ? null : (e.target.value as RideCategory), profile.customWorkouts)}>
        {RIDE_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
        {ride.categoryManual && <option value="auto">↺ Automatisch bestimmen</option>}
      </select>
    </label>
  );
}

/** Rad der Fahrt waehlen – zaehlt dann in der Garage (Kilometer, Stunden, Wartung). */
function RideBike({ ride, profile }: { ride: RideRecord; profile: UserProfile }) {
  const bikes = garage(profile), id = ride.bike?.id ?? "";
  const gone = ride.bike && !bikes.some((b) => b.id === id) ? ride.bike : null;
  return (
    <label className="chip ride-bike" title="Zählt in der Garage: Kilometer, Stunden und Wartung">
      🚲 <select aria-label="Rad dieser Fahrt" value={id} onChange={(e) => { const b = bikes.find((x) => x.id === e.target.value); if (b || !e.target.value) void setRideBike(ride.id, b ?? null); }}>
        <option value="">Kein Rad zugeordnet</option>
        {bikes.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        {gone && <option value={gone.id}>{gone.name} (nicht mehr in der Garage)</option>}
      </select>
    </label>
  );
}

export function RideDetail({ ride, rides, profile, onBack, onRideRoute, onOpenRide, onCompare }: Props) {
  const [routeErr, setRouteErr] = useState<string | null>(null);
  const [streams, setStreams] = useState<UnpackedStreams | null>(null);
  useEffect(() => { let on = true; void getStreams(ride.id).then((s) => on && setStreams(s)); return () => { on = false; }; }, [ride.id]);

  const s = ride.summary;
  const ftp = ride.snapshot.ftp;
  const workout = workoutById(ride.workoutId, profile.customWorkouts);
  const u1 = funUnit(profile.funUnit ?? "brezn"), u2 = funUnit(profile.funUnit2 ?? "phone");

  // Bestwerte bis einschliesslich dieser Fahrt (was zaehlt: countsForBests)
  const windows = useMemo(() => [...EFFORT_WINDOWS, ...longEffortWindows(s.durationSec)], [s.durationSec]);
  const countsBest = countsForBests(ride);
  const allTimeBest = useMemo(() => {
    const best: Record<number, number> = {};
    for (const r of rides) {
      if (r.startedAt > ride.startedAt) continue;
      for (const w of windows) { const v = r.summary.bestEfforts[w]; if (v != null && countsForBests(r) && v > (best[w] ?? 0)) best[w] = v; }
    }
    return best;
  }, [rides, ride.startedAt, windows]);

  // Bestwert vor dieser Fahrt – mit Herkunft (welche Fahrt, wann), damit man hinspringen kann
  const prevBest = useMemo(() => bestEffortsInRange(rides.filter((r) => r.id !== ride.id), -Infinity, ride.startedAt), [rides, ride.id, ride.startedAt]);

  const mmData = windows.filter((w) => w <= Math.max(s.durationSec, 60)).map((w) => ({
    label: windowLabel(w), ride: s.bestEfforts[w] ?? undefined, best: allTimeBest[w],
  }));

  const chart = useMemo(() => {
    if (!streams) return null;
    const x = streams.power.map((_, i) => i);
    const bands: Band[] = powerZoneRanges(ftp).map((z) => ({ from: z.from, to: z.to ?? ftp * 3, color: ZONE_COLORS[z.zone] }));
    return {
      x, bands,
      power: [
        { label: "Leistung (5 s)", color: "#3da5ff", values: smoothForChart(streams.power, 5) },
        ...(streams.target.some((t) => t !== null) ? [{ label: "Ziel", color: "#eef2fb", values: streams.target, dash: [6, 4], width: 1 }] : []),
      ],
      hr: [{ label: "Herzfrequenz", color: "#ff6b8b", values: smoothForChart(streams.hr, 5, true) }],
      cad: [{ label: "Trittfrequenz", color: "#33d17a", values: smoothForChart(streams.cadence, 5, true) }],
      hasHr: streams.hr.some((v) => v > 0),
      ele: streams.ele ? [{ label: "Höhe", color: "#a8b4cc", values: streams.ele }] : null,
      grade: streams.grade ? [{ label: "Steigung", color: "#ff8519", values: smoothForChart(streams.grade, 10) }] : null,
      intervals: detectEfforts(streams.power, ftp, { lo: 0.88, smooth: 10, minSec: 30, gap: 5 }).slice(0, 24).map((e) => {
        const hr = streams.hr.slice(e.start, e.start + e.durationSec).filter((v) => v > 0);
        const cad = streams.cadence.slice(e.start, e.start + e.durationSec).filter((v) => v > 0);
        return { ...e, hr: hr.length ? hr.reduce((a, b) => a + b, 0) / hr.length : null, cad: cad.length ? cad.reduce((a, b) => a + b, 0) / cad.length : null };
      }),
    };
  }, [streams, ftp]);

  const drops = sweatDropBreakdown(ride);
  const same = useMemo(() => sameWorkoutRides(ride, rides), [ride, rides]);
  const before = same.find((r) => r.startedAt < ride.startedAt) ?? same[0];

  return (
    <div className="detail">
      <div className="detail-head">
        <button className="btn" onClick={onBack}>← Tagebuch</button>
        <div className="dh-title">
          <h2>{ride.name}</h2>
          <div className="muted">{fmtDateTime(ride.startedAt)} · FTP {ftp} W · {fmtNum(ride.snapshot.weightKg, 1)} kg{ride.source === "demo" ? " · Demo" : ""}</div>
          <div className="dh-chips">
        <RideCategoryPicker ride={ride} profile={profile} />
        {ride.route && <span className="chip">⛰ {ride.route.name}</span>}
        {ride.source === "import" && <span className="chip" title="Aus Zwift importiert (FIT) – Werte wie von Zwift aufgezeichnet">🖥️ {ride.external?.kind === "zwift" ? "Zwift" : "Import"}</span>}
        {ride.source === "outdoor" && <span className="chip" title="Outdoor-Fahrt">🌍 Outdoor{ride.outdoor?.device ? ` · ${ride.outdoor.device}` : ""}{ride.outdoor?.powerEstimated ? " · Leistung geschätzt" : ""}</span>}
        {ride.source !== "demo" && <RideBike ride={ride} profile={profile} />}
        <span className="muted reason">{ride.categoryReason}<InfoLink topic="categories" label="Wie wird die Art einer Fahrt bestimmt?" /></span>
          </div>
        </div>
        <div className="dh-actions">
        {before && onCompare && <button className="btn" onClick={() => onCompare([before.id, ride.id])} title={`Dasselbe Training vom ${new Date(before.startedAt).toLocaleDateString("de-DE")} – Leistung, Puls und Trittfrequenz Block für Block`}>⇄ Mit {before.startedAt < ride.startedAt ? "letztem Mal" : "späterer Fahrt"} vergleichen</button>}
        <StravaStatus ride={ride} />
        <CommunityShare ride={ride} />
        {ride.source === "outdoor" && onRideRoute && (
          <button className="btn primary" title="Die Strecke dieser Fahrt als virtuelle Welt indoor nachfahren (echtes Höhenprofil, Trainer folgt der Steigung)"
            onClick={() => void routeFromRide(ride).then((r) => { autoLoadSurroundings(r); onRideRoute(`user:${r.id}`); }).catch((e) => setRouteErr((e as Error).message))}>Indoor nachfahren</button>
        )}
        <button className="btn" onClick={() => void exportRideFit(ride)} title="FIT mit Leistung, HF, Trittfrequenz, Tempo und Höhe – für Garmin Connect, Strava, TrainingPeaks, intervals.icu …">FIT ⬇</button>
        <button className="btn" onClick={() => void exportRideTcx(ride)} title="TCX für Garmin Connect, TrainingPeaks, Intervals.icu …">TCX ⬇</button>
        <ConfirmButton label="Löschen" confirmLabel="Fahrt endgültig löschen" onConfirm={async () => { await unshareRide(ride); await deleteRide(ride.id); onBack(); }} />
        </div>
      </div>
      <RideRecap ride={ride} rides={rides} profile={profile} />
      {routeErr && <div className="notice bad" role="status">{routeErr}</div>}

      <section className="kpis">
        <Kpi label="Dauer" value={fmtHours(s.durationSec)} />
        <Kpi label="Distanz" value={fmtNum(s.distanceKm, 1)} unit="km" sub={`Ø ${fmtNum(s.avgSpeed, 1)} km/h`} />
        {s.elevation && (
          <Kpi label="Höhenmeter" value={`↑ ${Math.round(s.elevation.gainM)}`} unit="m"
            sub={`max ${fmtNum(s.elevation.maxGradePct, 1)} % · ${fmtDur(s.elevation.climbingSec)} bergauf (Ø ${fmtNum(s.elevation.avgClimbGradePct, 1)} %)`} />
        )}
        <Kpi label="Ø Leistung" value={Math.round(s.avgPower)} unit="W" sub={`${fmtNum(s.avgWkg, 2)} W/kg`} info="wkg" />
        <Kpi label="Normalized Power" value={Math.round(s.np)} unit="W" sub={`max. ${Math.round(s.maxPower)} W`} info="np" />
        <Kpi label="Intensität (IF)" value={fmtNum(s.intensityFactor, 2)} sub={`TSS ${Math.round(s.tss)}`} info="if" />
        <Kpi label="Arbeit" value={fmtNum(s.workKj)} unit="kJ" sub={`${fmtNum(s.kwh, 3)} kWh`} info="work" />
        <Kpi label="Herzfrequenz" value={s.avgHr ? Math.round(s.avgHr) : "–"} unit={s.avgHr ? "bpm" : undefined} sub={s.maxHr ? `max. ${s.maxHr} bpm` : "kein Sensor"} info="hr-zones" />
        <Kpi label="Trittfrequenz" value={s.avgCadence ? Math.round(s.avgCadence) : "–"} unit={s.avgCadence ? "rpm" : undefined} info="cadence" />
        <Kpi label="Ziel-Treue" value={ride.compliance !== null ? `${Math.round(ride.compliance * 100)} %` : "–"} sub="Sekunden im Zielkorridor ±5 %" info="stars" />
        <Kpi label="Schweißtropfen" info="drops" value={`💧 ${fmtNum(ride.drops)}`} sub={`${u1.icon} ${fmtNum(inFunUnit(u1, s.workKj), 1)} ${u1.plural} · ${u2.icon} ${fmtNum(inFunUnit(u2, s.workKj), 1)} ${u2.plural}`} />
      </section>

      <RideFeel ride={ride} />

      {workout && workout.steps.length > 0 && (
        <section className="panel">
          <h3>Geplantes Workout</h3>
          <WorkoutProfile workout={workout} elapsed={0} ftp={ftp} height={70} />
        </section>
      )}

      <section className="panel series">
        <h3>Verlauf</h3>
        {!chart ? <p className="muted">Lade Rohdaten…</p> : (
          <>
            <TimeSeries x={chart.x} series={chart.power} unit="W" syncKey={ride.id} bands={chart.bands} height={200} ariaLabel="Leistung über die Zeit" />
            {chart.ele && <TimeSeries x={chart.x} series={chart.ele} unit="m" syncKey={ride.id} height={150} yMin={Math.min(...(streams?.ele ?? [0])) - 10} ariaLabel="Höhenprofil über die Zeit" />}
            {chart.grade && <TimeSeries x={chart.x} series={chart.grade} unit="%" syncKey={ride.id} height={130} yMin={Math.min(-2, ...chart.grade[0]!.values.map((v) => v ?? 0))} ariaLabel="Steigung über die Zeit" />}
            {chart.hasHr && <TimeSeries x={chart.x} series={chart.hr} unit="bpm" syncKey={ride.id} height={120} yMin={60} ariaLabel="Herzfrequenz über die Zeit" />}
            <TimeSeries x={chart.x} series={chart.cad} unit="rpm" syncKey={ride.id} height={100} ariaLabel="Trittfrequenz über die Zeit" />
          </>
        )}
      </section>

      <div className="two-col">
        <section className="panel">
          <h3>Zeit in Leistungszonen <InfoLink topic="power-zones" label="Leistungszonen" /></h3>
          <ZoneDistribution seconds={s.powerZoneSec} />
        </section>
        <section className="panel">
          <h3>Zeit in HF-Zonen <InfoLink topic="hr-zones" label="HF-Zonen" /></h3>
          {s.avgHr ? <ZoneDistribution seconds={s.hrZoneSec} kind="hr" /> : <p className="muted">Keine Herzfrequenz aufgezeichnet.</p>}
        </section>
      </div>

      <HeartSection ride={ride} rides={rides} profile={profile} streams={streams} />

      <div className="two-col">
        <section className="panel">
          <h3>Bestwerte dieser Fahrt <InfoLink topic="bests" label="Bestwerte" /></h3>
          {ride.source === "outdoor" && <p className="muted small">{countsBest
            ? "Outdoor-Fahrt mit Leistungsmesser: Die Werte zählen für deine Bestwerte."
            : ride.outdoor?.powerEstimated === false
              ? "Diese Datei enthält gemessene Leistung. Sie zählt für deine Bestwerte, sobald oben ein Rad mit Leistungsmesser gewählt ist (einschalten: Garage → Rad → „Leistungsmesser am Rad“)."
              : "Outdoor-Fahrt ohne gemessene Leistung: Die Werte sind geschätzt und zählen nicht für deine Bestwerte."}</p>}
          <div className="chart-box" style={{ height: 240 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={mmData} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="label" {...axisProps} />
                <YAxis {...axisProps} unit=" W" width={60} />
                <Tooltip content={<ChartTip fmt={(v) => `${Math.round(v)} W`} />} cursor={{ stroke: "#8d99b3" }} />
                <Legend wrapperStyle={{ fontSize: 12, color: "#8d99b3" }} />
                <Line dataKey="best" name="Bestwert bis dahin" stroke="#8d99b3" strokeDasharray="5 4" strokeWidth={2} dot={false} />
                <Line dataKey="ride" name="Diese Fahrt" stroke="#3da5ff" strokeWidth={2} dot={{ r: 4 }} activeDot={{ r: 6 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <table className="mini">
            <thead><tr><th>Dauer</th><th className="num">W</th><th className="num">W/kg</th><th className="num">% FTP</th><th className="num">Zone</th><th>Bestwert davor</th></tr></thead>
            <tbody>
              {windows.filter((w) => s.bestEfforts[w] != null).map((w) => {
                const v = s.bestEfforts[w]!;
                const z = powerZone(v, ftp);
                const pr = countsBest && allTimeBest[w] !== undefined && v >= allTimeBest[w]! - 0.5;
                return (
                  <tr key={w}>
                    <td>{windowLabel(w)} {pr && <span className="chip pr" title="Bestwert bis zu diesem Tag">PR</span>}</td>
                    <td className="num">{Math.round(v)}</td>
                    <td className="num">{fmtNum(v / ride.snapshot.weightKg, 2)}</td>
                    <td className="num">{Math.round((v / ftp) * 100)}</td>
                    <td className="num"><span className="zchip" style={{ ["--zone" as string]: ZONE_COLORS[z] }}>Z{z}</span></td>
                    <td className="best-ref">{(() => {
                      const b = prevBest[w];
                      if (!b) return <span className="muted">–</span>;
                      const diff = v - b.watts;
                      return (
                        <>
                          <span>{Math.round(b.watts)} W <small className={diff >= 0 ? "up" : "down"}>{diff >= 0 ? "+" : "−"}{Math.abs(Math.round(diff))}</small></span>
                          {onOpenRide
                            ? <button className="link-btn small" onClick={() => onOpenRide(b.rideId)} title="Fahrt mit diesem Bestwert öffnen">{new Date(b.startedAt).toLocaleDateString("de-DE")} ↗</button>
                            : <small className="muted">{new Date(b.startedAt).toLocaleDateString("de-DE")}</small>}
                        </>
                      );
                    })()}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <RideFatigue ride={ride} />
        </section>

        <section className="panel">
          <h3>Belastungsdauer</h3>
          <p className="muted small">Längste zusammenhängende Zeit in oder über einer Zone (10 s geglättet).</p>
          <table className="mini">
            <tbody>
              {ZONES.slice(1).map((z) => (
                <tr key={z}>
                  <td><span className="zchip" style={{ ["--zone" as string]: ZONE_COLORS[z] }}>Z{z}+</span> {ZONE_NAMES[z]}</td>
                  <td className="num">{s.longestAtOrAboveZone[z - 1] ? fmtDur(s.longestAtOrAboveZone[z - 1]!) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3 style={{ marginTop: 16 }}>Erkannte Belastungen ≥ 88 % FTP</h3>
          {!chart ? <p className="muted">Lade…</p> : chart.intervals.length === 0 ? <p className="muted">Keine Intervalle erkannt.</p> : (
            <table className="mini">
              <thead><tr><th>Start</th><th className="num">Dauer</th><th className="num">Ø W</th><th className="num">% FTP</th><th className="num">Ø HF</th><th className="num">Ø rpm</th></tr></thead>
              <tbody>
                {chart.intervals.map((e) => {
                  const z = powerZone(e.avgPct * ftp, ftp);
                  return (
                    <tr key={e.start}>
                      <td>{fmtTime(e.start)}</td>
                      <td className="num">{fmtDur(e.durationSec)}</td>
                      <td className="num"><span className="zdot" style={{ background: ZONE_COLORS[z] }} />{Math.round(e.avgPct * ftp)}</td>
                      <td className="num">{Math.round(e.avgPct * 100)}</td>
                      <td className="num">{e.hr ? Math.round(e.hr) : "–"}</td>
                      <td className="num">{e.cad ? Math.round(e.cad) : "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          <h3 style={{ marginTop: 16 }}>Schweißtropfen</h3>
          <table className="mini">
            <tbody>
              {drops.map((d) => <tr key={d.label}><td>{d.label}</td><td className="num">{fmtNum(d.drops)}</td></tr>)}
              <tr className="total"><td>Summe (abgerundet)</td><td className="num">💧 {fmtNum(ride.drops)}</td></tr>
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}
