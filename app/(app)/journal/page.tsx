"use client";
import { useEffect, useMemo, useState } from "react";
import { Badge, Button, Card, Empty, ErrorNote, Field, Loading, Modal, PageHeader } from "@/components/ui";
import { errMsg, rpc, useToast } from "@/lib/hooks";

type Entry = { id: string; day: string; title: string; body: string; mood: number | null; updated_at: string };
const MOODS = ["Rough", "Meh", "Okay", "Good", "Great"];
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const nice = (s: string) => new Date(s + "T00:00").toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", year: "numeric" });

function EntryForm({ entry, onClose, onSaved }: { entry: Entry | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast(); const [day, setDay] = useState(entry?.day ?? todayStr()); const [title, setTitle] = useState(entry?.title ?? ""); const [body, setBody] = useState(entry?.body ?? "");
  const [mood, setMood] = useState<number | null>(entry?.mood ?? null); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  async function submit() {
    if (!body.trim()) return setErr("Write something first"); setBusy(true); setErr(null);
    try { await rpc("save_journal_entry", { p_id: entry?.id ?? null, p_day: day, p_title: title.trim(), p_body: body, p_mood: mood }); toast(entry ? "Entry updated" : "Entry saved"); onSaved(); onClose(); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }
  return (
    <Modal title={entry ? "Edit entry" : "New entry"} onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr]"><Field label="Date"><input className="field" type="date" value={day} max={todayStr()} onChange={(e) => setDay(e.target.value)} /></Field>
        <Field label="Title (optional)"><input className="field" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Mock 3 reflections" /></Field></div>
      <div className="mt-3"><Field label="What happened, what you learned, what to do next"><textarea className="field min-h-48" maxLength={20000} value={body} onChange={(e) => setBody(e.target.value)} autoFocus /></Field></div>
      <div className="mt-3"><p className="mb-1 text-xs font-medium text-mute">How did it go? (optional)</p>
        <div className="flex flex-wrap gap-1.5">{MOODS.map((m, i) => <button key={m} type="button" aria-pressed={mood === i + 1} onClick={() => setMood(mood === i + 1 ? null : i + 1)} className={`rounded-full border px-3 py-1 text-xs ${mood === i + 1 ? "border-accent bg-accent/10 text-accent" : "border-line text-mute hover:text-ink"}`}>{m}</button>)}</div></div>
      <div className="mt-3"><ErrorNote message={err} /></div>
      <div className="mt-4 flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={submit}>Save</Button></div>
    </Modal>
  );
}

export default function JournalPage() {
  const toast = useToast(); const [q, setQ] = useState(""); const [from, setFrom] = useState(""); const [to, setTo] = useState(""); const [rows, setRows] = useState<Entry[] | null>(null);
  const [error, setError] = useState<string | null>(null); const [edit, setEdit] = useState<Entry | "new" | null>(null); const [tick, setTick] = useState(0);
  useEffect(() => {
    let on = true; const h = setTimeout(async () => {
      try { const r = await rpc<Entry[]>("list_journal", { p_from: from || null, p_to: to || null, p_q: q.trim() || null, p_limit: 200 }); if (on) { setRows(r); setError(null); } } catch (e) { if (on) setError(errMsg(e)); }
    }, q ? 250 : 0);
    return () => { on = false; clearTimeout(h); };
  }, [q, from, to, tick]);
  const groups = useMemo(() => { const m = new Map<string, Entry[]>(); for (const r of rows ?? []) m.set(r.day, [...(m.get(r.day) ?? []), r]); return [...m.entries()]; }, [rows]);
  async function del(e: Entry) { if (!confirm("Delete this entry? This can't be undone.")) return; try { await rpc("delete_journal_entry", { p_id: e.id }); toast("Entry deleted"); setTick((t) => t + 1); } catch (x) { toast(errMsg(x), "err"); } }
  const filtered = !!(q || from || to);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Journal" subtitle="A private place for what you learned, what went wrong and what to try next. Only you can see it." action={<Button onClick={() => setEdit("new")}>New entry</Button>} />
      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_9rem_9rem]">
        <Field label="Search"><input className="field" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Words in a title or entry" /></Field>
        <Field label="From"><input className="field" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input className="field" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></Field></div>
      <ErrorNote message={error} />
      {rows === null ? (error ? null : <Loading />) : groups.length === 0 ? (
        <Empty title={filtered ? "No entries match" : "Nothing here yet"} action={filtered ? <Button variant="secondary" onClick={() => { setQ(""); setFrom(""); setTo(""); }}>Clear filters</Button> : <Button onClick={() => setEdit("new")}>Write your first entry</Button>}>{filtered ? "Try different words or dates." : "After a test, a rough day or a good session, jot down a few lines. It helps more than you would think."}</Empty>
      ) : (
        <div className="space-y-5">{groups.map(([day, list]) => (
          <section key={day}><h2 className="mb-2 text-sm font-semibold text-mute">{nice(day)}</h2>
            <div className="space-y-3">{list.map((e) => (
              <Card key={e.id}><div className="flex items-start justify-between gap-3"><div className="min-w-0">{e.title && <p className="font-medium">{e.title}</p>}{e.mood && <Badge tone={e.mood >= 4 ? "good" : e.mood <= 2 ? "warn" : "neutral"}>{MOODS[e.mood - 1]}</Badge>}</div>
                <div className="flex shrink-0 gap-1"><Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setEdit(e)}>Edit</Button><Button variant="ghost" className="px-2 py-1 text-xs text-bad" onClick={() => del(e)}>Delete</Button></div></div>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm">{e.body}</p></Card>))}</div></section>))}
          {rows.length >= 200 && <p className="text-center text-xs text-mute">Showing the newest 200. Use the dates or search to find older entries.</p>}</div>)}
      {edit && <EntryForm entry={edit === "new" ? null : edit} onClose={() => setEdit(null)} onSaved={() => setTick((t) => t + 1)} />}
    </div>
  );
}
