import { useEffect, useMemo, useState } from "react";
import { CATEGORY_LABELS, COMPARE_MAX, RIDE_CATEGORIES, compareKey, sameWorkoutRides, type RideCategory, type RideRecord, type UserProfile } from "@rideapp/core";
import { CategoryBadge, Segmented, ZoneMiniBar } from "../components/ui";
import { CATEGORY_COLORS, SERIES_COLORS, fmtDateTime, fmtHours, fmtNum } from "../theme";
import { RideDetail } from "./RideDetail";
import { CompareView } from "./CompareView";
import { DemoDataControls } from "./DemoDataControls";
import { ZwiftImport } from "./ZwiftImport";

type Range = "30" | "90" | "365" | "all";
const RANGES: { id: Range; label: string }[] = [
  { id: "30", label: "30 Tage" }, { id: "90", label: "90 Tage" }, { id: "365", label: "1 Jahr" }, { id: "all", label: "Alle" },
];

interface Props { rides: RideRecord[]; profile: UserProfile; openId: string | null; onOpen: (id: string | null) => void; onRideRoute?: (routeId: string) => void;
  /** Import-Dialog sofort oeffnen (Sprung aus Profil → Verbindungen) */
  startImport?: boolean; onImportStarted?: () => void }

export function DiaryScreen({ rides, profile, openId, onOpen, onRideRoute, startImport, onImportStarted }: Props) {
  const [range, setRange] = useState<Range>("90");
  const [cats, setCats] = useState<Set<RideCategory>>(new Set());
  const [selected, setSelected] = useState<string[]>([]);
  const [comparing, setComparing] = useState(false);
  const [importing, setImporting] = useState(!!startImport);
  useEffect(() => { if (startImport) { setImporting(true); onImportStarted?.(); } }, [startImport, onImportStarted]);

  const filtered = useMemo(() => {
    const since = range === "all" ? 0 : Date.now() - Number(range) * 86_400_000;
    return rides.filter((r) => r.startedAt >= since && (cats.size === 0 || cats.has(r.category)));
  }, [rides, range, cats]);

  const open = openId ? rides.find((r) => r.id === openId) : undefined;
  if (open) return <RideDetail key={open.id} ride={open} rides={rides} profile={profile} onBack={() => onOpen(null)} onRideRoute={onRideRoute} onOpenRide={(id) => { onOpen(id); window.scrollTo?.(0, 0); }}
    onCompare={(ids) => { setSelected(ids); setComparing(true); onOpen(null); window.scrollTo?.(0, 0); }} />;
  if (comparing && selected.length >= 2) {
    const list = selected.map((id) => rides.find((r) => r.id === id)).filter((r): r is RideRecord => !!r);
    return <CompareView rides={list} profile={profile} onBack={() => setComparing(false)} onOpen={onOpen} />;
  }

  const toggleCat = (c: RideCategory) => setCats((s) => { const n = new Set(s); n.has(c) ? n.delete(c) : n.add(c); return n; });
  const toggleSel = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length < COMPARE_MAX ? [...s, id] : s));
  // Nur dasselbe Training laesst sich sinnvoll vergleichen: die erste Auswahl legt es fest
  const first = rides.find((r) => r.id === selected[0]), selKey = first ? compareKey(first) : null;
  const sameCount = first ? sameWorkoutRides(first, rides).length : 0;
  const perWorkout = new Map<string, number>();
  for (const r of rides) { const k = compareKey(r); if (k) perWorkout.set(k, (perWorkout.get(k) ?? 0) + 1); }
  /** Grund, warum eine Fahrt nicht waehlbar ist (null = waehlbar) */
  const blocked = (r: RideRecord): string | null => {
    const k = compareKey(r);
    return !k ? "Freie und importierte Fahrten haben keinen gemeinsamen Ablauf – vergleichen lassen sich nur gleiche Trainings"
      : selKey && k !== selKey ? "Anderes Training – vergleichen lassen sich nur gleiche Trainings"
      : (perWorkout.get(k) ?? 0) < 2 ? "Dieses Training bist du erst einmal gefahren"
      : selected.length >= COMPARE_MAX ? `Höchstens ${COMPARE_MAX} Fahrten` : null;
  };
  const catCounts = rides.reduce<Partial<Record<RideCategory, number>>>((m, r) => ({ ...m, [r.category]: (m[r.category] ?? 0) + 1 }), {});
  const sum = filtered.reduce((a, r) => ({ sec: a.sec + r.summary.durationSec, km: a.km + r.summary.distanceKm, tss: a.tss + r.summary.tss }), { sec: 0, km: 0, tss: 0 });

  return (
    <div className="diary">
      <div className="toolbar">
        <h2>Trainingstagebuch</h2>
        <Segmented label="Zeitraum" value={range} options={RANGES} onChange={setRange} />
        <span className="spacer" />
        <span className="muted">{filtered.length} Fahrten · {fmtHours(sum.sec)} · {fmtNum(sum.km)} km · {fmtNum(sum.tss)} TSS</span>
        <button className="btn sm" onClick={() => setImporting(true)} disabled={importing} title="Bisherige Fahrten aus Zwift (FIT-Dateien) übernehmen">Zwift-Fahrten importieren</button>
      </div>
      {importing && <ZwiftImport profile={profile} onClose={() => setImporting(false)} onImported={() => setRange("all")} onOpen={(id) => { setImporting(false); onOpen(id); }} />}

      <div className="filters" aria-label="Kategorien filtern">
        {RIDE_CATEGORIES.filter((c) => catCounts[c]).map((c) => (
          <button key={c} className={`filter ${cats.has(c) ? "on" : ""}`} style={{ ["--cat" as string]: CATEGORY_COLORS[c] }} onClick={() => toggleCat(c)} aria-pressed={cats.has(c)}>
            <i />{CATEGORY_LABELS[c]} <span className="muted">{catCounts[c]}</span>
          </button>
        ))}
        {cats.size > 0 && <button className="filter" onClick={() => setCats(new Set())}>Filter zurücksetzen</button>}
      </div>

      {selected.length > 0 && (
        <div className="compare-bar panel">
          <span>Vergleich „{first?.name}“: {selected.length} ausgewählt{selected.length < 2 ? ` – wähle eine weitere Fahrt desselben Trainings (${sameCount} vorhanden)` : ""}</span>
          {selected.map((id, i) => {
            const r = rides.find((x) => x.id === id);
            return r ? <span key={id} className="sel-chip"><i style={{ background: SERIES_COLORS[i] }} />{new Date(r.startedAt).toLocaleDateString("de-DE")} {r.name}</span> : null;
          })}
          <span className="spacer" />
          <button className="btn" onClick={() => setSelected([])}>Leeren</button>
          <button className="btn primary" disabled={selected.length < 2} onClick={() => setComparing(true)}>Vergleichen</button>
        </div>
      )}

      {rides.length === 0 ? (
        <section className="panel empty">
          <p>Noch keine Fahrten gespeichert. Fahre eine Runde unter „Fahren“, übernimm deine bisherigen Fahrten mit „Zwift-Fahrten importieren“ oder lade Demo-Daten, um Tagebuch und Auswertung auszuprobieren.</p>
          <DemoDataControls profile={profile} rides={rides} />
        </section>
      ) : (
        <div className="table-wrap panel">
          <table className="rides">
            <thead>
              <tr>
                <th aria-label="Vergleichen" />
                <th>Datum</th><th>Training</th><th>Kategorie</th><th>Zonen</th>
                <th className="num">Dauer</th><th className="num">km</th><th className="num" title="Höhenmeter bergauf · steilste Stelle">↑ Hm</th><th className="num">Ø W</th><th className="num">NP</th>
                <th className="num">IF</th><th className="num">TSS</th><th className="num">Ø HF</th><th className="num">💧</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => {
                const s = r.summary;
                const selIdx = selected.indexOf(r.id), why = selIdx < 0 ? blocked(r) : null;
                return (
                  <tr key={r.id} className={selKey && compareKey(r) === selKey ? "same-wo" : undefined} onClick={() => onOpen(r.id)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onOpen(r.id)}>
                    <td onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" checked={selIdx >= 0} onChange={() => toggleSel(r.id)} aria-label={`${r.name} zum Vergleich`}
                        disabled={!!why} title={why ?? "Mit anderen Fahrten desselben Trainings vergleichen"} style={selIdx >= 0 ? { accentColor: SERIES_COLORS[selIdx] } : undefined} />
                    </td>
                    <td className="nowrap">{fmtDateTime(r.startedAt)}</td>
                    <td>{r.name}{r.source === "demo" && <span className="chip demo">Demo</span>}{r.simulated && <span className="chip demo" title="Mit dem simulierten Trainer gefahren – wird nicht hochgeladen oder geteilt">Simulator</span>}{r.source === "import" && <span className="chip demo" title="Aus Zwift importiert">{r.external?.kind === "zwift" ? "Zwift" : "Import"}</span>}{r.source === "outdoor" && <span className="chip demo" title={r.outdoor?.powerEstimated ? "Leistung geschätzt (kein Leistungsmesser)" : "Leistung gemessen"}>Outdoor{r.outdoor?.powerEstimated ? " · geschätzt" : ""}</span>}{r.route && <div className="muted small">{r.route.name}</div>}</td>
                    <td><CategoryBadge category={r.category} title={r.categoryReason} /></td>
                    <td className="zcell"><ZoneMiniBar seconds={s.powerZoneSec} /></td>
                    <td className="num">{fmtHours(s.durationSec)}</td>
                    <td className="num">{fmtNum(s.distanceKm, 1)}</td>
                    <td className="num">{s.elevation ? <>{Math.round(s.elevation.gainM)}<div className="muted small">max {fmtNum(s.elevation.maxGradePct, 1)} %</div></> : "–"}</td>
                    <td className="num">{Math.round(s.avgPower)}</td>
                    <td className="num">{Math.round(s.np)}</td>
                    <td className="num">{fmtNum(s.intensityFactor, 2)}</td>
                    <td className="num">{Math.round(s.tss)}</td>
                    <td className="num">{s.avgHr ? Math.round(s.avgHr) : "–"}</td>
                    <td className="num">{fmtNum(r.drops)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {filtered.length === 0 && <p className="muted">Keine Fahrten für diesen Filter.</p>}
        </div>
      )}
    </div>
  );
}
