import { useId } from "react";
import { initials, type Avatar, type RiderLook } from "@rideapp/core";

const RAINBOW = ["#3da5ff", "#e5304a", "#1f2937", "#f6d32d", "#22c55e"];

/** Gezeichneter Fahrer (SVG): Helm, Brille, Trikot mit Muster. */
export function RiderSvg({ look, bg, size }: { look: RiderLook; bg: string; size: number }) {
  const id = useId().replace(/:/g, "");
  const clip = `jersey-${id}`, round = `round-${id}`;
  const p = look.pattern;
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} role="img" aria-hidden className="rider-svg">
      <defs>
        <clipPath id={round}><circle cx="32" cy="32" r="32" /></clipPath>
        <clipPath id={clip}><path d="M6 64 C8 48 18 42 32 42 C46 42 56 48 58 64 Z" /></clipPath>
      </defs>
      <g clipPath={`url(#${round})`}>
        <rect width="64" height="64" fill={bg} />
        {/* Trikot */}
        <path d="M6 64 C8 48 18 42 32 42 C46 42 56 48 58 64 Z" fill={look.jersey} />
        <g clipPath={`url(#${clip})`}>
          {p === "stripes" && <><rect x="20" y="40" width="5" height="26" fill={look.accent} /><rect x="39" y="40" width="5" height="26" fill={look.accent} /></>}
          {p === "band" && <rect x="0" y="50" width="64" height="6" fill={look.accent} />}
          {p === "chevron" && <path d="M8 46 L32 58 L56 46 L56 52 L32 64 L8 52 Z" fill={look.accent} />}
          {p === "dots" && [[16, 52], [28, 48], [40, 52], [50, 58], [22, 60], [36, 60], [12, 60], [46, 47]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="2.6" fill={look.accent} />)}
          {p === "rainbow" && RAINBOW.map((c, i) => <rect key={c} x="0" y={49 + i * 2.2} width="64" height="2.2" fill={c} />)}
          <path d="M26 42 L32 50 L38 42" fill="none" stroke="#0006" strokeWidth="1.4" />
        </g>
        {/* Hals und Gesicht */}
        <rect x="28" y="36" width="8" height="8" rx="3" fill={look.skin} />
        <ellipse cx="32" cy="29" rx="10.5" ry="11.5" fill={look.skin} />
        {/* Helm */}
        <path d="M19.5 27 C19.5 15 26 11 32 11 C38 11 44.5 15 44.5 27 C40 24.5 24 24.5 19.5 27 Z" fill={look.helmet} />
        <path d="M27 14 L28 22 M32 12.5 L32 21.5 M37 14 L36 22" stroke="#ffffff55" strokeWidth="1.6" strokeLinecap="round" />
        {/* Brille oder Augen */}
        {look.glasses
          ? <><rect x="22" y="27" width="20" height="5.5" rx="2.7" fill="#111827" /><rect x="24" y="28" width="6" height="1.6" rx=".8" fill="#ffffff55" /></>
          : <><circle cx="28" cy="30" r="1.3" fill="#1f2937" /><circle cx="36" cy="30" r="1.3" fill="#1f2937" /></>}
        <path d="M28.5 35.5 Q32 37.8 35.5 35.5" fill="none" stroke="#7c4a2d" strokeWidth="1.3" strokeLinecap="round" />
      </g>
    </svg>
  );
}

/**
 * Einheitliche Avatar-Darstellung: Foto, Fahrer, Initialen oder Emoji.
 * `avatar` darf auch die Community-Variante sein (ohne Foto).
 */
export function AvatarView({ avatar, name, size = 40, className = "" }: { avatar?: Partial<Avatar> & { color?: string }; name: string; size?: number; className?: string }) {
  const color = avatar?.color ?? "#3da5ff";
  const style = avatar?.style ?? "emoji";
  const box = { width: size, height: size, fontSize: size * 0.5 };
  if (style === "image" && avatar?.image?.startsWith("data:image/")) {
    return <img className={`avatar-img ${className}`} src={avatar.image} alt="" width={size} height={size} style={{ width: size, height: size }} />;
  }
  if (style === "rider" && avatar?.rider) return <span className={`avatar avatar-rider ${className}`} style={box} aria-hidden><RiderSvg look={avatar.rider} bg={color} size={size} /></span>;
  if (style === "initials" || style === "image") {
    return <span className={`avatar avatar-initials ${className}`} style={{ ...box, background: color, fontSize: size * 0.4 }} aria-hidden>{initials(name)}</span>;
  }
  return <span className={`avatar ${className}`} style={{ ...box, background: color }} aria-hidden>{avatar?.emoji || initials(name).slice(0, 1)}</span>;
}

/** Foto verkleinern und zuschneiden (quadratisch, 160 px, JPEG) – bleibt lokal. */
export async function resizeImage(file: Blob, size = 160): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Bitte eine Bilddatei wählen (JPG, PNG, WebP)");
  if (file.size > 15 * 1024 * 1024) throw new Error("Bild zu groß (max. 15 MB)");
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("Bild konnte nicht gelesen werden"));
      i.src = url;
    });
    const c = document.createElement("canvas");
    c.width = size; c.height = size;
    const ctx = c.getContext("2d");
    if (!ctx) throw new Error("Bildbearbeitung nicht verfügbar");
    const s = Math.min(img.naturalWidth, img.naturalHeight);
    ctx.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
    return c.toDataURL("image/jpeg", 0.85);
  } finally { URL.revokeObjectURL(url); }
}
