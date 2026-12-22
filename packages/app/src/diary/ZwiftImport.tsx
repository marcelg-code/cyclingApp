import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { MAX_ZWIFT_FILE_BYTES, parseIndoorFit, type IndoorRideFile, type UserProfile } from "@rideapp/core";
import { externalIds, saveImportedRides } from "../db";
import { readBytes } from "../fileBytes";
import { autoBackup } from "../desktop/autoBackup";
import { desktopApi, fromBase64, isDesktop, type DesktopStatus } from "../desktop/api";
import { fmtDur, fmtNum } from "../theme";

export const ZWIFT_KIND = "zwift";
const MAX_FILES = 5000;
/** Zuletzt aus dem Zwift-Ordner uebernommene Datei (mtime) – danach nur noch neuere pruefen */
const FOLDER_SEEN = "rideapp.zwift.folderSeen";
const INTERVALS_SINCE = "rideapp.intervals.since";
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);

type Status = "new" | "known" | "duplicate" | "notZwift" | "error";
interface Row { file: string; status: Status; ride?: IndoorRideFile; error?: string }
const STATUS_TEXT: Record<Status, string> = {
  new: "neu", known: "schon im Tagebuch", duplicate: "doppelt in der Auswahl", notZwift: "nicht von Zwift", error: "nicht lesbar",
};

/**
 * Sammel-Import von Zwift-Fahrten (FIT) – Ordner oder viele Dateien auf einmal, mit Vorschau.
 * Dateien werden nur lokal im Browser gelesen; nichts wird hochgeladen.
 */
export function ZwiftImport({ profile, onClose, onOpen, onImported }: { profile: UserProfile; onClose: () => void; onOpen?: (id: string) => void; onImported?: () => void }) {
  const [phase, setPhase] = useState<"pick" | "reading" | "preview" | "saving" | "done">("pick");
  const [rows, setRows] = useState<Row[]>([]);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [withOther, setWithOther] = useState(false);
  const [result, setResult] = useState<{ added: number; firstId?: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const folderRef = useRef<HTMLInputElement>(null);
  const [loadLabel, setLoadLabel] = useState("Lese Dateien");

  // Automatische Quellen (nur Desktop-App): intervals.icu und Zwift-Ordner auf diesem PC
  const desktop = isDesktop();
  const [st, setSt] = useState<DesktopStatus | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [since, setSince] = useState(() => localStorage.getItem(INTERVALS_SINCE) ?? isoDay(Date.now() - 365 * 86_400_000));
  const [allFiles, setAllFiles] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (desktop) desktopApi.status().then(setSt).catch(() => {}); }, [desktop]);

  /** Dateien ueber den lokalen Dienst laden (3 parallel) und dann wie gewaehlte Dateien auswerten. */
  const loadVia = async (label: string, items: { name: string; load: () => Promise<{ fitBase64: string }> }[], skipped = 0) => {
    if (!items.length) { setErr(skipped ? `Keine neuen Fahrten (${skipped} schon geprüft).` : "Keine Fahrten gefunden."); return; }
    setErr(null); setPhase("reading"); setLoadLabel(label); setProgress({ done: 0, total: items.length });
    const files: File[] = [], failed: string[] = [];
    let done = 0, next = 0;
    const worker = async () => {
      while (next < items.length) {
        const it = items[next++]!;
        try { files.push(new File([fromBase64((await it.load()).fitBase64)], it.name)); } catch (e) { failed.push(`${it.name}: ${(e as Error).message}`); }
        done++; if (done % 3 === 0 || done === items.length) setProgress({ done, total: items.length });
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setLoadLabel("Lese Dateien");
    await read(files);
    if (failed.length) setErr(`${failed.length} Fahrt(en) nicht ladbar – z. B. ${failed[0]}`);
  };

  const fromFolder = async () => {
    setBusy(true); setErr(null);
    source.current = "folder";
    try {
      const { files } = await desktopApi.zwiftFiles();
      const seen = Number(localStorage.getItem(FOLDER_SEEN) ?? 0);
      const pick = allFiles ? files : files.filter((f) => f.mtime > seen);
      newestMtime.current = Math.max(0, ...files.map((f) => f.mtime));
      await loadVia("Lade aus dem Zwift-Ordner", pick.map((f) => ({ name: f.name, load: () => desktopApi.zwiftFile(f.name) })), files.length - pick.length);
    } catch (e) { setErr((e as Error).message); setPhase("pick"); } finally { setBusy(false); }
  };
  const newestMtime = useRef(0);
  const source = useRef<"files" | "folder" | "intervals">("files");

  const fromIntervals = async () => {
    setBusy(true); setErr(null);
    source.current = "intervals";
    try {
      const { activities } = await desktopApi.intervalsActivities(since, isoDay(Date.now() + 86_400_000));
      const ok = activities.filter((a) => a.downloadable);
      const strava = activities.length - ok.length;
      setWithOther(true); // Rouvy, MyWhoosh & Co. sind gewollt
      await loadVia("Lade von intervals.icu", ok.map((a) => ({ name: `${a.name.replace(/[^\w .-]/g, "_").slice(0, 60)}-${a.id}.fit`, load: () => desktopApi.intervalsFit(a.id) })));
      if (strava) setErr(`${strava} Fahrt(en) stammen von Strava – die darf intervals.icu nicht weitergeben. Diese bitte über den Zwift-Ordner oder als Datei importieren.`);
    } catch (e) { setErr((e as Error).message); setPhase("pick"); } finally { setBusy(false); }
  };

  const read = async (list: File[]) => {
    const fits = list.filter((f) => /\.fit$/i.test(f.name));
    if (!fits.length) { setErr(list.length ? "Keine FIT-Dateien gefunden – im Zwift-Ordner „Activities“ liegen Dateien mit der Endung .fit." : null); return; }
    if (fits.length > MAX_FILES) { setErr(`Zu viele Dateien (${fits.length}) – bitte höchstens ${MAX_FILES} auf einmal.`); return; }
    setErr(null); setPhase("reading"); setProgress({ done: 0, total: fits.length });
    const known = await externalIds(ZWIFT_KIND);
    const seen = new Set<string>();
    const out: Row[] = [];
    for (let i = 0; i < fits.length; i++) {
      const f = fits[i]!;
      try {
        if (f.size > MAX_ZWIFT_FILE_BYTES) throw new Error("Datei zu groß");
        const ride = parseIndoorFit(f.name, await readBytes(f));
        const status: Status = known.has(ride.externalId) ? "known" : seen.has(ride.externalId) ? "duplicate" : ride.isZwift ? "new" : "notZwift";
        seen.add(ride.externalId);
        out.push({ file: f.name, status, ride });
      } catch (e) {
        out.push({ file: f.name, status: "error", error: (e as Error).message });
      }
      if (i % 10 === 9 || i === fits.length - 1) { setProgress({ done: i + 1, total: fits.length }); await new Promise((r) => setTimeout(r, 0)); }
    }
    out.sort((a, b) => (b.ride?.startedAt ?? 0) - (a.ride?.startedAt ?? 0));
    setRows(out); setPhase("preview");
  };

  const counts = useMemo(() => rows.reduce<Record<Status, number>>((m, r) => ({ ...m, [r.status]: m[r.status] + 1 }), { new: 0, known: 0, duplicate: 0, notZwift: 0, error: 0 }), [rows]);
  const toImport = rows.filter((r) => r.status === "new" || (withOther && r.status === "notZwift")).map((r) => r.ride!);
  const total = toImport.reduce((a, r) => ({ sec: a.sec + r.durationSec, km: a.km + r.distanceKm }), { sec: 0, km: 0 });

  const save = async () => {
    setPhase("saving"); setProgress({ done: 0, total: toImport.length });
    try {
      const r = await saveImportedRides(toImport, profile, ZWIFT_KIND, (done, t) => setProgress({ done, total: t }));
      setResult({ added: r.added.length, firstId: r.added.sort((a, b) => b.startedAt - a.startedAt)[0]?.id });
      setPhase("done");
      if (r.added.length) onImported?.(); // aeltere Fahrten sichtbar machen (Zeitraum „Alle“)
      // beim naechsten Mal nur Neues holen
      if (source.current === "folder" && newestMtime.current) localStorage.setItem(FOLDER_SEEN, String(newestMtime.current));
      if (source.current === "intervals") localStorage.setItem(INTERVALS_SINCE, isoDay(Date.now() - 2 * 86_400_000));
      void autoBackup(profile); // in der Desktop-App gleich mitsichern
    } catch (e) { setErr((e as Error).message); setPhase("preview"); }
  };

  const onDrop = (e: DragEvent) => { e.preventDefault(); setDrag(false); source.current = "files"; void read([...e.dataTransfer.files]); };

  return (
    <section className="panel zwift-import" aria-label="Zwift-Fahrten importieren">
      <div className="toolbar">
        <h3>Zwift-Fahrten importieren</h3>
        <span className="spacer" />
        <button className="btn sm" onClick={onClose} disabled={phase === "reading" || phase === "saving"}>Schließen</button>
      </div>

      {phase === "pick" && desktop && (
        <div className="auto-sources">
          <div className="auto-src">
            <b>💻 Zwift-Ordner auf diesem PC</b>
            {st?.zwift?.folder ? (
              <>
                <span className="muted small">Gefunden: <code>{st.zwift.folder}</code> – neue Fahrten ohne Export holen.</span>
                <label className="inline-field small"><input type="checkbox" checked={allFiles} onChange={(e) => setAllFiles(e.target.checked)} /> alle Dateien prüfen (nicht nur neue)</label>
                <button className="btn primary" disabled={busy} onClick={() => void fromFolder()}>Neue Fahrten aus dem Zwift-Ordner holen</button>
              </>
            ) : (
              <span className="muted small">Kein Zwift-Ordner gefunden (läuft Zwift auf einem anderen Rechner? Dann über intervals.icu oder die Dateien unten).</span>
            )}
          </div>
          <div className="auto-src">
            <b>🔗 intervals.icu (Zwift, Rouvy, Garmin, Wahoo …)</b>
            {st?.intervals?.connected ? (
              <>
                <span className="muted small">Verbunden{st.intervals.athlete ? ` als ${st.intervals.athlete}` : ""}. Holt nur Indoor-Fahrten; der Schlüssel bleibt verschlüsselt im lokalen Dienst.</span>
                <label className="inline-field small">ab
                  <input type="date" value={since} max={isoDay(Date.now())} onChange={(e) => e.target.value && setSince(e.target.value)} aria-label="intervals.icu: Fahrten ab" />
                </label>
                <div className="row-btns">
                  <button className="btn primary" disabled={busy} onClick={() => void fromIntervals()}>Indoor-Fahrten holen</button>
                  <button className="btn sm" disabled={busy} onClick={() => void desktopApi.intervalsDisconnect().then(setSt)}>Trennen</button>
                </div>
              </>
            ) : (
              <>
                <span className="muted small">Zwift und Rouvy haben keine offene Schnittstelle – intervals.icu sammelt deine Fahrten von dort (kostenlos). Schlüssel: intervals.icu → Einstellungen → Developer Settings → API Key.</span>
                <form className="row-btns" onSubmit={(e) => { e.preventDefault(); setBusy(true); setErr(null); desktopApi.intervalsConnect(apiKey.trim()).then((s) => { setSt(s); setApiKey(""); }).catch((x) => setErr((x as Error).message)).finally(() => setBusy(false)); }}>
                  <input type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="API-Schlüssel" aria-label="intervals.icu API-Schlüssel" />
                  <button className="btn" disabled={busy || apiKey.trim().length < 16}>Verbinden</button>
                </form>
              </>
            )}
          </div>
        </div>
      )}

      {phase === "pick" && (
        <>
          <p className="muted small">
            Zwift speichert jede Fahrt als FIT-Datei auf dem Rechner, auf dem Zwift läuft: <code>Dokumente\Zwift\Activities</code>
            {" "}(bei OneDrive: <code>OneDrive\Dokumente\Zwift\Activities</code>). Einzelne Fahrten gibt es auch auf zwift.com → Aktivitäten → Datei herunterladen.
            Die Dateien werden nur hier im Browser gelesen – nichts wird hochgeladen.
          </p>
          <div className={`drop-zone ${drag ? "over" : ""}`} onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop}>
            <b>FIT-Dateien hierher ziehen</b>
            <span className="muted small">oder</span>
            <div className="row-btns">
              <label className="btn primary file-btn">Ordner „Activities“ wählen
                <input ref={folderRef} type="file" multiple {...{ webkitdirectory: "" }} onChange={(e) => { source.current = "files"; void read([...(e.target.files ?? [])]); e.target.value = ""; }} aria-label="Zwift-Ordner wählen" />
              </label>
              <label className="btn file-btn">Dateien wählen
                <input type="file" multiple accept=".fit" onChange={(e) => { source.current = "files"; void read([...(e.target.files ?? [])]); e.target.value = ""; }} aria-label="Zwift-FIT-Dateien wählen" />
              </label>
            </div>
          </div>
        </>
      )}

      {(phase === "reading" || phase === "saving") && (
        <div className="import-progress" role="status">
          <span>{phase === "reading" ? loadLabel : "Übernehme Fahrten"} … {progress.done} / {progress.total}</span>
          <div className="cd-bar"><i style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} /></div>
        </div>
      )}

      {phase === "preview" && (
        <>
          <div className="import-summary" role="status" aria-label="Import-Vorschau">
            <b>{rows.length} Dateien:</b>
            <span className="chip ok">{counts.new} neu</span>
            {counts.known > 0 && <span className="chip">{counts.known} schon im Tagebuch</span>}
            {counts.duplicate > 0 && <span className="chip">{counts.duplicate} doppelt</span>}
            {counts.notZwift > 0 && <span className="chip">{counts.notZwift} nicht von Zwift</span>}
            {counts.error > 0 && <span className="chip bad">{counts.error} nicht lesbar</span>}
          </div>
          {counts.notZwift > 0 && (
            <label className="inline-field small"><input type="checkbox" checked={withOther} onChange={(e) => setWithOther(e.target.checked)} />
              auch Indoor-Fahrten anderer Apps mit Leistungsdaten übernehmen ({counts.notZwift})</label>
          )}
          <div className="table-wrap">
            <table className="mini import-table">
              <thead><tr><th>Datum</th><th>Fahrt</th><th>Dauer</th><th>km</th><th>Ø W</th><th>Status</th></tr></thead>
              <tbody>
                {rows.slice(0, 300).map((r, i) => (
                  <tr key={`${r.file}-${i}`} className={r.status === "new" || (withOther && r.status === "notZwift") ? "" : "muted"}>
                    <td>{r.ride ? new Date(r.ride.startedAt).toLocaleDateString("de-DE") : "–"}</td>
                    <td>{r.ride?.name ?? r.file}</td>
                    <td>{r.ride ? fmtDur(r.ride.durationSec) : ""}</td>
                    <td>{r.ride ? fmtNum(r.ride.distanceKm, 1) : ""}</td>
                    <td>{r.ride?.avgPower ?? ""}</td>
                    <td title={r.error}>{r.status === "error" ? `${STATUS_TEXT.error}: ${r.error}` : STATUS_TEXT[r.status]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > 300 && <p className="muted small">… und {rows.length - 300} weitere</p>}
          </div>
          <div className="row-btns">
            <button className="btn primary" disabled={toImport.length === 0} onClick={() => void save()}>
              {toImport.length === 0 ? "Nichts Neues zu übernehmen" : `${toImport.length} Fahrt${toImport.length === 1 ? "" : "en"} übernehmen (${fmtDur(total.sec)} · ${fmtNum(total.km)} km)`}
            </button>
            <button className="btn" onClick={() => { setRows([]); setPhase("pick"); }}>Andere Dateien wählen</button>
          </div>
          <p className="muted small">TSS und Zonen werden mit der FTP berechnet, die laut deinem Profil am Tag der Fahrt galt. Nicht zu Strava hochgeladen – dort liegen Zwift-Fahrten meist schon.</p>
        </>
      )}

      {phase === "done" && result && (
        <div className="notice ok" role="status">
          {result.added} Fahrt{result.added === 1 ? "" : "en"} aus Zwift im Tagebuch – mit Kategorie, TSS, Bestwerten und in Fitness &amp; Form.
          <div className="row-btns">
            {result.firstId && onOpen && <button className="btn sm" onClick={() => onOpen(result.firstId!)}>Neueste ansehen</button>}
            <button className="btn sm primary" onClick={onClose}>Fertig</button>
          </div>
        </div>
      )}
      {err && <div className="notice bad">{err}</div>}
    </section>
  );
}
