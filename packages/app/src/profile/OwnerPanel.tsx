import { useCallback, useEffect, useState } from "react";
import { desktopApi, type CircleVisibility, type CommunityFeatures, type OwnerCircle, type OwnerJoinRequest, type OwnerOverview } from "../desktop/api";
import { AvatarView } from "../components/Avatar";

/**
 * Community verwalten (nur Verwalter): Einladungen je Kreis, Kreise mit Freischaltungen, Mitglieder verschieben/entfernen.
 * Alles läuft über den lokalen Dienst; der Verwalter-Schlüssel bleibt dort verschlüsselt, der Server prüft jede Aktion.
 */
const FEATURE_LABEL: { k: keyof CommunityFeatures; label: string; hint: string }[] = [
  { k: "feed", label: "Community", hint: "Feed, Mitglieder und Wochen-Übersicht sehen – und dort gesehen werden" },
  { k: "live", label: "Gemeinsam fahren", hint: "Live mit Verbundenen fahren und zuwinken" },
  { k: "details", label: "Fahrt-Details", hint: "Details geteilter Fahrten mit Verbundenen austauschen" },
  { k: "web", label: "Handy-Ansicht", hint: "Community und eigene Statistik am Handy" },
];
const PRESETS: { name: string; features: CommunityFeatures; visibility: CircleVisibility; hint: string }[] = [
  { name: "Engster Kreis", features: { feed: true, live: true, details: true, web: true }, visibility: "all", hint: "alles freigeschaltet" },
  { name: "Freunde", features: { feed: true, live: true, details: false, web: true }, visibility: "all", hint: "Community, Gemeinsam fahren, Handy" },
  { name: "Bekannte", features: { feed: true, live: false, details: false, web: false }, visibility: "circle", hint: "nur Community, nur untereinander" },
];
const DAYS = [1, 3, 7, 14, 30];
const fmtDate = (t?: number) => (t ? new Date(t).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }) : "–");
const ago = (t: number) => { const d = Math.floor((Date.now() - t) / 86_400_000); return d <= 0 ? "heute" : d === 1 ? "gestern" : `vor ${d} Tagen`; };

export function OwnerPanel({ serverUrl }: { serverUrl: string | null }) {
  const [ov, setOv] = useState<OwnerOverview | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [inv, setInv] = useState({ circleId: "standard", maxUses: 1, days: 7, note: "" });
  const [created, setCreated] = useState<{ code: string; circle: string; expiresAt?: number; maxUses: number } | null>(null);
  const [confirmDel, setConfirmDel] = useState<{ id: string; text: string } | null>(null);
  const [confirmKick, setConfirmKick] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  /** Kreis je Anfrage (Standard vorausgewaehlt) */
  const [reqCircle, setReqCircle] = useState<Record<string, string>>({});

  const load = useCallback(async () => { setOv(await desktopApi.ownerOverview()); }, []);
  useEffect(() => { void load().catch((e) => setMsg({ ok: false, text: (e as Error).message })); }, [load]);
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true); setMsg(null);
    try { await fn(); await load(); if (ok) setMsg({ ok: true, text: ok }); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(false); }
  };
  if (!ov) return <section className="panel owner-panel" aria-label="Community verwalten"><h3>Community verwalten</h3>{msg ? <div className="notice bad">{msg.text}</div> : <p className="muted">Lade…</p>}</section>;

  const circleName = (id: string) => ov.circles.find((c) => c.id === id)?.name ?? "Standard";
  const message = created ? `Komm in meine RideApp-Community! In RideApp: Community → Beitreten. Server: ${serverUrl ?? ""} · Einladungscode: ${created.code} (gültig bis ${fmtDate(created.expiresAt)}${created.maxUses > 1 ? `, für ${created.maxUses} Personen` : ""})` : "";
  const updateCircle = (c: OwnerCircle, patch: Parameters<typeof desktopApi.ownerUpdateCircle>[1], ok?: string) => run(() => desktopApi.ownerUpdateCircle(c.id, patch), ok);

  return (
    <section className="panel owner-panel" aria-label="Community verwalten">
      <h3>Community verwalten <span className="chip">nur du</span></h3>
      <p className="muted small">Du bist Verwalter. Jede Aktion prüft der Server mit deinem Zugang und deinem Verwalter-Schlüssel (verschlüsselt auf diesem PC). Mitglieder sehen keine Kreisnamen – nur, was für sie freigeschaltet ist.</p>

      <RequestsSection ov={ov} busy={busy} circleOf={(id) => reqCircle[id] ?? "standard"} setCircle={(id, c) => setReqCircle((m) => ({ ...m, [id]: c }))}
        onApprove={(q, circleId) => void run(() => desktopApi.ownerApproveRequest(q.id, circleId), `${q.displayName} ist freigeschaltet (Kreis ${circleName(circleId)}). Sobald RideApp bei ${q.displayName} nachfragt, ist der Zugang da.`)}
        onReject={(q) => void run(() => desktopApi.ownerRejectRequest(q.id), `Anfrage von ${q.displayName} abgelehnt.`)}
        onToggle={(open) => void run(() => desktopApi.ownerSettings({ requestsOpen: open }), open ? "Anfragen ohne Code sind wieder möglich." : "Anfragen ohne Code sind ausgeschaltet.")} />

      <h4>Einladung erstellen</h4>
      <div className="owner-invite">
        <label>Kreis<select value={inv.circleId} onChange={(e) => setInv({ ...inv, circleId: e.target.value })} aria-label="Kreis der Einladung">
          {ov.circles.filter((c) => !c.suspended).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select></label>
        <label>Personen<input type="number" min={1} max={ov.limits.inviteUses} value={inv.maxUses} aria-label="Anzahl Personen"
          onChange={(e) => setInv({ ...inv, maxUses: Math.max(1, Math.min(ov.limits.inviteUses, Math.round(Number(e.target.value) || 1))) })} /></label>
        <label>Gültig<select value={inv.days} onChange={(e) => setInv({ ...inv, days: Number(e.target.value) })} aria-label="Gültigkeit">
          {DAYS.filter((d) => d <= ov.limits.inviteDays).map((d) => <option key={d} value={d}>{d === 1 ? "1 Tag" : `${d} Tage`}</option>)}
        </select></label>
        <label className="grow">Notiz (nur für dich)<input value={inv.note} maxLength={60} placeholder="z. B. Anna & Ben" onChange={(e) => setInv({ ...inv, note: e.target.value })} aria-label="Notiz zur Einladung" /></label>
        <button className="btn primary" disabled={busy} onClick={() => void run(async () => {
          const r = await desktopApi.ownerCreateInvite({ circleId: inv.circleId, maxUses: inv.maxUses, days: inv.days, ...(inv.note.trim() ? { note: inv.note.trim() } : {}) });
          setCreated({ code: r.code, circle: circleName(r.circleId), expiresAt: r.expiresAt, maxUses: r.maxUses });
          setInv({ ...inv, note: "" });
        })}>Code erzeugen</button>
      </div>
      {created && (
        <div className="notice ok owner-created" role="status">
          <div>Neuer Code für <b>{created.circle}</b>: <code className="big-id" aria-label="Neuer Einladungscode">{created.code}</code></div>
          <div className="muted small">{message}</div>
          <div className="row-btns">
            <button className="btn sm" onClick={() => void navigator.clipboard?.writeText(message).then(() => setMsg({ ok: true, text: "Nachricht kopiert – per Messenger verschicken." }))}>Nachricht kopieren</button>
            <button className="btn sm" onClick={() => void navigator.clipboard?.writeText(created.code)}>Nur Code kopieren</button>
            <button className="btn sm ghost" onClick={() => setCreated(null)}>Schließen</button>
          </div>
        </div>
      )}

      <h4>Offene Einladungen <span className="muted small">{ov.invites.length}/{ov.limits.openInvites}</span></h4>
      {ov.invites.length === 0 ? <p className="muted small">Keine offenen Einladungen.</p> : (
        <table className="owner-table">
          <thead><tr><th>Code</th><th>Kreis</th><th>Genutzt</th><th>Gültig bis</th><th>Notiz</th><th /></tr></thead>
          <tbody>{ov.invites.map((i) => (
            <tr key={i.code}>
              <td><code>{i.code}</code></td><td>{circleName(i.circleId)}</td><td>{i.uses}/{i.maxUses}</td><td>{i.expiresAt ? fmtDate(i.expiresAt) : "unbegrenzt"}</td><td className="muted">{i.note ?? ""}</td>
              <td><button className="btn sm danger" disabled={busy} aria-label={`Einladung ${i.code} widerrufen`} onClick={() => void run(() => desktopApi.ownerRevokeInvite(i.code), "Einladung widerrufen.")}>Widerrufen</button></td>
            </tr>
          ))}</tbody>
        </table>
      )}

      <h4>Kreise <span className="muted small">{ov.circles.length}/{ov.limits.circles}</span></h4>
      <div className="owner-circles">
        {ov.circles.map((c) => (
          <article key={c.id} className={`owner-circle ${c.suspended ? "suspended" : ""}`} aria-label={`Kreis ${c.name}`}>
            <header>
              <input className="circle-name" defaultValue={c.name} maxLength={30} aria-label={`Name von ${c.name}`}
                onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== c.name) void updateCircle(c, { name: v }); else e.target.value = c.name; }} />
              <span className="muted small">{c.members} {c.members === 1 ? "Mitglied" : "Mitglieder"}</span>
              {c.suspended && <span className="chip warn">pausiert</span>}
            </header>
            {FEATURE_LABEL.map((f) => (
              <label key={f.k} className="switch sm" title={f.hint}>
                <input type="checkbox" role="switch" checked={c.features[f.k]} disabled={busy} aria-label={`${f.label} für ${c.name}`}
                  onChange={() => void updateCircle(c, { features: { ...c.features, [f.k]: !c.features[f.k] } })} />
                <span className="switch-ui" aria-hidden /><span>{f.label}</span>
              </label>
            ))}
            <label className="small">Sichtbarkeit
              <select value={c.visibility} disabled={busy} aria-label={`Sichtbarkeit von ${c.name}`} onChange={(e) => void updateCircle(c, { visibility: e.target.value as CircleVisibility })}>
                <option value="all" title="sieht alle Kreise, die ebenfalls „alle Kreise“ eingestellt haben">alle Kreise</option>
                <option value="circle">nur eigener Kreis</option>
              </select>
            </label>
            <div className="row-btns">
              <button className="btn sm" disabled={busy} onClick={() => void updateCircle(c, { suspended: !c.suspended }, c.suspended ? `„${c.name}“ fortgesetzt.` : `„${c.name}“ pausiert – kein Zugang, Daten bleiben.`)}>{c.suspended ? "Fortsetzen" : "Pausieren"}</button>
              {c.id !== "standard" && (confirmDel?.id === c.id ? null : <button className="btn sm danger" disabled={busy} onClick={() => setConfirmDel({ id: c.id, text: "" })}>Auflösen …</button>)}
            </div>
            {confirmDel?.id === c.id && (
              <div className="notice bad small">
                Auflösen entfernt <b>alle {c.members} Mitglieder</b> dieses Kreises samt ihrer Daten auf dem Server und alle Einladungen des Kreises. Zum Bestätigen den Namen eintippen:
                <input value={confirmDel.text} onChange={(e) => setConfirmDel({ id: c.id, text: e.target.value })} aria-label={`Name ${c.name} zur Bestätigung`} />
                <div className="row-btns">
                  <button className="btn sm danger" disabled={busy || confirmDel.text !== c.name} onClick={() => void run(async () => { const r = await desktopApi.ownerDeleteCircle(c.id, confirmDel.text); setConfirmDel(null); setMsg({ ok: true, text: `Kreis aufgelöst, ${r.removed} Mitglieder entfernt.` }); })}>Endgültig auflösen</button>
                  <button className="btn sm" onClick={() => setConfirmDel(null)}>Abbrechen</button>
                </div>
              </div>
            )}
          </article>
        ))}
      </div>
      {ov.circles.length < ov.limits.circles && (
        <div className="owner-new-circle">
          <span className="muted small">Neuer Kreis:</span>
          {PRESETS.filter((p) => !ov.circles.some((c) => c.name === p.name)).map((p) => (
            <button key={p.name} className="btn sm" disabled={busy} title={p.hint} onClick={() => void run(() => desktopApi.ownerCreateCircle({ name: p.name, features: p.features, visibility: p.visibility }), `Kreis „${p.name}“ angelegt (${p.hint}).`)}>＋ {p.name}</button>
          ))}
          <input value={newName} maxLength={30} placeholder="eigener Name" onChange={(e) => setNewName(e.target.value)} aria-label="Name für neuen Kreis" />
          <button className="btn sm" disabled={busy || !newName.trim()} onClick={() => void run(async () => {
            await desktopApi.ownerCreateCircle({ name: newName.trim(), features: { feed: true, live: false, details: false, web: false }, visibility: "all" });
            setNewName("");
          }, "Kreis angelegt – Freischaltungen nach Wunsch einstellen.")}>Anlegen</button>
        </div>
      )}

      <h4>Mitglieder <span className="muted small">{ov.members.length}</span></h4>
      <ul className="owner-members">
        {ov.members.map((m) => (
          <li key={m.publicId}>
            <AvatarView avatar={m.avatar} name={m.displayName} size={28} className="sm" />
            <span className="grow"><b>{m.displayName}</b> <span className="muted small">seit {fmtDate(m.joinedAt)} · zuletzt {ago(m.lastSeen)}</span></span>
            {m.isOwner ? <span className="chip">Verwalter</span> : (
              <>
                <select value={m.circleId} disabled={busy} aria-label={`Kreis von ${m.displayName}`}
                  onChange={(e) => void run(() => desktopApi.ownerMoveMember(m.publicId, e.target.value), `${m.displayName} ist jetzt in „${circleName(e.target.value)}“.`)}>
                  {ov.circles.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                {confirmKick === m.publicId
                  ? <span className="confirm">Entfernen (Daten weg)? <button className="btn sm danger" disabled={busy} onClick={() => void run(async () => { await desktopApi.ownerRemoveMember(m.publicId); setConfirmKick(null); }, `${m.displayName} entfernt.`)}>Ja</button><button className="btn sm" onClick={() => setConfirmKick(null)}>Nein</button></span>
                  : <button className="btn sm danger" disabled={busy} aria-label={`${m.displayName} entfernen`} onClick={() => setConfirmKick(m.publicId)}>Entfernen</button>}
              </>
            )}
          </li>
        ))}
      </ul>
      {msg && <div className={`notice ${msg.ok ? "ok" : "bad"}`} role="status">{msg.text}</div>}
    </section>
  );
}

/** Beitrittsanfragen ohne Code: Pruefwort vergleichen, Kreis waehlen, freischalten oder ablehnen; Anfragen an/aus. */
function RequestsSection({ ov, busy, circleOf, setCircle, onApprove, onReject, onToggle }: {
  ov: OwnerOverview; busy: boolean; circleOf: (id: string) => string; setCircle: (id: string, circleId: string) => void;
  onApprove: (q: OwnerJoinRequest, circleId: string) => void; onReject: (q: OwnerJoinRequest) => void; onToggle: (open: boolean) => void;
}) {
  const reqs = ov.requests ?? [];
  const open = ov.requestsOpen !== false;
  const usable = ov.circles.filter((c) => !c.suspended);
  return (
    <div className="owner-requests" aria-label="Beitrittsanfragen">
      <div className="or-head">
        <h4>Beitrittsanfragen {reqs.length > 0 && <span className="chip warn-chip">{reqs.length} neu</span>}</h4>
        <label className="or-toggle"><input type="checkbox" checked={open} disabled={busy} onChange={(e) => onToggle(e.target.checked)} /> Anfragen ohne Code erlauben</label>
      </div>
      {reqs.length === 0
        ? <p className="muted small">{open ? "Keine offenen Anfragen. Wer keinen Code hat, kann in RideApp „Ohne Code anfragen“ – du siehst die Anfrage dann hier." : "Anfragen ohne Code sind aus – beitreten geht nur mit Einladungscode."}</p>
        : (
          <>
            <p className="muted small">Vergleiche das <b>Prüfwort</b> mit dem, das dir die Person nennt – so weißt du, dass die Anfrage wirklich von ihr ist. Freischalten legt keinen Code an; der Zugang entsteht erst, wenn ihre RideApp ihn abholt.</p>
            <ul className="or-list">
              {reqs.map((q) => (
                <li key={q.id} aria-label={`Anfrage von ${q.displayName}`}>
                  <AvatarView avatar={q.avatar} name={q.displayName} size={36} />
                  <div className="or-main">
                    <span className="or-who"><b>{q.displayName}</b><span className="muted small">· {ago(q.createdAt)}</span></span>
                    {q.message && <q className="or-msg">{q.message}</q>}
                    <span className="small">Prüfwort <code className="check-word sm" aria-label={`Prüfwort ${q.check}`}>{q.check}</code></span>
                  </div>
                  <div className="or-actions">
                    <select value={circleOf(q.id)} onChange={(e) => setCircle(q.id, e.target.value)} aria-label={`Kreis für ${q.displayName}`} disabled={busy}>
                      {usable.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    <button className="btn primary sm" disabled={busy} onClick={() => onApprove(q, circleOf(q.id))}>Freischalten</button>
                    <button className="btn sm" disabled={busy} onClick={() => onReject(q)}>Ablehnen</button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
    </div>
  );
}
