"use client";
import { useMemo, useState } from "react";
import { Readiness } from "@/components/targets/Readiness";
import { Badge, Button, Card, Tabs } from "@/components/ui";
import { DayAdjust, overrideSummary } from "@/components/planner/DayAdjust";
import { useTopicStats } from "@/lib/libraryHooks";
import type { useTimePlan } from "@/lib/plan";
import { hoursLabel, subjectColor } from "@/lib/planUi";
import { usePref } from "@/lib/prefs";
import { chapterWeakness } from "@/lib/targeting";
import { addDays, allSubjects, computeSchedule, dayName, ds, explainDay, finishForecast, subjectOutlook, trackedHours } from "@/lib/timeplan";

export function PlanWeek({ tp }: { tp: ReturnType<typeof useTimePlan> }) {
  const { topics } = useTopicStats(); const [adjust, setAdjust] = useState<string | null>(null); const [why, setWhy] = useState<string | null>(null); const [side, setSide] = useState<"syllabus" | "grades">("syllabus"); const [weakFirst] = usePref("plan-weak-first", true); const now = new Date();
  const view = useMemo(() => {
    const plan = tp.effective; const weakness = weakFirst ? chapterWeakness(plan, topics, now) : undefined; const logged = trackedHours(tp.tracked, ds(now));
    const sched = computeSchedule(plan, now, 14, { loggedTodayHours: logged, weakness });
    const outlook = allSubjects(plan).filter((x) => x.subject.active !== false && x.subject.chapters.length).map(({ subject }) => ({ subject, ...subjectOutlook(plan, subject, now) }));
    const fin = Object.fromEntries(finishForecast(plan, now, { loggedTodayHours: logged, weakness }).map((f) => [f.id, f])); const reasons = Object.fromEntries(Array.from({ length: 14 }, (_, i) => { const d = addDays(now, i); return [ds(d), explainDay(plan, d, sched[ds(d)] ?? [], { weakness })]; }));
    return { sched, outlook, fin, reasons };
  }, [tp.effective, tp.tracked, topics, weakFirst]); // eslint-disable-line react-hooks/exhaustive-deps
  const days = Array.from({ length: 14 }, (_, i) => addDays(now, i));
  return (
    <div className="space-y-4">
      <Card title="Forecast" action={<Tabs value={side} onChange={setSide} options={[{ value: "syllabus", label: "Finishing the syllabus" }, { value: "grades", label: "Grades and practice" }]} />}>
      {side === "grades" ? <Readiness exams={tp.exams} /> : view.outlook.length === 0 ? <p className="text-sm text-mute">Add subjects and chapters in Setup to see when you will finish them.</p> : <>
        <ul className="divide-y divide-line">{view.outlook.map(({ subject, left, planned, exam, onTrack }) => { const fn = view.fin[subject.id]; return (
          <li key={subject.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"><span className="flex items-center gap-2"><span className="h-3 w-1 rounded-full" style={{ background: subjectColor(subject.color, subject.id) }} /><b>{subject.name}</b></span>
            <span className="text-mute">{hoursLabel(left)} left{exam ? ` · ${subject.exams?.find((e) => e.date === ds(exam))?.name ?? "exam"} ${ds(exam)}` : ""}</span>
            {left <= 0 ? <Badge tone="good">finished</Badge> : onTrack ? <Badge tone="good">on track</Badge> : <Badge tone="warn">{hoursLabel(left - planned)} short: add hours or move the exam date</Badge>}
            {left > 0 && <span className="basis-full pl-3 text-xs text-mute">{fn?.finish ? `At this pace you finish on ${fn.finish.toLocaleDateString([], { day: "numeric", month: "short" })}${fn.margin === null ? "" : fn.margin >= 0 ? `, ${fn.margin === 0 ? "the day of" : `${fn.margin} day${fn.margin === 1 ? "" : "s"} before`} the exam` : `, ${-fn.margin} day${fn.margin === -1 ? "" : "s"} after the exam`}.` : "At this pace this will not be finished within a year. Add study hours."}</span>}</li>); })}</ul></>}</Card>
      {tp.unmatchedExams.length > 0 && <p className="text-xs text-mute">Not linked to a planner subject: {tp.unmatchedExams.map((e) => `${e.name} (${e.subject})`).join(", ")}. Give the exam and the planner subject the same name to link them.</p>}
      <Card title="Next 14 days" action={<label className="flex items-center gap-2 text-xs text-mute">Another date<input type="date" aria-label="Adjust another date" className="field w-36 py-1" min={ds(now)} onChange={(e) => e.target.value && setAdjust(e.target.value)} /></label>}>
        <ul className="divide-y divide-line">{days.map((d) => {
          const key = ds(d); const note = overrideSummary(tp.plan.day_overrides?.[key]); const bl = view.sched[key] ?? []; const total = bl.reduce((a, b) => a + b.hours, 0); const bySub = new Map<string, { name: string; color: string; h: number; practice: boolean }>();
          for (const b of bl) { const e = bySub.get(b.subject_id) ?? { name: b.subject_name, color: subjectColor(b.color, b.subject_id), h: 0, practice: b.type !== "learn" }; e.h += b.hours; bySub.set(b.subject_id, e); }
          return (<li key={key} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
            <span className="w-28 shrink-0 text-sm"><b className="capitalize">{dayName(d).slice(0, 3)}</b> <span className="text-mute">{d.getDate()}/{d.getMonth() + 1}</span></span>
            <span className="num w-14 shrink-0 text-sm text-mute">{total ? hoursLabel(total) : "rest"}</span>
            <span className="flex flex-wrap gap-1.5">{[...bySub.values()].map((s) => <span key={s.name} className="inline-flex items-center gap-1.5 rounded-full bg-sunk px-2.5 py-1 text-xs"><span className="h-2 w-2 rounded-full" style={{ background: s.color }} />{s.name} {hoursLabel(s.h)}{s.practice && " · practice"}</span>)}</span>
            <span className="ml-auto flex items-center gap-2">{note && <Badge tone="accent">{note}</Badge>}{(view.reasons[key]?.length ?? 0) > 0 && <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setWhy(why === key ? null : key)}>Why?</Button>}<Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setAdjust(key)}>Adjust</Button></span>{why === key && <ul className="basis-full list-disc space-y-0.5 rounded-md bg-sunk py-2 pl-7 pr-3 text-xs text-mute">{view.reasons[key].map((w) => <li key={w}>{w}</li>)}</ul>}</li>);
        })}</ul></Card>
      {adjust && <DayAdjust tp={tp} date={adjust} onClose={() => setAdjust(null)} />}
    </div>
  );
}
