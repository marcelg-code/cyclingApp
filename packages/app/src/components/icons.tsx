import type { SVGProps } from "react";

/** Schlichte Linien-Icons (24×24, currentColor). */
const I = ({ children, ...p }: SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden {...p}>{children}</svg>
);

export const IconHeart = (p: SVGProps<SVGSVGElement>) => <I {...p}><path d="M12 20s-7-4.4-9-9.2C1.8 7.6 3.9 4.5 7.1 4.5c2 0 3.3 1.1 4.9 3 1.6-1.9 2.9-3 4.9-3 3.2 0 5.3 3.1 4.1 6.3C19 15.6 12 20 12 20z" fill="currentColor" stroke="none" /></I>;
export const IconCadence = (p: SVGProps<SVGSVGElement>) => <I {...p}><circle cx="12" cy="12" r="3" /><path d="M12 9V4M12 4l3 2" /><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" /></I>;
export const IconSpeed = (p: SVGProps<SVGSVGElement>) => <I {...p}><path d="M4 17a8 8 0 1 1 16 0" /><path d="M12 17l4.5-6" /><circle cx="12" cy="17" r="1.3" fill="currentColor" /></I>;
export const IconClock = (p: SVGProps<SVGSVGElement>) => <I {...p}><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2M9 2h6" /></I>;
export const IconFlame = (p: SVGProps<SVGSVGElement>) => <I {...p}><path d="M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.3 2.4-5.4 3.6-8.3.4 1.9 1.3 3 2.4 3.6-.2-2.8.8-5.3 3-7.1-.3 3.6 4 5.6 4 11.4 0 3.8-2.7 6.6-6.5 6.6z" fill="currentColor" stroke="none" /></I>;
export const IconDrop = (p: SVGProps<SVGSVGElement>) => <I {...p}><path d="M12 3s6 6.6 6 11a6 6 0 0 1-12 0c0-4.4 6-11 6-11z" fill="currentColor" stroke="none" /></I>;
export const IconRoute = (p: SVGProps<SVGSVGElement>) => <I {...p}><circle cx="6" cy="18" r="2" /><circle cx="18" cy="6" r="2" /><path d="M8 18h6a3 3 0 0 0 0-6h-4a3 3 0 0 1 0-6h6" /></I>;
export const IconMountain = (p: SVGProps<SVGSVGElement>) => <I {...p}><path d="M3 20l6.5-11 4 6 2.5-3.5L21 20z" /></I>;
export const IconBolt = (p: SVGProps<SVGSVGElement>) => <I {...p}><path d="M13 2L4 14h7l-1 8 9-12h-7z" fill="currentColor" stroke="none" /></I>;
export const IconLink = (p: SVGProps<SVGSVGElement>) => <I {...p}><path d="M7 8l10 8-5 4V4l5 4L7 16" /></I>;
export const IconTrainer = (p: SVGProps<SVGSVGElement>) => <I {...p}><circle cx="17" cy="15" r="4" /><path d="M3 20h10M6 20l3-9h4l4 4M9 11l-1-4h3" /></I>;
export const IconGamepad = (p: SVGProps<SVGSVGElement>) => <I {...p}><rect x="2.5" y="7" width="19" height="10" rx="5" /><path d="M7 10v4M5 12h4" /><circle cx="15.5" cy="11" r="0.9" fill="currentColor" /><circle cx="17.5" cy="13.2" r="0.9" fill="currentColor" /></I>;
/** Chili fuer die Anstrengungs-Bewertung (1–5). */
export const IconChili = ({ on, ...p }: SVGProps<SVGSVGElement> & { on?: boolean }) => (
  <svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden {...p}>
    <path d="M7.5 9.2c1.6-1.5 4.4-1.6 6.2-.1 2.6 2.1 3.3 6.4 6.8 9.6-4.6.9-9.4-.6-12.3-3.6-1.9-2-2.3-4.4-.7-5.9z"
      fill={on ? "#e5304a" : "none"} stroke={on ? "#b3192f" : "#4a5572"} strokeWidth={1.4} strokeLinejoin="round" />
    <path d="M9.3 8.6c-.2-1.7.6-3 2.2-3.6M11.5 5c.7-.4 1.5-.5 2.2-.2" fill="none" stroke={on ? "#33d17a" : "#4a5572"} strokeWidth={1.6} strokeLinecap="round" />
  </svg>
);

export const IconBike = (p: SVGProps<SVGSVGElement>) => <I {...p}><circle cx="5.5" cy="16.5" r="3.5" /><circle cx="18.5" cy="16.5" r="3.5" /><path d="M5.5 16.5l4-8h6l3 8M9.5 8.5l3 8h-7M14 5h3l-1.5 3.5" /></I>;

export const IconStar = ({ filled, ...p }: SVGProps<SVGSVGElement> & { filled?: boolean }) => (
  <I {...p}><path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6-4.5-4.2 6.1-.8z" fill={filled ? "currentColor" : "none"} /></I>
);
