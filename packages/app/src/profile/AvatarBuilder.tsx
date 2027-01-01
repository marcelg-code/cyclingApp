import { useState } from "react";
import { DEFAULT_RIDER, SKIN_TONES, shownAvatar, type Avatar, type AvatarStyle, type RideRecord, type UserProfile } from "@rideapp/core";
import { AvatarView, resizeImage } from "../components/Avatar";
import { Segmented } from "../components/ui";
import { Swatches } from "../components/Swatches";

const EMOJIS = ["🚴", "🚵", "🦊", "🐻", "🐺", "🦅", "🐢", "🐇", "⚡", "🔥", "🏔️", "🥨", "🦁", "🐼", "🚀", "🌟"];
const BG = ["#3da5ff", "#33d17a", "#f6d32d", "#ff8519", "#e5304a", "#c45bff", "#8d99b3", "#0ea5a4", "#1f2937"];
const STYLES: { id: AvatarStyle; label: string }[] = [{ id: "rider", label: "Fahrer" }, { id: "emoji", label: "Emoji" }, { id: "initials", label: "Initialen" }, { id: "image", label: "Foto" }];

import { useAvatarProgress } from "./useAvatarProgress";

/** Profilbild: gezeichneter Fahrer, Emoji, Initialen oder eigenes Foto. Das Outfit haengt in der Garage (Umkleide). */
export function AvatarBuilder({ profile, rides, onChange, onOpenWardrobe }: { profile: UserProfile; rides: RideRecord[]; onChange: (p: UserProfile) => void; onOpenWardrobe?: () => void }) {
  const avatar: Avatar = profile.avatar ?? { emoji: "🚴", color: "#3da5ff" };
  const style = avatar.style ?? "emoji";
  const rider = avatar.rider ?? DEFAULT_RIDER;
  const progress = useAvatarProgress(rides);
  const [err, setErr] = useState<string | null>(null);
  const set = (a: Partial<Avatar>) => onChange({ ...profile, avatar: { ...avatar, ...a } });
  const shown = shownAvatar({ ...avatar, style }, progress);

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
          <div className="ab-row"><span>Hautton</span><Swatches value={rider.skin} colors={SKIN_TONES} onPick={(c) => set({ style: "rider", rider: { ...rider, skin: c } })} label="Hautton" /></div>
          {onOpenWardrobe && <div className="ab-row"><span>Outfit</span><button className="btn sm" onClick={onOpenWardrobe}>👕 Trikot, Brille und Socken in der Garage</button></div>}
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
