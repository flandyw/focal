import { cn, formatStudyMinutes as duration } from "../lib/utils"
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
      <span className="ml-auto text-right text-xs text-muted-foreground">{offset === -1 ? "Last week" : offset === 0 ? "This week" : review.first} · {review.hasData ? duration(review.completed) : "No activity"}{review.papers > 0 && ` · ${review.papers} ${review.papers === 1 ? "paper" : "papers"}`}</span>
      <ChevronDown aria-hidden className="size-4 shrink-0 group-open/week:rotate-180" />
    </summary>
    <div className="grid gap-5 border-t p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p role="status" className="text-sm font-semibold">{new Date(`${review.first}T00:00:00`).toLocaleDateString("en-AU", { day: "numeric", month: "short" })}–{new Date(`${review.last}T00:00:00`).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })}{offset === 0 ? " · this week so far" : ""}</p>
      <div className="flex gap-1"><Button variant="ghost" size="icon" aria-label="Previous review week" onClick={() => setOffset(offset - 1)}><ChevronLeft /></Button><Button variant="ghost" size="sm" onClick={() => setOffset(-1)}>Last week</Button><Button variant="ghost" size="icon" aria-label="Next review week" disabled={offset >= 0} onClick={() => setOffset(offset + 1)}><ChevronRight /></Button></div>
    </div>
    {review.hasData ? <>
      <p className="max-w-[75ch] text-sm leading-relaxed">
        <strong>{duration(review.completed)}</strong> completed{delta(review.completed, previous.completed, true)}{review.planned > 0 && ` of ${duration(review.planned)} scheduled`}.{" "}
        {review.taskCount ? <><strong>{review.done} of {review.taskCount} tasks</strong> finished{delta(review.done, previous.done)}.</> : "No tasks planned."}{" "}
        {review.papers > 0 && <><strong>{review.papers} {review.papers === 1 ? "paper" : "papers"}</strong> logged{delta(review.papers, previous.papers)}. </>}
        {review.reviews > 0 && <><strong>{review.recalled} of {review.reviews} reviews</strong> recalled without help{delta(review.recalled, previous.recalled)}.</>}
      </p>
      <DayByDay daily={review.daily} today={localDate(now)} />
      <p className="text-xs text-muted-foreground">Totals use your current schedule and exclude moved or deleted plans.</p>
      <div className="grid gap-5 empty:hidden md:grid-cols-3">
        {review.repeated.length > 0 && <div><h3 className="text-sm font-medium">Recurring mistakes</h3>
          <ul className="mt-2 grid gap-2 text-sm text-muted-foreground">{review.repeated.slice(0, 3).map((row) => <li key={`${row.subject}:${row.category}`}>{row.subject} · {row.category.toLowerCase()} · {row.cards} different cards</li>)}</ul>
        </div>}
        {review.improved.length > 0 && <div><h3 className="text-sm font-medium">Topics that improved</h3>
          <ul className="mt-2 grid gap-2 text-sm text-muted-foreground">{review.improved.map((row) => <li key={`${row.subject}:${row.topic}`}>{row.subject} · {row.topic} · {gain(row.delta)} percentage points ({row.beforeCount} → {row.count} marked items)</li>)}</ul>
        </div>}
        {review.neglected.length > 0 && <div><h3 className="text-sm font-medium">Subjects to revisit</h3><p className="mt-2 text-sm text-muted-foreground">{review.neglected.join(", ")} · No completed study or assessment recorded this week.</p></div>}
      </div>
    </> : <p className="text-sm text-muted-foreground">No study recorded for this week. Choose a different week to review.</p>}
    {review.suggestions.length > 0 && <WeeklyPlan key={`${first}:${review.suggestions.map((task) => task.sourceId).join()}`} suggestions={review.suggestions} onPlan={onPlan} />}
    </div>
  </details>
}

function DayByDay({ daily, today }: { daily: { date: string; planned: number; completed: number }[]; today: string }) {
  const scale = Math.max(1, ...daily.map((day) => day.planned))
  const best = daily.reduce((top, day) => day.completed > top.completed ? day : top)
  const weekday = (date: string, weekday: "short" | "long") => new Date(`${date}T00:00:00`).toLocaleDateString("en-AU", { weekday })
  return <div>
    <h3 className="text-sm font-medium">Day by day</h3>
    <ol className="mt-2 grid max-w-xl grid-cols-7 gap-1.5 sm:gap-2">{daily.map((day) => <li key={day.date} className="grid min-w-0 content-start gap-1 text-center">
      <span aria-hidden className={cn("relative flex h-16 items-end overflow-hidden rounded-md bg-muted", day.date === today && "ring-2 ring-primary/40")}>
        <span className="absolute inset-x-0 bottom-0 bg-primary/20" style={{ height: `${(day.planned / scale) * 100}%` }} />
        <span className="relative w-full bg-primary" style={{ height: `${(day.completed / scale) * 100}%` }} />
      </span>
      <span aria-hidden className={cn("text-xs", day.date === today ? "font-semibold" : "text-muted-foreground")}>{weekday(day.date, "short")}</span>
      <span aria-hidden className="text-[11px] leading-tight tabular-nums">{day.completed ? duration(day.completed) : day.date > today ? "" : "—"}</span>
      <span className="sr-only">{weekday(day.date, "long")}{day.date === today ? " (today)" : ""}: {duration(day.completed)} completed{day.planned > day.completed ? ` of ${duration(day.planned)} scheduled` : ""}</span>
    </li>)}</ol>
    <p className="mt-2 text-xs text-muted-foreground">{best.completed ? `Most study on ${weekday(best.date, "long")} · ${duration(best.completed)}. ` : ""}Solid bars are completed; lighter bars include time still scheduled.</p>
  </div>
}

function WeeklyPlan({ suggestions, onPlan }: { suggestions: TaskDraft[]; onPlan: (tasks: TaskDraft[]) => void }) {
  const [editing, setEditing] = useState(false)
  const [tasks, setTasks] = useState(() => suggestions.map((task) => ({ ...task, selected: true })))
  const selected = tasks.filter((task) => task.selected)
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
      <Button className="w-fit" type="submit" disabled={!selected.length || selected.some((task) => !task.title.trim())}>Preview {selected.length} task{selected.length === 1 ? "" : "s"}</Button>
    </form> : null}
  </div>
}
