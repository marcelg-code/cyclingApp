import { homedir } from "node:os";
import { join } from "node:path";

export const APP_NAME = "RideApp";
export const APP_VERSION = "1.16.0";

/**
 * Fester Port: Die Herkunft (Origin) der App ist http://127.0.0.1:PORT. Browser speichern IndexedDB pro Origin –
 * ein wechselnder Port wuerde die gespeicherten Fahrten "verstecken". Daher bewusst fix.
 */
export const DEFAULT_PORT = 5178;

/**
 * HTTPS-Bruecke fuer die Wahoo-Anmeldung (Wahoo verlangt eine HTTPS-Redirect-URI): statische Seite auf GitHub Pages,
 * die code/state nur an http://127.0.0.1:<port>/wahoo/callback weiterreicht (Quelle: docs/oauth/wahoo/index.html).
 */
export const DEFAULT_WAHOO_BRIDGE = "https://marcelg-code.github.io/cyclingApp/oauth/wahoo/";

/** Nur Loopback – der Dienst ist aus dem Netzwerk nicht erreichbar. */
export const HOST = "127.0.0.1";

/** Datenverzeichnis: %APPDATA%\RideApp unter Windows, sonst ~/.config/rideapp. */
export function dataDir(env: NodeJS.ProcessEnv = process.env, platform = process.platform): string {
  if (env.RIDEAPP_DATA_DIR) return env.RIDEAPP_DATA_DIR;
  if (platform === "win32") return join(env.APPDATA ?? join(homedir(), "AppData", "Roaming"), APP_NAME);
  return join(env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "rideapp");
}

export const origin = (port: number) => `http://${HOST}:${port}`;
