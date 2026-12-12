"use client";
import { useMemo, useState } from "react";
import { Button, Field, Modal, cn } from "@/components/ui";
import type { useTimePlan } from "@/lib/plan";
import { hoursLabel } from "@/lib/planUi";
import { addDays, allSubjects, availHours, cleanOverrides, dayName, ds, parseDs, type DayOverride } from "@/lib/timeplan";

type TP = ReturnType<typeof useTimePlan>;
type Kind = "usual" | "off" | "hours";
const long = (d: Date) => d.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" });

/** Change just one date: take it off, set different hours, focus on some subjects, force a practice/learning day, or block time for a one-off commitment. */
export function DayAdjust({ tp, date, onClose }: { tp: TP; date: string; onClose: () => void }) {
  const d = parseDs(date)!; const cur: DayOverride | undefined = tp.plan.day_overrides?.[date]; const usual = availHours({ ...tp.plan, day_overrides: {} }, d);
  const [kind, setKind] = useState<Kind>(cur?.off ? "off" : cur?.hours !== undefined ? "hours" : "usual"); const [hours, setHours] = useState(String(cur?.hours ?? usual));
  const [focus, setFocus] = useState<string[]>(cur?.subjects ?? []); const [mode, setMode] = useState<"auto" | "learn" | "practice">(cur?.mode ?? "auto");
  const [busy, setBusy] = useState(cur?.busy ?? []); const [note, setNote] = useState(cur?.note ?? ""); const [saving, setSaving] = useState(false);
  const subjects = useMemo(() => allSubjects(tp.plan).filter((x) => x.subject.active !== false), [tp.plan]);
  const hrs = Number(hours); const bad = kind === "hours" && !(Number.isFinite(hrs) && hrs >= 0.25 && hrs <= 16);

  async function save(reset = false) {
    const next = structuredClone(tp.plan); const all = { ...(next.day_overrides ?? {}) };
    const o: DayOverride = reset ? {} : {
      ...(kind === "off" ? { off: true } : kind === "hours" ? { hours: hrs } : {}), ...(kind !== "off" && mode !== "auto" ? { mode } : {}),
      ...(kind !== "off" && focus.length ? { subjects: focus } : {}), ...(busy.length ? { busy: busy.filter((b) => b.start && b.end) } : {}), ...(note.trim() ? { note: note.trim() } : {}),
    };
    const clean = cleanOverrides({ [date]: o })[date]; if (clean) all[date] = clean; else delete all[date];
    const cutoff = ds(addDays(new Date(), -14)); for (const k of Object.keys(all)) if (k < cutoff) delete all[k];   // old days no longer matter
    next.day_overrides = all; setSaving(true); const ok = await tp.save(next, reset || !clean ? "Back to your usual plan for that day" : "Day updated"); setSaving(false); if (ok) onClose();
  }
  const chip = (on: boolean) => cn("rounded-md border px-3 py-1.5 text-sm", on ? "border-accent bg-accent/10 text-accent" : "border-line text-mute hover:text-ink");
  return (
    <Modal title={long(d)} onClose={onClose}>
      <p className="text-xs text-mute">Changes only this day. Your usual week stays as it is: {hoursLabel(usual)} on a {dayName(d)}.</p>
      <div className="mt-4 flex flex-wrap gap-2" role="radiogroup" aria-label="Study time that day">
        <button role="radio" aria-checked={kind === "usual"} className={chip(kind === "usual")} onClick={() => setKind("usual")}>Usual hours</button>
        <button role="radio" aria-checked={kind === "hours"} className={chip(kind === "hours")} onClick={() => setKind("hours")}>Different hours</button>
        <button role="radio" aria-checked={kind === "off"} className={chip(kind === "off")} onClick={() => setKind("off")}>Day off</button>
      </div>
      {kind === "hours" && <div className="mt-3 w-40"><Field label="Hours of study"><input className="field num" type="number" min={0.25} max={16} step={0.25} value={hours} onChange={(e) => setHours(e.target.value)} /></Field></div>}
      {kind !== "off" && <>
        <div className="mt-4"><p className="mb-1.5 text-xs font-medium text-mute">What to study</p>
          <div className="flex flex-wrap gap-2"><button className={chip(focus.length === 0)} onClick={() => setFocus([])}>Let the planner choose</button>
            {subjects.map(({ subject }) => { const on = focus.includes(subject.id); return <button key={subject.id} aria-pressed={on} className={chip(on)} onClick={() => setFocus(on ? focus.filter((x) => x !== subject.id) : [...focus, subject.id])}>{subject.name}</button>; })}</div>
          {focus.length > 0 && <p className="mt-1.5 text-xs text-mute">Only the subjects you picked are scheduled that day.</p>}</div>
        <div className="mt-4 w-full sm:w-64"><Field label="Kind of day"><select className="field" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}><option value="auto">Normal for this day</option><option value="learn">New material</option><option value="practice">Practice and revision</option></select></Field></div>
      </>}
      <div className="mt-4"><p className="mb-1.5 text-xs font-medium text-mute">Busy at some point that day?</p>
        {busy.map((b, i) => (<div key={i} className="mb-2 flex flex-wrap items-end gap-2">
          <div className="min-w-28 flex-1"><input className="field" aria-label="What" placeholder="e.g. Dentist" maxLength={40} value={b.name} onChange={(e) => setBusy(busy.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} /></div>
          <input className="field w-28" type="time" aria-label="From" value={b.start} onChange={(e) => setBusy(busy.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))} />
          <input className="field w-28" type="time" aria-label="To" value={b.end} onChange={(e) => setBusy(busy.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)))} />
          <Button variant="ghost" className="px-2 text-bad" aria-label="Remove" onClick={() => setBusy(busy.filter((_, j) => j !== i))}>✕</Button></div>))}
        {busy.length < 8 && <Button variant="secondary" className="px-3 py-1.5" onClick={() => setBusy([...busy, { name: "", start: "16:00", end: "17:00" }])}>Add a busy time</Button>}</div>
      <div className="mt-4"><Field label="Note (optional)"><input className="field" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. School trip" /></Field></div>
      <div className="mt-5 flex flex-wrap justify-between gap-2">
        <div>{cur && <Button variant="ghost" busy={saving} onClick={() => save(true)}>Back to usual</Button>}</div>
        <div className="flex gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button busy={saving} disabled={bad} onClick={() => save()}>Save</Button></div>
      </div>
    </Modal>
  );
}

/** A short label for what a day override does, for lists. */
export function overrideSummary(o: DayOverride | undefined): string | null {
  if (!o) return null; const bits: string[] = [];
  if (o.off) bits.push("day off"); else if (o.hours !== undefined) bits.push(`${hoursLabel(o.hours)} instead`);
  if (!o.off && o.mode) bits.push(o.mode === "practice" ? "practice day" : "new material"); if (!o.off && o.subjects?.length) bits.push("focus");
  if (o.busy?.length) bits.push(`${o.busy.length} busy`); if (o.note) bits.push(o.note);
  return bits.join(" · ") || null;
}
