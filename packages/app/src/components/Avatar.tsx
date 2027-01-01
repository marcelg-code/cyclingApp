import { createElement, useId, type ReactNode } from "react";
import { initials, riderBust, riderFigure, sockShapes, socksById, type Art, type Avatar, type RiderLook, type Shape } from "@rideapp/core";

/** Formenliste aus core (`avatarArt.ts`) als SVG */
function shapes(list: readonly Shape[], id: string): ReactNode[] {
  return list.map((s, i) => createElement(s.t, { key: i, ...s.a, ...(s.clip ? { clipPath: `url(#${id}-${s.clip})` } : {}) }, ...(s.c ? shapes(s.c, id) : [])));
}
function ArtSvg({ art, className, width, height }: { art: Art; className?: string; width?: number; height?: number }) {
  const id = `a${useId().replace(/[^A-Za-z0-9_-]/g, "")}`;
  return (
    <svg viewBox={art.viewBox} width={width} height={height} role="img" aria-hidden className={className}>
      <defs>{Object.entries(art.clips).map(([k, s]) => <clipPath key={k} id={`${id}-${k}`}>{shapes([s], id)}</clipPath>)}</defs>
      {shapes(art.shapes, id)}
    </svg>
  );
}

/** Gezeichneter Fahrer (Kopf und Schultern): Helm, Brille, Trikot mit Muster. */
export const RiderSvg = ({ look, bg, size }: { look: RiderLook; bg: string; size: number }) => <ArtSvg art={riderBust(look, bg)} width={size} height={size} className="rider-svg" />;
/** Ganze Figur mit Hose, Socken und Schuhen */
export const RiderFigure = ({ look, className = "" }: { look: RiderLook; className?: string }) => <ArtSvg art={riderFigure(look)} className={`rider-figure ${className}`} />;
/** Ein Paar Socken fuer die Auswahl */
export const SocksSvg = ({ id, height = 46 }: { id: string; height?: number }) => (
  <ArtSvg height={height} width={height * (36 / 30)} art={{ viewBox: "0 0 36 30", clips: { s: { t: "rect", a: { x: 0, y: 0, width: 14, height: 28, rx: 2 } } },
    shapes: ([-1, 1] as const).map((side) => ({ t: "g" as const, a: { transform: `translate(${side < 0 ? 2 : 20} 1)` }, c: [{ t: "g" as const, a: {}, clip: "s", c: sockShapes(socksById(id), side) }] })) }} />
);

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
