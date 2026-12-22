// Buendelt den Community-Server in eine einzelne Datei (dist/server.mjs) – zum Starten und zum Deployen.
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const bundle = join(root, "dist", "server.mjs");
await build({ entryPoints: [join(root, "src", "main.ts")], bundle: true, platform: "node", format: "esm", target: "node22", outfile: bundle, logLevel: "warning" });
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) console.log(`Gebaut: ${bundle}`);
