import { useMemo } from "react";
import qrcode from "qrcode-generator";

/** Module eines QR-Codes als SVG-Pfad (Kaestchen 1 × 1, Rand 4 Module wie im Standard gefordert) */
export function qrPath(text: string): { size: number; d: string } {
  const qr = qrcode(0, "M"); // kleinste passende Groesse, Fehlerkorrektur 15 %
  qr.addData(text, "Byte");
  qr.make();
  const n = qr.getModuleCount();
  let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
  return { size: n + 8, d };
}

/** QR-Code, lokal gezeichnet – der Inhalt verlaesst den Rechner nicht. Immer dunkel auf weiss, sonst scannen viele Kameras nicht. */
export function QrCode({ text, label }: { text: string; label: string }) {
  const { size, d } = useMemo(() => qrPath(text), [text]);
  return <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges"><rect width={size} height={size} fill="#fff" /><path d={d} fill="#0a0f1b" /></svg>;
}
