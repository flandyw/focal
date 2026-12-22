import { workspaceUser } from "../lib/workspace"
import { IS_PREVIEW } from "../lib/host"
import { useMemo, useState } from "react"
import { CalendarClock, Copy, Trash2 } from "lucide-react"

import { DiscardChangesDialog } from "./discard-changes-dialog"
import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "./ui/field"
import { Input } from "./ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select"
import { Textarea } from "./ui/textarea"
import { classPeriodsOn, isTimetableBreakLabel, periodMatchesSubject, periodSubjectName, subjectIdFor, subjectNameFor } from "../lib/class-timetable"
import { localDate } from "../lib/local-date"
import { eventDays } from "../lib/day-plan"
import { EVENT_TYPES, type CalendarEvent, type EventType, type SchoolHoliday, type TimetableConfig, type TimetablePeriod } from "../lib/types"
import { Checkbox } from "./ui/checkbox"
import { Label } from "./ui/label"

// Holidays live in the timetable, never in the timed event list.
const CALENDAR_TYPES = [...EVENT_TYPES, { value: "holiday" as const, label: "Holiday" }]
const REPEATS = [
  { value: "none", label: "Does not repeat" },
  { value: "weekly", label: "Every week" },
  { value: "biweekly", label: "Every 2 weeks" },
  { value: "monthly", label: "Every month" },
]
const DURATIONS = [30, 45, 60, 90, 120, 180]
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
const NO_SUBJECT = "__none"
const MAX_OCCURRENCES = 52

const toMinutes = (time: string) => { const [hours, minutes] = time.split(":").map(Number); return hours * 60 + minutes }
const fromMinutes = (total: number) => `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`
const timeInput = (iso: string) => { const date = new Date(iso); return fromMinutes(date.getHours() * 60 + date.getMinutes()) }
/** "" when the wall-clock time doesn't exist that day (a daylight-saving gap), instead of a silently shifted instant. */
const toIso = (date: string, time: string) => {
  const instant = new Date(`${date}T${time}:00`)
  return Number.isFinite(instant.getTime()) && localDate(instant) === date && timeInput(instant.toISOString()) === time ? instant.toISOString() : ""
}

function shiftDays(date: string, days: number) {
  const [year, month, day] = date.split("-").map(Number)
  return localDate(new Date(year, month - 1, day + days))
}

function shift(date: string, repeat: string, step: number) {
  const [year, month, day] = date.split("-").map(Number)
  if (repeat === "monthly") {
    const target = new Date(year, month - 1 + step, 1)
    return localDate(new Date(target.getFullYear(), target.getMonth(), Math.min(day, new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate())))
  }
  return shiftDays(date, step * (repeat === "weekly" ? 1 : 14))
}

export function EventDialog({ open, event, holiday, defaultDate, subjects, classTimetable, onOpenChange, onSave, onDelete, onHolidayChange }: {
  open: boolean
  event: CalendarEvent | null
  holiday?: SchoolHoliday | null
  defaultDate: string
  subjects: string[]
  classTimetable?: TimetableConfig
  onOpenChange: (open: boolean) => void
  onSave: (events: CalendarEvent[], isNew: boolean) => void
  onDelete: (id: string) => void
  onHolidayChange: (value: SchoolHoliday | null) => Promise<void>
}) {
  const start = event ? new Date(event.startTime) : null
  const end = event?.endTime ? new Date(event.endTime) : null
  const [title, setTitle] = useState(holiday?.name ?? event?.title ?? "")
  const [type, setType] = useState<EventType | "holiday">(holiday !== undefined ? "holiday" : event?.eventType ?? "event")
  const isHoliday = type === "holiday"
  const converting = isHoliday && event
  const editing = event || holiday
  const kind = isHoliday ? "holiday" : "event"
  const [saving, setSaving] = useState(false)
  const [subject, setSubject] = useState(subjectNameFor(event?.subjectId))
  const [date, setDate] = useState(holiday?.startDate ?? (start ? localDate(start) : defaultDate))
  // An older event without an end time opens as one hour long, ending the next day if that's where the hour lands.
  const legacyEnd = event && !end ? toMinutes(timeInput(event.startTime)) + 60 : 0
  const eventEnd = start && end ? localDate(end) : start && legacyEnd >= 1440 ? shiftDays(localDate(start), 1) : ""
  const [endDate, setEndDate] = useState(isHoliday ? holiday?.endDate ?? date : eventEnd)
  const [startTime, setStartTime] = useState(event ? timeInput(event.startTime) : "09:00")
  const initialEndTime = event?.endTime ? timeInput(event.endTime) : event ? fromMinutes(legacyEnd) : "10:00"
  const [endTime, setEndTime] = useState(initialEndTime)
  const [location, setLocation] = useState(event?.location ?? "")
  const [description, setDescription] = useState(event?.description ?? "")
  const [finished, setFinished] = useState(Boolean(event?.isFinished))
  const [repeat, setRepeat] = useState("none")
  const [repeatUntil, setRepeatUntil] = useState("")
  const [extraWeekdays, setExtraWeekdays] = useState<number[]>([])
  const startWeekday = new Date(`${date}T00:00:00`).getDay()
  const [error, setError] = useState<{ message: string; fields: string[] } | null>(null)
  const errorProps = (field: string) => error?.fields.includes(field) ? { "aria-invalid": true, "aria-describedby": "event-error" } : {}
  const [confirmingClose, setConfirmingClose] = useState(false)
  const snapshot = JSON.stringify({ title, type, subject, date, endDate, startTime, endTime, location, description, finished, repeat, repeatUntil, extraWeekdays })
  const [initialSnapshot] = useState(snapshot)
  function requestClose(next: boolean) {
    if (saving) return
    if (!next && snapshot !== initialSnapshot) setConfirmingClose(true)
    else onOpenChange(next)
  }

  function changeType(next: EventType | "holiday" | null) {
    if (!next || next === type) return
    // Preserve the calendar's exact span for imported events and older records with no end.
    if (next === "holiday" || isHoliday) {
      const original = event && endTime === initialEndTime ? eventDays(event) : null
      if (original && date === original.first && endDate === (isHoliday ? original.last : eventEnd)) {
        setEndDate(isHoliday ? eventEnd : original.last)
      } else if (endTime === "00:00" && endDate && (isHoliday || endDate > date)) {
        setEndDate(shiftDays(endDate, isHoliday ? 1 : -1))
      } else if (next === "holiday" && !endDate) setEndDate(date)
    }
    setType(next)
    setError(null)
  }

  async function saveHoliday(value: SchoolHoliday | null) {
    if (saving) return
    setSaving(true)
    try {
      await onHolidayChange(value)
    } catch (error) {
      setError({ message: error instanceof Error ? error.message : "Couldn’t save holiday changes.", fields: [] })
    } finally {
      setSaving(false)
    }
  }

  const multiDay = Boolean(endDate) && endDate !== date
  const subjectOptions = useMemo(() => [...new Set([...subjects, ...(subject ? [subject] : [])])], [subjects, subject])
  const periods = useMemo(() => classPeriodsOn(date, classTimetable).filter((period) => !isTimetableBreakLabel(period.period)), [date, classTimetable])
  const suggestions = periods.filter((period) => subject ? periodMatchesSubject(period, subject) : Boolean(period.subject))
  const aligned = !multiDay && suggestions.some((period) => period.startTime === startTime && period.endTime === endTime)
  // Date-only parsing counts calendar days without daylight-saving shifts, so overnight events keep their duration.
  const dayGap = endDate ? (Date.parse(endDate) - Date.parse(date)) / 86_400_000 : 0
  const span = dayGap * 1440 + toMinutes(endTime) - toMinutes(startTime)
  const duration = span > 0 ? span : null // blank or invalid fields give NaN

  // Moving the start carries the end with it, so a later start can't leave the event ending before it begins.
  function changeStart(next: string) {
    setStartTime(next)
    const end = toMinutes(next) + (duration ?? 0)
    if (!duration || !next || (end >= 1440 && !date)) return
    setEndTime(fromMinutes(end))
    setEndDate(end >= 1440 ? shiftDays(date, Math.floor(end / 1440)) : "")
  }

  function changeDate(next: string) {
    if (isHoliday) {
      if (endDate === date || endDate < next) setEndDate(next)
    } else if (date && next && endDate && endDate >= date) {
      // Date-only parsing counts calendar days without daylight-saving shifts.
      const daySpan = (Date.parse(endDate) - Date.parse(date)) / 86_400_000
      setEndDate(shiftDays(next, daySpan))
    } else if (endDate && endDate < next) setEndDate("")
    setDate(next)
    setError(null)
  }

  function align(period: TimetablePeriod) {
    setStartTime(period.startTime)
    setEndTime(period.endTime)
    setEndDate("")
    setError(null)
    if (!subject && period.subject) setSubject(periodSubjectName(period))
    if (!location && period.location) setLocation(period.location)
  }

  /** Validates the visible fields; `copy` saves them as a new, unfinished event and leaves the original as it was. */
  function submit(copy = false) {
    if (!title.trim()) return setError({ message: isHoliday ? "Give the holiday a name." : "Give the event a title.", fields: ["title"] })
    if (!date) return setError({ message: "Choose a date.", fields: ["date"] })
    if (type === "holiday") {
      if (!endDate || endDate < date) return setError({ message: "Choose a last day on or after the first day.", fields: ["end-date"] })
      return void saveHoliday({ name: title.trim(), startDate: date, endDate })
    }
    if (!startTime || !endTime) return setError({ message: "Choose a start and end time.", fields: [...(startTime ? [] : ["start"]), ...(endTime ? [] : ["end"])] })
    const finish = endDate || date
    if (finish < date || (finish === date && toMinutes(endTime) <= toMinutes(startTime))) {
      return setError(finish < date ? { message: "The end date can't be before the start.", fields: ["end-date"] } : { message: "The end time must be after the start time.", fields: ["end"] })
    }
    if (!event && repeat !== "none" && (!repeatUntil || repeatUntil < date)) return setError({ message: "Choose the date the repeat ends.", fields: ["repeat-until"] })
    const now = new Date().toISOString()
    const offset = Math.round((new Date(`${finish}T00:00:00`).getTime() - new Date(`${date}T00:00:00`).getTime()) / 86_400_000)
    const make = (day: string, id: string, created: string): CalendarEvent => ({
      ...event,
      id,
      title: title.trim(),
      description: description.trim() || undefined,
      startTime: toIso(day, startTime),
      endTime: toIso(offset ? shiftDays(day, offset) : day, endTime),
      eventType: type,
      subjectId: subject ? subjectIdFor(subject) : undefined,
      location: location.trim() || undefined,
      isFinished: finished,
      finishedAt: finished ? event?.finishedAt ?? now : undefined,
      created_at: created,
      updated_at: now,
    })
    const days = [date]
    if (!event && repeat !== "none") {
      for (let step = 1; ; step++) {
        const next = shift(date, repeat, step)
        if (next > repeatUntil) break
        const weekday = (startWeekday + step) % 7
        if (repeat === "weekly" && weekday !== startWeekday && !extraWeekdays.includes(weekday)) continue
        if (days.length === MAX_OCCURRENCES) return setError({ message: `Choose an earlier end date to add no more than ${MAX_OCCURRENCES} occurrences.`, fields: ["repeat-until"] })
        days.push(next)
      }
    }
    // Check every occurrence's real instants, since a daylight-saving change can skip a chosen time on any of them.
    for (const day of days) {
      const startAt = toIso(day, startTime)
      const endDay = offset ? shiftDays(day, offset) : day
      const endAt = toIso(endDay, endTime)
      if (!startAt || !endAt) return setError({ message: `${startAt ? endTime : startTime} doesn't exist on ${startAt ? endDay : day} because of a daylight-saving change. Choose another time.`, fields: [startAt ? "end" : "start"] })
      if (endAt <= startAt) return setError({ message: `The end time must be after the start time${days.length > 1 ? ` (on ${day})` : ""}.`, fields: ["end"] })
    }
    if (event) return onSave([copy ? { ...make(date, crypto.randomUUID(), now), isFinished: false, finishedAt: undefined, inProgress: false } : make(date, event.id, event.created_at)], copy)
    onSave(days.map((day) => make(day, crypto.randomUUID(), now)), true)
  }

  return (
    <Dialog open={open} onOpenChange={requestClose}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{converting ? "Convert to holiday" : `${editing ? "Edit" : "New"} ${kind}`}</DialogTitle>
          <DialogDescription>
            {isHoliday ? "Holidays highlight the dates on your calendar and pause your class timetable." : IS_PREVIEW ? "Sample event. Changes reset on reload." : workspaceUser ? "Saved to your calendar and synced when connected." : "Saved on this device. Sign in to sync future events."}
            {converting ? " This replaces the event with its name and dates only." : null}
          </DialogDescription>
        </DialogHeader>
        <form id="event-form" inert={saving} onSubmit={(formEvent) => { formEvent.preventDefault(); submit() }}>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="event-title">{isHoliday ? "Holiday name" : "Title"}</FieldLabel>
            <Input autoFocus autoComplete="off" enterKeyHint="done" id="event-title" {...errorProps("title")} value={title} onChange={(e) => { setTitle(e.target.value); setError(null) }} placeholder={isHoliday ? "Summer holidays" : "Methods SAC 2"} />
          </Field>
          {holiday === undefined ? <div className={isHoliday ? "" : "grid gap-4 sm:grid-cols-2"}>
            <Field>
              <FieldLabel htmlFor="event-type">Type</FieldLabel>
              <Select items={CALENDAR_TYPES} value={type} onValueChange={changeType}>
                <SelectTrigger className="w-full" id="event-type"><SelectValue /></SelectTrigger>
                <SelectContent>{CALENDAR_TYPES.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            {!isHoliday ? <Field>
              <FieldLabel htmlFor="event-subject">Subject</FieldLabel>
              <Select
                items={[{ value: NO_SUBJECT, label: "No subject" }, ...subjectOptions.map((name) => ({ value: name, label: name }))]}
                value={subject || NO_SUBJECT}
                onValueChange={(value) => setSubject(!value || value === NO_SUBJECT ? "" : value)}
              >
                <SelectTrigger className="w-full" id="event-subject"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_SUBJECT}>No subject</SelectItem>
                  {subjectOptions.map((name) => <SelectItem key={name} value={name}>{name}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field> : null}
          </div> : null}

          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            <Field>
              <FieldLabel htmlFor="event-date">{isHoliday ? "First day" : "Date"}</FieldLabel>
              <Input id="event-date" {...errorProps("date")} type="date" min={isHoliday ? "1000-01-01" : undefined} max={isHoliday ? "9999-12-31" : undefined} value={date} onChange={(e) => changeDate(e.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="event-end-date">{isHoliday ? "Last day" : <>Ends on <span className="text-muted-foreground">(optional)</span></>}</FieldLabel>
              <Input id="event-end-date" {...errorProps("end-date")} type="date" min={date} max={isHoliday ? "9999-12-31" : undefined} value={endDate} onChange={(e) => { setEndDate(e.target.value); setError(null) }} />
            </Field>
            {!isHoliday ? <>
            <Field>
              <FieldLabel htmlFor="event-start">Start</FieldLabel>
              <Input id="event-start" {...errorProps("start")} type="time" value={startTime} onChange={(e) => { changeStart(e.target.value); setError(null) }} />
            </Field>
            <Field>
              <FieldLabel htmlFor="event-end">End</FieldLabel>
              <Input id="event-end" {...errorProps("end")} type="time" value={endTime} onChange={(e) => { setEndTime(e.target.value); setError(null) }} />
            </Field>
            </> : null}
          </div>
          {!isHoliday ? <>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Duration">
            {DURATIONS.map((minutes) => (
              <Button
                key={minutes}
                aria-pressed={duration === minutes}
                onClick={() => { const end = toMinutes(startTime) + minutes; setEndTime(fromMinutes(end)); setEndDate(end >= 1440 ? shiftDays(date, 1) : ""); setError(null) }}
                disabled={!startTime || !date}
                size="sm"
                type="button"
                variant={duration === minutes ? "secondary" : "outline"}
              >
                {minutes >= 60 ? `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ""}` : `${minutes}m`}
              </Button>
            ))}
          </div>

          {suggestions.length ? (
            <div className="grid gap-2 rounded-lg border bg-muted/30 p-3" aria-label="Timetable">
              <p className="flex items-center gap-2 text-sm font-medium">
                <CalendarClock className="size-4" aria-hidden />
                {aligned ? "Aligned to your timetable" : subject ? "This subject is on your timetable that day" : "Classes on your timetable that day"}
                {aligned ? <Badge variant="secondary">Aligned</Badge> : null}
              </p>
              {!aligned ? <p className="text-xs text-muted-foreground">Pick a class to use its time.</p> : null}
              <div className="flex flex-wrap gap-1.5">
                {suggestions.map((period, index) => (
                  <Button key={`${period.period}-${index}`} onClick={() => align(period)} size="sm" type="button" className="tabular-nums" aria-pressed={!multiDay && period.startTime === startTime && period.endTime === endTime} variant={!multiDay && period.startTime === startTime && period.endTime === endTime ? "secondary" : "outline"}>
                    {period.period} · {periodSubjectName(period)} · {period.startTime}–{period.endTime}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}

          <Field>
            <FieldLabel htmlFor="event-location">Location <span className="text-muted-foreground">(optional)</span></FieldLabel>
            <Input autoComplete="off" id="event-location" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Room 12" />
          </Field>
          <Field>
            <FieldLabel htmlFor="event-description">Notes <span className="text-muted-foreground">(optional)</span></FieldLabel>
            <Textarea id="event-description" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>

          {event ? (
            <Label className="flex items-center gap-2 text-sm">
              <Checkbox checked={finished} onCheckedChange={(checked) => setFinished(checked)} />
              Mark as finished
            </Label>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="event-repeat">Repeat</FieldLabel>
                <Select items={REPEATS} value={repeat} onValueChange={(value) => { if (value) { setRepeat(value); setError(null) } }}>
                  <SelectTrigger className="w-full" id="event-repeat"><SelectValue /></SelectTrigger>
                  <SelectContent>{REPEATS.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              {repeat !== "none" ? (
                <Field>
                  <FieldLabel htmlFor="event-repeat-until">Until</FieldLabel>
                  <Input id="event-repeat-until" {...errorProps("repeat-until")} type="date" min={date} value={repeatUntil} onChange={(e) => { setRepeatUntil(e.target.value); setError(null) }} />
                  <FieldDescription>Up to {MAX_OCCURRENCES} occurrences.</FieldDescription>
                </Field>
              ) : null}
              {repeat === "weekly" && date ? (
                <fieldset className="grid gap-2 sm:col-span-2" aria-describedby="event-repeat-days-help">
                  <legend className="mb-2 text-sm font-medium">Repeat on</legend>
                  <div className="flex flex-wrap gap-1.5">
                    {[1, 2, 3, 4, 5, 6, 0].map((day) => {
                      const selected = day === startWeekday || extraWeekdays.includes(day)
                      return (
                        <Button aria-label={WEEKDAYS[day]} aria-pressed={selected} disabled={day === startWeekday} key={day} onClick={() => {
                          setExtraWeekdays((current) => selected ? current.filter((value) => value !== day) : [...current, day])
                          setError(null)
                        }} size="sm" type="button" variant={selected ? "secondary" : "outline"}>{WEEKDAYS[day].slice(0, 3)}</Button>
                      )
                    })}
                  </div>
                  <FieldDescription id="event-repeat-days-help">The start day repeats each week. Select any other days to include.</FieldDescription>
                </fieldset>
              ) : null}
            </div>
          )}
          </> : null}
          {error ? <FieldError id="event-error">{error.message}</FieldError> : null}
        </FieldGroup>
        </form>
        <DialogFooter className="sm:justify-between">
          {holiday ? (
            <Button disabled={saving} onClick={() => saveHoliday(null)} type="button" variant="destructive"><Trash2 />Delete</Button>
          ) : event && !isHoliday ? (
            <div className="flex gap-1.5">
              <Button onClick={() => onDelete(event.id)} type="button" variant="outline" className="text-destructive hover:text-destructive"><Trash2 />Delete</Button>
              <Button onClick={() => submit(true)} type="button" variant="outline"><Copy />Duplicate</Button>
            </div>
          ) : <span />}
          <div className="flex gap-1.5">
            <Button disabled={saving} onClick={() => requestClose(false)} type="button" variant="outline">Cancel</Button>
            <Button disabled={saving} form="event-form" type="submit">{converting ? "Convert to holiday" : editing ? "Save changes" : `Add ${kind}`}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
      <DiscardChangesDialog open={confirmingClose} onKeep={() => setConfirmingClose(false)} onDiscard={() => onOpenChange(false)} />
    </Dialog>
  )
}
