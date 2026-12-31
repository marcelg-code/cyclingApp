import { resolve } from "node:path";
import { APP_NAME, APP_VERSION, DEFAULT_PORT, dataDir, origin } from "./config";
import { defaultProtector } from "./secrets";
import { startServer } from "./server";
import { DirSource, SeaSource, isSea } from "./static";
import { openAppWindow, openPlan, planLaunch } from "./browser";
import { browserDir, markMoved } from "./move";

interface Args { port: number; open: boolean; appDir: string | null }

function parseArgs(argv: string[]): Args {
  const a: Args = { port: DEFAULT_PORT, open: true, appDir: null };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i]!;
    if (v === "--no-browser") a.open = false;
    else if (v === "--port") a.port = Number(argv[++i]);
    else if (v === "--app-dir") a.appDir = argv[++i] ?? null;
  }
  if (!Number.isInteger(a.port) || a.port < 1024 || a.port > 65535) throw new Error("Ungueltiger Port");
  return a;
}

/** Laeuft auf dem Port bereits eine RideApp? Dann nur das Fenster oeffnen. */
async function alreadyRunning(port: number): Promise<boolean> {
  try {
    const r = await fetch(`${origin(port)}/api/ping`, { signal: AbortSignal.timeout(1500) });
    return r.ok && ((await r.json()) as { app?: string }).app === APP_NAME;
  } catch { return false; }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const url = `${origin(args.port)}/`;
  console.log(`${APP_NAME} ${APP_VERSION}`);

  if (await alreadyRunning(args.port)) {
    console.log("Läuft bereits – öffne das Fenster.");
    if (args.open) openPlan(planLaunch(url, args.port));
    setTimeout(() => process.exit(0), 500);
    return;
  }

  const dir = dataDir();
  const staticSource = isSea() ? new SeaSource() : new DirSource(args.appDir ?? resolve(__dirname, "..", "..", "app", "dist"));
  const srv = await startServer({
    port: args.port, dataDir: dir, staticSource, protector: defaultProtector(dir),
    window: {
      openNew: () => { openAppWindow(`${url}#einzug`, process.platform, { dir: browserDir() }); },
      open: () => { openPlan(planLaunch(url, args.port)); },
      moved: (counts) => markMoved(browserDir(), args.port, counts),
    },
    log: (m) => console.log(`[${new Date().toLocaleTimeString("de-DE")}] ${m}`),
  });
  console.log(`Bereit: ${srv.origin} (nur lokal erreichbar)`);
  console.log(`Daten: ${dir}`);
  console.log("Dieses Fenster offen lassen, solange du die App nutzt. Beenden mit Strg+C.");
  if (args.open) {
    const plan = planLaunch(url, args.port);
    if (plan.move) console.log("Einmaliger Umzug in das eigene RideApp-Profil – bitte die Fenster offen lassen.");
    console.log(`Geöffnet mit: ${openPlan(plan)}`);
  }

  const stop = async () => { await srv.close(); process.exit(0); };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

main().catch((e) => {
  const msg = (e as NodeJS.ErrnoException).code === "EADDRINUSE"
    ? `Port belegt – ein anderes Programm nutzt ihn. Starte mit --port <nummer> (Achtung: anderer Port = getrennte Datenablage im Browser).`
    : (e as Error).message;
  console.error(`Fehler: ${msg}`);
  if (process.platform === "win32") setTimeout(() => process.exit(1), 15000); // Fenster nicht sofort schliessen
  else process.exit(1);
});
