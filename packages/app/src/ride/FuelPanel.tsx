import { CARB_SOURCES, type FuelEvent, type FuelPlan, type FuelPrefs } from "@rideapp/core";
import { fmtTime } from "../theme";

/** Kompakter Verpflegungsplan fuer die rechte Spalte: Kurzfassung, naechste Einnahme, Details. */
export function FuelPanel({ plan, planT, prefs, started }: { plan: FuelPlan; planT: number; prefs?: FuelPrefs; started: boolean }) {
  const next = plan.events.find((e) => e.atSec > planT);
  const src = CARB_SOURCES[prefs?.source ?? "gel"];
  const done = plan.events.filter((e) => e.atSec <= planT);
  const carbsSoFar = done.reduce((a, e) => a + e.carbsG, 0);
  const fluidSoFar = done.reduce((a, e) => a + e.fluidMl, 0);
  return (
    <section className={`panel fuel ${plan.importance === 2 ? "important" : ""}`}>
      <div className="chart-head"><span>{src.icon} Verpflegung</span><span className="muted">{plan.headline}</span></div>
      {next ? (
        <div className="fuel-next">
          <span className="muted small">{started ? "Nächste Einnahme in" : "Erste Einnahme nach"}</span>
          <b>{fmtTime(next.atSec - (started ? planT : 0))}</b>
          <span className="small">{next.label}</span>
        </div>
      ) : <p className="small muted">{plan.events.length ? "Alle Einnahmen erledigt 👍" : "Für diese Einheit reicht Wasser."}</p>}
      {started && (carbsSoFar > 0 || fluidSoFar > 0) && <p className="small muted">Bisher geplant: {carbsSoFar} g KH · {fluidSoFar} ml</p>}
      <details>
        <summary className="small muted">Plan vorher · während · nachher</summary>
        <FuelDetails plan={plan} />
      </details>
    </section>
  );
}

export function FuelDetails({ plan }: { plan: FuelPlan }) {
  return (
    <div className="fuel-details small">
      <b>Vorher</b><ul>{plan.before.map((t) => <li key={t}>{t}</li>)}</ul>
      <b>Während</b><ul>{plan.during.map((t) => <li key={t}>{t}</li>)}</ul>
      <b>Nachher</b><ul>{plan.after.map((t) => <li key={t}>{t}</li>)}</ul>
      <p className="muted">Verbrauch ≈ {Math.round(plan.kcal)} kcal, davon ≈ {Math.round(plan.carbsBurnedG)} g Kohlenhydrate · Zufuhr {plan.carbsTotalG} g ({Math.round(plan.coverage * 100)} %).
        Richtwerte, keine medizinische Beratung.</p>
    </div>
  );
}

/** Einblendung zur Einnahmezeit (30 s lang). */
export function FuelReminder({ event, onDone }: { event: FuelEvent; onDone: () => void }) {
  return (
    <div className="fuel-reminder" role="status">
      <span className="fr-icon" aria-hidden>{event.carbsG > 0 ? "🍌" : "💧"}</span>
      <div><strong>Jetzt verpflegen</strong><span>{event.label}</span></div>
      <button className="btn sm" onClick={onDone} title="Controller: A · Tastatur: Leertaste">Erledigt <kbd>A</kbd></button>
    </div>
  );
}
