"use client";
import { useMemo, useState } from "react";
import { GoalForm, PracticeForm, ResultForm, TopicsForm } from "@/components/targets/Forms";
import { PracticeRows } from "@/components/targets/Practice";
import { Badge, Button, Card, Empty, cn } from "@/components/ui";
import { DEFAULT_SCALE, kindLabel, nextGradeUp, type Forecast, type ResultView, type Trend } from "@/lib/examTargets";
import { errMsg, rpc, useToast } from "@/lib/hooks";
import { useTopicStats } from "@/lib/libraryHooks";
import { forecastFor, practiceFor, removeResult, type TargetData } from "@/lib/targetData";
import type { ExamView } from "@/lib/types";

const ARROW: Record<NonNullable<Trend>, { t: string; c: string; l: string }> = { up: { t: "↑", c: "text-good", l: "improving" }, down: { t: "↓", c: "text-bad", l: "slipping" }, flat: { t: "→", c: "text-mute", l: "steady" } };
const TrendMark = ({ t }: { t: Trend }) => (t ? <span className={cn("text-sm", ARROW[t].c)} title={ARROW[t].l} aria-label={ARROW[t].l}>{ARROW[t].t}</span> : null);
const CONF = { none: "", early: "Early estimate: a few more results will firm this up", fair: "Getting reliable", good: "Well supported" } as const;
const pct1 = (n: number) => `${Math.round(n)}%`;

/** A strength bar with the likely range behind it. */
function Strength({ pct, low, high, target }: { pct: number | null; low: number | null; high: number | null; target: number | null }) {
  if (pct === null) return <div className="h-2 w-full rounded-full bg-sunk" />;
  return (
    <div className="relative h-2 w-full overflow-hidden rounded-full bg-sunk" role="img" aria-label={`${pct1(pct)}, likely ${pct1(low ?? pct)} to ${pct1(high ?? pct)}`}>
      <div className="absolute inset-y-0 rounded-full bg-accent/25" style={{ left: `${low ?? pct}%`, width: `${Math.max(1, (high ?? pct) - (low ?? pct))}%` }} />
      <div className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${Math.max(2, pct)}%` }} />
      {target !== null && <div className="absolute inset-y-0 w-0.5 bg-ink/60" style={{ left: `${target}%` }} title="Target" />}
    </div>
  );
}

export function ExamTargets({ exam, data, onChanged }: { exam: ExamView; data: TargetData; onChanged: () => void }) {
  const toast = useToast(); const f: Forecast = useMemo(() => forecastFor(data, exam.id), [data, exam.id]);
  const topics = data.topics.filter((t) => t.exam_id === exam.id); const results = data.results.filter((r) => r.exam_id === exam.id); const items = data.items.filter((i) => results.some((r) => r.id === i.result_id));
  const set = data.settings.find((s) => s.exam_id === exam.id); const scale = set?.scale?.length ? set.scale : DEFAULT_SCALE;
  const { cardTopics } = useTopicStats(); const pr = useMemo(() => practiceFor(data, exam.id, cardTopics, exam.days_left), [data, exam.id, exam.days_left, cardTopics]);
  const [dlg, setDlg] = useState<null | "result" | "topics" | "goal" | "practice">(null); const [editing, setEditing] = useState<ResultView | null>(null); const [added, setAdded] = useState<Set<string>>(new Set());
  const up = f.pct !== null ? nextGradeUp(scale, f.pct) : null; const past = exam.days_left < 0; const onTrack = f.gap !== null && f.gap <= 0;
  async function addToList(name: string, id: string) { try { await rpc("add_exam_checklist_item", { p_exam: exam.id, p_text: `Revise ${name}` }); setAdded(new Set(added).add(id)); toast("Added to the exam checklist"); onChanged(); } catch (e) { toast(errMsg(e), "err"); } }
  async function del(r: ResultView) { if (!confirm(`Delete “${r.name}”? This also removes its marks from your forecast.`)) return; try { await removeResult(r.id); toast("Result deleted"); } catch (e) { toast(errMsg(e), "err"); } }
  const open = (r: ResultView | null) => { setEditing(r); setDlg("result"); };

  return (
    <div className="space-y-4">
      <Card>
        {!f.hasData ? (
          <div className="py-2 text-center"><p className="font-display text-lg font-semibold">Log your first result to see your forecast</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-mute">Add marks from a school test, quiz or past paper. Sort them by topic and Luma shows where you are heading and what to work on first.</p>
            <div className="mt-4 flex justify-center gap-2"><Button onClick={() => open(null)}>Log a result</Button><Button variant="secondary" onClick={() => setDlg("topics")}>Set up topics</Button></div></div>
        ) : (
          <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
            <div><p className="text-[11px] font-medium uppercase tracking-wider text-mute">Forecast</p>
              <p className="num text-5xl font-semibold leading-none tracking-tight">{f.grade ?? pct1(f.pct!)}</p><p className="num mt-1 text-sm text-mute">{pct1(f.pct!)}{f.grade ? "" : ""} <TrendMark t={f.trend} /></p></div>
            <div className="min-w-0 flex-1 basis-60">
              <Strength pct={f.pct} low={f.low} high={f.high} target={f.targetPct} />
              <p className="mt-2 text-sm">Likely range <b className="num">{pct1(f.low!)} to {pct1(f.high!)}</b>{f.gradeLow && f.gradeHigh && f.gradeLow !== f.gradeHigh ? <span className="text-mute"> ({f.gradeLow} to {f.gradeHigh})</span> : null}</p>
              <p className="mt-1 text-sm text-mute">{f.targetGrade !== null ? (onTrack ? `You are on track for your target of ${f.targetGrade}.` : `${Math.round(f.gap!)} points to go for your target of ${f.targetGrade} (${f.targetPct}%).${f.high! >= f.targetPct! ? " It is inside your range." : ""}`) : up ? `Next grade up: ${up.grade} from ${up.min}% (${Math.round(up.min - f.pct!)} points away).` : "You are at the top grade."}</p>
              <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-mute"><Badge tone={f.confidence === "good" ? "good" : f.confidence === "early" ? "warn" : "neutral"}>{CONF[f.confidence]}</Badge>{topics.length > 0 && <span>{f.tested} of {f.total} topics tested</span>}{past && <span>This exam has passed.</span>}</p></div>
          </div>)}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-sm">
          <span className="text-mute">{f.targetGrade ? <>Aiming for <b className="text-ink">{f.targetGrade}</b></> : "No target grade yet"}</span>
          <div className="flex gap-2"><Button variant="ghost" className="px-3 py-1.5" onClick={() => setDlg("goal")}>Grades and target</Button>{f.hasData && <Button className="px-3 py-1.5" onClick={() => open(null)}>Log a result</Button>}</div></div>
      </Card>

      <Card title="Practice progress" action={<Button variant="ghost" className="px-3 py-1" onClick={() => setDlg("practice")}>{pr.hasGoals ? "Edit goals" : "Set goals"}</Button>}>
        {pr.hasGoals || pr.rows.some((r) => r.done) ? <PracticeRows rows={pr.rows} passed={past} /> : <p className="text-sm text-mute">Set how many full mocks and past papers you want to finish, and the flashcard level you want to reach, and Luma tells you whether your pace gets you there. Mocks and past papers are counted from the results you log below.</p>}
      </Card>

      {f.hasData && (
        <Card title="What to work on next">
          {f.focus.length === 0 ? <p className="text-sm text-mute">{topics.length ? "Nothing stands out. Keep logging results to keep this sharp." : "Add the topics in this exam and sort your marks into them, and Luma will rank what to work on first."}</p> : (
            <ul className="space-y-4">{f.focus.map((t, i) => (
              <li key={t.id}><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="font-medium"><span className="mr-2 text-mute">{i + 1}.</span>{t.name} <TrendMark t={t.trend} /></p>
                <p className="mt-0.5 text-xs text-mute">{t.tested ? `${pct1(t.pct!)} so far, likely ${pct1(t.low!)} to ${pct1(t.high!)}` : "Not tested yet"} · about {Math.round(t.share * 100)}% of the exam{t.potential >= 0.5 ? ` · worth up to +${Math.round(t.potential)} points` : ""}</p></div>
                {exam.is_owner && <Button variant="secondary" className="shrink-0 px-3 py-1.5" disabled={added.has(t.id)} onClick={() => addToList(t.name, t.id)}>{added.has(t.id) ? "Added" : "Add to checklist"}</Button>}</div>
                <div className="mt-2"><Strength pct={t.pct} low={t.low} high={t.high} target={f.targetPct} /></div></li>))}</ul>)}
          {f.unsortedMarks > 0 && <p className="mt-4 rounded-md bg-sunk px-3 py-2 text-xs text-mute">{f.unsortedMarks} marks are not sorted into a topic yet. They count toward your forecast, but edit those results to add topics and the advice gets sharper.</p>}
        </Card>)}

      <Card title="Topics" action={<Button variant="ghost" className="px-3 py-1" onClick={() => setDlg("topics")}>{topics.length ? "Edit topics" : "Add topics"}</Button>}>
        {topics.length === 0 ? <p className="text-sm text-mute">Topics are the categories your marks are sorted into, such as chapters or paper sections. You can also just type a topic name when you log a result.</p> : (
          <ul className="space-y-3">{f.topics.map((t) => (
            <li key={t.id}><div className="mb-1 flex items-center justify-between gap-2 text-sm"><span className="truncate">{t.name} <TrendMark t={t.trend} /></span><span className="num shrink-0 text-xs text-mute">{t.tested ? pct1(t.pct!) : "not tested"} · {Math.round(t.share * 100)}% of exam</span></div><Strength pct={t.tested ? t.pct : null} low={t.low} high={t.high} target={f.targetPct} /></li>))}</ul>)}
      </Card>

      <Card title="Results" action={<Button variant="ghost" className="px-3 py-1" onClick={() => open(null)}>Log a result</Button>}>
        {f.results.length === 0 ? <Empty title="No results yet">Every test you log makes the forecast more accurate.</Empty> : (
          <ul className="divide-y divide-line">{f.results.map((r) => (
            <li key={r.id} className="py-3"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="font-medium">{r.name}</p><p className="text-xs text-mute">{kindLabel(r.kind)} · {new Date(r.taken_on + "T00:00").toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })}</p></div>
              <div className="flex shrink-0 items-center gap-2"><span className="num text-sm font-semibold">{r.scored}/{r.max} · {pct1(r.pct)}</span><Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => open(r)}>Edit</Button><Button variant="ghost" className="px-2 py-1 text-xs text-bad" onClick={() => del(r)}>Delete</Button></div></div>
              {(r.topics.length > 0 || r.unsorted > 0) && <p className="mt-1.5 flex flex-wrap gap-1.5">{r.topics.map((t) => <span key={t.id} className="rounded-full bg-sunk px-2 py-0.5 text-xs text-mute">{t.name} {t.scored}/{t.max}</span>)}{r.unsorted > 0 && <span className="rounded-full bg-sunk px-2 py-0.5 text-xs text-mute">not sorted {r.unsorted}</span>}</p>}</li>))}</ul>)}
      </Card>

      {dlg === "result" && <ResultForm exam={exam.id} topics={topics} result={editing ? results.find((x) => x.id === editing.id) : undefined} items={items} onClose={() => setDlg(null)} />}
      {dlg === "topics" && <TopicsForm exam={exam.id} topics={topics} onClose={() => setDlg(null)} />}
      {dlg === "practice" && <PracticeForm exam={exam.id} goals={pr.goals} onClose={() => setDlg(null)} />}
      {dlg === "goal" && <GoalForm exam={exam.id} scale={scale} target={set?.target_grade ?? null} onClose={() => setDlg(null)} />}
    </div>
  );
}
