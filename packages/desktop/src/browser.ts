import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { browserDir, findOldData, isMoved, markMoved } from "./move";

/** Moegliche Chromium-Browser unter Windows (Web Bluetooth gibt es nur in Chromium-Browsern). */
export function chromiumCandidates(env: NodeJS.ProcessEnv = process.env): string[] {
  const pf = env["ProgramFiles"] ?? "C:\\Program Files";
  const pf86 = env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)";
  const local = env.LOCALAPPDATA ?? "";
  return [
    join(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
    join(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
    join(pf, "Google", "Chrome", "Application", "chrome.exe"),
    join(pf86, "Google", "Chrome", "Application", "chrome.exe"),
    local && join(local, "Google", "Chrome", "Application", "chrome.exe"),
  ].filter(Boolean) as string[];
}

const isChrome = (exe: string) => /chrome\.exe$/i.test(exe);

/** Wo ein Fenster geoeffnet wird: eigener Profilordner oder (nur fuer den Umzug) das bisherige Browser-Profil. */
export interface WindowTarget { /** eigener Ordner (--user-data-dir) */ dir?: string; /** vorhandenes Profil, z. B. „Default“ */ profile?: string }

/**
 * Startargumente: App-Fenster plus der Schalter, mit dem Chrome/Edge freigegebene Bluetooth-Geraete wiederfinden
 * (getDevices/watchAdvertisements – bekannte Geraete verbinden dann ohne Klick). Er wirkt nur beim Start einer neuen
 * Browser-Instanz; mit eigenem Profilordner ist das immer der Fall, auch wenn Edge schon offen ist.
 */
export const appArgs = (url: string, t: WindowTarget = {}) => [
  ...(t.dir ? [`--user-data-dir=${t.dir}`, "--no-first-run", "--no-default-browser-check", "--disable-sync"] : []),
  ...(t.profile ? [`--profile-directory=${t.profile}`] : []),
  `--app=${url}`, "--window-size=1440,900", "--enable-features=WebBluetoothNewPermissionsBackend",
];

/**
 * Oeffnet die App als eigenes Fenster (App-Modus, ohne Adressleiste). Faellt auf den Standardbrowser zurueck.
 * Die URL ist immer unsere eigene Loopback-Adresse – es werden keine Fremdseiten geoeffnet.
 */
export function openAppWindow(url: string, platform = process.platform, target: WindowTarget = {}, exe = chromiumCandidates().find((p) => existsSync(p))): string {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/(#(umzug|einzug))?$/.test(url)) throw new Error("Nur lokale App-URL erlaubt");
  if (platform === "win32") {
    if (exe) {
      spawn(exe, appArgs(url, target), { detached: true, stdio: "ignore" }).unref();
      return exe;
    }
    spawn("cmd.exe", ["/c", "start", "", url], { detached: true, stdio: "ignore", windowsHide: true }).unref();
    return "Standardbrowser";
  }
  const cmd = platform === "darwin" ? "open" : "xdg-open";
  spawn(cmd, [url], { detached: true, stdio: "ignore" }).unref();
  return cmd;
}

export interface LaunchPlan { url: string; target: WindowTarget; exe?: string; /** Umzug aus dem alten Profil noetig */ move: boolean }

/** Welches Fenster? Eigenes Profil – ausser es gibt noch nicht umgezogene Daten im normalen Browser-Profil. */
export function planLaunch(url: string, port: number, env: NodeJS.ProcessEnv = process.env, platform = process.platform, exes = chromiumCandidates(env).filter((p) => existsSync(p))): LaunchPlan {
  if (platform !== "win32" || !exes.length) return { url, target: {}, move: false };
  const dir = browserDir(env);
  if (!isMoved(dir, port)) {
    const testRoot = env.RIDEAPP_OLD_LOCALAPPDATA; // nur Tests: nachgebautes altes Profil
    const old = findOldData(port, testRoot ?? env.LOCALAPPDATA);
    const exe = old && exes.find((e) => isChrome(e) === (old.browser === "chrome"));
    if (old && exe) return { url: `${url}#umzug`, exe, move: true, target: { profile: old.profile, ...(testRoot ? { dir: old.root } : {}) } };
    markMoved(dir, port, {}); // nichts umzuziehen
  }
  return { url, exe: exes[0], move: false, target: { dir } };
}

export const openPlan = (p: LaunchPlan) => openAppWindow(p.url, process.platform, p.target, p.exe);
