import { useEffect, useMemo, useState } from "react";
import { COURSE_STEP, courseMatch, rideCourse, type CourseMatch, type RideCourse, type RideRecord } from "@rideapp/core";
import { getStreams } from "../db";

/** Intensitaetsverlaeufe im Arbeitsspeicher: einmal aus den Rohdaten gerechnet, neu nur bei geaenderter FTP der Fahrt */
const cache = new Map<string, Promise<RideCourse>>();
export function courseOf(r: RideRecord): Promise<RideCourse> {
  const key = `${r.id}|${r.snapshot.ftp}`;
  let c = cache.get(key);
  if (!c) {
    c = getStreams(r.id).then((s) => (s ? rideCourse(s, r.snapshot.ftp) : { pct: [], from: "power" as const }));
    c.catch(() => cache.delete(key));
    cache.set(key, c);
  }
  return c;
}

export interface Candidate extends CourseMatch { ride: RideRecord; course: RideCourse }
/** Dauer schon zu verschieden? Dann die Rohdaten gar nicht erst laden (mit Luft fuer freies Weiterfahren). */
const possible = (a: RideRecord, b: RideRecord) => {
  const x = a.summary.durationSec, y = b.summary.durationSec, free = a.execution || b.execution;
  return Math.min(x, y) >= Math.max(x, y) * (free ? 0.4 : 0.88);
};
/** Alle Fahrten mit gleichem oder aehnlichem Intensitaetsverlauf, die aehnlichsten zuerst */
export async function findCandidates(base: RideRecord, rides: readonly RideRecord[]): Promise<Candidate[]> {
  const own = await courseOf(base), out: Candidate[] = [];
  for (const r of rides) {
    if (r.id === base.id || !possible(base, r)) continue;
    const course = await courseOf(r), m = courseMatch(own, course);
    if (m) out.push({ ...m, ride: r, course });
  }
  return out.sort((a, b) => a.diff - b.diff);
}
export function useCandidates(base: RideRecord | undefined, rides: readonly RideRecord[]): Candidate[] | null {
  const [found, setFound] = useState<{ key: string; list: Candidate[] } | null>(null);
  const key = base ? `${base.id}|${base.snapshot.ftp}|${rides.length}` : "";
  useEffect(() => {
    if (!base) return;
    let on = true;
    void findCandidates(base, rides).then((list) => on && setFound({ key, list })).catch(() => on && setFound({ key, list: [] }));
    return () => { on = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return found?.key === key ? found.list : null;
}

export interface MatchCount { same: number; similar: number }
/** Wie viele Fahrten passen zu jeder Fahrt? Im Hintergrund in kleinen Portionen, damit die Liste bedienbar bleibt. */
export function useMatchCounts(rides: readonly RideRecord[]): Map<string, MatchCount> | null {
  const [counts, setCounts] = useState<Map<string, MatchCount> | null>(null);
  const key = useMemo(() => rides.map((r) => `${r.id}${r.snapshot.ftp}`).join(), [rides]);
  useEffect(() => {
    let on = true;
    const pause = () => new Promise((r) => setTimeout(r, 0));
    void (async () => {
      const list: { r: RideRecord; c: RideCourse }[] = [];
      for (const r of rides) { list.push({ r, c: await courseOf(r) }); if (!on) return; }
      const m = new Map<string, MatchCount>(rides.map((r) => [r.id, { same: 0, similar: 0 }]));
      let t = performance.now();
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i]!, b = list[j]!;
        if (!possible(a.r, b.r)) continue;
        const k = courseMatch(a.c, b.c)?.kind;
        if (k) { m.get(a.r.id)![k]++; m.get(b.r.id)![k]++; }
        if (performance.now() - t > 12) { await pause(); if (!on) return; t = performance.now(); }
      }
      if (on) setCounts(m);
    })().catch(() => { /* ohne Zahlen bleibt der Vergleich trotzdem offen */ });
    return () => { on = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return counts;
}

/** Verlauf auf `n` Saeulen verdichtet (Vorschaubild); der Versatz gleicht spaeteren Start aus */
export function thumbnail(c: RideCourse, n = 60, shiftSec = 0): number[] {
  const p = c.pct.slice(Math.max(0, shiftSec / COURSE_STEP)), size = p.length / n;
  return p.length < n ? p : Array.from({ length: n }, (_, i) => { const part = p.slice(Math.floor(i * size), Math.max(Math.floor(i * size) + 1, Math.floor((i + 1) * size))); return part.reduce((a, b) => a + b, 0) / part.length; });
}
