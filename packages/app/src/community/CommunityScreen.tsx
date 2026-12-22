import { useCallback, useEffect, useState } from "react";
import { CATEGORY_LABELS, shareableAvatar, type RideCategory, type UserProfile } from "@rideapp/core";
import { AvatarView } from "../components/Avatar";
import { Kpi, Segmented } from "../components/ui";
import { CATEGORY_COLORS, fmtDur, fmtNum } from "../theme";
import {
  DesktopApiError, desktopApi, isDesktop,
  type CommunityAuthor, type CommunityDashboard, type CommunityMember, type CommunityStatus, type FeedItem,
} from "../desktop/api";
import { COMMUNITY_EVENT, syncCommunity } from "./sync";

export const DEFAULT_COMMUNITY_URL = "http://127.0.0.1:5280";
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

export function Avatar({ a, size = "" }: { a: CommunityAuthor["avatar"] & { name?: string }; size?: string }) {
  return <AvatarView avatar={a} name={a.name ?? "?"} size={size === "sm" ? 28 : 40} />;
}

/** Community: Feed, Dashboard und Mitglieder. Alles laeuft ueber den lokalen Dienst. */
export function CommunityScreen({ profile, onOpenSettings }: { profile: UserProfile; onOpenSettings: () => void }) {
  const desktop = isDesktop();
  const [st, setSt] = useState<CommunityStatus | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [view, setView] = useState<View>("feed");
  const load = useCallback(async () => { try { setSt(await desktopApi.communityStatus()); setErr(null); } catch (e) { setErr((e as Error).message); } }, []);
  useEffect(() => { if (desktop) void load(); }, [desktop, load]);

  if (!desktop) {
    return (
      <section className="panel community-intro">
        <h2>Community</h2>
        <p>Fahrten und Erfolge mit Freunden teilen, ihnen folgen und gemeinsam die Woche vergleichen – das geht in der Desktop-App
          (<code>RideApp.exe</code> bzw. <code>pnpm desktop</code>). Dort läuft die Verbindung sicher über den lokalen Dienst.</p>
      </section>
    );
  }
  if (!st) return <section className="panel"><p className="muted">{err ?? "Lade …"}</p></section>;
  if (!st.joined) return <JoinPanel profile={profile} onJoined={(s) => { setSt(s); void syncCommunity(profile); }} />;

  return (
    <div className="community">
      <div className="toolbar">
        <h2>Community</h2>
        <Segmented label="Community-Bereich" value={view} options={VIEWS} onChange={setView} />
        <span className="spacer" />
        <span className={`chip ${st.settings.shareRides ? "ok" : ""}`} title="Was du teilst, legst du in Profil → Einstellungen → Community fest">
          {st.settings.shareRides ? "Du teilst deine Fahrten" : "Du teilst noch nichts"}</span>
        <button className="btn sm" onClick={onOpenSettings}>Einstellungen</button>
      </div>
      {!st.settings.shareRides && (
        <div className="notice warn small">Deine Fahrten sind für die anderen noch nicht sichtbar. Teilen schaltest du in Profil → Einstellungen → Community ein
          – Herzfrequenz und W/kg bleiben dabei privat, solange du sie nicht extra freigibst.</div>
      )}
      {view === "feed" && <Feed />}
      {view === "dashboard" && <Dashboard />}
      {view === "members" && <Members />}
    </div>
  );
}

function useCommunity<T>(fn: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try { setData(await fn()); setErr(null); }
    catch (e) { setErr(e instanceof DesktopApiError && e.status === 0 ? "Lokaler Dienst nicht erreichbar" : (e as Error).message); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    void reload();
    const h = () => void reload();
    window.addEventListener(COMMUNITY_EVENT, h);
    return () => window.removeEventListener(COMMUNITY_EVENT, h);
  }, [reload]);
  return { data, err, reload, setData };
}

function Feed() {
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
  return (
    <section className="panel feed">
      <div className="toolbar">
        <Segmented label="Feed" value={scope} options={[{ id: "all", label: "Alle" }, { id: "following", label: "Gefolgt" }]} onChange={setScope} />
        <span className="spacer" />
        <button className="btn sm" onClick={() => void load()}>Aktualisieren</button>
      </div>
      {err && <div className="notice bad">{err}</div>}
      {items && items.length === 0 && <p className="muted">{scope === "following" ? "Noch nichts von Leuten, denen du folgst – unter „Mitglieder“ kannst du folgen." : "Noch keine Aktivitäten in der Community."}</p>}
      <ul className="feed-list">
        {items?.map((i) => <li key={`${i.type}-${i.author.publicId}-${i.type === "activity" ? i.activity.clientId : i.achievement.key}`}><FeedCard item={i} /></li>)}
      </ul>
      {items && items.length > 0 && more && <button className="btn" onClick={() => void load(true, items[items.length - 1]!.at)}>Ältere laden</button>}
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
      <article className="feed-card achievement">
        {head}
        <div className="fc-ach"><span className="fc-icon" aria-hidden>{x.icon}</span><div><b>{x.title}</b>{x.detail && <small>{x.detail}</small>}</div></div>
      </article>
    );
  }
  const r = item.activity;
  const cat = r.category as RideCategory;
  return (
    <article className="feed-card">
      {head}
      <div className="fc-title">
        <b>{r.name}</b>
        <span className="chip" style={{ borderColor: CATEGORY_COLORS[cat] ?? undefined }}>{CATEGORY_LABELS[cat] ?? r.category}</span>
        <span className="chip">{r.kind === "outdoor" ? "🌍 Outdoor" : r.kind === "import" ? `🖥️ ${r.app ?? "Import"}` : "🏠 Indoor"}</span>
      </div>
      <dl className="fc-stats">
        <div><dt>Dauer</dt><dd>{fmtDur(r.durationSec)}</dd></div>
        <div><dt>Distanz</dt><dd>{fmtNum(r.distanceKm, 1)} km</dd></div>
        {r.gainM > 0 && <div><dt>Höhenmeter</dt><dd>{fmtNum(r.gainM)} m</dd></div>}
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

function Dashboard() {
  const { data: d, err } = useCommunity<CommunityDashboard>(() => desktopApi.communityDashboard());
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
          {d.leaderboard[board].length === 0 ? <p className="muted">Diese Woche ist noch niemand gefahren.</p> : (
            <ol className="leaderboard">
              {d.leaderboard[board].map((r, i) => (
                <li key={r.author.publicId} className={r.author.publicId === d.me.publicId ? "me" : ""}>
                  <span className="lb-rank">{i + 1}</span><Avatar a={{ ...r.author.avatar, name: r.author.displayName }} size="sm" />
                  <span className="lb-name">{r.author.displayName}</span><b>{fmtNum(r.value, board === "hours" ? 1 : 0)} {unit}</b>
                </li>
              ))}
            </ol>
          )}
        </section>
        <section className="panel">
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
      <ul className="member-list">
        {data.members.map((m) => (
          <li key={m.publicId}>
            <Avatar a={{ ...m.avatar, name: m.displayName }} />
            <div className="ml-main"><b>{m.displayName}{m.isMe && <span className="chip">Du</span>}{m.connected && <span className="chip ok" title="Ihr folgt euch gegenseitig – beim gemeinsamen Fahren seht ihr euch live">verbunden</span>}</b>
              <small>Level {m.level} · diese Woche {m.week.rides} Fahrt{m.week.rides === 1 ? "" : "en"}, {fmtNum(m.week.hours, 1)} h, {fmtNum(m.week.km)} km · seit {new Date(m.joinedAt).toLocaleDateString("de-DE")}</small></div>
            {!m.isMe && <button className={`btn sm ${m.following ? "" : "primary"}`} disabled={busy === m.publicId} onClick={() => void toggle(m)}
              aria-label={`${m.displayName} ${m.following ? "entfolgen" : "folgen"}`}>{m.following ? "Gefolgt ✓" : "Folgen"}</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Beitreten (mit Einladung) oder mit Wiederherstellungscode auf einem neuen Rechner fortsetzen. */
function JoinPanel({ profile, onJoined }: { profile: UserProfile; onJoined: (s: CommunityStatus) => void }) {
  const [mode, setMode] = useState<"join" | "recover">("join");
  const [url, setUrl] = useState(DEFAULT_COMMUNITY_URL);
  const [invite, setInvite] = useState("");
  const [name, setName] = useState(profile.name || "");
  const [cid, setCid] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<(CommunityStatus & { recoveryCode: string }) | null>(null);
  const [ack, setAck] = useState(false);

  const submit = async () => {
    setBusy(true); setErr(null);
    try {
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

  return (
    <section className="panel community-intro">
      <h2>Community</h2>
      <p>Sieh, was deine Freunde fahren, folge ihnen und vergleicht gemeinsam die Woche. Die Community läuft auf einem eigenen Server
        (zum Ausprobieren lokal: <code>pnpm community</code>) – beitreten geht nur mit Einladungscode.</p>
      <ul className="small muted privacy-list">
        <li>Du bekommst eine Community-ID, die für immer gleich bleibt und nur du siehst. Andere sehen nur deinen Namen und Avatar.</li>
        <li>Geteilt wird nur, was du freigibst – und nur Zusammenfassungen: keine Rohdaten, keine GPS-Spur, kein Gewicht.
          Herzfrequenz und W/kg nur auf ausdrücklichen Wunsch.</li>
        <li>Austreten löscht alle deine Daten auf dem Server.</li>
      </ul>
      <Segmented label="Beitreten oder fortsetzen" value={mode} options={[{ id: "join", label: "Beitreten" }, { id: "recover", label: "Ich habe schon eine ID" }]} onChange={setMode} />
      <form className="cred-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <label>Community-Server<input value={url} onChange={(e) => setUrl(e.target.value)} spellCheck={false} required /></label>
        {mode === "join" ? (
          <>
            <label>Einladungscode<input value={invite} onChange={(e) => setInvite(e.target.value)} placeholder="RIDE-XXXXXX" spellCheck={false} required /></label>
            <label>Anzeigename<input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required /></label>
          </>
        ) : (
          <>
            <label>Community-ID<input value={cid} onChange={(e) => setCid(e.target.value)} placeholder="RA-XXXX-XXXX-XX" spellCheck={false} required /></label>
            <label>Wiederherstellungscode<input value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX" spellCheck={false} autoComplete="off" required /></label>
          </>
        )}
        <div className="row-btns"><button className="btn primary" disabled={busy}>{busy ? "Verbinde …" : mode === "join" ? "Beitreten" : "Fortsetzen"}</button></div>
      </form>
      {err && <div className="notice bad" role="status">{err}</div>}
    </section>
  );
}
