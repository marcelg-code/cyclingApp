import type { SessionKind, WeekFocus } from "./plans";

/**
 * „Was steht als Naechstes im Trainingsplan an?“ – gleiche Rechnung fuer Home (Desktop) und Web-Ansicht (Handy).
 *
 * Die App verdichtet den Plan zu einem kleinen Auszug (`PlanDigest`, siehe planDigest.ts): Einheiten der laufenden und der
 * naechsten vier Wochen mit Datum und Status. Den Rest rechnet `planAgenda` zum jeweiligen Tag – so stimmt die naechste
 * Einheit am Handy auch dann, wenn die App am Rechner ein paar Tage nicht lief.
 * Bewusst ohne Trainingskollektion und Vorlagen (haelt die Web-Ansicht klein).
 */
export type DigestState = "open" | "done" | "replaced" | "missed" | "paused";
/** Kalenderwoche im Auszug: Art der Planwoche oder „pause“ (der Plan rueckt nach hinten) */
export type DigestFocus = WeekFocus | "pause";
export interface DigestSession {
  /** lokales Datum JJJJ-MM-TT */
  d: string;
  k: SessionKind;
  /** Name des Trainings */
  n: string;
  min: number;
  tss: number;
  s: DigestState;
  /** Verlauf in % FTP, gleichmaessig verteilt (fuer das kleine Profilbild) */
  p: number[];
}
export interface PlanDigest {
  name: string;
  icon: string;
  /** Montag der ersten Woche */
  start: string;
  /** Art je Kalenderwoche ab `start` (mit Pausenwochen) */
  focus: DigestFocus[];
  /** laufende Pause; ohne `to` bis zum Fortsetzen. Der Grund (z. B. krank) bleibt auf dem Rechner. */
  pause?: { from: string; to?: string };
  /** letzter Tag, den `sessions` abdeckt */
  upTo: string;
  sessions: DigestSession[];
}
export const DIGEST_WEEKS_AHEAD = 4;
export const DIGEST_PROFILE_POINTS = 48;
/** bis 6 Wochen (Vorwoche-Rest + laufende + 4) × 7 Tage */
export const DIGEST_MAX_SESSIONS = 42;

/** Harte Einheiten (Intervalle, Tempo): zwischen ihnen soll ein ruhiger Tag liegen */
const HARD: SessionKind[] = ["tempo", "sweetspot", "threshold", "vo2", "anaerobic", "climb", "durability", "race"];
export const isHardKind = (k: SessionKind) => HARD.includes(k);
const hardDay = (k: SessionKind) => isHardKind(k) || k === "test";
export const KIND_LABEL: Record<SessionKind, string> = {
  recovery: "Erholung", endurance: "Grundlage", long: "Lange Ausfahrt", tempo: "Tempo", sweetspot: "Sweet Spot", threshold: "Schwelle",
  vo2: "VO2max", anaerobic: "Sprint", climb: "Berg", durability: "Ermüdungsresistenz", race: "Rennsimulation", test: "FTP-Test", openers: "Vorbelastung",
};
export const FOCUS_LABEL: Record<DigestFocus, string> = { pause: "Pause", build: "Aufbau", recovery: "Entlastung", test: "Test", taper: "Zuspitzung" };

const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, "0");
/** lokales Datum JJJJ-MM-TT */
export const ymdOf = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
/** Tageszahl, unabhaengig von Zeitzone und Sommerzeit */
const dayNo = (s: string) => { const [y, m, d] = s.split("-").map(Number); return Math.round(Date.UTC(y!, m! - 1, d!) / DAY); };
const fromDayNo = (n: number) => { const d = new Date(n * DAY); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
export const addDays = (s: string, n: number) => fromDayNo(dayNo(s) + n);
export const daysBetween = (a: string, b: string) => dayNo(b) - dayNo(a);
/** 0 = Montag */
const weekday = (s: string) => (dayNo(s) + 3) % 7;

const DAY_LONG = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
/** „Heute“, „Morgen“, „Übermorgen“, „Am Samstag“ (diese 6 Tage), sonst „In 9 Tagen“ */
export function whenLabel(d: string, today: string): string {
  const n = daysBetween(today, d);
  return n === 0 ? "Heute" : n === 1 ? "Morgen" : n === 2 ? "Übermorgen" : n === -1 ? "Gestern" : n > 0 && n < 7 ? `Am ${DAY_LONG[weekday(d)]}` : n > 0 ? `In ${n} Tagen` : `Vor ${-n} Tagen`;
}

/** unknown = Tag vorbei, aber seither kein Abgleich mit der App */
export type AgendaState = DigestState | "today" | "unknown";
export interface AgendaItem extends Omit<DigestSession, "s"> { state: AgendaState }
export interface AgendaDay { d: string; item: AgendaItem | null; today: boolean }
export type AgendaStatus =
  /** heute steht eine offene Einheit an */
  | "today"
  /** heutige Einheit ist erledigt */
  | "doneToday"
  /** heute nichts geplant */
  | "rest"
  /** Plan pausiert */
  | "paused"
  /** Plan beginnt erst */
  | "before"
  /** alle Einheiten vorbei */
  | "finished"
  /** Auszug zu alt: die App muss erst wieder laufen */
  | "stale";
export interface PlanAgenda {
  status: AgendaStatus;
  /** Planwoche ab 1, auf den Plan begrenzt */
  week: number;
  weeks: number;
  focus: DigestFocus;
  /** naechste offene Einheit (heute oder spaeter) */
  next: AgendaItem | null;
  /** weitere Einheiten danach */
  after: AgendaItem[];
  /** gestern verpasst, heute frei und mit Abstand zur naechsten harten Einheit */
  catchUp: AgendaItem | null;
  /** Einheit von morgen, die man am freien Tag vorziehen kann – nicht direkt nach einem harten Tag */
  early: AgendaItem | null;
  /** Mo–So der laufenden (oder ersten) Planwoche */
  days: AgendaDay[];
  weekDone: number;
  weekTotal: number;
}

/**
 * @param today heutiges Datum
 * @param synced Tag, an dem der Auszug entstand (Desktop: heute; Handy: Tag des letzten Abgleichs)
 */
export function planAgenda(p: PlanDigest, today: string, synced = today): PlanAgenda {
  const cal = p.focus.length, weeks = p.focus.filter((f) => f !== "pause").length, offset = daysBetween(p.start, today);
  const wk = Math.min(cal - 1, Math.max(0, Math.floor(offset / 7)));
  const items = [...p.sessions].sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0)).map(({ s, ...x }): AgendaItem =>
    ({ ...x, state: s !== "open" ? s : x.d === today ? "today" : x.d > today ? "open" : x.d < synced ? "missed" : "unknown" }));
  const open = items.filter((x) => x.state === "today" || x.state === "open");
  const next = open[0] ?? null;
  const todays = items.find((x) => x.d === today);
  const last = addDays(p.start, cal * 7 - 1);
  const paused = !!p.pause && p.pause.from <= today && (!p.pause.to || p.pause.to >= today);
  const status: AgendaStatus = paused ? "paused" : next?.state === "today" ? "today" : offset < 0 && next ? "before"
    : todays && (todays.state === "done" || todays.state === "replaced") ? "doneToday"
    : today > last || (!next && p.upTo >= last) ? "finished" : !next && today >= p.upTo ? "stale" : "rest";
  const missed = status === "rest" ? items.find((x) => x.state === "missed" && x.d === addDays(today, -1)) : undefined;
  // Nachholen nur mit Abstand: keine zwei harten Tage hintereinander
  const catchUp = missed && !(hardDay(missed.k) && next && next.d === addDays(today, 1) && hardDay(next.k)) ? missed : null;
  const yesterday = items.find((x) => x.d === addDays(today, -1));
  const hardBefore = !!yesterday && (yesterday.state === "done" || yesterday.state === "replaced") && hardDay(yesterday.k);
  const early = status === "rest" && !catchUp && next?.d === addDays(today, 1) && !(hardDay(next.k) && hardBefore) ? next : null;
  const monday = addDays(p.start, wk * 7);
  const days = Array.from({ length: 7 }, (_, i): AgendaDay => { const d = addDays(monday, i); return { d, item: items.find((x) => x.d === d) ?? null, today: d === today }; });
  const wkItems = days.flatMap((x) => (x.item && x.item.state !== "paused" ? [x.item] : []));
  return {
    status, week: Math.max(1, p.focus.slice(0, wk + 1).filter((f) => f !== "pause").length), weeks, focus: p.focus[wk] ?? "build", next, after: open.slice(1), catchUp, early, days,
    weekDone: wkItems.filter((x) => x.state === "done" || x.state === "replaced").length, weekTotal: wkItems.length,
  };
}

const weekdayFrom = (d: string, today: string) => { const w = whenLabel(d, today); return w.charAt(0).toLowerCase() + w.slice(1); };
/** Ueberschrift der Karte */
export function agendaHeadline(a: PlanAgenda, today: string): string {
  if (a.status === "finished") return "Plan abgeschlossen 🎉";
  if (a.status === "paused") return a.next ? `Plan pausiert – weiter ${weekdayFrom(a.next.d, today)}` : "Plan pausiert";
  if (a.status === "stale" || !a.next) return "Einheiten nicht mehr aktuell";
  return `${whenLabel(a.next.d, today)}: ${KIND_LABEL[a.next.k]}`;
}
/** Satz unter der Ueberschrift – was heute gilt */
export function agendaNote(a: PlanAgenda, today: string): string {
  switch (a.status) {
    case "today": return `${a.weekDone} von ${a.weekTotal} Einheiten dieser Woche geschafft.`;
    case "doneToday": return a.next ? "Heutige Einheit erledigt ✓ – das kommt als Nächstes." : "Heutige Einheit erledigt ✓";
    case "rest": return a.catchUp ? "Heute ist frei." : "Heute ist Ruhetag – Erholung gehört zum Plan.";
    case "paused": return a.next ? "Die Einheiten bis dahin gelten nicht als verpasst." : "Nichts gilt als verpasst – der Plan wartet, bis du ihn fortsetzt.";
    case "before": return a.next ? `Erste Einheit in ${daysBetween(today, a.next.d)} Tag${daysBetween(today, a.next.d) === 1 ? "" : "en"}.` : "";
    case "finished": return "Zeit für ein paar lockere Tage – danach passt ein neuer Plan.";
    case "stale": return "RideApp am Rechner starten – dann kommen die nächsten Wochen.";
  }
}
export const STATE_LABEL: Record<AgendaState, string> = { open: "geplant", today: "heute", done: "erledigt", replaced: "durch andere Fahrt ersetzt", missed: "verpasst", paused: "Pause", unknown: "noch nicht abgeglichen" };
export const STATE_ICON: Record<AgendaState, string> = { open: "•", today: "▶", done: "✓", replaced: "↺", missed: "–", paused: "⏸", unknown: "?" };

// ---------- Kalender (.ics) ----------
const icsText = (s: string) => s.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,");
/** Zeilen ueber 75 Byte falten (RFC 5545), ohne ein Zeichen zu zerteilen */
function fold(line: string): string {
  const out: string[] = [];
  let cur = "", bytes = 0;
  for (const c of line) {
    const cp = c.codePointAt(0)!, n = cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    if (bytes + n > 74) { out.push(cur); cur = " "; bytes = 1; }
    cur += c; bytes += n;
  }
  return [...out, cur].join("\r\n");
}
const stamp = (d: Date) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
export interface IcsOptions { /** Beginn „HH:MM“ (Ortszeit) */ time: string; /** Erinnerung vorher in Minuten */ remindMin: number; now?: number }
/**
 * Offene Einheiten als Kalenderdatei mit Erinnerung. Zeiten ohne Zeitzone (gelten dort, wo man gerade ist).
 * Feste Kennung je Plan, Woche und Wochentag: erneutes Einlesen aktualisiert die Termine, statt sie zu verdoppeln
 * (sofern der Kalender das unterstuetzt).
 */
export function planIcs(p: PlanDigest, items: AgendaItem[], o: IcsOptions): string {
  const [hh, mm] = (/^([01]\d|2[0-3]):[0-5]\d$/.test(o.time) ? o.time : "18:00").split(":").map(Number) as [number, number];
  const remind = Math.max(0, Math.min(1440, Math.round(o.remindMin))), now = new Date(o.now ?? Date.now());
  const local = (d: string, plusMin: number) => { const t = new Date(dayNo(d) * DAY + (hh * 60 + mm + plusMin) * 60_000); return stamp(t).slice(0, -1); };
  const key = p.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "plan";
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//RideApp//Trainingsplan//DE", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  for (const x of items) {
    if (x.state !== "today" && x.state !== "open") continue;
    lines.push("BEGIN:VEVENT", `UID:rideapp-${key}-${p.start}-${x.d}`, `DTSTAMP:${stamp(now)}`, `SEQUENCE:${Math.floor(now.getTime() / 60_000) % 2_000_000_000}`,
      `DTSTART:${local(x.d, 0)}`, `DTEND:${local(x.d, Math.max(1, Math.round(x.min)))}`,
      `SUMMARY:${icsText(`🚴 ${KIND_LABEL[x.k]}: ${x.n}`)}`, `DESCRIPTION:${icsText(`${p.name} · ${Math.round(x.min)} min · ${Math.round(x.tss)} TSS`)}`,
      "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsText(`${KIND_LABEL[x.k]}: ${x.n}`)}`, `TRIGGER:-PT${remind}M`, "END:VALARM", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return `${lines.map(fold).join("\r\n")}\r\n`;
}
