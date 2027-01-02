// App-Symbol in allen Groessen erzeugen: App-Fenster (Favicon), EXE (rideapp.ico) und Handy-Ansicht (Startbildschirm).
// Aufruf: pnpm icons   – braucht Chrome. Die Ergebnisse liegen im Repo; nur nach einer Aenderung am Motiv noetig.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// Motiv: ein Laufrad als Leistungsanzeige in den Zonenfarben, darin Berg und Strasse
const ZONES = ["#3da5ff", "#2fd08a", "#ffd23f", "#ff8c3a", "#ff4d5e"];
const at = (deg, r) => { const a = ((deg - 90) * Math.PI) / 180; return `${(256 + r * Math.cos(a)).toFixed(1)} ${(256 + r * Math.sin(a)).toFixed(1)}`; };
const arc = (from, to, r) => `M${at(from, r)}A${r} ${r} 0 0 1 ${at(to, r)}`;

/** small: fuer 16–32 px (dicker, ohne Strasse). full: Flaeche bis zum Rand (Handy schneidet selbst rund zu). */
export function icon({ small = false, full = false, scale = 1 } = {}) {
  const w = small ? 62 : 42, r = small ? 186 : 180, span = 264 / ZONES.length, gap = small ? 0 : 7;
  const ring = ZONES.map((c, i) => `<path d="${arc(-132 + i * span + (i ? gap / 2 : 0), -132 + (i + 1) * span - (i < 4 ? gap / 2 : 0), r)}" fill="none" stroke="${c}" stroke-width="${w}"/>`).join("");
  const caps = [[-132, ZONES[0]], [132, ZONES[4]]].map(([d, c]) => { const [x, y] = at(d, r).split(" "); return `<circle cx="${x}" cy="${y}" r="${w / 2}" fill="${c}"/>`; }).join("");
  // Berge und Strasse liegen im Inneren des Laufrads (Kreisausschnitt)
  const inner = small
    ? `<path d="M60 440 L232 158 Q256 122 280 158 L452 440Z" fill="#fff"/>`
    : `<path d="M230 440 L332 214 Q346 190 360 214 L470 440Z" fill="#6fa8ff"/><path d="M70 440 L214 164 Q234 130 254 164 L398 440Z" fill="url(#m)"/>`
      + `<path d="M150 440 C186 384 306 372 292 334 C280 306 200 308 212 270 C220 246 246 240 236 196 C258 240 252 262 254 276 C282 292 336 300 340 340 C344 382 306 396 304 440Z" fill="#101a30"/>`
      + `<path d="M226 424 C244 386 320 376 316 338 C312 308 232 306 234 274" fill="none" stroke="#ffd23f" stroke-width="8" stroke-dasharray="21 16" stroke-linecap="round"/>`;
  const mountain = `<clipPath id="c"><circle cx="256" cy="256" r="${small ? 146 : 147}"/></clipPath><g clip-path="url(#c)">${inner}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#22386b"/><stop offset="1" stop-color="#090e1a"/></linearGradient><linearGradient id="m" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#c3dafc"/></linearGradient></defs>`
    + `<rect width="512" height="512" rx="${full ? 0 : 116}" fill="url(#b)"/><g transform="translate(256 256) scale(${scale * 1.08}) translate(-256 -248)">${mountain}${ring}${caps}</g></svg>\n`;
}

/** ICO aus PNGs (Windows ab Vista) */
function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let off = head.length;
  pngs.forEach(({ size, data }, i) => {
    const p = 6 + 16 * i; head[p] = head[p + 1] = size % 256; head.writeUInt16LE(1, p + 4); head.writeUInt16LE(32, p + 6); head.writeUInt32LE(data.length, p + 8); head.writeUInt32LE(off, p + 12); off += data.length;
  });
  return Buffer.concat([head, ...pngs.map((p) => p.data)]);
}

const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 600, height: 600 } });
const png = async (size, o = {}) => {
  await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${icon({ small: size <= 32, ...o })}`);
  return page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
};
const save = (path, data) => { const f = join(root, path); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, data); console.log(path); };
save("packages/app/public/icon.svg", icon());
save("packages/app/public/icon-32.png", await png(32));
save("packages/app/public/icon-256.png", await png(256));
const sizes = [];
for (const size of [16, 20, 24, 32, 40, 48, 64, 128, 256]) sizes.push({ size, data: await png(size) });
save("packages/desktop/assets/rideapp.ico", ico(sizes));
save("server/web/icon.svg", icon());
save("server/web/icon-180.png", await png(180, { full: true, scale: 0.92 }));
save("server/web/icon-192.png", await png(192));
save("server/web/icon-512.png", await png(512));
save("server/web/icon-maskable-512.png", await png(512, { full: true, scale: 0.76 }));
if (process.argv[2]) { // Kontaktbogen zum Ansehen
  const im = async (s, o, show = s) => `<img width="${show}" height="${show}" src="data:image/png;base64,${(await png(s, o)).toString("base64")}">`;
  const html = [await im(512, {}, 400), await im(180, { full: true, scale: 0.92 }), await im(64), await im(48), await im(32), await im(24), await im(16)].join(" ");
  await page.setViewportSize({ width: 1000, height: 420 }); await page.setContent(`<body style="background:#ddd">${html}`); await page.screenshot({ path: process.argv[2] });
}
await browser.close();
