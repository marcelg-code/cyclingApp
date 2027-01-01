import { Suspense, useEffect, useMemo, useState } from "react";
import {
  currentFtp,
  CATEGORY_LABELS, FORM_LABELS, LIFETIME_MILESTONES, SPECIAL_JERSEYS, bestEffortsLastDays, formState, isoWeek, levelFor, nextMilestone,
  activePause, allChallengesDone, currentWeek, estimatedLoadShare, formContext, inMountains, isValidPlan, mountain, nextAscent, nextUnlocks, pmcSeries, shownAvatar, suggestWorkout, totals, weeklyChallenges, weeklyGoalLabel, weeklyGoalValue, weekStreakInfo, workoutInfo,
  type RideRecord, type UserProfile, type Workout, fmtForm, fmtPmc } from "@rideapp/core";
import { AvatarView } from "../components/Avatar";
import { CategoryBadge } from "../components/ui";
import { CATEGORY_COLORS, ZONE_COLORS, ZONE_NAMES, fmtDur, fmtNum, fmtTimes, windowLabel } from "../theme";
import { lazyScreen } from "../lazyScreen";
import { useLiveQuery } from "../useLive";
import { db, type StoredAchievement } from "../db";
import { useAvatarProgress } from "../profile/useAvatarProgress";
import { desktopApi, isDesktop, type FeedItem } from "../desktop/api";
import { PlannedToday } from "./PlannedToday";
import { NextSession } from "./NextSession";
import { FtpCard } from "./FtpCard";
import { weekGoal } from "../trainings/planWeek";
import { WeekStreak, streakRides } from "./WeekStreak";

export type HomeTarget = "ride" | "trainings" | "diary" | "period" | "community" | "outdoor";
interface Props {
  profile: UserProfile;
  rides: RideRecord[];
  workouts: Workout[];
  onTab: (t: HomeTarget) => void;
  onOpenRide: (id: string) => void;
  onRideWorkout: (workoutId: string) => void;
  onOpenProfile: (section: "record" | "rider" | "settings") => void;
  /** Umkleide in der Garage */
  onOpenWardrobe?: () => void;
  /** aktuelle FTP fuer die Watt in der Trainings-Vorschau (sonst Profil) */
  ftp?: number;
  /** Profil aendern (FTP uebernehmen, Plan pausieren oder verschieben) */
  onChange: (p: UserProfile) => void;
  /** geplante Einheit (intervals.icu/TrainingPeaks) als eigenes Workout uebernehmen und fahren */
  onRidePlanned?: (w: Workout) => void;
}

const WorkoutPreviewDialog = lazyScreen(() => import("../trainings/WorkoutPreviewDialog").then((m) => m.WorkoutPreviewDialog));
/** Grau fuer Fahrzeit ohne Leistungsdaten (z. B. Outdoor ohne Leistungsmesser) */
const NO_POWER = "#5b667e";

/** Sekunden je Leistungszone Z1–Z7 eines Tages, skaliert auf die Fahrzeit; 8. Wert = Zeit ohne Leistungsdaten */
export function dayZoneSeconds(rides: RideRecord[]): number[] {
  const out = [0, 0, 0, 0, 0, 0, 0, 0];
  for (const r of rides) {
    const z = r.summary.powerZoneSec ?? [];
    const zs = z.reduce((a, b) => a + b, 0);
    const sec = r.summary.durationSec;
    if (zs > 0) for (let i = 0; i < 7; i++) out[i]! += ((z[i] ?? 0) / zs) * sec;
    else out[7]! += sec;
  }
  return out;
}

const DAY = 86_400_000;
const greeting = (h: number) => (h < 5 ? "Gute Nacht" : h < 11 ? "Guten Morgen" : h < 14 ? "Mahlzeit" : h < 18 ? "Hallo" : "Guten Abend");
/** Auswahl „Zeit heute“ in Minuten; null = uebliche Dauer */
const TIMES: (number | null)[] = [null, 30, 45, 60, 90, 120];
const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const WEEKDAYS_LONG = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];

function Ring({ value, label, sub, color = "#3da5ff" }: { value: number; label: string; sub?: string; color?: string }) {
  const r = 28, c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 72 72" className="ring" role="img" aria-label={`${label}${sub ? ` ${sub}` : ""}`}>
      <circle cx="36" cy="36" r={r} fill="none" stroke="#ffffff14" strokeWidth="7" />
      <circle cx="36" cy="36" r={r} fill="none" stroke={color} strokeWidth="7" strokeLinecap="round" strokeDasharray={`${c * Math.min(1, value)} ${c}`} transform="rotate(-90 36 36)" />
      <text x="36" y={sub ? 36 : 41} textAnchor="middle" className="ring-big">{label}</text>
      {sub && <text x="36" y="50" textAnchor="middle" className="ring-small">{sub}</text>}
    </svg>
  );
}

/** Start: kurze Zusammenfassung mit den wichtigsten Eckdaten und Wegen in die App. */
export function HomeScreen({ profile, rides, workouts, onTab, onOpenRide, onRideWorkout, onOpenProfile, onOpenWardrobe, onRidePlanned, onChange, ftp: ftpNow }: Props) {
  const [preview, setPreview] = useState<string | null>(null);
  /** Vorschau einer geplanten Einheit, die noch nicht in der Liste ist */
  const [planPreview, setPlanPreview] = useState<Workout | null>(null);
  const ftp = ftpNow ?? currentFtp(profile);
  // auch am neuen Tag neu rechnen (App bleibt ueber Nacht offen)
  const day = new Date().toDateString();
  const now = useMemo(() => Date.now(), [rides, day]); // eslint-disable-line react-hooks/exhaustive-deps
  const t = useMemo(() => totals(rides), [rides]);
  const mtn = mountain(profile.mountain);
  const asc = nextAscent(t.gainM, mtn);
  const lvl = levelFor(t.drops);
  const progress = useAvatarProgress(rides);
  const ach = useLiveQuery<StoredAchievement[]>(() => db.achievements.orderBy("at").reverse().limit(5).toArray(), [], []);
  // „Zeit heute“: begrenzt Empfehlung und Beratung (Standard: uebliche Dauer)
  const [maxMin, setMaxMin] = useState<number | null>(null);
  const wg = useMemo(() => weekGoal(profile, rides, now), [profile, rides, now]);
  const suggestion = useMemo(() => suggestWorkout(rides, workouts, now, { maxMin }), [rides, workouts, now, maxMin]);
  const form = useMemo(() => formContext(rides, workouts, now, { maxMin, ...(wg.target ? { planIntense: wg.target.intense } : {}) }), [rides, workouts, now, maxMin, wg]);
  const sw = workouts.find((w) => w.id === suggestion.workoutId);
  const swInfo = sw ? workoutInfo(sw) : null;
  // Aktiver Trainingsplan: seine naechste Einheit steht vor der allgemeinen Empfehlung
  const plan = isValidPlan(profile.plan) ? profile.plan : null;
  const pause = plan ? activePause(plan, now) : null;
  const planRuns = !!plan && !pause && currentWeek(plan, now) >= 0 && currentWeek(plan, now) < plan.weeks.length;
  const estShare = useMemo(() => estimatedLoadShare(rides, now), [rides, now]);
  const pmc = useMemo(() => pmcSeries(rides, 1, now).at(-1), [rides, now]);
  const streak = useMemo(() => weekStreakInfo(streakRides(rides).map((r) => r.startedAt), now, 1).current, [rides, now]);
  const challenges = useMemo(() => weeklyChallenges(rides, now, wg.target), [rides, now, wg]);
  const chDone = challenges.filter((c) => c.done).length, chAll = allChallengesDone(challenges);
  const bests = useMemo(() => bestEffortsLastDays(rides, 90, now, [5, 60, 300, 1200]), [rides, now]);
  const milestone = nextMilestone(t.distanceKm, LIFETIME_MILESTONES);
  const unlockNext = nextUnlocks(lvl.level, 6).filter((u) => u.level === lvl.level + 1);
  const nextJersey = SPECIAL_JERSEYS.filter((j) => !j.unlocked(progress)).sort((a, b) => b.progress(progress) - a.progress(progress))[0];

  // Woche (Mo–So): Minuten je Tag, Ziel
  const wk = isoWeek(now);
  const weekRides = rides.filter((r) => isoWeek(r.startedAt) === wk);
  const dayRides = WEEKDAYS.map((_, i) => weekRides.filter((r) => (new Date(r.startedAt).getDay() + 6) % 7 === i));
  const perDay = dayRides.map((list) => list.reduce((s, r) => s + r.summary.durationSec / 60, 0));
  const dayZones = dayRides.map(dayZoneSeconds);
  const weekZones = dayZones.reduce((acc, z) => acc.map((v, i) => v + z[i]!), [0, 0, 0, 0, 0, 0, 0, 0]);
  const weekZoneSum = weekZones.reduce((a, b) => a + b, 0);
  const zoneColor = (i: number) => (i < 7 ? ZONE_COLORS[(i + 1) as 1] : NO_POWER);
  const zoneName = (i: number) => (i < 7 ? `Z${i + 1} ${ZONE_NAMES[(i + 1) as 1]}` : "ohne Leistungsdaten");
  const previewW = preview ? workouts.find((w) => w.id === preview) : planPreview ?? undefined;
  const maxDay = Math.max(60, ...perDay);
  const goal = wg.goal, goalMin = (v: number) => Math.round(v * 60);
  const done = goal ? weekRides.reduce((s, r) => s + weeklyGoalValue(r, goal), 0) : weekRides.reduce((s, r) => s + r.summary.durationSec / 3600, 0);
  const goalText = goal ? (goal.metric === "hours" ? `${goalMin(done)} / ${goalMin(goal.value)} min` : goal.metric === "km" ? `${fmtNum(done, 1)} / ${weeklyGoalLabel(goal)}` : `${fmtNum(done)} / ${weeklyGoalLabel(goal)}`) : `${Math.round(done * 60)} min`;
  const todayIdx = (new Date(now).getDay() + 6) % 7;
  /** Tag mit mehreren Fahrten aufgeklappt */
  const [selDay, setSelDay] = useState<number | null>(null);

  // Community-Vorschau (nur Desktop + Mitglied)
  const [feed, setFeed] = useState<FeedItem[] | null>(null);
  useEffect(() => {
    if (!isDesktop()) return;
    void desktopApi.communityStatus().then((s) => (s.joined ? desktopApi.communityFeed("all").then((f) => setFeed(f.items.slice(0, 3))) : null)).catch(() => {});
  }, []);

  const last = rides.slice(0, 5);
  const hour = new Date(now).getHours();
  return (
    <div className="home">
      <section className="panel home-hero" style={{ ["--accent" as string]: profile.avatar?.color ?? "#3da5ff" }}>
        <button className="hh-avatar" onClick={() => onOpenProfile("rider")} title="Avatar und Profil bearbeiten"><AvatarView avatar={shownAvatar(profile.avatar ?? {}, progress)} name={profile.name} size={72} /></button>
        <div className="hh-text">
          <h2>{greeting(hour)}, {profile.name || "Fahrer"}!</h2>
          <p className="muted">{last[0] ? `Letzte Fahrt ${new Date(last[0].startedAt).toLocaleDateString("de-DE", { weekday: "long", day: "2-digit", month: "2-digit" })} · ${fmtNum(t.distanceKm)} km insgesamt` : "Schön, dass du da bist – leg los mit deiner ersten Fahrt."}</p>
          <div className="hh-badges">
            <span className="chip" title="Wochen in Folge mit mindestens einer Fahrt">🔥 {streak} Woche{streak === 1 ? "" : "n"} Serie</span>
            <span className="chip">💧 {fmtNum(t.drops)} Tropfen</span>
            <span className="chip">🚴 {t.rides} Fahrten</span>
            {t.gainM > 0 && <span className="chip" title={`${fmtNum(t.gainM)} Hm insgesamt · ${mtn.name} ${fmtNum(mtn.heightM)} m`}>{mtn.icon} {fmtTimes(inMountains(t.gainM, mtn))} {mtn.name}</span>}
          </div>
        </div>
        <button className="hh-level" onClick={() => onOpenProfile("record")} title="Level-System ansehen">
          <Ring value={lvl.progress} label={`${lvl.level}`} sub="Level" color="#f6d32d" />
          <span><b>{lvl.title}</b><small>noch 💧 {fmtNum(lvl.toNext)} bis Level {lvl.level + 1}</small></span>
        </button>
      </section>

      <div className="home-grid">
        <div className="home-main">
          <FtpCard profile={profile} rides={rides} now={now} onChange={onChange} onRide={onRideWorkout} />
          {plan && <NextSession plan={plan} onChange={(p) => onChange({ ...profile, plan: p })} rides={rides} workouts={workouts} now={now} ftp={ftp} onPreview={(id) => { setPlanPreview(null); setPreview(id); }} onRide={onRideWorkout} onPlan={() => onTab("trainings")} />}
          {onRidePlanned && <PlannedToday ftp={ftp} onPreview={(w) => { setPreview(null); setPlanPreview(w); }} onRide={onRidePlanned} onFree={() => onRideWorkout("free")} />}
          {planRuns ? (
            // Der Plan gibt den Tag vor – keine zweite, womoeglich widersprechende Empfehlung
            <section className="panel home-other" aria-label="Etwas anderes fahren">
              <span className="muted small">Lieber etwas anderes? Ab 60 % der geplanten Belastung zählt es am Trainingstag als Ersatz.</span>
              <div className="row-btns">
                <button className="btn sm" onClick={() => onTab("trainings")}>Anderes Training</button>
                <button className="btn sm" onClick={() => onRideWorkout("free")}>Freies Fahren</button>
              </div>
            </section>
          ) : pause?.reason === "ill" ? (
            <section className="panel home-other" aria-label="Pause wegen Krankheit">
              <span><b>Gute Besserung!</b> <span className="muted small">Heute keine Empfehlung: Mit Infekt hilft Ruhe mehr als jedes Training. Steig erst wieder ein, wenn du symptomfrei bist.</span></span>
            </section>
          ) : (
            <section className="panel home-suggest">
              <div className="hs-head"><span className="dev-sub">Empfehlung für heute</span><span className="muted small">Form {pmc ? fmtForm(pmc.tsb) : "–"}</span></div>
              <h3>{suggestion.headline}</h3>
              {sw && <button className="hs-workout hs-preview" onClick={() => setPreview(sw.id)} title="Aufbau des Trainings ansehen"><b>{sw.name}</b>{swInfo && <span className="muted"> · {fmtDur(swInfo.durationSec)} · {Math.round(swInfo.tss)} TSS · {"🌶️".repeat(swInfo.chillies)}</span>}<span className="hs-more">Aufbau ›</span></button>}
              <p className="muted small">{suggestion.reason}</p>
              <div className="hs-time" role="group" aria-label="Zeit heute"><span className="muted small">Zeit heute</span>
                {TIMES.map((m) => <button key={m ?? 0} className={`filter ${maxMin === m ? "on" : ""}`} aria-pressed={maxMin === m} onClick={() => setMaxMin(m)}>{m === null ? "wie üblich" : `${m} min`}</button>)}
              </div>
              <div className="row-btns">
                <button className="btn primary" onClick={() => onRideWorkout(suggestion.workoutId)}>▶ Los geht's</button>
                <button className="btn" onClick={() => onTab("trainings")}>Anderes Training</button>
                <button className="btn" onClick={() => onRideWorkout("free")}>Freies Fahren</button>
              </div>
            </section>
          )}
          <div className="home-pair">
            <section className="panel home-challenges" aria-label="Wochen-Challenges">
              <div className="hs-head"><span className="dev-sub">Wochen-Challenges</span>{challenges.length > 0 && <span className={`chip ${chAll ? "ok" : ""}`}>{chDone}/{challenges.length}{chAll ? " 🏅" : ""}</span>}</div>
              <ul className="ch-list">
                {challenges.map((c) => (
                  <li key={c.id} className={c.done ? "done" : ""}>
                    <span className="ch-icon" aria-hidden>{c.done ? "✅" : c.icon}</span>
                    <div>
                      <b>{c.title}</b>
                      <span className="mini-bar wide"><i style={{ width: `${Math.min(100, (c.progress / c.target) * 100)}%`, background: c.done ? "#33d17a" : "#ff8519" }} /></span>
                    </div>
                    <small>{fmtNum(Math.min(c.progress, c.target), 0)} / {fmtNum(c.target)} {c.unit}</small>
                  </li>
                ))}
              </ul>
              <p className="muted small">{!challenges.length ? "Dein Plan pausiert – diese Woche gibt es keine Challenges und kein Wochenziel." : chAll ? "Alle geschafft – stark! Der Erfolg ist dir sicher." : wg.source === "plan" ? "Aus deinem Trainingsplan: Wer den Plan fährt, schafft auch die Challenges." : "Angepasst an deine letzten vier Wochen. Alle drei = Erfolg „Wochen-Challenges gemeistert“."}</p>
            </section>
            <section className="panel home-form">
              <div className="hs-head"><span className="dev-sub">Form</span><button className="link-btn small" onClick={() => onTab("period")}>Fitness &amp; Form ↗</button></div>
              {pmc && rides.length ? (
                <>
                  <div className="hf-vals">
                    <div><b>{fmtPmc(pmc.ctl)}</b><small>Fitness</small></div>
                    <div><b>{fmtPmc(pmc.atl)}</b><small>Ermüdung</small></div>
                    <div><b>{fmtForm(pmc.tsb)}</b><small>Form</small></div>
                  </div>
                  <p className="muted small">{FORM_LABELS[formState(pmc.tsb)]}{estShare >= 0.3 ? ` · ${Math.round(estShare * 100)} % der Belastung geschätzt (Fahrten ohne Leistungsmesser)` : ""}</p>
                </>
              ) : <p className="muted small">Nach ein paar Fahrten siehst du hier Fitness, Ermüdung und Form.</p>}
            </section>
          </div>
          <section className="panel home-rides">
            <div className="hs-head"><span className="dev-sub">Letzte Fahrten</span><button className="link-btn small" onClick={() => onTab("diary")}>Tagebuch ↗</button></div>
            {last.length === 0 ? <p className="muted small">Noch keine Fahrten. <button className="link-btn" onClick={() => onTab("ride")}>Jetzt fahren</button></p> : (
              <ul className="hr-list">
                {last.map((r) => (
                  <li key={r.id}>
                    <button onClick={() => onOpenRide(r.id)} style={{ ["--cat" as string]: CATEGORY_COLORS[r.category] }}>
                      <span className="hr-date">{new Date(r.startedAt).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" })}</span>
                      <span className="hr-name">{r.name}</span>
                      <CategoryBadge category={r.category} title={CATEGORY_LABELS[r.category]} />
                      <span className="hr-num">{fmtDur(r.summary.durationSec)}</span>
                      <span className="hr-num">{Math.round(r.summary.tss)} TSS</span>
                      <span className="hr-num muted">💧 {fmtNum(r.drops)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <div className="home-pair">
            <section className="panel home-bests">
              <div className="hs-head"><span className="dev-sub">Bestwerte · 90 Tage</span><button className="link-btn small" onClick={() => onOpenProfile("record")}>Alle ↗</button></div>
              <div className="hb-grid">
                {[5, 60, 300, 1200].map((w) => {
                  const b = bests[w];
                  return b ? (
                    <button key={w} className="hb-cell" onClick={() => onOpenRide(b.rideId)} title="Fahrt öffnen">
                      <small>{windowLabel(w)}</small><b>{Math.round(b.watts)} W</b><small className="muted">{new Date(b.startedAt).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })} ↗</small>
                    </button>
                  ) : <div key={w} className="hb-cell empty"><small>{windowLabel(w)}</small><b>–</b></div>;
                })}
              </div>
            </section>
            {feed && (
              <section className="panel home-community">
                <div className="hs-head"><span className="dev-sub">Community</span><button className="link-btn small" onClick={() => onTab("community")}>Feed ↗</button></div>
                {feed.length === 0 ? <p className="muted small">Noch nichts Neues.</p> : (
                  <ul className="hc-list">
                    {feed.map((i) => (
                      <li key={`${i.author.publicId}-${i.at}`}><AvatarView avatar={i.author.avatar} name={i.author.displayName} size={28} />
                        <span><b>{i.author.displayName}</b> {i.type === "activity" ? `fuhr „${i.activity.name}“ · ${fmtDur(i.activity.durationSec)}` : `${i.achievement.icon} ${i.achievement.title}`}</span></li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </div>
        </div>
        <div className="home-side">
          <WeekStreak rides={rides} now={now} onOpenRide={onOpenRide} />
          <section className="panel home-week">
            <div className="hs-head"><span className="dev-sub">Diese Woche</span><button className="link-btn small" onClick={() => onTab("period")}>Auswertung ↗</button></div>
            <div className="hw-main">
              <Ring value={goal ? done / goal.value : 0} label={goal ? `${Math.min(999, Math.round((done / goal.value) * 100))} %` : `${Math.round(done * 60)}`} sub={goal ? (wg.source === "plan" ? "Plan" : "Ziel") : "min"} color={goal && done >= goal.value ? "#33d17a" : "#3da5ff"} />
              <div>
                <b className="hw-big">{goalText}</b>
                <small className="muted">{wg.source === "paused" ? "Plan pausiert – kein Wochenziel" : goal ? (done >= goal.value ? "Wochenziel erreicht 🎯" : `noch ${goal.metric === "hours" ? `${Math.round((goal.value - done) * 60)} min` : `${fmtNum(goal.value - done)} ${goal.metric === "km" ? "km" : "TSS"}`}${wg.source === "plan" ? " · laut Plan" : ""}`) : <button className="link-btn small" onClick={() => onOpenProfile("rider")}>Wochenziel festlegen</button>}</small>
              </div>
            </div>
            {weekZoneSum > 0 && (
              <div className="hw-zones" role="img" aria-label={`Zeit je Zone: ${weekZones.map((v, i) => (v >= 60 ? `${zoneName(i)} ${Math.round(v / 60)} min` : "")).filter(Boolean).join(", ")}`}>
                {weekZones.map((v, i) => (v > 0 ? <i key={i} style={{ flexGrow: v, background: zoneColor(i) }} title={`${zoneName(i)}: ${Math.round(v / 60)} min`} /> : null))}
              </div>
            )}
            <div className="hw-days" aria-label="Minuten je Tag nach Leistungszonen – Tag anklicken öffnet die Fahrt">
              {perDay.map((m, i) => {
                const list = dayRides[i]!;
                const title = `${WEEKDAYS[i]}: ${Math.round(m)} min${m > 0 ? `\n${dayZones[i]!.map((v, j) => (v >= 60 ? `${zoneName(j)}: ${Math.round(v / 60)} min` : "")).filter(Boolean).join("\n")}` : ""}`;
                const inner = (
                  <>
                    <span className="hw-bar"><span className="hw-stack" style={{ height: `${(m / maxDay) * 100}%` }}>
                      {dayZones[i]!.map((v, j) => (v > 0 ? <i key={j} style={{ flexGrow: v, background: zoneColor(j) }} /> : null))}
                    </span></span><small>{WEEKDAYS[i]}</small>
                  </>
                );
                const cls = `${i === todayIdx ? "today" : ""}${selDay === i ? " sel" : ""}`;
                return list.length ? (
                  <button key={WEEKDAYS[i]} type="button" className={`${cls} hw-tap`} title={`${title}\n${list.length === 1 ? "Klicken: Fahrt öffnen" : "Klicken: Fahrten anzeigen"}`}
                    aria-label={`${WEEKDAYS_LONG[i]}: ${Math.round(m)} min – ${list.length === 1 ? `„${list[0]!.name}“ öffnen` : `${list.length} Fahrten anzeigen`}`}
                    aria-expanded={list.length > 1 ? selDay === i : undefined}
                    onClick={() => { if (list.length === 1) onOpenRide(list[0]!.id); else setSelDay(selDay === i ? null : i); }}>{inner}</button>
                ) : <div key={WEEKDAYS[i]} className={cls} title={title}>{inner}</div>;
              })}
            </div>
            {selDay !== null && dayRides[selDay]!.length > 1 && (
              <ul className="hw-dayrides" aria-label={`Fahrten am ${WEEKDAYS_LONG[selDay]}`}>
                {[...dayRides[selDay]!].sort((a, b) => a.startedAt - b.startedAt).map((r) => (
                  <li key={r.id}><button type="button" onClick={() => onOpenRide(r.id)} style={{ ["--cat" as string]: CATEGORY_COLORS[r.category] }}>
                    <span className="hr-name">{r.name}</span>
                    <span className="muted small">{new Date(r.startedAt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })} · {fmtDur(r.summary.durationSec)} · {Math.round(r.summary.tss)} TSS</span>
                    <span aria-hidden>›</span>
                  </button></li>
                ))}
              </ul>
            )}
          </section>
          <section className="panel home-goal">
            <div className="hs-head"><span className="dev-sub">Nächste Ziele</span></div>
            <div className="hg-row"><span>🗺️ {milestone.name}</span><span className="mini-bar wide"><i style={{ width: `${Math.round(milestone.progress * 100)}%` }} /></span><small className="muted">noch {fmtNum(milestone.remainingM / 1000)} km</small></div>
            {nextJersey && (
              <button className="hg-row hg-link" onClick={() => (onOpenWardrobe ?? (() => onOpenProfile("rider")))()} title="Trikot in der Umkleide ansehen (Garage)">
                <span>👕 {nextJersey.name}</span><span className="mini-bar wide"><i style={{ width: `${Math.round(nextJersey.progress(progress) * 100)}%`, background: "#f6d32d" }} /></span><small className="muted">{nextJersey.hint}</small>
              </button>
            )}
            <div className="hg-row"><span>{mtn.icon} {asc.done + 1}. {mtn.name}</span><span className="mini-bar wide"><i style={{ width: `${Math.round(asc.progress * 100)}%`, background: "#c45bff" }} /></span><small className="muted">noch {fmtNum(asc.remainingM)} Hm</small></div>
            <div className="hg-row"><span>⬆️ Level {lvl.level + 1}</span><span className="mini-bar wide"><i style={{ width: `${Math.round(lvl.progress * 100)}%`, background: "#f6d32d" }} /></span><small className="muted">💧 {fmtNum(lvl.toNext)}{unlockNext.length ? ` · dann: ${unlockNext.map((u) => `${u.icon} ${u.label}`).join(", ")}` : ""}</small></div>
          </section>
          <section className="panel home-ach">
            <div className="hs-head"><span className="dev-sub">Neueste Erfolge</span><button className="link-btn small" onClick={() => onOpenProfile("record")}>Alle ↗</button></div>
            {ach.length === 0 ? <p className="muted small">Erfolge gibt es für neue Bestwerte, Level, Wochenziele und Meilensteine.</p> : (
              <ul className="ach-list compact">
                {ach.map((a) => <li key={a.key}><span aria-hidden>{a.icon}</span><div><b>{a.title}</b><small>{new Date(a.at).toLocaleDateString("de-DE")}{a.detail ? ` · ${a.detail}` : ""}</small></div>
                  <button className="btn sm" onClick={() => onOpenRide(a.rideId)} aria-label={`Fahrt zu „${a.title}“ öffnen`}>↗</button></li>)}
              </ul>
            )}
          </section>
        </div>
      </div>
      {previewW && (
        <Suspense fallback={null}>
          <WorkoutPreviewDialog workout={previewW} ftp={ftp} weightKg={profile.weightKg} fuelPrefs={profile.fuel} form={form} chillies={<span aria-label={`${workoutInfo(previewW).chillies} Chilis`}>{"🌶️".repeat(workoutInfo(previewW).chillies)}</span>}
            onClose={() => { setPreview(null); setPlanPreview(null); }}
            onRide={(id) => { const pw = planPreview; setPreview(null); setPlanPreview(null); if (pw && pw.id === id && onRidePlanned) onRidePlanned(pw); else onRideWorkout(id); }}
            onEdit={() => { setPreview(null); setPlanPreview(null); onTab("trainings"); }} />
        </Suspense>
      )}
    </div>
  );
}
