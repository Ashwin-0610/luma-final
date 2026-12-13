"use client";
import Link from "next/link";
import { useMemo } from "react";
import { PracticeRows } from "@/components/targets/Practice";
import { Badge, Empty } from "@/components/ui";
import { useTopicStats } from "@/lib/libraryHooks";
import { forecastFor, practiceFor, useTargetData } from "@/lib/targetData";
import type { ExamView } from "@/lib/types";

/** The other side of the forecast: for each upcoming exam, the forecast grade from logged results, plus mocks / past papers / flashcard level against the goals. */
export function Readiness({ exams }: { exams: ExamView[] }) {
  const { data, loading } = useTargetData(); const { cardTopics } = useTopicStats();
  const list = useMemo(() => exams.filter((e) => e.days_left >= 0 && (e.is_owner || e.my?.preparing)).sort((a, b) => a.days_left - b.days_left)
    .map((e) => ({ e, f: forecastFor(data, e.id), p: practiceFor(data, e.id, cardTopics, e.days_left) })), [exams, data, cardTopics]);
  if (loading) return null;
  if (!list.length) return <Empty title="No upcoming exams">Add an exam in the Exams area, then log test results under Targets to see your forecast grade here.</Empty>;
  return (
    <ul className="divide-y divide-line">{list.map(({ e, f, p }) => (
      <li key={e.id} className="py-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><p className="min-w-0 truncate text-sm"><b>{e.name}</b> <span className="text-mute">· {e.days_left === 0 ? "today" : `${e.days_left} day${e.days_left === 1 ? "" : "s"} to go`}</span></p>
          <Link href={`/targets?exam=${e.id}`} className="text-xs font-medium text-accent">Open targets</Link></div>
        <p className="mt-1 text-sm">{f.hasData ? <>Forecast <b>{f.grade ?? `${Math.round(f.pct!)}%`}</b> <span className="num text-mute">{Math.round(f.pct!)}% · likely {Math.round(f.low!)} to {Math.round(f.high!)}%</span>{f.targetGrade ? <> · target <b>{f.targetGrade}</b> {f.gap !== null && (f.gap <= 0 ? <Badge tone="good">on track</Badge> : <Badge tone="warn">{Math.round(f.gap)} points to go</Badge>)}</> : null}</> : <span className="text-mute">No results logged yet, so no grade forecast.</span>}</p>
        <div className="mt-2"><PracticeRows rows={p.rows} compact /></div>
        {!p.hasGoals && <p className="mt-1 text-xs text-mute">Set mock, past-paper and flashcard goals on the exam's Targets page.</p>}
      </li>))}</ul>
  );
}
