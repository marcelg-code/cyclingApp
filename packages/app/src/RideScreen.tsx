import { useEffect, useMemo } from "react";
import {
  VIRTUAL_ROUTES, bestEffortsLastDays, funUnit, hrZone, inFunUnit, levelFor, powerZone, powerZoneRanges, routeAt, stepPercent,
  wattsPerKg, type PowerZone, type RideRecord, type UserProfile, type Workout,
} from "@rideapp/core";
import { HR_COLORS, ZONES, ZONE_COLORS, ZONE_NAMES, fmtDur, fmtNum, fmtTime, windowLabel } from "./theme";
import { AUTO, LIVE_BEST_WINDOWS, type Block, type Ride, type Sample } from "./useRide";
import { World } from "./ride/World";
import { WorkoutProfile } from "./ride/WorkoutProfile";
import { ZoneDistribution } from "./components/ui";
import { IconBolt, IconCadence, IconClock, IconDrop, IconFlame, IconHeart, IconMountain, IconRoute, IconSpeed, IconStar } from "./components/icons";

const W_STEP = 10;

interface Props {
  ride: Ride;
  profile: UserProfile;
  workout: Workout;
  workouts: Workout[];
  rides: RideRecord[];
  totalDrops: number;
  routeId: string;
  onRoute: (id: string) => void;
  onSelect: (id: string) => void;
  onOpenTrainings: () => void;
}

export function RideScreen({ ride, profile, workout, workouts, rides, totalDrops, routeId, onRoute, onSelect, onOpenTrainings }: Props) {
  const { ftp, live, status, elapsed, analysis, target, power3s, isFree, total, current, targetCadence, virtual, route } = ride;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "SELECT" || tag === "INPUT" || tag === "TEXTAREA") return;
      // Auch wenn ein Knopf den Fokus hat: Tasten steuern die Fahrt (Leertaste loest den Knopf nicht zusaetzlich aus)
      if (e.code === "Space") { e.preventDefault(); ride.toggle(); }
      if (e.key === "ArrowUp") { e.preventDefault(); void ride.adjust(W_STEP, e.shiftKey); }
      if (e.key === "ArrowDown") { e.preventDefault(); void ride.adjust(-W_STEP, e.shiftKey); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ride]);

  // Beim Start den Fokus von Auswahllisten/Knoepfen loesen, damit ↑ ↓ sofort die Intensitaet steuern
  useEffect(() => {
    if (status === "idle") return;
    const el = document.activeElement as HTMLElement | null;
    if (el && (el.tagName === "SELECT" || el.tagName === "BUTTON")) el.blur();
  }, [status]);

  const s = analysis.summary;
  const zone = powerZone(power3s, ftp);
  const color = ZONE_COLORS[zone];
  const shownTarget = target ?? live.targetPower ?? null;
  const targetZone = shownTarget !== null ? powerZone(shownTarget, ftp) : null;
  const diff = shownTarget !== null ? Math.round(power3s - shownTarget) : null;
  const onTarget = diff !== null && Math.abs(diff) <= Math.max(10, (shownTarget ?? 0) * 0.05);
  const countdown = current && current.remaining <= 5 && current.next && status === "running" ? current.remaining : null;
  const grade = routeAt(route, route.profile.grade, virtual.distM) * 100;
  const lapKm = (virtual.distM % route.lengthM) / 1000;

  return (
    <div className="ride3" style={{ ["--zone" as string]: color }}>
      <aside className="ride-left">
        <PowerTile watts={power3s} zone={zone} wkg={wattsPerKg(power3s, profile.weightKg)} />
        <BlocksPanel ride={ride} />
        <BestsPanel ride={ride} rides={rides} />
      </aside>

      <section className="ride-center">
        <div className="world-wrap">
          <World route={route} distM={virtual.distM} speedMs={virtual.speedMs} cadence={live.cadence} color={color} moving={status === "running" || status === "autoPaused" || status === "confirmEnd"} />

          <div className="hud-top" style={{ ["--tz" as string]: targetZone ? ZONE_COLORS[targetZone] : "#8d99b3" }}>
            <div className="hud-target">
              <span className="hud-label">{isFree ? "Ziel (ERG)" : "Zielleistung"}</span>
              <b>{shownTarget ?? "–"}<small>W</small></b>
              {targetCadence && <span className="hud-sub">{targetCadence} rpm</span>}
            </div>
            <div className="hud-time">
              <span className="hud-label">{isFree ? "Fahrzeit" : current ? (current.segment.step.label ?? "Abschnitt") : "Workout"}</span>
              <b>{isFree ? fmtTime(elapsed) : current ? fmtTime(current.remaining) : fmtTime(Math.max(0, total - elapsed))}</b>
              {!isFree && current?.next && <span className="hud-sub">danach {Math.round(((stepPercent(current.next.step) / 100) * ftp * ride.intensity) / 100)} W · {fmtDur(current.next.step.durationSec)}</span>}
            </div>
            {shownTarget !== null && status === "running" && (
              <div className={`hud-diff ${onTarget ? "on" : "off"}`}>{onTarget ? "✓ im Ziel" : diff! > 0 ? `+${diff} W` : `${diff} W`}</div>
            )}
          </div>

          <div className="hud-corner left"><IconMountain /> <b>{grade >= 0 ? "+" : ""}{fmtNum(grade, 1)} %</b><span>{route.name}</span></div>
          <div className="hud-corner right"><IconRoute /> <b>{fmtNum(lapKm, 1)}</b><span>/ {fmtNum(route.lengthM / 1000, 1)} km</span></div>

          {countdown !== null && <div className="hud-countdown" role="status">{countdown}</div>}
          <StatusOverlay ride={ride} />
        </div>
        <ElevationStrip ride={ride} />
        {!isFree && <WorkoutProfile workout={workout} elapsed={elapsed} ftp={ftp} height={56} />}
        <section className="panel ride-charts">
          <div className="chart-head"><span>Leistung · letzte 5 min</span><span className="muted">gestrichelt: Ziel · Linie: FTP {ftp} W</span></div>
          <PowerChart samples={ride.samples} ftp={ftp} />
          <div className="chart-head"><span>Herzfrequenz</span>{s.avgHr && <span className="muted">Ø {Math.round(s.avgHr)} bpm</span>}</div>
          <HrChart samples={ride.samples} maxHr={ride.maxHr} />
        </section>
      </section>

      <aside className="ride-right">
        <CompactStats ride={ride} profile={profile} totalDrops={totalDrops} />
        <section className="panel ride-zones">
          <div className="chart-head"><span>Zeit in Zonen</span></div>
          <ZoneDistribution seconds={s.powerZoneSec} />
        </section>
      </aside>

      <footer className="controls">
        <button className="btn primary big" onClick={ride.toggle} disabled={!live.hasTrainer || status === "finished"}>
          {status === "idle" ? "▶ Training starten" : status === "armed" ? "Abbrechen" : status === "running" ? "❚❚ Pause" : "▶ Fortsetzen"}
        </button>
        <button className="btn" onClick={() => void ride.finish()} disabled={elapsed === 0 || ride.saving}>{ride.saving ? "Speichere…" : "Beenden & speichern"}</button>
        {elapsed > 0 && <button className="btn danger" onClick={ride.reset}>Verwerfen</button>}
        <span className="spacer" />
        {isFree && (
          <span className="adj">
            <button className="btn" onClick={() => ride.adjust(-W_STEP)} disabled={!live.hasTrainer} aria-label="Zielwatt senken">− {W_STEP} W</button>
            <button className="btn" onClick={() => ride.adjust(W_STEP)} disabled={!live.hasTrainer} aria-label="Zielwatt erhöhen">+ {W_STEP} W</button>
          </span>
        )}
        <select value={routeId} onChange={(e) => onRoute(e.target.value)} aria-label="Strecke wählen" disabled={elapsed > 0}>
          {VIRTUAL_ROUTES.map((r) => <option key={r.id} value={r.id}>{r.name} · {fmtNum(r.lengthM / 1000, 1)} km · ↑ {Math.round(r.profile.gain)} Hm</option>)}
        </select>
        <select value={workout.id} onChange={(e) => onSelect(e.target.value)} disabled={elapsed > 0} aria-label="Workout wählen">
          {workouts.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
        <button className="btn" onClick={onOpenTrainings} disabled={elapsed > 0}>Trainings…</button>
      </footer>
      {!live.hasTrainer && <p className="hint">Kein Trainer verbunden – oben rechts auf „Trainer“ klicken.</p>}
      {ride.lastFinished && (
        <div className="notice ok toast" role="status">
          Training wurde nach {AUTO.pauseAfterSec + AUTO.askAfterSec + AUTO.endAfterSec} s ohne Treten automatisch beendet und gespeichert.
          <button className="btn" onClick={ride.dismissFinished}>OK</button>
        </div>
      )}
    </div>
  );
}

function PowerTile({ watts, zone, wkg }: { watts: number; zone: PowerZone; wkg: number }) {
  return (
    <div className="tile power compact">
      <div className="pt-row">
        <div className="tile-value"><IconBolt className="pt-icon" />{Math.round(watts)}<span className="unit">W</span></div>
        <div className="pt-side">
          <span className="zchip big" style={{ ["--zone" as string]: ZONE_COLORS[zone] }}>Z{zone}</span>
          <span className="pt-zone">{ZONE_NAMES[zone]}</span>
        </div>
      </div>
      <div className="wkg"><b>{fmtNum(wkg, 2)}</b> W/kg</div>
      <div className="zonebar" aria-hidden>
        {ZONES.map((z) => <div key={z} className={z === zone ? "seg active" : "seg"} style={{ background: ZONE_COLORS[z] }} />)}
      </div>
    </div>
  );
}

/** Belastungsbloecke: max. 10 sichtbar, absolvierte schieben sich raus. Sterne zeigen den Fortschritt. */
export function BlocksPanel({ ride }: { ride: Ride }) {
  const { blocks, ftp, intensity, isFree } = ride;
  if (isFree) {
    return <div className="panel blocks"><div className="blocks-head"><strong>Freie Fahrt</strong></div><p className="muted small">Keine Blöcke – Zielwatt mit ↑ ↓ steuern.</p></div>;
  }
  const done = blocks.filter((b) => b.status === "done").length;
  const firstOpen = blocks.findIndex((b) => b.status !== "done");
  const cur = firstOpen < 0 ? blocks.length : firstOpen;
  const start = Math.max(0, Math.min(cur - 2, blocks.length - 10));
  const visible = blocks.slice(start, start + 10);
  const scaled = (pct: number) => Math.round(((pct / 100) * ftp * intensity) / 100);
  return (
    <div className="panel blocks">
      <div className="blocks-head">
        <strong>Belastungsblöcke</strong>
        <span className="blocks-count"><IconStar filled className="star gold" /> {done} / {blocks.length}</span>
      </div>
      <div className="stars" aria-label={`${done} von ${blocks.length} Blöcken absolviert`}>
        {blocks.map((b, i) => <IconStar key={i} filled={b.status === "done"} className={starClass(b)} />)}
      </div>
      <div className={`intensity ${intensity !== 100 ? "changed" : ""}`}>
        <span>Intensität</span>
        <button className="mini-btn" onClick={() => ride.adjust(-1)} aria-label="Intensität senken">−</button>
        <b>{intensity} %</b>
        <button className="mini-btn" onClick={() => ride.adjust(1)} aria-label="Intensität erhöhen">+</button>
        {intensity !== 100 && <button className="link-btn" onClick={() => ride.setIntensity(100)}>auf 100 %</button>}
      </div>
      <ol className="block-list">
        {start > 0 && <li className="more">… {start} absolviert</li>}
        {visible.map((b) => {
          const st = b.segment.step;
          const pct = stepPercent(st);
          const z = powerZone(pct, 100);
          const watts = st.type === "ramp" ? `${scaled(st.fromPercent)}–${scaled(st.toPercent)}` : `${scaled(pct)}`;
          return (
            <li key={b.segment.index} className={b.status} style={{ ["--zone" as string]: ZONE_COLORS[z] }}>
              <IconStar filled={b.status === "done"} className={starClass(b)} />
              <span className="zchip">Z{z}</span>
              <span className="bl-label">{st.label ?? "Abschnitt"}</span>
              <b>{watts}<small> W</small></b>
              <span className="bl-dur">{b.status === "current" ? fmtTime(st.durationSec * (1 - b.progress)) : fmtDur(st.durationSec)}</span>
              {b.status === "current" && <i className="bl-progress" style={{ width: `${b.progress * 100}%` }} />}
            </li>
          );
        })}
        {start + 10 < blocks.length && <li className="more">+ {blocks.length - start - 10} weitere</li>}
      </ol>
    </div>
  );
}
const starClass = (b: Block) => (b.status === "current" ? "star current" : b.status === "done" ? ((b.compliance ?? 1) >= 0.8 ? "star gold" : "star silver") : "star todo");

/** Bestwerte dieser Fahrt vs. die letzten 90 Tage. */
function BestsPanel({ ride, rides }: { ride: Ride; rides: RideRecord[] }) {
  const ref90 = useMemo(() => bestEffortsLastDays(rides, 90, Date.now(), [...LIVE_BEST_WINDOWS]), [rides]);
  return (
    <div className="panel live-bests">
      <div className="blocks-head"><strong>Bestwerte</strong><span className="muted small">heute · 90 Tage</span></div>
      {LIVE_BEST_WINDOWS.map((w) => {
        const today = ride.analysis.bests[w] ?? null;
        const best = ref90[w]?.watts ?? null;
        const pr = today !== null && today > 0 && (best === null || today >= best);
        return (
          <div key={w} className={`lb-row ${today === null ? "empty" : ""}`}>
            <span>{windowLabel(w)}</span>
            <b>{today !== null ? Math.round(today) : "–"}</b>
            <span className="muted">{best !== null ? Math.round(best) : "–"}</span>
            <span className="lb-pr" title={pr ? "Neuer 90-Tage-Bestwert" : undefined}>{pr ? "🏆" : ""}</span>
          </div>
        );
      })}
    </div>
  );
}

function CompactStats({ ride, profile, totalDrops }: { ride: Ride; profile: UserProfile; totalDrops: number }) {
  const { live, analysis, targetCadence, virtual, elapsed, total, isFree } = ride;
  const hrZ = live.hr > 0 ? hrZone(live.hr, ride.maxHr) : null;
  const unit = funUnit(profile.rideEnergyUnit ?? "kcal");
  const energy = inFunUnit(unit, analysis.summary.workKj);
  const lvl = levelFor(totalDrops + analysis.drops);
  const cadOff = !!targetCadence && ride.running && Math.abs(live.cadence - targetCadence) > 8;
  return (
    <ul className="cstats">
      <li style={{ color: hrZ ? HR_COLORS[hrZ - 1] : undefined }} title="Herzfrequenz">
        <IconHeart /><b>{live.hr > 0 ? Math.round(live.hr) : "–"}</b><small>bpm{hrZ ? ` · Z${hrZ}` : ""}</small>
      </li>
      <li className={cadOff ? "warn" : ""} title="Trittfrequenz">
        <IconCadence /><b>{Math.round(live.cadence)}</b><small>rpm{targetCadence ? ` · Ziel ${targetCadence}` : ""}</small>
      </li>
      <li title="Geschwindigkeit (virtuell)"><IconSpeed /><b>{fmtNum(virtual.speedMs * 3.6, 1)}</b><small>km/h</small></li>
      <li title="Distanz (virtuell)"><IconRoute /><b>{fmtNum(analysis.summary.distanceKm, 1)}</b><small>km</small></li>
      <li title="Fahrzeit"><IconClock /><b>{fmtTime(elapsed)}</b><small>{isFree ? "" : `von ${fmtTime(total)}`}</small></li>
      <li className="flame" title={unit.id === "kcal" ? "Verbrannte Kalorien" : unit.hint}>
        {unit.id === "kcal" ? <IconFlame /> : <span className="emoji">{unit.icon}</span>}
        <b>{fmtNum(energy, unit.id === "kcal" ? 0 : 1)}</b><small>{unit.plural}</small>
      </li>
      <li className="drops" title={`Level ${lvl.level} · ${lvl.title}`}>
        <IconDrop /><b>{analysis.drops}</b><small>Lvl {lvl.level}</small>
        <i className="lvl-mini"><i style={{ width: `${lvl.progress * 100}%` }} /></i>
      </li>
    </ul>
  );
}

/** Hinweise des Aufmerksamkeitsmodus (Start mit Tritt, Auto-Pause, Nachfrage, Ende). */
function StatusOverlay({ ride }: { ride: Ride }) {
  const { status, idleSec, live } = ride;
  if (status === "running") return null;
  if (status === "idle") {
    return (
      <div className="overlay soft">
        <strong>Bereit?</strong>
        <span>{live.hasTrainer ? "Start drücken (Leertaste) – los geht’s mit dem ersten Tritt." : "Zuerst oben rechts den Trainer verbinden."}</span>
      </div>
    );
  }
  if (status === "armed") return <div className="overlay pulse" role="status"><strong>Tritt in die Pedale</strong><span>Das Training startet automatisch mit dem ersten Tritt.</span></div>;
  if (status === "paused") return <div className="overlay"><strong>Pausiert</strong><span>Leertaste oder „Fortsetzen“.</span></div>;
  if (status === "autoPaused") {
    return (
      <div className="overlay warn" role="status">
        <strong>Pause – du trittst gerade nicht</strong>
        <span>Einfach weitertreten. Nachfrage in {AUTO.askAfterSec - idleSec} s.</span>
        <Countdown left={AUTO.askAfterSec - idleSec} total={AUTO.askAfterSec} />
      </div>
    );
  }
  if (status === "confirmEnd") {
    return (
      <div className="overlay danger" role="alertdialog" aria-label="Training beenden?">
        <strong>Training beenden?</strong>
        <span>Wird in {AUTO.endAfterSec - idleSec} s automatisch beendet und gespeichert.</span>
        <Countdown left={AUTO.endAfterSec - idleSec} total={AUTO.endAfterSec} />
        <div className="row-btns">
          <button className="btn primary" onClick={() => void ride.finish()}>Beenden & speichern</button>
          <button className="btn" onClick={ride.toggle}>Weiterfahren</button>
        </div>
      </div>
    );
  }
  if (status === "finished") {
    return (
      <div className="overlay success">
        <strong>Workout geschafft! 🎉</strong>
        <span>{ride.blocks.length} Blöcke absolviert.</span>
        <div className="row-btns">
          <button className="btn primary" onClick={() => void ride.finish()}>Speichern & analysieren</button>
          <button className="btn danger" onClick={ride.reset}>Verwerfen</button>
        </div>
      </div>
    );
  }
  return null;
}

const Countdown = ({ left, total }: { left: number; total: number }) => (
  <div className="cd-bar" aria-hidden><i style={{ width: `${Math.max(0, left / total) * 100}%` }} /></div>
);

/** Hoehenprofil der Runde mit Position und den naechsten 2 km. */
function ElevationStrip({ ride }: { ride: Ride }) {
  const r = ride.route;
  const W = 1000, H = 54;
  const ele = r.profile.ele;
  const lo = Math.min(...ele), hi = Math.max(...ele) + 5;
  const step = Math.max(1, Math.floor(ele.length / 400));
  const pts = ele.filter((_, i) => i % step === 0).map((e, j) => `${(((j * step) / (ele.length - 1)) * W).toFixed(1)},${(H - ((e - lo) / (hi - lo)) * (H - 6)).toFixed(1)}`);
  const pos = ((ride.virtual.distM % r.lengthM) / r.lengthM) * W;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="elev-strip" role="img" aria-label="Höhenprofil der Strecke">
      <polygon points={`0,${H} ${pts.join(" ")} ${W},${H}`} fill="#2a3a5c" />
      <rect x={pos} y={0} width={(2000 / r.lengthM) * W} height={H} fill="#ffffff" opacity={0.07} />
      {r.climbs.map((c, i) => <rect key={i} x={(c.startDist / r.lengthM) * W} y={H - 3} width={((c.endDist - c.startDist) / r.lengthM) * W} height={3} fill="#c45bff" />)}
      <line x1={pos} x2={pos} y1={0} y2={H} stroke="var(--zone)" strokeWidth={3} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function PowerChart({ samples, ftp }: { samples: Sample[]; ftp: number }) {
  const W = 600, H = 130, N = 300;
  const data = samples.slice(-N);
  const maxP = Math.max(ftp * 1.5, ...data.map((s) => Math.max(s.power, s.target ?? 0))) * 1.05;
  const y = (w: number) => H - (Math.min(w, maxP) / maxP) * H;
  const x = (i: number) => W - (data.length - 1 - i) * (W / (N - 1));
  const line = (pick: (s: Sample) => number | null) =>
    data.map((s, i) => { const v = pick(s); return v === null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`; }).filter(Boolean).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="chart" role="img" aria-label="Leistung der letzten 5 Minuten">
      {powerZoneRanges(ftp).map((z) => {
        const top = y(z.to ?? maxP), bottom = y(z.from);
        return bottom > top ? <rect key={z.zone} x={0} y={top} width={W} height={bottom - top} fill={ZONE_COLORS[z.zone]} opacity={0.1} /> : null;
      })}
      <line x1={0} x2={W} y1={y(ftp)} y2={y(ftp)} stroke="#fff" strokeOpacity={0.35} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
      {data.length > 1 && <polyline points={line((s) => s.target)} fill="none" stroke="#fff" strokeOpacity={0.55} strokeWidth={2} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />}
      {data.length > 1 && <polyline points={line((s) => s.power)} fill="none" stroke="var(--zone)" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
      {data.length < 2 && <text x={W / 2} y={H / 2} textAnchor="middle" fill="#8b97b0" fontSize={14}>Noch keine Daten</text>}
    </svg>
  );
}

function HrChart({ samples, maxHr }: { samples: Sample[]; maxHr: number }) {
  const W = 600, H = 60, N = 300;
  const data = samples.slice(-N);
  const lo = 60, hi = maxHr;
  const y = (v: number) => H - ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * H;
  const x = (i: number) => W - (data.length - 1 - i) * (W / (N - 1));
  const pts = data.map((s, i) => (s.hr > 0 ? `${x(i).toFixed(1)},${y(s.hr).toFixed(1)}` : null)).filter(Boolean).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="chart hr" role="img" aria-label="Herzfrequenz der letzten 5 Minuten">
      {pts && <polyline points={pts} fill="none" stroke="#ff6b8b" strokeWidth={2} vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}
