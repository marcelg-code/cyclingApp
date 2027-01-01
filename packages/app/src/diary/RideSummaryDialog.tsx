import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import {
  CATEGORY_LABELS, DONE_SHARE, FORM_LABELS, currentFtp, fmtForm, formOutlook, ftpTestResult, levelFor, planVsActual, withFtp, powerZone, powerZoneRanges,
  rideHighlights, totals, weeklyChallenges, workoutDuration, type PowerZone, type RideRecord, type UserProfile,
} from "@rideapp/core";
import { weekTarget } from "../trainings/planWeek";
import { RideFeel } from "./RideFeel";
import { getStreams, workoutById, type UnpackedStreams } from "../db";
import { InfoLink } from "../knowledge/InfoLink";
import { CATEGORY_COLORS, ZONES, ZONE_COLORS, ZONE_NAMES, fmtDateTime, fmtDur, fmtHours, fmtNum } from "../theme";

interface Props {
  ride: RideRecord; rides: RideRecord[]; profile: UserProfile;
  /** Workout bis zum Ende gefahren (aus der Fahrt; sonst nach Dauer geschaetzt) */
  completed?: boolean;
  onClose: () => void;
  /** neue FTP aus einem FTP-Test uebernehmen (Fahrt selbst behaelt ihre FTP) */
  onUpdateProfile: (p: UserProfile) => void;
}

const fmtClock = (sec: number) => {
  const s = Math.max(0, Math.round(sec)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}` : `${m}:${String(s % 60).padStart(2, "0")}`;
};

/** Status-Ring: Anteil (0..1) als Bogen */
function Ring({ value, color, label }: { value: number; color: string; label: string }) {
  const r = 30, c = 2 * Math.PI * r;
  return (
    <svg className="rs-ring" viewBox="0 0 72 72" role="img" aria-label={label}>
      <circle cx="36" cy="36" r={r} className="track" />
      <circle cx="36" cy="36" r={r} className="arc" style={{ stroke: color, strokeDasharray: `${c * Math.max(0, Math.min(1, value))} ${c}` }} />
    </svg>
  );
}

/**
 * Leistungsverlauf als Flaeche, eingefaerbt nach Leistungszone (Farbe folgt der Hoehe), Ziel als Linie, FTP gestrichelt.
 * Fadenkreuz mit Zeit, Leistung und Ziel beim Ueberfahren.
 */
function PowerArea({ s, ftp }: { s: UnpackedStreams; ftp: number }) {
  const n = s.power.length;
  const data = useMemo(() => {
    const bins = Math.min(300, n);
    const per = n / bins;
    return Array.from({ length: bins }, (_, i) => {
      const a = Math.floor(i * per), b = Math.max(a + 1, Math.floor((i + 1) * per));
      let p = 0, t = 0, tn = 0;
      for (let k = a; k < b; k++) { p += s.power[k] ?? 0; const x = s.target[k]; if (x != null) { t += x; tn++; } }
      return { at: a, p: p / (b - a), t: tn ? t / tn : null };
    });
  }, [s, n]);
  const W = 1000, H = 220;
  const max = Math.max(ftp * 1.25, ...data.map((d) => d.p), ...data.map((d) => d.t ?? 0)) * 1.08;
  const x = (i: number) => (data.length > 1 ? (i / (data.length - 1)) * W : W / 2);
  const y = (w: number) => H - (w / max) * H;
  const line = data.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d.p).toFixed(1)}`).join("");
  const area = `${line}L${W},${H}L0,${H}Z`;
  const target: string[] = [];
  let seg = "";
  data.forEach((d, i) => { if (d.t == null) { if (seg) target.push(seg); seg = ""; } else seg += `${seg ? "L" : "M"}${x(i).toFixed(1)},${y(d.t).toFixed(1)}`; });
  if (seg) target.push(seg);
  // harte Farbstufen an den Zonengrenzen (oben = hohe Zone)
  const stops = powerZoneRanges(ftp).flatMap((z) => {
    const lo = Math.min(1, z.from / max), hi = Math.min(1, (z.to ?? max) / max);
    if (lo >= 1) return [];
    return [{ o: 1 - hi, c: ZONE_COLORS[z.zone] }, { o: 1 - lo, c: ZONE_COLORS[z.zone] }];
  }).sort((a, b) => a.o - b.o);
  const [hover, setHover] = useState<number | null>(null);
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setHover(Math.max(0, Math.min(data.length - 1, Math.round(((e.clientX - r.left) / r.width) * (data.length - 1)))));
  };
  const h = hover !== null ? data[hover]! : null;
  return (
    <div className="rs-area" onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Leistungsverlauf mit Ziel, Farbe nach Leistungszone">
        <defs>
          <linearGradient id="rs-zone-fill" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2={H}>
            {stops.map((st, i) => <stop key={i} offset={st.o} stopColor={st.c} />)}
          </linearGradient>
          <linearGradient id="rs-fade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity="0.55" /><stop offset="1" stopColor="#fff" stopOpacity="0.08" />
          </linearGradient>
          <mask id="rs-mask"><rect width={W} height={H} fill="url(#rs-fade)" /></mask>
        </defs>
        <path d={area} fill="url(#rs-zone-fill)" mask="url(#rs-mask)" />
        <path d={line} className="rs-line" stroke="url(#rs-zone-fill)" />
        <line x1="0" x2={W} y1={y(ftp)} y2={y(ftp)} className="rs-ftpline" />
        {target.map((d, i) => <path key={i} d={d} className="rs-target" />)}
        {h && <line x1={x(hover!)} x2={x(hover!)} y1="0" y2={H} className="rs-cross" />}
      </svg>
      <span className="rs-ftp-tag" style={{ top: `${(y(ftp) / H) * 100}%` }}>FTP {ftp}</span>
      {h && (
        <div className="rs-tip" style={{ left: `${(x(hover!) / W) * 100}%` }} role="status">
          <b>{fmtClock(h.at)}</b>
          <span><i style={{ background: ZONE_COLORS[powerZone(h.p, ftp)] }} />{Math.round(h.p)} W</span>
          {h.t != null && <span className="muted">Ziel {Math.round(h.t)} W</span>}
        </div>
      )}
      <div className="rs-axis"><span>0:00</span><span>{fmtClock(n / 2)}</span><span>{fmtClock(n)}</span></div>
    </div>
  );
}

/** Zeit in Zonen als ein gestapelter Balken mit Legende (nur Zonen mit Anteil) */
function ZoneBar({ seconds }: { seconds: number[] }) {
  const sum = seconds.reduce((a, b) => a + b, 0) || 1;
  const parts = ZONES.map((z) => ({ z, sec: seconds[z - 1] ?? 0, pct: (seconds[z - 1] ?? 0) / sum })).filter((p) => p.sec > 0);
  return (
    <div className="rs-zones">
      <div className="rs-zbar" role="img" aria-label={parts.map((p) => `Z${p.z} ${Math.round(p.pct * 100)} %`).join(", ")}>
        {parts.map((p) => <i key={p.z} style={{ flexGrow: p.pct, background: ZONE_COLORS[p.z as PowerZone] }} title={`Z${p.z} ${ZONE_NAMES[p.z as PowerZone]}: ${fmtDur(p.sec)}`} />)}
      </div>
      <ul className="rs-zlegend">
        {parts.map((p) => (
          <li key={p.z}><i style={{ background: ZONE_COLORS[p.z as PowerZone] }} /><b>Z{p.z}</b> {ZONE_NAMES[p.z as PowerZone]} <span className="muted">{fmtDur(p.sec)} · {Math.round(p.pct * 100)} %</span></li>
        ))}
      </ul>
    </div>
  );
}

/** Skala mit Marker (z. B. Form −45…+35 mit farbigen Bereichen) */
function Scale({ min, max, value, ghost, bands, ticks }: { min: number; max: number; value: number; ghost?: number; bands: { from: number; to: number; color: string }[]; ticks?: number[] }) {
  const pos = (v: number) => `${((Math.max(min, Math.min(max, v)) - min) / (max - min)) * 100}%`;
  return (
    <div className="rs-scale" aria-hidden>
      {bands.map((b, i) => <i key={i} className="band" style={{ left: pos(b.from), width: `calc(${pos(b.to)} - ${pos(b.from)})`, background: b.color }} />)}
      {ticks?.map((t) => <i key={t} className="tick" style={{ left: pos(t) }} />)}
      {ghost !== undefined && <i className="mark ghost" style={{ left: pos(ghost) }} />}
      <i className="mark" style={{ left: pos(value) }} />
    </div>
  );
}
const FORM_BANDS = [
  { from: -45, to: -30, color: "#e5304a" }, { from: -30, to: -10, color: "#33d17a" }, { from: -10, to: 5, color: "#6f7787" },
  { from: 5, to: 25, color: "#3da5ff" }, { from: 25, to: 35, color: "#f6d32d" },
];

/**
 * Zusammenfassung direkt nach der Fahrt (Fenster ueber dem Tagebuch): Kopf mit Status, Kernzahlen, Highlights, FTP-Test mit
 * Uebernahme, Leistungsverlauf nach Zonen, Leistung, Zonen, Plan gegen Ist, Form morgen und Bilanz. Details stehen dahinter im Tagebuch.
 */
export function RideSummaryDialog({ ride, rides, profile, completed, onClose, onUpdateProfile }: Props) {
  const [streams, setStreams] = useState<UnpackedStreams | null>(null);
  useEffect(() => { let on = true; void getStreams(ride.id).then((x) => on && setStreams(x)); return () => { on = false; }; }, [ride.id]);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", onKey, true);
    return () => { window.removeEventListener("keydown", onKey, true); prev?.focus?.(); };
  }, [onClose]);

  const s = ride.summary, ftp = ride.snapshot.ftp;
  const workout = workoutById(ride.workoutId, profile.customWorkouts);
  const highlights = useMemo(() => rideHighlights(ride, rides), [ride, rides]);
  const form = useMemo(() => formOutlook(ride, rides), [ride, rides]);
  const pva = useMemo(() => (streams ? planVsActual(streams.power, streams.target, ftp) : null), [streams, ftp]);
  const nowFtp = currentFtp(profile);
  const test = useMemo(() => (streams && ride.source === "live" && !ride.simulated ? ftpTestResult(ride.workoutId, streams.power, nowFtp) : null), [streams, ride, nowFtp]);
  const [ftpDone, setFtpDone] = useState<"taken" | "skipped" | null>(null);
  const takeFtp = () => {
    if (!test) return;
    onUpdateProfile(withFtp(profile, test.ftp));
    setFtpDone("taken");
  };
  const bilanz = useMemo(() => {
    const before = rides.filter((r) => r.startedAt < ride.startedAt && r.id !== ride.id);
    const dropsBefore = totals(before).drops;
    const lvB = levelFor(dropsBefore), lvA = levelFor(dropsBefore + ride.drops);
    const ch = weeklyChallenges(rides.filter((r) => r.startedAt <= ride.startedAt), ride.startedAt, weekTarget(profile, rides, ride.startedAt));
    return { lvB, lvA, ch };
  }, [rides, ride, profile]);

  const hasPlan = !!workout && workout.steps.length > 0;
  const planSec = hasPlan ? workoutDuration(workout!) : 0;
  // Uebersprungene Bloecke zaehlen nicht: im Ziel, aber unter 80 % gefahren, ist nicht „geschafft“ (wie im Trainingsplan)
  const share = ride.execution ? ride.execution.doneSec / Math.max(1, ride.execution.totalSec) : planSec > 0 ? s.durationSec / planSec : 0;
  const done = share >= 0.97 || (!!completed && (!ride.execution || share >= DONE_SHARE));
  const kicker = test ? "FTP-Test ausgewertet" : !hasPlan ? "Fahrt gespeichert" : done ? "Training geschafft ✓" : `Training beendet · ${Math.round(Math.min(1, share) * 100)} % des Plans`;
  const accent = CATEGORY_COLORS[ride.category];
  const ringValue = !hasPlan ? 1 : ride.compliance ?? (done ? 1 : Math.min(1, share));
  const ringText = !hasPlan || (ride.compliance === null && done) ? "✓" : ride.compliance !== null ? `${Math.round(ride.compliance * 100)}` : `${Math.round(Math.min(1, share) * 100)}`;
  const up = bilanz.lvA.level > bilanz.lvB.level;
  const pct = (r: number) => `${Math.round(r * 100)} %`;
  const phases = pva ? ([["Belastungen", pva.work], ["Erholung & Rest", pva.easy]] as const).filter(([, ph]) => !!ph) : [];

  return (
    <div className="wo-preview-backdrop" onClick={onClose}>
      <div className="rs-dialog" role="dialog" aria-modal="true" aria-label="Zusammenfassung der Fahrt" onClick={(e) => e.stopPropagation()} style={{ ["--rs-accent" as string]: accent }}>
        <header className="rs-hero">
          <div className="rs-status">
            <Ring value={ringValue} color={accent} label={ride.compliance !== null ? `${pct(ride.compliance)} im Zielkorridor` : kicker} />
            <span className="rs-ring-txt">{ringText}{ringText !== "✓" && <small>%</small>}</span>
          </div>
          <div className="rs-title">
            <span className="rs-kicker">{kicker}</span>
            <h2>{hasPlan ? workout!.name : ride.name}</h2>
            <span className="rs-sub">{fmtDateTime(ride.startedAt)}{ride.route ? ` · ⛰ ${ride.route.name}` : ""} · <span className="rs-cat">{CATEGORY_LABELS[ride.category]}</span></span>
          </div>
          <button ref={closeRef} className="icon-btn rs-close" aria-label="Zusammenfassung schließen" onClick={onClose}>×</button>
          <dl className="rs-headline">
            <div><dt>Zeit</dt><dd>{fmtHours(s.durationSec)}</dd></div>
            <div><dt>Distanz</dt><dd>{fmtNum(s.distanceKm, 1)}<small> km</small></dd></div>
            <div><dt>Belastung <InfoLink topic="tss" label="TSS" /></dt><dd>{Math.round(s.tss)}<small> TSS</small></dd></div>
            <div><dt>Arbeit</dt><dd>{fmtNum(s.workKj)}<small> kJ</small></dd></div>
          </dl>
        </header>

        <div className="rs-body">
          {(highlights.length > 0 || test) && (
            <div className="rs-top">
              {test && (
                <section className={`rs-ftp ${test.deltaW > 0 ? "up" : test.deltaW < 0 ? "down" : ""}`} aria-label="Ergebnis FTP-Test">
                  <span className="rs-label">{test.label} · {test.basis} {test.basisW} W × {Math.round(test.factor * 100)} %</span>
                  <div className="rs-ftp-row">
                    {test.previous > 0 && <span className="rs-ftp-old">{test.previous} W</span>}
                    {test.previous > 0 && <span className="rs-ftp-arrow" aria-hidden>→</span>}
                    <b className="rs-ftp-val">Neue FTP: {test.ftp} W</b>
                  </div>
                  <span className="small">{test.previous ? `bisher ${test.previous} W · ${test.deltaW >= 0 ? "+" : "−"}${Math.abs(test.deltaW)} W${test.deltaPct !== null ? ` (${test.deltaW >= 0 ? "+" : "−"}${fmtNum(Math.abs(test.deltaPct) * 100, 1)} %)` : ""}` : "erste FTP"} · {fmtNum(test.ftp / profile.weightKg, 2)} W/kg</span>
                  {ftpDone === null && test.ftp !== test.previous && (
                    <div className="row-btns">
                      <button className="btn primary" onClick={takeFtp}>FTP übernehmen</button>
                      <button className="btn ghost" onClick={() => setFtpDone("skipped")}>Behalten ({test.previous} W)</button>
                    </div>
                  )}
                  {ftpDone === "taken" && <span className="rs-ok small" role="status">✓ FTP {test.ftp} W gilt ab heute – Zonen und Trainings passen sich an. Diese Fahrt behält {ftp} W.</span>}
                  {ftpDone === "skipped" && <span className="muted small" role="status">FTP bleibt bei {test.previous} W (im Profil jederzeit änderbar).</span>}
                </section>
              )}
              {highlights.length > 0 && (
                <ul className="rs-medals" aria-label="Highlights">
                  {(["pr", "best90"] as const).map((kind) => {
                    const group = highlights.filter((h) => h.kind === kind && h.effort);
                    if (!group.length) return null;
                    return (
                      <li key={kind} className={`${kind} rs-efforts`}>
                        <span className="rs-medal" aria-hidden>{kind === "pr" ? "🏆" : "📈"}</span>
                        <span className="rs-efforts-title">{kind === "pr" ? (group.length > 1 ? "Neue Bestwerte" : "Neuer Bestwert") : "Beste seit 90 Tagen"}</span>
                        <span className="rs-efforts-list">
                          {group.map((h) => (
                            <span key={h.text} className="rs-effort" title={h.text}>
                              <small>{h.effort!.label}</small><b>{h.effort!.watts} W</b>{h.effort!.gain > 0 && <em>+{h.effort!.gain}</em>}
                            </span>
                          ))}
                        </span>
                      </li>
                    );
                  })}
                  {highlights.filter((h) => !h.effort).map((h) => <li key={h.text} className={h.kind}><span className="rs-medal" aria-hidden>{h.icon}</span><span>{h.text}</span></li>)}
                </ul>
              )}
            </div>
          )}

          <RideFeel ride={ride} compact />

          <section className="rs-card rs-chart">
            <header><h3>Verlauf</h3><span className="muted small">Farbe = Leistungszone{streams?.target.some((t) => t != null) ? " · weiße Linie = Ziel" : ""}</span></header>
            {streams && streams.power.length > 0 ? <PowerArea s={streams} ftp={ftp} /> : <div className="rs-area rs-loading" />}
          </section>

          <div className="rs-grid">
            <section className="rs-card">
              <header><h3>Leistung</h3></header>
              <dl className="rs-list">
                <div><dt>Ø Leistung</dt><dd>{Math.round(s.avgPower)} W <small>{fmtNum(s.avgWkg, 2)} W/kg</small></dd></div>
                <div><dt>Normalized Power <InfoLink topic="np" label="NP" /></dt><dd>{Math.round(s.np)} W</dd></div>
                <div><dt>Intensität <InfoLink topic="if" label="IF" /></dt><dd>{fmtNum(s.intensityFactor, 2)} <small>{s.intensityFactor >= 1 ? "über Schwelle" : s.intensityFactor >= 0.85 ? "hart" : s.intensityFactor >= 0.7 ? "moderat" : "locker"}</small></dd></div>
                <div><dt>Maximum</dt><dd>{Math.round(s.maxPower)} W</dd></div>
                <div><dt>Herzfrequenz</dt><dd>{s.avgHr ? <>{Math.round(s.avgHr)} <small>bpm · max. {Math.round(s.maxHr ?? 0)}</small></> : <small>kein Sensor</small>}</dd></div>
                <div><dt>Trittfrequenz</dt><dd>{s.avgCadence ? <>{Math.round(s.avgCadence)} <small>rpm</small></> : "–"}</dd></div>
                {s.elevation && s.elevation.gainM > 0 && <div><dt>Höhenmeter</dt><dd>↑ {Math.round(s.elevation.gainM)} <small>m</small></dd></div>}
                <div><dt>Tempo</dt><dd>{fmtNum(s.avgSpeed, 1)} <small>km/h</small></dd></div>
              </dl>
            </section>

            <section className="rs-card">
              <header><h3>Zeit in Zonen <InfoLink topic="power-zones" label="Leistungszonen" /></h3></header>
              <ZoneBar seconds={s.powerZoneSec} />
            </section>

            {phases.length > 0 && (
              <section className="rs-card">
                <header><h3>Plan gegen Ist</h3>{ride.compliance !== null && <span className="muted small">{pct(ride.compliance)} im Zielkorridor</span>}</header>
                {phases.map(([label, ph]) => (
                  <div key={label} className="rs-pva">
                    <div className="rs-pva-head"><b>{label}</b><span className={Math.abs(ph!.ratio - 1) <= 0.05 ? "good" : "warn"}>{pct(ph!.ratio)}</span></div>
                    <Scale min={0.8} max={1.2} value={ph!.ratio} ticks={[1]} bands={[{ from: 0.8, to: 0.95, color: "#ffb02e55" }, { from: 0.95, to: 1.05, color: "#33d17a77" }, { from: 1.05, to: 1.2, color: "#ffb02e55" }]} />
                    <small className="muted">Ø {Math.round(ph!.avgPower)} W bei Ziel {Math.round(ph!.avgTarget)} W · {fmtDur(ph!.sec)}</small>
                  </div>
                ))}
              </section>
            )}

            <section className="rs-card">
              <header><h3>Form morgen <InfoLink topic="tsb" label="Form" /></h3><span className="chip">{FORM_LABELS[form.state]}</span></header>
              <div className="rs-form"><b>{fmtForm(form.tomorrow)}</b><small className="muted">heute früh {fmtForm(form.before)}</small></div>
              <Scale min={-45} max={35} value={form.tomorrow} ghost={form.before} bands={FORM_BANDS} ticks={[0]} />
              <small className="muted">Fitness +{fmtNum(form.ctlGain, 1)} durch diese Fahrt · ○ = heute früh</small>
            </section>
          </div>

          <footer className="rs-bilanz" aria-label="Bilanz dieser Fahrt">
            {ride.source !== "demo" && <>
              <div className="rs-drops"><b>+{fmtNum(ride.drops)}</b><small>💧 Schweißtropfen</small></div>
              <div className="rs-level">
                <span><b>{up ? `Level ${bilanz.lvA.level} erreicht! 🎉` : `Level ${bilanz.lvA.level}`}</b> <span className="muted">{bilanz.lvA.title}</span></span>
                <span className="rs-lvbar"><i className="before" style={{ width: `${up ? 0 : bilanz.lvB.progress * 100}%` }} /><i className="gain" style={{ width: `${Math.max(0, bilanz.lvA.progress - (up ? 0 : bilanz.lvB.progress)) * 100}%` }} /></span>
                <small className="muted">noch 💧 {fmtNum(bilanz.lvA.toNext)} bis Level {bilanz.lvA.level + 1}</small>
              </div>
              {bilanz.ch.length > 0 && <div className="rs-ch"><small className="muted">Challenges {bilanz.ch.filter((c) => c.done).length}/{bilanz.ch.length}</small>
                <span>{bilanz.ch.map((c) => <i key={c.id} className={c.done ? "on" : ""} title={`${c.title}: ${fmtNum(Math.min(c.progress, c.target))} / ${c.target} ${c.unit}`}>{c.done ? "✓" : c.icon}</i>)}</span>
              </div>}
            </>}
            <button className="btn primary" onClick={onClose}>Zur Detail-Analyse</button>
          </footer>
        </div>
      </div>
    </div>
  );
}
