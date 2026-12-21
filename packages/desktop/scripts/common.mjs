import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

export const here = dirname(fileURLToPath(import.meta.url));
export const pkgDir = resolve(here, "..");
export const appDist = resolve(pkgDir, "..", "app", "dist");
export const serverBundle = join(pkgDir, "dist", "rideapp-server.cjs");

export function run(cmd, args, opts = {}) {
  const shell = opts.shell ?? process.platform === "win32";
  // Mit Shell (noetig fuer pnpm.cmd unter Windows) als ein String – alle Argumente sind feste Konstanten
  const r = shell ? spawnSync([cmd, ...args].join(" "), { stdio: "inherit", ...opts, shell: true }) : spawnSync(cmd, args, { stdio: "inherit", ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} fehlgeschlagen (${r.status})`);
}

/** Baut die Web-App (packages/app/dist). */
export function buildApp(force = false) {
  if (!force && existsSync(join(appDist, "index.html"))) return;
  console.log("> Baue Web-App …");
  run("pnpm", ["--filter", "@rideapp/app", "build"], { cwd: resolve(pkgDir, "..", "..") });
}

/** Buendelt den lokalen Dienst zu einer einzelnen CommonJS-Datei (Voraussetzung fuer Node SEA). */
export async function bundleServer() {
  console.log("> Bündle lokalen Dienst …");
  await build({
    entryPoints: [join(pkgDir, "src", "main.ts")],
    outfile: serverBundle, bundle: true, platform: "node", format: "cjs", target: "node22",
    legalComments: "none", logLevel: "warning",
  });
}
