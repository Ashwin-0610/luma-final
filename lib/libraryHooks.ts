"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { deckSummaries, topicStats, type DeckSummary } from "@/lib/library";
import { targetTopicStats, useTargetData } from "@/lib/targetData";
import { chapterStatsFromRows, topicStatsFromRows, type TopicStat } from "@/lib/targeting";

/** Re-runs `fn` on mount and whenever the library changes (import, review, delete). */
function useLibrary<T>(fn: () => Promise<T>, empty: T) {
  const [data, setData] = useState<T>(empty); const [loading, setLoading] = useState(true); const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => { try { setData(await fn()); setError(null); } catch (e) { setError(e instanceof Error ? e.message : "Could not load"); } finally { setLoading(false); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); window.addEventListener("library-changed", load); return () => window.removeEventListener("library-changed", load); }, [load]);
  return { data, loading, error, reload: load };
}
export function useDecks() { const r = useLibrary<DeckSummary[]>(deckSummaries, []); return { decks: r.data, loading: r.loading, error: r.error, reload: r.reload }; }
/** Flashcard recall per topic (and per chapter tag), from the server, for the planner's targeting. */
export function useTopicStats(): { topics: TopicStat[]; cardTopics: TopicStat[]; cardChapters: TopicStat[]; loading: boolean } {
  const r = useLibrary<{ all: TopicStat[]; only: TopicStat[]; chapters: TopicStat[] }>(async () => { const rows = await topicStats(); const only = topicStatsFromRows(rows); const chapters = chapterStatsFromRows(rows); return { all: [...only, ...chapters], only, chapters }; }, { all: [], only: [], chapters: [] });
  // Marks the student logged under Targets feed the planner's "weak chapters first" too (matched by topic name, like flashcards).
  const t = useTargetData(); const fromTests = useMemo(() => targetTopicStats(t.data), [t.data]);
  return { topics: useMemo(() => [...r.data.all, ...fromTests], [r.data.all, fromTests]), cardTopics: r.data.only, cardChapters: r.data.chapters, loading: r.loading };
}
