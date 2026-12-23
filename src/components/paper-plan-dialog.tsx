import { useMemo, useState } from "react"
import { Button } from "./ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "./ui/field"
import { Input } from "./ui/input"
import { subjectIdFor } from "../lib/class-timetable"
import { localDate } from "../lib/local-date"
import type { CalendarEvent } from "../lib/types"
import { count, formatStudyMinutes } from "../lib/utils"

export type PlannablePaper = { url: string; year: number; label: string; minutes: number }

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
const MAX_DAYS = 366

const addDays = (date: string, days: number) => {
  const [year, month, day] = date.split("-").map(Number)
  return localDate(new Date(year, month - 1, day + days))
}
const dayLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" })
const timeLabel = (date: Date) => date.toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" })

/** Spreads the newest papers over the chosen weekdays up to the finish date, oldest first so the most recent paper sits closest to the exam. */
export function PaperPlanDialog({ subject, papers, events, plannedCount, examDate, onPlan, onOpenChange }: {
  subject: string
  papers: PlannablePaper[]
  events: CalendarEvent[]
  plannedCount: number
  examDate?: string
  onPlan: (events: CalendarEvent[]) => void
  onOpenChange: (open: boolean) => void
}) {
  const [now] = useState(() => new Date())
  const today = localDate(now)
  const [finishBy, setFinishBy] = useState(() => examDate ? addDays(examDate, -1) : addDays(today, 28))
  const [howMany, setHowMany] = useState(String(Math.min(papers.length, 5)))
  const [weekdays, setWeekdays] = useState<number[]>([6, 0])
  const [startTime, setStartTime] = useState("09:00")
  const amount = Number(howMany)
  const validAmount = Number.isInteger(amount) && amount >= 1 && amount <= papers.length

  const days = useMemo(() => {
    const result: string[] = []
    if (!finishBy) return result
    for (let step = 0; step <= MAX_DAYS; step++) {
      const day = addDays(today, step)
      if (day > finishBy) break
      if (day === today && !(startTime && new Date(`${day}T${startTime}:00`) > now)) continue
      if (weekdays.includes(new Date(`${day}T12:00:00`).getDay())) result.push(day)
    }
    return result
  }, [finishBy, now, startTime, today, weekdays])

  const plan = useMemo(() => {
    if (!validAmount || !startTime || days.length < amount) return []
    return papers.slice(0, amount).toReversed().map((paper, index) => {
      // ponytail: a start inside a daylight-saving gap shifts by an hour; the student can move that one event.
      const start = new Date(`${days[Math.ceil((index + 1) * days.length / amount) - 1]}T${startTime}:00`)
      return { paper, start, end: new Date(start.getTime() + paper.minutes * 60_000) }
    })
  }, [amount, days, papers, startTime, validAmount])

  const error = !validAmount ? `Choose between 1 and ${count(papers.length, "paper")}.`
    : !finishBy || finishBy < today ? "Choose a finish date from today on."
    : finishBy > addDays(today, MAX_DAYS) ? "Choose a finish date within the next year."
    : !weekdays.length ? "Pick at least one day of the week."
    : !startTime ? "Choose a start time."
    : days.length < amount ? `Only ${count(days.length, "matching day")} before the finish date. Add more days or plan fewer papers.`
    : null

  const conflicts = plan.map(({ start, end }) => events.filter((event) => !event.deleted_at && !event.isFinished &&
    Date.parse(event.startTime) < end.getTime() && (event.endTime ? Date.parse(event.endTime) > start.getTime() : Date.parse(event.startTime) >= start.getTime())))
  const overlaps = conflicts.filter((list) => list.length).length

  function save() {
    if (error || !plan.length) return
    const now = new Date().toISOString()
    onPlan(plan.map(({ paper, start, end }) => ({
      id: crypto.randomUUID(),
      title: `${subject} ${paper.year} ${paper.label}`,
      description: `Timed practice paper: ${paper.url}`,
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      eventType: "homework",
      subjectId: subjectIdFor(subject),
      isFinished: false,
      source: { type: "vcaa", id: paper.url, year: paper.year, url: paper.url },
      created_at: now,
      updated_at: now,
    })))
    onOpenChange(false)
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="gap-3 overflow-hidden sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Plan {subject} papers</DialogTitle>
          <DialogDescription>Spread unfinished papers across the days you choose.{plannedCount ? ` ${count(plannedCount, "paper")} already on your calendar ${plannedCount === 1 ? "is" : "are"} left out.` : ""}</DialogDescription>
        </DialogHeader>
        <FieldGroup className="-mx-1 min-h-0 overflow-y-auto overscroll-contain px-1 py-1">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="paper-plan-count">Papers</FieldLabel>
              <Input id="paper-plan-count" type="number" min="1" max={papers.length} step="1" value={howMany} onChange={(event) => setHowMany(event.target.value)} />
              <FieldDescription>Newest {count(papers.length, "unfinished paper")} first, Northern Hemisphere papers last.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="paper-plan-finish">Finish by</FieldLabel>
              <Input id="paper-plan-finish" type="date" min={today} value={finishBy} onChange={(event) => setFinishBy(event.target.value)} />
              {examDate ? <FieldDescription>Exam on {dayLabel(examDate)}.</FieldDescription> : null}
            </Field>
          </div>
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">Sit papers on</legend>
            <div className="flex flex-wrap gap-1.5">
              {[1, 2, 3, 4, 5, 6, 0].map((day) => {
                const selected = weekdays.includes(day)
                return <Button key={day} type="button" size="sm" aria-label={WEEKDAYS[day]} aria-pressed={selected} variant={selected ? "secondary" : "outline"} onClick={() => setWeekdays(selected ? weekdays.filter((value) => value !== day) : [...weekdays, day])}>{WEEKDAYS[day].slice(0, 3)}</Button>
              })}
            </div>
          </fieldset>
          <Field className="max-w-40">
            <FieldLabel htmlFor="paper-plan-start">Start time</FieldLabel>
            <Input id="paper-plan-start" type="time" value={startTime} onChange={(event) => setStartTime(event.target.value)} />
          </Field>
          {error ? <FieldError>{error}</FieldError> : (
            <ol aria-label="Planned papers" className="divide-y rounded-lg border text-sm">
              {plan.map(({ paper, start, end }, index) => (
                <li key={paper.url} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-3 py-2">
                  <span className="font-medium">{paper.year} · {paper.label}</span>
                  <span className="text-muted-foreground tabular-nums">{dayLabel(localDate(start))} · {timeLabel(start)}–{timeLabel(end)}</span>
                  {conflicts[index].map((event) => <p className="w-full text-xs font-medium wrap-anywhere text-warning" key={event.id}>Overlaps {event.title}</p>)}
                  {examDate && localDate(end) >= examDate && <p className="w-full text-xs font-medium text-warning">On or after exam day</p>}
                </li>
              ))}
            </ol>
          )}
        </FieldGroup>
        <DialogFooter className="flex-row flex-wrap items-center justify-end py-3">
          {plan.length > 0 && <span role="status" className="mr-auto tabular-nums">{formatStudyMinutes(plan.reduce((sum, item) => sum + item.paper.minutes, 0))}{overlaps > 0 && ` · ${count(overlaps, "conflict")}`}</span>}
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={Boolean(error)} onClick={save}>Add {count(plan.length, "paper")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
