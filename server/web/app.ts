import { KNOWLEDGE_GROUPS, knowledgeTopic, searchKnowledge, topicLabel, type KnowledgeBlock, type KnowledgeTopic } from "../../packages/core/src/knowledge";
/**
 * RideApp Community – Web-Ansicht fuer Handy und Browser (nur lesen).
 * Spricht nur mit dem eigenen Server (`/web/api/*`, CSP connect-src 'self'). Der Zugang liegt im HttpOnly-Cookie –
 * dieses Skript sieht ihn nie. Alle Inhalte werden als Text eingesetzt (kein innerHTML).
 */

// ---------- Typen (Antworten des Servers) ----------
interface Avatar { style?: "emoji" | "initials" | "rider"; emoji?: string; color: string; rider?: { jersey: string; helmet: string } }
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
  workKj: number; maxPower: number; if: number; avgSpeed: number; avgCadence?: number; maxHr?: number; powerEstimated?: boolean; zones: number[]; efforts: Effort[];
}
interface MyRide { clientId: string; startedAt: number; name: string; category: string; kind: Activity["kind"]; app?: string; durationSec: number; distanceKm: number;
  gainM: number; avgPower: number; np: number; tss: number; shared: boolean; prs: number }
interface Member extends Author { joinedAt: number; isMe: boolean; following: boolean; week: { rides: number; hours: number; km: number }; total: { rides: number } }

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

function avatarEl(a: Author, size = 40): HTMLElement {
  const av = a.avatar ?? { color: "#3da5ff" };
  const bg = av.style === "rider" ? safeColor(av.rider?.jersey, safeColor(av.color)) : safeColor(av.color);
  const initials = a.displayName.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]!.toUpperCase()).join("") || "?";
  const content = av.style !== "initials" && av.style !== "rider" && av.emoji ? av.emoji : initials;
  const el = h("span", { class: "avatar", "aria-hidden": "true" }, content);
  el.style.setProperty("--av", bg);
  el.style.width = el.style.height = `${size}px`;
  el.style.fontSize = `${Math.round(size * (content === initials ? 0.4 : 0.5))}px`;
  return el;
}

// ---------- Zustand ----------
type View = "feed" | "me" | "week" | "members";
const state = {
  me: null as Author | null,
  view: "feed" as View,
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
};
const root = () => document.getElementById("app")!;

function render(...nodes: Node[]) { root().replaceChildren(...nodes); }
/** Lade-Platzhalter – beim stillen Aktualisieren nicht (sonst flackert die Seite) */
function loading(node: Node) { if (!state.quiet) shell(node); }
function errorBox(e: unknown) { return h("div", { class: "notice bad", role: "alert" }, (e as Error).message || "Fehler"); }

// ---------- Anmelden ----------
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
    api<{ me: Author }>("/web/api/login", { method: "POST", body: { code } })
      .then((r) => { state.me = r.me; state.view = "feed"; void show(); })
      .catch((er: Error) => { msg.replaceChildren(h("div", { class: "notice bad" }, er.message)); btn.removeAttribute("disabled"); btn.textContent = "Anmelden"; });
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
        h("li", {}, "Den angezeigten Code hier eingeben (10 Minuten gültig)")),
      h("p", { class: "muted small" }, "Nur lesen. Teilen, Folgen und Einstellungen gehen in der Desktop-App."))));
  if (!prefill) input.focus();
}

// ---------- Rahmen ----------
function shell(content: Node) {
  const tabs: [View, string, string][] = [["feed", "Feed", "📰"], ["me", "Ich", "🚴"], ["week", "Woche", "🏆"], ["members", "Mitglieder", "👥"]];
  const nav = h("nav", { class: "tabs", "aria-label": "Bereiche" },
    ...tabs.map(([id, label, icon]) => on(h("button", { class: state.view === id ? "tab on" : "tab", "aria-current": state.view === id ? "page" : undefined, type: "button" },
      h("span", { "aria-hidden": "true" }, icon), h("span", {}, label)), "click", () => { state.view = id; state.detail = null; state.info = undefined; void show(); })));
  const logout = on(h("button", { class: "btn ghost sm", type: "button" }, "Abmelden"), "click", () => {
    if (!confirm("Dieses Gerät abmelden?")) return;
    api("/web/api/logout", { method: "POST", body: {} }).catch(() => {}).finally(() => { state.me = null; loginView(); });
  });
  const refreshBtn = on(h("button", { class: "btn ghost sm", type: "button", "aria-label": "Aktualisieren", title: "Aktualisieren (oder nach unten wischen)" }, "↻"), "click", () => void refresh());
  render(
    h("header", { class: "top" },
      h("span", { class: "brand" }, "RideApp"),
      h("span", { class: "spacer" }),
      on(h("button", { class: `btn ghost sm${state.info !== undefined ? " on" : ""}`, type: "button", "aria-label": "Wissen: Kennzahlen erklärt", title: "Wissen: Kennzahlen erklärt" }, "ⓘ"), "click", () => openInfo(null)),
      refreshBtn,
      state.me ? h("span", { class: "me" }, avatarEl(state.me, 30), h("span", { class: "me-name" }, state.me.displayName)) : null,
      logout),
    h("main", { class: "content" }, content),
    nav);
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
    const r = await api<{ items: FeedItem[] }>(`/web/api/feed?scope=${state.scope}${before ? `&before=${before}` : ""}`);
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
  const d = await api<Dashboard>("/web/api/dashboard");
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
  const { members } = await api<{ members: Member[] }>("/web/api/members");
  shell(h("section", {},
    h("div", { class: "head" }, h("h2", {}, `Mitglieder (${members.length})`)),
    h("div", { class: "members" }, ...members.map((m) => h("article", { class: "card member" },
      avatarEl(m, 44),
      h("div", { class: "grow" },
        h("div", {}, h("b", {}, m.displayName), m.isMe ? h("span", { class: "chip me-chip" }, "Du") : null, m.following ? h("span", { class: "chip" }, "Gefolgt") : null),
        h("div", { class: "muted small" }, `Level ${m.level} · ${m.total.rides} ${m.total.rides === 1 ? "Fahrt" : "Fahrten"} geteilt`),
        h("div", { class: "small" }, m.week.rides ? `Diese Woche: ${m.week.rides} × · ${num(m.week.hours, 1)} h · ${num(m.week.km)} km` : "Diese Woche noch keine Fahrt"))))),
    h("p", { class: "muted small" }, "Folgen und „Gemeinsam fahren“ gehen in der Desktop-App.")));
}

// ---------- Ich: eigene Fahrten mit Details ----------
function openDetail(publicId: string, clientId: string) { state.detail = { publicId, clientId }; void show(); }
const kindLabel = (k: Activity["kind"], app?: string) => (k === "outdoor" ? "Outdoor" : k === "import" ? (app ?? "Import") : "Indoor");

function myRideCard(me: Author, r: MyRide) {
  const [catLabel, catColor] = CATEGORY[r.category] ?? CATEGORY.mixed!;
  const card = on(h("button", { class: "card ride my-ride", type: "button", "aria-label": `${r.name} – Details` },
    h("div", { class: "row" }, h("b", {}, r.name), h("span", { class: "spacer" }), r.prs > 0 ? h("span", { class: "chip pr", title: "Neue 90-Tage-Bestwerte", "aria-label": `${r.prs} neue 90-Tage-Bestwerte` }, `⭐ ${r.prs} neu`) : null),
    h("div", { class: "muted small" }, `${new Date(r.startedAt).toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "short" })} · ${kindLabel(r.kind, r.app)} · ${catLabel}${r.shared ? " · geteilt" : ""}`),
    h("div", { class: "mini" }, dur(r.durationSec), r.distanceKm > 0 ? ` · ${num(r.distanceKm, 1)} km` : "", r.avgPower ? ` · Ø ${num(r.avgPower)} W` : "", r.tss ? ` · ${num(r.tss)} TSS` : "")),
    "click", () => openDetail(me.publicId, r.clientId));
  card.style.setProperty("--cat", catColor);
  return card;
}

async function meView() {
  loading(h("p", { class: "muted" }, "Lade …"));
  const load = (before?: number) => api<{ me: Author; rides: MyRide[] }>(`/web/api/rides${before ? `?before=${before}` : ""}`);
  const [first, st] = await Promise.all([load(), api<{ stats: Stats | null }>("/web/api/stats").catch(() => ({ stats: null }))]);
  // Fahrt-Details da, Statistik (noch) nicht: z. B. RideApp vor v0.6.1 oder noch nicht abgeglichen
  const statsCard = st.stats ? statsView(st.stats) : first.rides.length
    ? h("section", { class: "stats" }, h("div", { class: "head" }, h("h2", {}, "Meine Statistik")),
        h("div", { class: "card empty" }, h("p", { class: "muted small" }, "Kommt mit RideApp ab Version 0.6.1: RideApp am Rechner starten – die Statistik wird dann automatisch abgeglichen.")))
    : null;
  if (!first.rides.length) {
    shell(h("div", {}, statsCard, h("section", {}, h("div", { class: "head" }, h("h2", {}, "Meine Fahrten")),
      h("div", { class: "card empty" },
        h("p", {}, "Noch keine Fahrt-Details."),
        h("p", { class: "muted small" }, "In RideApp am Rechner: Profil → Einstellungen → Community → „Fahrt-Details und Statistik am Handy“ einschalten. Dann erscheinen hier deine Statistik und deine Fahrten der letzten 12 Monate – nur für dich.")))));
    return;
  }
  const list = h("div", { class: "feed" });
  let lastMonth = "";
  const append = (rides: MyRide[]) => {
    for (const r of rides) {
      const m = new Date(r.startedAt).toLocaleDateString("de-DE", { month: "long", year: "numeric" });
      if (m !== lastMonth) { list.append(h("h4", { class: "day" }, m)); lastMonth = m; }
      list.append(myRideCard(first.me, r));
    }
  };
  append(first.rides);
  const addMore = (rides: MyRide[]) => {
    if (rides.length < 30) return;
    let oldest = rides[rides.length - 1]!.startedAt;
    const more = on(h("button", { class: "btn more", type: "button" }, "Ältere laden"), "click", () => {
      more.setAttribute("disabled", "");
      load(oldest).then((r) => { more.remove(); append(r.rides); if (r.rides.length >= 30) { oldest = r.rides[r.rides.length - 1]!.startedAt; more.removeAttribute("disabled"); list.append(more); } })
        .catch((e) => { more.removeAttribute("disabled"); list.append(errorBox(e)); });
    });
    list.append(more);
  };
  addMore(first.rides);
  shell(h("div", {}, statsCard, h("section", {}, h("div", { class: "head" }, h("h2", {}, "Meine Fahrten"), h("span", { class: "muted small" }, "nur für dich")), list)));
}

// ---------- Persoenliche Statistik ----------
interface StatsDay { d: string; k: "i" | "o"; n: number; sec: number; km: number; hm: number; kj: number }
interface StatsUnit { singular: string; plural: string; icon: string; basis: "kcal" | "kwh"; per: number }
interface Stats { level: number; title: string; drops: number; progress: number; toNext: number; fun: StatsUnit[]; mountain: { name: string; heightM: number; icon: string }; days: StatsDay[]; updatedAt: number }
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

// ---------- Wischen zum Aktualisieren ----------
let ptrReady = false;
function setupPullToRefresh() {
  if (ptrReady) return;
  ptrReady = true;
  const ind = h("div", { class: "ptr", "aria-hidden": "true" }, h("span", {}, "↻"));
  document.body.append(ind);
  const MAX = 90, GO = 60; // Anzeige in px (halber Fingerweg)
  let y0: number | null = null, pull = 0, busy = false;
  const reset = () => { ind.classList.remove("ready", "spin", "show"); ind.style.transform = ""; pull = 0; };
  const atTop = () => (document.scrollingElement?.scrollTop ?? window.scrollY) <= 0;
  addEventListener("touchstart", (e) => {
    y0 = !busy && state.me && e.touches.length === 1 && atTop() ? e.touches[0]!.clientY : null;
  }, { passive: true });
  addEventListener("touchmove", (e) => {
    if (y0 === null) return;
    const dy = e.touches[0]!.clientY - y0;
    if (dy <= 0 || !atTop()) { if (dy < 0) { y0 = null; reset(); } return; }
    pull = Math.min(MAX, dy * 0.5);
    ind.classList.add("show");
    ind.classList.toggle("ready", pull >= GO);
    ind.style.transform = `translate(-50%, ${pull}px) rotate(${Math.round(pull * 4)}deg)`;
  }, { passive: true });
  const end = () => {
    if (y0 === null) return;
    y0 = null;
    if (pull < GO) { reset(); return; }
    busy = true;
    ind.classList.add("spin"); ind.style.transform = `translate(-50%, ${GO}px)`;
    void refresh().finally(() => { busy = false; reset(); });
  };
  addEventListener("touchend", end, { passive: true });
  addEventListener("touchcancel", () => { y0 = null; reset(); }, { passive: true });
}
/** Aktuellen Bereich neu laden, ohne die Seite zu leeren */
async function refresh() {
  state.quiet = true;
  try { await show(); } finally { state.quiet = false; }
}

const effortLabel = (sec: number) => (sec < 60 ? `${sec} s` : `${sec / 60} min`);
const ZONES = ["Z1 Erholung", "Z2 Grundlage", "Z3 Tempo", "Z4 Schwelle", "Z5 VO2max", "Z6 Anaerob", "Z7 Neuromuskulär"];

async function detailView() {
  const ref = state.detail!;
  const back = on(h("button", { class: "btn ghost sm back", type: "button" }, "‹ Zurück"), "click", () => { state.detail = null; void show(); });
  loading(h("section", {}, back, h("p", { class: "muted" }, "Lade …")));
  const r = await api<{ author: Author; isMe: boolean; detail: RideDetail }>(`/web/api/rides/${encodeURIComponent(ref.publicId)}/${encodeURIComponent(ref.clientId)}`);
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

  const total = d.zones.reduce((a, b) => a + b, 0) || 1;
  const stack = h("div", { class: "zone-stack", "aria-hidden": "true" }, ...d.zones.map((z, i) => {
    const seg = h("span", { class: `z z${i + 1}` });
    seg.style.width = `${(z / total) * 100}%`;
    return seg;
  }));
  const zoneList = h("ul", { class: "zones" }, ...d.zones.map((z, i) => z > 0 ? h("li", {}, h("span", { class: `dot z${i + 1}` }), h("span", { class: "grow" }, ZONES[i]!), h("span", { class: "muted small" }, z < 60 ? `${Math.round(z)} s` : dur(z)), h("b", {}, `${num((z / total) * 100)} %`)) : null));

  const head = h("div", { class: "detail-head" },
    r.isMe ? null : h("div", { class: "who" }, avatarEl(r.author, 32), h("b", {}, r.author.displayName)),
    h("h2", {}, d.name),
    h("div", { class: "muted small" }, `${new Date(d.startedAt).toLocaleString("de-DE", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })} · ${kindLabel(d.kind, d.app)}`),
    h("span", { class: "chip" }, catLabel));
  head.style.setProperty("--cat", catColor);
  shell(h("section", { class: "detail" }, back, head,
    h("dl", { class: "facts" }, ...facts.map(([k, v]) => h("div", {}, h("dt", {}, k, FACT_INFO[k] ? infoLink(FACT_INFO[k]!, k) : null), h("dd", {}, v)))),
    d.powerEstimated ? h("p", { class: "notice warn small" }, "Leistung aus dem Physikmodell geschätzt (kein Leistungsmesser).") : null,
    efforts.length ? h("div", { class: "card" },
      h("div", { class: "head" }, h("h3", {}, "Leistung vs. 90-Tage-Best"), prs ? h("span", { class: "chip pr" }, `⭐ ${prs} neu`) : null),
      h("p", { class: "muted small" }, "Beste Leistung dieser Fahrt je Intervall im Vergleich zur Bestleistung der 90 Tage davor (Indoor-Fahrten)."),
      curve) : null,
    total > 1 ? h("div", { class: "card" }, h("h3", {}, "Zeit in Leistungszonen"), stack, zoneList) : null));
}

// ---------- Wissen: Kennzahlen erklaert (Inhalte aus core/knowledge.ts, wie in der Desktop-App) ----------
/** Kennzahl in den Fahrt-Details → Thema */
const FACT_INFO: Record<string, string> = { "Ø Leistung": "wkg", NP: "np", IF: "if", TSS: "tss", Arbeit: "work", Verbrannt: "work", "Ø Trittfrequenz": "cadence", "Ø HF": "hr-zones", "Höhe": "elevation", "Ø Tempo": "physics" };
let infoReturnY = 0;
function openInfo(topic: string | null) {
  if (state.info === undefined) infoReturnY = window.scrollY;
  state.info = topic; state.infoQuery = "";
  void show();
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
  const back = on(h("button", { class: "btn ghost sm back", type: "button" }, "‹ Zurück"), "click", () => { state.info = undefined; void show().then(() => window.scrollTo(0, infoReturnY)); });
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
  try {
    if (state.info !== undefined) infoView();
    else if (state.detail) await detailView();
    else if (state.view === "feed") await feedView();
    else if (state.view === "me") await meView();
    else if (state.view === "week") await weekView();
    else await membersView();
    state.loadedAt = Date.now();
    if (!state.quiet) window.scrollTo(0, 0);
  } catch (e) {
    if (run !== showing) return;
    if (e instanceof ApiError && e.status === 401) { state.me = null; loginView("", "Abgemeldet – bitte neu koppeln."); return; }
    if (state.detail && e instanceof ApiError && e.status === 404) { state.detail = null; shell(h("section", {}, errorBox(e), on(h("button", { class: "btn", type: "button" }, "Zurück"), "click", () => void show()))); return; }
    shell(h("section", {}, errorBox(e), on(h("button", { class: "btn", type: "button" }, "Erneut versuchen"), "click", () => void show())));
  }
}

async function start() {
  setupPullToRefresh();
  // Code aus dem Link (#code=XXXX-XXXX): nur vorausfuellen, sofort aus der Adresszeile/Verlauf entfernen
  const m = /^#code=([0-9A-Za-z]{4}-?[0-9A-Za-z]{4})$/.exec(location.hash);
  if (location.hash) history.replaceState(null, "", location.pathname);
  try {
    state.me = (await api<{ me: Author }>("/web/api/me")).me;
    await show();
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) loginView(m?.[1]?.toUpperCase() ?? "");
    else render(h("main", { class: "center" }, h("div", { class: "card" }, errorBox(e), on(h("button", { class: "btn", type: "button" }, "Erneut versuchen"), "click", () => void start()))));
  }
}

// Zurueck in die App (z. B. Handy entsperrt): nach > 2 min neu laden
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && state.me && Date.now() - state.loadedAt > 120_000) void show();
});

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => void start());
else void start();
