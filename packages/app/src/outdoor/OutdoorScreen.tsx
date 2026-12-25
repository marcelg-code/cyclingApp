import { useEffect, useMemo, useState } from "react";
import {
  buildProfile, currentFtp, defaultStrategy, detectClimbs, estimateRidePower, funUnit, importActivityFile, inFunUnit,
  activeBike, bikeSetup, crrAlong, localDateTime, parseLocalStart, powerZoneRanges, routePoints, simulateRoute, testCourse, testRide,
  type CourseResult, type OutdoorActivity, type UserProfile, type UserRoute, type Weather, makeRouteSource } from "@rideapp/core";
import { SURFACE_STEP, useSurface, useWeather, type SurfaceData, type WeatherData } from "./useOutdoorData";
import { SurfaceBar } from "./SurfaceBar";
import { Kpi, Segmented } from "../components/ui";
import { TourPlanner } from "./TourPlanner";
import { MyRoutes } from "./MyRoutes";
import { saveAsRoute } from "./routeActions";
import { TimeSeries, type Band } from "../components/TimeSeries";
import { ZONE_COLORS, fmtHours, fmtNum } from "../theme";
import { RouteMap } from "./RouteMap";
import { saveOutdoorRide } from "../db";
import { readBytes } from "../fileBytes";

const POSITIONS = [
  { id: "upright", label: "Aufrecht (Trekking)", cda: 0.4 },
  { id: "hoods", label: "Oberlenker / Bremsgriffe", cda: 0.32 },
  { id: "drops", label: "Unterlenker", cda: 0.28 },
  { id: "aero", label: "Aero / Zeitfahren", cda: 0.24 },
];
const SHELTER = [
  { id: "open", label: "Offenes Gelände", f: 0.7 },
  { id: "mixed", label: "Teilweise geschützt", f: 0.5 },
  { id: "sheltered", label: "Wald / Ortschaft", f: 0.35 },
];
const DIRS = ["N", "NO", "O", "SO", "S", "SW", "W", "NW"];
const km = (m: number) => `${fmtNum(m / 1000, 1)} km`;
const CALM: Weather = { temperatureC: 15, windSpeedMs: 0, windFromDeg: 0, seaLevelHpa: 1013, relHumidity: 0.6, windFactor: 0.5 };
/** Naechste volle Stunde (Vorgabe fuer geplante Touren) */
const nextHour = () => { const d = new Date(); d.setMinutes(0, 0, 0); d.setHours(d.getHours() + 1); return d.getTime(); };
const hhmm = (ms: number) => new Date(ms).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
const kmAxis = (v: number) => `${fmtNum(v, v < 10 ? 1 : 0)} km`;


interface Props { profile: UserProfile; onOpenRide?: (id: string) => void; /** Strecke indoor fahren: Streckenauswahl setzen und zum Fahren wechseln */ onRideRoute?: (routeId: string) => void }

type View = "analyse" | "plan" | "routes";
const VIEWS: { id: View; label: string }[] = [{ id: "analyse", label: "Analyse" }, { id: "plan", label: "Tour planen" }, { id: "routes", label: "Meine Strecken" }];

export function OutdoorScreen({ profile, onOpenRide, onRideRoute }: Props) {
  const [view, setView] = useState<View>("analyse");
  const [editing, setEditing] = useState<UserRoute | null>(null);
  const [routeMsg, setRouteMsg] = useState<{ ok: boolean; text: string; id?: string } | null>(null);
  const ride = (id: string) => onRideRoute?.(id);
  const [saveMsg, setSaveMsg] = useState<{ ok: boolean; text: string; id?: string } | null>(null);
  const ftp = currentFtp(profile);
  const [act, setAct] = useState<OutdoorActivity | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [temp, setTemp] = useState(15);
  const [windKmh, setWindKmh] = useState(10);
  const [windFrom, setWindFrom] = useState(270);
  const [hpa, setHpa] = useState(1013);
  const [rh, setRh] = useState(0.6);
  const [shelter, setShelter] = useState("open");
  const [pos, setPos] = useState("hoods");
  // Datum + Startzeit: Wetter kommt danach automatisch (Open-Meteo ueber den lokalen Dienst)
  const [date, setDate] = useState(() => localDateTime(nextHour()).date);
  const [time, setTime] = useState(() => localDateTime(nextHour()).time);
  const [autoWeather, setAutoWeather] = useState(true);
  /** Aktivitaet oeffnen: Datum/Uhrzeit aus der Fahrt bzw. naechste volle Stunde; Testdaten behalten ihr festes Wetter */
  const open = (a: OutdoorActivity, test = false) => {
    const dt = localDateTime(a.startedAt ?? nextHour());
    setDate(dt.date); setTime(dt.time); setAutoWeather(!test);
    setAct(a); setErr(null); setSaveMsg(null); setRouteMsg(null);
  };
  const [flatPct, setFlatPct] = useState(70);
  const [maxPct, setMaxPct] = useState(95);

  const loadTest = (kind: "ride" | "route") => {
    const t = kind === "ride" ? testRide() : testCourse();
    open({ name: t.name ?? "Test", source: { kind: "file", device: "Testdaten" }, points: t.points, recorded: kind === "ride", hasPower: kind === "ride", startedAt: t.points[0]?.time }, true);
    if (kind === "ride") { setTemp(12); setWindKmh(18); setWindFrom(250); setHpa(1016); setRh(0.6); setShelter("open"); setPos("hoods"); }
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setErr(null);
    setSaveMsg(null);
    setRouteMsg(null);
    if (f.size > 50 * 1024 * 1024) { setErr("Datei zu groß (max. 50 MB)"); return; }
    try { open(importActivityFile(f.name, await readBytes(f))); } catch (e) { setErr((e as Error).message); }
  };

  const windFactor = SHELTER.find((s) => s.id === shelter)!.f;
  const weather: Weather = useMemo(() => ({
    temperatureC: temp, windSpeedMs: windKmh / 3.6, windFromDeg: windFrom, seaLevelHpa: hpa, relHumidity: rh, windFactor,
  }), [temp, windKmh, windFrom, hpa, rh, windFactor]);
  const bike = activeBike(profile);
  const bikeKey = JSON.stringify(bike);
  // Reifen-Crr des Rads auf Asphalt; der Untergrund (OSM) skaliert ihn je Abschnitt
  const rider = useMemo(() => ({
    ...bikeSetup(bike, profile.weightKg), cda: POSITIONS.find((p) => p.id === pos)!.cda, crrV: 0,
  }), [bikeKey, profile.weightKg, pos]); // eslint-disable-line react-hooks/exhaustive-deps

  const surf = useSurface(act?.points ?? null);
  const crrAt = useMemo(() => (surf.cls ? crrAlong(surf.cls, SURFACE_STEP, rider.crr) : undefined), [surf.cls, rider.crr]);

  // Wetter: Ort = Mitte der Strecke, Fenster = Start + (gefahrene bzw. windstill geschaetzte) Dauer
  const startMs = parseLocalStart(date, time);
  const where = useMemo(() => { const p = act?.points[Math.floor((act?.points.length ?? 0) / 2)]; return p ? { lat: p.lat, lon: p.lon } : null; }, [act]);
  const baseDurationS = useMemo(() => {
    if (!act) return 3600;
    const t0 = act.points[0]?.time, t1 = act.points[act.points.length - 1]?.time;
    if (act.recorded && t0 !== undefined && t1 !== undefined) return Math.max(600, (t1 - t0) / 1000);
    try { return simulateRoute(act.points, rider, CALM, defaultStrategy(ftp)).summary.durationS; } catch { return 3600; }
  }, [act, rider, ftp]);
  const wx = useWeather({ lat: where?.lat ?? NaN, lon: where?.lon ?? NaN, startMs, durationS: baseDurationS, enabled: !!act && autoWeather, windFactor });
  useEffect(() => {
    const w = wx.window?.weather;
    if (!w || !autoWeather) return;
    setTemp(Math.round(w.temperatureC)); setWindKmh(Math.round(w.windSpeedMs * 3.6)); setWindFrom(w.windFromDeg);
    setHpa(Math.round(w.seaLevelHpa ?? 1013)); setRh(w.relHumidity ?? 0.6);
  }, [wx.window, autoWeather]);

  const analysis = useMemo(() => {
    if (!act) return null;
    try {
      const opts = { crrAt };
      const result: CourseResult = act.recorded
        ? estimateRidePower(act.points, rider, weather, SURFACE_STEP, opts)
        : simulateRoute(act.points, rider, weather, { ...defaultStrategy(ftp), flatPower: Math.round((ftp * flatPct) / 100), maxPower: Math.round((ftp * maxPct) / 100) }, SURFACE_STEP, opts);
      const prof = buildProfile(act.points);
      return { result, prof, climbs: detectClimbs(prof, result) };
    } catch (e) { return { error: (e as Error).message }; }
  }, [act, rider, weather, ftp, flatPct, maxPct, crrAt]);

  const charts = useMemo(() => {
    if (!analysis || "error" in analysis) return null;
    const r = analysis.result;
    const step = Math.max(1, Math.floor(r.dist.length / 4000));
    const idx = r.dist.map((_, i) => i).filter((i) => i % step === 0);
    const x = idx.map((i) => r.dist[i]! / 1000);
    const sm = (a: (number | null)[], w: number) => idx.map((i) => {
      let s = 0, n = 0;
      for (let k = Math.max(0, i - w); k <= Math.min(a.length - 1, i + w); k++) if (a[k] != null) { s += a[k]!; n++; }
      return n ? s / n : null;
    });
    const bands: Band[] = powerZoneRanges(ftp).map((z) => ({ from: z.from, to: z.to ?? ftp * 3, color: ZONE_COLORS[z.zone] }));
    const w = r.mode === "measured" ? 15 : 1;
    return {
      x, bands,
      ele: [{ label: "Höhe", color: "#a8b4cc", values: idx.map((i) => r.ele[i]!) }],
      power: [
        { label: r.mode === "measured" ? "Geschätzt (30 s)" : "Geplant", color: "#3da5ff", values: sm(r.power, w), width: 2 },
        ...(r.measured.some((m) => m !== null) ? [{ label: "Gemessen (30 s)", color: "#ff8519", values: sm(r.measured, w), width: 1.5 }] : []),
      ],
      speed: [{ label: "Tempo", color: "#33d17a", values: idx.map((i) => r.speed[i]! * 3.6) }],
      wind: [{ label: "Gegenwind", color: "#7cc8ff", values: idx.map((i) => r.headwind[i]! * 3.6) }],
    };
  }, [analysis, ftp]);

  const u1 = funUnit(profile.funUnit ?? "brezn");

  return (
    <div className="outdoor">
      <div className="toolbar">
        <h2>Outdoor</h2>
        <Segmented label="Outdoor-Bereich" value={view} options={VIEWS} onChange={(v) => { setView(v); if (v !== "plan") setEditing(null); }} />
      </div>
      {view === "plan" && <TourPlanner key={editing?.id ?? "neu"} profile={profile} editing={editing} onRide={ride} />}
      {view === "routes" && <MyRoutes onRide={ride} onEdit={(r) => { setEditing(r); setView("plan"); }}
        onAnalyse={(r) => { open({ name: r.name, source: { kind: "file", device: "Meine Strecke" }, points: routePoints(r), recorded: false, hasPower: false }); setView("analyse"); }} />}
      {view === "analyse" && <>
      <div className="toolbar">
        <span className="spacer" />
        <button className="btn" onClick={() => loadTest("ride")}>Testfahrt laden</button>
        <button className="btn" onClick={() => loadTest("route")}>Test-Route laden</button>
        <label className="btn primary file-btn">GPX / FIT öffnen<input type="file" accept=".gpx,.fit,application/gpx+xml" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} /></label>
      </div>
      <p className="muted small">Dateien werden nur lokal gelesen und nirgendwohin gesendet. Geschätzt wird die Kurbelleistung aus Höhe, Steigung, Tempo, Beschleunigung, Kurven, Luftdichte (Temperatur, Höhe, Luftdruck) und Wind relativ zur Fahrtrichtung.</p>
      {err && <div className="notice bad">{err}</div>}

      {!act && (
        <section className="panel empty">
          <p>Lade eine gefahrene Tour (GPX/FIT mit Zeit, z. B. vom Wahoo ELEMNT BOLT) für die Leistungsschätzung oder eine geplante Route (GPX ohne Zeit) für Zeit- und Leistungsplanung. Oder probiere den synthetischen Testdatensatz.</p>
        </section>
      )}

      {act && (
        <section className="panel settings-grid">
          <div>
            <h3>Wetter</h3>
            <div className="row2">
              <label>Datum<input type="date" value={date} onChange={(e) => { setDate(e.target.value); setAutoWeather(true); }} /></label>
              <label>Startzeit<input type="time" value={time} step={900} onChange={(e) => { setTime(e.target.value); setAutoWeather(true); }} /></label>
            </div>
            <WeatherNote wx={wx} auto={autoWeather} onLoad={() => setAutoWeather(true)} />
            <div className="row2">
              <label>Temperatur °C<input type="number" value={temp} step={1} min={-20} max={45} onChange={(e) => setTemp(Number(e.target.value))} /></label>
              <label>Luftdruck hPa<input type="number" value={hpa} step={1} min={950} max={1060} onChange={(e) => setHpa(Number(e.target.value))} /></label>
            </div>
            <div className="row2">
              <label>Wind km/h<input type="number" value={windKmh} step={1} min={0} max={80} onChange={(e) => setWindKmh(Number(e.target.value))} /></label>
              <label>Wind aus
                <select value={windFrom} onChange={(e) => setWindFrom(Number(e.target.value))}>
                  {DIRS.map((d, i) => <option key={d} value={i * 45}>{d} ({i * 45}°)</option>)}
                  {windFrom % 45 !== 0 && <option value={windFrom}>{DIRS[Math.round(windFrom / 45) % 8]} ({windFrom}°)</option>}
                </select>
              </label>
            </div>
            <label>Windschutz
              <select value={shelter} onChange={(e) => setShelter(e.target.value)}>{SHELTER.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
            </label>
          </div>
          <div>
            <h3>Fahrer & Rad</h3>
            <label>Sitzposition
              <select value={pos} onChange={(e) => setPos(e.target.value)}>{POSITIONS.map((p) => <option key={p.id} value={p.id}>{p.label} (CdA {p.cda})</option>)}</select>
            </label>
            <SurfaceNote surf={surf} tyreCrr={rider.crr} />
            <p className="muted small">Systemgewicht {fmtNum(rider.massKg, 1)} kg (Fahrer {profile.weightKg} + {bike.name} {fmtNum(bike.weightKg, 1)} + 1,5 kg Ausrüstung) · Rad aus der Garage</p>
          </div>
          {!act.recorded && (
            <div>
              <h3>Pacing (Planung)</h3>
              <label>Ebene: {flatPct} % FTP ({Math.round((ftp * flatPct) / 100)} W)<input type="range" min={45} max={95} value={flatPct} onChange={(e) => setFlatPct(Number(e.target.value))} /></label>
              <label>Berg max.: {maxPct} % FTP ({Math.round((ftp * maxPct) / 100)} W)<input type="range" min={60} max={120} value={maxPct} onChange={(e) => setMaxPct(Number(e.target.value))} /></label>
              <p className="muted small">Bergauf +5 % Leistung je % Steigung (bis max.), ab −4,5 % wird gerollt, vor Kurven gebremst.</p>
            </div>
          )}
        </section>
      )}

      {act && analysis && "error" in analysis && <div className="notice bad">{analysis.error}</div>}

      {act && analysis && !("error" in analysis) && charts && (() => {
        const { result: r, climbs } = analysis;
        const s = r.summary;
        const c = s.comparison;
        return (
          <>
            <div className="toolbar">
              <strong>{act.name}</strong>
              <span className="chip">{act.recorded ? "Gefahrene Tour" : "Geplante Route"}</span>
              {act.source.device && <span className="chip">{act.source.device}</span>}
              {act.startedAt && <span className="muted small">{new Date(act.startedAt).toLocaleString("de-DE")}</span>}
              <span className="spacer" />
              <button className="btn" title="Als eigene Strecke speichern – indoor fahrbar, exportierbar, an Wahoo sendbar" onClick={async () => {
                try {
                  const r = await saveAsRoute({ name: act.name, origin: "file", points: act.points, source: makeRouteSource(act.source) });
                  setRouteMsg({ ok: true, text: `„${r.name}“ als Strecke gespeichert (${fmtNum(r.distanceM / 1000, 1)} km, ↑ ${r.gainM} Hm).`, id: r.id });
                } catch (e) { setRouteMsg({ ok: false, text: (e as Error).message }); }
              }}>Als Strecke speichern</button>
              {act.recorded && act.source.device !== "Testdaten" && (
                <button className="btn primary" onClick={async () => {
                  try {
                    const rec = await saveOutdoorRide(act, profile, { kind: "file", id: `${act.source.fileName ?? act.name}:${act.startedAt ?? 0}` }, weather);
                    setSaveMsg(rec ? { ok: true, text: `„${rec.name}“ im Tagebuch gespeichert (${rec.outdoor?.powerEstimated ? "Leistung geschätzt" : "Leistung gemessen"}).`, id: rec.id } : { ok: false, text: "Diese Fahrt ist bereits im Tagebuch." });
                  } catch (e) { setSaveMsg({ ok: false, text: (e as Error).message }); }
                }}>Ins Tagebuch übernehmen</button>
              )}
            </div>
            {routeMsg && (
              <div className={`notice ${routeMsg.ok ? "ok" : "bad"}`} role="status">{routeMsg.text}
                {routeMsg.id && <button className="btn sm" style={{ marginLeft: 10 }} onClick={() => ride(`user:${routeMsg.id}`)}>Indoor fahren</button>}
              </div>
            )}
            {saveMsg && (
              <div className={`notice ${saveMsg.ok ? "ok" : "bad"}`} role="status">{saveMsg.text}
                {saveMsg.id && onOpenRide && <button className="btn sm" style={{ marginLeft: 10 }} onClick={() => onOpenRide(saveMsg.id!)}>Ansehen</button>}
              </div>
            )}
            <section className="kpis">
              <Kpi label="Distanz" value={km(s.distanceM)} sub={`↑ ${Math.round(s.gainM)} Hm · ↓ ${Math.round(s.lossM)} Hm`} />
              <Kpi label={act.recorded ? "Fahrzeit" : "Geschätzte Fahrzeit"} value={fmtHours(act.recorded ? s.movingS : s.durationS)} sub={`Ø ${fmtNum(s.avgSpeedMs * 3.6, 1)} km/h`} />
              <Kpi label={act.recorded ? "Geschätzte Ø Leistung" : "Geplante Ø Leistung"} value={Math.round(s.avgPower)} unit="W" sub={`${fmtNum(s.avgPower / profile.weightKg, 2)} W/kg · NP ${Math.round(s.np)} W`} />
              <Kpi label="Arbeit" value={fmtNum(s.workKj)} unit="kJ" sub={`${u1.icon} ${fmtNum(inFunUnit(u1, s.workKj), 1)} ${u1.plural}`} />
              <Kpi label="Wind" value={`${s.windCostW >= 0 ? "+" : ""}${Math.round(s.windCostW)}`} unit="W" sub={s.windCostW >= 0 ? "kostet im Schnitt" : "schiebt im Schnitt"} />
              <Kpi label="Luftdichte" value={fmtNum(s.avgRho, 3)} unit="kg/m³" sub={`${temp} °C, ${hpa} hPa`} />
              {surf.shares && <Kpi label="Befestigt" value={Math.round((1 - surf.shares.gravel - surf.shares.unpaved) * 100)} unit="%" sub={`Asphalt ${Math.round(surf.shares.asphalt * 100)} % · Schotter/Natur ${Math.round((surf.shares.gravel + surf.shares.unpaved) * 100)} %`} />}
              {c && <Kpi label="Gemessen (Leistungsmesser)" value={Math.round(c.measuredAvg)} unit="W" sub={`Abweichung ${c.bias >= 0 ? "+" : ""}${fmtNum(c.bias * 100, 1)} % · r ${fmtNum(c.r30, 2)}`} />}
            </section>

            <div className="outdoor-grid">
              <section className="panel">
                <h3>Strecke nach geschätzter Leistungszone</h3>
                <RouteMap points={act.points} result={r} ftp={ftp} climbs={climbs} windFromDeg={windFrom} windKmh={windKmh} />
              </section>
              <section className="panel">
                <h3>Wofür geht die Energie drauf?</h3>
                <EnergyBar share={s.energyShare} />
                <p className="muted small">Anteile der getretenen Energie. Bergab liefert die Schwerkraft – dort wird gerollt oder gebremst.</p>
                {surf.shares && <>
                  <h3 style={{ marginTop: 16 }}>Untergrund</h3>
                  <SurfaceBar shares={surf.shares} distanceM={surf.distanceM} />
                  <p className="muted small">Aus OpenStreetMap; der Rollwiderstand gilt je Abschnitt (Reifen-Crr {fmtNum(rider.crr, 4)} × Faktor des Untergrunds).</p>
                </>}
                <h3 style={{ marginTop: 16 }}>Anstiege</h3>
                {climbs.length === 0 ? <p className="muted">Keine Anstiege ≥ 300 m und ≥ 3 % erkannt.</p> : (
                  <div className="table-wrap">
                    <table className="mini">
                      <thead><tr><th>#</th><th>Kat.</th><th className="num">ab km</th><th className="num">Länge</th><th className="num">Hm</th><th className="num">Ø %</th><th className="num">max %</th><th className="num">Ø W</th><th className="num">W/kg</th><th className="num">Zeit</th><th className="num">VAM</th></tr></thead>
                      <tbody>
                        {climbs.map((cl, i) => (
                          <tr key={i}>
                            <td>{i + 1}</td><td>{cl.category}</td>
                            <td className="num">{fmtNum(cl.startDist / 1000, 1)}</td><td className="num">{km(cl.lengthM)}</td>
                            <td className="num">{Math.round(cl.gainM)}</td><td className="num">{fmtNum(cl.avgGrade * 100, 1)}</td><td className="num">{fmtNum(cl.maxGrade * 100, 1)}</td>
                            <td className="num">{cl.avgPower ? Math.round(cl.avgPower) : "–"}</td>
                            <td className="num">{cl.avgPower ? fmtNum(cl.avgPower / profile.weightKg, 2) : "–"}</td>
                            <td className="num">{cl.durationS ? fmtHours(cl.durationS) : "–"}</td>
                            <td className="num">{cl.vam ? Math.round(cl.vam) : "–"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>

            <section className="panel series">
              <h3>Entlang der Strecke</h3>
              <TimeSeries x={charts.x} series={charts.ele} unit="m" syncKey="outdoor" height={130} yMin={Math.min(...analysis.prof.ele) - 20} ariaLabel="Höhenprofil" xFormat={kmAxis} xName="Distanz" />
              <TimeSeries x={charts.x} series={charts.power} unit="W" syncKey="outdoor" height={200} bands={charts.bands} ariaLabel="Leistung entlang der Strecke" xFormat={kmAxis} xName="Distanz" />
              <TimeSeries x={charts.x} series={charts.speed} unit="km/h" syncKey="outdoor" height={110} ariaLabel="Geschwindigkeit entlang der Strecke" xFormat={kmAxis} xName="Distanz" />
              {windKmh > 0 && <TimeSeries x={charts.x} series={charts.wind} unit="km/h" syncKey="outdoor" height={90} yMin={-windKmh} yMax={windKmh} ariaLabel="Gegenwind entlang der Strecke" xFormat={kmAxis} xName="Distanz" />}
            </section>

            <details className="panel model-notes">
              <summary><strong>Wie wird gerechnet?</strong></summary>
              <ul className="small">
                <li>Leistung = Tempo × (Hangabtrieb + Rollwiderstand + Luftwiderstand + Beschleunigung) ÷ Wirkungsgrad 97,7 %.</li>
                <li>Luftdichte aus Temperatur (vom Radcomputer, sonst Eingabe), Höhe und Luftdruck. Wärmer oder höher = dünnere Luft = weniger Widerstand.</li>
                <li>Wetter: zu Datum und Startzeit von Open-Meteo (offene Wetterdaten; Vorhersage bis 15 Tage, ältere Tage aus dem Archiv), gemittelt über die Fahrzeit am Ort der Strecke. Gesendet wird nur der auf ~1 km gerundete Ort und das Datum.</li>
                <li>Untergrund: aus OpenStreetMap (Overpass) entlang der Strecke – ohne die ersten und letzten 500 m, damit Start und Ziel privat bleiben. Asphalt = Reifen-Crr, Pflaster ×1,6, Schotter ×2,2, Kopfsteinpflaster ×2,4, Naturweg ×3,5.</li>
                <li>Wind wird auf die Fahrtrichtung projiziert (Gegen-/Rückenwind) und von 10 m Messhöhe auf Fahrerhöhe abgeschwächt (Windschutz-Faktor).</li>
                <li>GPS-Höhe wird geglättet, Steigung über ±20 m bestimmt. Kurvenradius aus der Geometrie → Grenztempo √(μ·g·r) mit Sicherheitsreserve.</li>
                <li>Gefahrene Tour: Tempo und Beschleunigung aus den Zeitstempeln (oder dem Geschwindigkeitssensor). Rollen/Bremsen ergibt 0 W.</li>
                <li>Geplante Route: Bewegungsgleichung wird entlang der Strecke integriert, vor Kurven und bei Höchsttempo wird vorausschauend gebremst.</li>
                <li>Validiert mit dem synthetischen Testdatensatz: Abweichung der Ø-Leistung ~1–2 %, 30-s-Fehler ~5 %.</li>
              </ul>
            </details>
          </>
        );
      })()}
      </>}
    </div>
  );
}

function EnergyBar({ share }: { share: CourseResult["summary"]["energyShare"] }) {
  const parts = [
    { k: "gravity", label: "Steigung", color: "#ff8519" },
    { k: "aero", label: "Luftwiderstand", color: "#3da5ff" },
    { k: "rolling", label: "Rollwiderstand", color: "#a8b4cc" },
    { k: "inertia", label: "Beschleunigen", color: "#c45bff" },
  ] as const;
  return (
    <div className="energy">
      <div className="energy-bar">
        {parts.map((p) => share[p.k] > 0.005 && <i key={p.k} style={{ flex: share[p.k], background: p.color }} title={`${p.label}: ${Math.round(share[p.k] * 100)} %`} />)}
      </div>
      <div className="legend">
        {parts.map((p) => <span key={p.k}><i className="sw" style={{ background: p.color }} />{p.label} <b>{Math.round(share[p.k] * 100)} %</b></span>)}
      </div>
    </div>
  );
}

function WeatherNote({ wx, auto, onLoad }: { wx: WeatherData; auto: boolean; onLoad: () => void }) {
  if (wx.status === "off") return <p className="muted small">Wetter automatisch nur in der Desktop-App – hier bitte eintragen.</p>;
  if (!auto) return <p className="muted small">Feste Werte der Testdaten. <button className="link-btn" onClick={onLoad}>Wetter für Datum/Startzeit laden</button></p>;
  if (wx.status === "loading") return <p className="muted small" role="status">Wetter wird geladen …</p>;
  if (wx.status === "error" || wx.error) return <p className="small notice-inline bad" role="status">Wetter: {wx.error} – Werte bitte selbst eintragen.</p>;
  if (wx.window) {
    const w = wx.window;
    return <p className="muted small" role="status">☁️ Open-Meteo ({wx.source === "archive" ? "Archiv" : "Vorhersage"}) für {hhmm(w.fromMs)}{w.toMs > w.fromMs ? `–${hhmm(w.toMs)}` : ""} Uhr am Ort der Strecke – Werte unten übernommen, anpassbar.</p>;
  }
  return null;
}

function SurfaceNote({ surf, tyreCrr }: { surf: SurfaceData; tyreCrr: number }) {
  return (
    <div className="surface-note">
      <span className="filter-label">Untergrund</span>
      {surf.status === "off" && <p className="muted small">Automatisch aus OpenStreetMap nur in der Desktop-App; gerechnet wird mit Asphalt (Crr {fmtNum(tyreCrr, 4)}).</p>}
      {surf.status === "loading" && <p className="muted small" role="status">wird aus OpenStreetMap bestimmt …</p>}
      {surf.status === "error" && <p className="muted small" role="status">{surf.error} Gerechnet wird mit Asphalt.</p>}
      {surf.status === "ok" && surf.shares && <SurfaceBar shares={surf.shares} distanceM={surf.distanceM} compact />}
    </div>
  );
}
