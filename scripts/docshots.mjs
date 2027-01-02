// Doku-Bilder neu erzeugen: startet die App (Vite) auf einem eigenen Port, legt ein Beispielprofil „Alex“ mit Demo-Daten an
// (frischer Browser, keine echten Daten), faehrt mit dem Simulator und schreibt die Bilder nach docs/images.
// Aufruf: pnpm docs:shots [nur=app,update,plans,garage,ride,finish,worlds]   – braucht Chrome (playwright-core nutzt den installierten Browser)
// Datenschutz: nur Demo-/Beispieldaten, keine Netzwerkzugriffe nach aussen (wird geprueft).
import { spawn, execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "docs", "images");
const PORT = Number(process.env.DOCSHOTS_PORT ?? 5301);
const base = `http://localhost:${PORT}/`;
const only = new Set((process.argv.find((a) => a.startsWith("nur="))?.slice(4) ?? "").split(",").filter(Boolean));
const want = (g) => only.size === 0 || only.has(g);
mkdirSync(out, { recursive: true });

// ---- App starten ----
const vite = spawn(`pnpm --filter @rideapp/app exec vite --port ${PORT} --strictPort`, { cwd: root, shell: true, stdio: "ignore" });
const stop = () => { try { process.platform === "win32" ? execSync(`taskkill /pid ${vite.pid} /T /F`, { stdio: "ignore" }) : vite.kill(); } catch { /* schon beendet */ } };
process.on("exit", stop);
for (let i = 0; ; i++) {
  try { if ((await fetch(base)).ok) break; } catch { /* startet noch */ }
  if (i > 120) { console.error("App startet nicht"); process.exit(1); }
  await new Promise((r) => setTimeout(r, 500));
}

const errs = [], external = [], done = [];
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })).newPage();
page.setDefaultTimeout(15000);
page.on("pageerror", (e) => errs.push(String(e)));
page.on("crash", () => { errs.push("Seite abgestuerzt (crash)"); console.error("Seite abgestuerzt"); });
page.on("console", (c) => { if (c.type() === "error") console.error("Konsole:", c.text().slice(0, 300)); });
page.on("request", (q) => { const u = q.url(); if (!u.startsWith(base) && !u.startsWith("data:") && !u.startsWith("blob:")) external.push(u); });
const dismiss = async () => { for (let i = 0; i < 6; i++) { const c = page.locator(".celebrate-backdrop"); if (!(await c.count())) break; await c.getByRole("button").last().click(); await page.waitForTimeout(250); } };
const nav = async (t) => { await dismiss(); await page.getByRole("navigation").getByText(t, { exact: true }).click(); await page.waitForTimeout(700); await dismiss(); };
const shot = async (name) => { await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(250); await page.screenshot({ path: join(out, `${name}.jpg`), type: "jpeg", quality: 84 }); done.push(name); };
const clipShot = async (name, loc) => {
  await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(200);
  const b = await loc.boundingBox();
  await page.screenshot({ path: join(out, `${name}.jpg`), type: "jpeg", quality: 84, clip: { x: b.x, y: b.y, width: b.width, height: Math.min(b.height, 900 - b.y) } });
  done.push(name);
};
const grade = async () => !(await page.locator(".hud-grade b").count()) ? 0 : Number(((await page.locator(".hud-grade b").first().textContent()) ?? "0").replace("%", "").replace(",", ".").replace("+", "").trim());
const endRide = async () => {
  await page.getByRole("button", { name: "Ohne Speichern beenden" }).click();
  await page.getByRole("button", { name: "Ja, verwerfen" }).click();
  await page.waitForTimeout(600);
};

try {
  // ---- Beispielprofil mit Demo-Daten ----
  await page.goto(base, { timeout: 90000 });
  await page.getByLabel("Profil öffnen").click();
  await page.getByRole("radio", { name: /Fahrerprofil/ }).click();
  await page.getByLabel("Name", { exact: true }).first().fill("Alex");
  await page.getByLabel("Ruhepuls").fill("52");
  await page.keyboard.press("Tab");
  // neues Profil: Home schlaegt den FTP-Test vor; eigenen Wert eintragen
  await nav("Home");
  { const ftp = page.getByRole("region", { name: "Hinweis zur FTP" }); await ftp.waitFor();
    if (want("app")) { await ftp.screenshot({ path: join(out, "home-ftp.jpg"), type: "jpeg", quality: 84 }); done.push("home-ftp"); }
    await ftp.getByText("Ich kenne meine FTP").click(); await ftp.getByLabel(/FTP in Watt/).fill("250"); await ftp.getByText("Eintragen").click(); }
  await page.getByLabel("Profil öffnen").click();
  await page.getByRole("radio", { name: /Einstellungen/ }).click();
  await page.getByRole("button", { name: /Demo-Daten laden/ }).click();
  await page.getByText(/Demo-Fahrten erzeugt/).waitFor({ timeout: 180000 });
  await page.waitForTimeout(1500); await dismiss();
  // Outfit in der Umkleide – erscheint danach ueberall (Kopfleiste, Home, Fahrbild)
  await page.getByLabel("Garage öffnen").click();
  await page.getByRole("tab", { name: /Umkleide/ }).click();
  { const j = page.locator(".wr-grid button:enabled"); if (await j.count()) await j.last().click(); }
  await page.getByRole("tab", { name: /Brillen/ }).click(); await page.locator(".wr-grid button:enabled").nth(3).click();
  await page.getByRole("tab", { name: /Socken/ }).click(); await page.locator(".wr-grid button:enabled").nth(5).click();
  await page.waitForTimeout(400); if (want("app") || want("garage")) await shot("wardrobe");

  // Update-Dialog mit Beispielversion: Antworten des lokalen Dienstes nachgestellt, danach wieder wie vorher
  if (want("app") || want("update")) {
    const status = { current: "1.16.0", latest: "1.17.0", sizeBytes: 98 * 1048576, checkedAt: Date.now(), auto: true, canInstall: true, phase: "idle", progress: 0, error: null, page: "",
      changes: [{ version: "1.17.0", publishedAt: Date.parse("2027-01-02"), notes: "## Neu\n- **Update-Knopf** in der Leiste: Änderungen ansehen, mit einem Klick aktualisieren\n- **Art der Fahrt** neu: eine nachvollziehbare Regel, von Hand änderbar\n- **Neues Symbol** für Desktop und Handy\n\n## Behoben\n- Lange Rennen zählen nicht mehr als Sprinttraining" }] };
    const isApi = (u) => u.pathname.startsWith("/api/");
    await page.route(isApi, (r) => (new URL(r.request().url()).pathname === "/api/update" ? r.fulfill({ json: status }) : r.fulfill({ status: 404, json: { error: "Beispiel" } })));
    await page.route(base, async (r) => { const res = await r.fetch(); await r.fulfill({ response: res, body: (await res.text()).replace("</head>", '<meta name="rideapp-session" content="beispiel"></head>') }); });
    await page.reload(); await page.locator(".update-btn").click(); await page.locator(".update-dialog").waitFor(); await page.waitForTimeout(700); await shot("update");
    await page.unroute(isApi); await page.unroute(base); await page.goto(base); await page.reload(); await page.waitForTimeout(1200); await dismiss();
  }

  if (want("app")) {
    await nav("Home"); await shot("home");
    await nav("Tagebuch"); await shot("diary");
    await page.locator("table.rides tbody tr").nth(1).click(); await page.waitForTimeout(1500); await shot("ride-detail");
    await page.getByRole("button", { name: "← Tagebuch" }).click(); await page.locator("table.rides tbody tr").filter({ hasText: "Grundlage 60 min" }).first().click(); await page.waitForTimeout(1500);
    { const el = page.getByRole("region", { name: "Puls-Auswertung" }); if (await el.count()) { await el.screenshot({ path: join(out, "ride-heart.jpg"), type: "jpeg", quality: 84 }); done.push("ride-heart"); } }
    // Fahrten mit gleichem Verlauf: Zahl am Knopf, alle passenden gewaehlt
    await page.getByRole("button", { name: "← Tagebuch" }).click(); await page.locator(".cmp-btn.has").first().waitFor({ timeout: 60000 });
    await page.locator("table.rides tbody tr").filter({ hasText: "Sweet Spot 2" }).locator(".cmp-btn").first().click();
    await page.getByRole("region", { name: "Fazit" }).waitFor(); await page.waitForTimeout(900); await shot("compare");
    { const el = page.getByRole("region", { name: "Blöcke im Vergleich" }); await el.scrollIntoViewIfNeeded(); await el.screenshot({ path: join(out, "compare-blocks.jpg"), type: "jpeg", quality: 84 }); done.push("compare-blocks"); }
    await page.getByRole("button", { name: "← Tagebuch" }).click();
    await nav("Auswertung"); await shot("period");
    { const el = page.getByRole("region", { name: "Effizienz" }); if (await el.count()) { await el.scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await el.screenshot({ path: join(out, "efficiency.jpg"), type: "jpeg", quality: 84 }); done.push("efficiency"); } }
    await nav("Trainings"); await page.locator(".wo-card").first().waitFor(); await shot("trainings");
    // Beratung: Karte mit „passt heute?“ und „Für dich heute“ in der Vorschau
    // Karten ausserhalb des Bildes zeichnet der Browser erst beim Hinscrollen (content-visibility)
    const woCard = page.locator(".wo-card").filter({ hasText: "Sweet Spot 2 × 15 min" }).first();
    await woCard.scrollIntoViewIfNeeded(); await page.waitForTimeout(600);
    await woCard.screenshot({ path: join(out, "workout-card.jpg"), type: "jpeg", quality: 84 }); done.push("workout-card");
    await page.getByRole("button", { name: "Vorschau: Sweet Spot 2 × 15 min" }).click();
    { const adv = page.getByRole("region", { name: "Für dich heute" }); await adv.waitFor(); await page.waitForTimeout(300);
      await adv.screenshot({ path: join(out, "training-advice.jpg"), type: "jpeg", quality: 84 }); done.push("training-advice"); }
    await page.keyboard.press("Escape"); await page.waitForTimeout(300);
    // Weitere Filter + Sortierung: TSS 60–90, Wirkung Schwelle, nach IF absteigend
    await page.getByRole("button", { name: /Weitere Filter/ }).click();
    await page.getByRole("group", { name: "TSS" }).getByRole("button", { name: /60–90/ }).click();
    await page.getByRole("group", { name: "Wirkung" }).getByRole("button", { name: /Schwelle/ }).click();
    await page.getByLabel("Sortieren nach").selectOption("if");
    await page.getByRole("button", { name: /Aufsteigend – umschalten/ }).click();
    await page.waitForTimeout(400);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: join(out, "trainings-filter.jpg"), type: "jpeg", quality: 84 }); done.push("trainings-filter");
    await page.getByRole("button", { name: "Filter zurücksetzen" }).first().click();
    await page.getByRole("button", { name: /Weitere Filter/ }).click();
    await page.getByRole("tab", { name: "Strecken" }).click(); await page.locator(".route-card").first().waitFor(); await shot("routes");
    await page.getByLabel("Profil öffnen").click(); await page.waitForTimeout(800); await dismiss(); await shot("profile");
    // Beispielwerte fuer „Leistung in Ermuedung“ (die Demo-Fahrten sind dafuer zu kurz)
    await page.evaluate(() => new Promise((ok) => { const q = indexedDB.open("rideapp"); q.onsuccess = () => { const t = q.result.transaction("rides", "readwrite"), s = t.objectStore("rides"), a = s.getAll();
      a.onsuccess = () => { const r = a.result.sort((x, y) => y.startedAt - x.startedAt)[0];
        const top = (w) => Math.max(...a.result.map((x) => x.summary.bestEfforts[w] ?? 0)); const f = {}; for (const [kj, row] of Object.entries({ 1000: { 60: 0.9, 300: 0.93, 1200: 0.95 }, 1500: { 60: 0.84, 300: 0.88, 1200: 0.91 } })) f[kj] = Object.fromEntries(Object.entries(row).map(([w, x]) => [w, Math.round(top(w) * x)])); s.put({ ...r, fatigue: f }); };
      t.oncomplete = () => { q.result.close(); ok(); }; }; }));
    await page.reload(); await page.waitForTimeout(1500); await dismiss(); await page.getByLabel("Profil öffnen").click(); await page.waitForTimeout(800);
    { const el = page.locator(".fatigue"); await el.scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await el.screenshot({ path: join(out, "fatigue.jpg"), type: "jpeg", quality: 84 }); done.push("fatigue"); }
    // Profil getrennt: Fahrerprofil (wer du bist) und Einstellungen (wie die App arbeitet)
    await page.getByRole("radio", { name: /Fahrerprofil/ }).click(); await page.waitForTimeout(500); await shot("profile-rider");
    await page.getByRole("radio", { name: /Einstellungen/ }).click(); await page.waitForTimeout(500); await shot("profile-settings");
    await page.getByRole("radio", { name: /Track Record/ }).click(); await page.waitForTimeout(300);
    // Wissen: Trainingslehre, ein Thema aufgeklappt
    await page.getByRole("button", { name: "Wissen öffnen" }).click();
    const vo2 = page.locator("#wissen-vo2-intervals");
    await vo2.waitFor();
    await vo2.locator("button.kn-title").click();
    await page.locator("#wissen-zone2").scrollIntoViewIfNeeded();
    await page.locator("#wissen-zone2 button.kn-title").click();
    await page.waitForTimeout(400);
    await page.locator("#wissen-zone2").evaluate((el) => el.scrollIntoView({ block: "start" }));
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(out, "wissen.jpg"), type: "jpeg", quality: 84 }); done.push("wissen");
  }

  // ---- Trainingsplaene: Finder, Datenbank mit Suche, aktiver Plan; dazu Baukasten ----
  if (want("plans")) {
    await nav("Trainings");
    await page.getByRole("tab", { name: "Baukasten" }).click();
    { const list = page.getByRole("list", { name: "Ablauf" }); await list.waitFor();
      for (const b of ["Grundlage", "Intervalle", "Sweet Spot"]) await page.getByRole("button", { name: `Baustein ${b} anhängen` }).dragTo(list.locator(".wb-item").last());
      await page.locator(".wb-meta input").first().fill("Mein Dienstag");
      await page.locator(".wb-meta input").nth(1).fill("VO2max-Intervalle mit Sweet-Spot-Block"); }
    await shot("builder");
    await page.getByRole("tab", { name: "Pläne", exact: true }).click();
    await page.getByRole("group", { name: "Ziel" }).getByText("Lange Strecken").click();
    await page.getByLabel("Stunden pro Woche").selectOption("7");
    await page.getByLabel("Längste Einheit werktags").selectOption("75");
    { const d = new Date(Date.now() + 86 * 86_400_000); await page.getByLabel("Termin (optional)").fill(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`); }
    await page.waitForTimeout(500);
    await shot("plan-setup");
    await page.addStyleTag({ content: ".docs-hide .topbar { visibility: hidden !important; }" });
    await page.evaluate(() => document.body.classList.add("docs-hide"));
    await page.locator(".plan-detail").screenshot({ path: join(out, "plan-detail.jpg"), type: "jpeg", quality: 84 }); done.push("plan-detail");
    await page.evaluate(() => document.body.classList.remove("docs-hide"));
    await page.getByRole("tab", { name: /Alle Pläne/ }).click();
    await page.waitForTimeout(400);
    await shot("plan-library");
    await page.getByRole("tab", { name: /Plan-Finder/ }).click();
    await page.getByLabel("Termin (optional)").fill("");
    await page.getByRole("group", { name: "Ziel" }).getByText("FTP steigern").click();
    await page.getByRole("button", { name: "diese Woche" }).click();
    await page.getByRole("button", { name: "▶ Plan starten" }).click();
    await page.getByRole("region", { name: "Aktiver Trainingsplan" }).waitFor();
    await shot("plan-active");
    // Home: naechste Einheit des Plans (samt Erinnerung), dann zurueck
    await nav("Home");
    { const card = page.getByRole("region", { name: "Trainingsplan" }); await card.waitFor(); await card.getByRole("button", { name: /Erinnern/ }).click(); await page.waitForTimeout(400);
      await shot("home-plan");
      await card.getByRole("button", { name: /Pausieren/ }).click(); await page.waitForTimeout(300);
      await card.locator(".plan-pause").screenshot({ path: join(out, "plan-pause.jpg"), type: "jpeg", quality: 84 }); done.push("plan-pause"); }
    await nav("Trainings"); await page.getByRole("tab", { name: "Pläne", exact: true }).click();
    await page.getByRole("button", { name: "Plan beenden" }).click(); await page.getByRole("button", { name: "Ja", exact: true }).click();
    await page.getByRole("tab", { name: "Workouts" }).click();
  }

  // ---- Garage: Showroom, Werkstatt (Lack, Tipps, Wartung), Duell ----
  if (want("garage")) {
    // drei Demo-Fahrten als echte Fahrten ohne Rad ausgeben (Demo-Fahrten zaehlen in der Garage nicht mit)
    await page.evaluate(() => new Promise((ok) => { const q = indexedDB.open("rideapp"); q.onsuccess = () => { const t = q.result.transaction("rides", "readwrite"), s = t.objectStore("rides"), a = s.getAll();
      a.onsuccess = () => a.result.sort((x, y) => y.startedAt - x.startedAt).slice(0, 3).forEach((r) => s.put({ ...r, source: "live" })); t.oncomplete = () => { q.result.close(); ok(); }; }; }));
    await page.reload(); await page.waitForTimeout(1500);
    await dismiss();
    await page.getByLabel("Garage öffnen").click();
    await page.locator(".gx-show").waitFor(); await dismiss();
    // zweites Rad (Zeitfahrrad, mit den Demo-Daten freigeschaltet) fuer Radstall und Duell
    await page.getByLabel("Radtyp für neues Rad").selectOption("tt");
    await page.getByRole("button", { name: "+ Rad hinzufügen" }).click();
    await page.locator(".bike-card").first().click();
    // Lack: Verlauf Rot → Gelb; Kilometerstand, damit Zaehler und Wartung etwas zeigen
    await page.getByRole("button", { name: /Verlauf/ }).click();
    await page.getByRole("button", { name: "Akzentfarbe #f6d32d" }).click();
    await page.getByLabel("Kilometerstand bei Übernahme (km)").fill("2480");
    await page.keyboard.press("Tab");
    await page.waitForTimeout(600);
    await shot("garage");
    // feste Kopfleiste fuer die Ausschnitte ausblenden (liegt sonst ueber dem Element)
    const hideBar = await page.addStyleTag({ content: ".topbar { visibility: hidden !important; }" });
    { const shop = page.locator(".garage-grid"); await shop.scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
      await shop.screenshot({ path: join(out, "garage-shop.jpg"), type: "jpeg", quality: 84 }); done.push("garage-shop"); }
    // Rad mit Leistungsmesser, Fahrten ohne Rad direkt in der Garage zuordnen
    { const un = page.locator(".gx-unassigned"); if (await un.count()) { await un.locator("button, summary").first().click(); await un.scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await un.screenshot({ path: join(out, "garage-assign.jpg"), type: "jpeg", quality: 84 }); done.push("garage-assign"); } }
    { const duel = page.getByRole("region", { name: "Rad-Duell" }); await duel.scrollIntoViewIfNeeded();
      await page.getByLabel("Strecke im Duell").selectOption("kehrenberg"); await page.waitForTimeout(800);
      await duel.screenshot({ path: join(out, "garage-duel.jpg"), type: "jpeg", quality: 84 }); done.push("garage-duel"); }
    await hideBar.evaluate((el) => el.remove());
    // zurueck zum Ausgangszustand: Zeitfahrrad wieder entfernen, Lack auf Vorlage
    await page.locator(".bike-card").nth(1).click();
    await page.getByRole("button", { name: "Rad entfernen" }).click();
    await page.locator(".bike-card").first().click();
    await page.getByRole("button", { name: /^Uni/ }).click();
    await page.getByRole("button", { name: "Akzentfarbe: Vorlage" }).click();
    await page.getByLabel("Kilometerstand bei Übernahme (km)").fill("");
    await page.keyboard.press("Tab");
  }

  // ---- Fahren mit Simulator ----
  if (want("ride")) {
    // erfundene A→B-Strecke (800 m, keine echte Spur) fuer das Bild vom Wendepunkt
    await page.evaluate(async () => {
      const track = []; let lat = 47.9, lon = 8.0, h = 90;
      for (let d = 0; d <= 800; d += 10) {
        track.push([lat, lon, 400]);
        if (d >= 500) h -= 1.5;
        const r = (h * Math.PI) / 180;
        lat += (10 * Math.cos(r)) / 111_320; lon += (10 * Math.sin(r)) / (111_320 * Math.cos((47.9 * Math.PI) / 180));
      }
      const now = Date.now();
      const route = { id: "docs-wende", name: "Zum Bootssteg", createdAt: now, updatedAt: now, origin: "file", track, distanceM: 800, gainM: 0, scenery: "lake" };
      await new Promise((ok, bad) => {
        const q = indexedDB.open("rideapp");
        q.onsuccess = () => { const tx = q.result.transaction("routes", "readwrite"); tx.objectStore("routes").put(route); tx.oncomplete = () => { q.result.close(); ok(); }; tx.onerror = bad; };
        q.onerror = bad;
      });
    });
    // erfundene Dorf-Strecke (2,3 km) mit erfundener Umgebung (Dorf, Kirche, Bach, Windraeder, Burg, Wald, See – keine echten Orte)
    const dorf = await page.evaluate(async () => {
      const track = []; let lat = 47.9, lon = 8.0, h = 80;
      for (let d = 0; d <= 2300; d += 10) {
        track.push([lat, lon, 400 + Math.sin(d / 400) * 8]);
        h += d < 600 ? 0.25 : d < 1400 ? -0.35 : 0.2;
        const r = (h * Math.PI) / 180;
        lat += (10 * Math.cos(r)) / 111_320; lon += (10 * Math.sin(r)) / (111_320 * Math.cos((47.9 * Math.PI) / 180));
      }
      const now = Date.now();
      const route = { id: "docs-dorf", name: "Durchs Dorf zum See", createdAt: now, updatedAt: now, origin: "file", track, distanceM: 2300, gainM: 20, scenery: "lake" };
      await new Promise((ok, bad) => {
        const q = indexedDB.open("rideapp");
        q.onsuccess = () => { const tx = q.result.transaction("routes", "readwrite"); tx.objectStore("routes").put(route); tx.oncomplete = () => { q.result.close(); ok(); }; tx.onerror = bad; };
        q.onerror = bad;
      });
      const m = await import("/src/outdoor/surroundings.ts");
      return m.installDemoSurroundings("docs-dorf");
    });
    if (!dorf) throw new Error("Demo-Umgebung nicht angelegt");
    await page.reload(); await page.waitForTimeout(1500); await dismiss();
  }
  await nav("Fahren");
  await page.getByRole("button", { name: /^Verbindungen öffnen/ }).click();
  const menu = page.getByRole("dialog", { name: "Verbindungen" });
  await menu.getByRole("button", { name: /^Trainer:/ }).click(); await menu.getByRole("button", { name: "An" }).click();
  // Hinweis fuer den normalen Browser: im eigenen RideApp-Fenster der EXE erscheint er nicht
  const hint = menu.locator(".bt-hint button", { hasText: "Ausblenden" });
  if (await hint.count()) await hint.click();
  if (want("app")) { await page.waitForTimeout(400); await menu.screenshot({ path: join(out, "connections.jpg"), type: "jpeg", quality: 84 }); done.push("connections"); }
  await page.keyboard.press("Escape");

  if (want("ride")) {
    // Gipfelsturm: Anstieg ab 1,5 km – Fahrbild mitten im Anstieg (Rampe, Wiegetritt, Hoehenvorschau)
    await page.getByLabel("Workout wählen").selectOption("ss-2x15");
    await page.getByLabel("Strecke wählen").selectOption("gipfelsturm");
    await page.getByRole("button", { name: /Training starten/ }).click();
    for (let i = 0; i < 20; i++) { await page.keyboard.press("ArrowUp"); await page.waitForTimeout(60); } // Intensitaet hoch: schneller am Berg
    const t0 = Date.now();
    while ((await grade()) < 6 && Date.now() - t0 < 420000) await page.waitForTimeout(2000);
    await page.waitForTimeout(6000);
    await shot("ride");
    await clipShot("world-climb", page.locator(".world-wrap"));
    await endRide();
    // Freie Fahrt (startet im Strecken-Modus): Duenenwellen beginnen gleich mit einem Anstieg.
    // Erst kurz Watt-Lock mit mehr Watt (schneller am Anstieg), dann zurueck in den Strecken-Modus
    await page.getByLabel("Workout wählen").selectOption("free");
    await page.getByLabel("Strecke wählen").selectOption("duenenwellen");
    await page.getByRole("button", { name: /Training starten/ }).click();
    await page.waitForTimeout(2500);
    await page.keyboard.press("l");
    for (let i = 0; i < 6; i++) { await page.keyboard.press("Shift+ArrowUp"); await page.waitForTimeout(60); }
    await page.waitForTimeout(3000);
    await page.keyboard.press("l");
    const t1 = Date.now();
    while ((await grade()) < 3 && Date.now() - t1 < 120000) await page.waitForTimeout(1500);
    await page.waitForTimeout(3000);
    await clipShot("ride-gears", page.locator(".world-wrap"));
    // Watt-Lock: Schloss und Rahmen an der Zielbox
    await page.keyboard.press("l");
    await page.waitForTimeout(2500);
    await clipShot("ride-wattlock", page.locator(".world-wrap"));
    await endRide();
    // Wendepunkt einer A→B-Strecke: Hinweis im Fahrbild, Wendemarke mit Schild und Pylonen
    await page.getByLabel("Workout wählen").selectOption("free");
    await page.getByLabel("Strecke wählen").selectOption("user:docs-wende");
    await page.getByRole("button", { name: /Training starten/ }).click();
    const turnText = async () => ((await page.locator(".hud-turn").count()) ? ((await page.locator(".hud-turn").textContent()) ?? "") : "");
    const t3 = Date.now();
    // ~100 m vor der Wende: Banner, Schild und Pylonen ganz im Bild (ganz nah verdeckt die Zielbox das Banner)
    while (!/Wendepunkt in (110|100|90|80) m/.test(await turnText()) && Date.now() - t3 < 240000) await page.waitForTimeout(200);
    await clipShot("ride-turnaround", page.locator(".world-wrap"));
    await endRide();
    // Echte Umgebung (hier erfunden): Dorf mit Kirche und Brunnen, dann Felder mit Burg und Windraedern
    await page.getByLabel("Workout wählen").selectOption("free");
    await page.getByLabel("Strecke wählen").selectOption("user:docs-dorf");
    await page.getByRole("button", { name: /Training starten/ }).click();
    const mapKm = async () => Number(((await page.locator(".mm-txt b").first().textContent()) ?? "0").replace(",", "."));
    const t4 = Date.now();
    while ((await mapKm()) < 0.17 && Date.now() - t4 < 240000) await page.waitForTimeout(200);
    await clipShot("ride-surroundings", page.locator(".world-wrap"));
    // Ortsausgang: durchgestrichenes Ortsschild mit dem naechsten Ort, Minikarte „→ Seehausen …“
    while ((await mapKm()) < 0.42 && Date.now() - t4 < 300000) await page.waitForTimeout(200);
    await clipShot("ride-townsign", page.locator(".world-wrap"));
    while ((await mapKm()) < 0.62 && Date.now() - t4 < 420000) await page.waitForTimeout(200);
    await clipShot("ride-landmarks", page.locator(".world-wrap"));
    await endRide();
  }

  // „nur=finish“: nur Zieleinfahrt und Zusammenfassung (rund 2 min)
  if (want("ride") || want("finish")) {
    // Zieleinfahrt: kurzes Training, die ersten beiden Bloecke ueberspringen (N 5 s halten), kurz vor Schluss aufnehmen
    await page.getByLabel("Workout wählen").selectOption("rec-15");
    await page.getByLabel("Strecke wählen").selectOption("seenrunde");
    await page.getByRole("button", { name: /Training starten/ }).click();
    await page.waitForTimeout(2500);
    for (let i = 0; i < 2; i++) { await page.keyboard.down("n"); await page.waitForTimeout(5600); await page.keyboard.up("n"); await page.waitForTimeout(800); }
    await page.locator(".hc-finish").waitFor({ timeout: 10000 });
    const left = async () => ((await page.locator(".hud-time b").first().textContent({ timeout: 3000 }).catch(() => "0")) ?? "0").split(":").map(Number).reduce((x, y) => x * 60 + y, 0);
    const t2 = Date.now();
    while ((await left()) > 16 && Date.now() - t2 < 240000) await page.waitForTimeout(1000);
    await clipShot("ride-finish", page.locator(".world-wrap"));
    await page.locator(".overlay.success").waitFor({ timeout: 60000 });
    await page.waitForTimeout(900);
    await clipShot("ride-finish-done", page.locator(".world-wrap"));
    // Speichern → Zusammenfassung als Fenster
    await page.locator(".overlay.success").getByRole("button", { name: "Speichern & analysieren" }).click();
    const sum = page.getByRole("dialog", { name: "Zusammenfassung der Fahrt" });
    await sum.waitFor({ timeout: 15000 }); await page.waitForTimeout(1500);
    await sum.screenshot({ path: join(out, "ride-summary.jpg"), type: "jpeg", quality: 86 }); done.push("ride-summary");
    await sum.getByRole("button", { name: "Zusammenfassung schließen" }).click();
    await page.waitForTimeout(600); await dismiss();
    await page.getByRole("navigation").getByText("Fahren", { exact: true }).click();
    await page.waitForTimeout(600);
  }

  if (want("worlds")) {
    await page.getByLabel("Workout wählen").selectOption("r-vo2-3x13-3015");
    for (const [id, world, wait] of [["neonstadt", "city", 14000], ["kuestenstrasse", "coast", 14000], ["canyonpass", "desert", 26000]]) {
      await page.getByLabel("Strecke wählen").selectOption(id);
      await page.getByRole("button", { name: /Training starten/ }).click();
      await page.waitForTimeout(wait);
      await clipShot(`world-${world}`, page.locator(".world-canvas"));
      await endRide();
    }
  }
} catch (e) {
  await page.screenshot({ path: join(root, "docshots-fehler.png") }).catch(() => {});
  console.error("Abbruch (Bild: docshots-fehler.png):", e);
  errs.push(String(e));
} finally {
  await browser.close();
  stop();
}

console.log(`Bilder: ${done.join(", ")}`);
if (errs.length) console.log("Seitenfehler:", errs);
if (external.length) console.log("Externe Anfragen (darf nicht sein):", external);
process.exit(errs.length || external.length ? 1 : 0);
