// Startet den Community-Server lokal: baut dist/server.mjs und startet ihn (Argumente werden durchgereicht, z. B. "invite").
import { spawn } from "node:child_process";
import { bundle } from "./build.mjs";
const child = spawn(process.execPath, [bundle, ...process.argv.slice(2)], { stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 0));
