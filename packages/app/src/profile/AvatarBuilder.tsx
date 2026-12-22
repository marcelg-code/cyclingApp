import { useMemo, useState } from "react";
import {
  CUSTOM_COLOR_LEVEL, DEFAULT_RIDER, KIT_COLORS, PATTERNS, PATTERN_LEVEL, COLOR_LEVEL, SKIN_TONES, SPECIAL_JERSEYS, colorUnlocked, effectiveLook,
  levelFor, nextUnlocks, patternUnlocked, randomRider, totals,
  type Avatar, type AvatarProgress, type AvatarStyle, type RideRecord, type RiderLook, type UserProfile,
} from "@rideapp/core";
import { AvatarView, resizeImage } from "../components/Avatar";
import { Segmented } from "../components/ui";
import { useLiveQuery } from "../useLive";
import { db } from "../db";

const EMOJIS = ["🚴", "🚵", "🦊", "🐻", "🐺", "🦅", "🐢", "🐇", "⚡", "🔥", "🏔️", "🥨", "🦁", "🐼", "🚀", "🌟"];
const BG = ["#3da5ff", "#33d17a", "#f6d32d", "#ff8519", "#e5304a", "#c45bff", "#8d99b3", "#0ea5a4", "#1f2937"];
const STYLES: { id: AvatarStyle; label: string }[] = [{ id: "rider", label: "Fahrer" }, { id: "emoji", label: "Emoji" }, { id: "initials", label: "Initialen" }, { id: "image", label: "Foto" }];

export { useAvatarProgress } from "./useAvatarProgress";
import { useAvatarProgress } from "./useAvatarProgress";

/** Farbauswahl; mit `level` sind Sonderfarben und das Farbrad erst ab ihrem Level waehlbar. */
function Swatches({ value, colors, onPick, label, level }: { value: string; colors: readonly string[]; onPick: (c: string) => void; label: string; level?: number }) {
  const free = (c: string) => level === undefined || colorUnlocked(c, level);
  const custom = level === undefined || level >= CUSTOM_COLOR_LEVEL;
  return (
    <div className="picker" role="group" aria-label={label}>
      {colors.map((c) => free(c)
        ? <button key={c} className={`swatch-btn ${value === c ? "on" : ""}`} style={{ background: c }} onClick={() => onPick(c)} aria-label={`${label} ${c}`} aria-pressed={value === c} />
        : <button key={c} className="swatch-btn locked" style={{ background: c }} disabled aria-label={`${label} ${c} (ab Level ${COLOR_LEVEL[c]})`} title={`ab Level ${COLOR_LEVEL[c]}`}><span aria-hidden>🔒</span></button>)}
      {custom
        ? <input type="color" value={value} onChange={(e) => onPick(e.target.value)} aria-label={`${label}: eigene Farbe`} />
        : <span className="swatch-btn locked" title={`Eigene Farben ab Level ${CUSTOM_COLOR_LEVEL}`} aria-label={`${label}: eigene Farbe ab Level ${CUSTOM_COLOR_LEVEL}`}>🎨</span>}
    </div>
  );
}

/** Avatar bauen: Fahrer (mit freischaltbaren Trikots), Emoji, Initialen oder eigenes Foto. */
export function AvatarBuilder({ profile, rides, onChange }: { profile: UserProfile; rides: RideRecord[]; onChange: (p: UserProfile) => void }) {
  const avatar: Avatar = profile.avatar ?? { emoji: "🚴", color: "#3da5ff" };
  const style = avatar.style ?? "emoji";
  const rider = avatar.rider ?? DEFAULT_RIDER;
  const progress = useAvatarProgress(rides);
  const [err, setErr] = useState<string | null>(null);
  const set = (a: Partial<Avatar>) => onChange({ ...profile, avatar: { ...avatar, ...a } });
  const setRider = (r: Partial<RiderLook>) => set({ style: "rider", rider: { ...rider, ...r } });
  const shown: Avatar = { ...avatar, ...(style === "rider" ? { rider: effectiveLook(rider, progress) } : {}) };

  return (
    <div className="field avatar-builder">
      <span>Avatar</span>
      <div className="ab-top">
        <AvatarView avatar={shown} name={profile.name} size={96} />
        <div className="ab-side">
          <Segmented label="Avatar-Art" value={style} options={STYLES}
            onChange={(id) => set({ style: id, ...(id === "rider" && !avatar.rider ? { rider: DEFAULT_RIDER } : {}) })} />
          <span className="muted small">{style === "image" ? "Das Foto bleibt auf diesem Rechner – in der Community erscheinen deine Initialen." : "So sehen dich auch die anderen in der Community."}</span>
        </div>
      </div>

      {style === "emoji" && (
        <div className="picker" role="group" aria-label="Emoji">
          {EMOJIS.map((e) => <button key={e} className={avatar.emoji === e ? "on" : ""} onClick={() => set({ emoji: e })} aria-label={`Avatar ${e}`} aria-pressed={avatar.emoji === e}>{e}</button>)}
        </div>
      )}

      {style === "rider" && (
        <div className="ab-rider">
          <div className="ab-row"><span>Helm</span><Swatches value={rider.helmet} colors={KIT_COLORS} onPick={(c) => setRider({ helmet: c })} label="Helmfarbe" level={progress.level} /></div>
          <div className="ab-row"><span>Trikot</span><Swatches value={rider.jersey} colors={KIT_COLORS} onPick={(c) => setRider({ jersey: c, special: undefined })} label="Trikotfarbe" level={progress.level} /></div>
          <div className="ab-row"><span>Muster</span>
            <div className="picker" role="group" aria-label="Muster">
              {PATTERNS.map((p) => patternUnlocked(p.id, progress.level)
                ? <button key={p.id} className={`chip-btn ${rider.pattern === p.id && !rider.special ? "on" : ""}`} onClick={() => setRider({ pattern: p.id, special: undefined })}>{p.label}</button>
                : <button key={p.id} className="chip-btn locked" disabled title={`ab Level ${PATTERN_LEVEL[p.id]}`}>🔒 {p.label} <small>L{PATTERN_LEVEL[p.id]}</small></button>)}
            </div>
          </div>
          {rider.pattern !== "plain" && !rider.special && <div className="ab-row"><span>Akzent</span><Swatches value={rider.accent} colors={KIT_COLORS} onPick={(c) => setRider({ accent: c })} label="Akzentfarbe" level={progress.level} /></div>}
          <div className="ab-row"><span>Hautton</span><Swatches value={rider.skin} colors={SKIN_TONES} onPick={(c) => setRider({ skin: c })} label="Hautton" /></div>
          <div className="ab-row"><span>Brille</span>
            <label className="switch small"><input type="checkbox" role="switch" checked={rider.glasses} onChange={(e) => setRider({ glasses: e.target.checked })} /><span className="switch-ui" aria-hidden /><span>{rider.glasses ? "Sonnenbrille" : "ohne"}</span></label>
            <button className="btn sm" onClick={() => set({ style: "rider", rider: { ...randomRider(Math.random, progress.level), special: undefined } })}>🎲 Zufall</button>
          </div>
          {nextUnlocks(progress.level, 3).length > 0 && (
            <p className="muted small ab-next">Als Nächstes: {nextUnlocks(progress.level, 3).map((u) => `${u.icon} ${u.label} (Level ${u.level})`).join(" · ")}</p>
          )}
          <div className="ab-specials">
            <div className="dev-sub">Sondertrikots – verdien sie dir</div>
            <ul>
              {SPECIAL_JERSEYS.map((j) => {
                const ok = j.unlocked(progress);
                const on = rider.special === j.id;
                return (
                  <li key={j.id} className={`${ok ? "ok" : "locked"} ${on ? "on" : ""}`}>
                    <button disabled={!ok} onClick={() => setRider({ special: on ? undefined : j.id })} aria-pressed={on} aria-label={`${j.name}${ok ? "" : " (gesperrt)"}`} title={j.hint}>
                      <AvatarView avatar={{ style: "rider", color: avatar.color, rider: { ...rider, ...j.look } }} name="" size={44} />
                      {!ok && <span className="lock" aria-hidden>🔒</span>}
                    </button>
                    <b>{j.name}</b>
                    <small>{ok ? (on ? "getragen ✓" : "freigeschaltet") : j.hint}</small>
                    {!ok && <span className="mini-bar"><i style={{ width: `${Math.round(j.progress(progress) * 100)}%` }} /></span>}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}

      {style === "image" && (
        <div className="ab-photo">
          <label className="btn file-btn">{avatar.image ? "Anderes Foto wählen" : "Foto wählen"}
            <input type="file" accept="image/*" aria-label="Avatar-Foto wählen" onChange={async (e) => {
              const f = e.target.files?.[0]; e.target.value = "";
              if (!f) return;
              setErr(null);
              try { set({ style: "image", image: await resizeImage(f) }); } catch (x) { setErr((x as Error).message); }
            }} />
          </label>
          {avatar.image && <button className="btn sm" onClick={() => set({ image: undefined, style: "initials" })}>Foto entfernen</button>}
          {err && <span className="chip bad">{err}</span>}
        </div>
      )}

      <div className="ab-row"><span>Hintergrund</span><Swatches value={avatar.color} colors={BG} onPick={(c) => set({ color: c })} label="Hintergrundfarbe" /></div>
    </div>
  );
}
