/**
 * Master topics — work through the cards one topic at a time. Every card in the topic is asked once per round; the topic is
 * mastered when a whole round is (almost) all correct, otherwise the same topic comes round again with the score reset.
 * Same rule as StudyCard. The pass mark is an internal constant on purpose: the screen tells students to go for a clean round, not to chase a number.
 * Pure state machine (no React, no network); the page applies spaced-repetition updates itself.
 */
export const MASTER_PASS = 0.9;
export const NO_TOPIC = "";

export type MasterCard = { uid: string; topic: string };
export type MasterState<T extends MasterCard> = {
  topics: string[]; byTopic: Record<string, T[]>; ti: number;   // topic index
  list: T[]; i: number;                                          // this round's cards and position
  ok: number; n: number;                                         // this round so far
  rounds: number;                                                // rounds taken on this topic (1 = first)
  lastPct: number | null;                                        // score of the previous round of this topic (for the "go again" note)
  mastered: string[]; done: boolean;
};

const key = (t: string) => t.trim();
export const topicLabel = (t: string) => (t === NO_TOPIC ? "No topic" : t);
function shuffled<T>(a: T[], rng: () => number) { const x = [...a]; for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; }

export function startMaster<T extends MasterCard>(cards: T[], rng: () => number = Math.random, shuffle = true): MasterState<T> {
  const byTopic: Record<string, T[]> = {}; for (const c of cards) (byTopic[key(c.topic)] ??= []).push(c);
  const topics = Object.keys(byTopic).sort((a, b) => (a === NO_TOPIC ? 1 : b === NO_TOPIC ? -1 : a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })));
  return { topics, byTopic, ti: 0, list: topics.length ? (shuffle ? shuffled(byTopic[topics[0]], rng) : byTopic[topics[0]]) : [], i: 0, ok: 0, n: 0, rounds: 1, lastPct: null, mastered: [], done: topics.length === 0 };
}
export const currentCard = <T extends MasterCard>(s: MasterState<T>): T | null => (s.done ? null : s.list[s.i] ?? null);
export const roundPct = (s: { ok: number; n: number }) => (s.n ? Math.round((100 * s.ok) / s.n) : 0);

/** Records an answer for the current card and moves on: next card, repeat the topic, or the next topic. */
export function answerMaster<T extends MasterCard>(s: MasterState<T>, correct: boolean, rng: () => number = Math.random, shuffle = true): MasterState<T> {
  if (s.done || !s.list[s.i]) return s;
  const ok = s.ok + (correct ? 1 : 0), n = s.n + 1, i = s.i + 1;
  if (i < s.list.length) return { ...s, ok, n, i };
  // round finished
  const cards = s.byTopic[s.topics[s.ti]];
  if (n > 0 && ok / n >= MASTER_PASS) {
    const mastered = [...s.mastered, s.topics[s.ti]]; const ti = s.ti + 1;
    if (ti >= s.topics.length) return { ...s, ok: 0, n: 0, i: 0, ti, list: [], mastered, rounds: 1, lastPct: null, done: true };
    const next = s.byTopic[s.topics[ti]]; return { ...s, ti, list: shuffle ? shuffled(next, rng) : next, i: 0, ok: 0, n: 0, rounds: 1, lastPct: null, mastered };
  }
  return { ...s, list: shuffle ? shuffled(cards, rng) : cards, i: 0, ok: 0, n: 0, rounds: s.rounds + 1, lastPct: Math.round((100 * ok) / n) };
}
