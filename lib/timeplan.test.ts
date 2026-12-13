import { describe, expect, it } from "vitest";
import { blockLabels } from "./planUi";
import { addDays, applyTracked, cleanFocus, explainDay, finishForecast, availHours, blankPlan, buildTimedDay, cleanMix, cleanOverrides, computeSchedule, creditHours, ds, exportPlan, freeSlots, isPracticeDay, normalizePlan, parseDs, type Plan } from "./timeplan";

function jee(): Plan {
  const p = blankPlan();
  p.daily_hours = { monday: 6, tuesday: 6, wednesday: 6, thursday: 6, friday: 6, saturday: 6, sunday: 4 };
  p.syllabuses = [{ id: "syl", name: "JEE", subjects: [
    { id: "phy", name: "Physics", chapters: [{ id: "kin", name: "Kinematics", hours_learn: 4, hours_spent: 0, status: "pending" }, { id: "lom", name: "Laws of Motion", hours_learn: 6, hours_spent: 0 }] },
    { id: "mat", name: "Maths", chapters: [{ id: "cal", name: "Calculus", hours_learn: 5, hours_spent: 1 }] },
  ] }];
  return p;
}
const MON = parseDs("2026-12-07")!; // a Monday

describe("hours", () => {
  it("weekday hours, rest days, holidays, rules", () => {
    const p = jee(); expect(availHours(p, MON)).toBe(6);
    p.no_study_days.push("2026-12-07"); expect(availHours(p, MON)).toBe(0);
    p.no_study_days = []; p.hours_rules.push({ start: "2026-12-07", end: "2026-12-08", hours: 3 }); expect(availHours(p, MON)).toBe(3);
    p.holidays.push("2026-12-08"); expect(availHours(p, parseDs("2026-12-08")!)).toBe(16);
  });
});

describe("schedule", () => {
  it("splits a day between subjects and consumes chapters in order", () => {
    const s = computeSchedule(jee(), MON, 1)["2026-12-07"]; const sum = (id: string) => s.filter((b) => b.subject_id === id).reduce((a, b) => a + b.hours, 0);
    expect(sum("phy")).toBeCloseTo(3, 1); expect(sum("mat")).toBeCloseTo(3, 1);
    expect(s[0]).toMatchObject({ type: "learn", chapter_id: "kin" });
  });
  it("never schedules more learning than remains and overflows to practice", () => {
    const p = jee(); const sch = computeSchedule(p, MON, 14); let learn = 0, overflow = 0;
    for (const bl of Object.values(sch)) for (const b of bl) { if (b.type === "learn") learn += b.hours; if (b.type === "overflow_practice") overflow += b.hours; }
    expect(learn).toBeCloseTo(4 + 6 + 4, 1); expect(overflow).toBeGreaterThan(0);
  });
  it("Sunday is a practice day", () => { const sch = computeSchedule(jee(), parseDs("2026-12-13")!, 1)["2026-12-13"]; expect(sch.every((b) => b.type === "revision")).toBe(true); });
  it("already-logged hours today reduce today's plan", () => {
    const full = computeSchedule(jee(), MON, 1)["2026-12-07"].reduce((a, b) => a + b.hours, 0); const less = computeSchedule(jee(), MON, 1, { loggedTodayHours: 2 })["2026-12-07"].reduce((a, b) => a + b.hours, 0);
    expect(full - less).toBeCloseTo(2, 1);
  });
  it("weak chapters come first", () => { const s = computeSchedule(jee(), MON, 1, { weakness: { lom: 0.9, kin: 0.1 } })["2026-12-07"]; expect(s.find((b) => b.subject_id === "phy")!.chapter_id).toBe("lom"); });
  it("subject fractions and rotation", () => {
    const p = jee(); p.syllabuses[0].subjects[0].hours_daily_frac = 0.75; p.syllabuses[0].subjects[1].hours_daily_frac = 0.25;
    const s = computeSchedule(p, MON, 1)["2026-12-07"]; expect(s.filter((b) => b.subject_id === "phy").reduce((a, b) => a + b.hours, 0)).toBeCloseTo(4.5, 1);
    p.day_rotation = { syl: { monday: "mat" } }; p.syllabuses[0].subjects[1].chapters[0].hours_learn = 20; // enough Maths to fill the day, otherwise spare hours spill into Physics by design
    const r = computeSchedule(p, MON, 1)["2026-12-07"]; expect(new Set(r.map((b) => b.subject_id))).toEqual(new Set(["mat"]));
  });
});

describe("timed day", () => {
  it("keeps study blocks out of sleep and fixed periods", () => {
    const p = jee(); p.day_config.fixed_periods = [{ name: "School", start: "08:00", end: "15:00" }];
    const blocks = computeSchedule(p, MON, 1)["2026-12-07"]; const timed = buildTimedDay(p, MON, blocks);
    for (const t of timed.filter((x) => x.kind === "study")) { expect(t.start_min).toBeGreaterThanOrEqual(7 * 60); expect(t.end_min).toBeLessThanOrEqual(23 * 60); expect(t.start_min >= 15 * 60 || t.end_min <= 8 * 60).toBe(true); }
    expect(freeSlots(p, MON)).toEqual([[420, 480], [900, 1380]]);
  });
  it("today's plan starts after 'now'", () => {
    const p = jee(); const t = buildTimedDay(p, MON, computeSchedule(p, MON, 1)["2026-12-07"], 18 * 60 + 2).filter((x) => x.kind === "study");
    expect(Math.min(...t.map((x) => x.start_min))).toBeGreaterThanOrEqual(18 * 60 + 5);
  });
});

describe("tracking", () => {
  it("timer time reduces remaining learning and exports a time_log", () => {
    const p = jee(); const rows = [{ day: "2026-12-07", subject_id: "phy", chapter_id: "kin", subtopic_id: null, kind: "learn", seconds: 7200 }, { day: "2026-12-07", subject_id: "phy", chapter_id: "kin", subtopic_id: null, kind: "revision", seconds: 3600 }];
    const q = applyTracked(p, rows); expect(q.syllabuses[0].subjects[0].chapters[0].hours_spent).toBe(2); expect(p.syllabuses[0].subjects[0].chapters[0].hours_spent).toBe(0);
    const e = exportPlan(p, rows); expect(e.time_log["2026-12-07"].entries.map((x) => x.type).sort()).toEqual(["learn", "revision"]);
    expect(exportPlan(e, rows).time_log["2026-12-07"].entries.length).toBe(2);
  });
  it("subtopics fill in order and finish the chapter", () => {
    const ch: Parameters<typeof creditHours>[0] = { id: "c", name: "C", subtopics: [{ id: "a", name: "A", hours_learn: 1 }, { id: "b", name: "B", hours_learn: 2 }] };
    expect(creditHours(ch, 2)).toBe(2); expect(ch.subtopics![0].status).toBe("done"); expect(ch.subtopics![1].hours_spent).toBe(1); expect((ch as { status?: string }).status).toBe("learning");
    expect(creditHours(ch, 5)).toBe(1); expect((ch as { status?: string }).status).toBe("done");
  });
  it("normalizePlan repairs garbage", () => { const p = normalizePlan({ syllabuses: [{ id: "s", subjects: "nope" }, null], holidays: "x", day_config: 5 }); expect(p.syllabuses[0].subjects).toEqual([]); expect(p.holidays).toEqual([]); expect(ds(MON)).toBe("2026-12-07"); });
});

describe("day overrides", () => {
  const sum = (bl: { hours: number; subject_id: string }[] | undefined, id?: string) => (bl ?? []).filter((b) => !id || b.subject_id === id).reduce((a, b) => a + b.hours, 0);
  it("a rest-day override schedules nothing; an hours override replaces the usual hours", () => {
    const p = jee(); p.day_overrides = { "2026-12-07": { off: true }, "2026-12-08": { hours: 2.5 } };
    expect(availHours(p, MON)).toBe(0); expect(computeSchedule(p, MON, 1)["2026-12-07"]).toBeUndefined();
    expect(availHours(p, parseDs("2026-12-08")!)).toBe(2.5); expect(sum(computeSchedule(p, parseDs("2026-12-08")!, 1)["2026-12-08"])).toBeCloseTo(2.5, 1);
    expect(availHours(p, parseDs("2026-12-09")!)).toBe(6);
  });
  it("an hours override beats a holiday and a rest day setting", () => {
    const p = jee(); p.holidays.push("2026-12-07"); p.no_study_days.push("2026-12-08"); p.day_overrides = { "2026-12-07": { hours: 3 }, "2026-12-08": { hours: 2 } };
    expect(availHours(p, MON)).toBe(3); expect(availHours(p, parseDs("2026-12-08")!)).toBe(2);
  });
  it("a focus puts the whole day into the chosen subject", () => {
    const p = jee(); p.day_overrides = { "2026-12-07": { subjects: ["mat"] } }; const bl = computeSchedule(p, MON, 1)["2026-12-07"];
    expect(sum(bl, "phy")).toBe(0); expect(sum(bl, "mat")).toBeCloseTo(6, 1);
  });
  it("mode forces a practice day on a weekday, or a learning day on a Sunday", () => {
    const p = jee(); const SUN = parseDs("2026-12-13")!; expect(isPracticeDay(p, SUN)).toBe(true); expect(isPracticeDay(p, MON)).toBe(false);
    p.day_overrides = { "2026-12-07": { mode: "practice" }, "2026-12-13": { mode: "learn" } };
    expect(isPracticeDay(p, MON)).toBe(true); expect(isPracticeDay(p, SUN)).toBe(false);
    expect(computeSchedule(p, MON, 1)["2026-12-07"].every((b) => b.type === "revision")).toBe(true); expect(computeSchedule(p, SUN, 1)["2026-12-13"].some((b) => b.type === "learn")).toBe(true);
  });
  it("one-off busy periods block time for that date only", () => {
    const p = jee(); p.day_overrides = { "2026-12-07": { busy: [{ name: "Dentist", start: "16:00", end: "17:30" }] } };
    const mins = (d: Date) => freeSlots(p, d).reduce((a, [x, y]) => a + (y - x), 0);
    expect(mins(MON)).toBe(mins(parseDs("2026-12-08")!) - 90);
    expect(buildTimedDay(p, MON, computeSchedule(p, MON, 1)["2026-12-07"]).some((b) => b.kind === "fixed" && b.name === "Dentist")).toBe(true);
    expect(buildTimedDay(p, MON, computeSchedule(p, MON, 1)["2026-12-07"]).filter((b) => b.kind === "study").every((b) => b.end_min <= 960 || b.start_min >= 1050)).toBe(true);
  });
  it("junk in a saved plan is dropped, good values are kept, and the day overrides survive import and export", () => {
    const c = cleanOverrides({ "2026-12-07": { hours: 99, note: "  hi  ", busy: [{ name: "x", start: "18:00", end: "17:00" }], mode: "weird" }, "not-a-date": { off: true }, "2026-12-08": "nope" });
    expect(c).toEqual({ "2026-12-07": { hours: 16, note: "hi" } });
    const p = normalizePlan({ syllabuses: [], day_overrides: { "2026-12-07": { off: true } } }); expect(p.day_overrides["2026-12-07"]).toEqual({ off: true }); expect(exportPlan(p, []).day_overrides["2026-12-07"]).toEqual({ off: true });
  });
});

describe("planning split (study mix)", () => {
  const mix = (p: Plan, acts: { name: string; pct: number; kind: "learn" | "flashcards" | "pyq" | "mock" | "revision" | "custom" }[]) => { p.study_mix = { enabled: true, activities: acts.map((a, i) => ({ id: `a${i}`, ...a })), by_subject: {} }; return p; };
  const hrs = (bl: { hours: number; activity?: string }[] | undefined, name: string) => (bl ?? []).filter((b) => b.activity === name).reduce((a, b) => a + b.hours, 0);
  it("splits a subject's day 25 / 50 / 25 and rotates subjects through the week", () => {
    const p = mix(jee(), [{ name: "Flashcards", pct: 25, kind: "flashcards" }, { name: "PYQs", pct: 50, kind: "pyq" }, { name: "Mocks", pct: 25, kind: "mock" }]);
    p.day_rotation = { syl: { monday: "phy", tuesday: "mat" } };
    const mon = computeSchedule(p, MON, 2)["2026-12-07"], tue = computeSchedule(p, MON, 2)["2026-12-08"];
    expect(mon.every((b) => b.subject_id === "phy")).toBe(true); expect(tue.every((b) => b.subject_id === "mat")).toBe(true);
    expect(hrs(mon, "Flashcards")).toBeCloseTo(1.5, 2); expect(hrs(mon, "PYQs")).toBeCloseTo(3, 2); expect(hrs(mon, "Mocks")).toBeCloseTo(1.5, 2); expect(mon.reduce((a, b) => a + b.hours, 0)).toBeCloseTo(6, 2);
  });
  it("percentages are relative, and a learn slice still works through the chapters in order", () => {
    const p = mix(jee(), [{ name: "Learn", pct: 1, kind: "learn" }, { name: "PYQs", pct: 1, kind: "pyq" }]); p.day_rotation = { syl: { monday: "phy" } };
    const bl = computeSchedule(p, MON, 1)["2026-12-07"]; const learn = bl.filter((b) => b.type === "learn");
    expect(learn.reduce((a, b) => a + b.hours, 0)).toBeCloseTo(3, 2); expect(learn[0].chapter_name).toBe("Kinematics"); expect(hrs(bl, "PYQs")).toBeCloseTo(3, 2);
  });
  it("a subject can have its own split, and with splits off nothing changes", () => {
    const p = mix(jee(), [{ name: "PYQs", pct: 100, kind: "pyq" }]); p.study_mix.by_subject = { mat: [{ id: "x", name: "Mocks", pct: 100, kind: "mock" }] };
    const bl = computeSchedule(p, MON, 1)["2026-12-07"]; expect(hrs(bl.filter((b) => b.subject_id === "phy"), "PYQs")).toBeCloseTo(3, 2); expect(hrs(bl.filter((b) => b.subject_id === "mat"), "Mocks")).toBeCloseTo(3, 2);
    p.study_mix.enabled = false; expect(computeSchedule(p, MON, 1)["2026-12-07"][0].activity).toBeUndefined();
  });
  it("a slice too small for a block is folded into the biggest, so no time is lost", () => {
    const p = mix(jee(), [{ name: "PYQs", pct: 99.5, kind: "pyq" }, { name: "Tiny", pct: 0.5, kind: "custom" }]); p.daily_hours.monday = 1; const bl = computeSchedule(p, MON, 1)["2026-12-07"];
    expect(bl.some((b) => b.activity === "Tiny")).toBe(false); expect(bl.reduce((a, b) => a + b.hours, 0)).toBeCloseTo(1, 2);
  });
  it("on a practice day the learn slice becomes revision instead of consuming chapters", () => {
    const p = mix(jee(), [{ name: "Learn", pct: 50, kind: "learn" }, { name: "PYQs", pct: 50, kind: "pyq" }]); const SUN = parseDs("2026-12-13")!;
    const bl = computeSchedule(p, SUN, 1)["2026-12-13"]; expect(bl.some((b) => b.type === "learn")).toBe(false); expect(bl.some((b) => b.activity === "Revision")).toBe(true);
  });
  it("blocks are timed and logged under the activity name, and the mix survives a save/load", () => {
    const p = mix(jee(), [{ name: "PYQs", pct: 100, kind: "pyq" }]); const b = computeSchedule(p, MON, 1)["2026-12-07"][0];
    expect(blockLabels(b).activity).toBe("PYQs"); expect(blockLabels(b).topic).toBeNull();
    const q = normalizePlan(JSON.parse(JSON.stringify(p))); expect(q.study_mix.enabled).toBe(true); expect(q.study_mix.activities[0]).toMatchObject({ name: "PYQs", pct: 100, kind: "pyq" });
    expect(buildTimedDay(p, MON, computeSchedule(p, MON, 1)["2026-12-07"]).filter((x) => x.kind === "study").length).toBeGreaterThan(0);
  });
  it("bad saved data is dropped", () => {
    expect(cleanMix({ enabled: true, activities: [{ name: "x", pct: -5, kind: "pyq" }, { name: "y", pct: 10, kind: "hack" }, { name: "ok", pct: 30, kind: "mock" }], by_subject: { a: "no" } })).toEqual({ enabled: true, activities: [{ id: "act0", name: "ok", pct: 30, kind: "mock" }], by_subject: {} });
    expect(cleanMix(undefined)).toEqual({ enabled: false, activities: [], by_subject: {} });
  });
});

describe("exam focus", () => {
  const mk = (examIn: number | null, enabled = true) => {
    const p = blankPlan(); const day = new Date(2026, 5, 1); // a Monday
    p.exam_focus = { enabled, days: 21 }; p.daily_hours = { monday: 4, tuesday: 4, wednesday: 4, thursday: 4, friday: 4, saturday: 4, sunday: 4 };
    const ch = (id: string) => ({ id, name: id, hours_learn: 100, hours_spent: 0, status: "pending" });
    p.syllabuses = [{ id: "s", name: "S", subjects: [
      { id: "phy", name: "Physics", hours_daily_frac: 0.5, chapters: [ch("c1")], exams: examIn === null ? [] : [{ name: "Mock", date: ds(addDays(day, examIn)) }] },
      { id: "mat", name: "Maths", hours_daily_frac: 0.5, chapters: [ch("c2")] },
    ] }];
    return { p, day };
  };
  const hrs = (p: ReturnType<typeof blankPlan>, day: Date, sub: string) => (computeSchedule(p, day, 1)[ds(day)] ?? []).filter((b) => b.subject_id === sub).reduce((a, b) => a + b.hours, 0);
  it("shifts time toward the subject whose exam is close", () => { const { p, day } = mk(3); expect(hrs(p, day, "phy")).toBeGreaterThan(hrs(p, day, "mat")); });
  it("does nothing when the exam is far away, passed, or the switch is off", () => {
    for (const [n, on] of [[60, true], [-2, true], [3, false]] as const) { const { p, day } = mk(n, on); expect(hrs(p, day, "phy")).toBeCloseTo(hrs(p, day, "mat"), 1); }
  });
  it("still uses all of the day's hours", () => { const { p, day } = mk(2); expect(hrs(p, day, "phy") + hrs(p, day, "mat")).toBeCloseTo(4, 1); });
  it("explains it, and forecasts a finish date", () => {
    const { p, day } = mk(3); const bl = computeSchedule(p, day, 1)[ds(day)];
    expect(explainDay(p, day, bl).join(" ")).toMatch(/Physics has an exam in 3 days/);
    const f = finishForecast(p, day).find((x) => x.id === "phy")!; expect(f.left).toBe(100); expect(f.finish instanceof Date).toBe(true); expect(typeof f.margin).toBe("number");
  });
  it("cleanFocus defaults on and clamps", () => { expect(cleanFocus(undefined)).toEqual({ enabled: true, days: 21 }); expect(cleanFocus({ enabled: false, days: 999 })).toEqual({ enabled: false, days: 90 }); });
});
