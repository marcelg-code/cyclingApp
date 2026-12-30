import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AesFileKeyProtector } from "../src/secrets";
import { startServer, type RunningServer } from "../src/server";
import { SurfaceService, SurroundingsService, WeatherService, cleanTag, validDay } from "../src/outdoorServices";
import { USER_AGENT } from "../src/mapServices";
import type { StaticSource } from "../src/static";

const staticSource: StaticSource = { async get() { return null; } };
const NOW = Date.UTC(2026, 6, 10, 12);
const hourly = (day: string) => ({
  time: Array.from({ length: 24 }, (_, i) => Date.parse(`${day}T00:00:00Z`) / 1000 + i * 3600),
  temperature_2m: Array.from({ length: 24 }, (_, i) => (i === 3 ? null : 15 + i / 2)),
  relative_humidity_2m: Array(24).fill(70), pressure_msl: Array(24).fill(1015.2),
  wind_speed_10m: Array(24).fill(3.5), wind_direction_10m: Array(24).fill(250),
});

/** Ersatz fuer api.open-meteo.com, archive-api.open-meteo.com und overpass-api.de */
async function startMock() {
  const calls: { path: string; query: string; body: string; ua?: string; ct?: string }[] = [];
  let overpassBusyOnce = true;
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const url = new URL(req.url ?? "/", "http://x");
    const body = Buffer.concat(chunks).toString();
    calls.push({ path: url.pathname, query: url.search, body, ua: req.headers["user-agent"], ct: req.headers["content-type"] });
    if (url.pathname === "/forecast" || url.pathname === "/archive") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ hourly: hourly(url.searchParams.get("start_date")!) }));
    }
    if (url.pathname === "/overpass-env") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({
        elements: [
          { type: "node", id: 10, lat: 48.0001, lon: 8.0002, tags: { amenity: "place_of_worship", religion: "christian", name: "St.\u202e Martin\u0007", phone: "+49 123", "addr:street": "Kirchweg" } },
          { type: "node", id: 11, lat: 48.0, lon: 8.0, tags: { "contact:email": "x@example.com", name: "Nur Name" } },
          { type: "node", id: 12, lat: 200, lon: 8, tags: { natural: "tree" } },
          { type: "node", id: 13, lat: 48.01, lon: 8.01, tags: { place: "village", name: "Lindenau", population: "812", "contact:website": "x" } },
          { type: "node", id: 14, lat: 48.01, lon: 8.01, tags: { place: "isolated_dwelling", name: "Einzelhof" } },
          { type: "way", id: 20, tags: { building: "house", "building:levels": "2", height: "<b>", "building:colour": "#ABCDEF", operator: "Firma" }, geometry: [{ lat: 48.0001234567, lon: 8.0001 }, { lat: 48.0002, lon: 8.0001 }, { lat: 48.0002, lon: 8.0002 }, { lat: 48.0001234567, lon: 8.0001 }] },
          { type: "way", id: 20, tags: { building: "house" }, geometry: [{ lat: 48, lon: 8 }, { lat: 48.1, lon: 8 }] },
          { type: "way", id: 21, tags: { building: "yes" }, geometry: [{ lat: 48, lon: 8 }] },
          { type: "relation", id: 30, tags: { landuse: "forest", type: "multipolygon", name: "Hardt" }, members: [
            { type: "way", ref: 1, role: "outer", geometry: [{ lat: 48, lon: 8 }, { lat: 48.01, lon: 8 }, { lat: 48.01, lon: 8.01 }] },
            { type: "way", ref: 2, role: "outer", geometry: [{ lat: 48.01, lon: 8.01 }, { lat: 48, lon: 8 }] },
            { type: "node", ref: 3, role: "label", lat: 48, lon: 8 },
          ] },
          { type: "relation", id: 31, tags: { landuse: "forest" } },
          { type: "area", id: 40, tags: { landuse: "forest" } },
        ],
      }));
    }
    if (url.pathname === "/redirect") { res.writeHead(302, { Location: "https://example.com/" }); return res.end(); }
    if (url.pathname === "/overpass") {
      if (overpassBusyOnce) { overpassBusyOnce = false; res.writeHead(429); return res.end("rate limited"); }
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({
        elements: [
          { type: "way", id: 1, tags: { highway: "residential", surface: "asphalt", name: "Musterstraße 1", "addr:housenumber": "5" }, geometry: [{ lat: 48.0000001, lon: 8.0 }, { lat: 48.0, lon: 8.01 }] },
          { type: "way", id: 2, tags: { highway: "track", tracktype: "grade2", surface: "<script>" }, geometry: [{ lat: 48.0, lon: 8.01 }, { lat: 48.0, lon: 8.02 }] },
          { type: "way", id: 3, tags: { highway: "path" }, geometry: [{ lat: 999, lon: 8 }] },
          { type: "node", id: 4, lat: 48, lon: 8 },
        ],
      }));
    }
    res.writeHead(404); res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return { calls, base, close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }) };
}

describe("Outdoor: Wetter und Untergrund (lokaler Dienst)", () => {
  let srv: RunningServer, mock: Awaited<ReturnType<typeof startMock>>, dir: string;
  const api = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${srv.origin}${path}`, { method: "POST", body: JSON.stringify(body), headers: { "X-RideApp-Session": srv.token, "Content-Type": "application/json", ...headers } });

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "rideapp-outdoor-"));
    mock = await startMock();
    srv = await startServer({
      port: 0, dataDir: dir, staticSource, protector: new AesFileKeyProtector(join(dir, "k.key")),
      weather: new WeatherService(fetch, { forecast: `${mock.base}/forecast`, archive: `${mock.base}/archive` }, true, () => NOW),
      surface: new SurfaceService(fetch, `${mock.base}/overpass`, true, 10),
      surroundings: new SurroundingsService(fetch, `${mock.base}/overpass-env`, true, 10),
    });
  });
  afterAll(async () => { await srv.close(); await mock.close(); await rm(dir, { recursive: true, force: true }); });

  it("nur mit Sitzungs-Token und gleicher Herkunft", async () => {
    const body = JSON.stringify({ lat: 48.1, lon: 8.2, start: "2026-07-11", end: "2026-07-11" });
    expect((await fetch(`${srv.origin}/api/outdoor/weather`, { method: "POST", body, headers: { "Content-Type": "application/json" } })).status).toBe(401);
    expect((await api("/api/outdoor/weather", JSON.parse(body), { Origin: "https://evil.example" })).status).toBe(403);
    expect((await api("/api/outdoor/surface", { line: [[48, 8], [48, 8.1]] }, { "Sec-Fetch-Site": "cross-site" })).status).toBe(403);
    expect(mock.calls).toHaveLength(0);
  });

  it("Wetter: Vorhersage, Ort gerundet (~1 km), Stundenwerte geprüft", async () => {
    const r = await api("/api/outdoor/weather", { lat: 48.123456, lon: 8.987654, start: "2026-07-11", end: "2026-07-12" });
    expect(r.status).toBe(200);
    const j = await r.json() as { source: string; hours: { t: number; tempC: number; hpa: number }[] };
    expect(j.source).toBe("forecast");
    expect(j.hours).toHaveLength(23); // Stunde mit fehlender Temperatur faellt weg
    expect(j.hours[0]).toMatchObject({ t: Date.parse("2026-07-11T00:00:00Z"), tempC: 15, hpa: 1015.2 });
    const c = mock.calls.at(-1)!;
    expect(c.path).toBe("/forecast");
    expect(c.query).toContain("latitude=48.12&longitude=8.99");
    expect(c.query).toContain("wind_speed_unit=ms");
    expect(c.query).not.toContain("123456");
    expect(c.ua).toBe(USER_AGENT);
    // Cache: gleiche Anfrage geht nicht nochmal raus
    const n = mock.calls.length;
    await api("/api/outdoor/weather", { lat: 48.12, lon: 8.99, start: "2026-07-11", end: "2026-07-12" });
    expect(mock.calls.length).toBe(n);
  });

  it("Wetter: ältere Tage aus dem Archiv, Grenzen und Eingaben", async () => {
    const r = await api("/api/outdoor/weather", { lat: 48, lon: 8, start: "2025-05-01", end: "2025-05-01" });
    expect(r.status).toBe(200);
    expect((await r.json()).source).toBe("archive");
    expect(mock.calls.at(-1)!.path).toBe("/archive");
    expect((await api("/api/outdoor/weather", { lat: 48, lon: 8, start: "2026-08-30", end: "2026-08-30" })).status).toBe(422); // > 15 Tage voraus
    expect((await api("/api/outdoor/weather", { lat: 48, lon: 8, start: "2026-07-01", end: "2026-07-05" })).status).toBe(400); // > 2 Tage
    expect((await api("/api/outdoor/weather", { lat: 95, lon: 8, start: "2026-07-11", end: "2026-07-11" })).status).toBe(400);
    expect((await api("/api/outdoor/weather", { lat: "48", lon: 8, start: "2026-07-11", end: "2026-07-11" })).status).toBe(400);
    expect((await api("/api/outdoor/weather", { lat: 48, lon: 8, start: "2026-02-30", end: "2026-02-30" })).status).toBe(400);
    expect((await api("/api/outdoor/weather", { lat: 48, lon: 8, start: "../x", end: "2026-07-11" })).status).toBe(400);
    expect(validDay("2026-07-11")).toBe(true);
    expect(validDay("2026-7-11")).toBe(false);
  });

  it("Untergrund: Overpass mit Wiederholung, nur Untergrund-Tags, Geometrie geprüft", async () => {
    const r = await api("/api/outdoor/surface", { line: [[48.0, 8.0], [48.0, 8.02]] });
    expect(r.status).toBe(200);
    const { ways } = await r.json() as { ways: { tags: Record<string, string>; geometry: [number, number][] }[] };
    expect(ways).toHaveLength(2);
    expect(ways[0]).toEqual({ tags: { highway: "residential", surface: "asphalt" }, geometry: [[48, 8], [48, 8.01]] }); // kein Name/Adresse
    expect(ways[1]!.tags).toEqual({ highway: "track", tracktype: "grade2" }); // ungueltiger Wert verworfen
    const ov = mock.calls.filter((c) => c.path === "/overpass");
    expect(ov).toHaveLength(2); // 1× ausgelastet, 1× erfolgreich
    expect(ov[1]!.ct).toBe("application/x-www-form-urlencoded");
    const q = new URLSearchParams(ov[1]!.body).get("data")!;
    expect(q).toContain("way(around:25,48,8,48,8.02)[highway]");
    expect(q).toContain("out tags geom");
    // Cache
    await api("/api/outdoor/surface", { line: [[48.0, 8.0], [48.0, 8.02]] });
    expect(mock.calls.filter((c) => c.path === "/overpass")).toHaveLength(2);
  });

  it("Untergrund: Eingaben werden geprüft", async () => {
    expect((await api("/api/outdoor/surface", { line: [[48, 8]] })).status).toBe(400);
    expect((await api("/api/outdoor/surface", { line: "48,8" })).status).toBe(400);
    expect((await api("/api/outdoor/surface", { line: [[48, 8], [48, "8"]] })).status).toBe(400);
    expect((await api("/api/outdoor/surface", { line: Array.from({ length: 3001 }, (_, i) => [48, 8 + i / 1e4]) })).status).toBe(400);
  });

  it("Umgebung: nur mit Token/gleicher Herkunft, Eingaben geprüft", async () => {
    const n = mock.calls.length;
    expect((await fetch(`${srv.origin}/api/outdoor/surroundings`, { method: "POST", body: JSON.stringify({ line: [[48, 8], [48, 8.1]] }), headers: { "Content-Type": "application/json" } })).status).toBe(401);
    expect((await api("/api/outdoor/surroundings", { line: [[48, 8], [48, 8.1]] }, { Origin: "https://evil.example" })).status).toBe(403);
    expect((await api("/api/outdoor/surroundings", { line: [[48, 8]] })).status).toBe(400);
    expect((await api("/api/outdoor/surroundings", { line: [[48, 8], [91, 8]] })).status).toBe(400);
    expect((await api("/api/outdoor/surroundings", { line: Array.from({ length: 3001 }, (_, i) => [48, 8 + i / 1e4]) })).status).toBe(400);
    expect(mock.calls.length).toBe(n);
  });

  it("Umgebung: Overpass-Abfrage, nur erlaubte Tags, Namen bereinigt, Geometrie geprüft", async () => {
    const r = await api("/api/outdoor/surroundings", { line: [[48.0, 8.0], [48.0, 8.02]] });
    expect(r.status).toBe(200);
    const { features } = await r.json() as { features: { id: number; type: string; tags: Record<string, string>; pt?: number[]; geom?: number[][]; rings?: number[][][] }[] };
    expect(features.map((f) => `${f.type}${f.id}`)).toEqual(["node10", "node13", "way20", "relation30"]);
    expect(features.splice(1, 1)[0]!.tags).toEqual({ place: "village", name: "Lindenau" }); // Einzelhof (kein Ort) und Zusatzangaben weg
    expect(features[0]).toEqual({ id: 10, type: "node", tags: { amenity: "place_of_worship", religion: "christian", name: "St. Martin" }, pt: [48.0001, 8.0002] });
    expect(features[1]!.tags).toEqual({ building: "house", "building:levels": "2", "building:colour": "#ABCDEF" }); // height ungueltig, operator weg
    expect(features[1]!.geom![0]).toEqual([48.000123, 8.0001]);
    expect(features[2]!.rings).toHaveLength(2);
    expect(features[2]!.tags).toEqual({ landuse: "forest", name: "Hardt" });
    const c = mock.calls.filter((x) => x.path === "/overpass-env").at(-1)!;
    expect(c.ua).toBe(USER_AGENT);
    const q = new URLSearchParams(c.body).get("data")!;
    expect(q).toContain("is_in(48,8)->.inside");
    expect(q).toContain('wr(around:60,48,8,48,8.02)["building"]');
    expect(q).toContain('nwr(around:650,48,8,48,8.02)["generator:source"="wind"]');
    expect(q).toContain("rel.all;out geom qt;");
    expect(q).toContain('node(around:2500,48,8,48,8.02)["place"~"^(village|hamlet|suburb|quarter|borough)$"]["name"]');
    expect(q).toContain('node(around:6000,48,8,48,8.02)["place"~"^(city|town)$"]["name"]');
    expect(SurroundingsService.query([[48, 8], [48.1, 8.1]])).toBe(q.replace(/48,8,48,8\.02/g, "48,8,48.1,8.1").replace("is_in(48,8)", "is_in(48,8)"));
    // Cache
    const k = mock.calls.length;
    await api("/api/outdoor/surroundings", { line: [[48.0, 8.0], [48.0, 8.02]] });
    expect(mock.calls.length).toBe(k);
  });

  it("Umgebung: Tag-Werte", () => {
    expect(cleanTag("name", "  Burg\u200b Hohen\u0000stein ")).toBe("Burg Hohenstein");
    expect(cleanTag("name", "x".repeat(80))).toHaveLength(60);
    expect(cleanTag("height", "12.5 m")).toBe("12.5 m");
    expect(cleanTag("height", "12;DROP")).toBeNull();
    expect(cleanTag("building:colour", "light grey")).toBe("light grey");
    expect(cleanTag("building:colour", "url(x)")).toBeNull();
    expect(cleanTag("building", "<script>")).toBeNull();
    expect(cleanTag("place", "town")).toBe("town");
    expect(cleanTag("place", "farm")).toBeNull();
    expect(cleanTag("building", 5)).toBeNull();
  });

  it("nur erlaubte Hosts, keine Umleitungen", async () => {
    await expect(new SurroundingsService(fetch, "https://evil.example/api/interpreter").features([[48, 8], [48, 8.1]])).rejects.toThrow(/Host nicht erlaubt/);
    await expect(new WeatherService(fetch, { forecast: "https://evil.example/forecast", archive: "https://evil.example/a" }, false, () => NOW).get(48, 8, "2026-07-11", "2026-07-11")).rejects.toThrow(/Host nicht erlaubt/);
    await expect(new SurfaceService(fetch, "http://overpass-api.de/api/interpreter").ways([[48, 8], [48, 8.1]])).rejects.toThrow(/Host nicht erlaubt/);
    await expect(new WeatherService(fetch, { forecast: `${mock.base}/redirect`, archive: `${mock.base}/redirect` }, true, () => NOW).get(48, 8, "2026-07-11", "2026-07-11")).rejects.toThrow(/nicht erreichbar/);
  });
});
