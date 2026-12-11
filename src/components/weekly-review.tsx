import { useMemo, useState } from "react"
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react"
import type { AppData } from "../lib/exam-data"
import type { CanonicalStudySession } from "../lib/sync/sessionContract"
import type { TaskDraft } from "../lib/learning-workspace"
import { localDate } from "../lib/local-date"
import { buildWeeklyReview, weekStart } from "../lib/weekly-review"
import { useTickingNow } from "../hooks/use-ticking-now"
import { Button } from "./ui/button"
import { Checkbox } from "./ui/checkbox"
import { Field, FieldLabel } from "./ui/field"
import { Input } from "./ui/input"

const duration = (minutes: number) => minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ""}`
// Small gains keep a decimal so a real improvement never reads as "+0".
const gain = (points: number) => points >= 0.95 ? `+${points.toFixed(0)}` : points >= 0.1 ? `+${points.toFixed(1)}` : "under +0.1"

export function WeeklyReview({ data, sessions, onPlan }: { data: AppData; sessions: CanonicalStudySession[]; onPlan: (tasks: TaskDraft[]) => void }) {
  const now = useTickingNow()
  const [offset, setOffset] = useState(-1)
  const start = weekStart(now, offset)
  const first = localDate(start)
  const review = useMemo(() => buildWeeklyReview(data, sessions, new Date(`${first}T00:00:00`)), [data, sessions, first])
  const previous = useMemo(() => buildWeeklyReview(data, sessions, weekStart(new Date(`${first}T00:00:00`), -1)), [data, sessions, first])
  // ponytail: compare whole weeks; label the full-week baseline when this week is still in progress.
  const delta = (value: number, before: number, time = false) => {
    if (!previous.hasData) return null
    const difference = value - before
    return <span className="text-muted-foreground"> ({difference === 0 ? "same" : `${difference > 0 ? "+" : "−"}${time ? duration(Math.abs(difference)) : Math.abs(difference)}`} vs {offset === 0 ? "full previous week" : "previous week"})</span>
  }
  return <details className="group/week rounded-lg border bg-card">
    <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 text-sm sm:px-5 [&::-webkit-details-marker]:hidden">
      <span className="font-semibold">Weekly review</span>
      <span className="ml-auto text-right text-xs text-muted-foreground">{offset === -1 ? "Last week" : offset === 0 ? "This week" : review.first} · {duration(review.completed)} · {review.papers} {review.papers === 1 ? "paper" : "papers"}</span>
      <ChevronDown aria-hidden className="size-4 shrink-0 group-open/week:rotate-180" />
    </summary>
    <div className="grid gap-5 border-t p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p role="status" className="text-sm font-semibold">{new Date(`${review.first}T00:00:00`).toLocaleDateString("en-AU", { day: "numeric", month: "short" })}–{new Date(`${review.last}T00:00:00`).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })}{offset === 0 ? " · this week so far" : ""}</p>
      <div className="flex gap-1"><Button variant="ghost" size="icon" aria-label="Previous review week" onClick={() => setOffset(offset - 1)}><ChevronLeft /></Button><Button variant="ghost" size="sm" onClick={() => setOffset(-1)}>Last week</Button><Button variant="ghost" size="icon" aria-label="Next review week" disabled={offset >= 0} onClick={() => setOffset(offset + 1)}><ChevronRight /></Button></div>
    </div>
    <p className="max-w-[75ch] text-sm leading-relaxed">You recorded <strong>{duration(review.completed)}</strong>{delta(review.completed, previous.completed, true)} of completed work out of {duration(review.planned)} currently recorded for this week, finished <strong>{review.done}/{review.taskCount} tasks</strong>{delta(review.done, previous.done)}, and logged <strong>{review.papers} paper{review.papers === 1 ? "" : "s"}</strong>{delta(review.papers, previous.papers)}. {review.reviews ? <><strong>{review.recalled}/{review.reviews} reviews</strong> recalled without help{delta(review.recalled, previous.recalled)}.</> : <>No mistake reviews were recorded{previous.hasData && previous.reviews > 0 ? `, compared with ${previous.recalled}/${previous.reviews} recalled without help the ${offset === 0 ? "full previous week" : "previous week"}` : ""}.</>}</p>
    <p className="text-xs text-muted-foreground">Totals use your current schedule and exclude moved or deleted plans.</p>
    <div className="grid gap-5 md:grid-cols-3">
      <div><h3 className="text-sm font-medium">Recurring mistakes</h3>{review.repeated.length ? <ul className="mt-2 grid gap-2 text-sm text-muted-foreground">{review.repeated.slice(0, 3).map((row) => <li key={`${row.subject}:${row.category}`}>{row.subject}: {row.category.toLowerCase()} · {row.cards} different cards</li>)}</ul> : <p className="mt-2 text-sm text-muted-foreground">No repeated categories in new or difficult cards this week.</p>}</div>
      <div><h3 className="text-sm font-medium">Topics that improved</h3>{review.improved.length ? <ul className="mt-2 grid gap-2 text-sm text-muted-foreground">{review.improved.map((row) => <li key={`${row.subject}:${row.topic}`}>{row.subject}: {row.topic} · {gain(row.delta)} percentage points ({row.beforeCount} → {row.count} marked items)</li>)}</ul> : <p className="mt-2 text-sm text-muted-foreground">Needs at least two marked items per topic in both this week and the week before.</p>}</div>
      <div><h3 className="text-sm font-medium">Subjects to revisit</h3><p className="mt-2 text-sm text-muted-foreground">{review.neglected.length ? `${review.neglected.join(", ")}: no completed study or assessment recorded this week.` : "No selected subjects without recorded work."}</p></div>
    </div>
    <WeeklyPlan key={`${first}:${review.suggestions.map((task) => task.sourceId).join()}`} suggestions={review.suggestions} onPlan={onPlan} />
    </div>
  </details>
}

function WeeklyPlan({ suggestions, onPlan }: { suggestions: TaskDraft[]; onPlan: (tasks: TaskDraft[]) => void }) {
  const [editing, setEditing] = useState(false)
  const [tasks, setTasks] = useState(() => suggestions.map((task) => ({ ...task, selected: true })))
  const selected = tasks.filter((task) => task.selected)
  if (!suggestions.length) return <p className="text-sm text-muted-foreground">No new follow-up tasks suggested. Tasks already added to Calendar are excluded.</p>
  return <div className="grid gap-3">
    <Button className="w-fit" variant="outline" onClick={() => setEditing(!editing)} aria-expanded={editing}>Plan from this review</Button>
    {editing ? <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); onPlan(selected.map(({ selected: _selected, ...task }) => task)); setEditing(false) }}>
      <p className="text-sm text-muted-foreground">Edit the suggested tasks before adding them to Calendar.</p>
      {tasks.map((task, index) => <div key={task.sourceId} className="grid gap-3 border-t pt-3 sm:grid-cols-[auto_minmax(0,1fr)_10rem_6rem] sm:items-end">
        <label className="flex items-center gap-2 pb-2 text-sm"><Checkbox checked={task.selected} onCheckedChange={(selected) => setTasks((current) => current.map((item, i) => i === index ? { ...item, selected: selected === true } : item))} /><span className="sm:sr-only">Include {task.title}</span></label>
        <Field><FieldLabel htmlFor={`weekly-title-${index}`}>Task{task.subject ? ` · ${task.subject}` : ""}</FieldLabel><Input id={`weekly-title-${index}`} value={task.title} required={task.selected} maxLength={500} disabled={!task.selected} onChange={(event) => setTasks((current) => current.map((item, i) => i === index ? { ...item, title: event.target.value } : item))} /></Field>
        <Field><FieldLabel htmlFor={`weekly-date-${index}`}>Date</FieldLabel><Input id={`weekly-date-${index}`} type="date" required={task.selected} disabled={!task.selected} value={task.plannedFor} onChange={(event) => setTasks((current) => current.map((item, i) => i === index ? { ...item, plannedFor: event.target.value } : item))} /></Field>
        <Field><FieldLabel htmlFor={`weekly-minutes-${index}`}>Minutes</FieldLabel><Input id={`weekly-minutes-${index}`} type="number" min={1} max={1440} required={task.selected} disabled={!task.selected} value={Number.isFinite(task.durationMinutes) ? task.durationMinutes : ""} onChange={(event) => setTasks((current) => current.map((item, i) => i === index ? { ...item, durationMinutes: event.target.valueAsNumber } : item))} /></Field>
      </div>)}
      <Button className="w-fit" type="submit" disabled={!selected.length || selected.some((task) => !task.title.trim())}>Add {selected.length} task{selected.length === 1 ? "" : "s"} to Calendar</Button>
    </form> : null}
  </div>
}
