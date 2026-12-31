import { useEffect, useRef, useState } from "react";
import { desktopApi } from "./api";
import { MOVED_KEY, exportAll, importAll } from "./move";

type Phase = "work" | "wait" | "done" | "error";
export const STAY_KEY = "rideapp.stayHere";

/** Umzug ins eigene Profil: „out“ = altes Fenster uebergibt, „in“ = neues Fenster uebernimmt. */
export function MoveScreen({ kind, leave = () => window.location.replace("/") }: { kind: "out" | "in"; leave?: () => void }) {
  const [phase, setPhase] = useState<Phase>("work");
  const [share, setShare] = useState(0);
  const [rides, setRides] = useState(0);
  const [error, setError] = useState("");
  const [run, setRun] = useState(0);
  const started = useRef(-1);

  useEffect(() => {
    if (started.current === run) return;
    started.current = run;
    setPhase("work"); setShare(0);
    void (async () => {
      try {
        if (kind === "out") {
          setRides((await exportAll(setShare)).rides ?? 0);
          setPhase("wait");
        } else {
          const info = await desktopApi.moveInfo();
          if (info.state === "done") return leave(); // Seite neu geladen
          setRides((await importAll(info, setShare)).rides ?? 0);
          setPhase("done");
        }
      } catch (e) { setError(e instanceof Error ? e.message : String(e)); setPhase("error"); }
    })();
  }, [kind, run, leave]);

  // altes Fenster: warten, bis das neue alles uebernommen und nachgezaehlt hat
  useEffect(() => {
    if (kind !== "out" || phase !== "wait") return;
    const iv = setInterval(() => {
      void desktopApi.moveInfo().then((i) => { if (i.state === "done") { localStorage.setItem(MOVED_KEY, "1"); setPhase("done"); } }).catch(() => {});
    }, 1000);
    return () => clearInterval(iv);
  }, [kind, phase]);

  const pct = Math.round(share * 100);
  return (
    <main className="move-screen">
      <section className="panel" role="status" aria-live="polite">
        <h1>RideApp zieht um</h1>
        {phase === "work" && (
          <>
            <p>{kind === "out" ? "Deine Fahrten und Einstellungen werden übergeben …" : "Deine Fahrten und Einstellungen werden übernommen …"}</p>
            <progress value={pct} max={100} aria-label="Fortschritt" /> <span>{pct} %</span>
            <p className="muted small">RideApp bekommt ein eigenes Browser-Profil. Nur so findet es Trainer, Uhr und Controller von selbst wieder, auch wenn Edge schon offen ist. Alles bleibt auf diesem PC.</p>
          </>
        )}
        {phase === "wait" && <><p>Übergeben. Das neue RideApp-Fenster übernimmt jetzt {rides} Fahrten – bitte dieses Fenster noch offen lassen.</p>
          <button className="btn" onClick={() => setRun(run + 1)}>Kein neues Fenster? Noch einmal versuchen</button></>}
        {phase === "done" && kind === "out" && <p><b>Fertig.</b> Du kannst dieses Fenster schließen. Starte RideApp wie gewohnt.</p>}
        {phase === "done" && kind === "in" && (
          <>
            <p><b>Fertig – alle {rides} Fahrten sind da</b>, nachgezählt und mit deinen Einstellungen.</p>
            <p>Ein letzter Schritt: Verbinde Trainer, Uhr und Controller <b>einmal neu</b> über das Verbindungs-Symbol oben rechts. Danach verbinden sie sich von selbst.</p>
            <button className="btn primary" onClick={leave}>Los geht’s</button>
          </>
        )}
        {phase === "error" && (
          <>
            <p role="alert"><b>Der Umzug hat nicht geklappt:</b> {error}</p>
            <p>Deine bisherigen Daten sind unverändert.</p>
            <div className="row-btns">
              <button className="btn primary" onClick={() => setRun(run + 1)}>Noch einmal versuchen</button>
              {kind === "out" && <button className="btn" onClick={leave}>Später – wie bisher weiter</button>}
            </div>
          </>
        )}
      </section>
    </main>
  );
}

/** Altes Profil nach dem Umzug: hier nicht mehr weiterfahren, sonst laufen die Daten auseinander. */
export function MovedNotice() {
  const [msg, setMsg] = useState("");
  return (
    <main className="move-screen">
      <section className="panel">
        <h1>RideApp ist umgezogen</h1>
        <p>Deine Fahrten liegen jetzt im eigenen RideApp-Fenster. Hier siehst du nur noch den alten Stand.</p>
        <div className="row-btns">
          <button className="btn primary" onClick={() => { desktopApi.windowOpen().then(() => setMsg("RideApp öffnet sich in einem eigenen Fenster.")).catch((e: Error) => setMsg(e.message)); }}>RideApp öffnen</button>
          <button className="btn" onClick={() => { sessionStorage.setItem(STAY_KEY, "1"); window.location.replace("/"); }}>Alten Stand ansehen</button>
        </div>
        {msg && <p role="status">{msg}</p>}
      </section>
    </main>
  );
}
