"use client";
import { useMemo, useState } from "react";
import { Button, ErrorNote, Field, Modal, Tabs, cn } from "@/components/ui";
import { KINDS, SCALES, parseQuickMarks, ds, type GradeBand, type PracticeGoals, type TItem, type TResult, type TTopic } from "@/lib/examTargets";
import { errMsg, useToast } from "@/lib/hooks";
import { saveGoal, savePractice, saveResult, saveTopics } from "@/lib/targetData";

type Row = { topic: string; scored: string; max: string };
const blank = (): Row => ({ topic: "", scored: "", max: "" });

/** Log (or fix) one test: name, date and the marks, sorted into topics. Rows without a topic still count toward the overall forecast. */
export function ResultForm({ exam, topics, result, items, onClose }: { exam: string; topics: TTopic[]; result?: TResult; items?: TItem[]; onClose: () => void }) {
  const toast = useToast(); const nameOf = (id: string | null) => topics.find((t) => t.id === id)?.name ?? "";
  const mine = (items ?? []).filter((i) => i.result_id === result?.id);
  const [name, setName] = useState(result?.name ?? ""); const [date, setDate] = useState(result?.taken_on ?? ds(new Date())); const [kind, setKind] = useState(result?.kind ?? "school_test");
  const [mode, setMode] = useState<"topics" | "paper">(mine.length === 1 && !mine[0].topic_id ? "paper" : "topics");
  const [rows, setRows] = useState<Row[]>(mine.length ? mine.map((i) => ({ topic: nameOf(i.topic_id), scored: String(i.scored), max: String(i.max) })) : [blank(), blank(), blank()]);
  const [paper, setPaper] = useState<Row>(mine.length === 1 && !mine[0].topic_id ? { topic: "", scored: String(mine[0].scored), max: String(mine[0].max) } : blank());
  const [quick, setQuick] = useState(""); const [quickBad, setQuickBad] = useState<string[]>([]); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const used = mode === "paper" ? [paper] : rows.filter((r) => r.scored !== "" || r.max !== "" || r.topic.trim());
  const sum = (k: "scored" | "max") => used.reduce((a, r) => a + (Number(r[k]) || 0), 0); const total = sum("max"), got = sum("scored");
  const set = (i: number, p: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  function addQuick() {
    const { rows: add, bad } = parseQuickMarks(quick); setQuickBad(bad); if (!add.length) return;
    const keep = rows.filter((r) => r.scored !== "" || r.max !== "" || r.topic.trim()); setRows([...keep, ...add.map((a) => ({ topic: a.topic, scored: String(a.scored), max: String(a.max) }))]); setQuick(bad.join("\n"));
  }
  async function submit() {
    setErr(null); if (!name.trim()) return setErr("Give the test a name");
    const payload = used.map((r) => ({ topic: mode === "paper" ? null : r.topic.trim() || null, label: "", scored: Number(r.scored), max: Number(r.max) }));
    if (!payload.length) return setErr("Add the marks first");
    if (payload.some((p) => !(p.max > 0) || !Number.isFinite(p.scored) || p.scored < 0 || p.scored > p.max)) return setErr("Each row needs marks scored (not more than the marks available) and the marks available");
    setBusy(true); try { await saveResult(exam, result?.id ?? null, name.trim(), date, kind, payload); toast(result ? "Result updated" : "Result saved"); onClose(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }
  const datalist = useMemo(() => <datalist id="target-topics">{topics.map((t) => <option key={t.id} value={t.name} />)}</datalist>, [topics]);
  return (
    <Modal title={result ? "Edit result" : "Log a result"} onClose={onClose}>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Test"><input className="field" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Unit 3 test" autoFocus /></Field>
          <Field label="Date taken"><input className="field" type="date" value={date} max={ds(new Date())} onChange={(e) => setDate(e.target.value)} /></Field></div>
        <div><p className="mb-1.5 text-xs font-medium text-mute">What kind of test?</p><div className="flex flex-wrap gap-2">{KINDS.map((k) => <button key={k.id} aria-pressed={kind === k.id} onClick={() => setKind(k.id)} className={cn("rounded-md border px-3 py-1 text-sm", kind === k.id ? "border-accent bg-accent/10 text-accent" : "border-line text-mute hover:text-ink")}>{k.label}</button>)}</div>
          <p className="mt-1 text-xs text-mute">Quizzes and homework count a little less than full tests.</p></div>
        <Tabs value={mode} onChange={setMode} options={[{ value: "topics", label: "Sort marks by topic" }, { value: "paper", label: "Just the total" }]} />
        {mode === "paper" ? (
          <div className="grid grid-cols-2 gap-3"><Field label="Marks scored"><input className="field num" type="number" min={0} step="any" value={paper.scored} onChange={(e) => setPaper({ ...paper, scored: e.target.value })} /></Field><Field label="Out of"><input className="field num" type="number" min={1} step="any" value={paper.max} onChange={(e) => setPaper({ ...paper, max: e.target.value })} /></Field></div>
        ) : (
          <div>
            <p className="mb-1.5 text-xs text-mute">One row per topic (or per question). Marks for the same topic are added up. Type a new topic name and it is added to your list.</p>
            {datalist}
            <div className="space-y-2">{rows.map((r, i) => (
              <div key={i} className="grid grid-cols-[1fr_4.5rem_4.5rem_2rem] items-center gap-2">
                <input className="field" list="target-topics" maxLength={60} aria-label="Topic" placeholder="Topic" value={r.topic} onChange={(e) => set(i, { topic: e.target.value })} />
                <input className="field num" type="number" min={0} step="any" aria-label="Marks scored" placeholder="Got" value={r.scored} onChange={(e) => set(i, { scored: e.target.value })} />
                <input className="field num" type="number" min={1} step="any" aria-label="Marks available" placeholder="Out of" value={r.max} onChange={(e) => set(i, { max: e.target.value })} />
                <button className="text-mute hover:text-bad" aria-label="Remove row" onClick={() => setRows(rows.length > 1 ? rows.filter((_, j) => j !== i) : [blank()])}>✕</button></div>))}</div>
            <div className="mt-2 flex flex-wrap items-center gap-2"><Button variant="secondary" className="px-3 py-1.5" onClick={() => setRows([...rows, blank()])}>Add a row</Button><span className="text-xs text-mute">or type them all at once:</span></div>
            <div className="mt-2 flex gap-2"><textarea className="field min-h-16 flex-1" aria-label="Quick add" placeholder={"Algebra 6/8, Geometry 4/10\nTrigonometry 7/9"} value={quick} onChange={(e) => setQuick(e.target.value)} /><Button variant="secondary" className="self-start px-3 py-1.5" onClick={addQuick}>Add</Button></div>
            {quickBad.length > 0 && <p className="mt-1 text-xs text-warn">Could not read: {quickBad.join(", ")}. Write it like “Algebra 6/8”.</p>}
            <p className="mt-2 text-xs text-mute">A row without a topic still counts toward your overall forecast.</p>
          </div>)}
        {total > 0 && <p className="rounded-md bg-sunk px-3 py-2 text-sm">Total <b className="num">{got}/{total}</b> · <b className="num">{Math.round((1000 * got) / total) / 10}%</b></p>}
        <ErrorNote message={err} />
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={submit}>{result ? "Save changes" : "Save result"}</Button></div>
      </div>
    </Modal>
  );
}

/** The exam's topics, and how much of the paper each is worth (optional). */
export function TopicsForm({ exam, topics, onClose }: { exam: string; topics: TTopic[]; onClose: () => void }) {
  const toast = useToast(); const [rows, setRows] = useState<{ id?: string; name: string; weight: string }[]>(topics.length ? topics.map((t) => ({ id: t.id, name: t.name, weight: t.weight ? String(t.weight) : "" })) : [{ name: "", weight: "" }, { name: "", weight: "" }]);
  const [paste, setPaste] = useState(""); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const set = (i: number, p: Partial<(typeof rows)[number]>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  function addPaste() {
    const add = paste.split(/\n+/).map((l) => l.trim()).filter(Boolean).map((l) => { const m = /^(.*?)[\s,:;=-]+(\d+(?:\.\d+)?)\s*%?$/.exec(l); return m ? { name: m[1].trim(), weight: m[2] } : { name: l, weight: "" }; }).filter((x) => x.name);
    setRows([...rows.filter((r) => r.name.trim()), ...add.filter((a) => !rows.some((r) => r.name.trim().toLowerCase() === a.name.toLowerCase()))]); setPaste("");
  }
  async function submit() {
    setErr(null); const list = rows.filter((r) => r.name.trim()).map((r) => ({ ...(r.id ? { id: r.id } : {}), name: r.name.trim(), weight: r.weight ? Number(r.weight) : null }));
    if (list.some((t) => t.weight !== null && !(t.weight > 0 && t.weight <= 100))) return setErr("A topic's share of the exam must be between 1 and 100");
    setBusy(true); try { await saveTopics(exam, list); toast("Topics saved"); onClose(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }
  const removed = topics.filter((t) => !rows.some((r) => r.id === t.id)).length;
  return (
    <Modal title="Topics in this exam" onClose={onClose}>
      <p className="text-xs text-mute">These are the categories your marks get sorted into. “Share of exam” is optional: if you do not know it, leave it blank and every topic counts equally.</p>
      <div className="mt-3 space-y-2">{rows.map((r, i) => (
        <div key={i} className="grid grid-cols-[1fr_5.5rem_2rem] items-center gap-2">
          <input className="field" aria-label="Topic name" maxLength={60} placeholder="Topic" value={r.name} onChange={(e) => set(i, { name: e.target.value })} />
          <div className="relative"><input className="field num pr-6" type="number" min={1} max={100} aria-label="Share of exam" placeholder="Share" value={r.weight} onChange={(e) => set(i, { weight: e.target.value })} /><span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-mute">%</span></div>
          <button className="text-mute hover:text-bad" aria-label="Remove topic" onClick={() => setRows(rows.filter((_, j) => j !== i))}>✕</button></div>))}</div>
      <Button variant="secondary" className="mt-2 px-3 py-1.5" onClick={() => setRows([...rows, { name: "", weight: "" }])}>Add a topic</Button>
      <div className="mt-4"><Field label="Paste a list" hint="One topic per line. Add a share after the name if you know it, like “Algebra 25”."><textarea className="field min-h-20" value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={"Algebra 25\nGeometry 20\nStatistics"} /></Field>
        <Button variant="secondary" className="mt-2 px-3 py-1.5" disabled={!paste.trim()} onClick={addPaste}>Add these</Button></div>
      {removed > 0 && <p className="mt-3 text-xs text-warn">{removed} topic{removed === 1 ? "" : "s"} will be removed. Their marks stay in your results as “not sorted”.</p>}
      <div className="mt-3"><ErrorNote message={err} /></div>
      <div className="mt-4 flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={submit}>Save topics</Button></div>
    </Modal>
  );
}

/** Which grade scale the school uses, and which grade the student is aiming for. */
/** What to have done before the exam: full mocks, past papers, and the flashcard level to reach. Empty = no goal. */
export function PracticeForm({ exam, goals, onClose }: { exam: string; goals: PracticeGoals; onClose: () => void }) {
  const toast = useToast(); const [mocks, setMocks] = useState(goals.mocks?.toString() ?? ""); const [papers, setPapers] = useState(goals.papers?.toString() ?? ""); const [cards, setCards] = useState(goals.cards?.toString() ?? "");
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  async function submit() {
    const num = (s: string, lo: number, hi: number, what: string): number | null | undefined => { if (!s.trim()) return null; const n = Number(s); if (!Number.isInteger(n) || n < lo || n > hi) { setErr(`${what} must be a whole number from ${lo} to ${hi}`); return undefined; } return n; };
    setErr(null); const m = num(mocks, 0, 200, "Full mocks"); if (m === undefined) return; const p = num(papers, 0, 200, "Past papers"); if (p === undefined) return; const c = num(cards, 1, 100, "Flashcard level"); if (c === undefined) return;
    const g: PracticeGoals = {}; if (m !== null) g.mocks = m; if (p !== null) g.papers = p; if (c !== null) g.cards = c;
    setBusy(true); try { await savePractice(exam, g); toast("Goals saved"); onClose(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }
  return (
    <Modal title="Practice goals" onClose={onClose}>
      <p className="text-xs text-mute">What do you want to have done before this exam? Luma tracks it from the results you log (mocks and past papers) and from your flashcards, and tells you whether your pace gets you there. Leave a box empty for no goal.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <Field label="Full mocks"><input className="field num" type="number" min={0} max={200} value={mocks} onChange={(e) => setMocks(e.target.value)} placeholder="e.g. 6" /></Field>
        <Field label="Past papers"><input className="field num" type="number" min={0} max={200} value={papers} onChange={(e) => setPapers(e.target.value)} placeholder="e.g. 10" /></Field>
        <Field label="Flashcard level (%)" hint="How solid your cards for this exam's topics should be"><input className="field num" type="number" min={1} max={100} value={cards} onChange={(e) => setCards(e.target.value)} placeholder="e.g. 80" /></Field></div>
      <div className="mt-3"><ErrorNote message={err} /></div>
      <div className="mt-4 flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={submit}>Save</Button></div>
    </Modal>
  );
}
export function GoalForm({ exam, scale, target, onClose }: { exam: string; scale: GradeBand[]; target: string | null; onClose: () => void }) {
  const toast = useToast(); const match = SCALES.find((s) => JSON.stringify(s.bands) === JSON.stringify(scale))?.id ?? "custom";
  const [preset, setPreset] = useState(match); const [bands, setBands] = useState<{ grade: string; min: string }[]>(scale.map((b) => ({ grade: b.grade, min: String(b.min) })));
  const [grade, setGrade] = useState(target ?? ""); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  function pick(id: string) { setPreset(id); const s = SCALES.find((x) => x.id === id); if (s) { setBands(s.bands.map((b) => ({ grade: b.grade, min: String(b.min) }))); if (grade && !s.bands.some((b) => b.grade === grade)) setGrade(""); } }
  async function submit() {
    setErr(null); const list = bands.filter((b) => b.grade.trim()).map((b) => ({ grade: b.grade.trim(), min: Number(b.min) }));
    if (!list.length) return setErr("Add at least one grade");
    if (list.some((b) => !Number.isFinite(b.min) || b.min < 0 || b.min > 100)) return setErr("Each grade needs a minimum percentage between 0 and 100");
    if (list.some((b, i) => i > 0 && b.min >= list[i - 1].min)) return setErr("List the grades from highest to lowest");
    setBusy(true); try { await saveGoal(exam, list, grade && list.some((b) => b.grade === grade) ? grade : null); toast("Saved"); onClose(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }
  return (
    <Modal title="Grades and target" onClose={onClose}>
      <p className="text-xs text-mute">Grade boundaries differ between schools and exam boards. Pick the closest style and adjust the percentages to match yours.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2"><Field label="Grade style"><select className="field" value={preset} onChange={(e) => pick(e.target.value)}>{SCALES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}<option value="custom">My own</option></select></Field>
        <Field label="The grade I am aiming for"><select className="field" value={grade} onChange={(e) => setGrade(e.target.value)}><option value="">No target yet</option>{bands.filter((b) => b.grade.trim()).map((b) => <option key={b.grade} value={b.grade}>{b.grade} (from {b.min}%)</option>)}</select></Field></div>
      <div className="mt-3 space-y-2">{bands.map((b, i) => (
        <div key={i} className="grid grid-cols-[1fr_6rem_2rem] items-center gap-2"><input className="field" aria-label="Grade" maxLength={8} value={b.grade} onChange={(e) => { setPreset("custom"); setBands(bands.map((x, j) => (j === i ? { ...x, grade: e.target.value } : x))); }} />
          <div className="relative"><input className="field num pr-6" type="number" min={0} max={100} aria-label="Minimum percentage" value={b.min} onChange={(e) => { setPreset("custom"); setBands(bands.map((x, j) => (j === i ? { ...x, min: e.target.value } : x))); }} /><span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-mute">%+</span></div>
          <button className="text-mute hover:text-bad" aria-label="Remove grade" onClick={() => { setPreset("custom"); setBands(bands.filter((_, j) => j !== i)); }}>✕</button></div>))}</div>
      {bands.length < 15 && <Button variant="secondary" className="mt-2 px-3 py-1.5" onClick={() => { setPreset("custom"); setBands([...bands, { grade: "", min: "0" }]); }}>Add a grade</Button>}
      <div className="mt-3"><ErrorNote message={err} /></div>
      <div className="mt-4 flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={submit}>Save</Button></div>
    </Modal>
  );
}
