import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultProfile } from "@rideapp/core";
import { App } from "../App";
import { UpdateDialog } from "../update/UpdateDialog";
import { UpdateSection } from "../update/UpdateSection";
import { parseNotes } from "../update/notes";
import { UPDATE_TARGET_KEY, checkUpdate, installUpdate, resetUpdateStore } from "../update/updateStore";
import type { UpdateStatus } from "../desktop/api";

const base: UpdateStatus = {
  current: "1.2.0", latest: "1.3.0", sizeBytes: 90 * 1048576, checkedAt: Date.now(), auto: true, canInstall: true, phase: "idle", progress: 0, error: null, page: "https://github.com/x/releases/latest",
  changes: [{ version: "1.3.0", publishedAt: Date.parse("2027-01-02"), notes: "# RideApp 1.3.0\n\n## Neu\n- **Schneller:** lädt\n  sofort <img src=x onerror=alert(1)>\n\n## Community-Server\nAktualisiert." }, { version: "1.2.1", publishedAt: 0, notes: "## Behoben\nEin Fehler" }],
};
let answers: Record<string, () => unknown>, posts: string[];
beforeEach(() => {
  localStorage.clear(); resetUpdateStore(); posts = [];
  document.head.innerHTML = '<meta name="rideapp-session" content="t">';
  answers = { "/api/update": () => base };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method) posts.push(`${init.method} ${url} ${init.body}`);
    const a = answers[url];
    if (!a) return new Response("{}", { status: 404 });
    const v = a();
    if (v === null) throw new Error("weg");
    return new Response(JSON.stringify(v));
  }));
});
afterEach(() => { cleanup(); document.head.innerHTML = ""; vi.unstubAllGlobals(); });

describe("Versionsnotizen", () => {
  it("Überschriften, Listen mit Umbruch, Fettung; Installation, Server und Bilder fallen weg", () => {
    expect(parseNotes("# T\n\nErster\nAbsatz mit [Link](x.md).\n\n## Installation / Update\n1. weg\n\n## Neu\n![Bild](a.jpg)\n- **A**: eins\n  zwei\n- `b`\n\n## Leer\n")).toEqual([
      { kind: "p", spans: [{ text: "Erster Absatz mit Link." }] },
      { kind: "h", spans: [{ text: "Neu" }] },
      { kind: "ul", items: [[{ text: "A", bold: true }, { text: ": eins zwei" }], [{ text: "b" }]] },
    ]);
  });
});

describe("Update", () => {
  it("Knopf nur bei neuer Version; Klick zeigt alle Änderungen als Text, nicht als HTML", async () => {
    render(<App />);
    fireEvent.click(await screen.findByLabelText("Update auf Version 1.3.0 verfügbar")); // Suche nach Rollen ist im ganzen App-Baum sehr langsam
    const dlg = await screen.findByLabelText("Update auf Version 1.3.0");
    expect(dlg.getAttribute("role")).toBe("dialog");
    expect(dlg.textContent).toMatch(/Installiert ist 1\.2\.0 · 2 neue Versionen/);
    expect(dlg.textContent).toMatch(/lädt sofort <img src=x/);
    expect(dlg.querySelector("img")).toBeNull();
    expect(dlg.textContent).toMatch(/Version 1\.2\.1.*Ein Fehler/s);
    expect(dlg.textContent).not.toMatch(/Aktualisiert\./);
    await act(async () => {}); // der Dialog wird nachgeladen: erst seine Effekte (Escape-Taste) abwarten
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(document.querySelector("[role=dialog]")).toBeNull());
    expect(posts).toEqual([]); // ohne Klick auf „Update“ passiert nichts
  });
  it("aktuell: kein Knopf", async () => {
    answers["/api/update"] = () => ({ ...base, latest: null, changes: [] });
    render(<App />);
    await act(async () => { await checkUpdate(); });
    expect(screen.queryByRole("button", { name: /Update auf/ })).toBeNull();
  });
  it("während einer Fahrt gesperrt; ohne EXE nur der Weg zur Download-Seite", async () => {
    await checkUpdate();
    const { rerender } = render(<UpdateDialog profile={defaultProfile()} recording onClose={() => {}} />);
    expect((screen.getByRole("button", { name: /⬆ Update/ }) as HTMLButtonElement).disabled).toBe(true);
    answers["/api/update"] = () => ({ ...base, canInstall: false });
    await act(async () => { await checkUpdate(); });
    rerender(<UpdateDialog profile={defaultProfile()} recording={false} onClose={() => {}} />);
    expect(screen.getByRole("link", { name: "Zur Download-Seite" })).toBeTruthy();
  });
  it("sichern → laden → neu starten → neu laden, sobald die neue Version antwortet", async () => {
    await checkUpdate();
    const order: string[] = [], phases = ["downloading", "verifying", "restarting"], pings: (string | null)[] = ["1.2.0", null, "1.3.0"];
    answers["/api/update/install"] = () => { order.push("install"); return base; };
    answers["/api/update"] = () => ({ ...base, phase: phases.shift() ?? "restarting" });
    answers["/api/ping"] = () => { const v = pings.shift(); return v ? { version: v } : null; };
    await installUpdate(defaultProfile(), { backup: async () => { order.push("backup"); }, reload: () => order.push("reload"), pollMs: 1 });
    expect(order).toEqual(["backup", "install", "reload"]);
    expect(pings).toEqual([]); // die alte Version vor dem Neustart zählt noch nicht
    expect(localStorage.getItem(UPDATE_TARGET_KEY)).toBe("1.3.0");
  });
  it("Fehler beim Laden: Meldung, bisherige Version bleibt", async () => {
    await checkUpdate();
    answers["/api/update/install"] = () => base;
    answers["/api/update"] = () => ({ ...base, error: "Prüfsumme stimmt nicht – die Datei wurde verworfen" });
    render(<UpdateDialog profile={defaultProfile()} recording={false} onClose={() => {}} />);
    await act(async () => { await installUpdate(defaultProfile(), { backup: async () => {}, reload: () => { throw new Error("nein"); }, pollMs: 1 }); });
    expect(screen.getByRole("alert").textContent).toMatch(/Prüfsumme.*läuft unverändert weiter/);
  });
  it("Rückmeldung nach dem Neuladen: geschafft oder zurückgetauscht", async () => {
    localStorage.setItem(UPDATE_TARGET_KEY, "1.3.0");
    answers["/api/update"] = () => ({ ...base, current: "1.3.0", latest: null, changes: [] });
    const a = render(<App />);
    expect(await screen.findByText(/RideApp ist jetzt Version 1\.3\.0/)).toBeTruthy();
    a.unmount(); resetUpdateStore();
    localStorage.setItem(UPDATE_TARGET_KEY, "1.3.0");
    answers["/api/update"] = () => base;
    render(<App />);
    expect(await screen.findByText(/1\.3\.0 ließ sich nicht starten/)).toBeTruthy();
  });
  it("Einstellungen: nachsehen und automatische Suche abschalten", async () => {
    answers["/api/update"] = () => ({ ...base, latest: null, changes: [] });
    answers["/api/update/settings"] = () => ({ ...base, latest: null, changes: [], auto: false });
    render(<UpdateSection />);
    expect(await screen.findByText("RideApp 1.2.0")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox"));
    await waitFor(() => expect(posts).toEqual(['PUT /api/update/settings {"auto":false}']));
    fireEvent.click(await screen.findByRole("button", { name: /suchen/ }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/404/); // Fehler sichtbar, wenn von Hand gesucht
  });
});
