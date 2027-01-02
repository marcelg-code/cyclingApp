import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { APP_NAME, APP_VERSION, DEFAULT_PORT, dataDir, origin } from "./config";
import { defaultProtector } from "./secrets";
import { startServer } from "./server";
import { DirSource, SeaSource, isSea, type StaticSource } from "./static";
import { openAppWindow, openPlan, planLaunch } from "./browser";
import { browserDir, markMoved } from "./move";
import { UpdateService, cleanupOld, swapBack } from "./update";

interface Args { port: number; open: boolean; appDir: string | null; /** gerade aktualisiert: das offene Fenster laedt sich selbst neu */ updated: boolean }

function parseArgs(argv: string[]): Args {
  const a: Args = { port: DEFAULT_PORT, open: true, appDir: null, updated: false };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i]!;
    if (v === "--no-browser") a.open = false;
    else if (v === "--updated") a.updated = true;
    else if (v === "--port") a.port = Number(argv[++i]);
    else if (v === "--app-dir") a.appDir = argv[++i] ?? null;
  }
  if (!Number.isInteger(a.port) || a.port < 1024 || a.port > 65535) throw new Error("Ungueltiger Port");
  return a;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Version, die auf dem Port antwortet (null = niemand) */
async function runningVersion(port: number): Promise<string | null> {
  try { return ((await (await fetch(`${origin(port)}/api/ping`, { signal: AbortSignal.timeout(1500) })).json()) as { version?: string }).version ?? null; } catch { return null; }
}
/** Startet die EXE in einem eigenen Konsolenfenster. Der Pfad kommt als Umgebungsvariable, damit Sonderzeichen nichts ausloesen. */
function launchExe(exe: string, args: Args) {
  const flags = `--port ${args.port} --updated${args.open ? "" : " --no-browser"}`; // nur eigene, gepruefte Werte
  spawn("cmd.exe", ["/d", "/s", "/c", `"start "${APP_NAME}" /d "%RIDEAPP_START_DIR%" "%RIDEAPP_START_EXE%" ${flags}"`], {
    windowsVerbatimArguments: true, windowsHide: true, detached: true, stdio: "ignore", env: { ...process.env, RIDEAPP_START_EXE: exe, RIDEAPP_START_DIR: dirname(exe) },
  }).unref();
}
/** Dienst beenden, neue Version starten und abwarten, ob sie antwortet. Sonst die alte zuruecktauschen und wieder starten. */
async function handOver(version: string, exe: string, args: Args, close: () => Promise<void>) {
  await sleep(1500); // die Seite liest noch „Neustart“
  await close();
  launchExe(exe, args);
  for (let i = 0; i < 60; i++) { await sleep(1000); if ((await runningVersion(args.port)) === version) process.exit(0); }
  console.error("Die neue Version antwortet nicht – die bisherige wird wiederhergestellt.");
  await swapBack(exe);
  launchExe(exe, args);
  process.exit(1);
}

/** Laeuft auf dem Port bereits eine RideApp? Dann nur das Fenster oeffnen. */
async function alreadyRunning(port: number): Promise<boolean> {
  try {
    const r = await fetch(`${origin(port)}/api/ping`, { signal: AbortSignal.timeout(1500) });
    return r.ok && ((await r.json()) as { app?: string }).app === APP_NAME;
  } catch { return false; }
}

async function main() {
  // Probestart beim Update: nur die Version nennen, sonst nichts anfassen
  if (process.argv.includes("--selftest")) { console.log(`${APP_NAME} ${APP_VERSION}`); return; }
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
  const exe = isSea() && process.platform === "win32" ? process.execPath : null;
  const log = (m: string) => console.log(`[${new Date().toLocaleTimeString("de-DE")}] ${m}`);
  /** Hat ein Fenster die Seite geholt? (nach einem Update laedt das offene Fenster neu) */
  let pageServed = false;
  const source: StaticSource = { get: (rel) => { if (rel === "index.html") pageServed = true; return staticSource.get(rel); } };
  const updates = new UpdateService({ current: APP_VERSION, exe, log, restart: (v) => { void handOver(v, exe!, args, () => srv.close()).catch((e) => { console.error(`Update: ${(e as Error).message}`); process.exit(1); }); } });
  const srv = await startServer({
    port: args.port, dataDir: dir, staticSource: source, updates, protector: defaultProtector(dir),
    window: {
      openNew: () => { openAppWindow(`${url}#einzug`, process.platform, { dir: browserDir() }); },
      open: () => { openPlan(planLaunch(url, args.port)); },
      moved: (counts) => markMoved(browserDir(), args.port, counts),
    },
    log,
  });
  console.log(`Bereit: ${srv.origin} (nur lokal erreichbar)`);
  console.log(`Daten: ${dir}`);
  console.log("Dieses Fenster offen lassen, solange du die App nutzt. Beenden mit Strg+C.");
  // Diese Version laeuft: die vorherige entfernen (gesperrt, bis ihr Prozess endet – daher mit Geduld)
  if (exe) void cleanupOld(exe).then((done) => { if (done) log("Vorherige Version entfernt."); }).catch(() => log("Vorherige Version ließ sich nicht löschen – nächster Versuch beim nächsten Start."));
  if (args.updated) for (let i = 0; i < 20 && !pageServed; i++) await sleep(1000);
  if (args.open && !(args.updated && pageServed)) {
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
