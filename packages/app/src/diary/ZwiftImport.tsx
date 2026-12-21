import { useMemo, useRef, useState, type DragEvent } from "react";
import { MAX_ZWIFT_FILE_BYTES, parseIndoorFit, type IndoorRideFile, type UserProfile } from "@rideapp/core";
import { externalIds, saveImportedRides } from "../db";
import { readBytes } from "../fileBytes";
import { autoBackup } from "../desktop/autoBackup";
import { fmtDur, fmtNum } from "../theme";

export const ZWIFT_KIND = "zwift";
const MAX_FILES = 5000;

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
      void autoBackup(profile); // in der Desktop-App gleich mitsichern
    } catch (e) { setErr((e as Error).message); setPhase("preview"); }
  };

  const onDrop = (e: DragEvent) => { e.preventDefault(); setDrag(false); void read([...e.dataTransfer.files]); };

  return (
    <section className="panel zwift-import" aria-label="Zwift-Fahrten importieren">
      <div className="toolbar">
        <h3>Zwift-Fahrten importieren</h3>
        <span className="spacer" />
        <button className="btn sm" onClick={onClose} disabled={phase === "reading" || phase === "saving"}>Schließen</button>
      </div>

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
                <input ref={folderRef} type="file" multiple {...{ webkitdirectory: "" }} onChange={(e) => { void read([...(e.target.files ?? [])]); e.target.value = ""; }} aria-label="Zwift-Ordner wählen" />
              </label>
              <label className="btn file-btn">Dateien wählen
                <input type="file" multiple accept=".fit" onChange={(e) => { void read([...(e.target.files ?? [])]); e.target.value = ""; }} aria-label="Zwift-FIT-Dateien wählen" />
              </label>
            </div>
          </div>
        </>
      )}

      {(phase === "reading" || phase === "saving") && (
        <div className="import-progress" role="status">
          <span>{phase === "reading" ? "Lese Dateien" : "Übernehme Fahrten"} … {progress.done} / {progress.total}</span>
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
