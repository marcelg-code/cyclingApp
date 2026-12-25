import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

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

/**
 * Startargumente: App-Fenster plus der Schalter, mit dem Chrome/Edge freigegebene Bluetooth-Geraete wiederfinden
 * (getDevices/watchAdvertisements – bekannte Geraete verbinden dann ohne Klick). Wirkt nur, wenn der Browser nicht
 * schon laeuft (Edge mit „Startboost“ laeuft ab der Windows-Anmeldung im Hintergrund – Startboost aus); in Chrome dauerhaft
 * ueber chrome://flags, in Edge gibt es den Schalter in edge://flags nicht mehr (Hinweis in der App).
 */
export const appArgs = (url: string) => [`--app=${url}`, "--window-size=1440,900", "--enable-features=WebBluetoothNewPermissionsBackend"];

/**
 * Oeffnet die App als eigenes Fenster (App-Modus, ohne Adressleiste). Faellt auf den Standardbrowser zurueck.
 * Die URL ist immer unsere eigene Loopback-Adresse – es werden keine Fremdseiten geoeffnet.
 */
export function openAppWindow(url: string, platform = process.platform): string {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/$/.test(url)) throw new Error("Nur lokale App-URL erlaubt");
  if (platform === "win32") {
    const exe = chromiumCandidates().find((p) => existsSync(p));
    if (exe) {
      spawn(exe, appArgs(url), { detached: true, stdio: "ignore" }).unref();
      return exe;
    }
    spawn("cmd.exe", ["/c", "start", "", url], { detached: true, stdio: "ignore", windowsHide: true }).unref();
    return "Standardbrowser";
  }
  const cmd = platform === "darwin" ? "open" : "xdg-open";
  spawn(cmd, [url], { detached: true, stdio: "ignore" }).unref();
  return cmd;
}
