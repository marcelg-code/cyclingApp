import { describe, expect, it } from "vitest";
import { bestSince, canGoBack, HOME, localDay, lockAxis, pairingFromHash, parentRoute, readNav, ridesByDay, sameRoute, swipeCommits, swipeOffset, tabMode, type Route } from "../web/ui";

const detail: Route = { view: "me", detail: { publicId: "p1", clientId: "c1" } };
const feed: Route = { view: "feed", detail: null };

describe("Web-Ansicht: Navigation", () => {
  it("geht eine Ebene hoeher: Wissen → Seite darunter, Details → Liste, Reiter → Home, Home → nichts", () => {
    expect(parentRoute({ ...detail, info: "tss" })).toEqual(detail);
    expect(parentRoute({ view: "week", detail: null, info: null })).toEqual({ view: "week", detail: null });
    expect(parentRoute(detail)).toEqual({ view: "me", detail: null });
    expect(parentRoute(feed)).toEqual(HOME);
    expect(HOME.view).toBe("home");
    expect(parentRoute({ view: "me", detail: null })).toEqual(HOME); // Ich ist ein Reiter wie die anderen
    expect(parentRoute(HOME)).toBeNull();
    expect(canGoBack(HOME)).toBe(false);
    expect(canGoBack(feed)).toBe(true);
  });

  it("Reiter: vom Start neu in den Verlauf, sonst ersetzen; Home = zum Anfang; gleicher Reiter = nach oben", () => {
    expect(tabMode(HOME, "feed")).toBe("push");
    expect(tabMode(feed, "week")).toBe("replace");
    expect(tabMode(detail, "feed")).toBe("replace");
    expect(tabMode(feed, "home")).toBe("root");
    expect(tabMode(detail, "home")).toBe("root");
    expect(tabMode(HOME, "home")).toBe("top");
    expect(tabMode(HOME, "me")).toBe("push");
    expect(tabMode({ view: "me", detail: null }, "feed")).toBe("replace");
    expect(tabMode(feed, "feed")).toBe("top");
    expect(tabMode({ view: "feed", detail: { publicId: "a", clientId: "b" } }, "feed")).toBe("replace");
  });

  it("vergleicht Seiten", () => {
    expect(sameRoute(detail, { view: "me", detail: { publicId: "p1", clientId: "c1" } })).toBe(true);
    expect(sameRoute(detail, HOME)).toBe(false);
    expect(sameRoute({ ...HOME, info: null }, HOME)).toBe(false);
    expect(sameRoute({ ...HOME, info: "tss" }, { ...HOME, info: "tss" })).toBe(true);
  });

  it("liest nur gueltige Verlaufs-Eintraege", () => {
    expect(readNav({ r: detail, depth: 1, y: 420 })).toEqual({ r: detail, depth: 1, y: 420 });
    expect(readNav({ r: { view: "home", detail: null }, depth: 0 })).toEqual({ r: HOME, depth: 0 });
    expect(readNav({ r: { view: "me", detail: null, info: "tss" }, depth: 2 })).toEqual({ r: { view: "me", detail: null, info: "tss" }, depth: 2 });
    for (const bad of [null, "x", {}, { r: { view: "admin", detail: null }, depth: 0 }, { r: HOME, depth: -1 }, { r: { view: "me", detail: { publicId: 1 } }, depth: 0 },
      { r: { view: "me", detail: null, info: 5 }, depth: 0 }]) expect(readNav(bad)).toBeNull();
    expect(readNav({ r: HOME, depth: 0, y: -5 })).toEqual({ r: HOME, depth: 0 });
  });
});

describe("Web-Ansicht: Wischgeste", () => {
  it("entscheidet die Richtung erst nach 10 px und nur bei klar waagrechter Bewegung", () => {
    expect(lockAxis(6, 3)).toBeNull();
    expect(lockAxis(30, 5)).toBe("x");
    expect(lockAxis(-30, 10)).toBe("x");
    expect(lockAxis(20, 18)).toBe("y");
    expect(lockAxis(2, 40)).toBe("y");
  });
  it("zurueck bei weitem oder schnellem Wischen, in beide Richtungen", () => {
    expect(swipeCommits(90, 600)).toBe(true);
    expect(swipeCommits(-90, 600)).toBe(true);
    expect(swipeCommits(50, 60)).toBe(true);
    expect(swipeCommits(-50, 60)).toBe(true);
    expect(swipeCommits(50, 400)).toBe(false);
    expect(swipeCommits(30, 10)).toBe(false);
  });
  it("Seite folgt dem Finger, begrenzt", () => {
    expect(swipeOffset(100, 400)).toBeCloseTo(85);
    expect(swipeOffset(-1000, 400)).toBe(-240);
    expect(swipeOffset(0, 400)).toBe(0);
  });
});

describe("Web-Ansicht: Fahrten je Tag", () => {
  it("gruppiert nach lokalem Tag und sortiert nach Startzeit", () => {
    const t = (d: number, h: number) => new Date(2026, 11, d, h).getTime();
    const m = ridesByDay([{ id: "b", startedAt: t(21, 18) }, { id: "a", startedAt: t(21, 7) }, { id: "c", startedAt: t(22, 23) }]);
    expect(localDay(t(21, 0))).toBe("2026-12-21");
    expect([...m.keys()]).toEqual(["2026-12-21", "2026-12-22"]);
    expect(m.get("2026-12-21")!.map((r) => r.id)).toEqual(["a", "b"]);
  });
});

describe("Bestwerte 90 Tage", () => {
  it("bester Kandidat ab Datum – aeltere fallen heraus", () => {
    const list = [{ w: 300, d: "2026-12-20" }, { w: 320, d: "2026-10-22" }];
    expect(bestSince(list, "2026-10-01")).toBe(list[1]);
    expect(bestSince(list, "2026-11-01")).toBe(list[0]);
    expect(bestSince(list, "2027-01-01")).toBeNull();
  });
});

describe("Kopplungscode aus der Adresse", () => {
  it("QR-Code meldet sofort an, verschickter Link füllt nur vor, alles andere wird ignoriert", () => {
    expect(pairingFromHash("#qr=K7QM-2XHT")).toEqual({ code: "K7QM-2XHT", auto: true });
    expect(pairingFromHash("#code=k7qm2xht")).toEqual({ code: "K7QM2XHT", auto: false });
    for (const x of ["", "#", "#qr=", "#qr=K7QM-2XHT&x=1", "#qr=<script>", "#qr=K7QM-2XHTT", "#auto=K7QM-2XHT"]) expect(pairingFromHash(x), x).toBeNull();
  });
});
