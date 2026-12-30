import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildSurroundings, courseFromLegs, demoOsmFeatures, haversine, makeUserRoute, placeSurroundings, virtualFromUserRoute,
  type UserRoute,
} from "@rideapp/core";
import { db, deleteRoute } from "../db";
import { loadSurroundings, saveSurroundings } from "../outdoor/surroundings";
import { SurroundingsLine } from "../outdoor/MyRoutes";
import { LandmarkNotice, MiniMap, whereText } from "../RideScreen";

/** Echte Umgebung: laden ueber den lokalen Dienst (gemockt), speichern, anzeigen; erfundene Ortschaft statt echter Orte. */
const pts = courseFromLegs([{ len: 1200, grade: 0, turn: 0 }, { len: 1300, grade: 0.01, turn: 30 }], { lat: 47.9, lon: 8.0, ele: 300, heading: 90 });
const route = (): UserRoute => makeUserRoute({ id: "env", name: "Dorfrunde", origin: "file", points: pts });

function desktop(calls: { line: [number, number][] }[]) {
  const meta = document.createElement("meta");
  meta.name = "rideapp-session"; meta.content = "test-token";
  document.head.appendChild(meta);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
    if (url === "/api/outdoor/surroundings") {
      calls.push(JSON.parse(String(init?.body)));
      return json({ features: demoOsmFeatures(route().track) });
    }
    return json({}, 404);
  });
}

beforeEach(async () => {
  await Promise.all([db.routes.clear(), db.surroundings.clear()]);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); document.querySelector('meta[name="rideapp-session"]')?.remove(); });

describe("Echte Umgebung eigener Strecken", () => {
  it("laedt ueber den Dienst ohne Start/Ziel, speichert lokal und zeigt die Zusammenfassung", async () => {
    const calls: { line: [number, number][] }[] = [];
    desktop(calls);
    const r = route();
    await db.routes.put(r);
    await loadSurroundings(r);
    expect(calls).toHaveLength(1);
    const [lat0, lon0] = calls[0]!.line[0]!;
    expect(haversine(pts[0]!.lat, pts[0]!.lon, lat0, lon0)).toBeGreaterThan(450); // Start bleibt privat
    const saved = await db.surroundings.get("env");
    expect(saved?.items.some((i) => i.name === "St. Martin")).toBe(true);
    const rec = (await db.routes.get("env"))!;
    expect(rec.surroundings?.highlights).toContain("St. Martin");
    render(<SurroundingsLine r={rec} />);
    const line = screen.getByText(/Echte Umgebung/).parentElement!;
    expect(line.textContent).toMatch(/Gebäude/);
    expect(line.textContent).toMatch(/unterwegs:.*St\. Martin/);
    expect(rec.surroundings?.towns).toContain("Lindenau");
    expect(line.textContent).toMatch(/Orte: .*Lindenau/);
    expect(screen.getByRole("button", { name: "Aktualisieren" })).toBeTruthy();
  });

  it("ohne Desktop-Dienst und ohne Daten: keine Zeile; nachgebildete Strecke: kein Abruf", async () => {
    const { container } = render(<SurroundingsLine r={route()} />);
    expect(container.textContent).toBe("");
    await expect(loadSurroundings({ ...route(), id: "syn", synthetic: true })).rejects.toThrow(/keine GPS-Spur/);
  });

  it("Fehler des Dienstes wird angezeigt", async () => {
    const meta = document.createElement("meta");
    meta.name = "rideapp-session"; meta.content = "test-token";
    document.head.appendChild(meta);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ error: "Overpass nicht erreichbar" }), { status: 502, headers: { "Content-Type": "application/json" } }));
    const r = route();
    await db.routes.put(r);
    render(<SurroundingsLine r={r} />);
    await expect(loadSurroundings(r)).rejects.toThrow();
    await waitFor(() => expect(screen.getByText(/Echte Umgebung/).parentElement!.textContent).toMatch(/Overpass nicht erreichbar/));
  });

  it("alte Daten ohne Orte: Knopf „Ortsschilder laden“", () => {
    const r = route();
    const info = { at: 1, buildings: 3, landmarks: 1, trees: 0, bridges: 0, cover: [], highlights: [] };
    const meta = document.createElement("meta");
    meta.name = "rideapp-session"; meta.content = "test-token";
    document.head.appendChild(meta);
    render(<SurroundingsLine r={{ ...r, surroundings: info }} />);
    expect(screen.getByRole("button", { name: "Ortsschilder laden" })).toBeTruthy();
  });

  it("speichert nur zur passenden Spur; Loeschen der Strecke loescht die Umgebung", async () => {
    const r = route();
    const s = buildSurroundings(r.id, r.track, demoOsmFeatures(r.track));
    expect(await saveSurroundings(r, s)).toBe(false); // Strecke gibt es nicht (mehr)
    await db.routes.put({ ...r, track: r.track.slice(0, -1) });
    expect(await saveSurroundings(r, s)).toBe(false); // Spur geaendert
    await db.routes.put(r);
    expect(await saveSurroundings(r, s)).toBe(true);
    await deleteRoute(r.id);
    expect(await db.surroundings.get(r.id)).toBeUndefined();
  });

  it("Fahrbild: Hinweis auf das naechste Wahrzeichen, Wahrzeichen in der Minikarte", () => {
    const r = route();
    const v = virtualFromUserRoute(r);
    const placed = placeSurroundings(v, buildSurroundings(r.id, r.track, demoOsmFeatures(r.track)));
    const church = placed.highlights.find((i) => i.name === "St. Martin")!;
    const { rerender } = render(<LandmarkNotice surroundings={placed} distM={church.x0 - 120} />);
    expect(screen.getByRole("status").textContent).toMatch(/St\. Martin · rechts in \d+ m/);
    rerender(<LandmarkNotice surroundings={null} distM={0} />);
    expect(screen.queryByRole("status")).toBeNull();
    cleanup();
    const { container } = render(<MiniMap route={v} distM={0} gateAt={null} gateColor="#fff" landmarks={placed.highlights} />);
    const marks = [...container.querySelectorAll(".mm-lm")];
    expect(marks.length).toBeGreaterThan(0);
    expect(marks.length).toBeLessThanOrEqual(24);
    expect(marks.map((m) => m.querySelector("title")?.textContent)).toContain("St. Martin");
    // wo bin ich: im Ort bzw. naechster Ort voraus
    const t = placed.towns;
    expect(t.length).toBeGreaterThan(0);
    const first = t[0]!;
    expect(whereText(placed, (first.x0 + first.x1) / 2)).toBe(`📍\u00a0${first.name}`);
    expect(whereText(placed, first.x1 + 50)).toMatch(/^→\u00a0\S+ /);
    expect(whereText(null, 0)).toBeNull();
    cleanup();
    const { container: c2 } = render(<MiniMap route={v} distM={(first.x0 + first.x1) / 2} gateAt={null} gateColor="#fff" where={whereText(placed, (first.x0 + first.x1) / 2)} />);
    expect(c2.querySelector(".mm-where")?.textContent).toBe(`📍\u00a0${first.name}`);
  });
});
