import { useEffect, useMemo, useRef, useState } from "react";
import {
  CATEGORY_LABELS, FORM_LABELS, currentFtp, workoutDuration, fmtForm, formOutlook, ftpTestResult, localYmd, planVsActual, powerZone, rideHighlights,
  type RideRecord, type UserProfile,
} from "@rideapp/core";
import { getStreams, workoutById, type UnpackedStreams } from "../db";
import { ZoneDistribution } from "../components/ui";
import { InfoLink } from "../knowledge/InfoLink";
import { RideRecap } from "./RideRecap";
import { ZONE_COLORS, fmtDateTime, fmtDur, fmtHours, fmtNum } from "../theme";

interface Props {
  ride: RideRecord; rides: RideRecord[]; profile: UserProfile;
  /** Workout bis zum Ende gefahren (aus der Fahrt; sonst nach Dauer geschaetzt) */
  completed?: boolean;
  onClose: () => void;
  /** neue FTP aus einem FTP-Test uebernehmen (Fahrt selbst behaelt ihre FTP) */
  onUpdateProfile: (p: UserProfile) => void;
}

/** Eine Saeule je Abschnitt: Ø Leistung, Farbe = Leistungszone, dazu das Ziel als Linie */
function PowerStory({ s, ftp }: { s: UnpackedStreams; ftp: number }) {
  const W = 900, H = 150, n = s.power.length;
  const bins = Math.min(180, Math.max(1, n));
  const per = n / bins;
  const cols = Array.from({ length: bins }, (_, i) => {
    const a = Math.floor(i * per), b = Math.max(a + 1, Math.floor((i + 1) * per));
    let p = 0, t = 0, tn = 0;
    for (let k = a; k < b; k++) { p += s.power[k] ?? 0; const x = s.target[k]; if (x != null) { t += x; tn++; } }
    return { from: a, p: p / (b - a), t: tn ? t / tn : null };
  });
  const max = Math.max(ftp * 1.3, ...cols.map((c) => c.p), ...cols.map((c) => c.t ?? 0)) * 1.05;
  const y = (w: number) => H - (w / max) * H;
  const bw = W / bins;
  const target = cols.map((c, i) => (c.t == null ? null : `${(i * bw + bw / 2).toFixed(1)},${y(c.t).toFixed(1)}`));
  const segs: string[] = [];
  let cur: string[] = [];
  for (const p of target) { if (p) cur.push(p); else if (cur.length) { segs.push(cur.join(" ")); cur = []; } }
  if (cur.length) segs.push(cur.join(" "));
  return (
    <>
    <svg className="rs-story" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Leistungsverlauf mit Ziel, Farbe nach Leistungszone">
      <line x1="0" x2={W} y1={y(ftp)} y2={y(ftp)} className="rs-ftpline" />
      {cols.map((c, i) => (
        <rect key={i} x={i * bw + 0.5} width={Math.max(0.5, bw - 1)} y={y(c.p)} height={Math.max(0, H - y(c.p))} rx={Math.min(2, bw / 3)} fill={ZONE_COLORS[powerZone(c.p, ftp)]}>
          <title>{`${fmtDur(c.from)}: Ø ${Math.round(c.p)} W${c.t != null ? ` · Ziel ${Math.round(c.t)} W` : ""}`}</title>
        </rect>
      ))}
      {segs.map((pts, i) => <polyline key={i} points={pts} className="rs-target" />)}
    </svg>
    <div className="rs-axis-row small muted"><span>0:00</span><span>┄ FTP {ftp} W</span><span>{fmtDur(n)}</span></div>
    </>
  );
}

/**
 * Zusammenfassung direkt nach der Fahrt (Fenster ueber dem Tagebuch): Kernzahlen, Highlights, FTP-Test mit Uebernahme,
 * Plan gegen Ist, Leistungsverlauf, Zonen, Form morgen und die Bilanz (Tropfen, Level, Ziele). Details stehen dahinter im Tagebuch.
 */
export function RideSummaryDialog({ ride, rides, profile, completed, onClose, onUpdateProfile }: Props) {
  const [streams, setStreams] = useState<UnpackedStreams | null>(null);
  useEffect(() => { let on = true; void getStreams(ride.id).then((s) => on && setStreams(s)); return () => { on = false; }; }, [ride.id]);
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
    const day = localYmd();
    onUpdateProfile({ ...profile, ftpHistory: [...profile.ftpHistory.filter((e) => e.date !== day), { date: day, watts: test.ftp }] });
    setFtpDone("taken");
  };
  const title = workout && workout.steps.length > 0 ? workout.name : ride.name;
  const planSec = workout ? workoutDuration(workout) : 0;
  const kickerOf = (tested: boolean) => tested ? "FTP-Test ausgewertet" : !planSec ? "Fahrt gespeichert" : completed || s.durationSec >= planSec * 0.97 ? "Training geschafft ✓" : `Training beendet · ${Math.round((s.durationSec / planSec) * 100)} % des Plans`;
  const pct = (r: number) => `${Math.round(r * 100)} %`;

  return (
    <div className="wo-preview-backdrop" onClick={onClose}>
      <div className="rs-dialog panel" role="dialog" aria-modal="true" aria-label="Zusammenfassung der Fahrt" onClick={(e) => e.stopPropagation()}>
        <header className="rs-hero">
          <div>
            <span className="rs-kicker">{kickerOf(!!test)} · {CATEGORY_LABELS[ride.category]}</span>
            <h2>{title}</h2>
            <span className="muted small">{fmtDateTime(ride.startedAt)}{ride.route ? ` · ⛰ ${ride.route.name}` : ""} · FTP {ftp} W</span>
          </div>
          <button ref={closeRef} className="icon-btn" aria-label="Zusammenfassung schließen" onClick={onClose}>×</button>
        </header>

        <div className="rs-big">
          <div><b>{fmtHours(s.durationSec)}</b><small>Zeit</small></div>
          <div><b>{fmtNum(s.distanceKm, 1)}<i> km</i></b><small>Ø {fmtNum(s.avgSpeed, 1)} km/h</small></div>
          <div><b>{Math.round(s.tss)}</b><small>TSS <InfoLink topic="tss" label="TSS" /></small></div>
          <div><b>{fmtNum(s.workKj)}<i> kJ</i></b><small>≈ {fmtNum(s.kcal)} kcal</small></div>
        </div>

        <dl className="rs-facts">
          <div><dt>Ø Leistung</dt><dd>{Math.round(s.avgPower)} W</dd><small>{fmtNum(s.avgWkg, 2)} W/kg</small></div>
          <div><dt>NP <InfoLink topic="np" label="NP" /></dt><dd>{Math.round(s.np)} W</dd><small>max. {Math.round(s.maxPower)} W</small></div>
          <div><dt>IF <InfoLink topic="if" label="IF" /></dt><dd>{fmtNum(s.intensityFactor, 2)}</dd><small>{s.intensityFactor >= 1 ? "über Schwelle" : s.intensityFactor >= 0.85 ? "hart" : s.intensityFactor >= 0.7 ? "moderat" : "locker"}</small></div>
          <div><dt>Herzfrequenz</dt><dd>{s.avgHr ? `${Math.round(s.avgHr)} bpm` : "–"}</dd><small>{s.maxHr ? `max. ${s.maxHr}` : "kein Sensor"}</small></div>
          <div><dt>Trittfrequenz</dt><dd>{s.avgCadence ? `${Math.round(s.avgCadence)} rpm` : "–"}</dd><small>Ø beim Treten</small></div>
          <div><dt>Höhenmeter</dt><dd>{s.elevation ? `↑ ${Math.round(s.elevation.gainM)} m` : "–"}</dd><small>{s.elevation ? `max. ${fmtNum(s.elevation.maxGradePct, 1)} %` : "ohne Höhe"}</small></div>
        </dl>

        {test && (
          <section className={`rs-ftp ${test.deltaW > 0 ? "up" : test.deltaW < 0 ? "down" : ""}`} aria-label="Ergebnis FTP-Test">
            <div>
              <span className="rs-kicker">{test.label} · {test.basis} {test.basisW} W × {Math.round(test.factor * 100)} %</span>
              <b className="rs-ftp-val">Neue FTP: {test.ftp} W</b>
              <span className="small">{test.previous ? `bisher ${test.previous} W · ${test.deltaW >= 0 ? "+" : "−"}${Math.abs(test.deltaW)} W${test.deltaPct !== null ? ` (${test.deltaW >= 0 ? "+" : "−"}${fmtNum(Math.abs(test.deltaPct) * 100, 1)} %)` : ""}` : "erste FTP"} · {fmtNum(test.ftp / profile.weightKg, 2)} W/kg</span>
            </div>
            {ftpDone === null && test.ftp !== test.previous && (
              <div className="row-btns">
                <button className="btn primary" onClick={takeFtp}>FTP übernehmen</button>
                <button className="btn" onClick={() => setFtpDone("skipped")}>Behalten ({test.previous} W)</button>
              </div>
            )}
            {ftpDone === "taken" && <span className="notice ok small" role="status">✓ FTP {test.ftp} W gilt ab heute – Zonen und Trainings passen sich an. Diese Fahrt behält {ftp} W.</span>}
            {ftpDone === "skipped" && <span className="muted small" role="status">FTP bleibt bei {test.previous} W (im Profil jederzeit änderbar).</span>}
          </section>
        )}

        {highlights.length > 0 && (
          <ul className="rs-highlights" aria-label="Highlights">{highlights.map((h) => <li key={h.text} className={h.kind}><span aria-hidden>{h.icon}</span> {h.text}</li>)}</ul>
        )}

        {streams && streams.power.length > 0 && (
          <section className="rs-chart">
            <h3>Verlauf <span className="muted small">Leistung je Abschnitt (Farbe = Zone){streams.target.some((t) => t != null) ? " · Linie = Ziel" : ""}</span></h3>
            <PowerStory s={streams} ftp={ftp} />
          </section>
        )}

        <div className="rs-cols">
          <section>
            <h3>Zeit in Zonen <InfoLink topic="power-zones" label="Leistungszonen" /></h3>
            <ZoneDistribution seconds={s.powerZoneSec} />
          </section>
          <section className="rs-side">
            {pva && (
              <div className="rs-plan">
                <h3>Plan gegen Ist</h3>
                {pva.work && <p><b>Belastungen</b> Ø {Math.round(pva.work.avgPower)} W bei Ziel {Math.round(pva.work.avgTarget)} W · <span className={Math.abs(pva.work.ratio - 1) <= 0.05 ? "good" : "warn"}>{pct(pva.work.ratio)}</span> <small className="muted">({fmtDur(pva.work.sec)})</small></p>}
                {pva.easy && <p><b>Rest</b> Ø {Math.round(pva.easy.avgPower)} W bei Ziel {Math.round(pva.easy.avgTarget)} W · {pct(pva.easy.ratio)}</p>}
                {ride.compliance !== null && <p className="muted small">{pct(ride.compliance)} der Sekunden im Zielkorridor (±5 %)</p>}
              </div>
            )}
            <div className="rs-form">
              <h3>Form morgen <InfoLink topic="tsb" label="Form" /></h3>
              <p><b className="rs-form-val">{fmtForm(form.tomorrow)}</b> <span className="chip">{FORM_LABELS[form.state]}</span></p>
              <p className="muted small">heute früh {fmtForm(form.before)} · Fitness +{fmtNum(form.ctlGain, 1)} durch diese Fahrt</p>
            </div>
          </section>
        </div>

        <RideRecap ride={ride} rides={rides} profile={profile} />

        <div className="row-btns rs-actions">
          <button className="btn primary" onClick={onClose}>Zur Detail-Analyse</button>
          <span className="muted small">Alle Diagramme, Intervalle und Export (FIT/TCX) stehen im Tagebuch.</span>
        </div>
      </div>
    </div>
  );
}
