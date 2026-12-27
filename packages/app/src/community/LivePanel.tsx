import { memo } from "react";
import { fmtLiveDuration, isBuiltInRoute, liveKm, virtualRoute } from "@rideapp/core";
import { AvatarView } from "../components/Avatar";
import { fmtNum } from "../theme";
import { hasValues, type LiveRider } from "../desktop/api";
import { WAVE_SHOW_MS, type LiveRide } from "./useLiveRide";

const MAX_SHOWN = 5;
const MODE: Record<string, string> = { workout: "Training", route: "Strecke", free: "Freie Fahrt" };

interface Props {
  live: LiveRide;
  /** 1-Hz-Takt des Fahrbilds (0 = keine Fortschreibung noetig) */
  now: number;
  /** eigene Strecke (Kennung) */
  routeId: string;
  /** ausgewaehlter Mitfahrer (Name auf der Minikarte) */
  selected: string | null;
  onSelect: (publicId: string | null) => void;
  /** Strecke eines Mitfahrers uebernehmen – nur vor der Fahrt */
  onRide?: (routeId: string) => void;
  onOpenCommunity?: () => void;
}

/** Streckenname zur Kennung (nur eingebaute Strecken haben eine) */
export function liveRouteName(r: Pick<LiveRider, "route">): string | null {
  return r.route && isBuiltInRoute(r.route) ? virtualRoute(r.route).name : null;
}

/**
 * Fahrbild links: wer gerade faehrt und wo. Klick auf einen Mitfahrer zeigt ihn mit Namen auf der Minikarte (gleiche Strecke);
 * vor der Fahrt laesst sich seine Strecke mit „Mitfahren“ uebernehmen.
 */
export const LivePanel = memo(function LivePanel({ live, now, routeId, selected, onSelect, onRide, onOpenCommunity }: Props) {
  const { state, riders } = live;
  if (state === "unavailable") return null;
  const recentWaves = live.waves.filter((w) => now - w.at < WAVE_SHOW_MS);
  const sinceFetch = live.fetchedAt && now ? (now - live.fetchedAt) / 1000 : 0;
  const onMine = riders.filter((r) => r.route === routeId).length;
  const showList = state !== "notJoined" && state !== "disabled";
  return (
    <section className="panel live-friends" aria-label="Gemeinsam fahren">
      <div className="lf-head">
        <b>Gemeinsam fahren</b>
        {showList && riders.length > 0 && <span className="chip ok" title="Verbundene Mitglieder, die gerade fahren">{riders.length} unterwegs</span>}
        {state === "live" && riders.length === 0 && <span className="chip ok" title="Deine Werte sehen nur gegenseitig verbundene Mitglieder">live</span>}
        {state === "offline" && <span className="chip" title="Community-Server gerade nicht erreichbar">offline</span>}
      </div>
      {state === "notJoined" && (
        <div className="lf-empty">
          <p className="muted small">Mit der Community siehst du hier, wer gerade fährt – und auf welcher Strecke.</p>
          {onOpenCommunity && <button className="btn sm" onClick={onOpenCommunity}>Zur Community</button>}
        </div>
      )}
      {state === "disabled" && <p className="muted small">Wer gerade fährt, siehst du, wenn du selbst live teilst: Profil → Einstellungen → Community → „Live mit Verbundenen teilen“.</p>}
      {state === "sim" && <p className="muted small">Mit dem Simulator wird nichts geteilt – du siehst nur, wer wo fährt.</p>}
      {showList && riders.length === 0 && <p className="muted small">Gerade fährt niemand, mit dem du verbunden bist.</p>}
      {state === "waiting" && riders.length > 0 && (
        <p className="muted small lf-tip">{onMine === riders.length
          ? `Ihr fahrt dieselbe Strecke – nach dem Start siehst du ${riders.length === 1 ? riders[0]!.author.displayName : "alle"} auf der Minikarte.`
          : onRide ? "„Mitfahren“ wählt dieselbe Strecke und Welt. Werte und Position siehst du, sobald du losfährst." : "Werte und Position siehst du, sobald du losfährst."}</p>
      )}
      {recentWaves.map((w, i) => <div key={`${w.name}-${w.at}-${i}`} className="lf-wave" role="status">👋 {w.name} winkt dir zu</div>)}
      {showList && riders.length > 0 && (
        <ul className="lf-list">
          {riders.slice(0, MAX_SHOWN).map((r) => {
            const id = r.author.publicId;
            const where = liveRouteName(r);
            const same = !!r.route && r.route === routeId;
            const vals = hasValues(r);
            const sel = selected === id;
            const canRide = !!onRide && !!where && !same;
            return (
              <li key={id} className={`${r.paused ? "paused" : ""}${sel ? " sel" : ""}${same ? " same" : ""}`}>
                <button className="lf-pick" onClick={() => onSelect(sel ? null : id)} aria-pressed={sel}
                  title={same && vals ? "Auf der Karte zeigen" : "Auswählen"} aria-label={`${r.author.displayName} – ${where ?? r.name ?? MODE[r.mode]}${sel ? " (ausgewählt)" : ""}`}>
                  <AvatarView avatar={r.author.avatar} name={r.author.displayName} size={30} />
                  <span className="lf-main">
                    <span className="lf-name">{r.author.displayName}{r.paused && <small> · Pause</small>}</span>
                    <span className="lf-where">
                      <span className="lf-route">📍 {where ?? (r.name?.split(" · ").at(-1) || MODE[r.mode])}</span>
                      {same && <span className="chip ok lf-same">deine Strecke</span>}
                    </span>
                    {vals && (
                      <span className="lf-vals"><span><b>{fmtNum(liveKm(r, sinceFetch), 1)}</b> km</span> · <span><b>{r.kmh}</b> km/h</span>
                        {r.watts !== undefined && <> · <span><b>{r.watts}</b> W</span></>} · <span>{fmtLiveDuration(r.sec)}</span></span>
                    )}
                    <small className="lf-what">{r.mode === "workout" && r.name ? r.name.split(" · ")[0] : MODE[r.mode]}</small>
                  </span>
                </button>
                <span className="lf-actions">
                  {canRide && <button className="btn sm lf-ride" onClick={() => onRide!(r.route!)} aria-label={`Strecke ${where} von ${r.author.displayName} übernehmen`} title={`Strecke „${where}“ wählen`}>Mitfahren</button>}
                  {state === "live" && vals && (
                    <button className="mini-btn lf-wave-btn" disabled={live.waved.has(id)} onClick={() => void live.wave(id)} aria-label={`${r.author.displayName} zuwinken`} title="Zuwinken">👋</button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {showList && riders.length > MAX_SHOWN && <small className="muted">+{riders.length - MAX_SHOWN} weitere</small>}
    </section>
  );
});
