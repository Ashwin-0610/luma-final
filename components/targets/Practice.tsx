"use client";
import { Badge, Bar } from "@/components/ui";
import type { PracticeRow } from "@/lib/examTargets";

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
function note(r: PracticeRow, passed: boolean): string {
  if (r.status === "no_goal") return r.unit === "count" ? "No goal set" : r.done === null ? "" : "No goal set";
  if (r.unit === "pct") return r.done === null ? "No flashcards are linked yet. Name the exam's topics like your flashcard topics to link them." : r.status === "reached" ? "Goal reached" : `${Math.max(0, (r.goal ?? 0) - r.done)} points to go`;
  if (r.status === "reached") return "Goal reached";
  if (passed) return "The exam has passed";
  if (r.status === "on_pace") return `On pace: about ${Math.floor(r.projected ?? 0)} by the exam`;
  return `At your pace about ${Math.floor(r.projected ?? 0)} by the exam${r.perWeekNeeded ? `. About ${r.perWeekNeeded} a week would get you there` : ""}`;
}
const TONE = { reached: "good", on_pace: "good", behind: "warn", working: "neutral", no_goal: "neutral" } as const;
const WORD = { reached: "Done", on_pace: "On pace", behind: "Behind", working: "In progress", no_goal: "" } as const;

/** Mocks / past papers / flashcard level against what the student wants to reach. Rows without a goal show only what is done. */
export function PracticeRows({ rows, passed = false, compact = false }: { rows: PracticeRow[]; passed?: boolean; compact?: boolean }) {
  const shown = rows.filter((r) => r.goal !== null || (r.done !== null && r.done > 0 && r.unit === "count"));
  if (!shown.length) return null;
  return (
    <ul className={compact ? "space-y-2" : "space-y-4"}>{shown.map((r) => (
      <li key={r.key}>
        <div className="flex items-center justify-between gap-2 text-sm"><span className="font-medium">{r.label}</span>
          <span className="flex items-center gap-2"><span className="num text-xs text-mute">{r.done === null ? "not linked" : r.unit === "pct" ? `${r.done}%${r.goal !== null ? ` of ${r.goal}%` : ""}` : `${r.done}${r.goal !== null ? ` of ${r.goal}` : ""}`}</span>{WORD[r.status] && <Badge tone={TONE[r.status]}>{WORD[r.status]}</Badge>}</span></div>
        {r.goal !== null && r.done !== null && <div className="mt-1.5"><Bar value={Math.min(r.done, r.goal)} max={r.goal} /></div>}
        {!compact && <p className="mt-1 text-xs text-mute">{note(r, passed)}</p>}
      </li>))}</ul>
  );
}
