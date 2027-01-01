import { COLOR_LEVEL, CUSTOM_COLOR_LEVEL, colorUnlocked } from "@rideapp/core";

/** Farbauswahl; mit `level` sind Sonderfarben und das Farbrad erst ab ihrem Level waehlbar. */
export function Swatches({ value, colors, onPick, label, level }: { value: string; colors: readonly string[]; onPick: (c: string) => void; label: string; level?: number }) {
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
