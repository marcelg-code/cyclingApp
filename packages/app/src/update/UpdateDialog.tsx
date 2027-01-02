import { useEffect, useMemo, useRef } from "react";
import type { UserProfile } from "@rideapp/core";
import { installUpdate, useUpdate, type Stage } from "./updateStore";
import { parseNotes, type Span } from "./notes";

const STEPS: { stage: Stage; label: string }[] = [
  { stage: "backup", label: "Fahrten sichern" }, { stage: "downloading", label: "Neue Version laden" }, { stage: "verifying", label: "Prüfsumme und Probestart" },
  { stage: "installing", label: "Alte Version ersetzen" }, { stage: "restarting", label: "Neu starten" },
];
const Text = ({ spans }: { spans: Span[] }) => <>{spans.map((s, i) => (s.bold ? <b key={i}>{s.text}</b> : <span key={i}>{s.text}</span>))}</>;
function Notes({ md }: { md: string }) {
  const blocks = useMemo(() => parseNotes(md), [md]);
  if (!blocks.length) return <p className="muted small">Keine Beschreibung.</p>;
  return <>{blocks.map((b, i) => (b.kind === "ul" ? <ul key={i}>{b.items.map((x, j) => <li key={j}><Text spans={x} /></li>)}</ul> : b.kind === "h" ? <h4 key={i}><Text spans={b.spans} /></h4> : <p key={i}><Text spans={b.spans} /></p>))}</>;
}

/** Was ist neu seit der installierten Version – und der Knopf, der sie ersetzt. */
export function UpdateDialog({ profile, recording, onClose }: { profile: UserProfile; recording: boolean; onClose: () => void }) {
  const { status, stage, error } = useUpdate();
  const busy = stage !== "idle" && stage !== "stuck";
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => prev?.focus?.();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); if (!busy) onClose(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [busy, onClose]);
  if (!status?.latest) return null;
  const step = STEPS.findIndex((s) => s.stage === stage), pct = Math.round(status.progress * 100);
  return (
    <div className="wo-preview-backdrop" onClick={() => { if (!busy) onClose(); }}>
      <div className="wo-preview panel update-dialog" role="dialog" aria-modal="true" aria-label={`Update auf Version ${status.latest}`} onClick={(e) => e.stopPropagation()}>
        <header className="wo-preview-head">
          <div>
            <h2>RideApp {status.latest} ist da</h2>
            <p className="muted small">Installiert ist {status.current} · {status.changes.length === 1 ? "eine neue Version" : `${status.changes.length} neue Versionen`} · {Math.round(status.sizeBytes / 1048576)} MB</p>
          </div>
          <button ref={closeRef} className="icon-btn" aria-label="Schließen" disabled={busy} onClick={onClose}>×</button>
        </header>
        {busy ? (
          <div className="up-progress" role="status" aria-live="polite">
            <ol>{STEPS.map((s, i) => <li key={s.stage} className={i < step ? "done" : i === step ? "now" : ""}><i aria-hidden>{i < step ? "✓" : i + 1}</i>{s.label}{i === step && s.stage === "downloading" ? ` · ${pct} %` : ""}</li>)}</ol>
            <progress max={100} value={stage === "downloading" ? pct : undefined} aria-label="Fortschritt" />
            <p className="muted small">Das Fenster offen lassen – es lädt sich gleich von selbst neu. Ein kleines Konsolenfenster öffnet sich dabei neu.</p>
          </div>
        ) : (
          <div className="up-notes" tabIndex={0} aria-label="Änderungen">
            {status.changes.map((c, i) => (
              <details key={c.version} open={i === 0}>
                <summary><b>Version {c.version}</b>{c.publishedAt > 0 && <span className="muted small"> · {new Date(c.publishedAt).toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric" })}</span>}</summary>
                <Notes md={c.notes} />
              </details>
            ))}
          </div>
        )}
        {error && <div className="notice bad" role="alert">{error}. Deine bisherige Version läuft unverändert weiter.</div>}
        {stage === "stuck" && <div className="notice warn" role="alert">RideApp meldet sich nicht zurück. Schließe dieses Fenster und starte RideApp per Doppelklick – deine Fahrten sind gesichert.</div>}
        {!busy && stage !== "stuck" && (
          <div className="row-btns wo-preview-actions">
            {status.canInstall
              ? <button className="btn primary" disabled={recording} onClick={() => void installUpdate(profile)}>⬆ Update</button>
              : <a className="btn primary" href={status.page} target="_blank" rel="noreferrer">Zur Download-Seite</a>}
            <button className="btn" onClick={onClose}>Später</button>
            <span className="muted small">{recording ? "Erst die laufende Fahrt beenden." : status.canInstall ? "Fahrten und Einstellungen bleiben erhalten. Die alte Version wird ersetzt." : "RideApp läuft hier aus dem Quellcode – bitte von Hand laden."}</span>
          </div>
        )}
      </div>
    </div>
  );
}
