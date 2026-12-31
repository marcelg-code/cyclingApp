import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { db } from "../db";
import { desktopApi, type MoveInfo } from "../desktop/api";
import { MoveScreen, STAY_KEY } from "../desktop/MoveScreen";
import { MOVED_KEY, decodeRow, encodeRow, exportAll, importAll } from "../desktop/move";
import { startView } from "../desktop/startView";

/** Dienst im Speicher (Verhalten wie MoveBuffer, dort eigene Tests) */
let parts: string[], info: MoveInfo;
const clearAll = async () => { for (const t of db.tables) await t.clear(); localStorage.clear(); };
beforeEach(async () => {
  await clearAll(); sessionStorage.clear();
  parts = []; info = { state: "idle", parts: 0, counts: {} };
  vi.spyOn(desktopApi, "moveInfo").mockImplementation(async () => info);
  vi.spyOn(desktopApi, "moveStart").mockImplementation(async () => { parts = []; return (info = { state: "collecting", parts: 0, counts: {} }); });
  vi.spyOn(desktopApi, "movePutPart").mockImplementation(async (n, d) => { expect(n).toBe(parts.length); parts.push(d); return { ok: true }; });
  vi.spyOn(desktopApi, "moveReady").mockImplementation(async (n, counts) => (info = { state: "ready", parts: n, counts }));
  vi.spyOn(desktopApi, "moveGetPart").mockImplementation(async (n) => ({ data: parts[n]! }));
  vi.spyOn(desktopApi, "moveDone").mockImplementation(async (c) => { if (JSON.stringify(c) !== JSON.stringify(info.counts)) throw new Error("Anzahl stimmt nicht"); return (info = { ...info, state: "done" }); });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); document.head.innerHTML = ""; });

const seed = async () => {
  await db.rides.bulkPut([{ id: "ride-0001", startedAt: 1, name: "Ä\nZeile", source: "live" }, { id: "ride-0002", startedAt: 2, name: "B", source: "demo" }] as never[]);
  await db.streams.put({ rideId: "ride-0001", power: new Uint16Array([1, 300, 65535]), hr: new Uint8Array([90]), cadence: new Uint8Array(), speed: new Uint16Array([7]), target: new Int16Array([-1, 200]), ele: new Float32Array([1.5]) });
  await db.achievements.put({ key: "k", at: 1 } as never);
  localStorage.setItem("rideapp.profile.v1", '{"id":"u","weightKg":75}');
  localStorage.setItem("rideapp.devices.v1", "[]");
  localStorage.setItem("fremd", "x");
};

describe("Umzug ins eigene Browser-Profil", () => {
  it("alle Tabellen, Rohdaten und Einstellungen kommen 1:1 an; Bluetooth-Kennungen und Fremdes nicht; alt bleibt", async () => {
    await seed();
    const counts = await exportAll();
    expect(counts).toMatchObject({ rides: 2, streams: 1, achievements: 1, routes: 0 });
    expect(await db.rides.count()).toBe(2); // altes Profil unveraendert
    await clearAll(); // = neues, leeres Profil
    await importAll(info);
    expect((await db.rides.get("ride-0001"))!.name).toBe("Ä\nZeile");
    const s = (await db.streams.get("ride-0001"))!;
    expect(Array.from(s.power)).toEqual([1, 300, 65535]);
    expect(Object.prototype.toString.call(s.target)).toBe("[object Int16Array]");
    expect(Array.from(s.ele!)).toEqual([1.5]);
    expect(localStorage.getItem("rideapp.profile.v1")).toContain("75");
    expect(localStorage.getItem("rideapp.devices.v1")).toBeNull();
    expect(localStorage.getItem("fremd")).toBeNull();
    expect(info.state).toBe("done");
  });

  it("fehlt etwas, gilt der Umzug nicht; wiederholen klappt", async () => {
    await seed(); await exportAll(); await clearAll();
    const all = [...parts];
    parts[0] = parts[0]!.split("\n").slice(1).join("\n");
    await expect(importAll(info)).rejects.toThrow("Anzahl stimmt nicht");
    expect(info.state).toBe("ready");
    parts = all;
    await importAll(info);
    expect(info.state).toBe("done");
  });

  it("unbekanntes Datenformat bricht ab statt still zu verlieren", () => {
    expect(() => encodeRow({ a: new Float64Array(1) })).toThrow();
    expect(decodeRow('{"a":{"b":1}}')).toEqual({ a: { b: 1 } });
  });

  it("Fehler im alten Fenster: wie bisher weiter möglich", async () => {
    vi.spyOn(desktopApi, "moveStart").mockRejectedValue(new Error("Dienst weg"));
    const leave = vi.fn();
    render(<MoveScreen kind="out" leave={leave} />);
    expect((await screen.findByRole("alert")).textContent).toContain("Dienst weg");
    fireEvent.click(screen.getByText(/Später/));
    expect(leave).toHaveBeenCalled();
    expect(localStorage.getItem(MOVED_KEY)).toBeNull();
  });

  it("Startansicht: nur mit Dienst; altes Profil zeigt nach dem Umzug den Hinweis", () => {
    expect(startView("#umzug")).toBe("app");
    document.head.innerHTML = '<meta name="rideapp-session" content="t">';
    expect(startView("")).toBe("app");
    expect(startView("#umzug")).toBe("out");
    expect(startView("#einzug")).toBe("in");
    localStorage.setItem(MOVED_KEY, "1");
    expect(startView("#umzug")).toBe("moved");
    sessionStorage.setItem(STAY_KEY, "1");
    expect(startView("")).toBe("app");
  });
});
