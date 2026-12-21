// Startet RideApp lokal aus dem Repository: baut App + Dienst und startet ihn.
//   pnpm desktop            (baut die App nur, wenn noch kein Build existiert)
//   pnpm desktop --rebuild  (baut die App neu)
import { spawn } from "node:child_process";
import { buildApp, bundleServer, serverBundle } from "./common.mjs";

const args = process.argv.slice(2);
buildApp(args.includes("--rebuild"));
await bundleServer();
const child = spawn(process.execPath, [serverBundle, ...args.filter((a) => a !== "--rebuild")], { stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 0));
