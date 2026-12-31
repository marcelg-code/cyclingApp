import { isDesktop } from "./api";
import { MOVED_KEY } from "./move";
import { STAY_KEY } from "./MoveScreen";

/** Was zeigt dieses Fenster? Waehrend des Umzugs laeuft die App selbst nicht (sie wuerde sonst schon Daten anlegen). */
export function startView(hash: string): "app" | "out" | "in" | "moved" {
  if (!isDesktop()) return "app";
  try {
    const moved = localStorage.getItem(MOVED_KEY) === "1";
    if (hash === "#umzug" && !moved) return "out";
    if (hash === "#einzug") return "in";
    if (moved && sessionStorage.getItem(STAY_KEY) !== "1") return "moved";
  } catch { /* Speicher gesperrt: normal starten */ }
  return "app";
}
