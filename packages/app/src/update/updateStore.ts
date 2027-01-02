import { useSyncExternalStore } from "react";
import type { UserProfile } from "@rideapp/core";
import { desktopApi, isDesktop, type UpdateStatus } from "../desktop/api";

/**
 * Stand des Selbst-Updates fuer Knopf, Dialog und Einstellungen. Geladen und ausgetauscht wird im lokalen Dienst;
 * die Seite sichert vorher, zeigt den Fortschritt und laedt sich neu, sobald die neue Version antwortet.
 */
export type Stage = "idle" | "backup" | "downloading" | "verifying" | "installing" | "restarting" | "stuck";
export interface UpdateView { status: UpdateStatus | null; stage: Stage; error: string | null }
/** Zielversion ueber das Neuladen hinweg merken */
export const UPDATE_TARGET_KEY = "rideapp.update.target";
const CHECK_MS = 3_600_000; // der Dienst fragt GitHub trotzdem hoechstens alle 6 h

let view: UpdateView = { status: null, stage: "idle", error: null };
const subs = new Set<() => void>();
const set = (p: Partial<UpdateView>) => { view = { ...view, ...p }; subs.forEach((f) => f()); };
export const useUpdate = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => view);
export const resetUpdateStore = () => { view = { status: null, stage: "idle", error: null }; };

const valid = (s: UpdateStatus) => (s && typeof s.current === "string" && Array.isArray(s.changes) ? s : null);
const message = (e: unknown) => (e instanceof Error ? e.message : "Unbekannter Fehler");

/** Im Hintergrund (still) oder auf Knopfdruck (`force`, mit Fehlermeldung) nachsehen */
export async function checkUpdate(force = false): Promise<void> {
  if (!isDesktop() || view.stage !== "idle") return;
  try { const status = valid(await desktopApi.update(force)); if (status) set({ status, error: null }); }
  catch (e) { if (force) set({ error: message(e) }); }
}
export const startUpdateChecks = () => { void checkUpdate(); const t = setInterval(() => void checkUpdate(), CHECK_MS); return () => clearInterval(t); };
export async function setAutoUpdate(auto: boolean) { const status = valid(await desktopApi.updateSettings(auto)); if (status) set({ status }); if (auto) await checkUpdate(); }

/** Ergebnis nach dem Neuladen: neue Version laeuft (`ok`) oder die alte kam zurueck. null = es gab kein Update. */
export function takeUpdateResult(current: string): { ok: boolean; version: string } | null {
  try {
    const target = localStorage.getItem(UPDATE_TARGET_KEY);
    if (!target) return null;
    localStorage.removeItem(UPDATE_TARGET_KEY);
    return { ok: target === current, version: target };
  } catch { return null; }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ping = async (): Promise<string | null> => {
  try { const r = await fetch("/api/ping", { cache: "no-store", signal: AbortSignal.timeout(1500) }); return r.ok ? ((await r.json()) as { version?: string }).version ?? null : null; } catch { return null; }
};

export interface InstallDeps { backup?: (p: UserProfile) => Promise<unknown>; reload?: () => void; pollMs?: number; waitMs?: number }
export async function installUpdate(profile: UserProfile, d: InstallDeps = {}): Promise<void> {
  const target = view.status?.latest, before = view.status?.current, poll = d.pollMs ?? 500;
  if (!target || view.stage !== "idle") return;
  set({ stage: "backup", error: null });
  // Sicherung zuerst; schlaegt sie fehl, liegen die Fahrten weiterhin unveraendert im Browser-Profil
  await (d.backup ?? (async (p) => (await import("../desktop/autoBackup")).autoBackup(p)))(profile).catch(() => {});
  try { await desktopApi.updateInstall(target); } catch (e) { set({ stage: "idle", error: message(e) }); return; }
  set({ stage: "downloading" });
  let misses = 0;
  const stage = (): Stage => view.stage;
  while (stage() !== "restarting") {
    await sleep(poll);
    try {
      const status = valid(await desktopApi.update());
      misses = 0;
      if (!status) continue;
      if (status.phase === "idle") { set({ status, stage: "idle", error: status.error ?? "Das Update ist fehlgeschlagen" }); return; }
      set({ status, stage: status.phase });
    } catch { if (++misses >= 3) set({ stage: "restarting" }); } // Dienst startet schon neu
  }
  try { localStorage.setItem(UPDATE_TARGET_KEY, target); } catch { /* nur die Rueckmeldung fehlt dann */ }
  // Neue Version antwortet → neu laden. Meldet sich nach der Unterbrechung wieder die alte, hat der Dienst zurueckgetauscht.
  let down = misses >= 3;
  for (const end = Date.now() + (d.waitMs ?? 150_000); Date.now() < end; await sleep(poll * 2)) {
    const v = await ping();
    if (v === null) { down = true; continue; }
    if (v === target || (down && v === before)) { (d.reload ?? (() => window.location.reload()))(); return; }
  }
  set({ stage: "stuck" });
}
