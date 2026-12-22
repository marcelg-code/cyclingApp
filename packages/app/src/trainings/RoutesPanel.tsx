import { memo, useMemo, useState } from "react";
import { SCENERY_LABEL, type Scenery, type VirtualRoute } from "@rideapp/core";
import { fmtNum } from "../theme";

interface Props { routes: { builtIn: VirtualRoute[]; mine: VirtualRoute[] }; routeId: string; onRide: (id: string) => void }

type Len = "all" | "short" | "mid" | "long";
type Terrain = "all" | "flat" | "rolling" | "hilly";
const LEN: Record<Exclude<Len, "all">, [string, (km: number) => boolean]> = {
  short: ["bis 12 km", (km) => km <= 12], mid: ["12–30 km", (km) => km > 12 && km <= 30], long: ["über 30 km", (km) => km > 30],
};
/** Gelaende aus Hoehenmetern je km */
export const terrainOf = (r: Pick<VirtualRoute, "gainM" | "lengthM">): Exclude<Terrain, "all"> => {
  const perKm = r.gainM / Math.max(0.1, r.lengthM / 1000);
  return perKm < 5 ? "flat" : perKm < 15 ? "rolling" : "hilly";
};
const TERRAIN: Record<Exclude<Terrain, "all">, string> = { flat: "Flach", rolling: "Wellig", hilly: "Bergig" };
const WORLD_ICON: Record<Scenery, string> = { lake: "🏞", forest: "🌲", alpine: "🏔", coast: "🌴", desert: "🏜", city: "🌃" };

/** Welten & Strecken: alle Kurse nach Welt, Laenge und Gelaende, mit Hoehenprofil. */
export function RoutesPanel({ routes, routeId, onRide }: Props) {
  const [len, setLen] = useState<Len>("all");
  const [terrain, setTerrain] = useState<Terrain>("all");
  const [world, setWorld] = useState<Scenery | "all">("all");
  const match = (r: VirtualRoute) => (len === "all" || LEN[len][1](r.lengthM / 1000)) && (terrain === "all" || terrainOf(r) === terrain) && (world === "all" || r.scenery === world);
  const list = routes.builtIn.filter(match).sort((a, b) => a.lengthM - b.lengthM);
  const mine = routes.mine.filter(match);
  return (
    <section className="routes-panel" aria-label="Welten und Strecken">
      <div className="toolbar">
        <h2>Welten &amp; Strecken</h2>
        <span className="muted">{routes.builtIn.length} Kurse in {Object.keys(SCENERY_LABEL).length} Welten{routes.mine.length ? ` · ${routes.mine.length} eigene` : ""}</span>
      </div>
      <div className="col-groups">
        <div className="filters" role="group" aria-label="Welt">
          <button className={`filter ${world === "all" ? "on" : ""}`} onClick={() => setWorld("all")}>Alle Welten</button>
          {(Object.keys(SCENERY_LABEL) as Scenery[]).map((s) => <button key={s} className={`filter ${world === s ? "on" : ""}`} onClick={() => setWorld(s)}>{WORLD_ICON[s]} {SCENERY_LABEL[s]}</button>)}
        </div>
        <div className="filters" role="group" aria-label="Länge und Gelände">
          <button className={`filter ${len === "all" ? "on" : ""}`} onClick={() => setLen("all")}>Jede Länge</button>
          {(Object.keys(LEN) as Exclude<Len, "all">[]).map((k) => <button key={k} className={`filter ${len === k ? "on" : ""}`} onClick={() => setLen(k)}>{LEN[k][0]}</button>)}
          <span className="muted small">·</span>
          <button className={`filter ${terrain === "all" ? "on" : ""}`} onClick={() => setTerrain("all")}>Jedes Gelände</button>
          {(Object.keys(TERRAIN) as Exclude<Terrain, "all">[]).map((k) => <button key={k} className={`filter ${terrain === k ? "on" : ""}`} onClick={() => setTerrain(k)}>{TERRAIN[k]}</button>)}
        </div>
      </div>
      <div className="route-grid">
        {list.map((r) => <RouteCard key={r.id} r={r} selected={r.id === routeId} onRide={onRide} />)}
        {mine.map((r) => <RouteCard key={r.id} r={r} selected={r.id === routeId} onRide={onRide} mine />)}
        {list.length + mine.length === 0 && <p className="muted">Keine Strecke für diese Auswahl.</p>}
      </div>
    </section>
  );
}

const RouteCard = memo(function RouteCard({ r, selected, onRide, mine }: { r: VirtualRoute; selected: boolean; onRide: (id: string) => void; mine?: boolean }) {
  return (
    <article className={`route-card world-${r.scenery} ${selected ? "selected" : ""}`}>
      <header>
        <strong>{r.name}</strong>
        <span className="chip">{WORLD_ICON[r.scenery]} {SCENERY_LABEL[r.scenery]}</span>
      </header>
      <ElevationSpark r={r} />
      <div className="wo-meta">
        <span><b>{fmtNum(r.lengthM / 1000, 1)}</b> km</span>
        <span>↑ <b>{Math.round(r.gainM)}</b> Hm</span>
        <span>{TERRAIN[terrainOf(r)]}</span>
        {mine && <span className="chip">eigene</span>}
      </div>
      <p className="small muted">{r.description}</p>
      <button className="btn primary" onClick={() => onRide(r.id)}>{selected ? "Ausgewählt – fahren" : "Fahren"}</button>
    </article>
  );
});

/** Hoehenprofil als kleine Flaeche (hoechstens 120 Punkte). Baut die Strecke beim ersten Anzeigen. */
function ElevationSpark({ r }: { r: VirtualRoute }) {
  const d = useMemo(() => {
    const ele = r.profile.ele;
    const n = ele.length, k = Math.max(1, Math.ceil(n / 120));
    let lo = Infinity, hi = -Infinity;
    for (const e of ele) { if (e < lo) lo = e; if (e > hi) hi = e; }
    const span = Math.max(60, hi - lo); // flache Strecken nicht kuenstlich aufblasen
    const pts: string[] = [];
    for (let i = 0; i < n; i += k) pts.push(`${((i / (n - 1)) * 200).toFixed(1)},${(40 - ((ele[i]! - lo) / span) * 34).toFixed(1)}`);
    pts.push(`200,${(40 - ((ele[n - 1]! - lo) / span) * 34).toFixed(1)}`);
    return `M0,40 L${pts.join(" L")} L200,40 Z`;
  }, [r]);
  return (
    <svg className="elev-spark" viewBox="0 0 200 40" preserveAspectRatio="none" role="img" aria-label={`Höhenprofil ${r.name}`}>
      <path d={d} />
    </svg>
  );
}
