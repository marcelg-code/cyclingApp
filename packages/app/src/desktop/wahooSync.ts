import { importActivityFile, type RideRecord, type UserProfile } from "@rideapp/core";
import { hasExternal, saveOutdoorRide } from "../db";
import { desktopApi, isDesktop, type WahooWorkout } from "./api";

/**
 * Wahoo-Fahrten kommen nie ungefragt ins Tagebuch: RideApp schaut nur nach (Posteingang), du entscheidest je Fahrt –
 * „Übernehmen“ laedt die FIT-Datei und speichert, „Ablehnen“ blendet sie dauerhaft aus (lokal, wieder einblendbar).
 */

const b64ToBytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const DISMISSED_KEY = "rideapp.wahoo.dismissed.v1";
const MAX_DISMISSED = 1000;
/** Hoechstens so viele Seiten (je 30 Workouts) liest der Posteingang */
export const MAX_INBOX_PAGES = 10;
/** Einmal-Merker: App-Hinweis „Ansehen“ → Wahoo-Karte oeffnet den Posteingang */
export const OPEN_INBOX_KEY = "rideapp.wahoo.openInbox";

export function dismissedWahoo(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? "[]") as unknown;
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  } catch { return new Set(); }
}
function saveDismissed(s: Set<string>) {
  try { localStorage.setItem(DISMISSED_KEY, JSON.stringify([...s].slice(-MAX_DISMISSED))); } catch { /* egal */ }
}
/** Fahrten ablehnen: werden nicht mehr angeboten (nichts wird gespeichert oder bei Wahoo geaendert). */
export function dismissWahoo(ids: (number | string)[]) {
  const s = dismissedWahoo();
  for (const id of ids) s.add(String(id));
  saveDismissed(s);
}
/** Abgelehnte wieder anbieten */
export function restoreDismissedWahoo() { saveDismissed(new Set()); }

/** Laedt ein Wahoo-Workout (FIT) und legt es im Tagebuch ab. null = schon vorhanden. */
export async function importWahooWorkout(w: WahooWorkout, profile: UserProfile): Promise<RideRecord | null> {
  if (await hasExternal("wahoo", String(w.id))) return null;
  const { fitBase64 } = await desktopApi.wahooFit(w.id);
  const act = importActivityFile(`${w.name}.fit`, b64ToBytes(fitBase64), "wahoo");
  act.name = w.name || act.name;
  return saveOutdoorRide(act, profile, { kind: "wahoo", id: String(w.id) });
}

export interface WahooInbox {
  /** neue Fahrten mit Datei, weder im Tagebuch noch abgelehnt – neueste zuerst */
  pending: WahooWorkout[];
  /** davon neuer als beim letzten Ansehen */
  unseen: number;
  dismissed: number;
  /** es gibt aeltere Seiten */
  more: boolean;
}

/** Posteingang: liest die Workout-Liste (pages Seiten), laedt keine Dateien und speichert nichts. */
export async function checkWahoo(pages = 1): Promise<WahooInbox> {
  const st = await desktopApi.status();
  if (!st.wahoo.connected) return { pending: [], unseen: 0, dismissed: 0, more: false };
  const seen = st.wahoo.settings.lastImport;
  const dismissed = dismissedWahoo();
  const pending: WahooWorkout[] = [];
  let more = false;
  const n = Math.min(Math.max(1, pages), MAX_INBOX_PAGES);
  for (let page = 1; page <= n; page++) {
    const { workouts } = await desktopApi.wahooWorkouts(page);
    for (const w of workouts) {
      if (!w.hasFile || dismissed.has(String(w.id))) continue;
      if (await hasExternal("wahoo", String(w.id))) continue;
      pending.push(w);
    }
    more = workouts.length >= 30;
    if (!more) break;
  }
  const unseen = pending.filter((w) => Date.parse(w.starts) > seen).length;
  return { pending, unseen, dismissed: dismissed.size, more: more && n < MAX_INBOX_PAGES };
}

/** Posteingang angesehen: Hinweis beim Start nur noch fuer spaetere Fahrten. */
export async function markWahooSeen(list: WahooWorkout[]) {
  const st = await desktopApi.status();
  const newest = Math.max(st.wahoo.settings.lastImport, ...list.map((w) => Date.parse(w.starts)).filter(Number.isFinite));
  if (newest > st.wahoo.settings.lastImport) await desktopApi.wahooSettings({ lastImport: newest });
}

export interface AcceptResult { imported: RideRecord[]; skipped: number; errors: string[] }

/** Ausgewaehlte Fahrten uebernehmen – erst jetzt werden die Dateien geladen und im Tagebuch gespeichert. */
export async function acceptWahoo(list: WahooWorkout[], profile: UserProfile): Promise<AcceptResult> {
  const res: AcceptResult = { imported: [], skipped: 0, errors: [] };
  for (const w of list) {
    try {
      const rec = await importWahooWorkout(w, profile);
      if (rec) res.imported.push(rec); else res.skipped++;
    } catch (e) { res.errors.push(`${w.name}: ${(e as Error).message}`); }
  }
  return res;
}

/** Beim App-Start (falls eingeschaltet): nur nachsehen, wie viele neue Fahrten warten – nichts importieren. */
export async function autoCheckWahoo(): Promise<number> {
  if (!isDesktop()) return 0;
  try {
    const st = await desktopApi.status();
    if (!st.wahoo.connected || !st.wahoo.settings.autoImport) return 0;
    return (await checkWahoo(1)).unseen;
  } catch { return 0; }
}
