import { memo } from "react";
import { fmtLiveDuration, liveKm } from "@rideapp/core";
import { AvatarView } from "../components/Avatar";
import { fmtNum } from "../theme";
import { WAVE_SHOW_MS, type LiveRide } from "./useLiveRide";

const MAX_SHOWN = 5;
const MODE: Record<string, string> = { workout: "Training", route: "Strecke", free: "Free Ride" };

/** Fahrbild links: verbundene Mitfahrer, die gerade auch fahren. `now` kommt vom 1-Hz-Takt des Fahrbilds. */
export const LivePanel = memo(function LivePanel({ live, now }: { live: LiveRide; now: number }) {
  const { state, riders } = live;
  if (state === "unavailable") return null;
  const recentWaves = live.waves.filter((w) => now - w.at < WAVE_SHOW_MS);
  const sinceFetch = live.fetchedAt ? (now - live.fetchedAt) / 1000 : 0;
  return (
    <div className="panel live-friends" aria-label="Gemeinsam fahren">
      <div className="lf-head">
        <b>Gemeinsam fahren</b>
        {state === "live" && <span className="chip ok" title="Deine Werte sehen nur gegenseitig verbundene Mitglieder">{riders.length ? `${riders.length} live` : "live"}</span>}
        {state === "offline" && <span className="chip" title="Community-Server gerade nicht erreichbar">offline</span>}
      </div>
      {state === "disabled" && <p className="muted small">Live mit Verbundenen teilen: Profil → Einstellungen → Community.</p>}
      {state === "sim" && <p className="muted small">Mit dem Simulator wird nichts geteilt.</p>}
      {state === "waiting" && <p className="muted small">Verbundene, die gerade fahren, siehst du, sobald du losfährst.</p>}
      {(state === "live" || state === "offline") && riders.length === 0 && <p className="muted small">Gerade fährt niemand, mit dem du verbunden bist.</p>}
      {recentWaves.map((w, i) => <div key={`${w.name}-${w.at}-${i}`} className="lf-wave" role="status">👋 {w.name} winkt dir zu</div>)}
      {riders.length > 0 && (
        <ul className="lf-list">
          {riders.slice(0, MAX_SHOWN).map((r) => (
            <li key={r.author.publicId} className={r.paused ? "paused" : ""}>
              <AvatarView avatar={r.author.avatar} name={r.author.displayName} size={30} />
              <div className="lf-main">
                <span className="lf-name">{r.author.displayName}{r.paused && <small> · Pause</small>}</span>
                <span className="lf-vals"><span><b>{fmtNum(liveKm(r, sinceFetch), 1)}</b> km</span> · <span><b>{r.kmh}</b> km/h</span>{r.watts !== undefined && <> · <span><b>{r.watts}</b> W</span></>} · <span>{fmtLiveDuration(r.sec)}</span></span>
                <small className="lf-what">{r.name ?? MODE[r.mode]}</small>
              </div>
              <button className="mini-btn lf-wave-btn" disabled={live.waved.has(r.author.publicId)} onClick={() => void live.wave(r.author.publicId)}
                aria-label={`${r.author.displayName} zuwinken`} title="Zuwinken">👋</button>
            </li>
          ))}
        </ul>
      )}
      {riders.length > MAX_SHOWN && <small className="muted">+{riders.length - MAX_SHOWN} weitere</small>}
    </div>
  );
});
