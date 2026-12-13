"use client";
/** Targets data: reads are plain RLS selects of the student's own rows; every write is a validated RPC (0014_study_tools.sql). */
import { useCallback, useEffect, useMemo, useState } from "react";
import { cardLevel, forecast, practiceProgress, DEFAULT_SCALE, type Forecast, type GradeBand, type PracticeGoals, type PracticeRow, type TItem, type TResult, type TTopic } from "./examTargets";
import { errMsg, rpc } from "./hooks";
import { getSupabase } from "./supabase/client";
import type { TopicStat } from "./targeting";

export type TargetData = { topics: (TTopic & { exam_id: string })[]; results: (TResult & { exam_id: string })[]; items: TItem[]; settings: { exam_id: string; scale: GradeBand[]; target_grade: string | null; practice: PracticeGoals }[] };
const EMPTY: TargetData = { topics: [], results: [], items: [], settings: [] };
export const targetsChanged = () => window.dispatchEvent(new Event("targets-changed"));

async function all<T>(build: (a: number, b: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < 20000; from += 1000) { const { data, error } = await build(from, from + 999); if (error) throw new Error(error.message); out.push(...(data ?? [])); if (!data || data.length < 1000) break; }
  return out;
}
let inflight: Promise<TargetData> | null = null, cached: { at: number; data: TargetData } | null = null;
/** One shared load for every component on the page (the Exams list asks once, not once per exam). */
export function loadTargets(force = false): Promise<TargetData> {
  if (!force && cached && Date.now() - cached.at < 15000) return Promise.resolve(cached.data);
  if (inflight) return force ? inflight.then(() => loadTargets(true), () => loadTargets(true)) : inflight;   // a write may have happened since that load started
  const sb = getSupabase();
  inflight = (async () => {
    const [topics, results, items, settings] = await Promise.all([
      all<TData["topics"][number]>((a, b) => sb.from("target_topics").select("id,exam_id,name,weight").order("created_at").range(a, b)),
      all<TData["results"][number]>((a, b) => sb.from("target_results").select("id,exam_id,name,taken_on,kind").order("taken_on", { ascending: false }).range(a, b)),
      all<TItem>((a, b) => sb.from("target_items").select("result_id,topic_id,label,scored,max").range(a, b)),
      all<TData["settings"][number]>((a, b) => sb.from("target_settings").select("exam_id,scale,target_grade,practice").range(a, b)),
    ]);
    const num = (v: unknown) => Number(v);
    const data: TargetData = { topics: topics.map((t) => ({ ...t, weight: t.weight === null ? null : num(t.weight) })), results, items: items.map((i) => ({ ...i, scored: num(i.scored), max: num(i.max) })), settings: settings.map((s) => ({ ...s, practice: s.practice ?? {} })) };
    cached = { at: Date.now(), data }; return data;
  })().finally(() => { inflight = null; });
  return inflight;
}
type TData = TargetData;
const invalidate = () => { cached = null; targetsChanged(); };

export function useTargetData() {
  const [data, setData] = useState<TargetData>(EMPTY); const [loading, setLoading] = useState(true); const [error, setError] = useState<string | null>(null);
  const load = useCallback(async (force = false) => { try { setData(await loadTargets(force)); setError(null); } catch (e) { setError(errMsg(e)); } finally { setLoading(false); } }, []);
  useEffect(() => { load(); const h = () => load(true); window.addEventListener("targets-changed", h); return () => window.removeEventListener("targets-changed", h); }, [load]);
  return { data, loading, error, reload: () => load(true) };
}

export function forecastFor(data: TargetData, examId: string, today = new Date()): Forecast {
  const set = data.settings.find((s) => s.exam_id === examId); const results = data.results.filter((r) => r.exam_id === examId); const ids = new Set(results.map((r) => r.id));
  return forecast({ topics: data.topics.filter((t) => t.exam_id === examId), results, items: data.items.filter((i) => ids.has(i.result_id)), scale: set?.scale?.length ? set.scale : DEFAULT_SCALE, targetGrade: set?.target_grade ?? null, today });
}
/** Mocks, past papers and flashcard level against the goals set for an exam. `stats` = flashcard topic stats. */
export function practiceFor(data: TargetData, examId: string, stats: TopicStat[], daysLeft: number | null, today = new Date()): { rows: PracticeRow[]; goals: PracticeGoals; hasGoals: boolean; level: number | null } {
  const goals = data.settings.find((s) => s.exam_id === examId)?.practice ?? {}; const level = cardLevel(stats, data.topics.filter((t) => t.exam_id === examId).map((t) => t.name));
  return { rows: practiceProgress({ results: data.results.filter((r) => r.exam_id === examId), goals, cardLevel: level, daysLeft, today }), goals, hasGoals: Object.values(goals).some((v) => typeof v === "number"), level };
}
export function useExamForecast(examId: string) { const { data, loading } = useTargetData(); return { loading, forecast: useMemo(() => forecastFor(data, examId), [data, examId]), has: data.results.some((r) => r.exam_id === examId) || data.topics.some((t) => t.exam_id === examId) }; }

/** Per-topic weakness from the student's own test results, in the same shape as flashcard stats, so the planner's "weak chapters first" can use both. */
export function targetTopicStats(data: TargetData, today = new Date()): TopicStat[] {
  const out: TopicStat[] = []; const exams = new Set(data.topics.map((t) => t.exam_id));
  for (const e of exams) {
    const f = forecastFor(data, e, today);
    for (const t of f.topics) if (t.tested && t.pct !== null) out.push({ topic: t.name, n: t.marks, reviewed: t.marks, avg_ease: null, weakness: Math.max(0, Math.min(1, 1 - (t.low ?? t.pct) / 100)), decks: [] });
  }
  return out;
}

// ───── writes ─────
export const saveTopics = async (exam: string, topics: { id?: string; name: string; weight: number | null }[]) => { await rpc("save_target_topics", { p_exam: exam, p_topics: topics }); invalidate(); };
export const saveResult = async (exam: string, id: string | null, name: string, date: string, kind: string, items: { topic: string | null; label?: string; scored: number; max: number }[]) => { const r = await rpc<string>("save_target_result", { p_exam: exam, p_id: id, p_name: name, p_date: date, p_kind: kind, p_items: items }); invalidate(); return r; };
export const removeResult = async (id: string) => { await rpc("delete_target_result", { p_id: id }); invalidate(); };
export const savePractice = async (exam: string, goals: PracticeGoals) => { await rpc("set_target_practice", { p_exam: exam, p_goals: goals }); invalidate(); };
export const saveGoal = async (exam: string, scale: GradeBand[], grade: string | null) => { await rpc("set_target_goal", { p_exam: exam, p_scale: scale, p_grade: grade }); invalidate(); };
