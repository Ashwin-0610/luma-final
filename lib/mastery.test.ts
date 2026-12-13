import { describe, expect, it } from "vitest";
import { answerMaster, currentCard, roundPct, startMaster, type MasterCard } from "./mastery";

const mk = (topic: string, n: number): MasterCard[] => Array.from({ length: n }, (_, i) => ({ uid: `${topic}${i}`, topic }));
const noShuffle = (cards: MasterCard[]) => startMaster(cards, () => 0.5, false);
const play = (s: ReturnType<typeof noShuffle>, answers: boolean[]) => answers.reduce((st, a) => answerMaster(st, a, () => 0.5, false), s);

describe("master topics", () => {
  it("goes through topics in order, with 'no topic' last", () => {
    const s = noShuffle([...mk("", 1), ...mk("Zeta", 1), ...mk("Alpha", 1)]); expect(s.topics).toEqual(["Alpha", "Zeta", ""]);
  });
  it("moves to the next topic after a clean round", () => {
    let s = noShuffle([...mk("A", 3), ...mk("B", 2)]); s = play(s, [true, true, true]); expect(s.ti).toBe(1); expect(s.mastered).toEqual(["A"]); expect(currentCard(s)!.topic).toBe("B"); expect(s.n).toBe(0);
  });
  it("repeats the topic with a fresh score when the round was not clean enough", () => {
    let s = noShuffle(mk("A", 5)); s = play(s, [true, true, false, true, true]); expect(s.ti).toBe(0); expect(s.rounds).toBe(2); expect(s.lastPct).toBe(80); expect(s.ok).toBe(0); expect(s.n).toBe(0); expect(s.i).toBe(0);
    s = play(s, [true, true, true, true, true]); expect(s.done).toBe(true); expect(s.mastered).toEqual(["A"]);
  });
  it("a couple of slips in a big topic are allowed; more are not", () => {
    const big = mk("A", 20); expect(play(noShuffle(big), [...Array(18).fill(true), false, false]).done).toBe(true); expect(play(noShuffle(big), [false, false, false, ...Array(17).fill(true)]).done).toBe(false);
  });
  it("finishes when every topic is mastered, and ignores answers after that", () => {
    let s = noShuffle([...mk("A", 1), ...mk("B", 1)]); s = play(s, [true, true]); expect(s.done).toBe(true); expect(currentCard(s)).toBeNull(); expect(answerMaster(s, false)).toBe(s); expect(s.mastered).toEqual(["A", "B"]);
  });
  it("handles an empty scope and reports the round score", () => {
    expect(startMaster([]).done).toBe(true); expect(roundPct({ ok: 3, n: 4 })).toBe(75); expect(roundPct({ ok: 0, n: 0 })).toBe(0);
  });
  it("shuffles each round but never loses or repeats a card", () => {
    let s = startMaster(mk("A", 10), () => 0.3); const ids = (x: typeof s) => x.list.map((c) => c.uid).sort(); const first = ids(s);
    s = Array.from({ length: 10 }).reduce<typeof s>((st) => answerMaster(st, false, () => 0.9), s); expect(s.rounds).toBe(2); expect(ids(s)).toEqual(first);
  });
});
