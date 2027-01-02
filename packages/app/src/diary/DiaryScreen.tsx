import { useEffect, useMemo, useState } from "react";
import { CATEGORY_LABELS, RIDE_CATEGORIES, type RideCategory, type RideRecord, type UserProfile } from "@rideapp/core";
import { CategoryBadge, Segmented, ZoneMiniBar } from "../components/ui";
import { CATEGORY_COLORS, fmtDateTime, fmtHours, fmtNum } from "../theme";
import { RideDetail } from "./RideDetail";
import { CompareView, type Slots } from "./CompareView";
import { useMatchCounts } from "./compareData";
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
  // Vergleich: Ausgangsfahrt und Auswahl bleiben erhalten, waehrend man zwischendurch eine der Fahrten oeffnet
  const [compare, setCompare] = useState<{ baseId: string; slots: Slots | null } | null>(null);
  const startCompare = (baseId: string) => { setCompare({ baseId, slots: null }); onOpen(null); window.scrollTo?.(0, 0); };
  const matches = useMatchCounts(rides);
  const [importing, setImporting] = useState(!!startImport);
  useEffect(() => { if (startImport) { setImporting(true); onImportStarted?.(); } }, [startImport, onImportStarted]);

  const filtered = useMemo(() => {
    const since = range === "all" ? 0 : Date.now() - Number(range) * 86_400_000;
    return rides.filter((r) => r.startedAt >= since && (cats.size === 0 || cats.has(r.category)));
  }, [rides, range, cats]);

  const open = openId ? rides.find((r) => r.id === openId) : undefined;
  if (open) return <RideDetail key={open.id} ride={open} rides={rides} profile={profile} onBack={() => onOpen(null)} onRideRoute={onRideRoute} onOpenRide={(id) => { onOpen(id); window.scrollTo?.(0, 0); }}
    onCompare={startCompare} />;
  const base = compare && rides.find((r) => r.id === compare.baseId);
  if (compare && base) return <CompareView key={base.id} base={base} rides={rides} slots={compare.slots} onSlots={(slots) => setCompare({ baseId: base.id, slots })} onBack={() => setCompare(null)} onOpen={onOpen} />;

  const toggleCat = (c: RideCategory) => setCats((s) => { const n = new Set(s); n.has(c) ? n.delete(c) : n.add(c); return n; });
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
                <th title="Fahrten mit gleichem Intensitätsverlauf vergleichen">Vergleich</th>
                <th>Datum</th><th>Training</th><th>Kategorie</th><th>Zonen</th>
                <th className="num">Dauer</th><th className="num">km</th><th className="num" title="Höhenmeter bergauf · steilste Stelle">↑ Hm</th><th className="num">Ø W</th><th className="num">NP</th>
                <th className="num">IF</th><th className="num">TSS</th><th className="num">Ø HF</th><th className="num">💧</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => {
                const s = r.summary;
                const m = matches?.get(r.id);
                return (
                  <tr key={r.id} onClick={() => onOpen(r.id)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onOpen(r.id)}>
                    <td onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                      <button className={`cmp-btn ${m?.same ? "has" : m && !m.similar ? "none" : ""}`} onClick={() => startCompare(r.id)}
                        aria-label={`${r.name} vom ${fmtDateTime(r.startedAt)} vergleichen${m?.same ? `: ${m.same} weitere mit gleichem Verlauf` : ""}`}
                        title={!m ? "Mit Fahrten vergleichen, die denselben Intensitätsverlauf haben" : m.same ? `${m.same} weitere ${m.same === 1 ? "Fahrt" : "Fahrten"} mit gleichem Intensitätsverlauf – alle vergleichen` : m.similar ? `Keine gleiche, aber ${m.similar} ähnliche ${m.similar === 1 ? "Fahrt" : "Fahrten"}` : "Noch keine zweite Fahrt mit diesem Verlauf"}>
                        ⇄{m?.same ? ` ${m.same + 1}` : m?.similar ? " ≈" : ""}</button>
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
