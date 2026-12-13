/** Flashcards sorted chapter → topic. Pure: the server sends counts per (chapter, topic); this orders and groups them. */
export type OutlineRow = { chapter: string; topic: string; n: number; fresh: number; due: number };
export type OutlineTopic = { name: string; n: number; fresh: number; due: number };
export type OutlineChapter = { name: string; n: number; fresh: number; due: number; topics: OutlineTopic[]; inPlan: boolean };
export const NO_CHAPTER = "";
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Chapters come in the order of the student's own syllabus (planner) when the names match, then any others A to Z,
 * and cards with no chapter last. Inside a chapter, topics with the most due cards come first, then A to Z.
 */
export function buildOutline(rows: OutlineRow[], planOrder: string[] = []): OutlineChapter[] {
  const rank = new Map<string, number>(); planOrder.forEach((c, i) => { const k = norm(c); if (k && !rank.has(k)) rank.set(k, i); });
  const by = new Map<string, OutlineChapter>();
  for (const r of rows) {
    const c = by.get(r.chapter) ?? { name: r.chapter, n: 0, fresh: 0, due: 0, topics: [], inPlan: rank.has(norm(r.chapter)) };
    c.n += r.n; c.fresh += r.fresh; c.due += r.due; const t = c.topics.find((x) => x.name === r.topic);
    if (t) { t.n += r.n; t.fresh += r.fresh; t.due += r.due; } else c.topics.push({ name: r.topic, n: r.n, fresh: r.fresh, due: r.due });
    by.set(r.chapter, c);
  }
  const out = [...by.values()]; for (const c of out) c.topics.sort((a, b) => b.due - a.due || a.name.localeCompare(b.name));
  return out.sort((a, b) => {
    if ((a.name === NO_CHAPTER) !== (b.name === NO_CHAPTER)) return a.name === NO_CHAPTER ? 1 : -1;
    const ra = rank.get(norm(a.name)), rb = rank.get(norm(b.name));
    if (ra !== undefined && rb !== undefined) return ra - rb; if (ra !== undefined) return -1; if (rb !== undefined) return 1;
    return a.name.localeCompare(b.name);
  });
}
/** Topics to offer for a chapter choice ("" = all chapters: every topic once, merged across chapters). */
export function topicsFor(outline: OutlineChapter[], chapter: string): OutlineTopic[] {
  if (chapter) return outline.find((c) => c.name === chapter)?.topics ?? [];
  const m = new Map<string, OutlineTopic>();
  for (const c of outline) for (const t of c.topics) { const x = m.get(t.name); if (x) { x.n += t.n; x.fresh += t.fresh; x.due += t.due; } else m.set(t.name, { ...t }); }
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
}
export const countLabel = (x: { n: number; due: number }) => `${x.n} card${x.n === 1 ? "" : "s"}${x.due ? `, ${x.due} due` : ""}`;
