import { describe, expect, it } from "vitest";
import { DEFAULT_SCALE, cardLevel, practiceProgress, SCALES, forecast, gradeFor, nextGradeUp, parseQuickMarks, topicShares, type TItem, type TResult, type TTopic } from "./examTargets";

const TODAY = new Date(2026, 11, 10);
const topics: TTopic[] = [{ id: "alg", name: "Algebra", weight: 60 }, { id: "geo", name: "Geometry", weight: 40 }];
const res = (id: string, date: string, kind = "school_test"): TResult => ({ id, name: id, taken_on: date, kind });
const item = (result_id: string, topic_id: string | null, scored: number, max: number): TItem => ({ result_id, topic_id, scored, max });
const run = (items: TItem[], results: TResult[], over: Partial<Parameters<typeof forecast>[0]> = {}) => forecast({ topics, results, items, scale: DEFAULT_SCALE, targetGrade: "A", today: TODAY, ...over });

describe("grades", () => {
  it("maps a percentage to the highest band it reaches", () => {
    expect(gradeFor(DEFAULT_SCALE, 85)).toBe("A"); expect(gradeFor(DEFAULT_SCALE, 80)).toBe("A"); expect(gradeFor(DEFAULT_SCALE, 79.9)).toBe("B"); expect(gradeFor(DEFAULT_SCALE, 3)).toBe("F"); expect(gradeFor([], 50)).toBeNull();
  });
  it("finds the next grade up", () => { expect(nextGradeUp(DEFAULT_SCALE, 72)?.grade).toBe("A"); expect(nextGradeUp(DEFAULT_SCALE, 95)).toBeNull(); });
  it("every preset is listed from highest to lowest and ends at 0", () => {
    for (const s of SCALES) { const m = s.bands.map((b) => b.min); expect([...m].sort((a, b) => b - a)).toEqual(m); expect(m[m.length - 1]).toBe(0); }
  });
});

describe("topic shares", () => {
  it("normalises weights, fills missing ones with the average, and falls back to equal shares", () => {
    const s = topicShares([{ id: "a", name: "a", weight: 30 }, { id: "b", name: "b", weight: 10 }, { id: "c", name: "c", weight: null }]);
    expect(s.a + s.b + s.c).toBeCloseTo(1); expect(s.c).toBeCloseTo(20 / 60); expect(topicShares([{ id: "a", name: "a", weight: null }, { id: "b", name: "b", weight: null }]).a).toBeCloseTo(0.5);
  });
});

describe("forecast", () => {
  it("has nothing to say before any marks are logged", () => {
    const f = run([], []); expect(f.hasData).toBe(false); expect(f.pct).toBeNull(); expect(f.confidence).toBe("none"); expect(f.topics).toHaveLength(2);
  });
  it("weights topics by their share of the exam and finds the weak one", () => {
    const f = run([item("t1", "alg", 18, 20), item("t1", "geo", 4, 20)], [res("t1", "2026-12-08")]);
    const alg = f.topics.find((t) => t.id === "alg")!, geo = f.topics.find((t) => t.id === "geo")!;
    expect(alg.pct!).toBeGreaterThan(geo.pct!); expect(f.focus[0].id).toBe("geo"); expect(f.pct!).toBeGreaterThan(geo.pct!); expect(f.pct!).toBeLessThan(alg.pct!);
    expect(f.low!).toBeLessThan(f.pct!); expect(f.high!).toBeGreaterThan(f.pct!); expect(f.confidence).toBe("fair");
  });
  it("is cautious with thin evidence: more marks narrow the range", () => {
    const few = run([item("a", "alg", 8, 10), item("a", "geo", 8, 10)], [res("a", "2026-12-08")]);
    const many = run([item("a", "alg", 80, 100), item("a", "geo", 80, 100)], [res("a", "2026-12-08")]);
    expect(many.high! - many.low!).toBeLessThan(few.high! - few.low!);
  });
  it("a whole-paper result counts toward the forecast and the topic average, without pretending to be a topic", () => {
    const f = run([item("m", null, 70, 100)], [res("m", "2026-12-08", "mock")]);
    expect(f.hasData).toBe(true); expect(f.pct!).toBeCloseTo(70, 0); expect(f.tested).toBe(0); expect(f.unsortedMarks).toBe(100); expect(f.grade).toBe("B");
  });
  it("older results count less than recent ones", () => {
    const old = run([item("o", "alg", 0, 20), item("n", "alg", 20, 20)], [res("o", "2025-06-01"), res("n", "2026-12-08")]);
    const same = run([item("o", "alg", 0, 20), item("n", "alg", 20, 20)], [res("o", "2026-12-08"), res("n", "2026-12-08")]);
    expect(old.topics[0].pct!).toBeGreaterThan(same.topics[0].pct!);
  });
  it("quizzes count a little less than full tests", () => {
    const test = run([item("a", "alg", 10, 10), item("b", "alg", 0, 10)], [res("a", "2026-12-08", "school_test"), res("b", "2026-12-08", "school_test")]);
    const mixed = run([item("a", "alg", 10, 10), item("b", "alg", 0, 10)], [res("a", "2026-12-08", "quiz"), res("b", "2026-12-08", "school_test")]);
    expect(mixed.topics[0].pct!).toBeLessThan(test.topics[0].pct!);
  });
  it("reports the gap to the target grade and the points available from each topic", () => {
    const f = run([item("t", "alg", 10, 20), item("t", "geo", 10, 20)], [res("t", "2026-12-08")], { targetGrade: "A" });
    expect(f.targetPct).toBe(80); expect(f.gap!).toBeGreaterThan(20); expect(f.topics.reduce((a, t) => a + t.potential, 0)).toBeCloseTo(f.gap!, 0);
    expect(run([item("t", "alg", 10, 20)], [res("t", "2026-12-08")], { targetGrade: null }).gap).toBeNull();
  });
  it("shows how a topic is moving", () => {
    const f = run([item("a", "alg", 4, 10), item("b", "alg", 9, 10), item("a", "geo", 8, 10), item("b", "geo", 3, 10)], [res("a", "2026-11-01"), res("b", "2026-12-05")]);
    expect(f.topics.find((t) => t.id === "alg")!.trend).toBe("up"); expect(f.topics.find((t) => t.id === "geo")!.trend).toBe("down");
  });
  it("ignores marks for topics that no longer exist (they become unsorted) and bad rows", () => {
    const f = run([item("t", "gone", 5, 10), item("t", "alg", 5, 10), item("ghost", "alg", 9, 10), item("t", "alg", 1, 0)], [res("t", "2026-12-08")]);
    expect(f.unsortedMarks).toBe(10); expect(f.marks).toBe(20); expect(f.results[0].unsorted).toBe(10);
  });
  it("works for an exam with no topics at all", () => {
    const f = forecast({ topics: [], results: [res("t", "2026-12-08")], items: [item("t", null, 60, 100)], scale: [], targetGrade: null, today: TODAY });
    expect(f.pct!).toBeCloseTo(60, 0); expect(f.grade).toBe("C"); expect(f.coverage).toBe(1);
  });
});

describe("quick marks", () => {
  it("reads 'Topic 6/8' lists in several spellings", () => {
    const r = parseQuickMarks("Algebra 6/8, Geometry: 4 / 10\nTrig 7 out of 9; Word problems = 3/5");
    expect(r.rows).toEqual([{ topic: "Algebra", scored: 6, max: 8 }, { topic: "Geometry", scored: 4, max: 10 }, { topic: "Trig", scored: 7, max: 9 }, { topic: "Word problems", scored: 3, max: 5 }]); expect(r.bad).toEqual([]);
  });
  it("reports what it could not read", () => { const r = parseQuickMarks("Algebra 9/8, hello, 5/10"); expect(r.bad).toEqual(["Algebra 9/8", "hello"]); expect(r.rows).toEqual([{ topic: "", scored: 5, max: 10 }]); });
});

describe("practice goals", () => {
  const res = (n: number, kind: string, daysAgo: number): TResult[] => Array.from({ length: n }, (_, i) => ({ id: `${kind}${daysAgo}${i}`, name: kind, kind, taken_on: `2026-12-${String(10 - daysAgo).padStart(2, "0")}` }));
  const row = (rows: ReturnType<typeof practiceProgress>, k: string) => rows.find((r) => r.key === k)!;
  it("counts mocks and past papers separately", () => {
    const rows = practiceProgress({ results: [...res(2, "mock", 1), ...res(3, "past_paper", 2), ...res(1, "quiz", 1)], goals: { mocks: 6, papers: 3 }, cardLevel: null, daysLeft: 20, today: TODAY });
    expect(row(rows, "mocks").done).toBe(2); expect(row(rows, "papers").done).toBe(3); expect(row(rows, "papers").status).toBe("reached");
  });
  it("projects the current pace to exam day", () => {
    const rows = practiceProgress({ results: res(4, "mock", 5), goals: { mocks: 10 }, cardLevel: null, daysLeft: 28, today: TODAY }); const m = row(rows, "mocks");
    expect(m.projected).toBe(8); expect(m.status).toBe("behind"); expect(m.perWeekNeeded).toBe(1.5);
    expect(row(practiceProgress({ results: res(4, "mock", 5), goals: { mocks: 8 }, cardLevel: null, daysLeft: 28, today: TODAY }), "mocks").status).toBe("on_pace");
  });
  it("has no status without a goal, and does not project past the exam", () => {
    const rows = practiceProgress({ results: res(2, "mock", 3), goals: {}, cardLevel: null, daysLeft: -4, today: TODAY }); expect(row(rows, "mocks").status).toBe("no_goal"); expect(row(rows, "mocks").projected).toBe(2);
  });
  it("flashcard level uses only topics that match the exam's topics", () => {
    const st = [{ topic: "Optics", n: 10, reviewed: 10, avg_ease: 2.5, weakness: 0.2, decks: [] }, { topic: "Waves", n: 10, reviewed: 5, avg_ease: 2.5, weakness: 0.5, decks: [] }, { topic: "History", n: 50, reviewed: 50, avg_ease: 2.5, weakness: 0, decks: [] }];
    expect(cardLevel(st, ["optics", "WAVES"])).toBe(Math.round((100 * (10 * 0.8 + 10 * 0.5 * 0.5)) / 20)); expect(cardLevel(st, ["Chemistry"])).toBeNull();
    expect(row(practiceProgress({ results: [], goals: { cards: 80 }, cardLevel: 60, daysLeft: 10, today: TODAY }), "cards").status).toBe("working");
  });
});
