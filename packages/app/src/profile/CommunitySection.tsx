import { Suspense, useEffect, useState } from "react";
import { roundGoal, type UserProfile } from "@rideapp/core";
import { desktopApi, isDesktop, type CommunityMe, type CommunityPrefs, type CommunityStatus } from "../desktop/api";
import { forgetStatsUpload, syncCommunity } from "../community/sync";
import { WebAccess } from "./WebAccess";
import { lazyScreen } from "../lazyScreen";

// Verwaltung nur fuer den Verwalter laden (nicht im Bundle der anderen)
const OwnerPanel = lazyScreen(() => import("./OwnerPanel").then((m) => m.OwnerPanel));
/** Schalter, die eine Freischaltung des Kreises brauchen */
const NEEDS: Partial<Record<keyof CommunityPrefs, "live" | "details">> = { shareLive: "live", liveWatts: "live" };

const SWITCHES: { k: keyof CommunityPrefs; label: string; hint: string }[] = [
  { k: "shareRides", label: "Fahrten in der Community teilen", hint: "Zusammenfassung: Datum, Name, Kategorie, Dauer, km, Hm, Ø W, NP, TSS, Tropfen – keine Rohdaten, keine GPS-Spur. Automatisch für neue Fahrten (bis 14 Tage zurück), ältere einzeln im Tagebuch." },
  { k: "shareAchievements", label: "Erfolge teilen", hint: "Neue Bestwerte, Level-Aufstieg, Wochenziel, Meilensteine – nur frische (max. 7 Tage alt)." },
  { k: "shareHr", label: "Herzfrequenz mitteilen", hint: "Ø HF, bei Fahrt-Details auch Max-HF und Zeit je HF-Zone: Gesundheitswerte – nur auf Wunsch." },
  { k: "shareWkg", label: "W/kg mitteilen", hint: "Zusammen mit Watt lässt sich daraus dein Gewicht berechnen." },
  { k: "shareImported", label: "Importierte Fahrten (z. B. Zwift) teilen", hint: "Sonst nur Fahrten mit RideApp und Outdoor-Fahrten." },
  { k: "shareDetails", label: "Fahrt-Details und Statistik am Handy", hint: "Für die Web-Ansicht: deine Statistik (Level, Fahrzeit, km, Höhenmeter und Spaß-Einheiten je Tag, indoor/outdoor – nur für dich), die nächsten Einheiten deines Trainingsplans (nur für dich) und je Fahrt Kennzahlen, Zeit je Leistungszone und Bestleistung je Intervall (5 s bis 90 min, bei längeren Fahrten in 30-Minuten-Schritten weiter) im Vergleich zu den 90 Tagen davor – alle Fahrten der letzten 12 Monate, nur für dich. Bei geteilten Fahrten sehen auch Verbundene (gegenseitig gefolgt) die Details; aus NP und IF lässt sich deine FTP ableiten. Kein Gewicht, kein GPS; Verläufe nur mit dem Schalter darunter; HF nur mit „Herzfrequenz mitteilen“ oder „Herzfrequenz-Verlauf mit hochladen“. Ausschalten löscht die Details auf dem Server." },
  { k: "shareCurves", label: "Verläufe am Handy (Leistung, Trittfrequenz, Tempo)", hint: "Zusätzlich je Fahrt der Verlauf Sekunde für Sekunde (Leistung, Trittfrequenz, Tempo, Höhe) – fürs Diagramm und den FIT-Download am Handy. Nur für dich, außer du gibst ihn unten für Verbundene frei. Kein GPS. Ausschalten löscht alle Verläufe auf dem Server." },
  { k: "shareCurvesHr", label: "Herzfrequenz-Verlauf mit hochladen", hint: "Gesundheitswerte nur auf Wunsch: HF-Verlauf, Ø/Max-HF und Zeit je HF-Zone (je Fahrt und Woche), nur für dich. Für Verbundene zusätzlich nur mit „Herzfrequenz mitteilen“." },
  { k: "curvesConnected", label: "Verbundene dürfen Verläufe sehen", hint: "Nur bei Fahrten, die du teilst, und nur für Mitglieder, mit denen du gegenseitig verbunden bist. Den FIT-Download gibt es nur für eigene Fahrten." },
  { k: "shareLive", label: "Gemeinsam fahren: live mit Verbundenen teilen", hint: "Während der Fahrt alle 15 s: km, Tempo, Fahrzeit und Name des Trainings/der Strecke – nur für Mitglieder, denen du folgst und die dir folgen. Nichts wird gespeichert, keine HF; Simulator-Fahrten nie. Dafür siehst du, wer von ihnen gerade fährt." },
  { k: "liveWatts", label: "Leistung live zeigen", hint: "Zusätzlich deine aktuelle Leistung (auf 5 W gerundet)." },
];

/** Schalter, die erst mit einem anderen Sinn ergeben */
const DEPENDS: Partial<Record<keyof CommunityPrefs, keyof CommunityPrefs>> = { shareHr: "shareRides", shareWkg: "shareRides", liveWatts: "shareLive", shareCurves: "shareDetails", shareCurvesHr: "shareCurves", curvesConnected: "shareCurves" };

/** Einstellungen → Community: ID (nur fuer dich), was geteilt wird, Wiederherstellung, Austritt. */
export function CommunitySection({ profile, onChange, onOpenCommunity }: { profile: UserProfile; onChange: (p: UserProfile) => void; onOpenCommunity?: () => void }) {
  const desktop = isDesktop();
  const [st, setSt] = useState<CommunityStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [leave, setLeave] = useState(0);
  useEffect(() => { if (desktop) void desktopApi.communityStatus().then(setSt).catch((e) => setMsg({ ok: false, text: (e as Error).message })); }, [desktop]);
  // Eigene Freischaltungen (vom Server, nach Kreis) – ohne Kreisnamen
  const [me, setMe] = useState<CommunityMe | null>(null);
  useEffect(() => { if (st?.joined) void desktopApi.communityMe().then(setMe).catch(() => setMe(null)); }, [st?.joined, st?.owner]);
  const [claim, setClaim] = useState("");
  const f = me?.features;
  // Community-ID im Profil merken (nur lokal sichtbar)
  useEffect(() => { if (st?.communityId && st.communityId !== profile.communityId) onChange({ ...profile, communityId: st.communityId }); }, [st?.communityId]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (fn: () => Promise<void>) => { setBusy(true); setMsg(null); try { await fn(); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(false); } };

  return (
    <section className="panel form community-settings">
      <h3>Community</h3>
      {!desktop && <p className="muted small">Nur in der Desktop-App verfügbar.</p>}
      {desktop && st && !st.joined && (
        <p className="muted small">Noch kein Mitglied. Beitreten unter <button className="link-btn" onClick={onOpenCommunity}>Community</button> (mit Einladungscode oder per Anfrage an den Verwalter).
          {profile.communityId && <> Früher genutzte Community-ID: <code>{profile.communityId}</code> – mit dem Wiederherstellungscode fortsetzbar.</>}</p>
      )}
      {desktop && st?.joined && (
        <>
          <div className="community-id">
            <span>Deine Community-ID</span>
            <code aria-label="Community-ID">{st.communityId}</code>
            <small className="muted">Bleibt für immer gleich und ist nur für dich sichtbar – andere sehen nur deinen Namen „{profile.name}“ und Avatar. Server: {st.url}</small>
          </div>
          {me && me.active === false && <div className="notice warn small" role="status">Dein Community-Zugang ist gerade pausiert. Deine Daten bleiben erhalten.</div>}
          {f && me?.role !== "owner" && !(f.feed && f.live && f.details && f.web) && (
            <p className="muted small">Für dich freigeschaltet: {[f.feed && "Community", f.live && "Gemeinsam fahren", f.details && "Fahrt-Details mit Verbundenen", f.web && "Handy-Ansicht"].filter(Boolean).join(", ") || "nichts"} – den Rest gibt der Verwalter frei.</p>
          )}
          {SWITCHES.map((s) => (
            <label key={s.k} className="switch">
              <input type="checkbox" role="switch" checked={!!st.settings[s.k]} disabled={busy || (DEPENDS[s.k] !== undefined && !st.settings[DEPENDS[s.k]!]) || (NEEDS[s.k] !== undefined && f !== undefined && !f[NEEDS[s.k]!])}
                onChange={() => void run(async () => { const n = await desktopApi.communitySettings({ [s.k]: !st.settings[s.k] }); if (s.k === "shareDetails") forgetStatsUpload(); setSt(n); void syncCommunity(profile); })} />
              <span className="switch-ui" aria-hidden />
              <span><span>{s.label}</span><span className="muted small block">{s.hint}</span></span>
            </label>
          ))}
          {f && !f.web ? <p className="muted small">Handy-Ansicht: für dich nicht freigeschaltet.</p> : <WebAccess serverUrl={st.url} />}
          {st.owner && me?.role === "owner" && <Suspense fallback={<p className="muted">Lade Verwaltung…</p>}><OwnerPanel serverUrl={st.url} /></Suspense>}
          {st.owner && me && me.role !== "owner" && (
            <div className="notice warn small">Die Verwaltung liegt inzwischen bei jemand anderem – dein Verwalter-Schlüssel auf diesem PC gilt nicht mehr.
              <button className="btn sm" disabled={busy} onClick={() => void run(async () => setSt(await desktopApi.ownerForget()))}>Schlüssel entfernen</button></div>
          )}
          {!st.owner && (
            <details className="owner-claim">
              <summary className="muted small">Verwaltung übernehmen (nur Betreiber des Servers)</summary>
              <p className="muted small">Wer den Community-Server betreibt, erzeugt dort einmalig einen Verwalter-Code (<code>owner-code</code>, 15 Minuten gültig). Danach erstellst du Einladungen und Kreise direkt hier – ohne Zugriff auf den Server.</p>
              <div className="row-btns">
                <input value={claim} onChange={(e) => setClaim(e.target.value.toUpperCase())} placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX" maxLength={29} aria-label="Verwalter-Code" autoComplete="off" spellCheck={false} />
                <button className="btn sm" disabled={busy || !/^[0-9A-Z]{5}(-[0-9A-Z]{5}){4}$/.test(claim.trim())} onClick={() => void run(async () => {
                  const n = await desktopApi.ownerClaim(claim.trim()); setClaim(""); setSt(n);
                  setMsg({ ok: true, text: "Du bist jetzt Verwalter dieser Community." });
                })}>Übernehmen</button>
              </div>
            </details>
          )}
          <div className="row-btns">
            <button className="btn sm" disabled={busy} onClick={() => void run(async () => { setCode((await desktopApi.communityNewRecovery()).recoveryCode); })}>Neuen Wiederherstellungscode erzeugen</button>
            {leave === 0 && <button className="btn sm danger" disabled={busy} onClick={() => setLeave(1)}>Community verlassen</button>}
          </div>
          {code && <div className="notice warn small">Neuer Wiederherstellungscode (der alte gilt nicht mehr): <code className="big-id">{code}</code> – aufschreiben; damit nutzt du deine ID auf einem neuen Rechner.</div>}
          {leave === 1 && (
            <div className="notice bad small">Austreten löscht <b>alle</b> deine geteilten Fahrten, Erfolge und Follower auf dem Server. Deine Fahrten hier bleiben erhalten.
              <div className="row-btns">
                <button className="btn sm danger" disabled={busy} onClick={() => void run(async () => {
                  const r = await desktopApi.communityLeave();
                  setSt(r); setLeave(0);
                  setMsg({ ok: true, text: r.deleted ? "Ausgetreten – deine Daten wurden auf dem Server gelöscht." : "Lokal getrennt. Der Server war nicht erreichbar – bitte später erneut beitreten und austreten, um dort zu löschen." });
                })}>Ja, austreten und Daten löschen</button>
                <button className="btn sm" onClick={() => setLeave(0)}>Abbrechen</button>
              </div>
            </div>
          )}
        </>
      )}
      {msg && <div className={`notice ${msg.ok ? "ok" : "bad"}`} role="status">{msg.text}</div>}
    </section>
  );
}

/** Wochenziel (fuer den Erfolg „Wochenziel erreicht“ und die Anzeige im Track Record). */
export function WeeklyGoalSection({ profile, onChange }: { profile: UserProfile; onChange: (p: UserProfile) => void }) {
  const g = profile.weeklyGoal;
  return (
    <section className="panel form">
      <h3>Wochenziel</h3>
      <div className="row2">
        <label>Messgröße
          <select value={g?.metric ?? "off"} onChange={(e) => {
            const m = e.target.value;
            onChange({ ...profile, weeklyGoal: m === "off" ? undefined : { metric: m as "hours" | "km" | "tss", value: g?.metric === m ? g.value : m === "hours" ? 5 : m === "km" ? 150 : 350 } });
          }} aria-label="Wochenziel Messgröße">
            <option value="off">Kein Wochenziel</option><option value="hours">Stunden</option><option value="km">Kilometer</option><option value="tss">TSS</option>
          </select>
        </label>
        {g && <label>Ziel pro Woche ({g.metric === "hours" ? "Stunden" : g.metric === "km" ? "km" : "TSS"})<input type="number" min={0.1} step={0.1} max={g.metric === "hours" ? 40 : 2000} value={g.value} aria-label="Wochenziel Wert"
          onChange={(e) => { const v = roundGoal(Number(e.target.value.replace(",", "."))); if (v > 0) onChange({ ...profile, weeklyGoal: { ...g, value: v } }); }} /></label>}
      </div>
      {profile.plan && <p className="small">🗓️ Solange dein Trainingsplan läuft, gibt er das Wochenziel vor – auch in Entlastungswochen. Dein eigenes Ziel gilt danach wieder.</p>}
      <p className="muted small">Woche = Montag bis Sonntag. Erreichst du das Ziel, gibt es den Erfolg „Wochenziel erreicht“ (optional in der Community).</p>
    </section>
  );
}
