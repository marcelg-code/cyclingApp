import { useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_RIDER, effectiveLook, gateDistance, livePosM, outAndBackState, ridersOnRoute, routeOutline, TURNAROUND_NOTICE_M,
  bestEffortsLastDays, fuelPlanForWorkout, funUnit, trainingState, hrZone, inFunUnit, levelFor, powerZone, powerZoneRanges, routeAt, stepPercent,
  activeBike, bikeLook, wattsPerKg, type PowerZone, type RideRecord, type UserProfile, type Workout,
} from "@rideapp/core";
import { COVER_ICON, LANDMARK_INFO, SCENERY_LABEL, elevationAhead, nextHighlight, townAt, type PlacedItem, type PlacedSurroundings, type VirtualRoute } from "@rideapp/core";
import { usePlacedSurroundings } from "./outdoor/surroundings";
import { HR_COLORS, ZONES, ZONE_COLORS, ZONE_NAMES, fmtDur, fmtNum, fmtTime, windowLabel } from "./theme";
import { AUTO, LIVE_BEST_WINDOWS, isStale, useNow, type Block, type Ride, type Sample } from "./useRide";
import { World } from "./ride/World";
import { BikeArt } from "./components/BikeArt";
import { WorkoutProfile } from "./ride/WorkoutProfile";
import { ZoneDistribution } from "./components/ui";
import { FuelPanel, FuelReminder } from "./ride/FuelPanel";
import { useKeyboardCommands, type CommandBus, type HoldState } from "./controls/commands";
import { useAvatarProgress } from "./profile/useAvatarProgress";
import { useLiveRide } from "./community/useLiveRide";
import { LivePanel } from "./community/LivePanel";
import { IconBolt, IconCadence, IconClock, IconDrop, IconFlame, IconHeart, IconMountain, IconRoute, IconSpeed, IconStar } from "./components/icons";
import { InfoLink } from "./knowledge/InfoLink";


interface Props {
  ride: Ride;
  profile: UserProfile;
  workout: Workout;
  workouts: Workout[];
  rides: RideRecord[];
  totalDrops: number;
  routeId: string;
  routes: { builtIn: VirtualRoute[]; mine: VirtualRoute[] };
  onRoute: (id: string) => void;
  onSelect: (id: string) => void;
  onOpenTrainings: () => void;
  /** Fahrt im Tagebuch oeffnen (z. B. die mit dem Bestwert); die laufende Fahrt geht weiter */
  onOpenRide?: (id: string) => void;
  /** Garage oeffnen (Rad wechseln) */
  onOpenGarage?: () => void;
  /** Community oeffnen (noch nicht beigetreten) */
  onOpenCommunity?: () => void;
  bus: CommandBus;
}

export function RideScreen({ ride, profile, workout, workouts, rides, totalDrops, routeId, routes, onRoute, onSelect, onOpenTrainings, onOpenRide, onOpenGarage, onOpenCommunity, bus }: Props) {
  const { ftp, live, status, elapsed, analysis, target, power3s, isFree, total, current, targetCadence, virtual, route } = ride;

  // Tastatur und Zwift Controller senden Befehle ueber denselben Bus
  useKeyboardCommands(bus, true);
  const [flash, setFlash] = useState<{ text: string; at: number } | null>(null);
  // Beenden ohne Speichern: erst anhalten, dann auf der Seite nachfragen
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const askDiscard = () => { ride.hold(); setConfirmDiscard(true); };
  const doDiscard = () => { setConfirmDiscard(false); ride.discard(); };
  useEffect(() => { if (status === "idle") setConfirmDiscard(false); }, [status]);
  // Verpflegungs-Hinweis sichtbar: Start/Pause (Zwift A, Leertaste) quittiert ihn, statt die Fahrt anzuhalten
  const fuelAckRef = useRef<(() => void) | null>(null);
  useEffect(() => bus.subscribe((e) => {
    if (confirmDiscard) { if (e.command === "back") setConfirmDiscard(false); return; } // waehrend der Rueckfrage nichts fortsetzen
    if (e.command === "startPause" && fuelAckRef.current) {
      fuelAckRef.current();
      setFlash({ text: `${e.label} → Verpflegung erledigt`, at: Date.now() });
      return;
    }
    const res = ride.command(e.command, e.repeat);
    if (res) setFlash({ text: `${e.label} → ${res}`, at: Date.now() });
  }), [bus, ride, confirmDiscard]);
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(null), 1800); return () => clearTimeout(t); }, [flash]);
  // Gehaltene Befehle (Block ueberspringen): Fortschritt anzeigen, Abbruch kurz melden
  const [hold, setHold] = useState<HoldState | null>(null);
  useEffect(() => bus.onHold((h) => setHold(h.status === "done" ? null : h)), [bus]);
  useEffect(() => { if (hold?.status !== "cancelled") return; const t = setTimeout(() => setHold(null), 2200); return () => clearTimeout(t); }, [hold]);

  // Verpflegung: Plan aus Workout, Trainingsstand und Vorlieben; Erinnerung zur Einnahmezeit
  const fuel = useMemo(() => fuelPlanForWorkout(workout, {
    ftp, weightKg: profile.weightKg, state: trainingState(rides), prefs: profile.fuel, indoor: true, freeRideSec: 5400,
  }), [workout, ftp, profile.weightKg, profile.fuel, rides]);
  const [fuelDone, setFuelDone] = useState<Set<number>>(new Set());
  useEffect(() => { if (status === "idle") setFuelDone(new Set()); }, [status]);
  const dueFuel = status === "running" ? fuel.events.find((e) => ride.planT >= e.atSec && ride.planT < e.atSec + 30 && !fuelDone.has(e.atSec)) : undefined;
  const ackFuel = dueFuel ? () => setFuelDone((s) => new Set(s).add(dueFuel.atSec)) : null;
  fuelAckRef.current = ackFuel;

  // Beim Start den Fokus von Auswahllisten/Knoepfen loesen, damit ↑ ↓ sofort die Intensitaet steuern
  useEffect(() => {
    if (status === "idle") return;
    const el = document.activeElement as HTMLElement | null;
    if (el && (el.tagName === "SELECT" || el.tagName === "BUTTON")) el.blur();
  }, [status]);

  const now = useNow();
  // Gemeinsam fahren: schlanke Werte an Verbundene (nur echte Trainer, nur waehrend der Fahrt)
  const liveRide = useLiveRide({
    active: status === "running" || status === "paused" || status === "autoPaused" || status === "confirmEnd",
    simulated: !live.trainerId || live.trainerId.startsWith("sim-"),
    input: () => ({
      distM: virtual.distM, speedMs: virtual.speedMs, elapsedSec: elapsed, paused: status !== "running", power3s,
      mode: !isFree ? "workout" : ride.simMode ? "route" : "free", workoutName: isFree ? undefined : workout.name, routeId: route.id, routeName: route.name,
    }),
  });
  // Mitfahrer auf derselben Strecke: Position auf der Minikarte (fortgeschrieben), Auswahl per Klick links oder auf der Karte
  const [selectedRider, setSelectedRider] = useState<string | null>(null);
  const sinceFetch = liveRide.fetchedAt ? Math.max(0, (now - liveRide.fetchedAt) / 1000) : 0;
  const mates = ridersOnRoute(liveRide.riders, route.id).map((r) => ({
    id: r.author.publicId, name: r.author.displayName, color: r.author.avatar.color, paused: r.paused,
    posM: livePosM({ km: r.km!, kmh: r.kmh ?? 0, paused: r.paused, ageSec: r.ageSec ?? 0 }, sinceFetch, route.lengthM),
  }));
  useEffect(() => { if (selectedRider && !liveRide.riders.some((r) => r.author.publicId === selectedRider)) setSelectedRider(null); }, [liveRide.riders, selectedRider]);
  const trainerStale = live.hasTrainer && isStale(live.trainerLastSeen, now);

  const s = analysis.summary;
  const zone = powerZone(power3s, ftp);
  const color = ZONE_COLORS[zone];
  const shownTarget = target ?? ride.requestedTarget ?? live.targetPower ?? null;
  const targetZone = shownTarget !== null ? powerZone(shownTarget, ftp) : null;
  const diff = shownTarget !== null ? Math.round(power3s - shownTarget) : null;
  const onTarget = diff !== null && Math.abs(diff) <= Math.max(10, (shownTarget ?? 0) * 0.05);
  const countdown = current && current.remaining <= 5 && current.next && status === "running" ? current.remaining : null;
  const grade = routeAt(route, route.profile.grade, virtual.distM) * 100;
  /** Meldung in der Mitte des Fahrbilds aktiv (Countdown, Bestwert, Trainer-Warnung, Halte-Ring, Rueckfrage) – dann kein Wende-Hinweis */
  const centerBusy = countdown !== null || !!flash || ride.trainerSync === "error" || !!hold || confirmDiscard;
  // echte Umgebung eigener Strecken (Gebaeude, Wahrzeichen, Flaechen) – fehlt bei eingebauten Strecken
  const surroundings = usePlacedSurroundings(route);
  /** Freie Fahrt mit festen Watt (Watt-Lock) */
  const wattLock = isFree && !ride.simMode;

  // eigener Look aus dem Avatar-Baukasten (Sondertrikot nur, wenn verdient)
  const progress = useAvatarProgress(rides);
  const look = useMemo(() => {
    const a = profile.avatar;
    if (a?.style === "rider" && a.rider) return effectiveLook(a.rider, progress);
    return { ...DEFAULT_RIDER, jersey: a?.color ?? DEFAULT_RIDER.jersey };
  }, [profile.avatar, progress]);
  // aktives Rad aus der Garage: Optik im Fahrbild
  const bike = activeBike(profile);
  const bikeVis = useMemo(() => bikeLook(bike), [bike]);

  // Naechster Block: Zielwatt, Zone und Tor (in der Welt und auf der Mini-Karte)
  const next = !isFree && current?.next ? current.next : null;
  const nextWatts = next ? Math.round(((stepPercent(next.step) / 100) * ftp * ride.intensity) / 100) : null;
  const nextZone = nextWatts !== null ? powerZone(nextWatts, ftp) : null;
  const nextColor = nextZone ? ZONE_COLORS[nextZone] : "#8d99b3";
  // Letzter Block: statt Tor der Zielbogen (Zieleinfahrt); nach dem Ziel bleibt er stehen
  const lastBlock = !isFree && !!current && !next;
  const finished = status === "finished" && !isFree;
  const gate = useMemo(() => {
    if (next && nextZone && current && status === "running") return { remainingSec: current.remaining, color: nextColor, label: `Z${nextZone} · ${nextWatts} W` };
    if (lastBlock && current && status === "running") return { remainingSec: current.remaining, color: FINISH_COLOR, label: "ZIEL", finish: true };
    if (finished) return { remainingSec: 0, color: FINISH_COLOR, label: "ZIEL", finish: true };
    return null;
  }, [next, nextZone, nextColor, nextWatts, current, status, lastBlock, finished]);
  const gateAt = gate && status === "running" ? gateDistance(virtual.distM, virtual.speedMs, gate.remainingSec) : null;
  const blockProgress = current ? Math.min(1, current.inStep / Math.max(1, current.segment.step.durationSec)) : 0;

  // Sekundentakt nur, wenn es Mitfahrer (Distanz fortschreiben) oder Winken gibt
  const livePanel = (
    <LivePanel live={liveRide} now={liveRide.riders.length || liveRide.waves.length ? now : 0} routeId={route.id}
      selected={selectedRider} onSelect={setSelectedRider} onRide={elapsed === 0 ? onRoute : undefined} onOpenCommunity={onOpenCommunity} />
  );

  return (
    <div className="ride3" style={{ ["--zone" as string]: color }}>
      <aside className="ride-left">
        <PowerTile watts={power3s} zone={zone} wkg={wattsPerKg(power3s, profile.weightKg)} stale={trainerStale} />
        <BlocksPanel ride={ride} />
        {/* Wer gerade mitfaehrt, steht vor den Bestwerten (sonst ganz unten) */}
        {liveRide.riders.length > 0 && livePanel}
        <BestsPanel ride={ride} rides={rides} onOpenRide={onOpenRide} onPr={(text) => setFlash({ text, at: Date.now() })} />
        {liveRide.riders.length === 0 && livePanel}
      </aside>

      <section className="ride-center">
        <div className="world-wrap">
          <World route={route} distM={virtual.distM} speedMs={virtual.speedMs} cadence={live.cadence} color={color} look={look} bike={bikeVis} gate={gate} celebrate={finished} surroundings={surroundings}
            moving={status === "running" || status === "autoPaused" || status === "confirmEnd"} />

          <div className="hud-top" style={{ ["--tz" as string]: targetZone ? ZONE_COLORS[targetZone] : "#8d99b3", ["--nz" as string]: nextColor }}>
            <div className={`hud-card${wattLock ? " locked" : ""}`}>
              <div className="hc-target hud-target">
                {ride.simMode ? (
                  <>
                    <span className="hud-label">Gang · Strecke</span>
                    <b>{ride.gear}<small>/24</small></b>
                    <span className="hud-sub">Widerstand {ride.effGrade >= 0 ? "+" : ""}{fmtNum(ride.effGrade, 1)} %</span>
                    {ride.trainerSync === "pending" && <em className="hud-sync">Trainer übernimmt …</em>}
                  </>
                ) : (
                  <>
                    <span className="hud-label">{wattLock ? "🔒 Watt-Lock" : ride.intensity !== 100 ? `Ziel · ${ride.intensity} %` : "Zielleistung"}</span>
                    <b>{shownTarget ?? "–"}<small>W</small></b>
                    <span className="hc-zone">
                      {targetZone ? <i>Z{targetZone} {ZONE_NAMES[targetZone]}</i> : null}
                      {targetCadence && <em>{targetCadence} rpm</em>}
                      {ride.trainerSync === "pending" && <em className="hud-sync">Trainer übernimmt …</em>}
                      {shownTarget !== null && status === "running" && <em className={`hud-diff ${onTarget ? "on" : "off"}`}>{onTarget ? "✓ im Ziel" : diff! > 0 ? `+${diff} W` : `${diff} W`}</em>}
                    </span>
                  </>
                )}
              </div>
              <div className="hc-time hud-time">
                <span className="hud-label">{isFree ? "Fahrzeit" : current ? `${current.segment.step.label ?? "Block"} · ${current.segment.index + 1}/${ride.blocks.length}` : "Workout"}</span>
                <b>{isFree ? fmtTime(elapsed) : current ? fmtTime(current.remaining) : fmtTime(Math.max(0, total - ride.planT))}</b>
                {!isFree && current && (
                  <>
                    <span className="hc-bar" role="progressbar" aria-label="Fortschritt im Block" aria-valuenow={Math.round(blockProgress * 100)} aria-valuemin={0} aria-valuemax={100}>
                      <i style={{ width: `${blockProgress * 100}%` }} />
                    </span>
                    <span className="hud-sub">{fmtTime(current.inStep)} von {fmtDur(current.segment.step.durationSec)}</span>
                  </>
                )}
              </div>
              {next && nextWatts !== null && (
                <div className="hc-next" title="Nächster Block">
                  <span className="hud-label">Danach</span>
                  <b>{nextWatts}<small>W</small></b>
                  <span className="hud-sub">Z{nextZone} · {fmtDur(next.step.durationSec)}</span>
                </div>
              )}
              {lastBlock && (
                <div className="hc-next hc-finish" title="Letzter Block – danach Ziel">
                  <span className="hud-label">Danach</span>
                  <b aria-hidden>🏁</b>
                  <span className="hud-sub">Ziel</span>
                </div>
              )}
            </div>
            {/* Wende-Hinweis direkt unter der Zielbox und nie breiter als sie: verdeckt weder Steigung noch Karte; Meldungen in der Mitte haben Vorrang */}
            {!centerBusy && <TurnaroundNotice route={route} distM={virtual.distM} />}
          </div>

          <GradeBadge grade={grade} routeName={route.name} route={route} distM={virtual.distM} />
          {/* rechte Spalte im Fahrbild: Karte, darunter Hinweise zu Objekten der Umgebung */}
          <div className="hud-right">
            <MiniMap route={route} distM={virtual.distM} gateAt={gateAt} gateColor={gate?.finish ? FINISH_COLOR : nextColor} finish={!!gate?.finish} mates={mates} selected={selectedRider} onSelect={setSelectedRider} landmarks={surroundings?.highlights} where={whereText(surroundings, virtual.distM)} />
            <LandmarkNotice surroundings={surroundings} distM={virtual.distM} />
          </div>
          {countdown !== null && <div className="hud-countdown" role="status">{countdown}</div>}
          {flash && <div className="hud-flash" role="status">{flash.text}</div>}
          {ride.trainerSync === "error" && (
            <div className="hud-alert" role="alert">
              <b>Trainer übernimmt den Widerstand nicht.</b> {ride.trainerError}
              <small>Wird alle 2 s erneut gesendet. Hilft das nicht: Zwift/Wahoo-App schließen und den Trainer über das Verbindungs-Symbol neu verbinden.</small>
            </div>
          )}
          {hold && hold.command === "nextBlock" && !isFree && ride.current && status !== "idle" && !confirmDiscard && <HoldIndicator hold={hold} />}
          {hold && hold.command === "toggleMode" && isFree && !confirmDiscard && <HoldIndicator hold={hold} lock={!wattLock} />}
          {dueFuel && <FuelReminder event={dueFuel} onDone={ackFuel!} />}
          {confirmDiscard
            ? <DiscardOverlay ride={ride} onConfirm={doDiscard} onCancel={() => setConfirmDiscard(false)} />
            : <StatusOverlay ride={ride} onDiscard={askDiscard} />}
        </div>
        <ElevationStrip ride={ride} />
        {!isFree && <WorkoutProfile workout={workout} elapsed={ride.planT} ftp={ftp} height={56} />}
        <section className="panel ride-charts">
          <div className="chart-head"><span>Leistung · letzte 5 min</span><span className="muted">gestrichelt: Ziel · Linie: FTP {ftp} W</span></div>
          <PowerChart samples={ride.samples} ftp={ftp} />
          <div className="chart-head"><span>Herzfrequenz</span>{s.avgHr && <span className="muted">Ø {Math.round(s.avgHr)} bpm</span>}</div>
          <HrChart samples={ride.samples} maxHr={ride.maxHr} />
        </section>
      </section>

      <aside className="ride-right">
        <CompactStats ride={ride} profile={profile} totalDrops={totalDrops} />
        <FuelPanel plan={fuel} planT={ride.planT} prefs={profile.fuel} started={status !== "idle"} />
        <section className="panel ride-zones">
          <div className="chart-head"><span>Zeit in Zonen <InfoLink topic="power-zones" label="Leistungszonen" /></span></div>
          <ZoneDistribution seconds={s.powerZoneSec} />
        </section>
      </aside>

      <footer className="controls">
        <button className="btn primary big" onClick={ride.toggle} disabled={!live.hasTrainer || status === "finished"}>
          {status === "idle" ? "▶ Training starten" : status === "armed" ? "Abbrechen" : status === "running" ? "❚❚ Pause" : "▶ Fortsetzen"}
        </button>
        <button className="btn" onClick={() => void ride.finish()} disabled={elapsed === 0 || ride.saving}>{ride.saving ? "Speichere…" : "Beenden & speichern"}</button>
        {elapsed > 0 && <button className="btn danger" onClick={askDiscard} disabled={confirmDiscard || ride.saving}>Ohne Speichern beenden</button>}
        <span className="spacer" />
        {isFree && (
          <span className="adj">
            <button className={`btn lock-btn${wattLock ? " on" : ""}`} onClick={() => ride.command("toggleMode")} disabled={!live.hasTrainer} aria-pressed={wattLock}
              title="Watt-Lock: feste Watt wie im Training. Tastatur L oder ↑+↓ 3 s halten · Zwift: Hoch- und Runterschalten 3 s halten">{wattLock ? "🔒 Watt-Lock lösen" : "🔓 Watt-Lock"}</button>
            <button className="btn" onClick={() => ride.command("shiftDown")} disabled={!live.hasTrainer} aria-label={ride.simMode ? "Gang runter" : "Zielwatt senken"}>{ride.simMode ? "Gang −" : "− 1 W"}</button>
            <button className="btn" onClick={() => ride.command("shiftUp")} disabled={!live.hasTrainer} aria-label={ride.simMode ? "Gang hoch" : "Zielwatt erhöhen"}>{ride.simMode ? "Gang +" : "+ 1 W"}</button>
            {wattLock && <button className="btn" onClick={() => ride.command("bigUp")} disabled={!live.hasTrainer} aria-label="Zielwatt um 10 W erhöhen">+ 10 W</button>}
          </span>
        )}
        {!isFree && elapsed > 0 && ride.current && <button className="btn" onClick={() => ride.command("nextBlock")} title="Controller: Y 5 s halten · Tastatur: N 5 s halten">Block überspringen ⏭</button>}
        <select value={routeId} onChange={(e) => onRoute(e.target.value)} aria-label="Strecke wählen" disabled={elapsed > 0}>
          {(Object.keys(SCENERY_LABEL) as (keyof typeof SCENERY_LABEL)[]).map((sc) => (
            <optgroup key={sc} label={`Welt: ${SCENERY_LABEL[sc]}`}>
              {routes.builtIn.filter((r) => r.scenery === sc).sort((a, b) => a.lengthM - b.lengthM)
                .map((r) => <option key={r.id} value={r.id}>{r.name} · {fmtNum(r.lengthM / 1000, 1)} km · ↑ {Math.round(r.gainM)} Hm</option>)}
            </optgroup>
          ))}
          {routes.mine.length > 0 && (
            <optgroup label="Meine Strecken">
              {routes.mine.map((r) => <option key={r.id} value={r.id}>{r.name} · {fmtNum(r.lengthM / 1000, 1)} km · ↑ {Math.round(r.gainM)} Hm</option>)}
            </optgroup>
          )}
        </select>
        <select value={workout.id} onChange={(e) => onSelect(e.target.value)} disabled={elapsed > 0} aria-label="Workout wählen">
          {workouts.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
        {elapsed === 0 && <button className="btn" onClick={onOpenTrainings}>Trainings…</button>}
        {elapsed === 0 && onOpenGarage && (
          <button className="ride-bike" onClick={onOpenGarage} title="Aktives Rad – in der Garage wechseln" aria-label={`Aktives Rad: ${bike.name} – in der Garage wechseln`}>
            <BikeArt bike={bike} width={48} title={bike.name} />{bike.name}
          </button>
        )}
      </footer>
      {ride.saveError && <div className="notice bad" role="alert">{ride.saveError}</div>}
      {ride.draft && status === "idle" && (
        <div className="notice warn" role="status" aria-label="Unterbrochene Fahrt">
          Unterbrochene Fahrt gefunden: {ride.draft.workout.steps.length ? ride.draft.workout.name : "Freie Fahrt"} vom {new Date(ride.draft.startedAt).toLocaleString("de-DE")} · {fmtDur(ride.draft.samples.length)}.
          <span className="row-btns">
            <button className="btn primary sm" onClick={() => void ride.recoverDraft(true)}>Fahrt speichern</button>
            <button className="btn sm" onClick={() => void ride.recoverDraft(false)}>Verwerfen</button>
          </span>
        </div>
      )}
      {!live.hasTrainer && <p className="hint">Kein Trainer verbunden – oben rechts auf das Verbindungs-Symbol klicken → Trainer.</p>}
      {ride.lastFinished && (
        <div className="notice ok toast" role="status">
          Training wurde nach {AUTO.pauseAfterSec + AUTO.askAfterSec + AUTO.endAfterSec} s ohne Treten automatisch beendet und gespeichert.
          <button className="btn" onClick={ride.dismissFinished}>OK</button>
        </div>
      )}
    </div>
  );
}

/** Farbe fuer Zielbogen/Ziel-Markierung */
const FINISH_COLOR = "#f4f4f4";

export interface MapMate { id: string; name: string; color: string; posM: number; paused: boolean }

/**
 * Mini-Karte oben rechts: Streckenverlauf, eigene Position, das naechste Tor in der Farbe der naechsten Zone und
 * Mitfahrer auf derselben Strecke (Name beim Darueberfahren bzw. wenn links ausgewaehlt).
 */
export function MiniMap({ route, distM, gateAt, gateColor, finish = false, mates = [], selected = null, onSelect, landmarks, where }: {
  route: VirtualRoute; distM: number; gateAt: number | null; gateColor: string; finish?: boolean; mates?: MapMate[]; selected?: string | null; onSelect?: (id: string | null) => void;
  /** benannte Wahrzeichen der echten Umgebung (Symbol in der Karte) */
  landmarks?: readonly PlacedItem[];
  /** wo bin ich (Ort bzw. naechster Ort), aus der echten Umgebung */
  where?: string | null;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const outline = useMemo(() => routeOutline(route), [route]);
  const path = useMemo(() => outline.pts.map(([x, y], i) => `${i ? "L" : "M"}${(6 + x * 88).toFixed(1)} ${(6 + y * 88).toFixed(1)}`).join(""), [outline]);
  const pos = (d: number) => { const [x, y] = outline.at(d); return [6 + x * 88, 6 + y * 88] as const; };
  const [px, py] = pos(distM);
  const g = gateAt !== null && gateAt - distM < route.lengthM ? pos(gateAt) : null;
  const toGate = gateAt !== null ? gateAt - distM : null;
  const lapKm = (((distM % route.lengthM) + route.lengthM) % route.lengthM) / 1000;
  const lap = Math.floor(Math.max(0, distM) / route.lengthM) + 1;
  const [sx, sy] = pos(0);
  const oab = outAndBackState(route, distM);
  const turn = route.turnaroundM !== undefined ? pos(route.turnaroundM) : null;
  const marks = useMemo(() => mapLandmarks(landmarks, route.turnaroundM), [landmarks, route.turnaroundM]);
  return (
    <div className="minimap" aria-label={`Streckenkarte ${route.name}${mates.length ? ` · ${mates.length} Mitfahrer` : ""}`}>
      <div className="mm-plot">
      <svg viewBox="0 0 100 100" aria-hidden>
        <path d={path} className="mm-road" />
        <path d={path} className="mm-line" />
        <rect x={sx - 2.5} y={sy - 2.5} width={5} height={5} className="mm-start" />
        {marks.map((m, i) => {
          const [x, y] = pos((m.x0 + m.x1) / 2);
          return <text key={i} x={x} y={y + 2.2} className="mm-lm" textAnchor="middle"><title>{m.name}</title>{iconOf(m)}</text>;
        })}
        {turn && <g className="mm-turn"><circle cx={turn[0]} cy={turn[1]} r={4} /><text x={turn[0]} y={turn[1] + 2.4} textAnchor="middle">↶</text><title>Wendepunkt</title></g>}
        {g && <circle cx={g[0]} cy={g[1]} r={4.2} className={`mm-gate${finish ? " finish" : ""}`} style={{ stroke: gateColor }} />}
        {mates.map((m) => {
          const [x, y] = pos(m.posM);
          const on = m.id === selected || m.id === hover;
          return (
            <g key={m.id} className={`mm-mate${on ? " on" : ""}${m.paused ? " paused" : ""}`}>
              <circle cx={x} cy={y} r={on ? 4.4 : 3.4} style={{ fill: m.color }} />
              {/* groessere, unsichtbare Trefferflaeche zum Darueberfahren/Klicken */}
              <circle cx={x} cy={y} r={8} className="mm-hit" onMouseEnter={() => setHover(m.id)} onMouseLeave={() => setHover((h) => (h === m.id ? null : h))}
                onClick={() => onSelect?.(selected === m.id ? null : m.id)} />
            </g>
          );
        })}
        <circle cx={px} cy={py} r={4} className="mm-me" />
      </svg>
      {mates.filter((m) => m.id === selected || m.id === hover).map((m) => {
        const [x, y] = pos(m.posM);
        return <span key={m.id} className="mm-tag" role="status" style={{ left: `${x}%`, top: `${y}%`, borderColor: m.color }}>{m.name}{m.paused ? " · Pause" : ""}</span>;
      })}
      </div>
      <div className="mm-txt">
        <span>{lap > 1 && <span className="mm-lap">Runde {lap} · </span>}{oab?.phase === "back" && <span className="mm-lap">Rückweg · </span>}<b>{fmtNum(lapKm, 1)}</b> / {fmtNum(route.lengthM / 1000, 1)} km</span>
        {where && <span className="mm-where" title="Ort laut OpenStreetMap">{where}</span>}
        {toGate !== null && <span className="mm-gate-txt" style={{ color: gateColor }}>{finish ? "🏁 Ziel" : "Tor"} {toGate >= 1000 ? `${fmtNum(toGate / 1000, 1)} km` : `${Math.max(0, Math.round(toGate / 10) * 10)} m`}</span>}
      </div>
    </div>
  );
}

/**
 * Hin & zurueck: Hinweis im Fahrbild vor der Wende (ab 500 m), an der Wende und kurz danach (Rueckweg, km bis zum Start).
 */
export function TurnaroundNotice({ route, distM }: { route: VirtualRoute; distM: number }) {
  const text = turnaroundText(route, distM);
  return text ? <div className="hud-turn" role="status">{text}</div> : null;
}
export function turnaroundText(route: VirtualRoute, distM: number): string | null {
  const st = outAndBackState(route, distM);
  if (!st) return null;
  if (st.phase === "out" && st.toTurnM <= 40) return "↶ Jetzt wenden – zurück zum Start";
  if (st.phase === "out" && st.toTurnM <= TURNAROUND_NOTICE_M) return `↶ Wendepunkt in ${Math.max(10, Math.round(st.toTurnM / 10) * 10)} m`;
  if (st.phase === "back" && st.sinceTurnM <= 300) return `↩ Rückweg · noch ${fmtNum(st.toStartM / 1000, 1)} km bis zum Start`;
  return null;
}

/** Symbol eines Wahrzeichens (Flaechen-Schild: Art der Flaeche) */
export const iconOf = (it: Pick<PlacedItem, "kind" | "cover">) =>
  it.kind === "sign" ? (it.cover && COVER_ICON[it.cover]) || "📍" : it.kind in LANDMARK_INFO ? LANDMARK_INFO[it.kind as keyof typeof LANDMARK_INFO].icon : "📍";

/** Wahrzeichen fuer die Minikarte: nur Hinweg (der Rueckweg liegt auf derselben Linie), wichtigste zuerst, max. 24 */
function mapLandmarks(items: readonly PlacedItem[] | undefined, turnM: number | undefined): PlacedItem[] {
  if (!items) return [];
  return items.filter((i) => i.rank >= 3 && i.kind !== "sign" && (turnM === undefined || i.x0 < turnM))
    .sort((a, b) => (b.top ?? b.h) - (a.top ?? a.h)).slice(0, 24);
}

/** Wo bin ich? „📍 Lindenau“, in Staedten mit Stadtteil, sonst „→ Seehausen 1,6 km“ */
export function whereText(p: PlacedSurroundings | null, distM: number): string | null {
  const w = p ? townAt(p, distM) : null;
  if (!w) return null;
  if ("in" in w) return `📍\u00a0${w.in}${w.part ? ` · ${w.part}` : ""}`;
  return `→\u00a0${w.next} ${w.distM >= 1000 ? `${fmtNum(w.distM / 1000, 1)} km` : `${Math.max(10, Math.round(w.distM / 10) * 10)} m`}`;
}

/** Echte Umgebung: naechstes benanntes Wahrzeichen voraus („⛪ St. Martin · rechts in 180 m“) */
export function LandmarkNotice({ surroundings, distM }: { surroundings: PlacedSurroundings | null; distM: number }) {
  if (!surroundings) return null;
  const n = nextHighlight(surroundings, distM, 300);
  if (!n) return null;
  const m = Math.max(10, Math.round(n.distM / 10) * 10);
  const what = n.it.kind === "bridge" ? `Brücke · ${n.it.name}` : n.it.name;
  return (
    <div className="hud-landmark" role="status">
      <span className="hl-icon" aria-hidden>{iconOf(n.it)}</span>
      <span className="hl-text"><b>{what}</b>{" "}<small>{n.side ? `${n.side} in ${m} m` : `in ${m} m`}</small></span>
    </div>
  );
}

function PowerTile({ watts, zone, wkg, stale }: { watts: number; zone: PowerZone; wkg: number; stale?: boolean }) {
  return (
    <div className={`tile power compact ${stale ? "stale" : ""}`} title={stale ? "Keine Daten vom Trainer seit über 3 s" : undefined}>
      {stale && <span className="stale-badge">veraltet</span>}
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
    return (
      <div className="panel blocks">
        <div className="blocks-head"><strong>Freie Fahrt</strong><span className={`chip${ride.simMode ? "" : " lock-chip"}`}>{ride.simMode ? "Strecke" : "🔒 Watt-Lock"}</span></div>
        {ride.simMode
          ? <p className="muted small">Der Widerstand folgt der Steigung. Schalten mit ↑ ↓ bzw. Click +/− (virtuelle Gänge 1–24, je Gang ±0,6 %). <b>Watt-Lock</b> (feste Watt): <kbd>L</kbd>, <kbd>↑</kbd>+<kbd>↓</kbd> bzw. Hoch + Runter 3 s halten, oder Z.</p>
          : <p className="muted small">Feste Watt wie im Training: ↑ ↓ bzw. Click +/− je ±1 W, gehalten ±5 W, Shift/Steuerkreuz ±10 W. Lösen: <kbd>L</kbd>, Z oder Hoch + Runter 3 s halten.</p>}
      </div>
    );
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
          const z = powerZone((pct * intensity) / 100, 100); // Zone der tatsaechlichen Zielwatt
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
function BestsPanel({ ride, rides, onOpenRide, onPr }: { ride: Ride; rides: RideRecord[]; onOpenRide?: (id: string) => void; onPr?: (text: string) => void }) {
  const ref90 = useMemo(() => bestEffortsLastDays(rides, 90, Date.now(), [...LIVE_BEST_WINDOWS]), [rides]);
  // Live: neuer 90-Tage-Bestwert → einmal je Dauer und Fahrt im Fahrbild melden (nur mit Vorgeschichte)
  const announced = useRef(new Set<number>());
  useEffect(() => { if (ride.elapsed === 0) announced.current.clear(); }, [ride.elapsed]);
  useEffect(() => {
    if (!ride.running || !onPr) return;
    for (const w of LIVE_BEST_WINDOWS) {
      const today = ride.analysis.bests[w], best = ref90[w]?.watts;
      if (today != null && best != null && Math.round(today) > Math.round(best) && !announced.current.has(w)) {
        announced.current.add(w);
        onPr(`🏆 Neuer ${windowLabel(w)}-Bestwert: ${Math.round(today)} W (90 Tage: ${Math.round(best)} W)`);
      }
    }
  }, [ride.analysis.bests, ride.running, ref90, onPr]);
  return (
    <div className="panel live-bests">
      <div className="blocks-head"><strong>Bestwerte <InfoLink topic="bests" label="Bestwerte" /></strong></div>
      <div className="lb-row lb-head" aria-hidden><span /><span>heute</span><span>90 Tage</span><span /></div>
      {LIVE_BEST_WINDOWS.map((w) => {
        const today = ride.analysis.bests[w] ?? null;
        const ref = ref90[w] ?? null;
        const best = ref?.watts ?? null;
        const pr = today !== null && today > 0 && (best === null || today >= best);
        return (
          <div key={w} className={`lb-row ${today === null ? "empty" : ""}`}>
            <span>{windowLabel(w)}</span>
            <b>{today !== null ? Math.round(today) : "–"}</b>
            {ref && onOpenRide
              ? <button className="lb-ref" onClick={() => onOpenRide(ref.rideId)} title={`Bestwert vom ${new Date(ref.startedAt).toLocaleDateString("de-DE")} – Fahrt öffnen (die laufende Fahrt geht weiter)`}
                  aria-label={`${windowLabel(w)}-Bestwert ${Math.round(ref.watts)} W vom ${new Date(ref.startedAt).toLocaleDateString("de-DE")} öffnen`}>{Math.round(ref.watts)}</button>
              : <span className="muted">{best !== null ? Math.round(best) : "–"}</span>}
            <span className="lb-pr" title={pr ? "Neuer 90-Tage-Bestwert" : undefined}>{pr ? "🏆" : ""}</span>
          </div>
        );
      })}
    </div>
  );
}

function CompactStats({ ride, profile, totalDrops }: { ride: Ride; profile: UserProfile; totalDrops: number }) {
  const { live, analysis, targetCadence, virtual, elapsed, total, isFree, planT } = ride;
  const now = useNow();
  const hrStale = live.hasHr && isStale(live.hrLastSeen, now);
  const hrZ = live.hr > 0 ? hrZone(live.hr, ride.maxHr) : null;
  const unit = funUnit(profile.rideEnergyUnit ?? "kcal");
  const energy = inFunUnit(unit, analysis.summary.workKj);
  const lvl = levelFor(totalDrops + analysis.drops);
  const cadOff = !!targetCadence && ride.running && Math.abs(live.cadence - targetCadence) > 8;
  return (
    <ul className="cstats">
      <li className={hrStale ? "stale" : ""} style={{ color: hrZ ? HR_COLORS[hrZ - 1] : undefined }} title={hrStale ? "Keine Herzfrequenz seit über 3 s" : "Herzfrequenz"}>
        <IconHeart /><b>{live.hr > 0 ? Math.round(live.hr) : "–"}</b><small>{hrStale ? "veraltet" : `bpm${hrZ ? ` · Z${hrZ}` : ""}`}</small>
      </li>
      <li className={cadOff ? "warn" : ""} title="Trittfrequenz">
        <IconCadence /><b>{Math.round(live.cadence)}</b><small>rpm{targetCadence ? ` · Ziel ${targetCadence}` : ""}</small>
      </li>
      <li title="Geschwindigkeit (virtuell)"><IconSpeed /><b>{fmtNum(virtual.speedMs * 3.6, 1)}</b><small>km/h</small></li>
      <li title="Distanz (virtuell)"><IconRoute /><b>{fmtNum(analysis.summary.distanceKm, 1)}</b><small>km</small></li>
      <li title="Höhenmeter bergauf"><IconMountain /><b>{Math.round(analysis.summary.elevation?.gainM ?? 0)}</b><small>Hm ↑{analysis.summary.elevation?.maxGradePct ? ` · max ${fmtNum(analysis.summary.elevation.maxGradePct, 1)} %` : ""}</small></li>
      {isFree
        ? <li title="Fahrzeit" data-elapsed={fmtTime(elapsed)}><IconClock /><b>{fmtTime(elapsed)}</b><small>Fahrzeit</small></li>
        : <li className="remain" data-elapsed={fmtTime(elapsed)} title={`Restzeit des Trainings · gefahren ${fmtTime(elapsed)} von ${fmtTime(total)}`} aria-label={`Restzeit ${fmtTime(Math.max(0, total - planT))}`}>
            <IconClock /><b>{fmtTime(Math.max(0, total - planT))}</b><small>Rest · von {fmtTime(total)}</small>
          </li>}
      <li className="flame" title={unit.id === "kcal" ? "Verbrannte Kalorien" : unit.hint}>
        {unit.id === "kcal" ? <IconFlame /> : <span className="emoji">{unit.icon}</span>}
        <b>{fmtNum(energy, unit.id === "kcal" ? 0 : 1)}</b><small>{unit.plural}</small>
      </li>
      <li className="drops" title={`Level ${lvl.level} · ${lvl.title}`}>
        <IconDrop /><b>{fmtNum(analysis.drops)}</b><small>Lvl {lvl.level}</small>
        <i className="lvl-mini"><i style={{ width: `${lvl.progress * 100}%` }} /></i>
      </li>
    </ul>
  );
}

/** Aktuelle Steigung, farbcodiert, mit Neigungssymbol (überhöht dargestellt). */
const gradeClass = (g: number) => (g <= -2 ? "down" : g < 2 ? "flat" : g < 5 ? "g1" : g < 8 ? "g2" : g < 12 ? "g3" : "g4");
const GRADE_FILL: Record<string, string> = { down: "#3da5ff", flat: "#8d99b3", g1: "#33d17a", g2: "#f6d32d", g3: "#ff8519", g4: "#e5304a" };

export function GradeBadge({ grade, routeName, route, distM }: { grade: number; routeName?: string; route?: VirtualRoute; distM?: number }) {
  const cls = gradeClass(grade);
  const ang = Math.max(-35, Math.min(35, Math.atan(grade / 100) * (180 / Math.PI) * 3));
  return (
    <div className={`hud-grade ${cls}`} title="Aktuelle Steigung">
      <svg viewBox="0 0 40 24" className="slope" aria-hidden>
        <g transform={`rotate(${-ang} 20 18)`}><rect x="2" y="16" width="36" height="4" rx="2" fill="currentColor" /></g>
      </svg>
      <b>{grade >= 0.05 ? "+" : ""}{fmtNum(grade, 1)}<small>%</small></b>
      {routeName && <span>{routeName}</span>}
      {route && distM !== undefined && <ElevationAhead route={route} distM={distM} />}
    </div>
  );
}

/** Hoehenvorschau: die naechsten 2 km, Flaechen in der Farbe der Steigung – man sieht Anstiege kommen. */
export function ElevationAhead({ route, distM }: { route: VirtualRoute; distM: number }) {
  // auf 10 m gerundet: neu berechnet nur, wenn sich das Bild aendert
  const key = Math.round(distM / 10);
  const view = useMemo(() => {
    const pts = elevationAhead(route, key * 10, 2000, 60);
    const lo = Math.min(...pts.map((p) => p.ele)), hi = Math.max(...pts.map((p) => p.ele));
    const span = Math.max(25, hi - lo); // mind. 25 m Hoehe im Bild: flach bleibt flach
    const W = 160, H = 36;
    const X = (s: number) => (s / 2000) * W, Y = (e: number) => H - 2 - ((e - lo) / span) * (H - 6);
    const polys = pts.slice(1).map((p, i) => {
      const a = pts[i]!;
      return { d: `M${X(a.s).toFixed(1)},${H} L${X(a.s).toFixed(1)},${Y(a.ele).toFixed(1)} L${X(p.s).toFixed(1)},${Y(p.ele).toFixed(1)} L${X(p.s).toFixed(1)},${H} Z`, fill: GRADE_FILL[gradeClass(((a.grade + p.grade) / 2) * 100)]! };
    });
    let gain = 0;
    for (let i = 1; i < pts.length; i++) gain += Math.max(0, pts[i]!.ele - pts[i - 1]!.ele);
    const maxGrade = Math.max(...pts.slice(0, 41).map((p) => p.grade)) * 100;
    return { polys, gain, maxGrade, W, H };
  }, [route, key]);
  return (
    <div className="elev-ahead" title="Höhenprofil der nächsten 2 km">
      <svg viewBox={`0 0 ${view.W} ${view.H}`} role="img" aria-label={`Nächste 2 km: ${Math.round(view.gain)} Höhenmeter, steilste Stelle ${fmtNum(view.maxGrade, 0)} %`}>
        {view.polys.map((p, i) => <path key={i} d={p.d} fill={p.fill} />)}
        <line x1="0.5" y1="0" x2="0.5" y2={view.H} className="ea-me" />
      </svg>
      <small>2 km · ↑ {Math.round(view.gain)} m{view.maxGrade >= 3 ? ` · max ${fmtNum(view.maxGrade, 0)} %` : ""}</small>
    </div>
  );
}

/** Block ueberspringen: Taste muss gehalten werden – Ring fuellt sich, Sekunden zaehlen herunter. */
function HoldIndicator({ hold, lock }: { hold: HoldState; /** Watt-Lock-Kombination: true = einschalten, false = loesen */ lock?: boolean }) {
  const now = useNow(200);
  const sec = Math.ceil(hold.ms / 1000);
  const what = lock === undefined ? "den Block zu überspringen" : lock ? "den Watt-Lock einzuschalten" : "den Watt-Lock zu lösen";
  if (hold.status === "cancelled") {
    return <div className="hold-skip cancelled" role="status">Abgebrochen – {hold.label} {sec} s halten, um {what}</div>;
  }
  const left = Math.max(0, Math.min(sec, Math.ceil((hold.ms - (now - hold.since)) / 1000)));
  return (
    <div className="hold-skip" role="status" aria-label={lock === undefined ? "Block überspringen" : "Watt-Lock"}>
      <span className="hold-dial">
        <svg viewBox="0 0 36 36" className="hold-ring" aria-hidden>
          <circle cx="18" cy="18" r="15.5" className="bg" />
          <circle cx="18" cy="18" r="15.5" className="fg" style={{ animationDuration: `${hold.ms}ms` }} />
        </svg>
        <span className="hold-sec">{left}</span>
      </span>
      <div><b>{hold.label} halten …</b><small>{lock === undefined ? `Block wird in ${left} s übersprungen` : lock ? `Watt-Lock in ${left} s an` : `Watt-Lock in ${left} s aus`} – loslassen bricht ab</small></div>
    </div>
  );
}

/** Rueckfrage vor dem Verwerfen: zeigt, was verloren geht. Die Fahrt ist dabei angehalten. */
function DiscardOverlay({ ride, onConfirm, onCancel }: { ride: Ride; onConfirm: () => void; onCancel: () => void }) {
  const s = ride.analysis.summary;
  return (
    <div className="overlay danger" role="alertdialog" aria-label="Training verwerfen?">
      <strong>Training ohne Speichern beenden?</strong>
      <span>{fmtDur(ride.elapsed)} · {fmtNum(s.distanceKm, 1)} km · {Math.round(s.workKj)} kJ gehen verloren – kein Tagebucheintrag, keine Tropfen, kein Upload.</span>
      <div className="row-btns">
        <button className="btn danger" onClick={onConfirm}>Ja, verwerfen</button>
        <button className="btn" onClick={onCancel} autoFocus>Zurück (pausiert)</button>
      </div>
    </div>
  );
}

/** Hinweise des Aufmerksamkeitsmodus (Start mit Tritt, Auto-Pause, Nachfrage, Ende). */
function StatusOverlay({ ride, onDiscard }: { ride: Ride; onDiscard: () => void }) {
  const { status, idleSec, live } = ride;
  if (status === "running") return null;
  if (status === "idle") {
    return (
      <div className="overlay soft">
        <strong>Bereit?</strong>
        <span>{live.hasTrainer ? "Start drücken (Leertaste) – los geht’s mit dem ersten Tritt." : "Zuerst den Trainer verbinden (Verbindungs-Symbol oben rechts)."}</span>
      </div>
    );
  }
  if (status === "armed") return <div className="overlay pulse" role="status"><strong>Tritt in die Pedale</strong><span>Das Training startet automatisch mit dem ersten Tritt.</span></div>;
  if (status === "paused") {
    return (
      <div className="overlay"><strong>Pausiert</strong><span>Leertaste oder „Fortsetzen“.</span>
        <div className="row-btns">
          <button className="btn primary" onClick={() => void ride.finish()}>Beenden & speichern</button>
          <button className="btn danger" onClick={onDiscard}>Ohne Speichern beenden</button>
        </div>
      </div>
    );
  }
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
          <button className="btn danger" onClick={onDiscard}>Ohne Speichern beenden</button>
        </div>
      </div>
    );
  }
  if (status === "finished") {
    return (
      <div className="overlay success">
        <strong>Workout geschafft! 🎉</strong>
        <span>{ride.blocks.length} Blöcke absolviert. Lust auf mehr? Frei weiterfahren gehört zur selben Fahrt.</span>
        <div className="row-btns">
          <button className="btn primary" onClick={() => void ride.finish()}>Speichern & analysieren</button>
          <button className="btn" onClick={ride.continueFree} title="Leertaste / A am Controller">🚴 Frei weiterfahren</button>
          <button className="btn danger" onClick={onDiscard}>Ohne Speichern beenden</button>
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
