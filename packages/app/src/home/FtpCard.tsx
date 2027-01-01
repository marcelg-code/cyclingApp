import { useMemo, useState } from "react";
import { ftpHint, withFtp, type FtpHint, type RideRecord, type UserProfile } from "@rideapp/core";
import { InfoLink } from "../knowledge/InfoLink";

export const FTP_SNOOZE_KEY = "rideapp.ftpHint.snooze.v1";
const SNOOZE_MS = 7 * 86_400_000;
function snoozed(kind: string, now: number): boolean {
  try { const v = JSON.parse(localStorage.getItem(FTP_SNOOZE_KEY) ?? "null"); return !!v && v.kind === kind && typeof v.until === "number" && v.until > now; } catch { return false; }
}
function text(h: FtpHint): { title: string; body: string } {
  switch (h.kind) {
    case "first": return { title: "Zum Start: Bestimme deine FTP", body: `Die App rechnet noch mit einem Startwert von ${h.ftp} W. Alle Trainings, Zonen und Empfehlungen hängen daran – ein Test von etwa 25 Minuten macht sie passend für dich.` };
    case "higher": return { title: `Du bist stärker als eingetragen: etwa ${h.estimate} W FTP`, body: `Grundlage: ${h.basis} aus den letzten 6 Wochen. Eingetragen sind ${h.ftp} W – deine Trainings sind damit zu leicht.` };
    case "tooHigh": return { title: "Passt deine FTP noch?", body: `In ${h.rides} deiner letzten harten Trainings hast du im Schnitt auf ${h.intensity} % reduziert. ${h.ftp} W sind im Moment vermutlich zu hoch – ein neuer Test bringt die Ziele wieder in Reichweite.` };
    case "due": return { title: "Zeit für einen neuen FTP-Test", body: `Dein Wert von ${h.ftp} W ist ${h.weeks} Wochen alt, seitdem hast du regelmäßig trainiert. Am besten ausgeruht testen.` };
  }
}

/** Hinweis zur FTP auf Home: Test zum Start, belegte Steigerung uebernehmen, zu hoher oder veralteter Wert. */
export function FtpCard({ profile, rides, now, onChange, onRide }: { profile: UserProfile; rides: RideRecord[]; now: number; onChange: (p: UserProfile) => void; onRide: (workoutId: string) => void }) {
  const hint = useMemo(() => ftpHint(profile, rides, now), [profile, rides, now]);
  const [hidden, setHidden] = useState<string | null>(null);
  const [own, setOwn] = useState<string | null>(null);
  if (!hint || hidden === hint.kind || snoozed(hint.kind, now)) return null;
  const { title, body } = text(hint), val = Number(own), ok = Number.isFinite(val) && val >= 60 && val <= 600;
  const later = () => { try { localStorage.setItem(FTP_SNOOZE_KEY, JSON.stringify({ kind: hint.kind, until: now + SNOOZE_MS })); } catch { /* nur fuer diese Sitzung */ } setHidden(hint.kind); };
  return (
    <section className={`panel home-ftp ${hint.kind}`} aria-label="Hinweis zur FTP">
      <div className="hs-head"><span className="dev-sub">⚡ FTP <InfoLink topic="ftp" label="FTP" /></span><button className="link-btn small" onClick={later} title="Erinnert dich in einer Woche wieder">Später</button></div>
      <h3>{title}</h3>
      <p className="muted small">{body}</p>
      <div className="row-btns">
        {hint.kind === "higher" && <button className="btn primary" onClick={() => onChange(withFtp(profile, hint.estimate))}>{hint.estimate} W übernehmen</button>}
        <button className={`btn ${hint.kind === "higher" ? "" : "primary"}`} onClick={() => onRide("ftp-ramp")} title="Stufen von je 1 min, bis nichts mehr geht – kurz und gut für den Einstieg">Rampentest</button>
        <button className="btn" onClick={() => onRide("ftp-20")} title="20 min so hart wie möglich – genauer, braucht Erfahrung beim Einteilen">20-Minuten-Test</button>
        {own === null && hint.kind !== "higher" && <button className="btn ghost" onClick={() => setOwn(String(hint.ftp))}>Ich kenne meine FTP</button>}
      </div>
      {own !== null && (
        <form className="ftp-own" onSubmit={(e) => { e.preventDefault(); if (ok) { onChange(withFtp(profile, val)); setOwn(null); } }}>
          <label>FTP in Watt <input type="number" min={60} max={600} value={own} autoFocus onChange={(e) => setOwn(e.target.value)} /></label>
          <button className="btn primary sm" disabled={!ok}>Eintragen</button><button type="button" className="btn sm" onClick={() => setOwn(null)}>Abbrechen</button>
        </form>
      )}
    </section>
  );
}
