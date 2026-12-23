// Buendelt den Community-Server samt Web-Ansicht in eine einzelne Datei (dist/server.mjs) – zum Starten und zum Deployen.
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { buildWebAssets } from "./web.mjs";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const bundle = join(root, "dist", "server.mjs");
const web = await buildWebAssets();
await build({ entryPoints: [join(root, "src", "main.ts")], bundle: true, platform: "node", format: "esm", target: "node22", outfile: bundle, logLevel: "warning",
  define: { __RIDEAPP_WEB__: JSON.stringify(web) } });
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) console.log(`Gebaut: ${bundle} (Web-Ansicht ${Math.round((web.js.length + web.css.length + web.html.length) / 1024)} kB)`);
