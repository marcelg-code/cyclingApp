import { useMemo } from "react";
import { DRIFT_TEXT, FATIGUE_KJ, FATIGUE_WINDOWS, decoupling, driftLevel, effectiveMaxHr, fatigueTable, heartToday, heartTodayText, hrReserve, type RideRecord, type UserProfile } from "@rideapp/core";
import type { UnpackedStreams } from "../db";
import { InfoLink } from "../knowledge/InfoLink";
import { fmtNum, windowLabel } from "../theme";

const DRIFT_LABEL = { stable: "stabil", moderate: "leichter Anstieg", high: "deutlicher Anstieg" } as const;
const sign = (v: number, d = 1) => `${v >= 0 ? "+" : "−"}${fmtNum(Math.abs(v), d)}`;

/** Puls als Berater: Entkopplung, Tagesform gegen vergleichbare Fahrten, Anteil der Herzfrequenzreserve. */
export function HeartSection({ ride, rides, profile, streams }: { ride: RideRecord; rides: RideRecord[]; profile: UserProfile; streams: UnpackedStreams | null }) {
  const s = ride.summary, ftp = ride.snapshot.ftp, estimated = !!ride.outdoor?.powerEstimated;
  const drift = useMemo(() => (streams && !estimated ? decoupling(streams.power, streams.hr, ftp) : null), [streams, ftp, estimated]);
  const today = useMemo(() => heartToday(ride, rides), [ride, rides]);
  if (!s.avgHr) return null;
  const rest = profile.restHr, max = effectiveMaxHr(profile), reserve = hrReserve(s.avgHr, rest, max);
  const lv = drift && driftLevel(drift.pct);
  return (
    <section className="panel heart" aria-label="Puls-Auswertung">
      <h3>Was sagt der Puls? <InfoLink topic="hr-drift" label="Puls und Leistung" /></h3>
      <div className="ht-grid">
        <div className={`ht ${lv ?? "none"}`}>
          <span className="dev-sub">Entkopplung</span>
          {drift && lv ? <><b>{sign(drift.pct)} % <small>{DRIFT_LABEL[lv]}</small></b>
            <small className="muted">1. Hälfte {Math.round(drift.first.watts)} W bei {Math.round(drift.first.hr)} · 2. Hälfte {Math.round(drift.second.watts)} W bei {Math.round(drift.second.hr)} bpm</small><p>{DRIFT_TEXT[lv]}</p></>
            : <><b>–</b><p className="muted">{estimated ? "Braucht gemessene Leistung." : "Nur bei gleichmäßigen Fahrten ab 40 Minuten aussagekräftig."}</p></>}
        </div>
        <div className={`ht ${today ? (today.pct <= -6 ? "high" : today.pct <= -3 ? "moderate" : "stable") : "none"}`}>
          <span className="dev-sub">Tagesform</span>
          {today ? <><b>{sign(today.pct)} % <small>Watt je Herzschlag</small></b>
            <small className="muted">{fmtNum(today.ef, 2)} statt üblich {fmtNum(today.usual, 2)} · {today.compared} ähnliche Fahrten in 6 Wochen</small><p>{heartTodayText(today)}</p></>
            : <><b>–</b><p className="muted">Ab drei ähnlichen Fahrten mit Puls in sechs Wochen.</p></>}
        </div>
        <div className="ht none">
          <span className="dev-sub">Herzfrequenzreserve</span>
          {reserve !== null ? <><b>{Math.round(reserve * 100)} % <small>Ø genutzt</small></b><small className="muted">zwischen Ruhepuls {rest} und Maximum {max} bpm</small><p>Berücksichtigt deinen eigenen Ruhepuls – besser vergleichbar als % der maximalen Herzfrequenz.</p></>
            : <><b>–</b><p className="muted">Trage deinen Ruhepuls im Fahrerprofil ein.</p></>}
        </div>
      </div>
      <p className="muted small">Hinweise, keine Diagnose. Hitze, Koffein, Schlaf und Flüssigkeit verändern den Puls ebenfalls.</p>
    </section>
  );
}

const kjLabel = (kj: number) => `nach ${fmtNum(kj)} kJ`;
/** Leistung in Ermuedung: beste Werte nach Vorbelastung in dieser Fahrt */
export function RideFatigue({ ride }: { ride: RideRecord }) {
  if (!ride.fatigue) return null;
  const steps = FATIGUE_KJ.filter((k) => ride.fatigue![k]);
  return (
    <>
      <h3 style={{ marginTop: 16 }}>Leistung in Ermüdung <InfoLink topic="durability" label="Leistung in Ermüdung" /></h3>
      <table className="mini">
        <thead><tr><th>Dauer</th><th className="num">frisch</th>{steps.map((k) => <th key={k} className="num">{kjLabel(k)}</th>)}</tr></thead>
        <tbody>{FATIGUE_WINDOWS.filter((w) => steps.some((k) => ride.fatigue![k]![w])).map((w) => (
          <tr key={w}><td>{windowLabel(w)}</td><td className="num">{Math.round(ride.summary.bestEfforts[w] ?? 0)} W</td>{steps.map((k) => <td key={k} className="num">{ride.fatigue![k]![w] ? `${ride.fatigue![k]![w]} W` : "–"}</td>)}</tr>
        ))}</tbody>
      </table>
      <p className="muted small">Beste Werte dieser Fahrt, die erst nach der genannten Arbeit begannen.</p>
    </>
  );
}

/** Track Record: Bestwerte frisch und nach Vorbelastung */
export function FatigueTable({ rides, now, days, onOpenRide }: { rides: RideRecord[]; now: number; days: number; onOpenRide: (id: string) => void }) {
  const rows = useMemo(() => fatigueTable(rides, now, days), [rides, now, days]);
  const steps = FATIGUE_KJ.filter((k) => rows.some((r) => r.after[k]));
  return (
    <div className="fatigue">
      <h3>Leistung in Ermüdung <InfoLink topic="durability" label="Leistung in Ermüdung" /></h3>
      {!steps.length ? <p className="muted small">Noch keine Fahrt mit mehr als 1.000 kJ in den letzten {days} Tagen. Nach langen Fahrten siehst du hier, wie viel Leistung am Ende noch da ist.</p> : (
        <div className="table-wrap"><table className="bests-table">
          <thead><tr><th>Dauer</th><th className="num">frisch</th>{steps.map((k) => <th key={k} className="num">{kjLabel(k)}</th>)}</tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.window}><td>{windowLabel(r.window)}</td>
              <td className="num best-cell">{r.fresh ? <button onClick={() => onOpenRide(r.fresh!.rideId)} title="Fahrt öffnen"><b>{Math.round(r.fresh.watts)}</b><span>W</span></button> : "–"}</td>
              {steps.map((k) => { const c = r.after[k]; return (
                <td key={k} className="num best-cell">{c ? <button onClick={() => onOpenRide(c.rideId)} title={`Fahrt vom ${new Date(c.startedAt).toLocaleDateString("de-DE")} öffnen`}><b>{Math.round(c.watts)}</b><span>{c.loss === null ? "W" : c.loss < 1 ? "wie frisch" : `−${Math.round(c.loss)} %`}</span></button> : "–"}</td>); })}</tr>
          ))}</tbody>
        </table></div>
      )}
      {steps.length > 0 && <p className="muted small">Bestwerte der letzten {days} Tage, die erst nach der genannten Arbeit begannen. Je kleiner der Verlust, desto ermüdungsresistenter – verbessert wird das mit langen Fahrten und harten Abschnitten am Ende.</p>}
    </div>
  );
}
