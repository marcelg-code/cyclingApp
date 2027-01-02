// Baut release/RideApp.exe (Windows) bzw. release/RideApp – eine einzelne Datei mit Node, Dienst und Web-App.
// Technik: Node.js Single Executable Applications (https://nodejs.org/api/single-executable-applications.html)
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, chmodSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative, resolve, sep } from "node:path";
import { NtExecutable, NtExecutableResource, Data, Resource } from "resedit";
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

// --out <Ordner>: woanders ablegen, z. B. waehrend die RideApp aus release/ gerade laeuft (dort wird nichts geloescht)
const o = process.argv.indexOf("--out");
const out = o > 0 && process.argv[o + 1] ? resolve(process.argv[o + 1]) : join(pkgDir, "release");
if (o < 0) rmSync(out, { recursive: true, force: true });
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
// Windows: eigenes Symbol und eigene Angaben (Explorer, Taskleiste, Task-Manager) statt der von Node.js.
// Erst nach dem Einbetten (sonst meldet postject eine beschaedigte Relokation). Die Node-Signatur gilt fuer die veraenderte
// Datei ohnehin nicht mehr und wird entfernt.
if (process.platform === "win32") {
  const version = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8")).version;
  const pe = NtExecutable.from(readFileSync(exe), { ignoreCert: true }), res = NtExecutableResource.from(pe);
  const ico = Data.IconFile.from(readFileSync(join(pkgDir, "assets", "rideapp.ico")));
  const groups = Resource.IconGroupEntry.fromEntries(res.entries);
  for (const g of groups.length ? groups : [{ id: 1, lang: 1033 }]) Resource.IconGroupEntry.replaceIconsForResource(res.entries, g.id, g.lang, ico.icons.map((i) => i.data));
  const info = Resource.VersionInfo.fromEntries(res.entries)[0] ?? Resource.VersionInfo.createEmpty();
  const lang = info.getAllLanguagesForStringValues()[0] ?? { lang: 1033, codepage: 1200 };
  const [a, b, c] = version.split(".").map(Number);
  info.setFileVersion(a, b, c, 0, lang.lang); info.setProductVersion(a, b, c, 0, lang.lang);
  info.setStringValues(lang, { ProductName: "RideApp", FileDescription: "RideApp", InternalName: "RideApp", OriginalFilename: "RideApp.exe", CompanyName: "RideApp", LegalCopyright: "Enthält Node.js (MIT-Lizenz)", FileVersion: version, ProductVersion: version });
  info.outputToResourceEntries(res.entries);
  res.outputResource(pe);
  writeFileSync(exe, Buffer.from(pe.generate()));
}
console.log(`\nFertig: ${exe}`);
