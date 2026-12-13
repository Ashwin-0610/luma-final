/**
 * Exam targets — turn marks from any test (school, mock, past paper, quiz) into: which topics to work on, and a forecast grade.
 * Same method as StudyCard's targeting, made simpler to read:
 *  - every mark is a trial; older results count less (half-life 45 days) and quizzes/homework count a little less than full tests;
 *  - a topic's strength is shrunk toward the student's overall average when there is little evidence (one lucky quiz doesn't prove anything);
 *  - the range uses the Wilson interval, so thin evidence gives a wide range;
 *  - what to study first = the topic's share of the exam × how unproven it is ("marks at stake").
 * Pure functions: no React, no network, no clock (callers pass today).
 */
import { TG_HALFLIFE_DAYS, wilsonLower, type TopicStat } from "./targeting";

export type GradeBand = { grade: string; min: number };
export const SCALES: { id: string; label: string; bands: GradeBand[] }[] = [
  { id: "af", label: "A to F", bands: [{ grade: "A", min: 80 }, { grade: "B", min: 70 }, { grade: "C", min: 60 }, { grade: "D", min: 50 }, { grade: "E", min: 40 }, { grade: "F", min: 0 }] },
  { id: "us", label: "A to F (90 / 80 / 70 / 60)", bands: [{ grade: "A", min: 90 }, { grade: "B", min: 80 }, { grade: "C", min: 70 }, { grade: "D", min: 60 }, { grade: "F", min: 0 }] },
  { id: "cbse", label: "A1 to E (CBSE style)", bands: [{ grade: "A1", min: 91 }, { grade: "A2", min: 81 }, { grade: "B1", min: 71 }, { grade: "B2", min: 61 }, { grade: "C1", min: 51 }, { grade: "C2", min: 41 }, { grade: "D", min: 33 }, { grade: "E", min: 0 }] },
  { id: "ib", label: "7 to 1 (IB style)", bands: [{ grade: "7", min: 80 }, { grade: "6", min: 70 }, { grade: "5", min: 60 }, { grade: "4", min: 50 }, { grade: "3", min: 40 }, { grade: "2", min: 30 }, { grade: "1", min: 0 }] },
  { id: "gcse", label: "9 to 1 (GCSE style)", bands: [{ grade: "9", min: 85 }, { grade: "8", min: 78 }, { grade: "7", min: 70 }, { grade: "6", min: 62 }, { grade: "5", min: 54 }, { grade: "4", min: 46 }, { grade: "3", min: 36 }, { grade: "2", min: 26 }, { grade: "1", min: 0 }] },
];
export const DEFAULT_SCALE = SCALES[0].bands;
export const KINDS = [
  { id: "school_test", label: "School test", weight: 1 }, { id: "mock", label: "Mock exam", weight: 1 }, { id: "past_paper", label: "Past paper", weight: 1 },
  { id: "quiz", label: "Quiz", weight: 0.6 }, { id: "homework", label: "Homework", weight: 0.5 }, { id: "other", label: "Other", weight: 0.6 },
] as const;
export const kindLabel = (id: string) => KINDS.find((k) => k.id === id)?.label ?? "Other";
const kindWeight = (id: string) => KINDS.find((k) => k.id === id)?.weight ?? 0.6;

/** The grade a percentage earns on a scale (bands from highest to lowest). */
export function gradeFor(scale: GradeBand[], pct: number): string | null {
  if (!scale.length) return null; const s = [...scale].sort((a, b) => b.min - a.min);
  return (s.find((b) => pct >= b.min) ?? s[s.length - 1]).grade;
}
export const bandMin = (scale: GradeBand[], grade: string | null | undefined) => (grade ? scale.find((b) => b.grade === grade)?.min ?? null : null);
/** The next grade up from a percentage, e.g. { grade: "A", min: 80 } when you are on a B. */
export function nextGradeUp(scale: GradeBand[], pct: number): GradeBand | null {
  const s = [...scale].sort((a, b) => a.min - b.min); return s.find((b) => b.min > pct) ?? null;
}

export type TTopic = { id: string; name: string; weight: number | null };
export type TResult = { id: string; name: string; taken_on: string; kind: string };
export type TItem = { result_id: string; topic_id: string | null; label?: string; scored: number; max: number };
export type Trend = "up" | "down" | "flat" | null;
export type TopicForecast = {
  id: string; name: string; share: number;            // share of the exam, 0..1
  pct: number | null; low: number | null; high: number | null; // estimate and range, 0..100 (null = no marks at all for the exam yet)
  marks: number;                                        // marks attempted on this topic (raw)
  tested: boolean; last: string | null; trend: Trend;
  atStake: number;                                      // exam points lost if this stays as weak as the cautious estimate
  potential: number;                                    // exam points gained by reaching the target (or full marks without one)
};
export type ResultView = { id: string; name: string; taken_on: string; kind: string; scored: number; max: number; pct: number; topics: { id: string | null; name: string; scored: number; max: number }[]; unsorted: number };
export type Confidence = "none" | "early" | "fair" | "good";
export type Forecast = {
  hasData: boolean; pct: number | null; low: number | null; high: number | null; grade: string | null; gradeLow: string | null; gradeHigh: string | null;
  targetGrade: string | null; targetPct: number | null; gap: number | null;     // gap = target − forecast (positive: below target)
  confidence: Confidence; coverage: number; tested: number; total: number; marks: number;
  trend: Trend; topics: TopicForecast[]; focus: TopicForecast[]; results: ResultView[]; unsortedMarks: number;
};

const PRIOR_MARKS = 8;                // how many marks' worth of "average" a topic is pulled toward when evidence is thin
const SHRINK_Z = 1.44;
const p2 = (n: number) => String(n).padStart(2, "0");
const dayN = (s: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 : NaN; };
const todayN = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
const recency = (date: string, today: Date) => { const a = dayN(date); return Number.isFinite(a) ? 0.5 ** (Math.max(0, todayN(today) - a) / TG_HALFLIFE_DAYS) : 0.5; };
const r1 = (n: number) => Math.round(n * 10) / 10;
const upper = (succ: number, n: number) => { const f = wilsonLower(Math.max(0, n - succ), n, SHRINK_Z); return f === null ? null : 1 - f; };
export const ds = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;

/** Each topic's share of the exam. Topics with a weight use it; the rest get the average of the weighted ones (or all equal if none is weighted). */
export function topicShares(topics: TTopic[]): Record<string, number> {
  if (!topics.length) return {}; const w = topics.filter((t) => t.weight && t.weight > 0).map((t) => t.weight!); const fill = w.length ? w.reduce((a, b) => a + b, 0) / w.length : 1;
  const eff = topics.map((t) => (t.weight && t.weight > 0 ? t.weight : fill)); const sum = eff.reduce((a, b) => a + b, 0) || 1;
  return Object.fromEntries(topics.map((t, i) => [t.id, eff[i] / sum]));
}

export function forecast(input: { topics: TTopic[]; results: TResult[]; items: TItem[]; scale: GradeBand[]; targetGrade: string | null; today: Date }): Forecast {
  const { topics, results, items, today } = input; const scale = input.scale.length ? input.scale : DEFAULT_SCALE;
  const resById = new Map(results.map((r) => [r.id, r])); const shares = topicShares(topics);
  const tot = new Map<string, { s: number; n: number; raw: number; last: string }>(); let S = 0, N = 0, raw = 0, unsorted = 0;
  for (const it of items) {
    const r = resById.get(it.result_id); if (!r || !(it.max > 0)) continue; const w = recency(r.taken_on, today) * kindWeight(r.kind); const sc = Math.max(0, Math.min(it.scored, it.max));
    S += w * sc; N += w * it.max; raw += it.max;
    if (it.topic_id && shares[it.topic_id] !== undefined) { const t = tot.get(it.topic_id) ?? { s: 0, n: 0, raw: 0, last: "" }; t.s += w * sc; t.n += w * it.max; t.raw += it.max; if (r.taken_on > t.last) t.last = r.taken_on; tot.set(it.topic_id, t); } else unsorted += it.max;
  }
  const resultViews: ResultView[] = results.map((r) => {
    const own = items.filter((i) => i.result_id === r.id && i.max > 0); const by = new Map<string | null, { scored: number; max: number }>();
    for (const i of own) { const k = i.topic_id && shares[i.topic_id] !== undefined ? i.topic_id : null; const e = by.get(k) ?? { scored: 0, max: 0 }; e.scored += i.scored; e.max += i.max; by.set(k, e); }
    const scored = own.reduce((a, i) => a + i.scored, 0), max = own.reduce((a, i) => a + i.max, 0);
    return { id: r.id, name: r.name, taken_on: r.taken_on, kind: r.kind, scored, max, pct: max ? r1((100 * scored) / max) : 0,
      topics: [...by.entries()].filter(([k]) => k !== null).map(([k, v]) => ({ id: k, name: topics.find((t) => t.id === k)?.name ?? "", ...v })), unsorted: by.get(null)?.max ?? 0 };
  }).sort((a, b) => b.taken_on.localeCompare(a.taken_on) || a.name.localeCompare(b.name));

  const targetPct = bandMin(scale, input.targetGrade); const hasData = N > 0;
  const base: Forecast = { hasData, pct: null, low: null, high: null, grade: null, gradeLow: null, gradeHigh: null, targetGrade: input.targetGrade && targetPct !== null ? input.targetGrade : null, targetPct, gap: null,
    confidence: "none", coverage: 0, tested: 0, total: topics.length, marks: raw, trend: null, topics: [], focus: [], results: resultViews, unsortedMarks: unsorted };
  if (!hasData) { base.topics = topics.map((t) => ({ id: t.id, name: t.name, share: shares[t.id] ?? 0, pct: null, low: null, high: null, marks: 0, tested: false, last: null, trend: null, atStake: 0, potential: 0 })); return base; }

  const p0 = S / N; const per = new Map<string, Map<string, { scored: number; max: number }>>();       // topic → result → marks (for trend)
  for (const it of items) { if (!it.topic_id || shares[it.topic_id] === undefined || !resById.has(it.result_id)) continue; const m = per.get(it.topic_id) ?? new Map(); const e = m.get(it.result_id) ?? { scored: 0, max: 0 }; e.scored += it.scored; e.max += it.max; m.set(it.result_id, e); per.set(it.topic_id, m); }
  const rows: TopicForecast[] = topics.map((t) => {
    const e = tot.get(t.id) ?? { s: 0, n: 0, raw: 0, last: "" }; const sa = e.s + PRIOR_MARKS * p0, na = e.n + PRIOR_MARKS; const p = sa / na;
    const lo = wilsonLower(sa, na, SHRINK_Z) ?? 0, hi = upper(sa, na) ?? 1; const share = shares[t.id] ?? 0;
    const hist = [...(per.get(t.id)?.entries() ?? [])].map(([rid, v]) => ({ date: resById.get(rid)!.taken_on, pct: v.max ? (100 * v.scored) / v.max : 0 })).sort((a, b) => a.date.localeCompare(b.date));
    const trend: Trend = hist.length >= 2 ? (hist[hist.length - 1].pct - hist[hist.length - 2].pct >= 8 ? "up" : hist[hist.length - 1].pct - hist[hist.length - 2].pct <= -8 ? "down" : "flat") : null;
    return { id: t.id, name: t.name, share, pct: r1(100 * p), low: r1(100 * lo), high: r1(100 * hi), marks: e.raw, tested: e.raw > 0, last: e.last || null, trend,
      atStake: r1(share * 100 * (1 - lo)), potential: r1(share * Math.max(0, (targetPct ?? 100) - 100 * p)) };
  });
  let pct: number, low: number, high: number;
  if (rows.length) { pct = rows.reduce((a, r) => a + r.share * r.pct!, 0); low = rows.reduce((a, r) => a + r.share * r.low!, 0); high = rows.reduce((a, r) => a + r.share * r.high!, 0); }
  else { pct = 100 * p0; low = 100 * (wilsonLower(S, N, SHRINK_Z) ?? 0); high = 100 * (upper(S, N) ?? 1); }
  const tested = rows.filter((r) => r.tested).length; const coverage = rows.length ? tested / rows.length : 1;
  const confidence: Confidence = raw < 30 || coverage < 0.5 ? "early" : raw < 100 || coverage < 0.8 ? "fair" : "good";
  const byDate = [...resultViews].sort((a, b) => a.taken_on.localeCompare(b.taken_on)); let trend: Trend = null;
  if (byDate.length >= 2) { const last = byDate[byDate.length - 1].pct, prev = byDate.slice(Math.max(0, byDate.length - 4), byDate.length - 1); const avg = prev.reduce((a, r) => a + r.pct, 0) / prev.length; trend = last - avg >= 5 ? "up" : last - avg <= -5 ? "down" : "flat"; }
  const gap = targetPct === null ? null : r1(targetPct - pct);
  const focus = [...rows].filter((r) => r.atStake >= 0.5).sort((a, b) => b.atStake - a.atStake || a.name.localeCompare(b.name)).slice(0, 4);
  return { ...base, pct: r1(pct), low: r1(low), high: r1(high), grade: gradeFor(scale, pct), gradeLow: gradeFor(scale, low), gradeHigh: gradeFor(scale, high), gap, confidence, coverage, tested, marks: raw, trend, topics: rows, focus };
}

/** Parses "Algebra 6/8, Geometry 4/10" or one entry per line ("Algebra: 6 / 8", "Algebra 6 out of 8") into rows. Unreadable parts are returned in `bad`. */
export function parseQuickMarks(text: string): { rows: { topic: string; scored: number; max: number }[]; bad: string[] } {
  const rows: { topic: string; scored: number; max: number }[] = [], bad: string[] = [];
  for (const part of text.split(/[\n;,]+/).map((s) => s.trim()).filter(Boolean)) {
    const m = /^(.*?)[\s:=-]*(\d+(?:\.\d+)?)\s*(?:\/|out of|of)\s*(\d+(?:\.\d+)?)$/i.exec(part);
    if (!m) { bad.push(part); continue; } const scored = Number(m[2]), max = Number(m[3]);
    if (!(max > 0) || scored > max || max > 1000) { bad.push(part); continue; } rows.push({ topic: m[1].trim().slice(0, 60), scored, max });
  }
  return { rows, bad };
}

// ───────────── Practice goals: mocks, past papers, flashcard level ─────────────
/** What the student wants to have done before the exam. Missing = no goal. `cards` is a flashcard level in %. */
export type PracticeGoals = { mocks?: number; papers?: number; cards?: number };
export type PracticeRow = {
  key: "mocks" | "papers" | "cards"; label: string; unit: "count" | "pct"; done: number | null; goal: number | null;
  projected: number | null;                 // count rows: where the current pace ends up on exam day
  perWeekNeeded: number | null;             // count rows: what pace would still reach the goal
  status: "reached" | "on_pace" | "behind" | "working" | "no_goal";
};
const normName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/**
 * Flashcard level for an exam, 0..100: of the cards in topics that share a name with the exam's topics, how much is solid.
 * A topic counts by its card number x (share of its cards reviewed) x (1 - weakness). Null when no card topic matches.
 */
export function cardLevel(stats: TopicStat[], examTopicNames: string[]): number | null {
  const want = new Set(examTopicNames.map(normName).filter(Boolean)); const hit = stats.filter((t) => want.has(normName(t.topic)) && t.n > 0); if (!hit.length) return null;
  const total = hit.reduce((a, t) => a + t.n, 0); const solid = hit.reduce((a, t) => a + t.n * (t.reviewed / t.n) * (1 - (t.weakness ?? 0.5)), 0);
  return Math.round((100 * solid) / total);
}
const PACE_WINDOW = 28;
/** Counts of full mocks and past papers against the goals, with a simple "at your pace" projection from the last four weeks. */
export function practiceProgress(input: { results: TResult[]; goals: PracticeGoals; cardLevel: number | null; daysLeft: number | null; today: Date }): PracticeRow[] {
  const { results, goals, daysLeft, today } = input; const tn = todayN(today); const rows: PracticeRow[] = [];
  for (const [key, kind, label] of [["mocks", "mock", "Full mocks"], ["papers", "past_paper", "Past papers"]] as const) {
    const mine = results.filter((r) => r.kind === kind); const done = mine.length; const goal = goals[key] ?? null;
    const recent = mine.filter((r) => { const n = dayN(r.taken_on); return Number.isFinite(n) && tn - n <= PACE_WINDOW; }).length; const perDay = recent / PACE_WINDOW;
    const left = daysLeft !== null && daysLeft > 0 ? daysLeft : 0; const projected = daysLeft === null ? null : r1(done + perDay * left);
    const need = goal !== null && goal > done && left > 0 ? r1((goal - done) / (left / 7)) : null;
    const status: PracticeRow["status"] = goal === null ? "no_goal" : done >= goal ? "reached" : projected !== null && projected >= goal ? "on_pace" : "behind";
    rows.push({ key, label, unit: "count", done, goal, projected, perWeekNeeded: need, status });
  }
  const cg = goals.cards ?? null; const lvl = input.cardLevel;
  rows.push({ key: "cards", label: "Flashcard level", unit: "pct", done: lvl, goal: cg, projected: null, perWeekNeeded: null, status: cg === null ? "no_goal" : lvl !== null && lvl >= cg ? "reached" : "working" });
  return rows;
}
