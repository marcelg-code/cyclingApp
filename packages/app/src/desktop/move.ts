import { db } from "../db";
import { desktopApi, type MoveInfo } from "./api";

/**
 * Umzug ins eigene Browser-Profil von RideApp (siehe packages/desktop/src/move.ts).
 * Kopiert alle Tabellen und Einstellungen 1:1 – die Daten im alten Profil bleiben unveraendert.
 */

/** Steht nur im alten Profil: Daten sind umgezogen, hier nicht mehr weiterfahren. */
export const MOVED_KEY = "rideapp.moved";
const PREFIX = "rideapp.";
/** Nicht uebernehmen: Bluetooth-Kennungen gelten nur im alten Profil (Geraete werden einmal neu gekoppelt). */
const SKIP = new Set([MOVED_KEY, "rideapp.devices.v1", "rideapp.btRememberHint.hidden"]);
export const PART_CHARS = 3_000_000;

const TYPED = { Uint8Array, Uint16Array, Int16Array, Float32Array } as const;
type TypedName = keyof typeof TYPED;

/** Zeile als JSON; Typed Arrays (Rohdaten) verlustfrei als Base64. */
export function encodeRow(row: unknown): string {
  return JSON.stringify(row, (_k, v: unknown) => {
    if (!ArrayBuffer.isView(v)) return v;
    const name = v.constructor.name;
    if (!(name in TYPED)) throw new Error(`Unbekanntes Datenformat ${name}`);
    const u = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
    let s = "";
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
    return { $typed: name, b64: btoa(s) };
  });
}
export function decodeRow(json: string): unknown {
  return JSON.parse(json, (_k, v: unknown) => {
    const t = v as { $typed?: string; b64?: string } | null;
    if (!t || typeof t !== "object" || typeof t.$typed !== "string" || typeof t.b64 !== "string" || !(t.$typed in TYPED)) return v;
    const bin = atob(t.b64), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return new TYPED[t.$typed as TypedName](u.buffer);
  });
}

/** Zeilenformat eines Teils: je Zeile „<Tabelle> <JSON>“; „@“ = Einstellung [Schluessel, Wert]. */
export async function exportAll(onProgress: (share: number) => void = () => {}): Promise<Record<string, number>> {
  await desktopApi.moveStart();
  const counts: Record<string, number> = {};
  let n = 0, buf: string[] = [], size = 0;
  const flush = async () => { if (!buf.length) return; await desktopApi.movePutPart(n++, buf.join("\n")); buf = []; size = 0; };
  const push = async (line: string) => { buf.push(line); size += line.length; if (size >= PART_CHARS) await flush(); };
  const keys = new Map<string, unknown[]>();
  for (const t of db.tables) keys.set(t.name, await t.toCollection().primaryKeys());
  const total = Math.max(1, [...keys.values()].reduce((a, k) => a + k.length, 0));
  let done = 0;
  for (const t of db.tables) {
    counts[t.name] = 0;
    for (const key of keys.get(t.name)!) { // einzeln lesen: Rohdaten nicht alle zugleich im Speicher
      const row = await t.get(key as string);
      if (row === undefined) continue;
      await push(`${t.name} ${encodeRow(row)}`);
      counts[t.name]!++;
      if (++done % 20 === 0) onProgress(done / total);
    }
  }
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)!;
    if (k.startsWith(PREFIX) && !SKIP.has(k)) await push(`@ ${JSON.stringify([k, localStorage.getItem(k)])}`);
  }
  await flush();
  await desktopApi.moveReady(n, counts);
  onProgress(1);
  return counts;
}

/** Im neuen Profil einspielen, nachzaehlen und erst dann als erledigt melden. Wiederholbar (gleiche Schluessel werden ersetzt). */
export async function importAll(info: MoveInfo, onProgress: (share: number) => void = () => {}): Promise<Record<string, number>> {
  if (info.state !== "ready") throw new Error("Es liegen keine Daten zum Übernehmen bereit");
  const tables = new Map(db.tables.map((t) => [t.name, t]));
  for (let n = 0; n < info.parts; n++) {
    const { data } = await desktopApi.moveGetPart(n);
    const rows = new Map<string, unknown[]>();
    for (const line of data.split("\n")) {
      const at = line.indexOf(" "), name = line.slice(0, at), json = line.slice(at + 1);
      if (name === "@") {
        const [k, v] = JSON.parse(json) as [string, string];
        if (k.startsWith(PREFIX) && !SKIP.has(k)) localStorage.setItem(k, v);
      } else {
        if (!tables.has(name)) throw new Error(`Unbekannte Tabelle ${name}`);
        rows.set(name, [...(rows.get(name) ?? []), decodeRow(json)]);
      }
    }
    for (const [name, list] of rows) await tables.get(name)!.bulkPut(list as never[]);
    onProgress((n + 1) / Math.max(1, info.parts));
  }
  const counts: Record<string, number> = {};
  for (const t of db.tables) counts[t.name] = await t.count();
  await desktopApi.moveDone(counts); // der Dienst vergleicht mit der Anzahl im alten Profil
  return counts;
}
