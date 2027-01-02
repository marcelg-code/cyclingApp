// Baut die Web-Ansicht (Handy/Browser) zu Zeichenketten, die in den Server eingebettet werden.
import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const web = join(dirname(fileURLToPath(import.meta.url)), "..", "web");

/** @returns {Promise<{ html: string; js: string; css: string; icon: string; manifest: string; png: Record<string, string> }>} png = Bilder als Base64 */
export async function buildWebAssets() {
  const r = await build({ entryPoints: [join(web, "app.ts")], bundle: true, format: "iife", target: "es2020", minify: true, write: false, logLevel: "warning", legalComments: "none" });
  const read = (f) => readFile(join(web, f), "utf8");
  const manifest = await read("manifest.webmanifest");
  const png = Object.fromEntries(await Promise.all(["icon-180.png", "icon-192.png", "icon-512.png", "icon-maskable-512.png"].map(async (f) => [f, (await readFile(join(web, f))).toString("base64")])));
  JSON.parse(manifest); // muss gueltiges JSON sein
  return { html: await read("index.html"), js: r.outputFiles[0].text, css: await read("app.css"), icon: await read("icon.svg"), manifest, png };
}
