import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import { subjectColor } from "../lib/studySubjects"
import { ArrowRight, CalendarClock, CalendarRange, ChevronLeft, ChevronRight, ClipboardCheck, ClipboardCopy, ClipboardPaste, Download, Plus, Printer, RotateCcw, Settings2, Trash2, TriangleAlert } from "lucide-react"
import { toast } from "sonner"
import { sameValue } from "../lib/app-rows"
import { useTickingNow } from "../hooks/use-ticking-now"

import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog"
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "./ui/dropdown-menu"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "./ui/empty"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "./ui/field"
import { Input } from "./ui/input"
import { Progress } from "./ui/progress"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select"
import { Textarea } from "./ui/textarea"
import { DiscardChangesDialog } from "./discard-changes-dialog"
import { WorkspacePage, WorkspaceSplit } from "./workspace-layout"
import {
  TIMETABLE_SCREENSHOT_PROMPT,
  buildClassTimetableCalendar,
  defaultClassTimetable,
  getDay1StartsForDate,
  getDayLabelForDate,
  getNextSchoolDay,
  getTimetablePeriodError,
  isTimetableBreakLabel,
  parseLocalDate,
  parseTimetableImport,
  periodSubjectName,
} from "../lib/class-timetable"
import { localDate } from "../lib/local-date"
import { downloadExamFile } from "../lib/host"
import { printClassTimetable } from "../lib/class-timetable-print"
import { swipe } from "../lib/mobile"
import { cn } from "../lib/utils"
import type { SchoolHoliday, TimetableConfig, TimetablePeriod } from "../lib/types"
import { Checkbox } from "./ui/checkbox"
import { Label } from "./ui/label"

const byStart = (a: TimetablePeriod, b: TimetablePeriod) => a.startTime.localeCompare(b.startTime)
const dayPeriods = (config: TimetableConfig, day: number) => config.entries.filter((entry) => entry.dayLabel === day).flatMap((entry) => entry.periods).toSorted(byStart)
const minutes = (time: string) => { const [hours, mins] = time.split(":").map(Number); return hours * 60 + mins }
const timeLabel = (time: string) => {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time)
  if (!match) return time
  return new Date(2000, 0, 1, Number(match[1]), Number(match[2]))
    .toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" })
    .replace(/\s+/g, "\u00a0")
}
const dateLabel = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })
const holidayDateLabel = (start: string, end: string) => start === end ? dateLabel(start) : `${dateLabel(start)} – ${dateLabel(end)}`
const isBreak = (period: TimetablePeriod) => isTimetableBreakLabel(period.subject) || isTimetableBreakLabel(period.period)
const classCount = (value: number) => `${value} ${value === 1 ? "class" : "classes"}`
const hourLabel = (hour: number) => new Date(2000, 0, 1, Math.floor(hour / 60) % 24).toLocaleTimeString("en-AU", { hour: "numeric" })

// ponytail: scan the day's periods for each row; use a sweep line if day lists become large.
function overlapLabel(period: TimetablePeriod, periods: TimetablePeriod[], original = period) {
  if (getTimetablePeriodError(period)) return ""
  const conflicts = periods.filter((other) => other !== original &&
    other.startTime < period.endTime && period.startTime < other.endTime && !getTimetablePeriodError(other))
  return conflicts.length ? `Overlaps with ${conflicts.map((other) => periodSubjectName(other) || other.period).join(", ")}` : ""
}

function withDay(config: TimetableConfig, dayLabel: number, periods: TimetablePeriod[]): TimetableConfig {
  const others = config.entries.filter((entry) => entry.dayLabel !== dayLabel)
  const entries = periods.length ? [...others, { dayLabel, periods: periods.toSorted(byStart) }] : others
  return { ...config, entries: entries.toSorted((a, b) => a.dayLabel - b.dayLabel) }
}

/** The next calendar date each cycle day falls on, so "Day 7" reads as a real day. */
function nextDates(config: TimetableConfig, from: string) {
  const [year, month, day] = from.split("-").map(Number)
  const found = new Map<number, string>()
  // ponytail: looks 120 days ahead; a cycle day behind a longer holiday shows no date. Widen the window if that matters.
  for (let i = 0; i < 120 && found.size < (config.cycleLength ?? 10); i++) {
    const date = new Date(year, month - 1, day + i)
    const label = getDayLabelForDate(date, config.day1Starts, config.holidays, config.cycleLength, config.weekendTimetables)
    if (label && !found.has(label)) found.set(label, i === 0 ? "Today" : i === 1 ? "Tomorrow" : date.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" }))
  }
  return found
}

type PeriodEditor = { day: number; original?: TimetablePeriod; draft: TimetablePeriod }

export function ClassTimetablePage({ config, subjects, activeSubject, onChange }: {
  config: TimetableConfig | undefined
  subjects: string[]
  activeSubject: (name: string) => boolean
  onChange: (config: TimetableConfig) => void
}) {
  const periodTint = (period: TimetablePeriod) => {
    const name = periodSubjectName(period)
    return isBreak(period) || !activeSubject(name)
      ? { className: "tt-break" }
      : { className: "tt-block", style: { "--tt-color": subjectColor(name) ?? "var(--primary)" } as CSSProperties }
  }
  const [importOpen, setImportOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  // Undo restores a whole snapshot, so it only runs while nothing else has changed the timetable.
  const latest = useRef(config)
  useEffect(() => { latest.current = config; return () => { latest.current = undefined } }, [config])
  function changeWithUndo(next: TimetableConfig, previous: TimetableConfig, message: string) {
    onChange(next)
    // JSON round-trip: synced copies drop undefined keys and may reorder them.
    const json = (value: unknown) => JSON.parse(JSON.stringify(value ?? null)) as unknown
    toast(message, { duration: 8000, action: { label: "Undo", onClick: () => {
      if (sameValue(json(latest.current), json(next))) onChange(previous)
      else toast.error("Your timetable has changed since then, so this can’t be undone.")
    } } })
  }
  const date = useTickingNow()
  const dateKey = localDate(date)
  const now = date.getHours() * 60 + date.getMinutes()
  const cycleLength = config?.cycleLength ?? 10
  const today = config ? getDayLabelForDate(date, config.day1Starts, config.holidays, config.cycleLength, config.weekendTimetables) : null
  const upcoming = useMemo(() => config ? nextDates(config, dateKey) : new Map<number, string>(), [config, dateKey])
  const [selectedDay, setSelectedDay] = useState(today ?? 1)
  const day = Math.min(selectedDay, cycleLength)
  const [editor, setEditor] = useState<PeriodEditor | null>(null)
  const periods = config ? dayPeriods(config, day) : []
  const firstDay = Math.floor((day - 1) / 5) * 5 + 1
  const days = Array.from({ length: Math.min(5, cycleLength - firstDay + 1) }, (_, i) => firstDay + i)
  const classes = periods.filter((period) => !isBreak(period))
  const breaks = periods.length - classes.length
  const finished = day === today ? classes.filter((period) => minutes(period.endTime) <= now).length : 0
  const totalPeriods = config?.entries.reduce((sum, entry) => sum + entry.periods.length, 0) ?? 0
  const dayDetails = [
    classes.length ? day === today ? `${finished} of ${classCount(classes.length)} done` : classCount(classes.length) : "",
    breaks ? `${breaks} ${breaks === 1 ? "break" : "breaks"}` : "",
    periods.length ? `${timeLabel(periods[0].startTime)} – ${timeLabel(periods.reduce((end, period) => period.endTime > end ? period.endTime : end, periods[0].endTime))}` : "",
    day === today ? "" : upcoming.has(day) ? `next ${upcoming.get(day)}` : "not coming up",
  ].filter(Boolean).join(" · ")

  function addPeriod() {
    // Latest end, not the latest start's end: a long period can overlap a later-starting short one.
    const lastEnd = periods.map((period) => period.endTime).filter((time) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time)).toSorted().at(-1)
    const startTime = lastEnd && minutes(lastEnd) < 1439 ? lastEnd : "09:00"
    const end = Math.min(minutes(startTime) + 50, 1439)
    setEditor({ day, draft: { period: `Period ${periods.length + 1}`, subject: "", location: "", startTime, endTime: `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}` } })
  }

  function edit(label: number, period: TimetablePeriod) {
    setSelectedDay(label)
    setEditor({ day: label, original: period, draft: { ...period, subject: periodSubjectName(period) } })
  }

  async function shareTimetable() {
    if (!config || !totalPeriods) return
    const name = "focal-timetable.json"
    let text: string
    try {
      const entries = config.entries.filter((entry) => entry.periods.length).map(({ dayLabel, periods }) => ({
        dayLabel,
        periods: periods.map(({ period, subject, location, startTime, endTime }) => ({ period, subject, location: location ?? "", startTime, endTime })),
      }))
      text = JSON.stringify({ cycleLength, entries }, null, 2)
      parseTimetableImport(text, name, config)
    } catch {
      toast.error("Could not share the timetable", { description: "Check the cycle settings and periods before trying again." })
      return
    }
    try {
      await navigator.clipboard.writeText(text)
      toast.success("Timetable copied", { description: "Classmates can paste it into Class timetable → Import." })
    } catch {
      if (await downloadExamFile(new Blob([text], { type: "application/json" }), name)) toast.success("Timetable saved", { description: "Paste the file’s contents into Class timetable → Import." })
    }
  }

  async function printTimetable() {
    if (!config || !totalPeriods) return
    try {
      await printClassTimetable(Array.from({ length: cycleLength }, (_, index) => dayPeriods(config, index + 1)))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not open the printable timetable.")
    }
  }

  const step = (by: number) => setSelectedDay(Math.min(cycleLength, Math.max(1, day + by)))

  return (
    <WorkspacePage className="gap-5 lg:gap-6">
      {/* Same header as the calendar: where you are in the cycle, how to move, what you can add. */}
      <header data-slot="page-header" className="flex flex-col gap-3 border-b border-border pb-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary compact:hidden"><CalendarRange className="size-5" strokeWidth={1.5} /></span>
          <div className="min-w-0">
          <p className="text-[0.6875rem] font-medium text-muted-foreground compact:hidden">{config ? "Class timetable" : ""}</p>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <h1 className="focal-page-title" aria-live="polite">{!config ? "Class timetable" : days.length > 1 ? `Days ${firstDay}–${days.at(-1)}` : `Day ${firstDay}`}</h1>
            {config ? (
              <div className="flex items-center gap-0.5">
                <Button aria-label="Previous day" disabled={day === 1} onClick={() => step(-1)} size="icon-sm" variant="ghost"><ChevronLeft /></Button>
                <Button disabled={!today || day === today} onClick={() => today && setSelectedDay(today)} variant="outline" size="sm"><RotateCcw />Today</Button>
                <Button aria-label="Next day" disabled={day === cycleLength} onClick={() => step(1)} size="icon-sm" variant="ghost"><ChevronRight /></Button>
              </div>
            ) : null}
          </div>
          <p className="mt-2 text-sm text-muted-foreground tabular-nums">
            {config
              ? `${cycleLength}-day cycle · ${totalPeriods} ${totalPeriods === 1 ? "period" : "periods"} · ${config.weekendTimetables ? "weekends included" : "weekdays only"} · ${today ? `today is Day ${today}` : "no school today"}`
              : "Classes and breaks"}
          </p>
          </div>
        </div>
        {config && <div data-tour="page-actions" className="flex flex-wrap gap-2">
          <Button onClick={addPeriod}><Plus />Add period</Button>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" />}><Settings2 />Timetable options</DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto">
              <DropdownMenuItem onClick={() => setSettingsOpen(true)}><Settings2 />Cycle settings</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setImportOpen(true)}><ClipboardPaste />Import timetable</DropdownMenuItem>
              <DropdownMenuItem disabled={!totalPeriods} onClick={() => void shareTimetable()}><ClipboardCopy />Copy timetable</DropdownMenuItem>
              <DropdownMenuItem disabled={!totalPeriods} onClick={() => void printTimetable()}><Printer />Print timetable</DropdownMenuItem>
              <DropdownMenuItem disabled={!totalPeriods} onClick={() => setExportOpen(true)}><Download />Export .ics</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>}
      </header>

      {!config ? (
        <section className="grid min-w-0 gap-5 rounded-xl border bg-card p-5 sm:p-8 xl:grid-cols-[2fr_3fr] xl:items-center">
          <div>
            <h2 className="font-heading text-2xl font-semibold tracking-tight">Set up your week</h2>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">Import a shared timetable or add your first period. Focal repeats your school cycle and shows classes on your daily plan.</p>
            <div className="mt-5 flex flex-wrap gap-2" data-tour="page-actions"><Button onClick={addPeriod}><Plus />Add period</Button><Button variant="outline" onClick={() => setImportOpen(true)}><ClipboardPaste />Import</Button></div>
          </div>
          <figure className="rounded-xl bg-muted/50 p-4">
            <figcaption className="mb-3 text-xs font-semibold text-muted-foreground">Example week</figcaption>
            <div className="grid grid-cols-5 gap-1.5 text-center text-xs">
              {["Mon","Tue","Wed","Thu","Fri"].map((day,index) => <div className="grid gap-2" key={day}><strong>{day}</strong>{["Chem","Maths","Eng","Study","PE"].map((_,row) => {
                const slot=(row+index*2)%5
                return <span key={row} className={"grid h-10 place-items-center rounded-md text-[0.6875rem] font-medium "+["bg-primary/15 text-primary","bg-success/15 text-success","bg-warning/15 text-foreground","border border-dashed text-muted-foreground","bg-muted text-foreground/80"][slot]}>{["Chem","Maths","Eng","Study","PE"][slot]}</span>
              })}</div>)}
            </div>
          </figure>
        </section>
      ) : (
        <>
          <WorkspaceSplit id="calendar" primary={
            <CycleBoard config={config} periodTint={periodTint} cycleLength={cycleLength} days={days} selected={day} today={today} now={now} upcoming={upcoming} onSelect={setSelectedDay} onEdit={edit} />
          } secondary={
            <aside className="calendar-day-pane min-w-0" {...swipe(() => step(-1), () => step(1))}>
              <Card size="sm" className="data-[size=sm]:[--card-spacing:--spacing(3)] calendar-day-card">
                <CardHeader className="shrink-0 gap-2 pb-1">
                  <CardTitle>{day === today ? "Today · " : ""}Day {day}</CardTitle>
                  {dayDetails ? <CardDescription className="tabular-nums">{dayDetails}</CardDescription> : null}
                  {day === today && classes.length ? <Progress aria-label="Classes finished today" className="h-1" value={finished / classes.length * 100} /> : null}
                </CardHeader>
                <CardContent className="grid shrink-0 gap-3" key={day}>
                  {periods.length ? (
                    <ul className="min-w-0 divide-y rounded-md border">
                      {periods.map((period, index) => {
                        const name = periodSubjectName(period) || period.period
                        const invalid = getTimetablePeriodError(period)
                        const overlap = invalid ? "" : overlapLabel(period, periods)
                        const completed = !activeSubject(name)
                        const live = !completed && day === today && minutes(period.startTime) <= now && now < minutes(period.endTime)
                        const past = day === today && minutes(period.endTime) <= now
                        const tint = periodTint(period)
                        const slotLabel = period.subject
                          ? period.period.trim().toLowerCase() === name.trim().toLowerCase() ? "" : period.period
                          : isBreak(period) ? "" : "Subject not set"
                        return (
                          <li className="flex animate-in items-center gap-2 px-2 py-1.5 duration-400 ease-[var(--ease-spring)] fade-in-0" key={index}>
                            <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", tint.style ? tint.className : "bg-muted-foreground/45")} style={tint.style} />
                            <div className="min-w-0 flex-1">
                              <p className={cn("text-sm font-medium wrap-anywhere", (completed || past || isBreak(period)) && "text-muted-foreground")}>{name}{completed && " · Completed"}</p>
                              <p className="text-xs wrap-anywhere text-muted-foreground tabular-nums">{[slotLabel, `${timeLabel(period.startTime)} – ${timeLabel(period.endTime)}`, period.location].filter(Boolean).join(" · ")}</p>
                              {invalid ? <p className="text-xs text-destructive">{invalid}</p> : null}
                              {overlap ? <p className="flex items-start gap-1 text-xs text-destructive"><TriangleAlert aria-hidden className="mt-0.5 size-3 shrink-0" />{overlap}</p> : null}
                            </div>
                            {live ? <Badge className="shrink-0" variant="outline">Now</Badge> : isBreak(period) ? <Badge className="shrink-0" variant="secondary">Break</Badge> : null}
                            <Button aria-label={`Edit ${name}, ${timeLabel(period.startTime)} to ${timeLabel(period.endTime)}`} onClick={() => edit(day, period)} size="sm" variant="ghost">Edit</Button>
                          </li>
                        )
                      })}
                    </ul>
                  ) : (
                    <Empty className="min-h-28 gap-3 border p-4">
                      <EmptyHeader>
                        <EmptyMedia variant="icon"><CalendarClock /></EmptyMedia>
                        <EmptyTitle>Nothing scheduled</EmptyTitle>
                        <EmptyDescription>Add a class or break to Day {day}.</EmptyDescription>
                      </EmptyHeader>
                      <Button onClick={addPeriod} size="sm" variant="outline"><Plus />Add period</Button>
                    </Empty>
                  )}
                </CardContent>
              </Card>
            </aside>
          } />
          <Holidays config={config} onChange={onChange} onRemove={(next) => changeWithUndo(next, config, "Holiday removed")} />
        </>
      )}
      {importOpen ? <ImportDialog current={config ?? defaultClassTimetable()} onClose={() => setImportOpen(false)} onImport={(next) => { if (config) changeWithUndo(next, config, "Timetable imported"); else { onChange(next); toast("Timetable imported") } setSelectedDay(1); setImportOpen(false) }} /> : null}
      {exportOpen && config ? <ExportTimetableDialog config={config} today={date} onClose={() => setExportOpen(false)} /> : null}
      {settingsOpen && config ? <SettingsDialog config={config} dateKey={dateKey} onClose={() => setSettingsOpen(false)} onSave={(next) => {
        onChange(next)
        const nextToday = getDayLabelForDate(date, next.day1Starts, next.holidays, next.cycleLength, next.weekendTimetables)
        if (nextToday && nextToday !== today) setSelectedDay(nextToday)
        setSettingsOpen(false)
        toast("Cycle settings saved")
      }} /> : null}
      {editor ? <PeriodDialog editor={editor} config={config} subjects={subjects} onClose={() => setEditor(null)} onSave={(period, additionalDays) => {
        const timetable = config ?? defaultClassTimetable()
        const current = dayPeriods(timetable, editor.day)
        if (editor.original && !current.includes(editor.original)) { toast.error("This period has changed. Reopen it to edit the latest version."); setEditor(null); return }
        const next = editor.original && period.subject === periodSubjectName(editor.original) ? { ...period, subject: editor.original.subject } : period
        const updated = withDay(timetable, editor.day, editor.original ? current.map((item) => item === editor.original ? next : item) : [...current, next])
        onChange(additionalDays.reduce((result, label) => withDay(result, label, [...dayPeriods(result, label), next]), updated))
        setEditor(null)
        toast(editor.original ? "Period updated" : additionalDays.length ? `Period added to ${additionalDays.length + 1} days` : "Period added")
      }} onDelete={editor.original && config ? () => {
        const original = editor.original!
        if (!dayPeriods(config, editor.day).includes(original)) { toast.error("This period has changed. Reopen it to remove the latest version."); setEditor(null); return }
        changeWithUndo(withDay(config, editor.day, dayPeriods(config, editor.day).filter((period) => period !== original)), config, "Period removed")
        setEditor(null)
      } : undefined} /> : null}
    </WorkspacePage>
  )
}

function ExportTimetableDialog({ config, today, onClose }: { config: TimetableConfig; today: Date; onClose: () => void }) {
  const [from, setFrom] = useState(() => localDate(today))
  const [through, setThrough] = useState(() => localDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 27)))
  const [saving, setSaving] = useState(false)
  const validDates = parseLocalDate(from) && parseLocalDate(through) && from <= through
  const preview = useMemo(() => buildClassTimetableCalendar(config, from, through), [config, from, through])

  async function save() {
    if (!preview?.count || saving) return
    setSaving(true)
    if (await downloadExamFile(new Blob([preview.calendar], { type: "text/calendar;charset=utf-8" }), "focal-class-timetable.ics")) {
      toast.success(`Exported ${classCount(preview.count)}`)
      onClose()
    } else {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Export class timetable</DialogTitle>
          <DialogDescription>Download an .ics file to import into your phone calendar. Breaks and school holidays are skipped.</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); void save() }}>
          <FieldGroup className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field><FieldLabel htmlFor="tt-export-from">From</FieldLabel><Input id="tt-export-from" type="date" required value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field><FieldLabel htmlFor="tt-export-through">Through</FieldLabel><Input id="tt-export-through" type="date" required min={from} value={through} onChange={(e) => setThrough(e.target.value)} /></Field>
          </FieldGroup>
          <p role="status" className="text-sm text-muted-foreground">
            {!validDates ? "Choose a valid start and end date." : !preview ? "Choose a range of up to 365 days." : preview.count ? `${classCount(preview.count)} to export` : "No classes in this range."}
          </p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!preview?.count || saving}><Download />{saving ? "Exporting…" : "Download .ics"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/**
 * The cycle as the calendar draws a month: a header row of selectable days, the grid, and a
 * legend in the footer. A phone keeps the header row as its day picker and leaves the hours
 * to the day card, where there is room for words.
 */
function CycleBoard({ config, periodTint, cycleLength, days, selected, today, now, upcoming, onSelect, onEdit }: {
  periodTint: (period: TimetablePeriod) => { className: string; style?: CSSProperties }
  config: TimetableConfig; cycleLength: number; days: number[]; selected: number; today: number | null; now: number; upcoming: Map<number, string>; onSelect: (day: number) => void; onEdit: (day: number, period: TimetablePeriod) => void
}) {
  // ponytail: overlap checks are O(n²) on small school-day lists; use a sweep line if this becomes an event feed.
  const columns = days.map((day) => {
    const periods = dayPeriods(config, day)
    const lanes = Math.max(1, ...periods.map((period) => periods.filter((other) => minutes(other.startTime) <= minutes(period.startTime) && minutes(other.endTime) > minutes(period.startTime)).length))
    return { day, periods, lanes }
  })
  const validPeriods = columns.flatMap((column) => column.periods).filter((period) => !getTimetablePeriodError(period))
  const start = validPeriods.length ? Math.floor(Math.min(...validPeriods.map((period) => minutes(period.startTime))) / 60) * 60 : 8 * 60
  const end = validPeriods.length ? Math.ceil(Math.max(...validPeriods.map((period) => minutes(period.endTime))) / 60) * 60 : 15 * 60
  const height = Math.max(end - start, 240)
  const hours = Array.from({ length: Math.ceil(height / 60) }, (_, i) => start + i * 60)
  const legend = new Map<string, { count: number; period: TimetablePeriod }>()
  for (const period of config.entries.flatMap((entry) => entry.periods)) {
    if (isBreak(period) || !period.subject) continue
    const name = periodSubjectName(period)
    legend.set(name, { count: (legend.get(name)?.count ?? 0) + 1, period })
  }
  // A narrow pane scrolls the grid sideways: open on today, once, without fighting later scrolling.
  const grid = useRef<HTMLDivElement>(null)
  useEffect(() => { grid.current?.querySelector("[data-today]")?.scrollIntoView({ inline: "center", block: "nearest" }) }, [])

  const blockCount = Math.ceil(cycleLength / 5)
  const currentBlock = Math.floor((selected - 1) / 5)

  return (
    <section aria-label="School cycle" className="min-w-0 overflow-hidden rounded-lg border border-border bg-card">
      {cycleLength > 5 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/20 px-2 py-1.5">
          {blockCount <= 4 ? (
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Cycle weeks">
              {Array.from({ length: blockCount }, (_, index) => {
                const from = index * 5 + 1
                const to = Math.min(cycleLength, from + 4)
                const active = index === currentBlock
                const hasToday = today !== null && today >= from && today <= to
                return (
                  <Button
                    key={from}
                    type="button"
                    size="sm"
                    variant={active ? "secondary" : "ghost"}
                    aria-pressed={active}
                    onClick={() => onSelect(from)}
                    className={cn("h-7 px-2.5 text-xs tabular-nums", active && "font-medium")}
                  >
                    {from === to ? `Day ${from}` : `Days ${from}–${to}`}
                    {hasToday ? <span aria-hidden className="size-1.5 rounded-full bg-primary" /> : null}
                  </Button>
                )
              })}
            </div>
          ) : (
            <div className="flex items-center gap-1">
              <Button aria-label="Previous cycle days" disabled={currentBlock === 0} onClick={() => onSelect((currentBlock - 1) * 5 + 1)} size="icon-sm" variant="ghost"><ChevronLeft /></Button>
              <span className="px-1 text-xs font-medium text-muted-foreground tabular-nums">Days {days[0]}–{days.at(-1)} of {cycleLength}</span>
              <Button aria-label="Next cycle days" disabled={(currentBlock + 1) * 5 >= cycleLength} onClick={() => onSelect((currentBlock + 1) * 5 + 1)} size="icon-sm" variant="ghost"><ChevronRight /></Button>
            </div>
          )}
          <span className="hidden text-[0.6875rem] text-muted-foreground tabular-nums sm:inline">{cycleLength}-day cycle</span>
        </div>
      ) : null}
      <div ref={grid} className="overflow-x-auto overscroll-x-contain">
        <div className="grid grid-cols-[repeat(var(--tt-days),minmax(0,1fr))] md:min-w-[36rem] md:grid-cols-[3.5rem_repeat(var(--tt-days),minmax(0,1fr))]" style={{ "--tt-days": days.length } as CSSProperties}>
          <div className="hidden border-b border-border bg-muted/40 md:block" />
          {columns.map(({ day, periods }) => {
            const dayClasses = periods.filter((period) => !isBreak(period)).length
            return (
              <Button
                variant="ghost"
                aria-current={today === day ? "date" : undefined}
                aria-label={`Day ${day}, ${classCount(dayClasses)}${upcoming.has(day) ? `, ${upcoming.get(day)}` : ""}`}
                aria-pressed={selected === day}
                data-today={today === day ? "" : undefined}
                data-tt-day={day}
                key={day}
                onClick={() => onSelect(day)}
                onKeyDown={(event) => {
                  const offset = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
                  const next = day + (offset ?? 0)
                  if (!offset || next < 1 || next > cycleLength) return
                  event.preventDefault()
                  onSelect(next)
                  requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(`[data-tt-day="${next}"]`)?.focus())
                }}
                className={cn(
                  "relative h-auto min-w-0 flex-col items-stretch justify-start gap-0.5 rounded-none border-0 border-b border-l border-border bg-muted/40 px-1 py-2 text-left font-normal transition-[background-color,box-shadow] duration-300 ease-[var(--ease-spring)] hover:bg-accent/50 focus-visible:z-10 focus-visible:ring-inset max-md:first:border-l-0 md:px-2",
                  selected === day && "z-10 bg-primary/[0.06] ring-2 ring-primary ring-inset hover:bg-primary/[0.09]",
                )}
              >
                <span className="flex items-center gap-1 text-[0.6875rem] font-medium text-muted-foreground max-md:flex-col max-md:justify-center">
                  Day
                  <span className={cn("grid size-5 shrink-0 place-items-center rounded-full text-xs text-foreground tabular-nums md:size-6", today === day && "bg-primary text-primary-foreground")}>{day}</span>
                </span>
                <span className="truncate text-[0.6875rem] text-muted-foreground tabular-nums max-md:sr-only">{upcoming.get(day) ?? "Not coming up"}</span>
                <span className="hidden truncate text-[0.6875rem] text-muted-foreground/80 tabular-nums lg:block">{dayClasses ? classCount(dayClasses) : "No classes"}</span>
              </Button>
            )
          })}
          <div aria-hidden="true" className="relative hidden md:block" style={{ height: height * 1.35 }}>
            {hours.slice(1).map((hour) => <span className="absolute right-2 -translate-y-1/2 text-[0.6875rem] whitespace-nowrap text-muted-foreground tabular-nums" key={hour} style={{ top: (hour - start) * 1.35 }}>{hourLabel(hour)}</span>)}
          </div>
          {columns.map(({ day, periods, lanes }) => <div className={cn("relative hidden grid-flow-col-dense gap-x-1 border-l border-border px-1 md:grid", selected === day && "bg-primary/[0.04]")} key={day} style={{ height: height * 1.35, gridTemplateColumns: `repeat(${lanes}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${height}, 1.35px)`, backgroundImage: "repeating-linear-gradient(to bottom, transparent 0px, transparent 80px, var(--border) 80px, var(--border) 81px)" }}>
            {periods.filter((period) => !getTimetablePeriodError(period)).map((period, index) => {
              const length = minutes(period.endTime) - minutes(period.startTime)
              const tint = periodTint(period)
              return <Button variant="ghost" aria-label={`Day ${day}: ${periodSubjectName(period) || period.period}, ${timeLabel(period.startTime)} to ${timeLabel(period.endTime)}. Edit period.`} className={cn("z-10 h-auto min-w-0 flex-col items-stretch overflow-hidden rounded-xs border-0 px-2 text-left font-normal whitespace-normal hover:brightness-[0.97] dark:hover:brightness-115", tint.className, length < 20 ? "my-px" : "my-0.5", length < 35 ? "justify-center py-0" : "justify-start py-1")} key={index} onClick={() => onEdit(day, period)} style={{ gridRow: `${minutes(period.startTime) - start + 1} / span ${length}`, gridColumn: periods.some((other) => other !== period && minutes(other.startTime) < minutes(period.endTime) && minutes(other.endTime) > minutes(period.startTime)) ? undefined : "1 / -1", ...tint.style }} title={`${periodSubjectName(period) || period.period} · ${period.period} · ${timeLabel(period.startTime)}–${timeLabel(period.endTime)}${period.location ? ` · ${period.location}` : ""}`} type="button">
                <span className={`block font-medium ${length < 20 ? "truncate text-[0.6875rem] leading-none" : "truncate text-xs leading-tight"}`}>{periodSubjectName(period) || period.period}</span>
                {length >= 35 ? <span className="mt-0.5 block truncate text-[0.6875rem] tabular-nums opacity-80">{timeLabel(period.startTime)}{period.location ? ` · ${period.location}` : ""}</span> : null}
              </Button>
            })}
            {today === day && now > start && now < start + height ? <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 z-20 h-0.5 bg-destructive" style={{ top: (now - start) * 1.35 - 1 }}><span className="absolute -top-[5px] -left-1.5 size-3 rounded-full bg-destructive" /></div> : null}
          </div>)}
        </div>
      </div>
      {legend.size ? (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border bg-muted/30 px-2 py-1.5 text-xs text-muted-foreground max-md:border-t-0" role="list">
          {[...legend].map(([name, { count, period }]) => (
            <li className="flex items-center gap-1.5" key={name}>
              <span aria-hidden className={cn("size-1.5 rounded-full", periodTint(period).className)} style={periodTint(period).style} />
              {name}
              <span className="tabular-nums opacity-70">{count}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}

function PeriodDialog({ editor, config, subjects, onClose, onSave, onDelete }: {
  editor: PeriodEditor; config: TimetableConfig | undefined; subjects: string[]; onClose: () => void; onSave: (period: TimetablePeriod, additionalDays: number[]) => void; onDelete?: () => void
}) {
  const [draft, setDraft] = useState(editor.draft)
  const [selectedDays, setSelectedDays] = useState<number[]>([])
  const [error, setError] = useState<string | null>(null)
  const [confirmingClose, setConfirmingClose] = useState(false)
  const otherDays = editor.original ? [] : Array.from({ length: config?.cycleLength ?? 10 }, (_, i) => i + 1).filter((day) => day !== editor.day)
  const additionalDays = otherDays.filter((day) => selectedDays.includes(day))
  const overlaps = config ? [editor.day, ...additionalDays].flatMap((day) => {
    const label = overlapLabel(draft, dayPeriods(config, day), editor.original)
    return label ? [additionalDays.length ? `Day ${day}: ${label}` : label] : []
  }) : []
  const invalidFields = error ? ({ "Add a period name.": ["period"], "Use a valid start and end time.": ["start", "end"], "End time must be after start time.": ["end"] } as Record<string, string[]>)[error] ?? [] : []
  const describe = (field: string) => ({ "aria-invalid": invalidFields.includes(field) || undefined, "aria-describedby": [field !== "period" && overlaps.length > 0 && "tt-overlap", invalidFields.includes(field) && "tt-error"].filter(Boolean).join(" ") || undefined })
  function update(patch: Partial<TimetablePeriod>) { setDraft({ ...draft, ...patch }); setError(null) }
  function requestClose() { if (additionalDays.length || JSON.stringify(draft) !== JSON.stringify(editor.draft)) setConfirmingClose(true); else onClose() }
  return (
    <Dialog open onOpenChange={(open) => { if (!open) requestClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><p className="focal-eyebrow text-primary">Day {editor.day}</p><DialogTitle>{editor.original ? "Edit period" : "Add a period"}</DialogTitle><DialogDescription>Set the time and room for this part of your day.</DialogDescription></DialogHeader>
        <form className="contents" onSubmit={(event) => {
          event.preventDefault()
          const next = { ...draft, period: draft.period.trim(), subject: draft.subject.trim(), location: draft.location?.trim() }
          const invalid = getTimetablePeriodError(next)
          if (invalid) { setError(invalid); return }
          onSave(next, additionalDays)
        }}>
          <FieldGroup>
            <Field><FieldLabel htmlFor="tt-period">Period name</FieldLabel><Input id="tt-period" {...describe("period")} required value={draft.period} onChange={(e) => update({ period: e.target.value })} placeholder="Period 1, recess, or lunch" /></Field>
            <Field><FieldLabel htmlFor="tt-subject">Subject</FieldLabel><Input id="tt-subject" list="tt-subject-options" value={draft.subject} onChange={(e) => update({ subject: e.target.value })} placeholder="Choose or type a subject" /><datalist id="tt-subject-options">{subjects.map((subject) => <option key={subject} value={subject} />)}</datalist><FieldDescription>Leave blank for a break or other school activity.</FieldDescription></Field>
            <div>
              <div className="grid grid-cols-2 gap-4">
                <Field><FieldLabel htmlFor="tt-start">Starts</FieldLabel><Input {...describe("start")} id="tt-start" required type="time" value={draft.startTime} onChange={(e) => update({ startTime: e.target.value })} /></Field>
                <Field><FieldLabel htmlFor="tt-end">Ends</FieldLabel><Input {...describe("end")} id="tt-end" required type="time" value={draft.endTime} onChange={(e) => update({ endTime: e.target.value })} /></Field>
              </div>
              <div id="tt-overlap" role="status" className="text-sm text-destructive">
                {overlaps.length ? <p className="mt-2 flex items-start gap-1.5"><TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />{overlaps.join("; ")}. You can still save this period.</p> : null}
              </div>
            </div>
            <Field><FieldLabel htmlFor="tt-room">Room <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel><Input id="tt-room" value={draft.location ?? ""} onChange={(e) => update({ location: e.target.value })} placeholder="e.g. B12" /></Field>
            {otherDays.length ? (
              <details className="rounded-md border p-3">
                <summary className="cursor-pointer text-sm font-medium">Also add to other cycle days{additionalDays.length ? ` (${additionalDays.length})` : ""}</summary>
                <fieldset className="mt-2 grid max-h-32 grid-cols-3 gap-2 overflow-y-auto p-1">
                  <legend className="sr-only">Additional cycle days</legend>
                  {otherDays.map((day) => <Label className="min-h-8 gap-2" key={day}><Checkbox checked={additionalDays.includes(day)} onCheckedChange={(checked) => setSelectedDays((current) => checked ? [...current, day] : current.filter((label) => label !== day))} />Day {day}</Label>)}
                </fieldset>
              </details>
            ) : null}
            {error ? <FieldError id="tt-error" role="alert">{error}</FieldError> : null}
          </FieldGroup>
          <DialogFooter>{onDelete ? <Button className="sm:mr-auto" onClick={onDelete} type="button" variant="ghost"><Trash2 />Remove</Button> : null}<Button onClick={requestClose} type="button" variant="outline">Cancel</Button><Button type="submit">{editor.original ? "Save changes" : additionalDays.length ? `Add to ${additionalDays.length + 1} days` : "Add period"}</Button></DialogFooter>
        </form>
      </DialogContent>
      <DiscardChangesDialog open={confirmingClose} onKeep={() => setConfirmingClose(false)} onDiscard={onClose} />
    </Dialog>
  )
}

function SettingsDialog({ config, dateKey, onClose, onSave }: { config: TimetableConfig; dateKey: string; onClose: () => void; onSave: (config: TimetableConfig) => void }) {
  const [start, setStart] = useState(config.day1Starts)
  const [length, setLength] = useState(String(config.cycleLength ?? 10))
  const [weekends, setWeekends] = useState(Boolean(config.weekendTimetables))
  const cycle = Number(length)
  const cycleValid = Number.isInteger(cycle) && cycle >= 1 && cycle <= 60
  const valid = Boolean(start) && cycleValid
  const removed = config.entries.filter((entry) => entry.dayLabel > cycle).reduce((sum, entry) => sum + entry.periods.length, 0)
  const [confirmingClose, setConfirmingClose] = useState(false)
  const [year, month, day] = dateKey.split("-").map(Number)
  const anchor = getNextSchoolDay(new Date(year, month - 1, day), config.holidays, weekends)
  const anchorIsToday = anchor ? localDate(anchor) === dateKey : false
  const anchorDayLabel = anchor && valid ? getDayLabelForDate(anchor, start, config.holidays, cycle, weekends) : null
  const dayOptions = cycleValid ? Array.from({ length: cycle }, (_, i) => ({ value: String(i + 1), label: `Day ${i + 1}` })) : []
  function requestClose() { if (start !== config.day1Starts || length !== String(config.cycleLength ?? 10) || weekends !== Boolean(config.weekendTimetables)) setConfirmingClose(true); else onClose() }
  return (
    <Dialog open onOpenChange={(open) => { if (!open) requestClose() }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Timetable cycle</DialogTitle><DialogDescription>Your cycle repeats on school days, and pauses over holidays until school is back.</DialogDescription></DialogHeader>
        <form className="contents" onSubmit={(event) => { event.preventDefault(); if (valid) onSave({ ...config, day1Starts: start, cycleLength: cycle, weekendTimetables: weekends, dayToWeekday: undefined, entries: config.entries.filter((entry) => entry.dayLabel <= cycle) }) }}>
          <FieldGroup>
            {anchor ? (
              <Field>
                <FieldLabel htmlFor="tt-current-day">
                  {anchorIsToday ? "Today is" : `Next school day (${anchor.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" })}) is`}
                </FieldLabel>
                <Select
                  disabled={!cycleValid}
                  items={dayOptions}
                  value={anchorDayLabel ? String(anchorDayLabel) : ""}
                  onValueChange={(value) => {
                    const next = Number(value)
                    if (!Number.isInteger(next) || next < 1) return
                    const computed = getDay1StartsForDate(anchor, next, config.holidays, weekends, cycle, config.day1Starts)
                    if (computed) setStart(computed)
                  }}
                >
                  <SelectTrigger id="tt-current-day" className="w-full">
                    <SelectValue>{anchorDayLabel ? `Day ${anchorDayLabel}` : "Choose a day to align"}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {dayOptions.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
                  </SelectContent>
                </Select>
                <FieldDescription>
                  Updates Day 1 starts to match, skipping {weekends ? "holidays" : "weekends and holidays"}.
                </FieldDescription>
              </Field>
            ) : null}
            <Field><FieldLabel htmlFor="tt-day1">Day 1 starts</FieldLabel><Input id="tt-day1" required type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
            <Field><FieldLabel htmlFor="tt-cycle">Days in the cycle</FieldLabel><Input id="tt-cycle" required max={60} min={1} type="number" inputMode="numeric" value={length} onChange={(e) => setLength(e.target.value)} /><FieldDescription>Choose between 1 and 60 school days.</FieldDescription></Field>
            <Label className="flex items-center gap-3 text-sm"><Checkbox checked={weekends} onCheckedChange={(checked) => setWeekends(checked)} />Include weekends as school days</Label>
            {valid && removed > 0 ? <p className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive" role="alert">Saving a shorter cycle removes {removed} {removed === 1 ? "period" : "periods"} after Day {cycle}.</p> : null}
          </FieldGroup>
          <DialogFooter><Button onClick={requestClose} type="button" variant="outline">Cancel</Button><Button disabled={!valid} type="submit">{removed > 0 && valid ? "Save & remove periods" : "Save cycle"}</Button></DialogFooter>
        </form>
      </DialogContent>
      <DiscardChangesDialog open={confirmingClose} onKeep={() => setConfirmingClose(false)} onDiscard={onClose} />
    </Dialog>
  )
}

function Holidays({ config, onChange, onRemove }: { config: TimetableConfig; onChange: (config: TimetableConfig) => void; onRemove: (config: TimetableConfig) => void }) {
  const [draft, setDraft] = useState<SchoolHoliday>({ name: "", startDate: "", endDate: "" })
  const valid = draft.name.trim() && draft.startDate && draft.endDate >= draft.startDate
  return (
    <Card size="sm" className="data-[size=sm]:[--card-spacing:--spacing(3)]">
      <CardHeader className="gap-1">
        <CardTitle>Holidays</CardTitle>
        <CardDescription className="tabular-nums">{config.holidays.length ? `${config.holidays.length} holiday ${config.holidays.length === 1 ? "range" : "ranges"} · ` : ""}Your cycle pauses on these dates and picks back up when term starts.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {config.holidays.length ? <ul className="min-w-0 divide-y rounded-md border">{config.holidays.map((holiday, index) => <li className="flex items-center gap-2 px-2 py-1.5" key={`${holiday.name}-${index}`}><span aria-hidden className="size-1.5 shrink-0 rounded-full bg-chart-5" /><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{holiday.name}</p><p className="truncate text-xs text-muted-foreground tabular-nums">{holidayDateLabel(holiday.startDate, holiday.endDate)}</p></div><Button aria-label={`Remove ${holiday.name}`} onClick={() => onRemove({ ...config, holidays: config.holidays.filter((_, i) => i !== index) })} size="icon-sm" variant="ghost"><Trash2 /></Button></li>)}</ul> : null}
        <form className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[1.2fr_1fr_1fr_auto]" onSubmit={(event) => { event.preventDefault(); if (!valid) return; onChange({ ...config, holidays: [...config.holidays, { ...draft, name: draft.name.trim() }].toSorted((a, b) => a.startDate.localeCompare(b.startDate)) }); setDraft({ name: "", startDate: "", endDate: "" }); toast("Holiday added") }}>
          <Field><FieldLabel htmlFor="tt-holiday-name">Holiday name</FieldLabel><Input id="tt-holiday-name" required autoComplete="off" placeholder="Term break" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
          <Field><FieldLabel htmlFor="tt-holiday-start">From</FieldLabel><Input id="tt-holiday-start" required type="date" value={draft.startDate} onChange={(e) => setDraft({ ...draft, startDate: e.target.value, endDate: draft.endDate >= e.target.value ? draft.endDate : e.target.value })} /></Field>
          <Field><FieldLabel htmlFor="tt-holiday-end">Until</FieldLabel><Input id="tt-holiday-end" required min={draft.startDate} type="date" value={draft.endDate} onChange={(e) => setDraft({ ...draft, endDate: e.target.value })} /></Field>
          <Button disabled={!valid} type="submit" variant="outline"><Plus />Add holiday</Button>
        </form>
      </CardContent>
    </Card>
  )
}

function ImportDialog({ current, onClose, onImport }: { current: TimetableConfig; onClose: () => void; onImport: (config: TimetableConfig) => void }) {
  const [text, setText] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const copiedTimer = useRef<number | null>(null)
  const [copying, setCopying] = useState(false)
  const alive = useRef(true)
  const [showPrompt, setShowPrompt] = useState(false)
  const [confirmingClose, setConfirmingClose] = useState(false)
  const [reviewed, setReviewed] = useState<{ current: TimetableConfig; replacement: TimetableConfig } | null>(null)
  // Sync can change the timetable while the replacement confirmation is open.
  const pending = reviewed?.current === current ? reviewed.replacement : null
  const stale = reviewed !== null && !pending
  const periodCount = (config: TimetableConfig) => config.entries.reduce((sum, entry) => sum + entry.periods.length, 0)
  const existing = periodCount(current)
  const describe = (plan: TimetableConfig) => plan.entries.flatMap(({ dayLabel, periods }) =>
    periods.map((period) => [`Day ${dayLabel}`, `${period.startTime}–${period.endTime}`, periodSubjectName(period) || period.period, period.location].filter(Boolean).join(" · ")))
  const before = pending ? describe(current) : []
  const after = pending ? describe(pending) : []
  function requestClose() { if (text.trim()) setConfirmingClose(true); else onClose() }
  useEffect(() => { alive.current = true; return () => { alive.current = false; if (copiedTimer.current) window.clearTimeout(copiedTimer.current) } }, [])

  function review() {
    try {
      const next = parseTimetableImport(text, "pasted.json", current)
      if (existing) setReviewed({ current, replacement: next })
      else { setReviewed(null); onImport(next) }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read this timetable.")
    }
  }

  async function copy() {
    setCopying(true)
    setCopied(false)
    if (copiedTimer.current) window.clearTimeout(copiedTimer.current)
    try {
      await navigator.clipboard.writeText(TIMETABLE_SCREENSHOT_PROMPT)
      if (!alive.current) return
      setCopied(true)
      setShowPrompt(false)
      copiedTimer.current = window.setTimeout(() => setCopied(false), 2000)
    } catch {
      if (!alive.current) return
      setShowPrompt(true)
      toast.error("Could not copy. Select the prompt below and copy it manually.")
    } finally {
      if (alive.current) setCopying(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) requestClose() }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Import timetable</DialogTitle><DialogDescription>Paste a timetable shared by a classmate, or use a chatbot to turn a screenshot into timetable data. Importing replaces your current periods; your holidays stay in place.</DialogDescription></DialogHeader>
        <FieldGroup>
          <Field data-invalid={error ? true : undefined}><FieldLabel htmlFor="tt-import">Paste timetable data</FieldLabel><Textarea aria-describedby={error ? "tt-import-error" : undefined} aria-invalid={error ? true : undefined} className="font-mono text-xs" id="tt-import" placeholder="Paste a shared timetable or the chatbot’s reply…" rows={7} value={text} onChange={(e) => { setText(e.target.value); setError(null); setReviewed(null) }} />{error ? <FieldError id="tt-import-error" role="alert">{error}</FieldError> : null}</Field>
          {stale ? <p className="rounded-md border p-3 text-sm" role="alert">Your timetable changed while this was open. Your pasted data is still here; review it again before replacing anything.</p> : null}
          {pending ? <p className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive tabular-nums" role="alert">This replaces your {existing} current {existing === 1 ? "period" : "periods"} with {periodCount(pending)} imported {periodCount(pending) === 1 ? "period" : "periods"} across {pending.entries.length} {pending.entries.length === 1 ? "day" : "days"}. Your holidays stay in place.</p> : null}
          {pending && <div className="grid gap-2 text-sm">
            {Object.entries({ Removed: before.filter((row) => !after.includes(row)), Added: after.filter((row) => !before.includes(row)) }).map(([label, rows]) => (
              <details key={label} open={rows.length > 0 && rows.length <= 4}>
                <summary className="cursor-pointer font-medium">{label} · {rows.length}</summary>
                <ul className="mt-1 max-h-48 divide-y overflow-auto text-xs">{rows.map((row, i) => <li className="py-1" key={i}>{row}</li>)}</ul>
              </details>
            ))}
          </div>}
          <div className="border-t pt-4"><p className="font-medium">Only have a screenshot? <span className="font-normal text-muted-foreground">(optional)</span></p><p className="mt-1 text-xs leading-relaxed text-muted-foreground">Copy our prompt and send it to a chatbot with a screenshot of your timetable, then paste its reply above.</p><Button className="mt-3" disabled={copying} onClick={() => void copy()} size="sm" type="button" variant="outline">{copied ? <ClipboardCheck /> : <ClipboardCopy />}{copying ? "Copying…" : copied ? "Copied" : "Copy prompt"}</Button>{showPrompt ? <Textarea readOnly aria-label="Prompt to copy manually" className="mt-3 max-h-64 overflow-y-auto font-mono text-xs" value={TIMETABLE_SCREENSHOT_PROMPT} /> : null}</div>
        </FieldGroup>
        <DialogFooter><Button onClick={requestClose} type="button" variant="outline">Cancel</Button>{pending
          ? <Button onClick={() => onImport(pending)} type="button" variant="destructive">Replace {existing} {existing === 1 ? "period" : "periods"}</Button>
          : <Button disabled={!text.trim()} onClick={review} type="button">{stale ? "Review again" : "Import timetable"}<ArrowRight /></Button>}</DialogFooter>
      </DialogContent>
      <DiscardChangesDialog open={confirmingClose} onKeep={() => setConfirmingClose(false)} onDiscard={onClose} />
    </Dialog>
  )
}
