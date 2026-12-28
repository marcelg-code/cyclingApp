import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Store } from "./store";
import { CurveStore } from "./curves";
import { startCommunityServer, type WebAssets } from "./app";

/** Web-Ansicht (Handy/Browser), beim Bauen eingebettet (scripts/build.mjs) */
declare const __RIDEAPP_WEB__: WebAssets | undefined;
const web = typeof __RIDEAPP_WEB__ !== "undefined" ? __RIDEAPP_WEB__ : undefined;

/**
 * RideApp-Community-Server.
 *   node server.mjs [start]                 startet den Server (Standard: 127.0.0.1:5280, Daten in ./community-data)
 *   node server.mjs invite [--uses N] [--note Text]   erzeugt einen Einladungscode beim laufenden Server (Kreis „Standard“)
 *   node server.mjs owner-code              Einmal-Code (15 min): in RideApp eingeben → du wirst Verwalter
 *                                           (danach Einladungen und Kreise direkt in der App, ohne SSH)
 * Umgebung: COMMUNITY_PORT, COMMUNITY_HOST, COMMUNITY_DATA_DIR, COMMUNITY_ADMIN_TOKEN (mind. 32 Zeichen), COMMUNITY_TRUST_PROXY, TZ
 * Betrieb im Internet: docs/COMMUNITY-SERVER.md
 */
const env = process.env;
const port = Number(env.COMMUNITY_PORT ?? 5280);
const host = env.COMMUNITY_HOST ?? "127.0.0.1";
const dataDir = resolve(env.COMMUNITY_DATA_DIR ?? "community-data");

async function adminToken(): Promise<string> {
  if (env.COMMUNITY_ADMIN_TOKEN) {
    // kurze Schluessel waeren durchprobierbar: lieber gar nicht starten
    if (env.COMMUNITY_ADMIN_TOKEN.trim().length < 32) { console.error("COMMUNITY_ADMIN_TOKEN muss mindestens 32 Zeichen lang sein."); process.exit(1); }
    return env.COMMUNITY_ADMIN_TOKEN.trim();
  }
  const file = join(dataDir, "admin.token");
  try { const t = (await readFile(file, "utf8")).trim(); if (t.length >= 32) return t; } catch { /* neu */ }
  const t = randomBytes(32).toString("base64url");
  await mkdir(dataDir, { recursive: true });
  await writeFile(file, t, { mode: 0o600 });
  await chmod(file, 0o600).catch(() => {});
  return t;
}

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const cmd = process.argv[2] ?? "start";

if (cmd === "invites") {
  // Einladungen mit verbleibenden Beitritten anzeigen (--all: auch verbrauchte)
  const res = await fetch(`http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${port}/v1/admin/invites`, { headers: { "X-Admin-Token": await adminToken() } }).catch(() => null);
  if (!res) { console.error("Server nicht erreichbar – läuft er? (pnpm community)"); process.exit(1); }
  const b = (await res.json()) as { invites?: { code: string; note?: string; createdAt: number; uses: number; maxUses: number; left: number }[]; error?: string };
  if (!res.ok || !b.invites) { console.error(b.error ?? res.status); process.exit(1); }
  const list = process.argv.includes("--all") ? b.invites : b.invites.filter((i) => i.left > 0);
  if (!list.length) console.log(process.argv.includes("--all") ? "Keine Einladungen." : "Keine offenen Einladungen (alle verbraucht). Neue: invite");
  else {
    console.log("Code           frei  genutzt  erstellt    Notiz");
    for (const i of list) console.log(`${i.code.padEnd(14)} ${String(i.left).padStart(4)}  ${`${i.uses}/${i.maxUses}`.padStart(7)}  ${new Date(i.createdAt).toLocaleDateString("de-DE").padEnd(10)}  ${i.note ?? ""}`);
  }
} else if (cmd === "owner-code") {
  const res = await fetch(`http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${port}/v1/admin/owner-code`, {
    method: "POST", headers: { "Content-Type": "application/json", "X-Admin-Token": await adminToken() }, body: "{}",
  }).catch(() => null);
  if (!res) { console.error("Server nicht erreichbar – läuft er? (pnpm community)"); process.exit(1); }
  const b = (await res.json()) as { code?: string; expiresAt?: number; error?: string };
  if (!res.ok || !b.code) { console.error(b.error ?? res.status); process.exit(1); }
  console.log(`Verwalter-Code: ${b.code}`);
  console.log(`Gültig bis ${new Date(b.expiresAt!).toLocaleTimeString("de-DE")} – in RideApp: Profil → Einstellungen → Community → „Verwaltung übernehmen“.`);
} else if (cmd === "invite") {
  const res = await fetch(`http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${port}/v1/admin/invites`, {
    method: "POST", headers: { "Content-Type": "application/json", "X-Admin-Token": await adminToken() },
    body: JSON.stringify({ maxUses: Number(arg("--uses") ?? 1), ...(arg("--note") ? { note: arg("--note") } : {}) }),
  }).catch(() => null);
  if (!res) { console.error("Server nicht erreichbar – läuft er? (pnpm community)"); process.exit(1); }
  const b = (await res.json()) as { code?: string; maxUses?: number; error?: string };
  if (!res.ok) { console.error(b.error ?? res.status); process.exit(1); }
  console.log(`Einladungscode: ${b.code}  (gültig für ${b.maxUses} Beitritt${b.maxUses === 1 ? "" : "e"})`);
} else {
  const store = new Store(join(dataDir, "community.json"));
  await store.load();
  const admin = await adminToken();
  // Erster Start: eine Einladung bereitstellen, damit man sofort testen kann
  let first: string | null = null;
  if (Object.keys(store.data.members).length === 0 && !Object.values(store.data.invites).some((i) => i.uses < i.maxUses)) {
    first = store.createInvite(5, "Erster Start").code;
    await store.save();
  }
  const s = await startCommunityServer({ store, curves: new CurveStore(join(dataDir, "curves")), adminToken: admin, port, host, trustProxy: env.COMMUNITY_TRUST_PROXY === "1", web, log: (m) => console.log(`[${new Date().toLocaleTimeString("de-DE")}] ${m}`) });
  console.log(`RideApp Community läuft: http://${host}:${s.port}  (Daten: ${dataDir})`);
  console.log(`Mitglieder: ${Object.keys(store.data.members).length}`);
  if (web) console.log(`Web-Ansicht (nur lesen): http://${host}:${s.port}/  – Anmelden mit Code aus RideApp (Einstellungen → Community → Handy verbinden)`);
  const open = Object.values(store.data.invites).filter((i) => i.uses < i.maxUses);
  if (open.length) console.log(`Offene Einladungen: ${open.map((i) => `${i.code} (${i.maxUses - i.uses}×)`).join(", ")}`);
  if (first) console.log(`→ In RideApp: Community → Beitreten mit Server http://${host}:${s.port} und Code ${first}`);
  console.log(store.data.owner ? "Einladungen und Kreise: in RideApp (Verwalter)   ·   Beenden: Strg+C" : "Neue Einladung: pnpm community invite   ·   Verwalter einrichten: pnpm community owner-code   ·   Beenden: Strg+C");
  const stop = async () => { await store.save(); await s.close(); process.exit(0); };
  process.on("SIGINT", () => void stop());
  process.on("SIGTERM", () => void stop());
}
