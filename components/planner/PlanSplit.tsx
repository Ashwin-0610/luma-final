"use client";
import { useEffect, useMemo, useState } from "react";
import { Button, Card, Empty, Field, cn } from "@/components/ui";
import type { useTimePlan } from "@/lib/plan";
import { hoursLabel } from "@/lib/planUi";
import { DAYS, MIX_KINDS, MIX_PRESETS, addDays, allSubjects, computeSchedule, dayName, ds, newId, type MixActivity, type Plan } from "@/lib/timeplan";

type TP = ReturnType<typeof useTimePlan>;
const label = (d: string) => d.charAt(0).toUpperCase() + d.slice(1, 3);
const total = (a: MixActivity[]) => Math.round(a.reduce((x, y) => x + y.pct, 0) * 10) / 10;

function Editor({ acts, onChange }: { acts: MixActivity[]; onChange: (a: MixActivity[]) => void }) {
  const set = (i: number, p: Partial<MixActivity>) => onChange(acts.map((a, j) => (j === i ? { ...a, ...p } : a))); const t = total(acts);
  return (
    <div>
      <div className="space-y-2">{acts.map((a, i) => (
        <div key={a.id} className="grid grid-cols-[1fr_7.5rem_4.5rem_2rem] items-center gap-2">
          <input className="field" aria-label="Name" maxLength={30} value={a.name} onChange={(e) => set(i, { name: e.target.value })} />
          <select className="field" aria-label="Kind of work" value={a.kind} onChange={(e) => set(i, { kind: e.target.value as MixActivity["kind"] })}>{MIX_KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}</select>
          <div className="relative"><input className="field num pr-6" type="number" min={1} max={100} aria-label="Percent of the day" value={a.pct} onChange={(e) => set(i, { pct: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} /><span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-mute">%</span></div>
          <button className="text-mute hover:text-bad" aria-label="Remove" onClick={() => onChange(acts.filter((_, j) => j !== i))}>✕</button></div>))}</div>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        {acts.length < 8 && <Button variant="secondary" className="px-3 py-1.5" onClick={() => onChange([...acts, { id: newId("act"), name: "Other", pct: 10, kind: "custom" }])}>Add an activity</Button>}
        <span className={cn("text-xs", t === 100 ? "text-mute" : "text-warn")}>{t === 100 ? "Adds up to 100%" : `Adds up to ${t}%. That is fine: it is scaled to a full day.`}</span></div>
    </div>
  );
}

/** Planning split: how each subject's day is divided between flashcards, PYQs, mocks…, and which subject each weekday is for. Live preview of the next week. */
export function PlanSplit({ tp }: { tp: TP }) {
  const [draft, setDraft] = useState<Plan>(tp.plan); const [dirty, setDirty] = useState(false); const [busy, setBusy] = useState(false);
  useEffect(() => { setDraft(tp.plan); setDirty(false); }, [tp.plan, tp.version]);
  const mut = (fn: (p: Plan) => void) => { setDraft((d) => { const n = structuredClone(d); fn(n); return n; }); setDirty(true); };
  const subs = useMemo(() => allSubjects(draft).filter((x) => x.subject.active !== false), [draft]); const mix = draft.study_mix;
  const today = useMemo(() => new Date(), []); const preview = useMemo(() => (mix.enabled ? computeSchedule(draft, today, 7) : {}), [draft, mix.enabled, today]);
  const sylIds = [...new Set(subs.map((s) => s.syllabus.id))];
  const mkActs = (a: Omit<MixActivity, "id">[]) => a.map((x) => ({ ...x, id: newId("act") }));
  const save = async () => { setBusy(true); const ok = await tp.save(draft, "Split saved"); setBusy(false); if (ok) setDirty(false); };
  function rotate(sylId: string) {   // one subject a day, round and round the week
    const list = subs.filter((s) => s.syllabus.id === sylId).map((s) => s.subject.id); if (!list.length) return;
    mut((p) => { p.day_rotation[sylId] = Object.fromEntries(DAYS.map((d, i) => [d, list[i % list.length]])); });
  }
  if (!subs.length) return <Empty title="Add your subjects first">Set up your syllabus under Setup, then come back to split your time.</Empty>;
  return (
    <div className="space-y-4">
      {dirty && <div className="sticky top-2 z-10 flex items-center justify-between gap-3 rounded-lg border border-accent/40 bg-surface px-4 py-2 shadow-md"><span className="text-sm">You have unsaved changes</span><div className="flex gap-2"><Button variant="secondary" onClick={() => { setDraft(tp.plan); setDirty(false); }}>Discard</Button><Button busy={busy} onClick={save}>Save</Button></div></div>}
      <Card title="Split each day">
        <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1" checked={mix.enabled} onChange={(e) => mut((p) => { p.study_mix.enabled = e.target.checked; if (e.target.checked && !p.study_mix.activities.length) p.study_mix.activities = mkActs(MIX_PRESETS[0].activities); })} />
          <span><b>Divide my study time between activities.</b> <span className="text-mute">For example 25% flashcards, 50% PYQs, 25% mocks. Each subject's time on a day is divided this way, and your timer logs it under the activity name.</span></span></label>
        {mix.enabled && <div className="mt-4 space-y-4">
          <Field label="Start from"><select className="field" value="" onChange={(e) => { const pr = MIX_PRESETS.find((x) => x.id === e.target.value); if (pr) mut((p) => { p.study_mix.activities = mkActs(pr.activities); }); }}><option value="">Choose a ready-made split…</option>{MIX_PRESETS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></Field>
          <div><p className="mb-1.5 text-xs font-medium text-mute">For every subject</p><Editor acts={mix.activities} onChange={(a) => mut((p) => { p.study_mix.activities = a; })} /></div>
          <div><p className="mb-1.5 text-xs font-medium text-mute">Different split for a subject (optional)</p>
            <div className="space-y-3">{subs.map(({ subject }) => { const own = mix.by_subject[subject.id];
              return (<div key={subject.id} className="rounded-lg border border-line p-3"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!own} onChange={(e) => mut((p) => { if (e.target.checked) p.study_mix.by_subject[subject.id] = mkActs(p.study_mix.activities.map(({ id: _i, ...r }) => r)); else delete p.study_mix.by_subject[subject.id]; })} /><span className="font-medium">{subject.name}</span><span className="text-xs text-mute">{own ? "has its own split" : "uses the split above"}</span></label>
                {own && <div className="mt-3"><Editor acts={own} onChange={(a) => mut((p) => { if (a.length) p.study_mix.by_subject[subject.id] = a; else delete p.study_mix.by_subject[subject.id]; })} /></div>}</div>); })}</div></div>
        </div>}
      </Card>

      <Card title="Which subject each day">
        <p className="mb-3 text-sm text-mute">Choose one subject for a weekday and it gets that day's study time (split as above). Leave a day on “All subjects” to share the time out as usual.</p>
        {sylIds.map((sid) => { const list = subs.filter((s) => s.syllabus.id === sid); const name = list[0].syllabus.name;
          return (<div key={sid} className="mb-4 last:mb-0">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-medium">{name}</p><div className="flex gap-2"><Button variant="secondary" className="px-3 py-1" disabled={list.length < 2} onClick={() => rotate(sid)}>Rotate one subject a day</Button><Button variant="ghost" className="px-3 py-1" onClick={() => mut((p) => { delete p.day_rotation[sid]; })}>Clear</Button></div></div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">{DAYS.map((d) => (<Field key={d} label={label(d)}><select className="field" value={draft.day_rotation[sid]?.[d] ?? ""} onChange={(e) => mut((p) => { const r = (p.day_rotation[sid] ??= {}); if (e.target.value) r[d] = e.target.value; else delete r[d]; })}><option value="">All subjects</option>{list.map((s) => <option key={s.subject.id} value={s.subject.id}>{s.subject.name}</option>)}</select></Field>))}</div></div>); })}
      </Card>

      {mix.enabled && <Card title="Your next 7 days">
        <ul className="divide-y divide-line">{Array.from({ length: 7 }, (_, i) => addDays(today, i)).map((d) => { const bl = preview[ds(d)] ?? []; const by = new Map<string, { name: string; parts: Map<string, number> }>();
          for (const b of bl) { const e = by.get(b.subject_id) ?? { name: b.subject_name, parts: new Map() }; const k = b.activity ?? (b.type === "learn" ? "Learn" : "Practice"); e.parts.set(k, (e.parts.get(k) ?? 0) + b.hours); by.set(b.subject_id, e); }
          return (<li key={ds(d)} className="flex gap-3 py-2 text-sm"><span className="w-12 shrink-0 text-mute">{dayName(d).slice(0, 3)} {d.getDate()}</span>
            <span className="min-w-0 flex-1">{by.size === 0 ? <span className="text-mute">Rest</span> : [...by.values()].map((e) => <span key={e.name} className="block"><b>{e.name}</b> <span className="text-mute">{[...e.parts].map(([k, h]) => `${k} ${hoursLabel(h)}`).join(" · ")}</span></span>)}</span></li>); })}</ul>
        <p className="mt-2 text-xs text-mute">This preview uses your hours, rest days and any day you adjusted. It is not saved until you press Save.</p>
      </Card>}
    </div>
  );
}
