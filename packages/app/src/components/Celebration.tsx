import { useEffect, useRef } from "react";
import { DEFAULT_RIDER, levelTitle, unlocksAtLevel, type SpecialJersey, type UserProfile } from "@rideapp/core";
import type { StoredAchievement } from "../db";
import { AvatarView } from "./Avatar";

const CONFETTI = ["#3da5ff", "#33d17a", "#f6d32d", "#ff8519", "#e5304a", "#c45bff"];

/**
 * Hinweis nach neuen Erfolgen. Bei Level-Aufstieg oder neuem Trikot als kleine Feier (mit Konfetti, respektiert
 * „weniger Bewegung“), sonst als dezente Liste. Neue Trikots lassen sich direkt anziehen.
 */
export function Celebration({ items, jerseys, profile, onWear, onShowAll, onClose }: {
  items: StoredAchievement[];
  jerseys: SpecialJersey[];
  profile: UserProfile;
  onWear: (id: string) => void;
  onShowAll: () => void;
  onClose: () => void;
}) {
  const level = items.filter((a) => a.kind === "level").sort((a, b) => (b.value ?? 0) - (a.value ?? 0))[0];
  const big = !!level || jerseys.length > 0;
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (big) closeRef.current?.focus(); }, [big]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && big) { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [big, onClose]);
  const others = items.filter((a) => a !== level);
  // alles, was mit den erreichten Levels frei wurde (bei Spruengen mehrere Level), ohne Trikots – die zeigt die Liste darunter
  const unlocked = level ? items.filter((a) => a.kind === "level").flatMap((a) => unlocksAtLevel(a.value ?? 0)).filter((u) => u.kind !== "jersey") : [];

  if (!big) {
    return (
      <div className="ach-toast" role="status" aria-label="Neue Erfolge">
        <b>Neu{items.length > 1 ? `: ${items.length} Erfolge` : "er Erfolg"}!</b>
        <ul>{items.map((a) => <li key={a.key}><span aria-hidden>{a.icon}</span> {a.title}{a.detail ? <small> · {a.detail}</small> : null}</li>)}</ul>
        <div className="row-btns">
          <button className="btn sm" onClick={onShowAll}>Alle Erfolge</button>
          <button className="btn sm" onClick={onClose}>OK</button>
        </div>
      </div>
    );
  }
  return (
    <div className="celebrate-backdrop" onClick={onClose}>
      <div className="celebrate" role="dialog" aria-modal="true" aria-label="Geschafft!" onClick={(e) => e.stopPropagation()}>
        <div className="confetti" aria-hidden>
          {Array.from({ length: 28 }, (_, i) => <i key={i} style={{ left: `${(i * 37) % 100}%`, background: CONFETTI[i % CONFETTI.length], animationDelay: `${(i % 7) * 0.12}s` }} />)}
        </div>
        {level && (
          <div className="cel-level">
            <span className="cel-badge"><b>{level.value}</b><small>Level</small></span>
            <h2>Level {level.value} erreicht!</h2>
            <p>Du bist jetzt <b>{levelTitle(level.value ?? 1)}</b>. Weiter so – jede Fahrt bringt dich dem nächsten Level näher.</p>
            {unlocked.length > 0 && (
              <ul className="cel-unlocks" aria-label="Neu freigeschaltet">
                {unlocked.map((u) => <li key={`${u.kind}-${u.id}`}><span aria-hidden>{u.icon}</span> {u.label}</li>)}
              </ul>
            )}
          </div>
        )}
        {!level && (
          <div className="cel-level">
            <h2>{jerseys.length > 1 ? `${jerseys.length} neue Trikots freigeschaltet!` : "Trikot freigeschaltet!"}</h2>
            <p>Verdient ist verdient – zieh es gleich an oder später in der Umkleide (Garage).</p>
          </div>
        )}
        {jerseys.map((j) => (
          <div key={j.id} className="cel-jersey">
            <AvatarView avatar={{ style: "rider", color: profile.avatar?.color ?? "#3da5ff", rider: { ...(profile.avatar?.rider ?? DEFAULT_RIDER), ...j.look, special: j.id } }} name="" size={64} />
            <div><b>Neues Trikot: {j.name}</b><small>{j.hint}</small></div>
            {profile.avatar?.style === "rider" && profile.avatar.rider?.special === j.id
              ? <span className="chip ok">Angezogen ✓</span>
              : <button className="btn sm primary" onClick={() => onWear(j.id)}>Jetzt tragen</button>}
          </div>
        ))}
        {others.length > 0 && <ul className="cel-list">{others.map((a) => <li key={a.key}><span aria-hidden>{a.icon}</span> {a.title}{a.detail ? <small> · {a.detail}</small> : null}</li>)}</ul>}
        <div className="row-btns">
          <button className="btn" onClick={onShowAll}>Alle Erfolge</button>
          <button ref={closeRef} className="btn primary" onClick={onClose}>Weiter</button>
        </div>
      </div>
    </div>
  );
}
