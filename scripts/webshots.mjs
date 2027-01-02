// Doku-Bilder der Web-Ansicht (Handy): startet den gebauten Community-Server mit eigenem, leerem Datenordner, legt das erfundene
// Mitglied „Alex“ mit Beispielfahrten an und schreibt die Handy-Collagen nach docs/images. Vorher: pnpm build:server.
// Aufruf: pnpm docs:web   – nur lokale Daten, kein Netzzugriff nach aussen (wird geprueft)
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, devices } from "playwright-core";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "docs", "images");
const port = Number(process.env.WEBSHOTS_PORT ?? 5293);
const base = `http://127.0.0.1:${port}`;
const data = mkdtempSync(join(tmpdir(), "rideapp-webshots-"));
const server = spawn(process.execPath, [join(root, "server", "dist", "server.mjs")], { env: { ...process.env, COMMUNITY_PORT: String(port), COMMUNITY_DATA_DIR: data }, stdio: ["ignore", "pipe", "inherit"] });
process.on("exit", () => { server.kill(); try { rmSync(data, { recursive: true, force: true }); } catch { /* Ordner noch gesperrt */ } });
const invite = await new Promise((ok, bad) => {
  let log = "";
  server.stdout.on("data", (d) => { log += d; const m = /und Code (\S+)/.exec(log); if (m) ok(m[1]); });
  server.on("exit", () => bad(new Error(`Server startet nicht: ${log}`)));
});
const req = (m, p, b, t) => fetch(base + p, { method: m, headers: { "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: b ? JSON.stringify(b) : undefined }).then(async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) }));
const alex = await req("POST", "/v1/join", { invite, displayName: "Alex", avatar: { style: "rider", color: "#33d17a", rider: { helmet: "#f5f7fb", jersey: "#f6d32d", accent: "#1f2937", skin: "#eac0a2", pattern: "plain", glasses: true, glassesStyle: "fire", socks: "flames" } } });
const iso = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
// Demo: 150 Tage, Muster je Wochentag
const PLAN = {
  1: ["endurance", "Grundlage 75 min", 4500, 0.66, [600, 3300, 500, 100, 0, 0, 0]],
  2: ["vo2max", "VO2max 5×4", 3900, 0.86, [900, 1500, 500, 300, 600, 100, 0]],
  4: ["sweetspot", "Sweet Spot 3×12", 4200, 0.84, [700, 1300, 600, 1500, 100, 0, 0]],
  6: ["endurance", "Lange Ausfahrt", 10800, 0.7, [1800, 6600, 1600, 600, 150, 50, 0]],
  0: ["recovery", "Locker rollen", 2700, 0.52, [2100, 600, 0, 0, 0, 0, 0]],
};
const now = Date.now(); const DAY = 86400000;
// Bestleistung je Dauer wie im Tagebuch (bis 90 min, ab 120 min in 30-min-Schritten), nur so lang wie die Fahrt
const CURVE = [[5, 640, 655], [15, 545, 560], [30, 455, 470], [60, 380, 400], [300, 290, 285], [600, 262, 268], [1200, 244, 250], [1800, 236, 238], [3600, 214, 221], [5400, 203, 205], [7200, 196, 192], [9000, 188, 187], [10800, 181, null]];
const effortsOf = (sec, IF) => CURVE.filter(([s]) => s <= sec).map(([s, w, b]) => ({ sec: s, watts: s < 600 ? w : Math.round(w * Math.min(1, IF + 0.14)), best90: b }));
// HF-Verteilung passend zur Haerte der Fahrt
const hrOf = (sec, IF) => (IF > 0.8 ? [0.08, 0.22, 0.3, 0.32, 0.08] : IF > 0.6 ? [0.06, 0.52, 0.34, 0.08, 0] : [0.55, 0.42, 0.03, 0, 0]).map((x) => Math.round(x * sec));
const rides = [];
for (let b = 150; b >= 0; b--) {
  const d = new Date(now - b * DAY); d.setHours(18, 0, 0, 0);
  if (d.getTime() > now) continue;
  const p = PLAN[d.getDay()]; if (!p) continue;
  if (b % 23 === 5) continue; // ab und zu frei
  const [category, name, sec, IF, zones] = p;
  const outdoor = d.getDay() === 6 && b % 2 === 0;
  const tss = Math.round((sec / 3600) * IF * IF * 100);
  rides.push({ clientId: `demo-${String(b).padStart(4, "0")}`, startedAt: d.getTime(), name: outdoor ? "Runde ums Seenland" : name, category, kind: outdoor ? "outdoor" : "indoor",
    durationSec: sec, distanceKm: Math.round(sec / 3600 * (outdoor ? 27 : 31) * 10) / 10, gainM: outdoor ? 850 : 120, workKj: Math.round(sec * IF * 250 / 1000), avgPower: Math.round(IF * 235), maxPower: 600,
    np: Math.round(IF * 250), if: IF, tss, avgSpeed: 30, avgCadence: 88, zones, efforts: effortsOf(sec, IF), avgHr: Math.round(92 + IF * 62), maxHr: IF > 0.8 ? 178 : 156, hrZones: hrOf(sec, IF), hrShared: false });
}
{ const last = rides[rides.length - 1]; const d2 = new Date(last.startedAt); d2.setHours(7, 0, 0, 0);
  rides.push({ ...last, clientId: "demo-morning", startedAt: d2.getTime(), name: "Frühe Runde", category: "tempo", durationSec: 2400, tss: 38, zones: [300, 900, 1100, 100, 0, 0, 0], efforts: effortsOf(2400, 0.8), hrZones: hrOf(2400, 0.7) }); }
for (let i = 0; i < rides.length; i += 25) { const r = await req("PUT", "/v1/details", { items: rides.slice(i, i + 25) }, alex.token); if (r.status !== 200) console.log("details", r.status, r.error); }
const byDay = new Map();
for (const r of rides) {
  const k = `${iso(r.startedAt)}|${r.kind === "outdoor" ? "o" : "i"}`;
  const x = byDay.get(k) ?? { d: iso(r.startedAt), k: r.kind === "outdoor" ? "o" : "i", n: 0, sec: 0, km: 0, hm: 0, kj: 0, tss: 0, z: [0, 0, 0, 0, 0, 0, 0], hz: [0, 0, 0, 0, 0] };
  x.n++; x.sec += r.durationSec; x.km += r.distanceKm; x.hm += r.gainM; x.kj += r.workKj; x.tss += r.tss; r.zones.forEach((v, i) => (x.z[i] += v)); r.hrZones.forEach((v, i) => (x.hz[i] += v));
  byDay.set(k, x);
}
const days = [...byDay.values()].map((x) => ({ ...x, km: Math.round(x.km * 10) / 10 })).sort((a, b) => (a.d < b.d ? 1 : -1));
// Bestwerte: Allzeit etwas aelter, 90-Tage-Kandidaten aus den Beispielfahrten; 120/150 min nur, weil so lange Fahrten dabei sind
const indoor = rides.filter((r) => r.kind === "indoor"), longRide = rides.filter((r) => r.durationSec >= 9000);
const BESTS = [[5, 742, 705], [15, 612, 590], [30, 498, 470], [60, 401, 392], [300, 296, 290], [600, 272, 268], [1200, 255, 255], [1800, 244, 241], [3600, 226, 221], [5400, 209, 205], [7200, 196, 192], [9000, 187, 187]];
const bests = BESTS.map(([sec, all, recent], i) => { const pool = sec >= 7200 ? longRide : indoor; const a = pool[1 + (i % 4)], b = pool[pool.length - 2 - (i % 5)];
  const ref = (x, w) => ({ w, d: iso(x.startedAt), r: x.clientId, ...(x.kind === "outdoor" ? { o: true } : {}) }); const re = ref(b, recent); return { sec, all: all === recent ? re : ref(a, all), recent: [re] }; });
// Trainingsplan: Woche 2 von 8, heutige Einheit offen, naechste Wochen nach festem Muster
const wdNow = (new Date(now).getDay() + 6) % 7, monday = now - wdNow * DAY;
const reps = (n, hard, easy) => [55, 65, 72, ...Array.from({ length: n }, () => [hard, hard, easy]).flat(), 60, 50];
const KINDS = [["threshold", "Schwelle 3 × 12", 68, 74, reps(3, 98, 55)], ["endurance", "Grundlage 60", 60, 42, new Array(12).fill(65)], ["vo2", "VO2max 5 × 4", 62, 71, reps(5, 115, 50)], ["long", "Lange Grundlage 2 h", 120, 88, new Array(24).fill(68)], ["recovery", "Beine lockern", 45, 22, new Array(9).fill(50)]];
const sessions = [];
for (let w = 0; w < 5; w++) [wdNow - 2, wdNow, wdNow + 2, wdNow + 3].map((d) => ((d % 7) + 7) % 7).sort((x, y) => x - y).forEach((d, i) => {
  const [k, n, min, tss, p] = KINDS[(i + 1) % KINDS.length], day = w * 7 + d;
  sessions.push({ d: iso(monday + day * DAY), k, n, min, tss, s: day < wdNow ? "done" : "open", p });
});
const plan = { name: "FTP steigern", icon: "📈", start: iso(monday - 7 * DAY), upTo: iso(monday + 34 * DAY), focus: ["build", "build", "build", "recovery", "build", "build", "build", "test"], sessions };
const stats = { v: 5, plan, bests, level: 23, title: "Bergziege", drops: 512340, progress: 0.42, toNext: 18800, fun: [{ singular: "Brezn", plural: "Brezn", icon: "🥨", basis: "kcal", per: 220 }],
  mountain: { name: "Zugspitze", heightM: 2962, icon: "⛰️" }, days, goal: { metric: "hours", value: 7 } };
console.log("PUT stats", (await req("PUT", "/v1/stats", stats, alex.token)).status, "Fahrten", rides.length);
for (const r of rides.slice(-4)) { const { clientId, efforts, zones, if: _if, workKj, maxPower, avgSpeed, avgCadence, avgHr, maxHr, hrZones, hrShared, ...a } = r; await req("PUT", `/v1/activities/${clientId}`, { ...a, drops: 900 }, alex.token); }
// Demo-Verlaeufe (1 Hz) fuer die Fahrten der letzten 3 Wochen: Leistung nach Trainingsart, HF folgt verzoegert, Kadenz, Tempo, Hoehe
const b64 = (arr, bytes, scale = 1, off = 0) => { const b = Buffer.alloc(arr.length * bytes); arr.forEach((v, i) => { const x = Math.max(0, Math.min(bytes === 1 ? 255 : 65535, Math.round((v + off) * scale))); bytes === 1 ? b.writeUInt8(x, i) : b.writeUInt16LE(x, i * 2); }); return b.toString("base64"); };
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const profile = (cat, sec) => {
  const p = new Array(sec);
  for (let t = 0; t < sec; t++) {
    let w = 175 + 12 * Math.sin(t / 300);
    if (t < 600) w = 120 + (t / 600) * 60; else if (t > sec - 420) w = 140;
    else if (cat === "vo2max") { const k = t - 900; const i = Math.floor(k / 480); w = k >= 0 && i < 5 && k % 480 < 240 ? 292 : 150; }
    else if (cat === "sweetspot") { const k = t - 900; const i = Math.floor(k / 1020); w = k >= 0 && i < 3 && k % 1020 < 720 ? 226 : 150; }
    else if (cat === "recovery") w = 125 + 6 * Math.sin(t / 200);
    else if (cat === "tempo") w = 205 + 8 * Math.sin(t / 240);
    p[t] = Math.max(0, w + (rnd() - 0.5) * 24);
  }
  return p;
};
let nCurves = 0;
for (const r of rides.filter((x) => x.startedAt > now - 21 * DAY)) {
  const sec = r.durationSec, pw = profile(r.category, sec);
  const hr = []; let h = 95;
  for (let t = 0; t < sec; t++) { const target = 92 + pw[t] * 0.27; h += (target - h) / 35; hr.push(h + (rnd() - 0.5) * 2); }
  const cad = pw.map((w) => (w < 20 ? 0 : 84 + (w > 260 ? 8 : 0) + (rnd() - 0.5) * 6));
  const spd = pw.map((w) => 30 * Math.cbrt(Math.max(w, 1) / 200));
  const ele = pw.map((_, t) => 420 + 35 * Math.sin(t / 900) + 10 * Math.sin(t / 170));
  const c = { v: 1, clientId: r.clientId, startedAt: r.startedAt, sec, shared: false, sharedHr: false, p: b64(pw, 2), c: b64(cad, 1), h: b64(hr, 1), s: b64(spd, 2, 10), e: b64(ele, 2, 5, 500) };
  const res = await req("PUT", `/v1/curves/${r.clientId}`, c, alex.token); if (res.status !== 200) console.log("curves", res.status, res.error); else nCurves++;
}
console.log("Verlaeufe", nCurves);
const pair = await req("POST", "/v1/web/pair", {}, alex.token);
const errs = [], external = [];
const browser = await chromium.launch({ channel: "chrome", headless: true });
const ctx = await browser.newContext({ ...devices["iPhone 13"], locale: "de-DE" });
const page = await ctx.newPage();
page.on("console", (c) => { if (c.type() === "error" && !/401/.test(c.text())) errs.push(c.text()); });
page.on("pageerror", (e) => errs.push(String(e)));
page.on("request", (q) => { if (!q.url().startsWith(base) && !q.url().startsWith("data:")) external.push(q.url()); });
const P = {};
const snap = async (name) => { await page.waitForTimeout(500); P[name] = (await page.screenshot({ type: "png" })).toString("base64"); };
const top = async () => { await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(200); };
const scrollTo = async (sel) => { await page.locator(sel).first().evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 70)); await page.waitForTimeout(300); };

// Wie nach dem Scannen des QR-Codes: Seite meldet sich selbst an, der Code verschwindet aus der Adresse
await page.goto(`${base}/#qr=${pair.code}`);
await page.locator(".week-card").waitFor(); await page.waitForTimeout(800);
await page.locator(".plan-card").waitFor();
await snap("home");
await scrollTo(".week-hr"); await snap("weekhr");
await page.getByText("Danach im Plan").click(); await scrollTo(".plan-card"); await snap("plan");
await page.getByText("Danach im Plan").click(); await page.getByText("Erinnern lassen").click(); await scrollTo(".np-week"); await snap("reminder");
{ const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /^Alle \d+ Einheiten/ }).click()]); console.log("Kalender:", dl.suggestedFilename()); }
await scrollTo(".streak-card"); await snap("streak");
await scrollTo("section:has(h2:text('Fitness & Form'))"); await snap("fitness");
await scrollTo(".recent"); await snap("recent");
await scrollTo(".bests-card"); await snap("bests");
await scrollTo("section.stats"); await snap("stats");
// Ich: Fahrten mit Suche
await page.getByRole("button", { name: "Ich", exact: true }).click(); await page.locator(".my-rides").waitFor(); await page.waitForTimeout(500);
await snap("me");
await page.locator(".my-rides input").first().fill("VO2"); await page.waitForTimeout(600);
await top(); await snap("rides");
await page.locator(".my-rides input").first().fill(""); await page.waitForTimeout(300);
await page.getByRole("button", { name: "Home", exact: true }).click(); await page.locator(".week-card").waitFor(); await page.waitForTimeout(500);
// Woche aufklappen (Tag mit zwei Fahrten)
await top();
const multi = page.locator("button.wcol[aria-expanded]");
if (await multi.count()) { await multi.first().click(); await page.waitForTimeout(400); }
await snap("weekday");
await page.locator(".day-ride").first().click({ timeout: 3000 }).catch(async () => { await page.locator(".recent .my-ride").first().click(); });
await page.locator(".detail-head").waitFor(); await page.waitForTimeout(600);
await snap("detail");
await page.evaluate(() => scrollTo(0, 700)); await snap("detail2");

// Wischen (Bild mitten in der Geste)
const cdp = await ctx.newCDPSession(page);
await top();
await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 100, y: 400 }] });
for (let i = 1; i <= 6; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 100 + i * 22, y: 400 }] }); await page.waitForTimeout(16); }
await snap("swipe");
await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await page.waitForTimeout(600);
await page.getByRole("button", { name: "Ich", exact: true }).click(); await page.locator(".account").waitFor(); await page.locator(".account").scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await snap("account");
await page.getByRole("button", { name: /Feed/ }).click(); await page.locator(".card").first().waitFor(); await top(); await snap("feed");
await page.getByRole("button", { name: /Woche/ }).click(); await page.waitForTimeout(800); await top(); await snap("week");
await page.getByRole("button", { name: /Mitglieder/ }).click(); await page.locator(".members").waitFor(); await top(); await snap("members");

// Verlaeufe einer VO2max-Fahrt
await page.getByRole("button", { name: "Ich", exact: true }).click(); await page.locator(".my-rides").waitFor();
await page.locator(".my-rides input").first().fill("VO2"); await page.waitForTimeout(600);
await page.locator(".my-ride").first().click(); await page.locator(".detail-head").waitFor();
await page.locator(".ride-chart").first().waitFor({ timeout: 5000 });
await top(); await snap("vdetail");
await scrollTo(".curves-card"); await snap("curves");
{ const bx = await page.locator(".ride-chart").first().boundingBox();
  await page.locator(".ride-chart").first().dispatchEvent("pointermove", { clientX: bx.x + bx.width * 0.47, clientY: bx.y + 30 }); }
await snap("curves-touch");
// Lange Ausfahrt (3 h): alle Dauern bis 180 min und HF-Verteilung
await page.getByRole("button", { name: "Ich", exact: true }).click(); await page.locator(".my-rides").waitFor();
await page.locator(".my-rides input").first().fill("Seenland"); await page.waitForTimeout(600);
await page.locator(".my-ride").first().click(); await page.locator(".detail-head").waitFor(); await page.waitForTimeout(500);
await scrollTo(".card:has(.curve)"); await snap("efforts");
await scrollTo(".hr-zones"); await snap("hrzones");

// Collagen: Handy-Bilder nebeneinander
const comp = await (await browser.newContext({ viewport: { width: 1520, height: 860 }, deviceScaleFactor: 1 })).newPage();
const collage = async (file, names) => {
  await comp.setContent(`<html><body style="margin:0;background:#0b1220;display:flex;gap:28px;justify-content:center;align-items:center;height:860px">${names.map((n) => `<img src="data:image/png;base64,${P[n]}" style="height:812px;border-radius:26px;box-shadow:0 8px 30px #0008">`).join("")}</body></html>`);
  await comp.waitForTimeout(300);
  const w = await comp.evaluate(() => Math.min(1520, document.body.scrollWidth));
  await comp.screenshot({ path: join(out, `${file}.jpg`), type: "jpeg", quality: 84, clip: { x: 0, y: 0, width: 1520, height: 860 } });
};
await collage("community-web", ["feed", "week", "members"]);
await collage("community-web-home", ["home", "streak", "fitness"]);
await collage("community-web-details", ["rides", "detail", "detail2"]);
await collage("community-web-streak", ["streak", "me", "account"]);
await collage("community-web-plan", ["home", "plan", "reminder"]);
await collage("community-web-stats", ["stats", "bests", "me"]);
await collage("community-web-navigation", ["weekday", "swipe", "account"]);
await collage("community-web-hr", ["efforts", "hrzones", "weekhr"]);
await collage("community-web-curves", ["vdetail", "curves", "curves-touch"]);
console.log("Fehler:", JSON.stringify(errs.slice(0, 5)), "Extern:", JSON.stringify(external.slice(0, 3)));
await browser.close();
process.exit(errs.length || external.length ? 1 : 0);
