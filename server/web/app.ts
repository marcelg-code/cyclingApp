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
type FeedItem = { type: "activity"; at: number; author: Author; activity: Activity } | { type: "achievement"; at: number; author: Author; achievement: Achievement };
interface Rank { author: Author; value: number }
interface Dashboard {
  weekStart: number; members: number; activeMembers: number; me: Author;
  totals: { rides: number; hours: number; km: number; gainM: number };
  leaderboard: { hours: Rank[]; km: Rank[]; tss: Rank[] };
  recentAchievements: { author: Author; achievement: Achievement }[];
}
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
type View = "feed" | "week" | "members";
const state = {
  me: null as Author | null,
  view: "feed" as View,
  scope: "all" as "all" | "following",
  board: "hours" as "hours" | "km" | "tss",
  loadedAt: 0,
};
const root = () => document.getElementById("app")!;

function render(...nodes: Node[]) { root().replaceChildren(...nodes); }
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
  const tabs: [View, string, string][] = [["feed", "Feed", "📰"], ["week", "Woche", "🏆"], ["members", "Mitglieder", "👥"]];
  const nav = h("nav", { class: "tabs", "aria-label": "Bereiche" },
    ...tabs.map(([id, label, icon]) => on(h("button", { class: state.view === id ? "tab on" : "tab", "aria-current": state.view === id ? "page" : undefined, type: "button" },
      h("span", { "aria-hidden": "true" }, icon), h("span", {}, label)), "click", () => { state.view = id; void show(); })));
  const logout = on(h("button", { class: "btn ghost sm", type: "button" }, "Abmelden"), "click", () => {
    if (!confirm("Dieses Gerät abmelden?")) return;
    api("/web/api/logout", { method: "POST", body: {} }).catch(() => {}).finally(() => { state.me = null; loginView(); });
  });
  const refresh = on(h("button", { class: "btn ghost sm", type: "button", "aria-label": "Aktualisieren", title: "Aktualisieren" }, "↻"), "click", () => void show());
  render(
    h("header", { class: "top" },
      h("span", { class: "brand" }, "RideApp"),
      h("span", { class: "spacer" }),
      refresh,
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
    h("dl", { class: "kpis" }, ...kpis.map(([k, v]) => h("div", {}, h("dt", {}, k), h("dd", {}, v)))));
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
  shell(h("section", {}, h("div", { class: "head" }, h("h2", {}, "Feed"), scopeBtns), list));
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
  shell(h("p", { class: "muted" }, "Lade …"));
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
  shell(h("p", { class: "muted" }, "Lade …"));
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

// ---------- Ablauf ----------
let showing = 0;
async function show() {
  const run = ++showing;
  try {
    if (state.view === "feed") await feedView();
    else if (state.view === "week") await weekView();
    else await membersView();
    state.loadedAt = Date.now();
    window.scrollTo(0, 0);
  } catch (e) {
    if (run !== showing) return;
    if (e instanceof ApiError && e.status === 401) { state.me = null; loginView("", "Abgemeldet – bitte neu koppeln."); return; }
    shell(h("section", {}, errorBox(e), on(h("button", { class: "btn", type: "button" }, "Erneut versuchen"), "click", () => void show())));
  }
}

async function start() {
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
