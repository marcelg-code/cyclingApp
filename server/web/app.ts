import { KNOWLEDGE_GROUPS, knowledgeTopic, searchKnowledge, topicLabel, type KnowledgeBlock, type KnowledgeTopic } from "../../packages/core/src/knowledge";
import { FORM_LABELS, fmtForm, fmtPmc, formState, type FormState } from "../../packages/core/src/pmc";
import { pmcFromDays, weekSummary } from "../../packages/core/src/statsSeries";
import { downsample, unpackCurves, type RideCurves } from "../../packages/core/src/rideCurves";
import { encodeFitRide, fitSubSportFor } from "../../packages/core/src/fit";
import { FOCUS_LABEL, KIND_LABEL, STATE_ICON, STATE_LABEL, agendaHeadline, agendaNote, planAgenda, planIcs, ymdOf, type AgendaItem, type PlanDigest } from "../../packages/core/src/planAgenda";
import { powerZone } from "../../packages/core/src/zones";
import { weekStreakInfo } from "../../packages/core/src/streak";
import { riderBust, type Shape } from "../../packages/core/src/avatarArt";
import type { RiderLook } from "../../packages/core/src/avatar";
import { avgNonZero, bandPath, clock as rideClock, fitAxis, linePath, timeTicks } from "./charts";
import { bestSince, canGoBack, HOME, isRoot, lockAxis, pairingFromHash, parentRoute, readNav, ridesByDay, sameRoute, swipeCommits, swipeOffset, tabMode, type NavState, type Route, type View } from "./ui";
/**
 * RideApp Community – Web-Ansicht fuer Handy und Browser (nur lesen).
 * Spricht nur mit dem eigenen Server (`/web/api/*`, CSP connect-src 'self'). Der Zugang liegt im HttpOnly-Cookie –
 * dieses Skript sieht ihn nie. Alle Inhalte werden als Text eingesetzt (kein innerHTML).
 */

// ---------- Typen (Antworten des Servers) ----------
interface Avatar { style?: "emoji" | "initials" | "rider"; emoji?: string; color: string; rider?: RiderLook }
interface Author { publicId: string; displayName: string; avatar: Avatar; level: number }
interface Activity {
  clientId: string; startedAt: number; name: string; category: string; kind: "indoor" | "outdoor" | "import"; app?: string;
  durationSec: number; distanceKm: number; gainM: number; avgPower: number; np: number; tss: number; drops: number; avgHr?: number; wkg?: number;
}
interface Achievement { key: string; at: number; kind: string; icon: string; title: string; detail?: string }
type FeedItem = { type: "activity"; at: number; author: Author; activity: Activity; details?: boolean } | { type: "achievement"; at: number; author: Author; achievement: Achievement };
interface Rank { author: Author; value: number }
interface Dashboard {
  weekStart: number; members: number; activeMembers: number; me: Author;
  totals: { rides: number; hours: number; km: number; gainM: number };
  leaderboard: { hours: Rank[]; km: Rank[]; tss: Rank[] };
  recentAchievements: { author: Author; achievement: Achievement }[];
}
interface Effort { sec: number; watts: number | null; best90: number | null }
interface RideDetail extends Omit<Activity, "drops" | "wkg"> {
  workKj: number; maxPower: number; if: number; avgSpeed: number; avgCadence?: number; maxHr?: number; hrZones?: number[]; powerEstimated?: boolean; zones: number[]; efforts: Effort[];
}
interface MyRide { clientId: string; startedAt: number; name: string; category: string; kind: Activity["kind"]; app?: string; durationSec: number; distanceKm: number;
  gainM: number; avgPower: number; np: number; tss: number; if?: number; zones?: number[]; shared: boolean; prs: number }
interface Member extends Author { joinedAt: number; isMe: boolean; admin?: boolean; following: boolean; week: { rides: number; hours: number; km: number }; total: { rides: number } }

class ApiError extends Error { constructor(readonly status: number, message: string) { super(message); } }

// ---------- Server ----------
async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? "GET", credentials: "same-origin", cache: "no-store", redirect: "error",
      headers: { Accept: "application/json", ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}) },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
  } catch { throw new ApiError(0, "Keine Verbindung zum Server"); }
  let body: unknown = {};
  try { body = await res.json(); } catch { /* leer */ }
  if (!res.ok) {
    const msg = (body as { error?: unknown }).error;
    throw new ApiError(res.status, typeof msg === "string" ? msg.slice(0, 200) : `Fehler ${res.status}`);
  }
  return body as T;
}

// ---------- DOM-Hilfen (nur Text, nie HTML) ----------
type Child = Node | string | number | null | undefined | false;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string | boolean | undefined> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k === "class") el.className = String(v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(typeof c === "number" ? String(c) : c);
  return el;
}
const on = <T extends HTMLElement>(el: T, ev: string, fn: (e: Event) => void): T => { el.addEventListener(ev, fn); return el; };

// ---------- Formatierung ----------
const nf = new Map<number, Intl.NumberFormat>();
const num = (v: number, d = 0) => { let f = nf.get(d); if (!f) { f = new Intl.NumberFormat("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d }); nf.set(d, f); } return f.format(v); };
const dur = (sec: number) => { const m = Math.round(sec / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")} h`; };
function ago(t: number): string {
  const m = Math.round((Date.now() - t) / 60_000);
  if (m < 1) return "gerade eben";
  if (m < 60) return `vor ${m} min`;
  const hrs = Math.round(m / 60);
  if (hrs < 24) return `vor ${hrs} h`;
  return new Date(t).toLocaleDateString("de-DE", { day: "numeric", month: "short" });
}
function dayLabel(t: number): string {
  const d = new Date(t), today = new Date();
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(today) - start(d)) / 86_400_000);
  if (diff === 0) return "Heute";
  if (diff === 1) return "Gestern";
  return d.toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });
}

const CATEGORY: Record<string, [string, string]> = {
  recovery: ["Erholung", "#6f7787"], endurance: ["Grundlage", "#3da5ff"], tempo: ["Tempo", "#33d17a"], sweetspot: ["Sweet Spot", "#a8d936"],
  threshold: ["Schwelle", "#f6d32d"], vo2max: ["VO2max", "#ff8519"], anaerobic: ["Anaerob/Sprint", "#e5304a"], ftptest: ["FTP-Test", "#c45bff"], mixed: ["Gemischt", "#8d99b3"],
};
const HEX = /^#[0-9a-fA-F]{6}$/;
const safeColor = (c: string | undefined, fallback = "#3da5ff") => (c && HEX.test(c) ? c : fallback);

let artNo = 0;
/** Gezeichneter Fahrer – dieselbe Zeichnung wie in der App (Trikot, Brille, Helm) */
function riderEl(look: RiderLook, color: string, size: number): SVGSVGElement {
  const art = riderBust({ ...look, helmet: safeColor(look.helmet), jersey: safeColor(look.jersey), accent: safeColor(look.accent), skin: safeColor(look.skin, "#eac0a2") }, color), id = `av${++artNo}`;
  const draw = (x: Shape): SVGElement => sv(x.t, { ...Object.fromEntries(Object.entries(x.a).map(([k, v]) => [k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`), v])), ...(x.clip ? { "clip-path": `url(#${id}-${x.clip})` } : {}) }, ...(x.c ?? []).map(draw));
  return sv("svg", { viewBox: art.viewBox, width: size, height: size }, sv("defs", {}, ...Object.entries(art.clips).map(([k, x]) => sv("clipPath", { id: `${id}-${k}` }, draw(x)))), ...art.shapes.map(draw));
}
function avatarEl(a: Author, size = 40): HTMLElement {
  const av = a.avatar ?? { color: "#3da5ff" };
  if (av.style === "rider" && av.rider) {
    const el = h("span", { class: "avatar drawn", "aria-hidden": "true" }, riderEl(av.rider, safeColor(av.color), size));
    el.style.width = el.style.height = `${size}px`;
    return el;
  }
  const bg = safeColor(av.color);
  const initials = a.displayName.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]!.toUpperCase()).join("") || "?";
  const content = av.style !== "initials" && av.emoji ? av.emoji : initials;
  const el = h("span", { class: "avatar", "aria-hidden": "true" }, content);
  el.style.setProperty("--av", bg);
  el.style.width = el.style.height = `${size}px`;
  el.style.fontSize = `${Math.round(size * (content === initials ? 0.4 : 0.5))}px`;
  return el;
}

// ---------- Zustand ----------
const state = {
  me: null as Author | null,
  /** „Ich“ ist der Start-Bereich (Woche, Fitness & Form, Statistik, Fahrten) */
  view: HOME.view as View,
  scope: "all" as "all" | "following",
  board: "hours" as "hours" | "km" | "tss",
  loadedAt: 0,
  /** geoeffnete Fahrt-Details (Unteransicht); zurueck fuehrt zum vorherigen Reiter */
  detail: null as { publicId: string; clientId: string } | null,
  /** Zeitraum der persoenlichen Statistik */
  range: "all" as "all" | "90" | "7",
  /** Aktualisieren ohne Lade-Platzhalter (Wischen/↻): alter Inhalt bleibt, bis die neuen Daten da sind */
  quiet: false,
  /** Wissen-Seite: undefined = zu, null = offen ohne Thema, sonst Thema-ID */
  info: undefined as string | null | undefined,
  infoQuery: "",
  /** Wochenkarte: 0 = diese Woche, −1 = letzte Woche … */
  weekOffset: 0,
  /** Wochenkarte: aufgeklappter Tag (mehrere Fahrten) */
  weekDay: null as string | null,
  /** Fitness-Verlauf in Tagen */
  pmcDays: 42 as 42 | 90 | 365,
  /** Filter und Sortierung der eigenen Fahrten (bleiben beim Oeffnen einer Fahrt erhalten) */
  rides: { q: "", kind: "all" as "all" | "indoor" | "outdoor", cat: "", dur: "", load: "", sort: "new" as RideSort, shown: 40 },
};
const root = () => document.getElementById("app")!;

function render(...nodes: Node[]) { root().replaceChildren(...nodes); }
/** Lade-Platzhalter – beim stillen Aktualisieren nicht (sonst flackert die Seite) */
function loading(node: Node) { if (!state.quiet) shell(node); }
function errorBox(e: unknown) { return h("div", { class: "notice bad", role: "alert" }, (e as Error).message || "Fehler"); }

// ---------- Navigation (Browser-Verlauf: Zurueck-Taste, Wischen, Alt+←) ----------
const route = (): Route => ({ view: state.view, detail: state.detail, ...(state.info !== undefined ? { info: state.info } : {}) });
function applyRoute(r: Route) { state.view = r.view; state.detail = r.detail; state.info = r.info; }
/** Tiefe des aktuellen Eintrags im Verlauf der Web-Ansicht (0 = erster Eintrag) */
let depth = 0;
/** nach dem Rendern: Scrollposition (Zurueck) bzw. Ueberschrift fokussieren (neue Seite) */
let restoreY: number | null = null, focusHeading = false;
/** Zurueck: Daten aus dem Zwischenspeicher zeigen (kein Neuladen, kein Flackern) */
let cacheOk = false, pendingCache = false, forceHome = false;
const nav = (): NavState => ({ r: route(), depth });
function saveScroll() { const s = readNav(history.state); if (s) history.replaceState({ ...s, y: Math.round(window.scrollY) }, ""); }
function go(r: Route, mode: "push" | "replace" = "push") {
  if (sameRoute(r, route()) && mode === "push") return;
  saveScroll();
  if (mode === "push") depth++;
  applyRoute(r);
  if (mode === "push") history.pushState(nav(), ""); else history.replaceState(nav(), "");
  restoreY = 0; focusHeading = true;
  void show();
}
/** Eine Ebene zurueck – ueber den Verlauf, damit Browser-Zurueck und Wischen dasselbe tun */
function goBack() {
  const parent = parentRoute(route());
  if (!parent) return;
  if (depth > 0) history.back();
  else go(parent, "replace");
}
function goHome() {
  if (depth > 0) { forceHome = true; history.go(-depth); }
  else go(HOME, "replace");
}
addEventListener("popstate", (e) => {
  if (!state.me) return;
  const s = readNav(e.state);
  depth = s?.depth ?? 0;
  if (forceHome || !s) {
    forceHome = false;
    if (!s || !sameRoute(s.r, HOME)) history.replaceState({ r: HOME, depth }, "");
    applyRoute(HOME); restoreY = s && sameRoute(s.r, HOME) ? s.y ?? 0 : 0;
  } else { applyRoute(s.r); restoreY = s.y ?? 0; }
  pendingCache = true;
  void show();
});
/** GET mit Zwischenspeicher: beim Zurueckgehen die zuletzt geladenen Daten zeigen (max. 10 min alt) */
const cache = new Map<string, { at: number; data: unknown }>();
async function getCached<T>(path: string): Promise<T> {
  const c = cache.get(path);
  if (cacheOk && c && Date.now() - c.at < 600_000) return c.data as T;
  const data = await api<T>(path);
  cache.set(path, { at: Date.now(), data });
  return data;
}

// ---------- Anmelden ----------
/** Code einloesen und die Startseite zeigen; Fehler (abgelaufen, falsch) gehen an den Aufrufer */
async function login(code: string) {
  state.me = (await api<{ me: Author }>("/web/api/login", { method: "POST", body: { code } })).me;
  applyRoute(HOME); history.replaceState(nav(), ""); void show();
}
function loginView(prefill = "", err?: string) {
  const input = h("input", { id: "code", name: "code", autocomplete: "one-time-code", autocapitalize: "characters", spellcheck: "false", inputmode: "text",
    maxlength: "12", placeholder: "XXXX-XXXX", required: true, "aria-describedby": "code-hint" }) as HTMLInputElement;
  input.value = prefill;
  const btn = h("button", { class: "btn primary", type: "submit" }, "Anmelden");
  const msg = h("div", { role: "status" }, err ? h("div", { class: "notice bad" }, err) : null);
  const form = on(h("form", { class: "login", novalidate: true },
    h("label", { for: "code" }, "Kopplungscode"), input, btn, msg), "submit", (e) => {
    e.preventDefault();
    const code = input.value.trim();
    if (!/^[0-9A-Za-z]{4}-?[0-9A-Za-z]{4}$/.test(code)) { msg.replaceChildren(h("div", { class: "notice bad" }, "Der Code hat 8 Zeichen, z. B. K7QM-2XHT.")); return; }
    btn.setAttribute("disabled", ""); btn.textContent = "Melde an …";
    login(code).catch((er: Error) => { msg.replaceChildren(h("div", { class: "notice bad" }, er.message)); btn.removeAttribute("disabled"); btn.textContent = "Anmelden"; });
  });
  render(h("main", { class: "center" },
    h("div", { class: "card login-card" },
      h("img", { src: "/web/icon.svg", alt: "", width: "56", height: "56" }),
      h("h1", {}, "RideApp Community"),
      h("p", { class: "muted" }, "Sieh dir unterwegs an, was in deiner Community los ist."),
      form,
      h("ol", { id: "code-hint", class: "steps muted" },
        h("li", {}, "RideApp am Rechner öffnen"),
        h("li", {}, "Profil → Einstellungen → Community → „Handy verbinden“"),
        h("li", {}, "Den QR-Code mit der Kamera scannen – oder den Code hier eingeben (10 Minuten gültig)")),
      h("p", { class: "muted small" }, "Nur lesen. Teilen, Folgen und Einstellungen gehen in der Desktop-App."))));
  if (!prefill) input.focus();
}

// ---------- Rahmen ----------
function shell(content: Node) {
  const tabs: [View, string, string][] = [["home", "Home", "🏠"], ["me", "Ich", "🚴"], ["feed", "Feed", "📰"], ["week", "Woche", "🏆"], ["members", "Mitglieder", "👥"]];
  const nav = h("nav", { class: "tabs", "aria-label": "Bereiche" },
    ...tabs.map(([id, label, icon]) => on(h("button", { class: state.view === id ? "tab on" : "tab", "aria-current": state.view === id ? "page" : undefined, type: "button" },
      h("span", { "aria-hidden": "true" }, icon), h("span", {}, label)), "click", () => switchTab(id))));
  const refreshBtn = on(h("button", { class: "btn ghost sm", type: "button", "aria-label": "Aktualisieren", title: "Aktualisieren (oder nach unten wischen)" }, "↻"), "click", () => void refresh());
  render(
    h("header", { class: "top" },
      h("span", { class: "brand" }, h("img", { src: "/web/icon.svg", alt: "", width: "26", height: "26" }), "RideApp"),
      h("span", { class: "spacer" }),
      on(h("button", { class: `btn ghost sm${state.info !== undefined ? " on" : ""}`, type: "button", "aria-label": "Wissen: Kennzahlen erklärt", title: "Wissen: Kennzahlen erklärt" }, "ⓘ"), "click", () => openInfo(null)),
      refreshBtn,
      state.me ? on(h("button", { class: "me", type: "button", "aria-label": `${state.me.displayName} – zu „Ich“ (deine Fahrten)`, title: "Zu „Ich“" }, avatarEl(state.me, 30), h("span", { class: "me-name" }, state.me.displayName)), "click", () => switchTab("me")) : null),
    h("main", { class: "content" }, content),
    nav);
}

function switchTab(id: View) {
  const mode = tabMode(route(), id);
  if (mode === "top") window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  else if (mode === "root") goHome();
  else go({ view: id, detail: null }, mode);
}
/** Zugang gesperrt (Handy-Ansicht fuer den Kreis aus oder pausiert): dieses Geraet trotzdem abmelden koennen */
function blockedLogout(e: unknown): HTMLElement | null {
  return e instanceof ApiError && e.status === 403 ? on(h("button", { class: "btn ghost", type: "button" }, "Dieses Handy abmelden"), "click", logout) : null;
}

function logout() {
  if (!confirm("Dieses Gerät abmelden?")) return;
  api("/web/api/logout", { method: "POST", body: {} }).catch(() => {}).finally(() => { state.me = null; cache.clear(); loginView(); });
}

// ---------- Feed ----------
function activityCard(i: Extract<FeedItem, { type: "activity" }>) {
  const a = i.activity;
  const [catLabel, catColor] = CATEGORY[a.category] ?? CATEGORY.mixed!;
  const kind = a.kind === "outdoor" ? "Outdoor" : a.kind === "import" ? (a.app ?? "Import") : "Indoor";
  const kpis: [string, string][] = [["Dauer", dur(a.durationSec)], ["Strecke", `${num(a.distanceKm, 1)} km`]];
  if (a.gainM > 0) kpis.push(["Höhe", `${num(a.gainM)} Hm`]);
  if (a.avgPower > 0) kpis.push(["Ø Leistung", `${num(a.avgPower)} W`]);
  if (a.tss > 0) kpis.push(["TSS", num(a.tss)]);
  if (a.avgHr) kpis.push(["Ø HF", `${num(a.avgHr)} bpm`]);
  if (a.wkg) kpis.push(["W/kg", num(a.wkg, 2)]);
  const card = h("article", { class: "card ride" },
    h("div", { class: "who" }, avatarEl(i.author), h("div", {}, h("b", {}, i.author.displayName), h("div", { class: "muted small" }, `${ago(a.startedAt)} · ${kind}`)),
      a.drops > 0 ? h("span", { class: "drops", title: "Schweißtropfen" }, `💧 ${num(a.drops)}`) : null),
    h("h3", {}, a.name),
    h("span", { class: "chip" }, catLabel),
    h("dl", { class: "kpis" }, ...kpis.map(([k, v]) => h("div", {}, h("dt", {}, k), h("dd", {}, v)))),
    i.details ? on(h("button", { class: "btn sm details-btn", type: "button" }, "Details ›"), "click", () => openDetail(i.author.publicId, a.clientId)) : null);
  card.style.setProperty("--cat", catColor);
  // ganze Kachel antippbar (der Knopf bleibt fuer Tastatur/Screenreader)
  if (i.details) { card.classList.add("tap"); on(card, "click", (e) => { if (!(e.target as Element).closest("button")) openDetail(i.author.publicId, a.clientId); }); }
  return card;
}
function achievementCard(i: Extract<FeedItem, { type: "achievement" }>) {
  const a = i.achievement;
  return h("article", { class: "card ach" },
    h("span", { class: "ach-icon", "aria-hidden": "true" }, a.icon),
    h("div", {}, h("div", { class: "small muted" }, h("b", {}, i.author.displayName), ` · ${ago(a.at)}`), h("b", { class: "ach-title" }, a.title), a.detail ? h("div", { class: "muted small" }, a.detail) : null));
}

async function feedView() {
  const scopeBtns = h("div", { class: "seg", role: "radiogroup", "aria-label": "Feed" },
    ...([["all", "Alle"], ["following", "Gefolgt"]] as const).map(([id, label]) => on(h("button", { type: "button", role: "radio", "aria-checked": String(state.scope === id), class: state.scope === id ? "on" : "" }, label),
      "click", () => { state.scope = id; void show(); })));
  const list = h("div", { class: "feed" }, h("p", { class: "muted" }, "Lade …"));
  const page = h("section", {}, h("div", { class: "head" }, h("h2", {}, "Feed"), scopeBtns), list);
  loading(page);
  let lastDay = "";
  const append = (items: FeedItem[], target: HTMLElement) => {
    for (const it of items) {
      const d = dayLabel(it.at);
      if (d !== lastDay) { target.append(h("h4", { class: "day" }, d)); lastDay = d; }
      target.append(it.type === "activity" ? activityCard(it) : achievementCard(it));
    }
  };
  const load = async (before?: number) => {
    const path = `/web/api/feed?scope=${state.scope}${before ? `&before=${before}` : ""}`;
    const r = before ? await api<{ items: FeedItem[] }>(path) : await getCached<{ items: FeedItem[] }>(path);
    return r.items;
  };
  const items = await load();
  list.replaceChildren();
  if (state.quiet) shell(page);
  if (!items.length) {
    list.append(h("div", { class: "card empty" }, h("p", {}, state.scope === "following" ? "Noch nichts von Leuten, denen du folgst." : "Noch keine Fahrten in der Community."),
      h("p", { class: "muted small" }, state.scope === "following" ? "Folgen geht in der Desktop-App unter Community → Mitglieder." : "Geteilte Fahrten erscheinen hier, sobald jemand das Teilen in RideApp einschaltet.")));
    return;
  }
  append(items, list);
  if (items.length >= 30) {
    let oldest = items[items.length - 1]!.at;
    const more = on(h("button", { class: "btn more", type: "button" }, "Ältere laden"), "click", () => {
      more.setAttribute("disabled", "");
      load(oldest).then((next) => {
        more.remove();
        append(next, list);
        if (next.length >= 30) { oldest = next[next.length - 1]!.at; more.removeAttribute("disabled"); list.append(more); }
      }).catch((e) => { more.removeAttribute("disabled"); list.append(errorBox(e)); });
    });
    list.append(more);
  }
}

// ---------- Woche ----------
async function weekView() {
  loading(h("p", { class: "muted" }, "Lade …"));
  const d = await getCached<Dashboard>("/web/api/dashboard");
  const tile = (label: string, value: string) => h("div", { class: "tile" }, h("span", { class: "muted small" }, label), h("b", {}, value));
  const unit = state.board === "hours" ? " h" : state.board === "km" ? " km" : "";
  const fmt = (v: number) => state.board === "hours" ? num(v, 1) : num(v);
  const rows = d.leaderboard[state.board];
  const podium = rows.slice(0, 3);
  const order = [1, 0, 2].filter((i) => podium[i]);
  const boardBtns = h("div", { class: "seg", role: "radiogroup", "aria-label": "Bestenliste nach" },
    ...([["hours", "Stunden"], ["km", "km"], ["tss", "TSS"]] as const).map(([id, label]) => on(h("button", { type: "button", role: "radio", "aria-checked": String(state.board === id), class: state.board === id ? "on" : "" }, label),
      "click", () => { state.board = id; void show(); })));
  const from = new Date(d.weekStart).toLocaleDateString("de-DE", { day: "numeric", month: "long" });
  shell(h("section", {},
    h("div", { class: "head" }, h("h2", {}, "Diese Woche"), h("span", { class: "muted small" }, `seit Montag, ${from}`)),
    h("div", { class: "tiles" }, tile("Kilometer", num(d.totals.km)), tile("Stunden", num(d.totals.hours, 1)), tile("Fahrten", num(d.totals.rides)), tile("Höhenmeter", num(d.totals.gainM))),
    h("p", { class: "muted small" }, `${d.activeMembers} von ${d.members} Mitgliedern diese Woche aktiv`),
    h("div", { class: "head" }, h("h2", {}, "Bestenliste"), boardBtns),
    rows.length === 0 ? h("div", { class: "card empty" }, h("p", { class: "muted" }, "Diese Woche ist noch niemand gefahren – oder es wurde nichts geteilt.")) :
      h("div", {},
        h("div", { class: "podium", "aria-label": "Podium" }, ...order.map((i) => {
          const r = podium[i]!;
          return h("div", { class: `step p${i + 1}` }, avatarEl(r.author, i === 0 ? 52 : 42), h("b", {}, r.author.displayName), h("span", { class: "muted small" }, `${fmt(r.value)}${unit}`),
            h("div", { class: "block" }, String(i + 1)));
        })),
        h("ol", { class: "board" }, ...rows.map((r, i) => h("li", { class: r.author.publicId === d.me.publicId ? "mine" : "" },
          h("span", { class: "rank" }, String(i + 1)), avatarEl(r.author, 28), h("span", { class: "name" }, r.author.displayName), h("b", {}, `${fmt(r.value)}${unit}`))))),
    d.recentAchievements.length ? h("div", {}, h("h2", {}, "Erfolge der letzten 14 Tage"),
      h("div", { class: "feed" }, ...d.recentAchievements.map((x) => achievementCard({ type: "achievement", at: x.achievement.at, author: x.author, achievement: x.achievement })))) : null));
}

// ---------- Mitglieder ----------
async function membersView() {
  loading(h("p", { class: "muted" }, "Lade …"));
  const { members } = await getCached<{ members: Member[] }>("/web/api/members");
  shell(h("section", {},
    h("div", { class: "head" }, h("h2", {}, `Mitglieder (${members.length})`)),
    h("div", { class: "members" }, ...members.map((m) => h("article", { class: "card member" },
      avatarEl(m, 44),
      h("div", { class: "grow" },
        h("div", {}, h("b", {}, m.displayName), m.isMe ? h("span", { class: "chip me-chip" }, "Du") : null, m.admin ? h("span", { class: "chip admin-chip", title: "Verwaltet die Community" }, "Admin") : null, m.following ? h("span", { class: "chip" }, "Gefolgt") : null),
        h("div", { class: "muted small" }, `Level ${m.level} · ${m.total.rides} ${m.total.rides === 1 ? "Fahrt" : "Fahrten"} geteilt`),
        h("div", { class: "small" }, m.week.rides ? `Diese Woche: ${m.week.rides} × · ${num(m.week.hours, 1)} h · ${num(m.week.km)} km` : "Diese Woche noch keine Fahrt"))))),
    h("p", { class: "muted small" }, "Folgen und „Gemeinsam fahren“ gehen in der Desktop-App.")));
}

// ---------- Ich: eigene Fahrten mit Details ----------
function openDetail(publicId: string, clientId: string) { go({ view: state.view, detail: { publicId, clientId } }); }
const kindLabel = (k: Activity["kind"], app?: string) => (k === "outdoor" ? "Outdoor" : k === "import" ? (app ?? "Import") : "Indoor");

function myRideCard(me: Author, r: MyRide) {
  const [catLabel, catColor] = CATEGORY[r.category] ?? CATEGORY.mixed!;
  const card = on(h("button", { class: "card ride my-ride", type: "button", "aria-label": `${r.name} – Details` },
    h("div", { class: "row" }, h("b", {}, r.name), h("span", { class: "spacer" }), r.prs > 0 ? h("span", { class: "chip pr", title: "Neue 90-Tage-Bestwerte", "aria-label": `${r.prs} neue 90-Tage-Bestwerte` }, `⭐ ${r.prs} neu`) : null),
    h("div", { class: "muted small" }, `${new Date(r.startedAt).toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "short" })} · ${kindLabel(r.kind, r.app)} · ${catLabel}${r.shared ? " · geteilt" : ""}`),
    h("div", { class: "mini" }, dur(r.durationSec), r.distanceKm > 0 ? ` · ${num(r.distanceKm, 1)} km` : "", r.avgPower ? ` · Ø ${num(r.avgPower)} W` : "", r.tss ? ` · ${num(r.tss)} TSS` : "", r.if ? ` · IF ${num(r.if, 2)}` : ""),
    zoneBar(r.zones, "mini-zones")),
    "click", () => openDetail(me.publicId, r.clientId));
  card.style.setProperty("--cat", catColor);
  return card;
}

/** Gestapelter Balken der Zeit je Leistungszone (Z1–Z7); nichts, wenn keine Leistungsdaten */
function zoneBar(zones: number[] | undefined, cls = ""): HTMLElement | null {
  const total = zones?.reduce((a, b) => a + b, 0) ?? 0;
  if (!zones || total <= 0) return null;
  const top = zones.map((z, i) => [z, i] as const).filter(([z]) => z / total >= 0.05).sort((a, b) => b[0] - a[0]).slice(0, 3);
  const bar = h("div", { class: `zone-stack ${cls}`, role: "img", "aria-label": `Zonen: ${top.map(([z, i]) => `Z${i + 1} ${num((z / total) * 100)} %`).join(", ")}` },
    ...zones.map((z, i) => { if (z <= 0) return null; const seg = h("span", { class: `z z${i + 1}` }); seg.style.flexGrow = String(z / total); return seg; }));
  return bar;
}

// ---------- Ich: Filter und Sortierung der eigenen Fahrten ----------
type RideSort = "new" | "old" | "long" | "tss" | "if" | "km" | "watt";
const SORTS: [RideSort, string][] = [["new", "Neueste zuerst"], ["old", "Älteste zuerst"], ["long", "Längste Dauer"], ["tss", "Höchster TSS"],
  ["if", "Höchste IF"], ["km", "Weiteste Strecke"], ["watt", "Höchste Ø Leistung"]];
const DURS: [string, string, number, number][] = [["", "Jede Dauer", 0, Infinity], ["s", "bis 45 min", 0, 2700], ["m", "45–90 min", 2700, 5400], ["l", "90 min – 3 h", 5400, 10800], ["xl", "über 3 h", 10800, Infinity]];
const LOADS: [string, string, number, number][] = [["", "Jede Belastung", -1, Infinity], ["1", "leicht (< 50 TSS)", -1, 50], ["2", "mittel (50–100)", 50, 100], ["3", "hart (100–150)", 100, 150], ["4", "sehr hart (> 150)", 150, Infinity]];
const SORT_KEY: Record<RideSort, (r: MyRide) => number> = {
  new: (r) => -r.startedAt, old: (r) => r.startedAt, long: (r) => -r.durationSec, tss: (r) => -(r.tss || 0), if: (r) => -(r.if ?? 0), km: (r) => -r.distanceKm, watt: (r) => -(r.avgPower || 0),
};
/** Filter anwenden und sortieren (rein, fuer die Liste) */
function filterRides(rides: MyRide[], f: typeof state.rides): MyRide[] {
  const q = f.q.trim().toLowerCase();
  const d = DURS.find(([id]) => id === f.dur) ?? DURS[0]!, l = LOADS.find(([id]) => id === f.load) ?? LOADS[0]!;
  const out = rides.filter((r) =>
    (!q || r.name.toLowerCase().includes(q) || (CATEGORY[r.category]?.[0] ?? "").toLowerCase().includes(q)) &&
    (f.kind === "all" || (f.kind === "outdoor" ? r.kind === "outdoor" : r.kind !== "outdoor")) &&
    (!f.cat || r.category === f.cat) &&
    r.durationSec >= d[2] && r.durationSec < d[3] &&
    (r.tss || 0) > l[2] && (r.tss || 0) <= l[3]);
  const key = SORT_KEY[f.sort];
  return out.sort((a, b) => key(a) - key(b) || b.startedAt - a.startedAt);
}
const filterActive = (f: typeof state.rides) => !!(f.q.trim() || f.kind !== "all" || f.cat || f.dur || f.load);

function ridesSection(me: Author, rides: MyRide[]): HTMLElement {
  const f = state.rides;
  const list = h("div", { class: "feed" });
  const count = h("span", { class: "muted small", role: "status" });
  const select = (label: string, value: string, opts: [string, string][], set: (v: string) => void) =>
    on(h("select", { "aria-label": label, class: value ? "on" : "" }, ...opts.map(([v, t]) => { const o = h("option", { value: v }, t); if (v === value) o.selected = true; return o; })) as HTMLSelectElement,
      "change", (e) => { set((e.target as HTMLSelectElement).value); f.shown = 40; draw(); });
  const cats = [...new Set(rides.map((r) => r.category))].sort((a, b) => (CATEGORY[a]?.[0] ?? a).localeCompare(CATEGORY[b]?.[0] ?? b, "de"));
  const controls = h("div", { class: "ride-filter" });
  const drawControls = () => {
    const search = on(h("input", { type: "search", placeholder: "Fahrt suchen …", "aria-label": "Fahrten nach Name suchen", value: f.q }) as HTMLInputElement,
      "input", (e) => { f.q = (e.target as HTMLInputElement).value; f.shown = 40; draw(); });
    const kind = h("div", { class: "seg", role: "radiogroup", "aria-label": "Art" },
      ...([["all", "Alle"], ["indoor", "Indoor"], ["outdoor", "Outdoor"]] as const).map(([id, label]) => on(h("button", { type: "button", role: "radio", "aria-checked": String(f.kind === id), class: f.kind === id ? "on" : "" }, label),
        "click", () => { f.kind = id; f.shown = 40; drawControls(); draw(); })));
    controls.replaceChildren(
      h("div", { class: "filter-row" }, search, kind),
      h("div", { class: "filter-row selects" },
        select("Trainingsart", f.cat, [["", "Alle Trainingsarten"], ...cats.map((c): [string, string] => [c, CATEGORY[c]?.[0] ?? c])], (v) => (f.cat = v)),
        select("Dauer", f.dur, DURS.map(([id, t]) => [id, t]), (v) => (f.dur = v)),
        select("Belastung", f.load, LOADS.map(([id, t]) => [id, t]), (v) => (f.load = v)),
        select("Sortierung", f.sort, SORTS, (v) => (f.sort = v as RideSort))));
  };
  const draw = () => {
    const hits = filterRides(rides, f);
    count.replaceChildren(filterActive(f) ? `${hits.length} von ${rides.length} Fahrten` : `${rides.length} ${rides.length === 1 ? "Fahrt" : "Fahrten"}`,
      filterActive(f) ? on(h("button", { class: "link-btn", type: "button" }, "Filter zurücksetzen"), "click", () => { Object.assign(f, { q: "", kind: "all", cat: "", dur: "", load: "", shown: 40 }); drawControls(); draw(); }) : "");
    list.replaceChildren();
    if (!hits.length) { list.append(h("div", { class: "card empty" }, h("p", { class: "muted" }, "Keine Fahrt passt zu diesen Filtern."))); return; }
    const byDate = f.sort === "new" || f.sort === "old";
    let lastMonth = "";
    for (const r of hits.slice(0, f.shown)) {
      if (byDate) {
        const m = new Date(r.startedAt).toLocaleDateString("de-DE", { month: "long", year: "numeric" });
        if (m !== lastMonth) { list.append(h("h4", { class: "day" }, m)); lastMonth = m; }
      }
      list.append(myRideCard(me, r));
    }
    if (hits.length > f.shown) list.append(on(h("button", { class: "btn more", type: "button" }, `Weitere ${Math.min(40, hits.length - f.shown)} anzeigen`), "click", () => { f.shown += 40; draw(); }));
  };
  drawControls();
  draw();
  return h("section", { class: "my-rides" }, h("div", { class: "head" }, h("h2", {}, "Meine Fahrten"), h("span", { class: "muted small" }, "nur für dich")), controls, h("div", { class: "filter-count" }, count), list);
}

const NO_DETAILS_HINT = "In RideApp am Rechner: Profil → Einstellungen → Community → „Fahrt-Details und Statistik am Handy“ einschalten. Dann erscheinen hier deine Statistik und deine Fahrten der letzten 12 Monate – nur für dich.";
async function myData() {
  return Promise.all([getCached<{ me: Author; rides: MyRide[] }>("/web/api/rides?all=1"), getCached<{ stats: Stats | null }>("/web/api/stats").catch(() => ({ stats: null }))]);
}

/** Home: Dashboard – Wochen-Streak, diese Woche, Fitness & Form, letzte Fahrten, Meine Statistik */
async function homeView() {
  loading(h("p", { class: "muted" }, "Lade …"));
  const [first, st] = await myData();
  if (!st.stats && !first.rides.length) {
    shell(h("div", {}, h("section", {}, h("div", { class: "head" }, h("h2", {}, `Hallo ${first.me.displayName}!`)),
      h("div", { class: "card empty" }, h("p", {}, "Noch keine Statistik."), h("p", { class: "muted small" }, NO_DETAILS_HINT)))));
    return;
  }
  // Fahrt-Details da, Statistik (noch) nicht: z. B. RideApp vor v0.6.1 oder noch nicht abgeglichen
  const statsCard = st.stats ? statsView(st.stats)
    : h("section", { class: "stats" }, h("div", { class: "head" }, h("h2", {}, "Meine Statistik")),
        h("div", { class: "card empty" }, h("p", { class: "muted small" }, "Kommt mit RideApp ab Version 0.6.1: RideApp am Rechner starten – die Statistik wird dann automatisch abgeglichen.")));
  const dash = st.stats ? h("div", { class: "home-grid" }, st.stats.plan ? planCard(st.stats.plan, st.stats.updatedAt) : null, streakCard(st.stats), weekCard(st.stats, first.me, first.rides), fitnessCard(st.stats), bestsCard(st.stats, first.me, first.rides)) : null;
  const recent = first.rides.length ? h("section", { class: "recent" },
    h("div", { class: "head" }, h("h2", {}, "Letzte Fahrten"), on(h("button", { class: "btn ghost sm", type: "button" }, "Alle Fahrten ›"), "click", () => switchTab("me"))),
    h("div", { class: "list" }, ...first.rides.slice(0, 3).map((r) => myRideCard(first.me, r)))) : null;
  shell(h("div", {}, dash, recent, statsCard));
}

/** Ich: deine Fahrten (Suche, Filter, Sortierung) und das Konto auf diesem Gerät */
async function meView() {
  loading(h("p", { class: "muted" }, "Lade …"));
  const [first] = await myData();
  const account = h("section", { class: "card account" },
    avatarEl(first.me, 36),
    h("div", { class: "grow" }, h("b", {}, first.me.displayName), h("span", { class: "muted small" }, "Auf diesem Gerät angemeldet (nur lesen)")),
    on(h("button", { class: "btn ghost sm", type: "button" }, "Abmelden"), "click", logout));
  if (!first.rides.length) {
    shell(h("div", {}, h("section", {}, h("div", { class: "head" }, h("h2", {}, "Meine Fahrten")),
      h("div", { class: "card empty" }, h("p", {}, "Noch keine Fahrt-Details."), h("p", { class: "muted small" }, NO_DETAILS_HINT))), account));
    return;
  }
  shell(h("div", {}, ridesSection(first.me, first.rides), account));
}

// ---------- Home: naechste Einheit des Trainingsplans ----------
const planDate = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00`).toLocaleDateString("de-DE", o);
/** Verlauf des Trainings: Hoehe = % FTP, Farbe = Leistungszone */
function sketch(p: number[]): SVGSVGElement {
  const max = Math.max(130, ...p), svg = sv("svg", { viewBox: `0 0 ${Math.max(1, p.length)} 100`, preserveAspectRatio: "none", class: "np-sketch", "aria-hidden": "true" });
  p.forEach((v, i) => { const y = Math.max(3, (v / max) * 100); svg.append(sv("rect", { x: i, y: 100 - y, width: 1.03, height: y, class: `f${powerZone(v, 100)}` })); });
  return svg;
}
function planCard(p: PlanDigest, updatedAt: number): HTMLElement {
  const today = ymdOf(Date.now()), a = planAgenda(p, today, ymdOf(updatedAt)), over = a.status === "finished", next = a.next;
  const box = h("section", { class: "card home-card plan-card", "aria-label": "Trainingsplan" },
    h("div", { class: "head" }, h("h2", {}, `${p.icon} ${p.name}`), h("span", { class: "muted small" }, over ? `${a.weeks} Wochen` : `Woche ${a.week} von ${a.weeks} · ${FOCUS_LABEL[a.focus]}`)),
    h("div", { class: "np-title" }, h("b", {}, agendaHeadline(a, today)), h("span", { class: "muted small" }, agendaNote(a, today))));
  if (next) box.append(h("div", { class: "np-next" },
    h("b", {}, next.n), h("span", { class: "muted small" }, `${planDate(next.d, { weekday: "long", day: "numeric", month: "long" })} · ${next.min} min · ${next.tss} TSS`), sketch(next.p)));
  if (a.catchUp) box.append(h("p", { class: "np-catch small" }, "Gestern verpasst: ", h("b", {}, a.catchUp.n), " – heute noch nachholbar."));
  if (!over) box.append(h("div", { class: "np-week", role: "list", "aria-label": `Planwoche ${a.week}: ${a.weekDone} von ${a.weekTotal} Einheiten geschafft` }, ...a.days.map((x, i) => {
    const it = x.item;
    return h("div", { role: "listitem", class: `np-day ${it ? `s-${it.state}` : "s-free"}${x.today ? " now" : ""}`, "aria-label": it ? `${WEEKDAYS_LONG[i]}: ${KIND_LABEL[it.k]} ${it.n}, ${it.min} Minuten – ${STATE_LABEL[it.state]}` : `${WEEKDAYS_LONG[i]}: Ruhetag` },
      h("small", {}, WEEKDAYS[i]!), h("i", {}, it ? STATE_ICON[it.state] : ""), h("span", {}, it ? `${it.min}′` : "frei"));
  })));
  if (next) {
    const list = h("ul", { class: "np-list" }, ...a.after.slice(0, 6).map((x) => h("li", {}, h("span", { class: "muted" }, planDate(x.d, { weekday: "short", day: "2-digit", month: "2-digit" })), h("span", { class: "grow" }, h("b", {}, KIND_LABEL[x.k]), ` ${x.n}`), h("span", { class: "muted" }, `${x.min} min`))));
    if (a.after.length) box.append(h("details", { class: "np-more" }, h("summary", {}, "Danach im Plan"), list));
    box.append(h("details", { class: "np-more" }, h("summary", {}, "📅 Erinnern lassen"), reminder(p, [next, ...a.after])));
  }
  return box;
}
/** Kalenderdatei im Browser bauen – Termine und Erinnerung liegen dann im Kalender des Handys, nichts geht an einen Dienst */
function reminder(p: PlanDigest, items: AgendaItem[]): HTMLElement {
  const time = h("input", { type: "time", value: "18:00" }), ahead = h("select", {}, ...([[0, "zum Start"], [30, "30 min vorher"], [60, "1 h vorher"], [180, "3 h vorher"], [720, "12 h vorher"]] as const).map(([v, l]) => h("option", { value: String(v), ...(v === 60 ? { selected: "" } : {}) }, l)));
  const load = (list: AgendaItem[]) => saveBlob("RideApp-Trainingsplan.ics", planIcs(p, list, { time: time.value, remindMin: Number(ahead.value) }), "text/calendar;charset=utf-8");
  return h("div", { class: "np-cal" }, h("label", {}, "Uhrzeit", time), h("label", {}, "Erinnerung", ahead),
    h("div", { class: "np-btns" }, on(h("button", { class: "btn sm", type: "button" }, "Nächste Einheit"), "click", () => load(items.slice(0, 1))),
      items.length > 1 ? on(h("button", { class: "btn sm", type: "button" }, `Alle ${items.length} Einheiten`), "click", () => load(items)) : null),
    h("p", { class: "muted small" }, "Lädt eine Kalenderdatei (.ics) – öffnen und zum Kalender hinzufügen. Ändert sich der Plan, neu laden."));
}

// ---------- Home: Wochen-Streak (aus den Tagessummen) ----------
function streakCard(s: Stats): HTMLElement {
  const now = Date.now();
  // je Fahrt ein Zeitpunkt mittags am Tag der Fahrt (Tagessummen enthalten die Anzahl)
  const times: number[] = [];
  for (const d of s.days) { const t = new Date(`${d.d}T12:00:00`).getTime(); for (let i = 0; i < d.n; i++) times.push(t); }
  const k = weekStreakInfo(times, now, 12);
  const todayIdx = (new Date(now).getDay() + 6) % 7;
  const status = k.thisWeekDone ? ["ok", "Diese Woche gesichert ✓"] : k.current > 0
    ? ["warn", k.daysLeft === 1 ? "Heute noch fahren, sonst endet die Serie" : `Noch ${k.daysLeft} Tage: eine Fahrt hält die Serie`]
    : ["", "Eine Fahrt diese Woche startet eine neue Serie"];
  const rows = k.weeks.map((w) => {
    const kw = Number(w.week.slice(-2));
    const n = w.days.reduce((a, b) => a + b, 0);
    return h("div", { class: `st-row${w.current ? " cur" : ""}`, role: "row", "aria-label": `${w.current ? "Diese Woche" : `KW ${kw}`}: ${n ? `${n} Fahrt${n === 1 ? "" : "en"}` : "keine Fahrt"}${w.inStreak ? " – Teil der Serie" : ""}` },
      h("span", { class: `st-fl${w.inStreak ? " on" : w.active ? " past" : ""}`, role: "rowheader" }, w.active ? "🔥" : h("small", {}, String(kw))),
      ...w.days.map((c, i) => h("span", { role: "cell", class: `st-dot${c ? " done" : ""}${w.current && i > todayIdx ? " future" : ""}${w.current && i === todayIdx ? " today" : ""}` })));
  });
  const scroll = h("div", { class: "st-scroll", tabindex: "0", "aria-label": "Wochen, nach oben scrollen für ältere" }, ...rows);
  requestAnimationFrame(() => { scroll.scrollTop = scroll.scrollHeight; });
  return h("section", { class: "card home-card streak-card", "aria-label": "Wochen-Streak" },
    h("div", { class: "head" }, h("h2", {}, "Wochen-Streak"), k.best > 0 ? h("span", { class: "muted small" }, `Rekord ${k.best} Woche${k.best === 1 ? "" : "n"}`) : null),
    h("div", { class: "st-hero" }, h("span", { class: `st-flame${k.current > 0 ? " on" : ""}`, "aria-hidden": "true" }, "🔥"),
      h("div", {}, h("b", { class: "st-num" }, String(k.current)), " ", h("span", { class: "st-unit" }, `${k.current === 1 ? "Woche" : "Wochen"} in Folge`),
        h("span", { class: `st-status ${status[0]}`, role: "status" }, status[1]!))),
    h("div", { class: "st-grid", role: "table", "aria-label": "Fahrten der letzten 12 Wochen – neueste unten" },
      h("div", { class: "st-row st-headrow", role: "row" }, h("span", { role: "columnheader" }), ...WEEKDAYS.map((d, i) => h("span", { role: "columnheader", class: `st-day${i === todayIdx ? " today" : ""}` }, d))),
      scroll));
}

// ---------- Home: Woche (Zeit je Zone, Mo–So) ----------
const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const svgNs = "http://www.w3.org/2000/svg";
function sv<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, ...children: (Node | string)[]): SVGElementTagNameMap[K] {
  const el = document.createElementNS(svgNs, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  el.append(...children);
  return el;
}
/** Sekunden eines Tages je Zone; Zeit ohne Leistungsdaten (z. B. Outdoor ohne Leistungsmesser) als 8. Wert */
function daySegments(sec: number, z: number[]): number[] {
  const zs = z.reduce((a, b) => a + b, 0);
  return zs > 0 ? [...z.map((v) => (v / zs) * sec), 0] : [0, 0, 0, 0, 0, 0, 0, sec];
}
const segClass = (i: number) => (i < 7 ? `z z${i + 1}` : "z z0");

const WEEKDAYS_LONG = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
const clock = (t: number) => new Date(t).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });

function weekCard(s: Stats, me: Author, rides: MyRide[]): HTMLElement {
  const box = h("section", { class: "card home-card week-card" });
  const byDay = ridesByDay(rides);
  const draw = () => {
    const today = dayFrom(0);
    const w = weekSummary(s.days, today, state.weekOffset);
    const segs = w.days.map((d) => daySegments(d.sec, d.z));
    const total = segs.reduce((acc, x) => acc.map((v, i) => v + x[i]!), [0, 0, 0, 0, 0, 0, 0, 0]);
    const g = s.goal;
    const val = g ? (g.metric === "hours" ? w.sec / 3600 : g.metric === "km" ? w.km : w.tss) : 0;
    const fmtGoal = (v: number) => (g?.metric === "hours" ? hours(v * 3600) : g?.metric === "km" ? `${num(v, Number.isInteger(Math.round(v * 10) / 10) ? 0 : 1)} km` : `${num(v)} TSS`);
    const title = state.weekOffset === 0 ? "Diese Woche" : state.weekOffset === -1 ? "Letzte Woche" : `Woche ab ${new Date(`${w.from}T12:00:00`).toLocaleDateString("de-DE", { day: "numeric", month: "short" })}`;
    const nav = (dir: -1 | 1, label: string, dis: boolean) => on(h("button", { class: "btn ghost sm", type: "button", "aria-label": label, disabled: dis }, dir < 0 ? "‹" : "›"), "click", () => { state.weekOffset += dir; state.weekDay = null; draw(); });
    if (state.weekDay && !w.days.some((d) => d.d === state.weekDay)) state.weekDay = null;
    // Ziel-Balken: farbig nach Zonen, Breite = Anteil am Wochenziel (ohne Ziel: volle Breite)
    const fillPct = g ? Math.min(100, (val / g.value) * 100) : w.sec > 0 ? 100 : 0;
    const sumSeg = total.reduce((a, b) => a + b, 0) || 1;
    const fill = h("div", { class: "goal-fill" }, ...total.map((v, i) => { if (v <= 0) return null; const seg = h("span", { class: segClass(i) }); seg.style.flexGrow = String(v / sumSeg); return seg; }));
    fill.style.width = `${fillPct}%`;
    const goalBar = h("div", { class: "goal-bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round(fillPct)), "aria-label": g ? "Fortschritt zum Wochenziel" : "Zeit je Zone" }, fill);
    // Mo–So: Saeulen nach Zonen gestapelt, Hoehe relativ zum laengsten Tag (mind. 1 h)
    const maxSec = Math.max(3600, ...w.days.map((d) => d.sec));
    // Tag antippen: eine Fahrt → Details, mehrere → Liste darunter (nur Fahrten mit Details)
    const cols = h("div", { class: "week-cols" }, ...w.days.map((d, i) => {
      const list = d.sec > 0 ? byDay.get(d.d) ?? [] : [];
      const cls = `wcol${d.d === today ? " today" : ""}${state.weekDay === d.d ? " sel" : ""}`;
      const col = list.length
        ? on(h("button", { class: `${cls} tap`, type: "button", "aria-expanded": list.length > 1 ? String(state.weekDay === d.d) : undefined,
            "aria-label": `${WEEKDAYS_LONG[i]}: ${dur(d.sec)}, ${list.length === 1 ? `„${list[0]!.name}“ öffnen` : `${list.length} Fahrten anzeigen`}` }),
          "click", () => { if (list.length === 1) openDetail(me.publicId, list[0]!.clientId); else { state.weekDay = state.weekDay === d.d ? null : d.d; draw(); } })
        : h("div", { class: cls, title: `${WEEKDAYS[i]}: ${d.sec ? hours(d.sec) : "frei"}` });
      const stack = h("div", { class: "wstack" }, ...segs[i]!.map((v, j) => { if (v <= 0) return null; const seg = h("span", { class: segClass(j) }); seg.style.flexGrow = String(v); return seg; }));
      stack.style.height = `${(d.sec / maxSec) * 100}%`;
      const area = h("div", { class: "warea" }, d.sec > 0 ? stack : d.d < today ? h("span", { class: "rest", title: "Ruhetag", "aria-label": "Ruhetag" }, "☾") : null);
      col.append(area, h("span", { class: "wday" }, WEEKDAYS[i]!), h("span", { class: "wval" }, d.sec > 0 ? dur(d.sec) : ""));
      return col;
    }));
    const sel = state.weekDay ? byDay.get(state.weekDay) : undefined;
    const dayList = sel?.length ? h("div", { class: "day-rides" },
      h("div", { class: "muted small" }, `${WEEKDAYS_LONG[w.days.findIndex((d) => d.d === state.weekDay)]}: ${sel.length} Fahrten`),
      ...sel.map((r) => on(h("button", { class: "day-ride", type: "button", "aria-label": `${r.name} um ${clock(r.startedAt)} – Details` },
        h("span", { class: "dr-name" }, h("b", {}, r.name), h("span", { class: "muted small" }, `${clock(r.startedAt)} · ${dur(r.durationSec)}${r.tss ? ` · ${num(r.tss)} TSS` : ""}`)),
        zoneBar(r.zones, "mini-zones"), h("span", { class: "chev", "aria-hidden": "true" }, "›")), "click", () => openDetail(me.publicId, r.clientId)))) : null;
    const legend = h("ul", { class: "zone-legend" }, ...total.map((v, i) => v >= 30 ? h("li", {}, h("span", { class: `dot ${segClass(i).slice(2)}` }), i < 7 ? `Z${i + 1}` : "ohne Watt", h("span", { class: "muted" }, ` ${dur(v)}`)) : null));
    box.replaceChildren(
      h("div", { class: "head" }, h("h2", {}, title, infoLink("power-zones", "Leistungszonen")), h("span", { class: "spacer" }), nav(-1, "Woche davor", state.weekOffset <= -52), nav(1, "Woche danach", state.weekOffset >= 0)),
      h("div", { class: "week-big" },
        h("b", {}, g ? fmtGoal(val) : hours(w.sec)),
        g ? h("span", { class: "muted" }, ` von ${fmtGoal(g.value)} Ziel`) : h("span", { class: "muted" }, " gefahren"),
        val >= (g?.value ?? Infinity) ? h("span", { class: "chip goal-ok" }, "🎯 geschafft") : null),
      goalBar,
      h("div", { class: "muted small week-sub" }, `${num(w.km)} km · ${num(w.tss)} TSS${g && g.metric !== "hours" ? ` · ${hours(w.sec)}` : ""}`),
      cols,
      ...(dayList ? [dayList] : []),
      ...(legend.childElementCount ? [legend] : []),
      ...(byDay.size && w.sec > 0 && !state.weekDay ? [h("p", { class: "muted small hint" }, "Tippe auf einen Tag, um die Fahrt zu öffnen.")] : []),
      ...(w.hz.some((v) => v > 0) ? [h("div", { class: "week-hr" }, h("h3", {}, "Herzfrequenz-Zonen", infoLink("hr-zones", "HF-Zonen")), ...zoneDist(w.hz, HR_ZONES, "h"))] : []));
  };
  draw();
  return box;
}

// ---------- Ich: Fitness & Form (CTL/ATL) ----------
const FORM_SHORT: Record<FormState, string> = { transition: "Sehr frisch", fresh: "Frisch", neutral: "Neutral", optimal: "Produktiv", overreached: "Hohes Risiko" };
/** Form mit einer Nachkommastelle, echtem Minus, ohne „−0“ */
const signed = fmtForm;

function fitnessCard(s: Stats): HTMLElement {
  const box = h("section", { class: "card home-card fit-card" });
  if (!s.days.some((d) => d.tss !== undefined)) {
    box.append(h("div", { class: "head" }, h("h2", {}, "Fitness & Form", infoLink("ctl", "Fitness"))),
      h("p", { class: "muted small" }, "Kommt mit RideApp ab Version 1.3.0: RideApp am Rechner starten – der Verlauf wird dann automatisch abgeglichen."));
    return box;
  }
  const draw = () => {
    const today = dayFrom(0);
    const pts = pmcFromDays(s.days, state.pmcDays, today);
    const last = pts[pts.length - 1]!;
    const form = formState(last.tsb);
    const W = 320, H = 130, L = 26, R = 6, T = 8, B = 18;
    const top = Math.max(10, ...pts.map((p) => Math.max(p.ctl, p.atl))) * 1.1;
    const step = top > 120 ? 50 : top > 60 ? 25 : top > 25 ? 10 : 5;
    const x = (i: number) => L + (i / (pts.length - 1)) * (W - L - R);
    const y = (v: number) => T + (1 - v / top) * (H - T - B);
    const path = (f: (p: (typeof pts)[number]) => number) => pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(f(p)).toFixed(1)}`).join("");
    const grid: SVGElement[] = [];
    for (let v = 0; v <= top; v += step) grid.push(sv("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), class: "grid" }), sv("text", { x: L - 4, y: y(v) + 3, class: "axis", "text-anchor": "end" }, String(v)));
    const dLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("de-DE", { day: "numeric", month: "short" });
    const xTicks = [0, Math.floor((pts.length - 1) / 2), pts.length - 1].map((i) => sv("text", { x: x(i), y: H - 4, class: "axis", "text-anchor": i === 0 ? "start" : i === pts.length - 1 ? "end" : "middle" }, i === pts.length - 1 ? "heute" : dLabel(pts[i]!.d)));
    // Form (TSB) als Flaeche um die Nulllinie waere eine zweite Skala – daher nur Fitness/Ermuedung als Linien, Form als Zahl
    const cursor = sv("line", { x1: 0, x2: 0, y1: T, y2: H - B, class: "cursor", visibility: "hidden" });
    const dotC = sv("circle", { r: 3.5, class: "dot-ctl", visibility: "hidden" }), dotA = sv("circle", { r: 3.5, class: "dot-atl", visibility: "hidden" });
    const svg = sv("svg", { viewBox: `0 0 ${W} ${H}`, class: "pmc-chart", role: "img", "aria-label": `Fitness ${fmtPmc(last.ctl)}, Ermüdung ${fmtPmc(last.atl)}, Form ${signed(last.tsb)} – Verlauf der letzten ${state.pmcDays} Tage` },
      ...grid, ...xTicks,
      sv("path", { d: path((p) => p.atl), class: "line-atl" }),
      sv("path", { d: path((p) => p.ctl), class: "line-ctl" }),
      cursor, dotA, dotC);
    const readout = h("div", { class: "pmc-readout muted small", "aria-live": "polite" }, "Tippen oder darüberfahren für Tageswerte");
    const pick = (e: PointerEvent) => {
      const r = svg.getBoundingClientRect();
      const px = ((e.clientX - r.left) / r.width) * W;
      const i = Math.max(0, Math.min(pts.length - 1, Math.round(((px - L) / (W - L - R)) * (pts.length - 1))));
      const p = pts[i]!;
      for (const el of [cursor, dotC, dotA]) el.setAttribute("visibility", "visible");
      cursor.setAttribute("x1", String(x(i))); cursor.setAttribute("x2", String(x(i)));
      dotC.setAttribute("cx", String(x(i))); dotC.setAttribute("cy", String(y(p.ctl)));
      dotA.setAttribute("cx", String(x(i))); dotA.setAttribute("cy", String(y(p.atl)));
      readout.replaceChildren(h("b", {}, i === pts.length - 1 ? "Heute" : new Date(`${p.d}T12:00:00`).toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "short" })),
        ` · Fitness ${fmtPmc(p.ctl)} · Ermüdung ${fmtPmc(p.atl)} · Form ${signed(p.tsb)}${p.tss ? ` · ${num(p.tss)} TSS` : ""}`);
    };
    svg.addEventListener("pointermove", pick);
    svg.addEventListener("pointerdown", pick);
    const seg = h("div", { class: "seg", role: "radiogroup", "aria-label": "Zeitraum" },
      ...([[42, "6 Wo."], [90, "3 Mon."], [365, "1 Jahr"]] as const).map(([id, label]) => on(h("button", { type: "button", role: "radio", "aria-checked": String(state.pmcDays === id), class: state.pmcDays === id ? "on" : "" }, label),
        "click", () => { state.pmcDays = id; draw(); })));
    const kpi = (label: string, value: string, cls: string, topic: string) => h("div", { class: `pmc-kpi ${cls}` }, h("span", { class: "muted small nowrap" }, h("span", { class: "key" }), label, infoLink(topic, label)), h("b", {}, value));
    box.replaceChildren(
      h("div", { class: "head" }, h("h2", {}, "Fitness & Form"), seg),
      h("div", { class: "pmc-top" },
        kpi("Fitness", fmtPmc(last.ctl), "k-ctl", "ctl"), kpi("Ermüdung", fmtPmc(last.atl), "k-atl", "atl"),
        h("div", { class: `form-badge f-${form}`, title: FORM_LABELS[form] }, h("span", { class: "small" }, `Form ${signed(last.tsb)}`), h("b", {}, FORM_SHORT[form]))),
      svg, readout,
      h("p", { class: "muted small" }, FORM_LABELS[form]));
  };
  draw();
  return box;
}

// ---------- Home: Bestwerte (90 Tage und Allzeit) ----------
function bestsCard(s: Stats, me: Author, rides: MyRide[]): HTMLElement {
  const box = h("section", { class: "card home-card bests-card", "aria-label": "Bestwerte" }, h("div", { class: "head" }, h("h2", {}, "Bestwerte", infoLink("bests", "Bestwerte"))));
  if (!s.bests?.length) {
    box.append(h("p", { class: "muted small" }, s.bests ? "Noch keine Bestwerte." : "Kommt mit RideApp ab Version 1.14.0: RideApp am Rechner starten – die Bestwerte werden dann automatisch abgeglichen."));
    return box;
  }
  const known = new Set(rides.map((r) => r.clientId));
  const cell = (b: StatsBest | null, top: boolean) => {
    if (!b) return h("td", { class: "muted" }, "–");
    const day = new Date(`${b.d}T12:00:00`).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit" });
    const inner = [h("b", { class: top ? "is-top" : "" }, `${num(b.w)} W`), h("small", { class: "muted" }, `${b.o ? "🌍 " : ""}${day}`)];
    // aeltere Fahrten (> 12 Monate) haben am Handy keine Details
    return h("td", {}, known.has(b.r)
      ? on(h("button", { type: "button", class: "best-btn", "aria-label": `${num(b.w)} Watt vom ${day} – Fahrt öffnen` }, ...inner), "click", () => openDetail(me.publicId, b.r))
      : h("span", { class: "best-btn" }, ...inner));
  };
  box.append(h("table", { class: "stat-table bests-table" },
    h("thead", {}, h("tr", {}, h("th", { scope: "col" }, h("span", { class: "sr" }, "Dauer")), h("th", { scope: "col" }, "90 Tage"), h("th", { scope: "col" }, "Gesamt"))),
    h("tbody", {}, ...s.bests.map((x) => {
      const r = bestSince(x.recent, dayFrom(89));
      return h("tr", {}, h("th", { scope: "row" }, effortLabel(x.sec)), cell(r, !!r && r.w >= x.all.w), cell(x.all, false));
    }))),
    h("p", { class: "muted small stat-note" }, "Beste Durchschnittsleistung je Dauer. Tippen öffnet die Fahrt."));
  return box;
}

// ---------- Persoenliche Statistik ----------
interface StatsDay { d: string; k: "i" | "o"; n: number; sec: number; km: number; hm: number; kj: number; tss?: number; z?: number[]; hz?: number[] }
interface StatsUnit { singular: string; plural: string; icon: string; basis: "kcal" | "kwh"; per: number }
interface StatsBest { w: number; d: string; r: string; o?: true }
interface Stats { plan?: PlanDigest; bests?: { sec: number; all: StatsBest; recent: StatsBest[] }[]; level: number; title: string; drops: number; progress: number; toNext: number; fun: StatsUnit[]; mountain: { name: string; heightM: number; icon: string }; days: StatsDay[]; goal?: { metric: "hours" | "km" | "tss"; value: number }; updatedAt: number }
type Sum = { n: number; sec: number; km: number; hm: number; kj: number };

/** lokales Datum JJJJ-MM-TT vor `back` Tagen (0 = heute) */
function dayFrom(back: number) {
  const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - back);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function sumDays(days: StatsDay[], from: string | null, kind?: "i" | "o"): Sum {
  const s: Sum = { n: 0, sec: 0, km: 0, hm: 0, kj: 0 };
  for (const d of days) { if ((from && d.d < from) || (kind && d.k !== kind)) continue; s.n += d.n; s.sec += d.sec; s.km += d.km; s.hm += d.hm; s.kj += d.kj; }
  return s;
}
const hours = (sec: number) => { const m = Math.round(sec / 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")} h`; };
const inUnit = (u: StatsUnit, kj: number) => (u.basis === "kcal" ? kj / u.per : kj / 3600 / u.per);
/** Verbrannte kcal aus der mechanischen Arbeit: Wirkungsgrad ~24 %, 1 kcal = 4,184 kJ → 1 kJ Trittarbeit ≈ 1 kcal (wie in der App). */
const kcalFromKj = (kj: number) => kj / (0.24 * 4.184);
/** Erklaert die Umrechnung der Spass-Einheiten, z. B. „1 Brezn ≈ 220 kcal · 1 Handyladung ≈ 15 Wh“. */
const unitHint = (units: StatsUnit[]) => units
  .filter((u) => !(u.basis === "kcal" && u.per === 1))
  .map((u) => (u.basis === "kcal" ? `1 ${u.singular} ≈ ${num(u.per)} kcal` : `1 ${u.singular} ≈ ${num(u.per * 1000)} Wh Trittarbeit`).replace(/ /g, "\u00a0"))
  .join(" · ");
const count = (v: number) => (v === 0 ? "0" : v < 10 ? num(v, 1) : num(v));

function statsView(s: Stats): HTMLElement {
  const box = h("section", { class: "stats" });
  const draw = () => {
    const from = state.range === "all" ? null : dayFrom(state.range === "90" ? 89 : 6);
    const cols: [string, Sum][] = [["Gesamt", sumDays(s.days, from)], ["Indoor", sumDays(s.days, from, "i")], ["Outdoor", sumDays(s.days, from, "o")]];
    const rows: [string, (x: Sum) => string][] = [
      ["Fahrten", (x) => num(x.n)],
      ["Fahrzeit", (x) => hours(x.sec)],
      ["Kilometer", (x) => num(x.km)],
      ["Höhenmeter", (x) => num(x.hm)],
      ...s.fun.map((u): [string, (x: Sum) => string] => [`${u.icon}\u00a0${u.plural}`, (x) => count(inUnit(u, x.kj))]),
      [`${s.mountain.icon}\u00a0${s.mountain.name}`, (x) => `${count(x.hm / s.mountain.heightM)}×`],
    ];
    const seg = h("div", { class: "seg", role: "radiogroup", "aria-label": "Zeitraum" },
      ...([["all", "Gesamt"], ["90", "90 Tage"], ["7", "7 Tage"]] as const).map(([id, label]) => on(h("button", { type: "button", role: "radio", "aria-checked": String(state.range === id), class: state.range === id ? "on" : "" }, label),
        "click", () => { state.range = id; draw(); })));
    const bar = h("div", { class: "lvl-bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round(s.progress * 100)) }, h("span", {}));
    (bar.firstChild as HTMLElement).style.width = `${Math.round(s.progress * 100)}%`;
    const table = h("table", { class: "stat-table" },
      h("thead", {}, h("tr", {}, h("th", { scope: "col" }, h("span", { class: "sr" }, "Wert")), ...cols.map(([c]) => h("th", { scope: "col" }, c)))),
      h("tbody", {}, ...rows.map(([label, f]) => h("tr", {}, h("th", { scope: "row" }, label), ...cols.map(([, x], i) => h("td", { class: i === 0 ? "total" : "" }, f(x)))))));
    box.replaceChildren(
      h("div", { class: "head" }, h("h2", {}, "Meine Statistik", infoLink("levels", "Level und Werte")), seg),
      h("div", { class: "card level-card" },
        h("div", { class: "lvl-head" }, h("span", { class: "lvl-num" }, `Level ${s.level}`), h("span", { class: "lvl-title" }, s.title)),
        bar,
        h("div", { class: "muted small" }, `💧 ${num(s.drops)} Schweißtropfen · noch ${num(s.toNext)} bis Level ${s.level + 1}`)),
      h("div", { class: "card stat-card" }, table,
        h("p", { class: "muted small stat-note" }, `Kalorien aus der Trittarbeit: 1 kJ ≈ 1 kcal verbrannt (Wirkungsgrad ≈ 24 %)${unitHint(s.fun) ? ` · ${unitHint(s.fun)}` : ""}`),
        h("p", { class: "muted small stat-note" }, `${state.range === "all" ? "Alle Fahrten" : `Letzte ${state.range} Tage`} · Stand der App: ${new Date(s.updatedAt).toLocaleString("de-DE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`)));
  };
  draw();
  return box;
}

// ---------- Gesten: zur Seite wischen = zurueck, oben nach unten ziehen = aktualisieren ----------
let gesturesReady = false;
/** Hier beginnt keine Wischgeste: Eingaben, der Fitness-Verlauf (Tippen/Ziehen fuer Tageswerte), waagrecht scrollbare Bereiche */
function blocksSwipe(t: EventTarget | null): boolean {
  for (let el = t instanceof Element ? t : null; el && el !== document.body; el = el.parentElement) {
    if (el.matches("input, select, textarea, .pmc-chart, .ride-chart")) return true;
    if (el.scrollWidth > el.clientWidth + 1 && /(auto|scroll)/.test(getComputedStyle(el).overflowX)) return true;
  }
  return false;
}
function setupGestures() {
  if (gesturesReady) return;
  gesturesReady = true;
  const ind = h("div", { class: "ptr", "aria-hidden": "true" }, h("span", {}, "↻"));
  const hint = h("div", { class: "swipe-hint", "aria-hidden": "true" }, "‹");
  document.body.append(ind, hint);
  const MAX = 90, GO = 60; // Anzeige in px (halber Fingerweg)
  const EDGE = 24; // am Bildschirmrand gehoert die Geste dem System (iOS/Android: zurueck)
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  let x0 = 0, y0 = 0, t0 = 0, axis: "x" | "y" | null = null, tracking = false, ptrOk = false, swipeOk = false, pull = 0, dxNow = 0, busy = false;
  const content = () => document.querySelector<HTMLElement>("main.content");
  const resetPtr = () => { ind.classList.remove("ready", "spin", "show"); ind.style.transform = ""; pull = 0; };
  const resetSwipe = (animate: boolean) => {
    const c = content();
    if (c) { c.style.transition = animate && !reduced() ? "transform .2s ease-out, opacity .2s" : ""; c.style.transform = ""; c.style.opacity = ""; }
    hint.className = "swipe-hint"; hint.style.opacity = ""; dxNow = 0;
  };
  const atTop = () => (document.scrollingElement?.scrollTop ?? window.scrollY) <= 0;
  addEventListener("touchstart", (e) => {
    tracking = false;
    if (busy || !state.me || e.touches.length !== 1) return;
    const t = e.touches[0]!;
    x0 = t.clientX; y0 = t.clientY; t0 = performance.now(); axis = null; dxNow = 0;
    ptrOk = atTop();
    swipeOk = canGoBack(route()) && x0 > EDGE && x0 < innerWidth - EDGE && !blocksSwipe(e.target);
    tracking = ptrOk || swipeOk;
  }, { passive: true });
  addEventListener("touchmove", (e) => {
    if (!tracking) return;
    const t = e.touches[0]!;
    const dx = t.clientX - x0, dy = t.clientY - y0;
    if (!axis) { axis = lockAxis(dx, dy); if (!axis) return; if ((axis === "x" && !swipeOk) || (axis === "y" && !ptrOk)) { tracking = false; return; } }
    if (axis === "x") {
      const c = content();
      if (!c) return;
      dxNow = dx;
      const off = swipeOffset(dx, innerWidth);
      c.style.transition = ""; c.style.transform = `translateX(${off}px)`; c.style.opacity = String(1 - Math.min(0.35, Math.abs(off) / innerWidth));
      hint.className = `swipe-hint show ${dx > 0 ? "left" : "right"}${swipeCommits(dx, 1e9) ? " ready" : ""}`;
      hint.style.opacity = String(Math.min(1, Math.abs(dx) / 80));
      return;
    }
    if (dy <= 0 || !atTop()) { if (dy < 0) { tracking = false; resetPtr(); } return; }
    pull = Math.min(MAX, dy * 0.5);
    ind.classList.add("show");
    ind.classList.toggle("ready", pull >= GO);
    ind.style.transform = `translate(-50%, ${pull}px) rotate(${Math.round(pull * 4)}deg)`;
  }, { passive: true });
  const end = () => {
    if (!tracking) return;
    tracking = false;
    if (axis === "x") {
      if (!swipeCommits(dxNow, performance.now() - t0)) { resetSwipe(true); return; }
      const c = content(), dir = Math.sign(dxNow);
      hint.className = "swipe-hint"; hint.style.opacity = "";
      if (c && !reduced()) { c.style.transition = "transform .16s ease-in, opacity .16s"; c.style.transform = `translateX(${dir * innerWidth}px)`; c.style.opacity = "0"; }
      // die alte Seite bleibt weg, bis die neue da ist; nur wenn sie nach 1,5 s noch steht (langsames Netz), wieder einblenden
      setTimeout(() => { goBack(); setTimeout(() => { if (c?.isConnected) resetSwipe(true); }, 1500); }, reduced() ? 0 : 160);
      return;
    }
    if (pull < GO) { resetPtr(); return; }
    busy = true;
    ind.classList.add("spin"); ind.style.transform = `translate(-50%, ${GO}px)`;
    void refresh().finally(() => { busy = false; resetPtr(); });
  };
  addEventListener("touchend", end, { passive: true });
  addEventListener("touchcancel", () => { tracking = false; resetPtr(); resetSwipe(true); }, { passive: true });
  // Tastatur: Esc schliesst Details und Wissen
  addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !state.me || isRoot(route()) || blocksSwipe(e.target)) return;
    e.preventDefault(); goBack();
  });
}
/** Aktuellen Bereich neu laden, ohne die Seite zu leeren */
async function refresh() {
  state.quiet = true;
  try { await show(); } finally { state.quiet = false; }
}

const effortLabel = (sec: number) => (sec < 60 ? `${sec} s` : `${sec / 60} min`);
const ZONES = ["Z1 Erholung", "Z2 Grundlage", "Z3 Tempo", "Z4 Schwelle", "Z5 VO2max", "Z6 Anaerob", "Z7 Neuromuskulär"];
const HR_ZONES = ["Z1 Sehr leicht", "Z2 Leicht", "Z3 Moderat", "Z4 Hart", "Z5 Maximal"];
/** Verteilung als Balken und Liste (Leistung z1–z7, Herzfrequenz h1–h5) */
function zoneDist(sec: number[], names: string[], cls: "z" | "h"): HTMLElement[] {
  const total = sec.reduce((a, b) => a + b, 0) || 1;
  const stack = h("div", { class: "zone-stack", "aria-hidden": "true" }, ...sec.map((z, i) => {
    const seg = h("span", { class: `z ${cls}${i + 1}` });
    seg.style.width = `${(z / total) * 100}%`;
    return seg;
  }));
  return [stack, h("ul", { class: "zones" }, ...sec.map((z, i) => z > 0 ? h("li", {}, h("span", { class: `dot ${cls}${i + 1}` }), h("span", { class: "grow" }, names[i]!), h("span", { class: "muted small" }, z < 60 ? `${Math.round(z)} s` : dur(z)), h("b", {}, `${num((z / total) * 100)} %`)) : null))];
}

async function detailView() {
  const ref = state.detail!;
  const back = on(h("button", { class: "btn ghost sm back", type: "button", title: "Zurück (oder zur Seite wischen)" }, "‹ Zurück"), "click", goBack);
  loading(h("section", {}, back, h("p", { class: "muted" }, "Lade …")));
  const r = await getCached<{ author: Author; isMe: boolean; detail: RideDetail }>(`/web/api/rides/${encodeURIComponent(ref.publicId)}/${encodeURIComponent(ref.clientId)}`);
  const d = r.detail;
  const [catLabel, catColor] = CATEGORY[d.category] ?? CATEGORY.mixed!;
  const facts: [string, string][] = [["Dauer", dur(d.durationSec)]];
  if (d.distanceKm > 0) facts.push(["Strecke", `${num(d.distanceKm, 1)} km`]);
  if (d.gainM > 0) facts.push(["Höhe", `${num(d.gainM)} Hm`]);
  if (d.avgSpeed > 0) facts.push(["Ø Tempo", `${num(d.avgSpeed, 1)} km/h`]);
  if (d.avgPower > 0) facts.push(["Ø Leistung", `${num(d.avgPower)} W`], ["NP", `${num(d.np)} W`], ["Max", `${num(d.maxPower)} W`]);
  if (d.if > 0) facts.push(["IF", num(d.if, 2)]);
  if (d.tss > 0) facts.push(["TSS", num(d.tss)]);
  if (d.workKj > 0) facts.push(["Arbeit", `${num(d.workKj)} kJ`], ["Verbrannt", `≈ ${num(kcalFromKj(d.workKj))} kcal`]);
  if (d.avgCadence) facts.push(["Ø Trittfrequenz", `${num(d.avgCadence)} U/min`]);
  if (d.avgHr) facts.push(["Ø HF", `${num(d.avgHr)} bpm`]);
  if (d.maxHr) facts.push(["Max HF", `${num(d.maxHr)} bpm`]);

  const efforts = d.efforts.filter((e) => e.watts != null);
  const curve = h("div", { class: "curve", role: "table", "aria-label": "Bestleistung je Intervall im Vergleich zu den 90 Tagen davor" },
    ...efforts.map((e) => {
      const w = e.watts!, best = e.best90;
      const top = Math.max(w, best ?? 0) || 1;
      const isPr = best != null && w > best;
      const bar = h("div", { class: `bar${isPr ? " pr" : ""}` }, h("span", { class: "fill" }), best != null ? h("span", { class: "mark", title: `90-Tage-Best ${best} W` }) : null);
      (bar.firstChild as HTMLElement).style.width = `${Math.round((w / top) * 100)}%`;
      if (best != null) (bar.lastChild as HTMLElement).style.left = `${Math.round((best / top) * 100)}%`;
      const cmp = best == null ? h("span", { class: "muted small" }, "erstmals")
        : isPr ? h("span", { class: "pr-text" }, `⭐ +${num(((w - best) / best) * 100)} %`)
        : h("span", { class: "muted small" }, `${num((w / best) * 100)} %`);
      return h("div", { class: "curve-row", role: "row" },
        h("span", { class: "lbl", role: "cell" }, effortLabel(e.sec)),
        h("b", { role: "cell" }, `${num(w)} W`),
        h("div", { class: "bar-cell", role: "cell" }, bar),
        h("span", { class: "cmp", role: "cell" }, cmp, best != null ? h("span", { class: "muted small block" }, `Best ${num(best)} W`) : null));
    }));
  const prs = efforts.filter((e) => e.best90 != null && e.watts! > e.best90).length;

  const head = h("div", { class: "detail-head" },
    r.isMe ? null : h("div", { class: "who" }, avatarEl(r.author, 32), h("b", {}, r.author.displayName)),
    h("h2", {}, d.name),
    h("div", { class: "muted small" }, `${new Date(d.startedAt).toLocaleString("de-DE", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })} · ${kindLabel(d.kind, d.app)}`),
    h("span", { class: "chip" }, catLabel));
  head.style.setProperty("--cat", catColor);
  shell(h("section", { class: "detail" }, back, head,
    h("dl", { class: "facts" }, ...facts.map(([k, v]) => h("div", {}, h("dt", {}, k, FACT_INFO[k] ? infoLink(FACT_INFO[k]!, k) : null), h("dd", {}, v)))),
    d.powerEstimated ? h("p", { class: "notice warn small" }, "Leistung aus dem Physikmodell geschätzt (kein Leistungsmesser).") : null,
    curvesCard(ref, r.isMe, d),
    efforts.length ? h("div", { class: "card" },
      h("div", { class: "head" }, h("h3", {}, "Leistung vs. 90-Tage-Best"), prs ? h("span", { class: "chip pr" }, `⭐ ${prs} neu`) : null),
      h("p", { class: "muted small" }, "Beste Leistung dieser Fahrt je Intervall im Vergleich zur Bestleistung der 90 Tage davor (Indoor, dazu Outdoor mit Leistungsmesser)."),
      curve) : null,
    d.zones.some((z) => z > 0) ? h("div", { class: "card" }, h("h3", {}, "Zeit in Leistungszonen", infoLink("power-zones", "Leistungszonen")), ...zoneDist(d.zones, ZONES, "z")) : null,
    d.hrZones?.some((z) => z > 0) ? h("div", { class: "card hr-zones" }, h("h3", {}, "Zeit in HF-Zonen", infoLink("hr-zones", "HF-Zonen")), ...zoneDist(d.hrZones, HR_ZONES, "h"))
      : r.isMe && !d.avgHr ? h("p", { class: "muted small" }, "Keine HF-Zonen: Die Fahrt hat keine Herzfrequenz, oder die Freigabe fehlt (RideApp am Rechner: Einstellungen → Community → „Herzfrequenz-Verlauf mit hochladen“).") : null));
}

// ---------- Verlaeufe einer Fahrt (Leistung, HF, Trittfrequenz) und FIT-Download ----------
interface CurvesResp { own: boolean; curves: RideCurves | null }
interface Channel { label: string; unit: string; cls: string; values: number[]; minSpan: number; band: boolean; gaps: boolean }

/** Karte „Verläufe“: laedt nach, damit die Details sofort stehen; ohne Verlaeufe bei Fremden unsichtbar */
function curvesCard(ref: { publicId: string; clientId: string }, isMe: boolean, d: RideDetail): HTMLElement {
  const box = h("div", { class: "card curves-card" }, h("h3", {}, "Verläufe"), h("p", { class: "muted small" }, "Lade …"));
  void getCached<CurvesResp>(`/web/api/rides/${encodeURIComponent(ref.publicId)}/${encodeURIComponent(ref.clientId)}/curves`)
    .then((c) => drawCurves(box, c, isMe, d))
    .catch(() => { if (isMe) box.replaceChildren(h("h3", {}, "Verläufe"), h("p", { class: "muted small" }, "Verläufe konnten nicht geladen werden.")); else box.remove(); });
  return box;
}

const fileDate = (t: number) => { const x = new Date(t); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
const safeFile = (s: string) => s.replace(/[^A-Za-z0-9ÄÖÜäöüß _-]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "Fahrt";

/** FIT-Datei im Browser bauen und herunterladen (nichts geht an einen anderen Dienst) */
function downloadFit(c: RideCurves, d: RideDetail) {
  const u = unpackCurves(c);
  const bytes = encodeFitRide({
    startedAt: c.startedAt, sec: c.sec, subSport: fitSubSportFor({ source: d.kind === "outdoor" ? "outdoor" : "live", ...(d.kind === "import" && d.app === "Zwift" ? { external: { kind: "zwift" } } : {}) }),
    ...(u.power ? { power: u.power } : {}), ...(u.hr ? { hr: u.hr } : {}), ...(u.cadence ? { cadence: u.cadence } : {}),
    ...(u.speedKmh ? { speedKmh: u.speedKmh } : {}), ...(u.ele ? { ele: u.ele } : {}),
    ...(d.np > 0 ? { np: Math.round(d.np) } : {}), ...(d.tss > 0 ? { tss: d.tss } : {}), ...(d.if > 0 ? { intensityFactor: d.if } : {}),
  });
  saveBlob(`RideApp-${fileDate(d.startedAt)}-${safeFile(d.name)}.fit`, new Uint8Array(bytes), "application/vnd.ant.fit");
}
function saveBlob(name: string, content: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = h("a", { href: url, download: name, rel: "noopener" });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function drawCurves(box: HTMLElement, res: CurvesResp, isMe: boolean, d: RideDetail) {
  const c = res.curves;
  if (!c) {
    if (!isMe) { box.remove(); return; }
    box.replaceChildren(h("h3", {}, "Verläufe"), h("p", { class: "muted small" },
      "Für diese Fahrt liegen keine Verläufe vor. In der Desktop-App unter Profil → Einstellungen → Community „Verläufe am Handy“ einschalten – dann kommen Leistung, Trittfrequenz (und auf Wunsch HF) mit, dazu der FIT-Download."));
    return;
  }
  const u = unpackCurves(c);
  const n = c.sec;
  const all: Channel[] = [
    { label: "Leistung", unit: "W", cls: "c-power", values: u.power ?? [], minSpan: 40, band: true, gaps: false },
    { label: "Herzfrequenz", unit: "bpm", cls: "c-hr", values: u.hr ?? [], minSpan: 20, band: false, gaps: true },
    // Kadenz 0 = Rollen: als Luecke, sonst zieht sie die Achse auf 0
    { label: "Trittfrequenz", unit: "U/min", cls: "c-cad", values: u.cadence ?? [], minSpan: 15, band: false, gaps: true },
  ];
  const channels = all.filter((ch) => ch.values.some((v) => v > 0));
  const W = 360, L = 30, R = 6, T = 6;
  const x = (t: number) => L + (n > 1 ? t / (n - 1) : 0) * (W - L - R);
  const ticks = timeTicks(n);
  const charts = channels.map((ch, idx) => {
    const lastChart = idx === channels.length - 1;
    const H = lastChart ? 104 : 88, B = lastChart ? 16 : 4;
    const ds = downsample(ch.values, 240);
    // Achse auf den Wertebereich zuschneiden (ohne Nullen bei HF/Kadenz = kein Sensor bzw. Rollen), damit die Kurve das Feld fuellt
    const pts = ds.filter((p) => !ch.gaps || p.avg > 0);
    const ax = fitAxis(Math.min(...pts.map((p) => (ch.band ? p.min : p.avg))), Math.max(...pts.map((p) => (ch.band ? p.max : p.avg))), ch.minSpan);
    const y = (v: number) => T + (1 - (Math.max(ax.min, v) - ax.min) / (ax.max - ax.min)) * (H - T - B);
    const grid: SVGElement[] = [];
    // Gitterlinien alle, Beschriftung bei vielen Linien nur jede zweite (bleibt lesbar)
    ax.ticks.forEach((v, j) => {
      grid.push(sv("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), class: "grid" }));
      if (ax.ticks.length <= 5 || j % 2 === 0) grid.push(sv("text", { x: L - 4, y: y(v) + 3, class: "axis", "text-anchor": "end" }, num(v)));
    });
    for (const t of ticks) {
      grid.push(sv("line", { x1: x(t), x2: x(t), y1: T, y2: H - B, class: "grid v" }));
      if (lastChart) grid.push(sv("text", { x: x(t), y: H - 4, class: "axis", "text-anchor": "middle" }, rideClock(t)));
    }
    const line = linePath(ds.map((p) => ({ t: p.t, v: ch.gaps && p.avg <= 0 ? null : p.avg })), x, y);
    const avg = ch.gaps ? avgNonZero(ch.values) : ch.values.reduce((a, b) => a + b, 0) / ch.values.length;
    const max = Math.max(...ch.values);
    const cursor = sv("line", { x1: 0, x2: 0, y1: T, y2: H - B, class: "cursor", visibility: "hidden" });
    const dot = sv("circle", { r: 3.5, class: "dot", visibility: "hidden" });
    const svg = sv("svg", { viewBox: `0 0 ${W} ${H}`, class: `ride-chart ${ch.cls}`, role: "img", "aria-label": `${ch.label}: Ø ${num(avg)} ${ch.unit}, max. ${num(max)} ${ch.unit} über ${rideClock(n)}` },
      ...grid, ch.band ? sv("path", { d: bandPath(ds, x, y), class: "band" }) : sv("g"), sv("path", { d: line, class: "line" }), cursor, dot);
    const summary = `Ø ${num(avg)} · max. ${num(max)} ${ch.unit}`;
    const val = h("span", { class: "rc-val muted small" }, summary);
    const el = h("div", { class: "rc" }, h("div", { class: "rc-head" }, h("span", { class: `key ${ch.cls}` }), h("b", {}, ch.label), val), svg);
    return { ch, svg, cursor, dot, val, summary, y, el };
  });
  const time = h("span", { class: "muted small", "aria-live": "polite" }, `Dauer ${rideClock(n)} · tippen oder darüberfahren`);
  const pick = (e: PointerEvent) => {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const t = Math.max(0, Math.min(n - 1, Math.round(((px - L) / (W - L - R)) * (n - 1))));
    time.textContent = `bei ${rideClock(t)}`;
    for (const k of charts) {
      // 5-s-Mittel um den Zeitpunkt (wie im Fahrbild), HF/Kadenz ohne Nullen
      const win = k.ch.values.slice(Math.max(0, t - 2), t + 3);
      const v = k.ch.gaps ? avgNonZero(win) : win.reduce((a, b) => a + b, 0) / win.length;
      for (const el of [k.cursor, k.dot]) el.setAttribute("visibility", "visible");
      k.cursor.setAttribute("x1", String(x(t))); k.cursor.setAttribute("x2", String(x(t)));
      k.dot.setAttribute("cx", String(x(t))); k.dot.setAttribute("cy", String(k.y(v)));
      k.val.textContent = v > 0 || !k.ch.gaps ? `${num(v)} ${k.ch.unit}` : "–";
    }
  };
  const leave = () => {
    time.textContent = `Dauer ${rideClock(n)} · tippen oder darüberfahren`;
    for (const k of charts) { k.cursor.setAttribute("visibility", "hidden"); k.dot.setAttribute("visibility", "hidden"); k.val.textContent = k.summary; }
  };
  for (const k of charts) { k.svg.addEventListener("pointermove", pick); k.svg.addEventListener("pointerdown", pick); k.svg.addEventListener("pointerleave", leave); }
  const fit = res.own ? on(h("button", { class: "btn sm", type: "button", title: "FIT-Datei mit Leistung, HF, Trittfrequenz, Tempo und Höhe – für Garmin Connect, Strava, TrainingPeaks, intervals.icu" }, "FIT herunterladen"),
    "click", () => downloadFit(c, d)) : null;
  box.replaceChildren(
    h("div", { class: "head" }, h("h3", {}, "Verläufe"), fit),
    time,
    ...(charts.length ? charts.map((k) => k.el) : [h("p", { class: "muted small" }, "Keine Messwerte im Verlauf.")]),
    ...(isMe && !u.hr ? [h("p", { class: "muted small" }, "Ohne Herzfrequenz – den HF-Verlauf lädst du nur auf Wunsch hoch (Desktop-App, Einstellungen → Community).")] : []));
}

// ---------- Wissen: Kennzahlen erklaert (Inhalte aus core/knowledge.ts, wie in der Desktop-App) ----------
/** Kennzahl in den Fahrt-Details → Thema */
const FACT_INFO: Record<string, string> = { "Ø Leistung": "wkg", NP: "np", IF: "if", TSS: "tss", Arbeit: "work", Verbrannt: "work", "Ø Trittfrequenz": "cadence", "Ø HF": "hr-zones", "Höhe": "elevation", "Ø Tempo": "physics" };
function openInfo(topic: string | null) {
  state.infoQuery = "";
  // innerhalb von Wissen ersetzen: Zurueck fuehrt immer dorthin, wo Wissen geoeffnet wurde
  go({ view: state.view, detail: state.detail, info: topic }, state.info === undefined ? "push" : "replace");
}
function infoLink(topic: string, label: string): HTMLElement {
  return on(h("button", { class: "info-link", type: "button", "aria-label": `Erklärung: ${label}`, title: `${label}: Erklärung` }, "ⓘ"), "click", (e) => { e.stopPropagation(); openInfo(topic); });
}
function knowledgeBlock(b: KnowledgeBlock): HTMLElement {
  if ("p" in b) return h("p", {}, b.p);
  if ("list" in b) return h("ul", {}, ...b.list.map((x) => h("li", {}, x)));
  if ("formula" in b) return h("div", { class: "kn-formula" }, h("code", {}, b.formula), b.note ? h("span", { class: "muted small" }, b.note) : null);
  return h("div", { class: "kn-table-wrap" }, h("table", { class: "kn-table" },
    h("thead", {}, h("tr", {}, ...b.table.head.map((c) => h("th", { scope: "col" }, c)))),
    h("tbody", {}, ...b.table.rows.map((r) => h("tr", {}, ...r.map((c) => h("td", {}, c)))))));
}
function knowledgeCard(t: KnowledgeTopic, open: boolean): HTMLElement {
  const d = h("details", { class: "card kn-topic", id: `wissen-${t.id}` },
    h("summary", {}, h("span", { class: "kn-title" }, h("b", {}, t.title), t.abbr ? h("span", { class: "kn-abbr" }, t.abbr) : null), h("span", { class: "muted small" }, t.short)),
    h("div", { class: "kn-body" },
      ...t.body.map(knowledgeBlock),
      h("div", { class: "kn-inapp" }, h("b", {}, "So rechnet RideApp"), h("p", {}, t.inApp)),
      t.related?.length ? h("p", { class: "kn-related" }, h("span", { class: "muted small" }, "Siehe auch: "),
        ...t.related.map((id) => { const r = knowledgeTopic(id); return r ? on(h("button", { class: "chip", type: "button" }, topicLabel(r)), "click", () => openInfo(id)) : null; })) : null,
      t.sources?.length ? h("details", { class: "kn-sources" }, h("summary", { class: "muted small" }, "Quellen"), h("ul", {}, ...t.sources.map((x) => h("li", { class: "muted small" }, x)))) : null)) as HTMLDetailsElement;
  d.open = open;
  return d;
}
function infoView() {
  const back = on(h("button", { class: "btn ghost sm back", type: "button", title: "Zurück (oder zur Seite wischen)" }, "‹ Zurück"), "click", goBack);
  const list = h("div", { class: "kn-list" });
  const draw = () => {
    const q = state.infoQuery.trim();
    const hits = searchKnowledge(q);
    list.replaceChildren(...(q
      ? (hits.length ? hits.map((t) => knowledgeCard(t, true)) : [h("p", { class: "muted" }, "Nichts gefunden.")])
      : KNOWLEDGE_GROUPS.flatMap((g) => [h("h3", { class: "day" }, `${g.icon} ${g.title}`), ...hits.filter((t) => t.group === g.id).map((t) => knowledgeCard(t, t.id === state.info))])));
  };
  const search = on(h("input", { class: "kn-search", type: "search", placeholder: "Suchen, z. B. TSS, Form, Brezn …", "aria-label": "Wissen durchsuchen", value: state.infoQuery }) as HTMLInputElement,
    "input", (e) => { state.infoQuery = (e.target as HTMLInputElement).value; draw(); });
  draw();
  shell(h("section", { class: "knowledge" }, back,
    h("div", { class: "head" }, h("h2", {}, "Wissen")),
    h("p", { class: "muted small" }, "Theorie und Hintergründe zu allen Kennzahlen – und wie RideApp sie berechnet. Richtwerte, keine medizinische Beratung."),
    search, list));
  if (state.info) requestAnimationFrame(() => document.getElementById(`wissen-${state.info}`)?.scrollIntoView({ block: "start" }));
}

// ---------- Ablauf ----------
let showing = 0;
async function show() {
  const run = ++showing;
  cacheOk = pendingCache && !state.quiet; pendingCache = false;
  try {
    if (state.info !== undefined) infoView();
    else if (state.detail) await detailView();
    else if (state.view === "feed") await feedView();
    else if (state.view === "home") await homeView();
    else if (state.view === "me") await meView();
    else if (state.view === "week") await weekView();
    else await membersView();
    if (run !== showing) return;
    state.loadedAt = Date.now();
    if (!state.quiet) window.scrollTo(0, restoreY ?? 0);
    if (focusHeading && !isRoot(route())) {
      const head = document.querySelector<HTMLElement>("main h2");
      if (head) { head.tabIndex = -1; head.focus({ preventScroll: true }); }
    }
    restoreY = null; focusHeading = false;
  } catch (e) {
    if (run !== showing) return;
    if (e instanceof ApiError && e.status === 401) { state.me = null; loginView("", "Abgemeldet – bitte neu koppeln."); return; }
    if (state.detail && e instanceof ApiError && e.status === 404) { shell(h("section", {}, errorBox(e), on(h("button", { class: "btn", type: "button" }, "‹ Zurück"), "click", goBack))); return; }
    shell(h("section", {}, errorBox(e), on(h("button", { class: "btn", type: "button" }, "Erneut versuchen"), "click", () => void show()), blockedLogout(e)));
  }
}

async function start() {
  setupGestures();
  history.scrollRestoration = "manual";
  // Code aus QR-Code oder Link: sofort aus Adresszeile und Verlauf entfernen. Ist das Handy schon angemeldet, bleibt es dabei.
  const pair = pairingFromHash(location.hash);
  if (location.hash) history.replaceState(null, "", location.pathname);
  try {
    state.me = (await api<{ me: Author }>("/web/api/me")).me;
    // Neu laden: der Browser behaelt den Verlaufs-Eintrag – dieselbe Seite wieder zeigen
    const s = readNav(history.state);
    if (s) { depth = s.depth; applyRoute(s.r); restoreY = s.y ?? 0; } else history.replaceState(nav(), "");
    await show();
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) {
      if (!pair?.auto) return loginView(pair?.code ?? "");
      render(h("main", { class: "center" }, h("p", { class: "loading", role: "status" }, "Verbinde dieses Handy …")));
      await login(pair.code).catch((er: Error) => loginView("", er.message));
    }
    else render(h("main", { class: "center" }, h("div", { class: "card" }, errorBox(e), on(h("button", { class: "btn", type: "button" }, "Erneut versuchen"), "click", () => void start()), blockedLogout(e))));
  }
}

// Zurueck in die App (z. B. Handy entsperrt): nach > 2 min neu laden
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && state.me && Date.now() - state.loadedAt > 120_000) void show();
});

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => void start());
else void start();
