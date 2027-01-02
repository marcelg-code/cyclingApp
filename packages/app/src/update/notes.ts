/** Versionsnotizen (einfaches Markdown) → Bausteine. Kein HTML: alles wird als Text gezeichnet, Bilder und Links nur als Text. */
export interface Span { text: string; bold?: boolean }
export type NoteBlock = { kind: "h" | "p"; spans: Span[] } | { kind: "ul"; items: Span[][] };

/** Abschnitte, die beim Update per Klick nichts bringen */
const SKIP = /^(installation|community-server|download)/i;

export function inline(t: string): Span[] {
  const plain = t.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/`([^`]+)`/g, "$1").replace(/(^|[\s(„])\*([^*\s][^*]*)\*(?!\*)/g, "$1$2");
  return plain.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((x) => (x.startsWith("**") && x.endsWith("**") && x.length > 4 ? { text: x.slice(2, -2), bold: true } : { text: x }));
}

export function parseNotes(md: string): NoteBlock[] {
  const out: NoteBlock[] = [];
  let skip = false, para: string[] = [], items: string[] = [];
  const flush = () => {
    if (para.length) { const s = inline(para.join(" ").trim()); if (s.some((x) => x.text.trim())) out.push({ kind: "p", spans: s }); }
    if (items.length) out.push({ kind: "ul", items: items.map(inline) });
    para = []; items = [];
  };
  for (const raw of md.replace(/\r/g, "").split("\n")) {
    const line = raw.trim(), h = /^(#{1,6})\s+(.*)$/.exec(line), li = /^(?:[-*]|\d+\.)\s+(.*)$/.exec(line);
    if (h) {
      flush();
      if (h[1]!.length === 1) { skip = false; continue; } // Titel „RideApp x.y.z“ steht schon im Kopf
      if (h[1]!.length === 2) skip = SKIP.test(h[2]!);
      if (!skip) out.push({ kind: "h", spans: inline(h[2]!) });
    } else if (skip) continue;
    else if (!line || /^(\||---|!\[)/.test(line)) flush();
    else if (li) { if (para.length) flush(); items.push(li[1]!); }
    else if (items.length) items[items.length - 1] += ` ${line}`;
    else para.push(line);
  }
  flush();
  return out.filter((b, i) => b.kind !== "h" || (out[i + 1] && out[i + 1]!.kind !== "h")); // Ueberschrift ohne Inhalt weg
}
