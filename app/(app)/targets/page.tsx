"use client";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ExamTargets } from "@/components/targets/ExamTargets";
import { Empty, ErrorNote, Field, LinkButton, Loading, PageHeader } from "@/components/ui";
import { rpc, useQuery } from "@/lib/hooks";
import { useTargetData } from "@/lib/targetData";
import type { ExamView } from "@/lib/types";

function Inner() {
  const q = useSearchParams(); const t = useTargetData();
  const mine = useQuery(() => rpc<ExamView[]>("list_exams", { p_scope: "mine", p_group: null, p_archived: false }), []);
  const shared = useQuery(() => rpc<ExamView[]>("list_exams", { p_scope: "shared", p_group: null, p_archived: false }), []);
  const exams = useMemo(() => [...(mine.data ?? []), ...(shared.data ?? []).filter((e) => e.my?.preparing)].sort((a, b) => Number(a.days_left < 0) - Number(b.days_left < 0) || +new Date(a.exam_at) - +new Date(b.exam_at)), [mine.data, shared.data]);
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => { const want = q.get("exam"); setSel((cur) => (want && exams.some((e) => e.id === want) ? want : cur && exams.some((e) => e.id === cur) ? cur : exams[0]?.id ?? null)); }, [q, exams]);
  const exam = exams.find((e) => e.id === sel);
  if (mine.loading || shared.loading || t.loading) return <Loading />;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Targets" subtitle="Log marks from any test, sorted by topic. See what to work on and where your grade is heading."
        action={exams.length > 1 ? <div className="w-56"><Field label="Exam"><select className="field" value={sel ?? ""} onChange={(e) => setSel(e.target.value)}>{exams.map((x) => <option key={x.id} value={x.id}>{x.name}{x.days_left < 0 ? " (passed)" : ""}</option>)}</select></Field></div> : undefined} />
      <ErrorNote message={mine.error ?? t.error} />
      {!exam ? <Empty title="Add an exam first" action={<LinkButton href="/exams" variant="primary">Go to Exams</LinkButton>}>Targets are tied to an exam, so each one gets its own topics, results and forecast.</Empty>
        : <ExamTargets exam={exam} data={t.data} onChanged={() => mine.reload(true)} />}
    </div>
  );
}
export default function TargetsPage() { return <Suspense fallback={<Loading />}><Inner /></Suspense>; }
