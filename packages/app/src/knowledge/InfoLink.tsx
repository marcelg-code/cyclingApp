/** Ereignis: Wissen-Seite mit einem Thema öffnen (App hört darauf). */
export const INFO_EVENT = "rideapp:info";
export const openInfo = (topic?: string) => window.dispatchEvent(new CustomEvent(INFO_EVENT, { detail: topic ?? null }));

/**
 * Kleines ⓘ neben einer Kennzahl: öffnet die Erklärung im Bereich „Wissen“.
 * Bewusst ohne Import der Inhalte – die Texte laden erst mit der Wissen-Seite (kleines Start-Bundle).
 */
export function InfoLink({ topic, label }: { topic: string; label: string }) {
  return (
    <button type="button" className="info-link" onClick={(e) => { e.stopPropagation(); openInfo(topic); }}
      title={`${label}: Erklärung öffnen`} aria-label={`Erklärung: ${label}`}>ⓘ</button>
  );
}
