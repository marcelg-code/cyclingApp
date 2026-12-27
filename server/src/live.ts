/**
 * Gemeinsam fahren: Live-Werte nur im Arbeitsspeicher – nie in data.json, nie im Log, verfallen nach 60 s.
 * Schreiben ist billig (O(1)), Lesen filtert auf die verbundenen Mitglieder (gegenseitiges Folgen).
 */
export interface LiveEntry { at: number; km: number; kmh: number; sec: number; mode: "workout" | "route" | "free"; paused: boolean; name?: string; route?: string; watts?: number }
export interface Wave { from: string; at: number }

export const LIVE_TTL_MS = 60_000;
/** Mindestabstand zwischen zwei Updates eines Mitglieds (App sendet alle 15 s) */
export const LIVE_MIN_WRITE_MS = 10_000;
/** Je Paar hoechstens ein Winken pro Minute */
export const WAVE_EVERY_MS = 60_000;
const WAVE_TTL_MS = 5 * 60_000;
const MAX_WAVES = 20;
const MAX_ENTRIES = 5000;

export class LiveBoard {
  private entries = new Map<string, LiveEntry>();
  private waves = new Map<string, Wave[]>();
  private waveSent = new Map<string, number>();
  private lastPrune = 0;

  constructor(private now: () => number = Date.now) {}

  /** false = zu frueh (Rate-Limit) */
  put(id: string, e: Omit<LiveEntry, "at">): boolean {
    const t = this.now();
    const prev = this.entries.get(id);
    if (prev && t - prev.at < LIVE_MIN_WRITE_MS) return false;
    this.prune(t);
    if (!prev && this.entries.size >= MAX_ENTRIES) return false;
    this.entries.set(id, { ...e, at: t });
    return true;
  }

  drop(id: string) {
    this.entries.delete(id);
    this.waves.delete(id);
    for (const k of this.waveSent.keys()) if (k.startsWith(`${id}>`) || k.endsWith(`>${id}`)) this.waveSent.delete(k);
  }

  get(id: string): LiveEntry | undefined {
    const e = this.entries.get(id);
    if (e && this.now() - e.at > LIVE_TTL_MS) { this.entries.delete(id); return undefined; }
    return e;
  }

  isLive(id: string): boolean { return this.get(id) !== undefined; }

  /** false = zu frueh fuer dieses Paar */
  wave(from: string, to: string): boolean {
    const t = this.now(), k = `${from}>${to}`;
    if (t - (this.waveSent.get(k) ?? -Infinity) < WAVE_EVERY_MS) return false;
    this.waveSent.set(k, t);
    const list = (this.waves.get(to) ?? []).filter((w) => t - w.at < WAVE_TTL_MS);
    list.push({ from, at: t });
    this.waves.set(to, list.slice(-MAX_WAVES));
    return true;
  }

  /** Winken einmalig abholen */
  takeWaves(id: string): Wave[] {
    const t = this.now();
    const list = (this.waves.get(id) ?? []).filter((w) => t - w.at < WAVE_TTL_MS);
    this.waves.delete(id);
    return list;
  }

  get size() { return this.entries.size; }

  private prune(t: number) {
    if (t - this.lastPrune < 30_000) return;
    this.lastPrune = t;
    for (const [id, e] of this.entries) if (t - e.at > LIVE_TTL_MS) this.entries.delete(id);
    for (const [k, at] of this.waveSent) if (t - at > WAVE_EVERY_MS) this.waveSent.delete(k);
    for (const [id, l] of this.waves) if (!l.some((w) => t - w.at < WAVE_TTL_MS)) this.waves.delete(id);
  }
}
