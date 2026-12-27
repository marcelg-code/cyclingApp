import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LIVE_READ_MS, LIVE_WRITE_MS, liveSnapshot, type LiveInput } from "@rideapp/core";
import { desktopApi, isDesktop, type LiveRider } from "../desktop/api";

/**
 * Gemeinsam fahren (docs/LIVE-FAHREN-KONZEPT.md): alle 15 s ein kleines Update senden, alle 20 s die verbundenen
 * Mitfahrer abholen. Laeuft neben dem 1-Hz-Fahrtakt (eigene Timer, nur ein State-Update je Abruf) und schweigt bei
 * Fehlern („offline“) – die Fahrt ruckelt nie wegen des Netzes. Simulator-Fahrten senden nichts.
 * Vor der eigenen Fahrt (und mit Simulator) nur „wer fährt wo“ abholen – zum Mitfahren auf derselben Strecke; Werte
 * liefert der Server erst, wenn man selbst teilt (Gegenseitigkeit).
 */
/** so lange wird „… winkt dir zu“ angezeigt */
export const WAVE_SHOW_MS = 15_000;
export type LiveState = "unavailable" | "notJoined" | "disabled" | "sim" | "waiting" | "live" | "offline";

/** Gleiche Mitfahrer mit gleichen Werten? (spart Re-Renders beim Abruf vor der Fahrt) */
function sameRiders(a: LiveRider[], b: LiveRider[]): boolean {
  return a.length === b.length && a.every((x, i) => { const y = b[i]!; return x.author.publicId === y.author.publicId && x.route === y.route && x.name === y.name && x.paused === y.paused && x.km === y.km; });
}
export interface LiveWave { name: string; at: number }
export interface LiveRide {
  state: LiveState;
  riders: LiveRider[];
  /** Zeitpunkt des letzten Abrufs (fuer das Fortschreiben der Distanz) */
  fetchedAt: number;
  waves: LiveWave[];
  waved: Set<string>;
  wave: (publicId: string) => Promise<void>;
}

interface Opts { active: boolean; simulated: boolean; input: () => LiveInput }

export function useLiveRide({ active, simulated, input }: Opts): LiveRide {
  const desktop = isDesktop();
  const [prefs, setPrefs] = useState<{ joined: boolean; share: boolean; watts: boolean } | null>(null);
  const [riders, setRiders] = useState<LiveRider[]>([]);
  const [fetchedAt, setFetchedAt] = useState(0);
  const [waves, setWaves] = useState<LiveWave[]>([]);
  const [waved, setWaved] = useState<Set<string>>(new Set());
  const [offline, setOffline] = useState(false);
  const inputRef = useRef(input);
  inputRef.current = input;
  const sent = useRef(false);

  // Einstellungen beim Oeffnen und bei jedem Fahrtstart neu lesen (koennten sich im Profil geaendert haben)
  useEffect(() => {
    if (!desktop) return;
    let alive = true;
    desktopApi.communityStatus()
      .then((s) => { if (alive) setPrefs({ joined: s.joined, share: s.joined && !!s.settings.shareLive, watts: !!s.settings.liveWatts }); })
      .catch(() => { if (alive) setPrefs({ joined: false, share: false, watts: false }); });
    return () => { alive = false; };
  }, [desktop, active]);

  const on = !!prefs?.share && active && !simulated;
  const peek = !!prefs?.share && !on;
  const watts = !!prefs?.watts;

  // Vor der Fahrt: nur sehen, wer gerade wo fährt (ohne selbst etwas zu senden)
  useEffect(() => {
    if (!peek) return;
    let alive = true;
    const read = async () => {
      try {
        const v = await desktopApi.communityLive();
        if (!alive) return;
        setRiders((old) => (sameRiders(old, v.riders) ? old : v.riders)); // nichts Neues -> kein Re-Render
        setFetchedAt(Date.now()); setOffline(false);
      } catch { if (alive) setOffline(true); }
    };
    void read();
    const t = setInterval(() => void read(), LIVE_READ_MS);
    return () => { alive = false; clearInterval(t); };
  }, [peek]);

  useEffect(() => {
    if (!on) return;
    let alive = true;
    const send = async () => {
      try { await desktopApi.communityLivePut(liveSnapshot(inputRef.current(), { watts })); sent.current = true; if (alive) setOffline(false); }
      catch (e) {
        // Für den eigenen Kreis nicht (mehr) freigeschaltet: still aufhören statt alle 15 s „offline“
        if ((e as { status?: number }).status === 403) { if (alive) setPrefs((p) => (p ? { ...p, share: false } : p)); return; }
        if (alive) setOffline(true);
      }
    };
    const read = async () => {
      try {
        const v = await desktopApi.communityLive();
        if (!alive) return;
        setRiders(v.riders);
        setFetchedAt(Date.now());
        setWaves((w) => {
          const t = Date.now(), keep = w.filter((x) => t - x.at < WAVE_SHOW_MS);
          if (!v.waves.length && keep.length === w.length) return w; // nichts Neues -> kein Re-Render
          return [...keep, ...v.waves.map((x) => ({ name: x.author.displayName, at: t }))].slice(-5);
        });
      } catch { if (alive) setOffline(true); }
    };
    void send().then(read);
    const tw = setInterval(() => void send(), LIVE_WRITE_MS);
    const tr = setInterval(() => void read(), LIVE_READ_MS);
    return () => { alive = false; clearInterval(tw); clearInterval(tr); };
  }, [on, watts]);

  // Fahrt vorbei / Teilen aus / Bildschirm verlassen: sofort vom Server nehmen (nicht erst nach 60 s)
  useEffect(() => {
    if (on) return;
    if (!peek) setRiders([]);
    if (sent.current) { sent.current = false; void desktopApi.communityLiveStop().catch(() => {}); }
  }, [on, peek]);
  useEffect(() => () => { if (sent.current) void desktopApi.communityLiveStop().catch(() => {}); }, []);

  const wave = useCallback(async (publicId: string) => {
    setWaved((s) => new Set(s).add(publicId));
    try { await desktopApi.communityWave(publicId); } catch { /* schon gewunken oder nicht mehr unterwegs */ }
    setTimeout(() => setWaved((s) => { const n = new Set(s); n.delete(publicId); return n; }), 60_000);
  }, []);

  const state: LiveState = !desktop || !prefs ? "unavailable" : !prefs.joined ? "notJoined" : !prefs.share ? "disabled" : offline ? "offline"
    : simulated && active ? "sim" : !active ? "waiting" : "live";
  // stabiles Objekt: das Panel rendert nur neu, wenn sich wirklich etwas aendert
  return useMemo(() => ({ state, riders, fetchedAt, waves, waved, wave }), [state, riders, fetchedAt, waves, waved, wave]);
}
