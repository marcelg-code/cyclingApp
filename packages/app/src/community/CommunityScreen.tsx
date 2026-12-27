import { useCallback, useEffect, useState, type ReactNode } from "react";
import { CATEGORY_LABELS, shareableAvatar, type RideCategory, type UserProfile } from "@rideapp/core";
import { AvatarView } from "../components/Avatar";
import { BikeTypeArt } from "../components/BikeArt";
import { Kpi, Segmented } from "../components/ui";
import { CATEGORY_COLORS, fmtDur, fmtNum } from "../theme";
import {
  DesktopApiError, desktopApi, isDesktop,
  type CommunityAuthor, type CommunityDashboard, type CommunityMember, type CommunityStatus, type FeedItem, type JoinRequestInfo,
} from "../desktop/api";
import { COMMUNITY_EVENT, syncCommunity } from "./sync";

/** Gemeinsamer Community-Server (Einladung noetig). Zum Ausprobieren geht weiter ein lokaler: `pnpm community`. */
export const DEFAULT_COMMUNITY_URL = "https://myrideapp.duckdns.org";
/** Lokaler Test-Server (127.0.0.1/localhost) – nur auf diesem Rechner, Freunde sehen ihn nicht. */
export const isLocalCommunity = (url: string | null) => !!url && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url);
type View = "feed" | "dashboard" | "members";
const VIEWS: { id: View; label: string }[] = [{ id: "feed", label: "Feed" }, { id: "dashboard", label: "Dashboard" }, { id: "members", label: "Mitglieder" }];

const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60_000);
  if (m < 60) return `vor ${Math.max(1, m)} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `vor ${h} h`;
  const d = Math.round(h / 24);
  return d < 7 ? `vor ${d} Tag${d === 1 ? "" : "en"}` : new Date(t).toLocaleDateString("de-DE");
};

/** Tagesgruppe fuer den Feed: Heute, Gestern, Wochentag oder Datum */
export const dayLabel = (t: number, now = Date.now()) => {
  const d0 = new Date(now); d0.setHours(0, 0, 0, 0);
  const diff = Math.round((d0.getTime() - new Date(t).setHours(0, 0, 0, 0)) / 86_400_000);
  if (diff <= 0) return "Heute";
  if (diff === 1) return "Gestern";
  if (diff < 7) return new Date(t).toLocaleDateString("de-DE", { weekday: "long" });
  return new Date(t).toLocaleDateString("de-DE", { day: "numeric", month: "long" });
};

/** Naechstes gemeinsames Wochenziel in km (50er-, 100er-, dann 250er-Schritte) */
export const communityGoalKm = (km: number) => {
  const step = km < 100 ? 50 : km < 500 ? 100 : 250;
  return Math.max(step, Math.ceil((km + 0.01) / step) * step);
};

export function Avatar({ a, size = "" }: { a: CommunityAuthor["avatar"] & { name?: string }; size?: string }) {
  return <AvatarView avatar={a} name={a.name ?? "?"} size={size === "sm" ? 28 : 40} />;
}

/** Community: Feed, Dashboard und Mitglieder. Alles laeuft ueber den lokalen Dienst. */
export function CommunityScreen({ profile, onOpenSettings }: { profile: UserProfile; onOpenSettings: () => void }) {
  const desktop = isDesktop();
  const [st, setSt] = useState<CommunityStatus | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [view, setView] = useState<View>("feed");
  const dash = useCommunity<CommunityDashboard>(() => desktopApi.communityDashboard(), desktop && !!st?.joined);
  const load = useCallback(async () => { try { setSt(await desktopApi.communityStatus()); setErr(null); } catch (e) { setErr((e as Error).message); } }, []);
  useEffect(() => { if (desktop) void load(); }, [desktop, load]);
  // Verwalter: wartende Beitrittsanfragen als Hinweis (einmal beim Oeffnen)
  const [pending, setPending] = useState(0);
  useEffect(() => {
    if (!st?.owner) return;
    let alive = true;
    desktopApi.ownerOverview().then((o) => { if (alive) setPending(o.requests?.length ?? 0); }).catch(() => {});
    return () => { alive = false; };
  }, [st?.owner]);

  if (!desktop) {
    return (
      <div className="community">
        <WelcomeHero title="Gemeinsam fährt es sich leichter">
          <p>Fahrten und Erfolge mit Freunden teilen, ihnen folgen und gemeinsam die Woche vergleichen – das geht in der Desktop-App
            (<code>RideApp.exe</code> bzw. <code>pnpm desktop</code>). Dort läuft die Verbindung sicher über den lokalen Dienst.</p>
        </WelcomeHero>
        <Benefits />
      </div>
    );
  }
  if (!st) return <section className="panel"><p className="muted">{err ?? "Lade …"}</p></section>;
  if (!st.joined) return <JoinPanel profile={profile} request={st.request ?? null} onJoined={(s) => { setSt(s); void syncCommunity(profile); }} />;

  return (
    <div className="community">
      <CommunityHero profile={profile} d={dash.data} sharing={st.settings.shareRides} onMembers={() => setView("members")} onOpenSettings={onOpenSettings} />
      <div className="toolbar">
        <h2>Community</h2>
        <Segmented label="Community-Bereich" value={view} options={VIEWS} onChange={setView} />
        <span className="spacer" />
        <span className={`chip ${st.settings.shareRides ? "ok" : ""}`} title="Was du teilst, legst du in Profil → Einstellungen → Community fest">
          {st.settings.shareRides ? "Du teilst deine Fahrten" : "Du teilst noch nichts"}</span>
        <button className="btn sm" onClick={onOpenSettings}>Einstellungen</button>
      </div>
      {pending > 0 && (
        <div className="notice ok small owner-hint" role="status">
          ✉️ {pending === 1 ? "1 Beitrittsanfrage wartet" : `${pending} Beitrittsanfragen warten`} auf dich.
          <button className="btn sm" onClick={onOpenSettings}>Ansehen</button>
        </div>
      )}
      {isLocalCommunity(st.url) && (
        <div className="notice warn small" role="status">Du bist in einer lokalen Test-Community (<code>{st.url}</code>) – deine Freunde sehen dich dort nicht.
          Zur gemeinsamen Community (<code>{DEFAULT_COMMUNITY_URL}</code>): in den Einstellungen „Community verlassen“ und mit Einladungscode neu beitreten.</div>
      )}
      {!st.settings.shareRides && (
        <div className="notice warn small">Deine Fahrten sind für die anderen noch nicht sichtbar. Teilen schaltest du in Profil → Einstellungen → Community ein
          – Herzfrequenz und W/kg bleiben dabei privat, solange du sie nicht extra freigibst.</div>
      )}
      {view === "feed" && <Feed d={dash.data} onMembers={() => setView("members")} onDashboard={() => setView("dashboard")} />}
      {view === "dashboard" && <Dashboard d={dash.data} err={dash.err} />}
      {view === "members" && <Members />}
    </div>
  );
}

function useCommunity<T>(fn: () => Promise<T>, enabled = true) {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try { setData(await fn()); setErr(null); }
    catch (e) { setErr(e instanceof DesktopApiError && e.status === 0 ? "Lokaler Dienst nicht erreichbar" : (e as Error).message); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!enabled) return;
    void reload();
    const h = () => void reload();
    window.addEventListener(COMMUNITY_EVENT, h);
    return () => window.removeEventListener(COMMUNITY_EVENT, h);
  }, [reload, enabled]);
  return { data, err, reload, setData };
}

function Feed({ d, onMembers, onDashboard }: { d: CommunityDashboard | null; onMembers: () => void; onDashboard: () => void }) {
  const [scope, setScope] = useState<"all" | "following">("all");
  const [items, setItems] = useState<FeedItem[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [more, setMore] = useState(true);
  const load = useCallback(async (append = false, before?: number) => {
    try {
      const r = await desktopApi.communityFeed(scope, before);
      setItems((cur) => (append && cur ? [...cur, ...r.items] : r.items));
      setMore(r.items.length >= 40);
      setErr(null);
    } catch (e) { setErr((e as Error).message); }
  }, [scope]);
  useEffect(() => { setItems(null); void load(); const h = () => void load(); window.addEventListener(COMMUNITY_EVENT, h); return () => window.removeEventListener(COMMUNITY_EVENT, h); }, [load]);
  const groups: { label: string; items: FeedItem[] }[] = [];
  for (const i of items ?? []) {
    const label = dayLabel(i.at);
    const g = groups[groups.length - 1];
    if (g && g.label === label) g.items.push(i); else groups.push({ label, items: [i] });
  }
  return (
    <div className="feed-layout">
      <section className="panel feed">
        <div className="toolbar">
          <Segmented label="Feed" value={scope} options={[{ id: "all", label: "Alle" }, { id: "following", label: "Gefolgt" }]} onChange={setScope} />
          <span className="spacer" />
          <button className="btn sm" onClick={() => void load()}>Aktualisieren</button>
        </div>
        {err && <div className="notice bad">{err}</div>}
        {!items && !err && <div className="feed-skeleton" aria-hidden><i /><i /><i /></div>}
        {items && items.length === 0 && (
          <div className="empty-state">
            <BikeTypeArt type="gravel" width={150} title="" />
            <b>{scope === "following" ? "Hier ist es noch ruhig" : "Noch keine Aktivitäten"}</b>
            <p className="muted small">{scope === "following" ? "Noch nichts von Leuten, denen du folgst – unter „Mitglieder“ kannst du folgen." : "Noch keine Aktivitäten in der Community. Fahr los und teile deine erste Fahrt!"}</p>
            {scope === "following" && <button className="btn primary sm" onClick={onMembers}>Mitglieder entdecken</button>}
          </div>
        )}
        {groups.map((g) => (
          <div key={g.label} className="feed-day">
            <h4 className="feed-day-label">{g.label}</h4>
            <ul className="feed-list">
              {g.items.map((i) => <li key={`${i.type}-${i.author.publicId}-${i.type === "activity" ? i.activity.clientId : i.achievement.key}`}><FeedCard item={i} /></li>)}
            </ul>
          </div>
        ))}
        {items && items.length > 0 && more && <button className="btn" onClick={() => void load(true, items[items.length - 1]!.at)}>Ältere laden</button>}
      </section>
      <aside className="feed-side">
        {d && <WeekCard d={d} onDashboard={onDashboard} />}
        {d && d.leaderboard.hours.length > 0 && (
          <section className="panel side-board">
            <h3>Fleißigste der Woche</h3>
            <ol className="mini-board">
              {d.leaderboard.hours.slice(0, 3).map((r, i) => (
                <li key={r.author.publicId} className={r.author.publicId === d.me.publicId ? "me" : ""}>
                  <span className={`medal m${i + 1}`} aria-label={`Platz ${i + 1}`}>{i + 1}</span>
                  <Avatar a={{ ...r.author.avatar, name: r.author.displayName }} size="sm" />
                  <span className="lb-name">{r.author.displayName}</span><b>{fmtNum(r.value, 1)} h</b>
                </li>
              ))}
            </ol>
          </section>
        )}
        <section className="panel side-tip">
          <h3>So macht's mehr Spaß</h3>
          <ul className="tip-list">
            <li><span aria-hidden>👥</span><span>Folgt euch gegenseitig – dann seht ihr euch beim <b>gemeinsamen Fahren</b> live im Fahrbild.</span></li>
            <li><span aria-hidden>🏆</span><span>Erfolge wie neue Bestwerte und Level erscheinen automatisch, wenn du sie teilst.</span></li>
            <li><span aria-hidden>🔒</span><span>Geteilt werden nur Zusammenfassungen – keine GPS-Spur, kein Gewicht.</span></li>
          </ul>
          <button className="btn sm" onClick={onMembers}>Mitglieder ansehen</button>
        </section>
      </aside>
    </div>
  );
}

/** Gemeinsames Wochenziel als Ring */
function GoalRing({ value, goal, size = 92 }: { value: number; goal: number; size?: number }) {
  const r = size / 2 - 7, c = 2 * Math.PI * r, f = Math.min(1, goal > 0 ? value / goal : 0);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="goal-ring" role="img" aria-label={`Gemeinsames Ziel: ${fmtNum(value)} von ${fmtNum(goal)} km`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={9} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="url(#goalGrad)" strokeWidth={9} strokeLinecap="round"
        strokeDasharray={`${c * f} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      <defs><linearGradient id="goalGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#3da5ff" /><stop offset="1" stopColor="#33d17a" /></linearGradient></defs>
      <text x="50%" y="47%" textAnchor="middle" className="gr-v">{Math.round(f * 100)} %</text>
      <text x="50%" y="64%" textAnchor="middle" className="gr-l">von {fmtNum(goal)} km</text>
    </svg>
  );
}

function WeekCard({ d, onDashboard }: { d: CommunityDashboard; onDashboard: () => void }) {
  const goal = communityGoalKm(d.totals.km);
  return (
    <section className="panel week-card">
      <h3>Gemeinsam diese Woche</h3>
      <div className="wc-row">
        <GoalRing value={d.totals.km} goal={goal} />
        <dl className="wc-stats">
          <div><dt>Kilometer</dt><dd>{fmtNum(d.totals.km)}</dd></div>
          <div><dt>Stunden</dt><dd>{fmtNum(d.totals.hours, 1)}</dd></div>
          <div><dt>Fahrten</dt><dd>{d.totals.rides}</dd></div>
          <div><dt>Höhenmeter</dt><dd>{fmtNum(d.totals.gainM)}</dd></div>
        </dl>
      </div>
      <p className="muted small">Noch {fmtNum(Math.max(0, goal - d.totals.km))} km bis zum nächsten gemeinsamen Ziel.</p>
      <button className="btn sm" onClick={onDashboard}>Zur Bestenliste</button>
    </section>
  );
}

function FeedCard({ item }: { item: FeedItem }) {
  const a = item.author;
  const head = (
    <div className="fc-head">
      <Avatar a={{ ...a.avatar, name: a.displayName }} />
      <div><b>{a.displayName}</b><small>Level {a.level} · {ago(item.at)}</small></div>
    </div>
  );
  if (item.type === "achievement") {
    const x = item.achievement;
    return (
      <article className={`feed-card achievement ach-${x.kind}`}>
        {head}
        <div className="fc-ach"><span className="fc-icon" aria-hidden>{x.icon}</span><div><b>{x.title}</b>{x.detail && <small>{x.detail}</small>}</div></div>
      </article>
    );
  }
  const r = item.activity;
  const cat = r.category as RideCategory;
  return (
    <article className="feed-card activity" style={{ ["--cat" as string]: CATEGORY_COLORS[cat] ?? "#3da5ff" }}>
      {head}
      <div className="fc-title">
        <b>{r.name}</b>
        <span className="chip" style={{ borderColor: CATEGORY_COLORS[cat] ?? undefined }}>{CATEGORY_LABELS[cat] ?? r.category}</span>
        <span className="chip">{r.kind === "outdoor" ? "🌍 Outdoor" : r.kind === "import" ? `🖥️ ${r.app ?? "Import"}` : "🏠 Indoor"}</span>
      </div>
      <dl className="fc-big">
        <div><dt>Dauer</dt><dd>{fmtDur(r.durationSec)}</dd></div>
        <div><dt>Distanz</dt><dd>{fmtNum(r.distanceKm, 1)} km</dd></div>
        {r.gainM > 0 && <div><dt>Höhenmeter</dt><dd>{fmtNum(r.gainM)} m</dd></div>}
      </dl>
      <dl className="fc-stats">
        <div><dt>Ø Leistung</dt><dd>{r.avgPower} W</dd></div>
        <div><dt>NP</dt><dd>{r.np} W</dd></div>
        <div><dt>TSS</dt><dd>{r.tss}</dd></div>
        {r.wkg !== undefined && <div><dt>W/kg</dt><dd>{fmtNum(r.wkg, 2)}</dd></div>}
        {r.avgHr !== undefined && <div><dt>Ø HF</dt><dd>{r.avgHr}</dd></div>}
        <div><dt>💧</dt><dd>{fmtNum(r.drops)}</dd></div>
      </dl>
    </article>
  );
}

function Dashboard({ d, err }: { d: CommunityDashboard | null; err: string | null }) {
  const [board, setBoard] = useState<"hours" | "km" | "tss">("hours");
  if (err) return <div className="notice bad">{err}</div>;
  if (!d) return <p className="muted">Lade …</p>;
  const unit = board === "hours" ? "h" : board === "km" ? "km" : "TSS";
  return (
    <div className="community-dash">
      <section className="kpis" aria-label="Community diese Woche">
        <Kpi label="Fahrten diese Woche" value={d.totals.rides} sub={`seit ${new Date(d.weekStart).toLocaleDateString("de-DE")}`} />
        <Kpi label="Stunden" value={fmtNum(d.totals.hours, 1)} unit="h" />
        <Kpi label="Kilometer" value={fmtNum(d.totals.km)} unit="km" />
        <Kpi label="Höhenmeter" value={fmtNum(d.totals.gainM)} unit="m" />
        <Kpi label="Aktiv" value={`${d.activeMembers} / ${d.members}`} sub="Mitglieder mit Fahrt" />
      </section>
      <div className="community-grid">
        <section className="panel">
          <div className="toolbar">
            <h3>Bestenliste der Woche</h3>
            <Segmented label="Bestenliste" value={board} options={[{ id: "hours", label: "Stunden" }, { id: "km", label: "km" }, { id: "tss", label: "TSS" }]} onChange={setBoard} />
          </div>
          {d.leaderboard[board].length === 0 ? <p className="muted">Diese Woche ist noch niemand gefahren.</p> : (<>
            <div className="podium" aria-label="Podium">
              {[1, 0, 2].map((i) => {
                const r = d.leaderboard[board][i];
                if (!r) return <div key={i} className="pod empty" />;
                return (
                  <div key={r.author.publicId} className={`pod p${i + 1} ${r.author.publicId === d.me.publicId ? "me" : ""}`}>
                    <AvatarView avatar={r.author.avatar} name={r.author.displayName} size={i === 0 ? 56 : 44} />
                    <span className="pod-name">{r.author.displayName}</span>
                    <span className="pod-val">{fmtNum(r.value, board === "hours" ? 1 : 0)} {unit}</span>
                    <div className="pod-block"><span>{i + 1}</span></div>
                  </div>
                );
              })}
            </div>
            <ol className="leaderboard">
              {d.leaderboard[board].map((r, i) => (
                <li key={r.author.publicId} className={r.author.publicId === d.me.publicId ? "me" : ""}>
                  <span className="lb-rank">{i + 1}</span><Avatar a={{ ...r.author.avatar, name: r.author.displayName }} size="sm" />
                  <span className="lb-name">{r.author.displayName}<i className="lb-bar" style={{ width: `${Math.max(4, (r.value / (d.leaderboard[board][0]!.value || 1)) * 100)}%` }} /></span>
                  <b>{fmtNum(r.value, board === "hours" ? 1 : 0)} {unit}</b>
                </li>
              ))}
            </ol>
          </>)}
        </section>
        <section className="panel">
          <div className="goal-box"><GoalRing value={d.totals.km} goal={communityGoalKm(d.totals.km)} size={110} />
            <div><h3>Gemeinsames Wochenziel</h3><p className="muted small">Jeder Kilometer zählt: zusammen {fmtNum(d.totals.km)} km – noch {fmtNum(Math.max(0, communityGoalKm(d.totals.km) - d.totals.km))} km bis {fmtNum(communityGoalKm(d.totals.km))} km.</p></div>
          </div>
          <h3>Neueste Erfolge</h3>
          {d.recentAchievements.length === 0 ? <p className="muted">Noch keine geteilten Erfolge in den letzten 14 Tagen.</p> : (
            <ul className="ach-list">
              {d.recentAchievements.map((x) => (
                <li key={`${x.author.publicId}-${x.achievement.key}`}><span aria-hidden>{x.achievement.icon}</span>
                  <div><b>{x.achievement.title}</b><small>{x.author.displayName} · {ago(x.achievement.at)}{x.achievement.detail ? ` · ${x.achievement.detail}` : ""}</small></div></li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function Members() {
  const { data, err, setData } = useCommunity<{ members: CommunityMember[] }>(() => desktopApi.communityMembers());
  const [busy, setBusy] = useState<string | null>(null);
  const toggle = async (m: CommunityMember) => {
    setBusy(m.publicId);
    try {
      const r = await desktopApi.communityFollow(m.publicId, !m.following);
      setData((d) => d && { members: d.members.map((x) => (x.publicId === m.publicId ? { ...x, following: r.following } : x)) });
    } finally { setBusy(null); }
  };
  if (err) return <div className="notice bad">{err}</div>;
  if (!data) return <p className="muted">Lade …</p>;
  return (
    <section className="panel">
      <p className="muted small">Folgen ist der erste Schritt: Folgt ihr euch gegenseitig, seid ihr <b>verbunden</b> und seht euch beim gemeinsamen Fahren live.</p>
      <ul className="member-list member-grid">
        {data.members.map((m) => (
          <li key={m.publicId}>
            <span className="ml-av"><AvatarView avatar={m.avatar} name={m.displayName} size={52} /><span className="ml-lvl" title={`Level ${m.level}`}>{m.level}</span></span>
            <div className="ml-main"><b>{m.displayName}{m.isMe && <span className="chip">Du</span>}{m.admin && <span className="chip admin" title="Verwaltet die Community: Einladungen, Kreise und Freischaltungen">Admin</span>}{m.connected && <span className="chip ok" title="Ihr folgt euch gegenseitig – beim gemeinsamen Fahren seht ihr euch live">verbunden</span>}</b>
              <span className="ml-week" aria-hidden><i style={{ width: `${Math.min(100, (m.week.hours / Math.max(1, ...data.members.map((x) => x.week.hours))) * 100)}%` }} /></span>
              <small>Level {m.level} · diese Woche {m.week.rides} Fahrt{m.week.rides === 1 ? "" : "en"}, {fmtNum(m.week.hours, 1)} h, {fmtNum(m.week.km)} km · seit {new Date(m.joinedAt).toLocaleDateString("de-DE")}</small></div>
            {!m.isMe && <button className={`btn sm ${m.following ? "" : "primary"}`} disabled={busy === m.publicId} onClick={() => void toggle(m)}
              aria-label={`${m.displayName} ${m.following ? "entfolgen" : "folgen"}`}>{m.following ? "Gefolgt ✓" : "Folgen"}</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** So oft fragt die App nach, ob der Verwalter die Anfrage freigeschaltet hat (nur solange die Seite offen ist) */
export const REQUEST_POLL_MS = 30_000;

/**
 * Beitreten mit Einladung, ohne Code per Anfrage an den Verwalter, oder mit Wiederherstellungscode auf einem neuen Rechner fortsetzen.
 * Anfrage: der Dienst haelt den geheimen Schluessel; hier nur das Pruefwort. Nach der Freischaltung entsteht der Zugang automatisch.
 */
function JoinPanel({ profile, request: initialRequest, onJoined }: { profile: UserProfile; request: JoinRequestInfo | null; onJoined: (s: CommunityStatus) => void }) {
  const [mode, setMode] = useState<"join" | "request" | "recover">("join");
  const [request, setRequest] = useState<JoinRequestInfo | null>(initialRequest);
  const [message, setMessage] = useState("");
  const [outcome, setOutcome] = useState<"rejected" | "expired" | null>(null);
  const [url, setUrl] = useState(DEFAULT_COMMUNITY_URL);
  const [invite, setInvite] = useState("");
  const [name, setName] = useState(profile.name || "");
  const [cid, setCid] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<(CommunityStatus & { recoveryCode: string }) | null>(null);
  const [ack, setAck] = useState(false);

  // Offene Anfrage: regelmaessig nachfragen; freigeschaltet → Willkommen mit Wiederherstellungscode
  const poll = useCallback(async () => {
    try {
      const r = await desktopApi.communityRequestPoll();
      if (r.status === "approved") { setRequest(null); setDone(r); }
      else if (r.status === "rejected" || r.status === "expired") { setRequest(null); setOutcome(r.status); }
      else if (r.status === "none") setRequest(null);
      setErr(null);
    } catch (e) { setErr((e as Error).message); }
  }, []);
  useEffect(() => {
    if (!request) return;
    void poll();
    const t = setInterval(() => void poll(), REQUEST_POLL_MS);
    return () => clearInterval(t);
  }, [request, poll]);

  const submit = async () => {
    setBusy(true); setErr(null); setOutcome(null);
    try {
      if (mode === "request") {
        const s = await desktopApi.communityRequest({ url, displayName: name.trim(), message: message.trim() || undefined, avatar: shareableAvatar(profile.avatar, null) });
        setRequest(s.request ?? null);
        return;
      }
      setDone(mode === "join"
        ? await desktopApi.communityJoin({ url, invite: invite.trim(), displayName: name.trim(), avatar: shareableAvatar(profile.avatar, null) })
        : await desktopApi.communityRecover({ url, communityId: cid.trim().toUpperCase(), recoveryCode: code.trim().toUpperCase() }));
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  if (done) {
    return (
      <section className="panel community-intro">
        <h2>Willkommen in der Community!</h2>
        <p>Deine Community-ID: <code className="big-id">{done.communityId}</code> – sie bleibt für immer gleich und ist nur für dich sichtbar (auch im Profil).</p>
        <div className="notice warn">
          <b>Wiederherstellungscode – bitte jetzt aufschreiben:</b>
          <code className="big-id" aria-label="Wiederherstellungscode">{done.recoveryCode}</code>
          <span className="small">Damit nutzt du deine Community-ID auf einem neuen Rechner weiter. Er wird nicht noch einmal angezeigt (im Profil kannst du einen neuen erzeugen).</span>
        </div>
        <label className="inline-field"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /> Ich habe den Code notiert</label>
        <p className="muted small">Noch wird nichts geteilt. Was du teilst, legst du in Profil → Einstellungen → Community fest.</p>
        <button className="btn primary" disabled={!ack} onClick={() => onJoined(done)}>Weiter zur Community</button>
      </section>
    );
  }

  if (request) {
    return (
      <div className="community">
        <section className="panel community-intro join-pending" aria-label="Beitrittsanfrage">
          <h2>Anfrage gesendet ✉️</h2>
          <p>Der Verwalter von <code>{request.url}</code> sieht deine Anfrage als <b>{request.displayName}</b> mit diesem Prüfwort:</p>
          <code className="big-id check-word" aria-label="Prüfwort">{request.check}</code>
          <p className="small">Sag ihm das Prüfwort (z. B. per Nachricht), damit er weiß, dass die Anfrage wirklich von dir ist.
            Sobald er dich freischaltet, bist du automatisch dabei – ganz ohne Code. RideApp fragt alle 30 s nach, solange diese Seite offen ist.
            <span className="muted"> Die Anfrage gilt bis {new Date(request.expiresAt).toLocaleDateString("de-DE", { day: "numeric", month: "long" })}.</span></p>
          <div className="row-btns">
            <button className="btn primary" disabled={busy} onClick={() => { setBusy(true); void poll().finally(() => setBusy(false)); }}>Jetzt prüfen</button>
            <button className="btn" disabled={busy} onClick={() => void (async () => {
              setBusy(true);
              try { await desktopApi.communityRequestCancel(); setRequest(null); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
            })()}>Anfrage zurückziehen</button>
          </div>
          {err && <div className="notice bad" role="status">{err}</div>}
        </section>
      </div>
    );
  }

  return (
    <div className="community">
    <WelcomeHero title="Gemeinsam fährt es sich leichter">
      <p>Sieh, was deine Freunde fahren, feuert euch an und knackt zusammen das Wochenziel.</p>
    </WelcomeHero>
    <Benefits />
    <section className="panel community-intro">
      <h2>Community</h2>
      <p>Sieh, was deine Freunde fahren, folge ihnen und vergleicht gemeinsam die Woche. Die Community läuft auf einem eigenen Server
        (<code>{DEFAULT_COMMUNITY_URL}</code>) – beitreten mit Einladungscode oder per Anfrage an den Verwalter.</p>
      <ul className="small muted privacy-list">
        <li>Du bekommst eine Community-ID, die für immer gleich bleibt und nur du siehst. Andere sehen nur deinen Namen und Avatar.</li>
        <li>Geteilt wird nur, was du freigibst – und nur Zusammenfassungen: keine Rohdaten, keine GPS-Spur, kein Gewicht.
          Herzfrequenz und W/kg nur auf ausdrücklichen Wunsch.</li>
        <li>Austreten löscht alle deine Daten auf dem Server.</li>
      </ul>
      {outcome === "rejected" && <div className="notice warn" role="status">Der Verwalter hat deine Anfrage abgelehnt. Frag ihn am besten direkt nach einem Einladungscode.</div>}
      {outcome === "expired" && <div className="notice warn" role="status">Deine Anfrage ist abgelaufen (7 Tage) – du kannst eine neue stellen.</div>}
      <Segmented label="Beitreten oder fortsetzen" value={mode} options={[{ id: "join", label: "Mit Code" }, { id: "request", label: "Ohne Code anfragen" }, { id: "recover", label: "Ich habe schon eine ID" }]} onChange={setMode} />
      <form className="cred-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <label>Community-Server<input value={url} onChange={(e) => setUrl(e.target.value)} spellCheck={false} required /></label>
        {mode === "join" ? (
          <>
            <label>Einladungscode<input value={invite} onChange={(e) => setInvite(e.target.value)} placeholder="RIDE-XXXX-XXXX" spellCheck={false} required /></label>
            <label>Anzeigename<input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required /></label>
          </>
        ) : mode === "request" ? (
          <>
            <p className="muted small form-note">Kein Code? Schick dem Verwalter eine Anfrage. Er sieht deinen Namen, deine Nachricht und ein Prüfwort und schaltet dich frei –
              den Zugang holt RideApp dann im Hintergrund ab.</p>
            <label>Anzeigename<input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required /></label>
            <label className="wide">Nachricht an den Verwalter (optional)<textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={140} rows={2}
              placeholder="z. B. Hi, ich bin Ben vom Dienstagstreff" /><small className="muted char-count">{message.length}/140</small></label>
          </>
        ) : (
          <>
            <label>Community-ID<input value={cid} onChange={(e) => setCid(e.target.value)} placeholder="RA-XXXX-XXXX-XX" spellCheck={false} required /></label>
            <label>Wiederherstellungscode<input value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX" spellCheck={false} autoComplete="off" required /></label>
          </>
        )}
        <div className="row-btns"><button className="btn primary" disabled={busy}>{busy ? "Verbinde …" : mode === "join" ? "Beitreten" : mode === "request" ? "Beitritt anfragen" : "Fortsetzen"}</button></div>
      </form>
      {err && <div className="notice bad" role="status">{err}</div>}
    </section>
    </div>
  );
}

/** Willkommens-Banner mit drei Raedern */
function WelcomeHero({ title, children, side }: { title: string; children?: ReactNode; side?: ReactNode }) {
  return (
    <section className="community-hero">
      <div className="ch-art" aria-hidden>
        <BikeTypeArt type="gravel" width={150} title="" className="ch-b1" />
        <BikeTypeArt type="road" width={170} title="" className="ch-b2" />
        <BikeTypeArt type="city" width={140} title="" className="ch-b3" />
      </div>
      <div className="ch-txt">
        <h2>{title}</h2>
        {children}
      </div>
      {side}
    </section>
  );
}

function Benefits() {
  return (
    <div className="benefits">
      <div className="benefit"><span aria-hidden>📰</span><b>Feed</b><small>Fahrten und Erfolge deiner Freunde – mit Dauer, Strecke, Höhenmetern und Tropfen.</small></div>
      <div className="benefit"><span aria-hidden>🏆</span><b>Bestenliste & Wochenziel</b><small>Podium nach Stunden, km oder TSS und ein gemeinsames Ziel, das ihr zusammen knackt.</small></div>
      <div className="benefit"><span aria-hidden>🚴</span><b>Gemeinsam fahren</b><small>Verbundene Freunde siehst du live im Fahrbild – und kannst ihnen zuwinken.</small></div>
      <div className="benefit"><span aria-hidden>🔒</span><b>Privat by Design</b><small>Nur Zusammenfassungen nach deinem Häkchen. Keine GPS-Spur, kein Gewicht.</small></div>
    </div>
  );
}

/** Kopf der Community: Begruessung, Wochenbilanz, aktive Mitglieder */
function CommunityHero({ profile, d, sharing, onMembers, onOpenSettings }: { profile: UserProfile; d: CommunityDashboard | null; sharing: boolean; onMembers: () => void; onOpenSettings: () => void }) {
  const first = (profile.name || d?.me.displayName || "").split(" ")[0];
  const rank = d ? d.leaderboard.hours.findIndex((r) => r.author.publicId === d.me.publicId) : -1;
  const faces = d ? [...new Map([...d.leaderboard.hours, ...d.leaderboard.km].map((r) => [r.author.publicId, r.author])).values()].slice(0, 6) : [];
  return (
    <WelcomeHero title={first ? `Servus ${first}! 👋` : "Servus! 👋"}
      side={d && (
        <div className="ch-side">
          {faces.length > 0 && <div className="face-stack" aria-label="Diese Woche aktiv">
            {faces.map((a) => <AvatarView key={a.publicId} avatar={a.avatar} name={a.displayName} size={34} />)}
          </div>}
          <small className="muted">{d.activeMembers} von {d.members} Mitgliedern diese Woche aktiv</small>
        </div>
      )}>
      {d ? (
        <p>Zusammen seid ihr diese Woche <b>{fmtNum(d.totals.km)} km</b> in <b>{fmtNum(d.totals.hours, 1)} h</b> gefahren
          {rank >= 0 ? <> – du bist auf <b>Platz {rank + 1}</b>.</> : <>. Deine nächste Fahrt bringt dich auf die Bestenliste!</>}</p>
      ) : <p>Schön, dass du da bist.</p>}
      <div className="row-btns">
        <button className="btn sm primary" onClick={onMembers}>Mitglieder & Freunde</button>
        {!sharing && <button className="btn sm" onClick={onOpenSettings} aria-label="Teilen einschalten">Teilen einschalten</button>}
      </div>
    </WelcomeHero>
  );
}
