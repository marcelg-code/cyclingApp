import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RideRecord } from "@rideapp/core";
import { db } from "../db";
import { STATS_SIG_KEY, forgetStatsUpload, syncDetails, syncStats } from "../community/sync";
import type { CommunityStatus } from "../desktop/api";

const DAY = 86_400_000;
const NOW = Date.now();
function ride(id: string, startedAt: number, o: Partial<RideRecord> = {}, best60 = 400): RideRecord {
  return {
    id, startedAt, name: `Fahrt ${id}`, source: "live", category: "sweetspot", drops: 100,
    snapshot: { ftp: 250, weightKg: 75, maxHr: 190 },
    summary: {
      durationSec: 3600, distanceKm: 30, workKj: 700, kwh: 0.2, kcal: 700, avgPower: 200, maxPower: 600, np: 215, intensityFactor: 0.86, tss: 70,
      avgWkg: 2.67, avgHr: 142, maxHr: 170, avgCadence: 88, avgSpeed: 30, powerZoneSec: [600, 1200, 900, 700, 150, 40, 10], hrZoneSec: [0, 0, 0, 0, 0],
      bestEfforts: { 5: 600, 30: 450, 60: best60, 300: 300, 600: 280, 1200: 260, 1800: 240, 3600: 200 }, longestAtOrAboveZone: [], elevation: { gainM: 100 },
    },
    ...o,
  } as unknown as RideRecord;
}

describe("Fahrt-Details fürs Handy: Abgleich mit dem Server", () => {
  let puts: { clientId: string; avgHr?: number; efforts: { sec: number; best90: number | null }[] }[][];
  let serverIds: Set<string>;
  let statsPuts: { level: number; days: { d: string; k: string }[]; fun: { plural: string }[]; mountain: { name: string } }[];
  const st = (o: Partial<CommunityStatus["settings"]> = {}): CommunityStatus => ({ joined: true, url: "https://x", communityId: "RA-1", settings: {
    shareRides: false, shareAchievements: false, shareHr: false, shareWkg: false, shareImported: false, shareLive: false, liveWatts: false, shareDetails: true, ...o } });

  beforeEach(async () => {
    await db.rides.clear();
    puts = []; serverIds = new Set(); statsPuts = []; localStorage.removeItem(STATS_SIG_KEY);
    const meta = document.createElement("meta"); meta.name = "rideapp-session"; meta.content = "t"; document.head.appendChild(meta);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });
      if (String(input) === "/api/community/details" && init?.method === "PUT") {
        const items = JSON.parse(String(init.body)).items;
        puts.push(items);
        for (const i of items) serverIds.add(i.clientId);
        return json({ ok: true, stored: items.length });
      }
      if (String(input) === "/api/community/details") return json({ ids: [...serverIds] });
      if (String(input) === "/api/community/stats" && init?.method === "PUT") { statsPuts.push(JSON.parse(String(init.body))); return json({ ok: true }); }
      return json({});
    });
  });
  afterEach(() => { vi.restoreAllMocks(); document.querySelector('meta[name="rideapp-session"]')?.remove(); });

  it("lädt alle echten Fahrten der letzten 12 Monate in Paketen zu 25 – danach nur Änderungen", async () => {
    const rides = [
      ...Array.from({ length: 30 }, (_, i) => ride(`ride-live-${String(i).padStart(4, "0")}`, NOW - (i + 1) * DAY)),
      ride("ride-sim-0001", NOW - DAY, { simulated: true }),
      ride("ride-demo-0001", NOW - DAY, { source: "demo" }),
      ride("ride-old-0001", NOW - 400 * DAY),
    ];
    await db.rides.bulkPut(rides);
    expect(await syncDetails(await db.rides.toArray(), st())).toBe(30);
    expect(puts.map((p) => p.length)).toEqual([25, 5]);
    expect(puts[0]![0]!.clientId).toBe("ride-live-0000"); // neueste zuerst
    const all = puts.flat();
    expect(all.some((d) => /sim|demo|old/.test(d.clientId))).toBe(false);
    expect(all.every((d) => d.avgHr === undefined)).toBe(true); // HF nur mit Freigabe
    expect(JSON.stringify(all)).not.toMatch(/weightKg|"ftp"|wkg/);

    // nichts geaendert -> nichts gesendet
    puts = [];
    expect(await syncDetails(await db.rides.toArray(), st())).toBe(0);
    expect(puts).toEqual([]);

    // HF freigegeben -> alle neu (mit HF)
    expect(await syncDetails(await db.rides.toArray(), st({ shareHr: true }))).toBe(30);
    expect(puts.flat().every((d) => d.avgHr === 142)).toBe(true);
  });

  it("nachträglich importierte ältere Fahrt ändert die 90-Tage-Werte → betroffene Fahrten werden neu gesendet; fehlende auf dem Server auch", async () => {
    await db.rides.bulkPut([ride("ride-a-000001", NOW - 2 * DAY), ride("ride-b-000001", NOW - DAY)]);
    await syncDetails(await db.rides.toArray(), st());
    puts = [];
    await db.rides.put(ride("ride-imp-00001", NOW - 10 * DAY, { source: "import" }, 999));
    await syncDetails(await db.rides.toArray(), st());
    const sent = puts.flat();
    expect(sent.map((d) => d.clientId).sort()).toEqual(["ride-a-000001", "ride-b-000001", "ride-imp-00001"]);
    expect(sent.find((d) => d.clientId === "ride-b-000001")!.efforts.find((e) => e.sec === 60)!.best90).toBe(999);

    // Details auf dem Server geloescht (ausgeschaltet und wieder an) -> wieder vollstaendig hochladen
    serverIds.clear(); puts = [];
    expect(await syncDetails(await db.rides.toArray(), st())).toBe(3);
  });

  it("ausgeschaltet oder kein Mitglied: nichts", async () => {
    await db.rides.put(ride("ride-x-000001", NOW - DAY));
    expect(await syncDetails(await db.rides.toArray(), st({ shareDetails: false }))).toBe(0);
    expect(await syncDetails(await db.rides.toArray(), { ...st(), joined: false })).toBe(0);
    expect(puts).toEqual([]);
  });

  it("Statistik: Tagessummen ohne Demo, nur bei Änderung/Serverwechsel/Einheitenwechsel, nach Aus/Ein erneut", async () => {
    const rides = [ride("ride-a-0001", NOW - DAY), ride("ride-o-0001", NOW - 2 * DAY, { source: "outdoor" }), ride("ride-demo-0002", NOW - DAY, { source: "demo" })];
    const prof = { funUnit: "brezn", mountain: "zugspitze" } as never;
    expect(await syncStats(rides, prof, st())).toBe(true);
    expect(statsPuts[0]!.days.map((d) => d.k).sort()).toEqual(["i", "o"]);
    expect(statsPuts[0]!.fun[0]!.plural).toBe("Brezn");
    expect(JSON.stringify(statsPuts[0])).not.toMatch(/weightKg|"ftp"|avgHr|Fahrt ride/);
    expect(await syncStats(rides, prof, st())).toBe(false); // unverändert
    expect(await syncStats(rides, { funUnit: "pizza", mountain: "everest" } as never, st())).toBe(true); // Einheiten geändert
    expect(statsPuts[1]!.mountain.name).toBe("Mount Everest");
    expect(await syncStats(rides, { funUnit: "pizza", mountain: "everest" } as never, { ...st(), url: "https://y" })).toBe(true); // anderer Server
    forgetStatsUpload(); // Schalter aus/ein
    expect(await syncStats(rides, { funUnit: "pizza", mountain: "everest" } as never, { ...st(), url: "https://y" })).toBe(true);
    expect(await syncStats(rides, prof, st({ shareDetails: false }))).toBe(false);
    expect(statsPuts).toHaveLength(4);
  });
});
