import { useEffect, useMemo, useRef, useState } from "react";
import { KNOWLEDGE_GROUPS, knowledgeTopic, searchKnowledge, topicLabel, type KnowledgeBlock, type KnowledgeTopic } from "@rideapp/core";

/** Wissen: Theorie und Hintergründe zu allen Kennzahlen – Suche, Gruppen, je Thema Theorie, Formel, „So rechnet RideApp“, Quellen. */
export function KnowledgeScreen({ topic }: { topic?: string | null }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(topic ?? null);
  const refs = useRef(new Map<string, HTMLElement>());
  useEffect(() => { if (topic) { setQ(""); setOpen(topic); } }, [topic]);
  useEffect(() => {
    if (!open) return;
    const el = refs.current.get(open);
    if (el) { el.scrollIntoView?.({ block: "start", behavior: "smooth" }); el.focus({ preventScroll: true }); }
  }, [open]);
  const hits = useMemo(() => searchKnowledge(q), [q]);
  const searching = q.trim().length > 0;

  const card = (t: KnowledgeTopic) => (
    <TopicCard key={t.id} t={t} open={open === t.id || searching} onToggle={() => setOpen(open === t.id ? null : t.id)}
      onRelated={(id) => { setQ(""); setOpen(id); }} cardRef={(el) => { if (el) refs.current.set(t.id, el); else refs.current.delete(t.id); }} />
  );

  return (
    <div className="knowledge">
      <header className="kn-head">
        <div>
          <h2>Wissen</h2>
          <p className="muted">Theorie und Hintergründe zu allen Kennzahlen – und wie RideApp sie berechnet.</p>
        </div>
        <input className="search" type="search" placeholder="Suchen, z. B. TSS, Form, Brezn …" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Wissen durchsuchen" />
      </header>
      {!searching && (
        <nav className="kn-index" aria-label="Themen">
          {KNOWLEDGE_GROUPS.map((g) => (
            <div key={g.id} className="kn-index-group">
              <b>{g.icon} {g.title}</b>
              {hitsOf(g.id).map((t) => (
                <button key={t.id} type="button" className={open === t.id ? "on" : ""} onClick={() => setOpen(t.id)}>{topicLabel(t)}</button>
              ))}
            </div>
          ))}
        </nav>
      )}
      {searching
        ? <section aria-label="Suchergebnisse">{hits.length ? hits.map(card) : <p className="muted panel">Nichts gefunden.</p>}</section>
        : KNOWLEDGE_GROUPS.map((g) => (
          <section key={g.id} className="kn-group" aria-labelledby={`kn-g-${g.id}`}>
            <h3 id={`kn-g-${g.id}`}>{g.icon} {g.title}</h3>
            {hitsOf(g.id).map(card)}
          </section>
        ))}
      <p className="muted small kn-foot">Richtwerte zur Orientierung – keine medizinische Beratung. Ausführlicher: docs/PHYSICS.md, docs/TRAINING.md, docs/FUELING.md.</p>
    </div>
  );

  function hitsOf(group: string) { return hits.filter((t) => t.group === group); }
}

function TopicCard({ t, open, onToggle, onRelated, cardRef }: {
  t: KnowledgeTopic; open: boolean; onToggle: () => void; onRelated: (id: string) => void; cardRef: (el: HTMLElement | null) => void;
}) {
  return (
    <article className={`panel kn-topic ${open ? "open" : ""}`} ref={cardRef} tabIndex={-1} id={`wissen-${t.id}`}>
      <button type="button" className="kn-title" aria-expanded={open} onClick={onToggle}>
        <span><b>{t.title}</b>{t.abbr && <span className="kn-abbr">{t.abbr}</span>}</span>
        <span className="muted small">{t.short}</span>
      </button>
      {open && (
        <div className="kn-body">
          {t.body.map((b, i) => <Block key={i} b={b} />)}
          <div className="kn-inapp"><b>So rechnet RideApp</b><p>{t.inApp}</p></div>
          {t.related?.length ? (
            <p className="kn-related"><span className="muted small">Siehe auch:</span>{" "}
              {t.related.map((id) => { const r = knowledgeTopic(id); return r ? <button key={id} type="button" className="chip" onClick={() => onRelated(id)}>{topicLabel(r)}</button> : null; })}
            </p>
          ) : null}
          {t.sources?.length ? (
            <details className="kn-sources"><summary className="muted small">Quellen</summary><ul>{t.sources.map((s) => <li key={s} className="small muted">{s}</li>)}</ul></details>
          ) : null}
        </div>
      )}
    </article>
  );
}

function Block({ b }: { b: KnowledgeBlock }) {
  if ("p" in b) return <p>{b.p}</p>;
  if ("list" in b) return <ul>{b.list.map((x) => <li key={x}>{x}</li>)}</ul>;
  if ("formula" in b) return <div className="kn-formula"><code>{b.formula}</code>{b.note && <span className="muted small">{b.note}</span>}</div>;
  return (
    <table className="kn-table">
      <thead><tr>{b.table.head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
      <tbody>{b.table.rows.map((r) => <tr key={r.join("|")}>{r.map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody>
    </table>
  );
}
