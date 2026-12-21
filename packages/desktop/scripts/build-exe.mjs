// Baut release/RideApp.exe (Windows) bzw. release/RideApp – eine einzelne Datei mit Node, Dienst und Web-App.
// Technik: Node.js Single Executable Applications (https://nodejs.org/api/single-executable-applications.html)
import { copyFileSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync, chmodSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative, sep } from "node:path";
import { appDist, buildApp, bundleServer, pkgDir, run, serverBundle } from "./common.mjs";

const major = Number(process.versions.node.split(".")[0]);
if (major < 22) throw new Error(`Node >= 22 nötig (aktuell ${process.versions.node})`);

buildApp(true);
await bundleServer();

const files = [];
const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : files.push(p); } };
walk(appDist);
const assets = Object.fromEntries(files.map((f) => [`app/${relative(appDist, f).split(sep).join("/")}`, f]));
console.log(`> Bette ${files.length} App-Dateien ein`);

const out = join(pkgDir, "release");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const blob = join(pkgDir, "dist", "sea-prep.blob");
const cfg = join(pkgDir, "dist", "sea-config.json");
writeFileSync(cfg, JSON.stringify({ main: serverBundle, output: blob, disableExperimentalSEAWarning: true, useSnapshot: false, useCodeCache: false, assets }, null, 2));
run(process.execPath, ["--experimental-sea-config", cfg], { shell: false });

const exe = join(out, process.platform === "win32" ? "RideApp.exe" : "RideApp");
copyFileSync(process.execPath, exe);
if (process.platform !== "win32") chmodSync(exe, 0o755);
const postject = createRequire(import.meta.url).resolve("postject/dist/cli.js");
const pjArgs = [postject, exe, "NODE_SEA_BLOB", blob, "--sentinel-fuse", "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2"];
if (process.platform === "darwin") pjArgs.push("--macho-segment-name", "NODE_SEA");
run(process.execPath, pjArgs, { shell: false });
console.log(`\nFertig: ${exe}`);
