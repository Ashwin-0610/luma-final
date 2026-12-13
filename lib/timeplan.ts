/**
 * Time plan engine — a TypeScript port of the StudyCard "Time Manager" (timeplan.json, schema v5).
 * Pure functions only: no React, no network, no clock (callers pass the dates), so it is unit-testable and
 * imports/exports the same JSON the local Python planner uses.
 *
 * Model:  syllabus → subject → chapter (→ subtopic), each with learning hours; daily hours by weekday (+ rules,
 * holidays, rest days); a split between syllabuses/subjects; day_config (sleep + fixed periods) that leaves the
 * free slots the day's study blocks are placed into. Sundays and holidays are practice/revision days.
 */

export const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
export const MIN_LEARN = 10 / 60, MIN_REV = 5 / 60, MAX_DAILY = 16, HOLIDAY_H = 16;

export type Subtopic = { id: string; name: string; hours_learn: number; hours_spent?: number; status?: string };
export type Chapter = {
  id: string; name: string; hours_learn?: number; hours_spent?: number; status?: "pending" | "learning" | "done" | string;
  priority?: number; weightage?: number; subtopics?: Subtopic[]; [k: string]: unknown;
};
export type Subject = {
  id: string; name: string; color?: string; hours_daily_frac?: number; active?: boolean;
  exams?: { id?: string; name: string; date: string; weight?: number }[]; chapters: Chapter[]; [k: string]: unknown;
};
export type Syllabus = { id: string; name: string; color?: string; active?: boolean; subjects: Subject[]; [k: string]: unknown };
type DateRange = { start: string; end: string };
export type FixedPeriod = { id?: string; name: string; type?: string; start: string; end: string; weekdays?: string[]; date_ranges?: DateRange[]; note?: string };
export type TimeBlockCfg = { id?: string; name: string; counts?: boolean; study_hours?: number; ranges?: DateRange[]; weekdays?: string[]; [k: string]: unknown };
export type ScoreEntry = {
  id: string; date: string; name: string; scope?: string; syllabus_id?: string; subject_id?: string; subject_name?: string; chapter_id?: string; chapter_name?: string;
  type?: string; score: number; max_score: number; pct?: number; topic_breakdown?: { topic: string; score: number; max: number }[]; notes?: string;
};
export type PqEntry = { id: string; date: string; chapter_id: string; subject_id?: string; syllabus_id?: string; alone?: number; notes?: number; solution?: number; source?: string };
export type TimeLogEntry = { subject_id: string; subject_name: string; chapter_id: string | null; chapter_name: string; subtopic_id?: string | null; hours: number; type: string; note?: string };
/** One slice of a study day. The percentages are relative: 25/50/25 and 1/2/1 mean the same thing. */
export type MixActivity = { id: string; name: string; pct: number; kind: "learn" | "flashcards" | "pyq" | "mock" | "revision" | "custom" };
/** "Planning split": how each subject's time on a day is divided between activities. Subjects rotate through the week via day_rotation. */
export type StudyMix = { enabled: boolean; activities: MixActivity[]; by_subject: Record<string, MixActivity[]> };
export const MIX_KINDS: { kind: MixActivity["kind"]; label: string; name: string }[] = [
  { kind: "learn", label: "Learn new material", name: "Learn" }, { kind: "flashcards", label: "Flashcards", name: "Flashcards" }, { kind: "pyq", label: "Past papers / PYQs", name: "PYQs" },
  { kind: "mock", label: "Mock tests", name: "Mocks" }, { kind: "revision", label: "Revision", name: "Revision" }, { kind: "custom", label: "Something else", name: "Other" },
];
export const MIX_PRESETS: { id: string; label: string; activities: Omit<MixActivity, "id">[] }[] = [
  { id: "revise", label: "Revision mix: 25% flashcards, 50% PYQs, 25% mocks", activities: [{ name: "Flashcards", pct: 25, kind: "flashcards" }, { name: "PYQs", pct: 50, kind: "pyq" }, { name: "Mocks", pct: 25, kind: "mock" }] },
  { id: "learn", label: "Learn first: 60% learn, 15% flashcards, 25% PYQs", activities: [{ name: "Learn", pct: 60, kind: "learn" }, { name: "Flashcards", pct: 15, kind: "flashcards" }, { name: "PYQs", pct: 25, kind: "pyq" }] },
  { id: "practice", label: "Practice heavy: 60% PYQs, 40% mocks", activities: [{ name: "PYQs", pct: 60, kind: "pyq" }, { name: "Mocks", pct: 40, kind: "mock" }] },
];
/** A one-off change to a single date. Everything is optional; an empty override does nothing. */
export type ExamFocus = { enabled: boolean; days: number };
export const EXAM_FOCUS_DAYS = [7, 14, 21, 30, 45] as const;
export type DayOverride = {
  off?: boolean;                       // a rest day: nothing is scheduled
  hours?: number;                      // study hours for just this day (replaces the weekday hours, rules and extra time blocks)
  mode?: "learn" | "practice";         // force new-material days (even on a Sunday/holiday) or practice-and-revision days
  subjects?: string[];                 // focus: only these subject ids are scheduled that day
  busy?: { name: string; start: string; end: string }[]; // one-off commitments ("Dentist 16:00–17:00") that block time that day only
  note?: string;
};
export type Plan = {
  version: number; daily_hours: Record<string, number>;
  hours_rules: { start: string; end: string; hours: number }[]; syl_rules: { start: string; end: string; syl_id: string; frac: number }[]; sub_rules: { start: string; end: string; sub_id: string; frac: number }[];
  holidays: string[]; no_study_days: string[]; syllabuses: Syllabus[]; time_blocks: TimeBlockCfg[];
  phases: { id?: string; name: string; start: string; end: string; subject_weights?: Record<string, number> }[]; milestones: unknown[];
  day_rotation: Record<string, Record<string, string | null>>; time_log: Record<string, { journal: string; entries: TimeLogEntry[] }>;
  score_log: ScoreEntry[]; pq_log: PqEntry[]; pq_cfg?: Record<string, unknown>;
  day_config: { sleep_start: string; sleep_end: string; fixed_periods: FixedPeriod[] };
  day_overrides: Record<string, DayOverride>;
  study_mix: StudyMix;
  /** As an exam gets close, its subject gets more of each day (up to 2.5x). Off-switchable; `days` is how far ahead it starts. */
  exam_focus: ExamFocus;
  [k: string]: unknown;
};

export type PlanBlock = {
  type: "learn" | "revision" | "overflow_practice"; syllabus_id: string; syllabus_name: string; subject_id: string; subject_name: string;
  chapter_id: string | null; chapter_name: string; subtopic_id: string | null; hours: number; color?: string;
  activity?: string;   // set when the block comes from a study mix ("Flashcards", "PYQs", …): it is also the label the time is logged under
};
export type TimedBlock = { kind: "study" | "fixed" | "sleep"; name: string; start_min: number; end_min: number; block?: PlanBlock; key: string };
export type TrackedRow = { day: string; subject_id: string; chapter_id: string | null; subtopic_id: string | null; kind: string; seconds: number };

// ───────────── dates (local calendar days as "YYYY-MM-DD") ─────────────
const p2 = (n: number) => String(n).padStart(2, "0");
export const ds = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export function parseDs(s: string | undefined | null): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? ""); if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]); return d.getFullYear() === +m[1] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3] ? d : null;
}
export const addDays = (d: Date, n: number) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; };
export const dayName = (d: Date) => DAYS[(d.getDay() + 6) % 7];
export const daysBetween = (a: Date, b: Date) => Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);
export const hmToMin = (s: string | undefined, def = 0) => { const m = /^(\d{1,2}):(\d{2})$/.exec(s ?? ""); return m ? Math.min(1440, +m[1] * 60 + +m[2]) : def; };
export const minToHm = (m: number) => `${p2(Math.floor(m / 60) % 24)}:${p2(m % 60)}`;
const uid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 10)}`;
export const newId = uid;

// ───────────── blank / normalise ─────────────
export function blankPlan(): Plan {
  return {
    version: 5, daily_hours: { monday: 4, tuesday: 4, wednesday: 4, thursday: 4, friday: 4, saturday: 5, sunday: 5 },
    hours_rules: [], syl_rules: [], sub_rules: [], holidays: [], no_study_days: [], syllabuses: [], time_blocks: [], phases: [], milestones: [],
    day_rotation: {}, time_log: {}, score_log: [], pq_log: [], day_config: { sleep_start: "23:00", sleep_end: "07:00", fixed_periods: [] }, day_overrides: {}, study_mix: { enabled: false, activities: [], by_subject: {} }, exam_focus: { enabled: true, days: 21 },
  };
}
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const rec = <T>(v: unknown): Record<string, T> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, T>) : {});

/** Accepts anything (a parsed timeplan.json, a half-filled doc) and returns a safe, complete Plan. Unknown keys are kept. */
export function normalizePlan(raw: unknown): Plan {
  const b = blankPlan(); const r = rec<unknown>(raw);
  const p: Plan = { ...r, ...b, version: 5 } as Plan;
  p.daily_hours = { ...b.daily_hours, ...rec<number>(r.daily_hours) };
  for (const k of ["hours_rules", "syl_rules", "sub_rules", "holidays", "no_study_days", "time_blocks", "phases", "milestones", "score_log", "pq_log"] as const) (p as Record<string, unknown>)[k] = arr(r[k]);
  p.day_rotation = rec(r.day_rotation); p.time_log = rec(r.time_log);
  const dc = rec<unknown>(r.day_config);
  p.day_config = { sleep_start: typeof dc.sleep_start === "string" ? dc.sleep_start : "23:00", sleep_end: typeof dc.sleep_end === "string" ? dc.sleep_end : "07:00", fixed_periods: arr<FixedPeriod>(dc.fixed_periods) };
  p.syllabuses = arr<Syllabus>(r.syllabuses).filter((s) => s && typeof s.id === "string").map((s) => ({
    ...s, subjects: arr<Subject>(s.subjects).filter((u) => u && typeof u.id === "string").map((u) => ({ ...u, chapters: arr<Chapter>(u.chapters).filter((c) => c && typeof c.id === "string") })),
  }));
  if (r.pq_cfg) p.pq_cfg = rec(r.pq_cfg);
  p.day_overrides = cleanOverrides(r.day_overrides); p.study_mix = cleanMix(r.study_mix); p.exam_focus = cleanFocus(r.exam_focus);
  return p;
}

export function cleanFocus(raw: unknown): ExamFocus {
  const o = rec<unknown>(raw); const d = Number(o.days);
  return { enabled: o.enabled === undefined ? true : o.enabled !== false, days: Number.isFinite(d) ? Math.min(90, Math.max(3, Math.round(d))) : 21 };
}
const HM = /^([01]?\d|2[0-3]):[0-5]\d$/;
/** Keeps only well-formed overrides (valid date keys, sane values). Anything else is dropped rather than trusted. */
export function cleanOverrides(raw: unknown): Record<string, DayOverride> {
  const out: Record<string, DayOverride> = {};
  for (const [k, v] of Object.entries(rec<unknown>(raw))) {
    if (!parseDs(k)) continue; const o = rec<unknown>(v); const c: DayOverride = {};
    if (o.off === true) c.off = true;
    if (typeof o.hours === "number" && Number.isFinite(o.hours)) c.hours = Math.min(MAX_DAILY, Math.max(0, Math.round(o.hours * 4) / 4));
    if (o.mode === "learn" || o.mode === "practice") c.mode = o.mode;
    const subj = arr<unknown>(o.subjects).filter((x): x is string => typeof x === "string").slice(0, 40); if (subj.length) c.subjects = subj;
    const busy = arr<unknown>(o.busy).map((b) => rec<unknown>(b)).filter((b) => typeof b.start === "string" && typeof b.end === "string" && HM.test(b.start) && HM.test(b.end) && hmToMin(b.end as string) > hmToMin(b.start as string))
      .slice(0, 8).map((b) => ({ name: (typeof b.name === "string" ? b.name : "Busy").slice(0, 40) || "Busy", start: b.start as string, end: b.end as string })); if (busy.length) c.busy = busy;
    if (typeof o.note === "string" && o.note.trim()) c.note = o.note.trim().slice(0, 200);
    if (Object.keys(c).length) out[k] = c;
  }
  return out;
}
const MIX_KIND = new Set(["learn", "flashcards", "pyq", "mock", "revision", "custom"]);
function cleanActs(raw: unknown): MixActivity[] {
  return arr<unknown>(raw).map((a) => rec<unknown>(a)).filter((a) => typeof a.pct === "number" && Number.isFinite(a.pct) && a.pct > 0 && MIX_KIND.has(a.kind as string)).slice(0, 8)
    .map((a, i) => ({ id: typeof a.id === "string" && a.id ? a.id.slice(0, 40) : `act${i}`, name: (typeof a.name === "string" && a.name.trim() ? a.name.trim() : "Study").slice(0, 30), pct: Math.min(100, Math.round((a.pct as number) * 10) / 10), kind: a.kind as MixActivity["kind"] }));
}
export function cleanMix(raw: unknown): StudyMix {
  const r = rec<unknown>(raw); const by: Record<string, MixActivity[]> = {};
  for (const [k, v] of Object.entries(rec<unknown>(r.by_subject))) { const a = cleanActs(v); if (a.length) by[k] = a; }
  return { enabled: r.enabled === true, activities: cleanActs(r.activities), by_subject: by };
}
/** The split that applies to a subject (its own if it has one, otherwise the shared one), or null when splits are off. */
export function mixActivities(plan: Plan, subjectId: string): MixActivity[] | null {
  const m = plan.study_mix; if (!m?.enabled) return null; const a = m.by_subject?.[subjectId]?.length ? m.by_subject[subjectId] : m.activities; return a?.length ? a : null;
}
export const dayOverride = (plan: Plan, d: Date): DayOverride | undefined => plan.day_overrides?.[ds(d)];
/** Practice/revision day? Sundays and holidays by default; a day override can force either way. */
export function isPracticeDay(plan: Plan, d: Date): boolean {
  const m = dayOverride(plan, d)?.mode; if (m) return m === "practice"; return d.getDay() === 0 || plan.holidays.includes(ds(d));
}

// ───────────── chapter helpers ─────────────
export const hasSt = (c: Chapter) => !!c.subtopics && c.subtopics.length > 0;
export const chLearn = (c: Chapter) => (hasSt(c) ? c.subtopics!.reduce((a, s) => a + (s.hours_learn || 0), 0) : c.hours_learn || 0);
export const chSpent = (c: Chapter) => (hasSt(c) ? c.subtopics!.reduce((a, s) => a + (s.hours_spent || 0), 0) : c.hours_spent || 0);
export const chRemaining = (c: Chapter) => (c.status === "done" ? 0 : Math.max(0, chLearn(c) - chSpent(c)));
function chSync(c: Chapter) {
  if (!hasSt(c)) return; c.hours_learn = chLearn(c); c.hours_spent = chSpent(c);
  const sts = c.subtopics!; c.status = sts.every((s) => s.status === "done") ? "done" : sts.some((s) => s.status === "done" || s.status === "learning") ? "learning" : "pending";
}
const r2 = (n: number) => Math.round(n * 100) / 100;
export function allChapters(plan: Plan) {
  const out: { syllabus: Syllabus; subject: Subject; chapter: Chapter }[] = [];
  for (const syl of plan.syllabuses) for (const subject of syl.subjects) for (const chapter of subject.chapters) out.push({ syllabus: syl, subject, chapter });
  return out;
}
export const allSubjects = (plan: Plan) => plan.syllabuses.flatMap((syllabus) => syllabus.subjects.map((subject) => ({ syllabus, subject })));

/** Credit hours to a chapter or subtopic exactly like the local planner (subtopics fill in order, capped at what they still need). */
export function creditHours(ch: Chapter, h: number, subtopicId?: string | null): number {
  if (h <= 0.004) return 0;
  if (hasSt(ch)) {
    const sts = ch.subtopics!;
    if (subtopicId) {
      const st = sts.find((s) => s.id === subtopicId);
      if (st) { st.hours_spent = r2((st.hours_spent || 0) + h); st.status = st.hours_spent >= st.hours_learn ? "done" : "learning"; chSync(ch); return h; }
    }
    let left = h, used = 0;
    for (const st of sts) {
      if (left <= 0.004) break; if (st.status === "done") continue;
      const room = Math.max(0, st.hours_learn - (st.hours_spent || 0)); if (room <= 0.004) continue;
      const add = Math.min(left, room); st.hours_spent = r2((st.hours_spent || 0) + add); st.status = st.hours_spent >= st.hours_learn - 1e-9 ? "done" : "learning"; left -= add; used += add;
    }
    chSync(ch); return used;
  }
  ch.hours_spent = r2((ch.hours_spent || 0) + h); if (ch.status !== "done") ch.status = ch.hours_spent >= (ch.hours_learn || 0) ? "done" : "learning"; return h;
}

/** A copy of the plan with timer-tracked "learn" time added to chapter progress. Revision/practice time never reduces the learning queue. */
export function applyTracked(plan: Plan, rows: TrackedRow[]): Plan {
  const p = structuredClone(plan); const byId = new Map(allChapters(p).map((e) => [e.chapter.id, e.chapter]));
  for (const r of rows) { if (r.kind !== "learn" || !r.chapter_id) continue; const ch = byId.get(r.chapter_id); if (ch) creditHours(ch, r.seconds / 3600, r.subtopic_id); }
  return p;
}

// ───────────── hours, rules, fractions ─────────────
const ruleVal = <K extends string>(rules: ({ start: string; end: string } & Record<K, unknown>)[], key: K, d: string): unknown => {
  let out: unknown; for (const r of rules) if (r.start <= d && d <= r.end) out = r[key]; return out;
};
export function hoursForDay(plan: Plan, d: Date): number {
  const s = ds(d); const ov = dayOverride(plan, d);
  if (ov?.off) return 0; if (ov?.hours !== undefined) return Math.min(MAX_DAILY, Math.max(0, ov.hours)); if (plan.no_study_days.includes(s)) return 0; if (plan.holidays.includes(s)) return HOLIDAY_H;
  const rule = ruleVal(plan.hours_rules, "hours", s); const h = rule !== undefined ? Number(rule) : Number(plan.daily_hours[dayName(d)] ?? 0);
  return Math.min(Number.isFinite(h) ? Math.max(0, h) : 0, MAX_DAILY);
}
function blockActive(b: TimeBlockCfg, d: Date) {
  if (!(b.weekdays ?? []).includes(dayName(d))) return false; const s = ds(d); return (b.ranges ?? []).some((r) => r.start <= s && s <= r.end);
}
export function availHours(plan: Plan, d: Date): number {
  const s = ds(d); const ov = dayOverride(plan, d); if (ov?.off) return 0; if (ov?.hours !== undefined) return hoursForDay(plan, d); if (plan.no_study_days.includes(s)) return 0; const base = hoursForDay(plan, d); if (plan.holidays.includes(s)) return base;
  const extra = plan.time_blocks.filter((b) => b.counts !== false && blockActive(b, d)).reduce((a, b) => a + Number(b.study_hours || 0), 0);
  return Math.min(base + extra, MAX_DAILY);
}
const activeSyls = (plan: Plan) => plan.syllabuses.filter((s) => s.active !== false);
const activeSubs = (syl: Syllabus) => syl.subjects.filter((s) => s.active !== false);
function sylFrac(plan: Plan, id: string, d: Date) {
  const syls = activeSyls(plan); if (!syls.length) return 0; const s = ds(d); let res: number | undefined;
  for (const r of plan.syl_rules) if (r.syl_id === id && r.start <= s && s <= r.end) res = Number(r.frac);
  return res ?? 1 / syls.length;
}
function subFrac(plan: Plan, subId: string, sylId: string, d: Date) {
  const syl = plan.syllabuses.find((x) => x.id === sylId); if (!syl) return 0; const subs = activeSubs(syl); const s = ds(d); let res: number | undefined;
  for (const r of plan.sub_rules) if (r.sub_id === subId && r.start <= s && s <= r.end) res = Number(r.frac);
  if (res !== undefined) return res; const sub = subs.find((x) => x.id === subId);
  return sub ? Number(sub.hours_daily_frac ?? 1 / Math.max(subs.length, 1)) : 0;
}
function normSylFracs(plan: Plan, d: Date): Record<string, number> {
  const syls = activeSyls(plan); if (!syls.length) return {};
  const raw = Object.fromEntries(syls.map((s) => [s.id, sylFrac(plan, s.id, d)])); const tot = Object.values(raw).reduce((a, b) => a + b, 0);
  return tot <= 0 ? Object.fromEntries(syls.map((s) => [s.id, 1 / syls.length])) : Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, v / tot]));
}
function currentPhase(plan: Plan, d: Date) { let f; const s = ds(d); for (const ph of plan.phases) if (ph.start <= s && s <= ph.end) f = ph; return f; }
function phaseFracs(plan: Plan, d: Date): Record<string, number> | null {
  const ph = currentPhase(plan, d); if (!ph || !ph.subject_weights || !Object.keys(ph.subject_weights).length) return null;
  const sf = normSylFracs(plan, d); const raw: Record<string, number> = {};
  for (const syl of activeSyls(plan)) for (const sub of activeSubs(syl)) { const w = ph.subject_weights[sub.id]; raw[sub.id] = w !== undefined ? Math.max(0, Number(w)) : (sf[syl.id] ?? 0) * subFrac(plan, sub.id, syl.id, d); }
  const tot = Object.values(raw).reduce((a, b) => a + b, 0);
  return tot <= 0 ? Object.fromEntries(Object.keys(raw).map((k) => [k, 0])) : Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, v / tot]));
}
/** The nearest exam on or after `d` for a subject, in days (null if none). */
function daysToExam(sub: Subject, d: Date): number | null {
  let best: number | null = null;
  for (const e of sub.exams ?? []) { const x = parseDs(e.date); if (!x) continue; const n = daysBetween(d, x); if (n >= 0 && (best === null || n < best)) best = n; }
  return best;
}
/** 1 = no change; rises to 2.5 on the day of the exam, starting `exam_focus.days` days before it. */
export function examBoost(plan: Plan, sub: Subject, d: Date): number {
  const f = plan.exam_focus; if (!f?.enabled) return 1; const n = daysToExam(sub, d); if (n === null || n > f.days) return 1;
  return 1 + 1.5 * (1 - n / f.days);
}
/** Subject shares of the day (across syllabuses) once exam focus is applied; null when nothing is close enough to matter. */
function examFracs(plan: Plan, d: Date): Record<string, number> | null {
  if (!plan.exam_focus?.enabled) return null; const sf = normSylFracs(plan, d); const raw: Record<string, number> = {}; let any = false;
  for (const syl of activeSyls(plan)) for (const sub of activeSubs(syl)) { const b = examBoost(plan, sub, d); if (b > 1.001) any = true; raw[sub.id] = (sf[syl.id] ?? 0) * subFrac(plan, sub.id, syl.id, d) * b; }
  if (!any) return null; const tot = Object.values(raw).reduce((a, b) => a + b, 0);
  return tot <= 0 ? null : Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, v / tot]));
}
function rotationSubjects(plan: Plan, syl: Syllabus, d: Date, focus?: Set<string> | null): Subject[] {
  const subs = activeSubs(syl); if (focus) return subs.filter((u) => focus.has(u.id)); const id = plan.day_rotation[syl.id]?.[dayName(d)]; if (!id) return subs; const m = subs.filter((s) => s.id === id); return m.length ? m : subs;
}

// ───────────── schedule ─────────────
type QItem = { name: string; id: string; ch_id: string | null; is_subtopic: boolean; hours_left: number };
export type ScheduleOpts = { loggedTodayHours?: number; weakness?: Record<string, number> };

function buildQueues(plan: Plan, weakness?: Record<string, number>): Record<string, QItem[]> {
  const q: Record<string, QItem[]> = {};
  for (const syl of plan.syllabuses) for (const sub of syl.subjects) {
    if (sub.active === false) continue; const items: QItem[] = [];
    const chs = weakness ? [...sub.chapters].map((c, i) => ({ c, i })).sort((a, b) => (weakness[b.c.id] ?? 0) - (weakness[a.c.id] ?? 0) || a.i - b.i).map((x) => x.c) : sub.chapters;
    for (const ch of chs) {
      if (ch.status === "done") continue;
      if (hasSt(ch)) { for (const st of ch.subtopics!) { if (st.status === "done") continue; const rem = Math.max(0, st.hours_learn - (st.hours_spent || 0)); if (rem >= MIN_LEARN) items.push({ name: `${ch.name}  ›  ${st.name}`, id: st.id, ch_id: ch.id, is_subtopic: true, hours_left: rem }); } }
      else { const rem = chRemaining(ch); if (rem >= MIN_LEARN) items.push({ name: ch.name, id: ch.id, ch_id: null, is_subtopic: false, hours_left: rem }); }
    }
    q[sub.id] = items;
  }
  return q;
}
const qLeft = (q: QItem[] | undefined) => (q ?? []).reduce((a, c) => a + c.hours_left, 0);

function assignHours(syl: Syllabus, sub: Subject, hours: number, queues: Record<string, QItem[]>, out: PlanBlock[], strict = false) {
  let left = hours; const tried = new Set<string>();
  while (left >= MIN_LEARN) {
    let src: Subject | undefined = !tried.has(sub.id) && queues[sub.id]?.length ? sub : undefined;
    if (!src && !strict) { let best = -1; for (const s of syl.subjects) { if (tried.has(s.id) || !queues[s.id]?.length) continue; const l = qLeft(queues[s.id]); if (l > best) { best = l; src = s; } } }
    if (!src) break; tried.add(src.id); const queue = queues[src.id];
    while (left >= MIN_LEARN && queue.length) {
      const it = queue[0]; const assign = Math.min(left, it.hours_left); if (assign < MIN_LEARN) break;
      out.push({ type: "learn", syllabus_id: syl.id, syllabus_name: syl.name, subject_id: src.id, subject_name: src.name, chapter_id: it.ch_id ?? it.id, chapter_name: it.name, subtopic_id: it.is_subtopic ? it.id : null, hours: r2(assign), color: src.color ?? syl.color });
      left -= assign; it.hours_left -= assign; if (it.hours_left < MIN_LEARN) queue.shift();
    }
  }
  if (left >= MIN_LEARN) out.push({ type: "overflow_practice", syllabus_id: syl.id, syllabus_name: syl.name, subject_id: sub.id, subject_name: sub.name, chapter_id: null, chapter_name: "Practice / Revision", subtopic_id: null, hours: r2(left), color: sub.color ?? syl.color });
}

const MIN_ACT = 10 / 60;
/** Gives one subject's hours for a day to the plan. Without a split this is the normal behaviour (learn chapters in order, or revise);
 *  with a split the hours are divided between the activities, and only the "learn" slice consumes chapters. */
function emitSubject(plan: Plan, syl: Syllabus, u: Subject, hours: number, queues: Record<string, QItem[]>, out: PlanBlock[], mode: "learn" | "rev", strict: boolean) {
  const acts = mixActivities(plan, u.id); const color = u.color ?? syl.color;
  const block = (type: PlanBlock["type"], name: string, h: number, activity?: string): PlanBlock => ({ type, syllabus_id: syl.id, syllabus_name: syl.name, subject_id: u.id, subject_name: u.name, chapter_id: null, chapter_name: name, subtopic_id: null, hours: r2(h), color, ...(activity ? { activity } : {}) });
  if (!acts) { if (mode === "learn") assignHours(syl, u, hours, queues, out, strict); else out.push(block("revision", "Practice · Revision · Tests", hours)); return; }
  const tot = acts.reduce((a, x) => a + x.pct, 0) || 1; let parts = acts.map((a) => ({ a, h: r2((hours * a.pct) / tot) }));
  const keep = parts.filter((p) => p.h >= MIN_ACT);   // a slice too short to be worth a block is folded into the biggest one, so no time is lost
  if (keep.length && keep.length < parts.length) { const lost = parts.filter((p) => p.h < MIN_ACT).reduce((a, p) => a + p.h, 0); const big = keep.reduce((m, p) => (p.h > m.h ? p : m), keep[0]); big.h = r2(big.h + lost); parts = keep; }
  for (const p of parts) {
    if (p.h <= 0) continue;
    if (p.a.kind === "learn" && mode === "learn") assignHours(syl, u, p.h, queues, out, true);
    else { const nm = p.a.kind === "learn" ? "Revision" : p.a.name; out.push(block(p.a.kind === "flashcards" || p.a.kind === "revision" || p.a.kind === "learn" ? "revision" : "overflow_practice", nm, p.h, nm)); }   // on a practice day the "learn" slice becomes revision
  }
}

/** Day-by-day plan: { "YYYY-MM-DD": blocks }. Learning chapters are consumed in order; Sundays/holidays are practice days. */
export function computeSchedule(plan: Plan, from: Date, days: number, opts: ScheduleOpts = {}): Record<string, PlanBlock[]> {
  const out: Record<string, PlanBlock[]> = {}; if (!plan.syllabuses.length) return out;
  const queues = buildQueues(plan, opts.weakness);
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i); const s = ds(d); let avail = availHours(plan, d);
    if (i === 0 && opts.loggedTodayHours) avail = Math.max(0, avail - opts.loggedTodayHours);
    if (avail <= 0) continue;
    const ov = dayOverride(plan, d); const focus = ov?.subjects?.length ? new Set(ov.subjects) : null;
    const isRev = isPracticeDay(plan, d); const blocks: PlanBlock[] = []; const pf = focus ? null : phaseFracs(plan, d) ?? examFracs(plan, d);
    // With a focus, only the syllabuses that contain a focused subject take part, and their shares are re-normalised.
    const sylList = activeSyls(plan).filter((x) => !focus || activeSubs(x).some((u) => focus.has(u.id))); const sfAll = normSylFracs(plan, d); const sfTot = sylList.reduce((a, x) => a + (sfAll[x.id] ?? 0), 0);
    const sf: Record<string, number> = focus ? Object.fromEntries(sylList.map((x) => [x.id, sfTot > 0 ? (sfAll[x.id] ?? 0) / sfTot : 1 / sylList.length])) : sfAll;
    if (isRev) {
      for (const syl of sylList) {
        const subs = activeSubs(syl).filter((u) => !focus || focus.has(u.id)); if (!subs.length) continue;
        const shares: Record<string, number> = pf ? Object.fromEntries(subs.map((u) => [u.id, avail * (pf[u.id] ?? 0)])) : (() => {
          const raw = Object.fromEntries(subs.map((u) => [u.id, subFrac(plan, u.id, syl.id, d)])); const tot = Object.values(raw).reduce((a, b) => a + b, 0) || 1; const sh = avail * (sf[syl.id] ?? 0);
          return Object.fromEntries(subs.map((u) => [u.id, sh * (raw[u.id] / tot)]));
        })();
        for (const u of subs) { const h = r2(shares[u.id]); if (h >= MIN_REV) emitSubject(plan, syl, u, h, queues, blocks, "rev", true); }
      }
    } else if (pf) {
      const today: [Syllabus, Subject][] = []; for (const syl of activeSyls(plan)) for (const u of rotationSubjects(plan, syl, d)) today.push([syl, u]);
      const raw = Object.fromEntries(today.map(([, u]) => [u.id, pf[u.id] ?? 0])); const tot = Object.values(raw).reduce((a, b) => a + b, 0) || 1; let used = 0;
      for (const [syl, u] of today) { let h = r2(avail * (raw[u.id] / tot)); h = Math.min(h, avail - used); if (h < MIN_LEARN) continue; emitSubject(plan, syl, u, h, queues, blocks, "learn", false); used += h; }
    } else {
      let used = 0;
      for (const syl of sylList) {
        let sh = r2(avail * (sf[syl.id] ?? 0)); sh = Math.min(sh, avail - used); if (sh < MIN_LEARN) continue;
        const subs = rotationSubjects(plan, syl, d, focus); if (!subs.length) { used += sh; continue; }
        const raw = Object.fromEntries(subs.map((u) => [u.id, subFrac(plan, u.id, syl.id, d)])); const tot = Object.values(raw).reduce((a, b) => a + b, 0) || 1;
        for (const u of subs) { if (u.active === false) continue; const h = r2(sh * (raw[u.id] / tot)); if (h < MIN_LEARN) continue; emitSubject(plan, syl, u, h, queues, blocks, "learn", !!focus); }
        used += sh;
      }
    }
    if (blocks.length) out[s] = blocks;
  }
  return out;
}

// ───────────── timed day ─────────────
function fpActive(fp: FixedPeriod, d: Date) {
  if (!(fp.weekdays ?? [...DAYS]).includes(dayName(d))) return false; const r = fp.date_ranges ?? []; if (!r.length) return true; const s = ds(d); return r.some((x) => x.start <= s && s <= x.end);
}
/** Fixed commitments that apply on a date: the weekly ones plus any one-off "busy" periods from a day override. */
export function activeFixed(plan: Plan, d: Date): FixedPeriod[] {
  const extra: FixedPeriod[] = (dayOverride(plan, d)?.busy ?? []).map((b) => ({ name: b.name, start: b.start, end: b.end, type: "one-off" }));
  return [...plan.day_config.fixed_periods.filter((fp) => fpActive(fp, d)), ...extra];
}
/** Free study slots [start,end) in minutes after removing sleep and fixed periods (and, for today, everything before `fromMin`). */
export function freeSlots(plan: Plan, d: Date, fromMin = 0): [number, number][] {
  const cfg = plan.day_config; const wake = hmToMin(cfg.sleep_end, 420); let bed = hmToMin(cfg.sleep_start, 1380); if (bed <= wake) bed += 1440;
  const blocked: [number, number][] = []; if (wake > 0) blocked.push([0, wake]); if (bed < 1440) blocked.push([bed, 1440]); if (fromMin > 0) blocked.push([0, fromMin]);
  for (const fp of activeFixed(plan, d)) { const a = hmToMin(fp.start), b = hmToMin(fp.end); if (b > a) blocked.push([a, b]); }
  blocked.sort((a, b) => a[0] - b[0]); const merged: [number, number][] = [];
  for (const [a, b] of blocked) { const l = merged[merged.length - 1]; if (l && a <= l[1]) l[1] = Math.max(l[1], b); else merged.push([a, b]); }
  const free: [number, number][] = []; let prev = 0; for (const [a, b] of merged) { if (a > prev) free.push([prev, a]); prev = Math.max(prev, b); } if (prev < 1440) free.push([prev, 1440]);
  return free.filter(([a, b]) => b - a >= Math.max(1, Math.round(MIN_LEARN * 60)));
}

/** Places a day's blocks into its free slots (learning first, practice after; scaled down if the day is too full). */
export function buildTimedDay(plan: Plan, d: Date, blocks: PlanBlock[], nowMin = 0): TimedBlock[] {
  const res: TimedBlock[] = []; const s = ds(d); const cfg = plan.day_config;
  for (const fp of activeFixed(plan, d)) { const a = hmToMin(fp.start), b = hmToMin(fp.end); if (b > a) res.push({ kind: "fixed", name: fp.name, start_min: a, end_min: b, key: `${s}:fixed:${fp.name}:${a}` }); }
  const wake = hmToMin(cfg.sleep_end, 420), bed = hmToMin(cfg.sleep_start, 1380);
  if (wake > 0) res.push({ kind: "sleep", name: "Sleep", start_min: 0, end_min: wake, key: `${s}:sleep:0` }); if (bed < 1440 && bed > wake) res.push({ kind: "sleep", name: "Sleep", start_min: bed, end_min: 1440, key: `${s}:sleep:1` });
  const from = nowMin > 0 ? Math.ceil(nowMin / 5) * 5 : 0; const slots = freeSlots(plan, d, from); const totalFree = slots.reduce((a, [x, y]) => a + (y - x), 0) / 60;
  const learnFirst = !isPracticeDay(plan, d); const ordered = learnFirst ? [...blocks.filter((b) => b.type === "learn"), ...blocks.filter((b) => b.type !== "learn")] : blocks;
  const sched = ordered.reduce((a, b) => a + b.hours, 0); const scale = Math.min(1, totalFree / Math.max(sched, 0.001));
  let si = 0, pos = slots[0]?.[0] ?? 0, end = slots[0]?.[1] ?? 0; let n = 0;
  for (const b of ordered) {
    let need = Math.max(Math.round(MIN_LEARN * 60), Math.round(b.hours * scale * 60));
    while (need > 0 && si < slots.length) {
      const avail = end - pos; if (avail < Math.round(MIN_LEARN * 60)) { si++; if (si >= slots.length) break; pos = slots[si][0]; end = slots[si][1]; continue; }
      const take = Math.min(need, avail); res.push({ kind: "study", name: b.subject_name, start_min: pos, end_min: pos + take, block: b, key: `${s}:${b.subject_id}:${b.subtopic_id ?? b.chapter_id ?? b.type}:${n++}` });
      pos += take; need -= take;
    }
  }
  return res.sort((a, b) => a.start_min - b.start_min);
}

// ───────────── logs / export ─────────────
export const trackedHours = (rows: TrackedRow[], day?: string, subjectId?: string) => rows.filter((r) => (!day || r.day === day) && (!subjectId || r.subject_id === subjectId)).reduce((a, r) => a + r.seconds, 0) / 3600;

/** The plan including timer-tracked time, with time_log entries so the local StudyCard planner shows the same history. */
export function exportPlan(plan: Plan, rows: TrackedRow[]): Plan {
  const p = applyTracked(plan, rows); const names = new Map<string, string>(); const chs = new Map<string, string>();
  for (const e of allChapters(p)) { names.set(e.subject.id, e.subject.name); chs.set(e.chapter.id, e.chapter.name); }
  for (const e of allSubjects(p)) names.set(e.subject.id, e.subject.name);
  for (const r of rows) {
    const day = (p.time_log[r.day] ??= { journal: "", entries: [] });
    day.entries = day.entries.filter((x) => !(x.note === "Lock in timer" && x.subject_id === r.subject_id && x.chapter_id === r.chapter_id && (x.subtopic_id ?? null) === r.subtopic_id && x.type === r.kind));
    day.entries.push({ subject_id: r.subject_id, subject_name: names.get(r.subject_id) ?? r.subject_id, chapter_id: r.chapter_id, chapter_name: r.chapter_id ? chs.get(r.chapter_id) ?? r.chapter_id : "General", subtopic_id: r.subtopic_id, hours: r2(r.seconds / 3600), type: r.kind, note: "Lock in timer" });
  }
  return p;
}

/** Hours left vs hours available until the subject's next exam (or all remaining days): a plain "are you on track" signal. */
export function subjectOutlook(plan: Plan, subject: Subject, from: Date, horizon = 365) {
  const left = subject.chapters.reduce((a, c) => a + chRemaining(c), 0);
  const exam = (subject.exams ?? []).map((e) => parseDs(e.date)).filter((x): x is Date => !!x && x >= from).sort((a, b) => +a - +b)[0] ?? null;
  const sched = computeSchedule(plan, from, Math.min(horizon, exam ? Math.max(1, daysBetween(from, exam)) : horizon)); let planned = 0;
  for (const bl of Object.values(sched)) for (const b of bl) if (b.subject_id === subject.id && b.type === "learn") planned += b.hours;
  return { left: r2(left), planned: r2(planned), exam, onTrack: left <= planned + 0.01 };
}

// ───────────── "why is today like this?" and finish forecast ─────────────
const fmtD = (d: Date) => d.toLocaleDateString([], { day: "numeric", month: "short" });
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
/** Plain-language reasons for what a day looks like. Only says what actually applies, and returns [] when there is nothing to explain. */
export function explainDay(plan: Plan, d: Date, blocks: PlanBlock[], opts: { weakness?: Record<string, number> } = {}): string[] {
  const out: string[] = []; const ov = dayOverride(plan, d); const key = ds(d);
  if (ov?.off) return ["You marked this day off."];
  if (ov) out.push(`You adjusted this day${ov.hours !== undefined ? ` to ${r2(ov.hours)} h` : ""}${ov.subjects?.length ? `, focusing on ${ov.subjects.map((id) => allSubjects(plan).find((x) => x.subject.id === id)?.subject.name ?? "a subject").join(" and ")}` : ""}.`);
  if (plan.no_study_days.includes(key)) return ["This is one of your rest days."];
  if (plan.holidays.includes(key)) out.push("It is a holiday, so the whole day goes to practice and revision.");
  else if (isPracticeDay(plan, d)) out.push(ov?.mode === "practice" ? "This is a practice day, so time goes to revision and tests instead of new chapters." : "Sundays are for practice and revision, so no new chapters are started.");
  const extra = plan.time_blocks.filter((b) => b.counts !== false && blockActive(b, d) && Number(b.study_hours) > 0);
  if (extra.length) out.push(`${extra.map((b) => b.name).join(" and ")} adds extra study time today.`);
  const ph = currentPhase(plan, d); if (ph?.subject_weights && Object.keys(ph.subject_weights).length) out.push(`Your "${ph.name}" phase decides how the day is shared between subjects.`);
  else if (!ov?.subjects?.length) {
    const close = allSubjects(plan).filter(({ subject }) => subject.active !== false && examBoost(plan, subject, d) > 1.05 && blocks.some((b) => b.subject_id === subject.id))
      .map(({ subject }) => ({ subject, n: daysToExam(subject, d) ?? 0 })).sort((a, b) => a.n - b.n);
    if (close.length) out.push(close.slice(0, 3).map(({ subject, n }) => `${subject.name} ${n === 0 ? "has its exam today" : `has an exam in ${plural(n, "day")}`}`).join(", ") + ", so it gets extra time.");
  }
  const rotated = plan.syllabuses.filter((s) => s.active !== false && plan.day_rotation[s.id]?.[dayName(d)]).map((s) => { const id = plan.day_rotation[s.id]![dayName(d)]; return s.subjects.find((u) => u.id === id)?.name; }).filter(Boolean);
  if (rotated.length && !ov?.subjects?.length && !isPracticeDay(plan, d)) out.push(`Your weekly rotation makes today a ${rotated.join(" and ")} day.`);
  if (plan.study_mix?.enabled && blocks.some((b) => b.activity)) out.push("Each subject's time is split between activities the way you set in the Split tab.");
  if (opts.weakness) {
    const weak = blocks.filter((b) => b.type === "learn" && b.chapter_id && (opts.weakness![b.chapter_id] ?? 0) > 0.15).map((b) => b.chapter_name.split("  ›  ")[0]);
    if (weak.length) out.push(`${[...new Set(weak)].slice(0, 2).join(" and ")} comes up first because your tests or flashcards show it is a weak spot.`);
  }
  if (!out.length && blocks.length) out.push(`${r2(availHours(plan, d))} h available, shared between your subjects and taken from your chapters in order.`);
  return out;
}

export type Finish = { id: string; left: number; finish: Date | null; examDays: number | null; margin: number | null };
/** When each subject's remaining learning should be done at the current pace, and how that compares with its next exam (margin = days to spare, negative = late). */
export function finishForecast(plan: Plan, from: Date, opts: ScheduleOpts = {}, horizon = 400): Finish[] {
  const sched = computeSchedule(plan, from, horizon, opts); const last: Record<string, Date> = {}; const planned: Record<string, number> = {};
  for (let i = 0; i < horizon; i++) { const d = addDays(from, i); for (const b of sched[ds(d)] ?? []) if (b.type === "learn") { last[b.subject_id] = d; planned[b.subject_id] = (planned[b.subject_id] ?? 0) + b.hours; } }
  return allSubjects(plan).filter(({ subject }) => subject.active !== false).map(({ subject }) => {
    const left = r2(subject.chapters.reduce((a, c) => a + chRemaining(c), 0)); const finish = left > 0 && (planned[subject.id] ?? 0) >= left - 0.1 ? last[subject.id] ?? null : null;
    const ex = (subject.exams ?? []).map((e) => parseDs(e.date)).filter((x): x is Date => !!x && x >= from).sort((a, b) => +a - +b)[0] ?? null;
    return { id: subject.id, left, finish, examDays: ex ? daysBetween(from, ex) : null, margin: finish && ex ? daysBetween(finish, ex) : null };
  });
}
