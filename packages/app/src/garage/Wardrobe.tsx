import { useState } from "react";
import {
  DEFAULT_GLASSES, DEFAULT_RIDER, DEFAULT_SOCKS, GLASSES, KIT_COLORS, PATTERNS, PATTERN_LEVEL, SOCKS, SPECIAL_JERSEYS, dress, effectiveLook, glassesById,
  nextUnlocks, patternUnlocked, randomRider, shownAvatar, socksById,
  type Avatar, type RideRecord, type RiderLook, type UserProfile,
} from "@rideapp/core";
import { AvatarView, RiderFigure, SocksSvg } from "../components/Avatar";
import { Swatches } from "../components/Swatches";
import { useAvatarProgress } from "../profile/useAvatarProgress";

type Part = "jersey" | "helmet" | "glasses" | "socks";
const PARTS: { id: Part; label: string; icon: string }[] = [
  { id: "jersey", label: "Trikots", icon: "👕" }, { id: "glasses", label: "Brillen", icon: "🕶️" }, { id: "socks", label: "Socken", icon: "🧦" }, { id: "helmet", label: "Helm", icon: "⛑️" },
];

/** Umkleide: alles, was der Fahrer traegt – Trikot, Brille, Socken und Helm, mit Vorschau als ganze Figur. */
export function Wardrobe({ profile, rides, onChange }: { profile: UserProfile; rides: RideRecord[]; onChange: (p: UserProfile) => void }) {
  const progress = useAvatarProgress(rides), level = progress.level;
  const [part, setPart] = useState<Part>("jersey");
  const avatar: Avatar = profile.avatar ?? { color: "#3da5ff" };
  const rider = avatar.rider ?? DEFAULT_RIDER, worn = effectiveLook(rider, progress);
  const wear = (r: Partial<RiderLook>) => onChange({ ...profile, avatar: dress(avatar, r) });
  const jersey = worn.special ? SPECIAL_JERSEYS.find((j) => j.id === worn.special)!.name : `Eigenes Trikot (${PATTERNS.find((p) => p.id === worn.pattern)?.label ?? "Uni"})`;
  const glassesId = worn.glasses ? worn.glassesStyle ?? DEFAULT_GLASSES : null, socksId = worn.socks ?? DEFAULT_SOCKS;
  const own = avatar.style === "image" || avatar.style === "initials";
  const next = nextUnlocks(level, 60).filter((u) => ["jersey", "glasses", "socks", "pattern", "color"].includes(u.kind)).slice(0, 3);
  const free = (l: number) => level >= l;

  return (
    <div className="wardrobe">
      <section className="panel wr-stage" aria-label="Dein Outfit" style={{ ["--accent" as string]: avatar.color }}>
        <div className="wr-figure"><RiderFigure look={worn} /></div>
        <dl className="wr-outfit">
          <div><dt>Trikot</dt><dd>{jersey}</dd></div>
          <div><dt>Brille</dt><dd>{glassesId ? glassesById(glassesId).label : "ohne"}</dd></div>
          <div><dt>Socken</dt><dd>{socksById(socksId).label}</dd></div>
        </dl>
        <div className="wr-avatar">
          <AvatarView avatar={shownAvatar(avatar, progress)} name={profile.name} size={56} />
          {own ? (
            <span className="small">Dein Profilbild zeigt {avatar.style === "image" ? "dein Foto" : "deine Initialen"}. Das Outfit siehst du beim Fahren.
              <button className="btn sm" onClick={() => onChange({ ...profile, avatar: { ...avatar, style: "rider", rider } })}>Fahrer als Profilbild</button></span>
          ) : <span className="muted small">So sehen dich auch die anderen in der Community{avatar.style === "rider" ? "" : " – sobald du etwas anziehst"}.</span>}
        </div>
        <button className="btn" onClick={() => wear({ ...randomRider(Math.random, level), skin: rider.skin, special: undefined })}>🎲 Zufalls-Outfit</button>
      </section>

      <section className="panel wr-racks">
        <div className="wr-tabs" role="tablist" aria-label="Kleidungsstück">
          {PARTS.map((p) => <button key={p.id} role="tab" aria-selected={part === p.id} className={`filter ${part === p.id ? "on" : ""}`} onClick={() => setPart(p.id)}><span aria-hidden>{p.icon}</span> {p.label}</button>)}
        </div>

        {part === "jersey" && (
          <>
            <h3>Sondertrikots <span className="muted small">verdien sie dir</span></h3>
            <ul className="wr-grid">
              {SPECIAL_JERSEYS.map((j) => (
                <Item key={j.id} name={j.name} hint={j.hint} ok={j.unlocked(progress)} on={worn.special === j.id} progress={j.progress(progress)} onPick={() => wear({ special: worn.special === j.id ? undefined : j.id })}>
                  <AvatarView avatar={{ style: "rider", color: avatar.color, rider: { ...worn, ...j.look } }} name="" size={56} />
                </Item>
              ))}
            </ul>
            <h3>Eigenes Trikot</h3>
            <div className="ab-rider">
              <div className="ab-row"><span>Farbe</span><Swatches value={rider.jersey} colors={KIT_COLORS} onPick={(c) => wear({ jersey: c, special: undefined })} label="Trikotfarbe" level={level} /></div>
              <div className="ab-row"><span>Muster</span>
                <div className="picker" role="group" aria-label="Muster">
                  {PATTERNS.map((p) => patternUnlocked(p.id, level)
                    ? <button key={p.id} className={`chip-btn ${rider.pattern === p.id && !worn.special ? "on" : ""}`} onClick={() => wear({ pattern: p.id, special: undefined })}>{p.label}</button>
                    : <button key={p.id} className="chip-btn locked" disabled title={`ab Level ${PATTERN_LEVEL[p.id]}`}>🔒 {p.label} <small>L{PATTERN_LEVEL[p.id]}</small></button>)}
                </div>
              </div>
              {rider.pattern !== "plain" && <div className="ab-row"><span>Akzent</span><Swatches value={rider.accent} colors={KIT_COLORS} onPick={(c) => wear({ accent: c, special: undefined })} label="Akzentfarbe" level={level} /></div>}
            </div>
          </>
        )}

        {part === "glasses" && (
          <ul className="wr-grid">
            <Item name="Ohne Brille" hint="Freier Blick" ok on={!worn.glasses} onPick={() => wear({ glasses: false })}><AvatarView avatar={{ style: "rider", color: avatar.color, rider: { ...worn, glasses: false } }} name="" size={64} /></Item>
            {GLASSES.map((g) => (
              <Item key={g.id} name={g.label} hint={free(g.level) ? g.hint : `ab Level ${g.level}`} ok={free(g.level)} on={glassesId === g.id} progress={level / g.level} onPick={() => wear({ glasses: true, glassesStyle: g.id })}>
                <AvatarView avatar={{ style: "rider", color: avatar.color, rider: { ...worn, glasses: true, glassesStyle: g.id } }} name="" size={64} />
              </Item>
            ))}
          </ul>
        )}

        {part === "socks" && (
          <ul className="wr-grid">
            {SOCKS.map((s) => (
              <Item key={s.id} name={s.label} hint={free(s.level) ? s.hint : `ab Level ${s.level}`} ok={free(s.level)} on={socksId === s.id} progress={level / s.level} onPick={() => wear({ socks: s.id })}><SocksSvg id={s.id} height={54} /></Item>
            ))}
          </ul>
        )}

        {part === "helmet" && (
          <div className="ab-rider"><div className="ab-row"><span>Farbe</span><Swatches value={rider.helmet} colors={KIT_COLORS} onPick={(c) => wear({ helmet: c })} label="Helmfarbe" level={level} /></div></div>
        )}

        {next.length > 0 && <p className="muted small ab-next">Als Nächstes: {next.map((u) => `${u.icon} ${u.label} (Level ${u.level})`).join(" · ")}</p>}
      </section>
    </div>
  );
}

function Item({ name, hint, ok, on, progress, onPick, children }: { name: string; hint: string; ok: boolean; on: boolean; progress?: number; onPick: () => void; children: React.ReactNode }) {
  return (
    <li className={`${ok ? "ok" : "locked"} ${on ? "on" : ""}`}>
      <button disabled={!ok} onClick={onPick} aria-pressed={on} aria-label={`${name}${ok ? "" : " (gesperrt)"}`} title={hint}>
        <span className="wr-pic">{children}{!ok && <span className="lock" aria-hidden>🔒</span>}</span>
        <b>{name}</b>
        <small>{on ? "getragen ✓" : hint}</small>
        {!ok && progress !== undefined && <span className="mini-bar"><i style={{ width: `${Math.round(Math.min(1, progress) * 100)}%` }} /></span>}
      </button>
    </li>
  );
}
