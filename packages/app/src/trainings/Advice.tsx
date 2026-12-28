import { FIT_LABEL, FORM_LABELS, fmtForm, fmtPmc, formState, type AdviceFit, type FormContext, type WorkoutAdvice } from "@rideapp/core";
import { InfoLink } from "../knowledge/InfoLink";

export const FIT_ICON: Record<AdviceFit, string> = { ideal: "★", good: "✓", caution: "!", avoid: "✕" };

/** Kleines Etikett „passt heute?“ an jeder Trainingskarte */
export function FitBadge({ advice }: { advice: WorkoutAdvice }) {
  return (
    <span className={`fit-badge ${advice.fit}`} title={advice.fitText} aria-label={`${FIT_LABEL[advice.fit]}: ${advice.fitText}`}>
      <i aria-hidden>{FIT_ICON[advice.fit]}</i>{FIT_LABEL[advice.fit]}
    </span>
  );
}

/** Kopfzeile der Trainings: Form heute in einem Satz */
export function FormLine({ form }: { form: FormContext }) {
  const st = formState(form.tsb);
  return (
    <span className={`form-line fs-${st}`}>
      Deine Form heute <b>{fmtForm(form.tsb)}</b> <span className="muted">– {FORM_LABELS[st]}</span> <InfoLink topic="tsb" label="Form (TSB)" />
    </span>
  );
}

const days = (n: number) => (n === 0 ? "sofort" : n > 14 ? "über 2 Wochen" : n === 1 ? "1 Tag" : `${n} Tage`);

/** „Für dich heute“ in der Trainings-Vorschau: passt es, was bewirkt es, was macht es mit der Form? */
export function AdvicePanel({ advice: a, form }: { advice: WorkoutAdvice; form: FormContext }) {
  const i = a.impact;
  return (
    <section className={`advice fit-${a.fit}`} aria-label="Für dich heute">
      <h3>Für dich heute <FitBadge advice={a} /></h3>
      <p className="advice-why">{a.fitText}</p>
      <div className="advice-grid">
        <div><h4>Wirkung <span className="muted small">· {a.focusLabel}</span></h4><p>{a.effect}</p></div>
        <div><h4>Hilfreich für</h4><p>{a.benefit}</p></div>
      </div>
      <h4>Auswirkung auf deine Form <InfoLink topic="tsb" label="Form (TSB)" /></h4>
      <dl className="advice-impact">
        <div><dt>Form morgen</dt><dd>{fmtForm(i.formTomorrow)}</dd><small className="muted">ohne Training {fmtForm(i.formTomorrowRest)}</small></div>
        <div><dt>Fitness <InfoLink topic="ctl" label="Fitness (CTL)" /></dt><dd>+{fmtPmc(i.ctlDelta)}</dd><small className="muted">auf {fmtPmc(form.ctl + i.ctlDelta)}</small></div>
        <div><dt>Ermüdung <InfoLink topic="atl" label="Ermüdung (ATL)" /></dt><dd>+{fmtPmc(i.atlDelta)}</dd><small className="muted">auf {fmtPmc(form.atl + i.atlDelta)}</small></div>
        <div><dt>Erholt in</dt><dd>{days(i.recoveryDays)}</dd><small className="muted">bis die Form wieder bei {fmtForm(Math.min(form.tsb, 5))} ist</small></div>
      </dl>
    </section>
  );
}
