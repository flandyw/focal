import { memo, useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react"
import { swipe } from "../lib/mobile"
import { motion, useReducedMotion } from "framer-motion"
import { Archive, ArrowDown, ArrowUp, CalendarDays, CalendarPlus, CalendarSearch, LayoutGrid, ClipboardPaste, Check, ChevronLeft, Download, ChevronRight, MoreHorizontal, Pencil, Play, Plus, RotateCcw, SkipForward, Sun, Timer } from "lucide-react"
import { toast } from "sonner"
import { useTickingNow } from "../hooks/use-ticking-now"

import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "./ui/empty"
import { Input } from "./ui/input"
import { Label } from "./ui/label"
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "./ui/popover"
import { Progress } from "./ui/progress"
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group"
import { CalendarChatbotImportDialog } from "./calendar-chatbot-import"
import { StudySessionDialog } from "./study-session-dialog"
import { EventDialog } from "./event-dialog"
import { StudyTimeline } from "./study-timeline"
import { WorkspacePage, WorkspaceSplit } from "./workspace-layout"
import { CALENDAR_MODULES, updateAppearance, useAppearance, type CalendarModule } from "../lib/appearance"
import { MOTION_DURATION, MOTION_EASE } from "../lib/progress-motion"
import {
  archiveTask,
  buildCalendarMonth,
  buildDayPlan,
  isDayItemDone,
  moveTask,
  overdueTasks,
  setEventColumn,
  setTaskStatus,
  isWorkEvent,
  shiftMonth,
  weekdayLabels,
  type CalendarDay,
  type DayItem,
  type DayPlanSource,
} from "../lib/day-plan"
import { classPeriodsOn, getTimetablePeriodError, holidaysOn, periodSubjectName, subjectIdFor } from "../lib/class-timetable"
import type { LearningWorkspace, LearningWorkspaceUpdate } from "../lib/learning-workspace"
import { localDate } from "../lib/local-date"
import type { Timetable } from "../lib/timetable"
import type { QuickDialog } from "../lib/settings-sections"
import { cn, formatStudyMinutes as formatMinutes } from "../lib/utils"
import type { CalendarEvent, SchoolHoliday, TimetableConfig, TimetablePeriod } from "../lib/types"
import type { TextEventDraft } from "../lib/calendarImport"
import { isPaused, isRunning, type StudySessionEdit, type SubjectSwitch, type CanonicalStudySession } from "../lib/sync/sessionContract"
import type { PastStudyLog } from "../lib/pastStudy"

const today = () => localDate(new Date())

function formatDayTitle(date: string) {
  const parsed = new Date(`${date}T00:00:00`)
  if (!Number.isFinite(parsed.getTime())) return date
  const todayValue = today()
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  const yesterday = new Date()
  yesterday.setDate(yesterday.getDate() - 1)
  const year = parsed.getFullYear() === new Date().getFullYear() ? undefined : "numeric"
  const label = parsed.toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long", year })
  if (date === todayValue) return `Today · ${label}`
  if (date === localDate(tomorrow)) return `Tomorrow · ${label}`
  if (date === localDate(yesterday)) return `Yesterday · ${label}`
  return label
}


/** One solid mark per kind: at cell size a pale dot is a smudge, not a legend. */
const KIND_MARK: Record<DayItem["kind"], string> = {
  task: "bg-chart-2",
  event: "bg-chart-5",
  sac: "bg-chart-4",
  exam: "bg-destructive",
  session: "bg-chart-1",
  "logged-exam": "bg-muted-foreground",
  mistakes: "bg-chart-3",
}

const KIND_LABEL: Record<DayItem["kind"], string> = {
  task: "Task",
  event: "Event",
  sac: "SAC",
  exam: "Exam",
  session: "Study session",
  "logged-exam": "Logged exam",
  mistakes: "Review",
}

/** The three open lines a day cell can afford before it starts lying about what is there. */
const CELL_LINES = 3

/** Seven days, plus the week's total when the month has study to total and the pane has room. */
const WEEK_GRID = "grid grid-cols-7"
const WEEK_GRID_TOTALS = "grid grid-cols-7 @xl:grid-cols-[repeat(7,minmax(0,1fr))_4.5rem]"

/** A week can carry two spanning bars before they crowd out the days' own lines. */
const BAR_LANES = 2

/** One run of a multi-day item across a week row. */
type WeekBar = { item: DayItem; start: number; span: number; lane: number; fromBefore: boolean; toAfter: boolean }

const itemKey = (item: DayItem) => `${item.kind}-${item.id}`
const spans = (day: CalendarDay | undefined, key: string) => Boolean(day?.items.some((item) => itemKey(item) === key && !isDayItemDone(item)))

/** Multi-day events and exams are drawn once per week. */
function weekBars(days: CalendarDay[], offset: number): WeekBar[] {
  const week = days.slice(offset, offset + 7)
  const bars: WeekBar[] = []
  week.forEach((day, start) => {
    for (const item of day.items) {
      const key = itemKey(item)
      if (!("multiDay" in item && item.multiDay) || isDayItemDone(item) || spans(week[start - 1], key)) continue
      let span = 1
      while (spans(week[start + span], key)) span++
      const lane = Array.from({ length: BAR_LANES }, (_, lane) => lane)
        .find((lane) => !bars.some((bar) => bar.lane === lane && bar.start < start + span && start < bar.start + bar.span))
      // A third overlapping run stays in its cells as ordinary lines.
      if (lane === undefined) continue
      bars.push({ item, start, span, lane, fromBefore: spans(days[offset + start - 1], key), toAfter: spans(days[offset + start + span], key) })
    }
  })
  return bars
}

const WEEK_RANGE = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", year: "numeric" })

function calendarDate(date: string, offset = 0) {
  const [year, month, day] = date.split("-").map(Number)
  return new Date(year, month - 1, day + offset)
}

function shiftDay(date: string, amount: number) {
  return localDate(calendarDate(date, amount))
}

function holidayDates(holiday: SchoolHoliday) {
  return WEEK_RANGE.formatRange(calendarDate(holiday.startDate), calendarDate(holiday.endDate))
}

export function CalendarPage({
  tool, setTool, onExport,
  data,
  onAutoPlan,
  sessions,
  onChange,
  onNavigate,
  onOpenSac,
  onStartFocus,
  timetable,
  subjects,
  initialEventId,
  onInitialEventOpened,
  classTimetable,
  onClassTimetableChange,
  onHolidayChange,
  onEventsChange,
  onOpenTimetable,
  onPlanSessions,
  onLogStudy,
  onRemoveSession,
  onEditSession,
  onMergeSessions,
  onConvertSession,
}: {
  tool: QuickDialog
  setTool: (tool: QuickDialog) => void
  /** Opens this event when the page mounts, e.g. from its card on Today. */
  initialEventId?: string
  onInitialEventOpened: () => void
  onExport: () => void
  data: DayPlanSource & { classTimetable?: TimetableConfig }
  /** The shared study sessions, so the web calendar lists the same sittings the desktop does. */
  sessions: CanonicalStudySession[]
  onChange: (update: LearningWorkspaceUpdate) => void
  onAutoPlan: () => void
  onNavigate: (view: "mistakes") => void
  onOpenSac: (id: string) => void
  onStartFocus: (subject: string | undefined, intent: string, sessionId?: string) => void
  timetable: Timetable | null
  subjects: string[]
  classTimetable?: TimetableConfig
  onClassTimetableChange: (config: TimetableConfig) => void
  onHolidayChange: (holiday: SchoolHoliday | null, previous?: SchoolHoliday | null, event?: CalendarEvent | null) => Promise<boolean>
  onEventsChange: (update: (events: CalendarEvent[]) => CalendarEvent[]) => void
  onOpenTimetable: () => void
  onPlanSessions: (entries: Array<{ title: string; subjectId?: string; subjectSwitches?: SubjectSwitch[]; start: string; end: string; description?: string; topics?: string[]; blocks?: { start: string; end: string }[] }>) => Promise<number>
  onLogStudy: (entry: PastStudyLog) => Promise<void>
  onRemoveSession: (session: CanonicalStudySession) => Promise<void>
  onConvertSession: (session: CanonicalStudySession, events: CalendarEvent[]) => Promise<void>
  onEditSession: (session: CanonicalStudySession, patch: StudySessionEdit) => Promise<void>
  onMergeSessions: (sessions: CanonicalStudySession[]) => Promise<void>
}) {
  const [initialEvent] = useState(() => data.events?.find((event) => event.id === initialEventId))
  const [month, setMonth] = useState(() => initialEvent ? new Date(initialEvent.startTime) : new Date())
  const [selected, setSelected] = useState(() => initialEvent ? localDate(new Date(initialEvent.startTime)) : today())
  useEffect(() => { if (initialEventId) onInitialEventOpened() }, [initialEventId, onInitialEventOpened])
  const [weekView, setWeekView] = useState(() => !import.meta.env.VITE_DESKTOP && matchMedia("(max-width: 639px)").matches)
  const [dateJumpOpen, setDateJumpOpen] = useState(false)
  const arranging = tool === "calendarLayout"
  const newEvent = tool === "event" || tool === "holiday"
  const customLayout = useAppearance().calendarOrder.join() !== CALENDAR_MODULES.join()
  const [editor, setEventDialog] = useState<{ event: CalendarEvent | null; holiday?: SchoolHoliday | null; key: number } | null>(() => initialEvent ? { event: initialEvent, key: 1 } : null)
  const eventDialog = editor ?? (newEvent ? { event: null, holiday: tool === "holiday" ? null : undefined, key: 0 } : null)
  function closeEventDialog() {
    setEventDialog(null)
    if (newEvent) setTool(null)
  }
  const [editingSession, setEditingSession] = useState<CanonicalStudySession | null>(null)
  const now = useTickingNow(30_000)

  const source = useMemo(() => ({ ...data, sessions }), [data, sessions])
  const days = useMemo(() => buildCalendarMonth(month, source, timetable, now), [month, source, timetable, now])
  const plan = useMemo(() => days.find((day) => day.date === selected) ?? buildDayPlan(selected, source, timetable, now.getTime()), [days, selected, source, timetable, now])
  const overdue = useMemo(
    () => (selected >= localDate(now) ? overdueTasks(data.learning.tasks, localDate(now)) : []),
    [data.learning.tasks, selected, now],
  )
  const completion = plan.totalCount ? plan.completedCount / plan.totalCount * 100 : 0
  const open = plan.items.filter((item) => !isDayItemDone(item))
  const banked = plan.items.filter(isDayItemDone)
  // A trailing week wholly in the next month is padding, not part of this month.
  const weeks = useMemo(() => Array.from({ length: 6 }, (_, index) => days.slice(index * 7, index * 7 + 7))
    .filter((week) => week.some((day) => day.inMonth))
    .map((week) => {
      const bars = weekBars(days, days.indexOf(week[0]))
      return {
        days: week,
        minutes: week.reduce((total, day) => total + day.minutes, 0),
        bars,
        barred: new Set(bars.map((bar) => itemKey(bar.item))),
        lanes: Math.max(0, ...bars.map((bar) => bar.lane + 1)),
      }
    }), [days])
  const selectedWeek = weekView ? weeks.find((week) => week.days.some((day) => day.date === selected)) : undefined
  const visibleWeeks = selectedWeek ? [selectedWeek] : weeks
  const firstDate = visibleWeeks[0].days[0].date
  const lastDate = visibleWeeks.at(-1)!.days[6].date
  const holidays = (classTimetable?.holidays ?? []).filter(({ startDate, endDate }) => startDate <= lastDate && endDate >= firstDate)
  const selectedHolidays = holidaysOn(selected, holidays)
  const period = weekView ? "week" : "month"
  const periodLabel = selectedWeek
    ? WEEK_RANGE.formatRange(calendarDate(selectedWeek.days[0].date), calendarDate(selectedWeek.days[6].date))
    : month.toLocaleDateString("en-AU", { month: "long", year: "numeric" })
  const weekPeak = Math.max(1, ...weeks.map((week) => week.minutes))
  // A column of dashes says nothing; the totals appear once there is study to total.
  const weekGrid = weeks.some((week) => week.minutes) ? WEEK_GRID_TOTALS : WEEK_GRID
  const grid = weekView ? WEEK_GRID : weekGrid
  const nowTime = selected === localDate(now) ? now.toTimeString().slice(0, 5) : selected < localDate(now) ? "24:00" : ""
  const visibleDays = selectedWeek?.days ?? days.filter((day) => day.inMonth)
  const summary = {
    minutes: visibleDays.reduce((total, day) => total + day.minutes, 0),
    studyDays: visibleDays.filter((day) => day.minutes > 0).length,
    // A multi-day exam is listed on every day it spans; count it once.
    assessments: new Set(visibleDays.flatMap((day) => day.items).filter((item) => item.kind === "sac" || item.kind === "exam").map(itemKey)).size,
  }

  function commit(update: (current: LearningWorkspace) => LearningWorkspace) {
    onChange((current) => ({ ...update(current), updatedAt: new Date().toISOString() }))
  }

  const selectDay = useCallback((date: string) => {
    setSelected(date)
    const [year, month] = date.split("-").map(Number)
    setMonth(new Date(year, month - 1, 1))
  }, [])

  function navigatePeriod(amount: number) {
    selectDay(weekView ? shiftDay(selected, amount * 7) : localDate(shiftMonth(month, amount)))
  }

  function editSession(id: string) {
    const session = sessions.find((item) => item.id === id)
    if (!session || isRunning(session) || isPaused(session)) return
    setEditingSession(session)
  }

  async function setSessionDone(id: string, completed: boolean) {
    const session = sessions.find((item) => item.id === id)
    if (!session) return
    try {
      await onEditSession(session, { completed })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update that study.")
    }
  }

  function changeStatus(id: string, status: "completed" | "skipped" | "planned") {
    commit((current) => setTaskStatus(current, id, status))
  }

  function move(id: string, date: string) {
    // Typing into a date field reports partial years ("0002") as complete dates.
    if (!date || date < "2000") return
    commit((current) => moveTask(current, id, date))
    selectDay(date)
    toast(`Moved to ${formatDayTitle(date)}`)
  }

  function archive(id: string) {
    commit((current) => archiveTask(current, id))
    toast("Task archived", { duration: 8000, action: { label: "Undo", onClick: () => commit((current) => ({ ...current, tasks: current.tasks.map((task) => task.id === id ? { ...task, archivedAt: undefined, updatedAt: new Date().toISOString() } : task) })) } })
  }

  async function importDrafts(drafts: TextEventDraft[]) {
    const now = new Date().toISOString()
    const toEvent = (draft: TextEventDraft): CalendarEvent => {
      const start = draft.startTimestamp === undefined ? new Date(`${draft.date}T${draft.startTime}:00`) : new Date(draft.startTimestamp)
      const end = draft.endDate ? new Date(`${draft.endDate}T${draft.startTime}:00`) : new Date(start.getTime() + draft.durationMinutes * 60_000)
      const subject = draft.subjectIds[0]
      return {
        id: crypto.randomUUID(), title: draft.title, description: draft.description,
        startTime: start.toISOString(), endTime: end.toISOString(), eventType: draft.eventType,
        subjectId: subject ? subjectIdFor(subject) : undefined, location: draft.location,
        isFinished: false, created_at: now, updated_at: now,
      }
    }
    const sessions = drafts.filter((draft) => draft.kind === "session")
    const events = drafts.filter((draft) => draft.kind === "event").map(toEvent)
    if (sessions.length) {
      const entries = sessions.map((draft) => {
        const event = toEvent(draft)
        return { title: draft.title, subjectId: event.subjectId, start: event.startTime, end: event.endTime!, description: draft.description, topics: draft.topics }
      })
      await onPlanSessions(entries)
    }
    if (events.length) onEventsChange((current) => [...current, ...events])
    if (drafts[0]) selectDay(drafts[0].date)
  }

  function saveEvents(saved: CalendarEvent[], isNew: boolean) {
    onEventsChange((current) => isNew ? [...current, ...saved] : current.map((item) => saved.find((event) => event.id === item.id) ?? item))
    selectDay(localDate(new Date(saved[0].startTime)))
    closeEventDialog()
    toast(isNew ? (saved.length === 1 ? "Event added" : `${saved.length} events added`) : "Event updated")
  }

  function deleteEvent(id: string) {
    const removed = data.events?.find((item) => item.id === id)
    onEventsChange((current) => current.filter((item) => item.id !== id))
    closeEventDialog()
    toast("Event deleted", removed ? { duration: 8000, action: { label: "Undo", onClick: () => onEventsChange((current) => [...current, removed]) } } : undefined)
  }

  function editHoliday(holiday: SchoolHoliday | null) {
    setEventDialog({ event: null, holiday, key: Date.now() })
  }

  async function saveHoliday(holiday: SchoolHoliday | null) {
    if (!eventDialog) return
    const { event, holiday: previous } = eventDialog
    if (!await onHolidayChange(holiday, previous, event)) return
    closeEventDialog()
    if (holiday) {
      if (selected < holiday.startDate || selected > holiday.endDate) selectDay(holiday.startDate)
      toast(previous ? "Holiday updated" : event ? "Event converted to holiday" : "Holiday added")
    } else if (previous) {
      toast("Holiday deleted", { duration: 8000, action: { label: "Undo", onClick: () => { void onHolidayChange(previous) } } })
    }
  }

  // Display current classes, but apply edits to the full timetable so hidden periods survive.
  const classes = useMemo(() => classPeriodsOn(selected, data.classTimetable), [selected, data.classTimetable])

  function editClass(period: TimetablePeriod, patch: { startTime: string; endTime: string }) {
    if (!classTimetable) throw new Error("The class timetable is unavailable.")
    const invalid = getTimetablePeriodError({ ...period, ...patch })
    if (invalid) throw new Error(invalid)
    onClassTimetableChange({ ...classTimetable, entries: classTimetable.entries.map((entry) => ({
      ...entry, periods: entry.periods.map((item) => item === period ? { ...item, ...patch } : item),
    })) })
  }

  const rowActions = {
    onArchive: archive,
    onEventDone: (id: string, done: boolean) => onEventsChange((current) => setEventColumn(current, id, done ? "done" : "todo")),
    isWorkEvent: (id: string) => Boolean(data.events?.some((event) => event.id === id && isWorkEvent(event))),
    onEditEvent: (id: string) => setEventDialog({ event: data.events?.find((item) => item.id === id) ?? null, key: Date.now() }),
    onMove: move,
    onNavigate,
    onOpenSac,
    onStartFocus,
    onEditSession: editSession,
    onSessionDone: setSessionDone,
    onStatus: changeStatus,
  }

  return (
    <WorkspacePage className={cn("gap-5 lg:gap-6", customLayout && "calendar-custom")}>
      <header data-slot="page-header" className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <p className="text-[0.6875rem] font-medium text-muted-foreground compact:hidden">Calendar</p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="focal-page-title" aria-live="polite">{periodLabel}</h1>
            <div className="flex items-center gap-0.5">
              <Button aria-label={`Previous ${period}`} title={`Previous ${period}`} onClick={() => navigatePeriod(-1)} size="icon-sm" variant="ghost"><ChevronLeft /></Button>
              <Button aria-label={`Next ${period}`} title={`Next ${period}`} onClick={() => navigatePeriod(1)} size="icon-sm" variant="ghost"><ChevronRight /></Button>
              <Button className="ml-1" disabled={selected === localDate(now)} onClick={() => selectDay(today())} size="sm" variant="outline" aria-label="Today" title="Back to today"><RotateCcw /><span className="hidden sm:inline">Today</span></Button>
              <Popover open={dateJumpOpen} onOpenChange={setDateJumpOpen}>
                <PopoverTrigger render={<Button size="sm" variant="outline" className="ml-1" />} aria-label="Jump to date" title="Jump to date">
                  <CalendarSearch /><span className="hidden sm:inline">Jump to date</span>
                </PopoverTrigger>
                <PopoverContent align="start">
                  <PopoverTitle>Jump to date</PopoverTitle>
                  <form className="flex items-end gap-2" onSubmit={(event) => {
                    event.preventDefault()
                    const date = new FormData(event.currentTarget).get("date")
                    if (typeof date !== "string" || !date) return
                    selectDay(date)
                    setDateJumpOpen(false)
                  }}>
                    <div className="grid min-w-0 flex-1 gap-1.5">
                      <Label htmlFor="calendar-jump-date">Date</Label>
                      <Input id="calendar-jump-date" name="date" type="date" min="1000-01-01" max="9999-12-31" required defaultValue={selected} />
                    </div>
                    <Button type="submit">Go</Button>
                  </form>
                </PopoverContent>
              </Popover>
            </div>
            <ToggleGroup size="sm" variant="outline" spacing={0} aria-label="Calendar view" className="[&>button[aria-pressed=true]]:bg-primary [&>button[aria-pressed=true]]:text-primary-foreground" value={[period]} onValueChange={([value]) => { if (value) setWeekView(value === "week") }}>
              <ToggleGroupItem value="month">Month</ToggleGroupItem>
              <ToggleGroupItem value="week">Week</ToggleGroupItem>
            </ToggleGroup>
          </div>
          <p className="mt-2 text-sm text-muted-foreground tabular-nums max-sm:sr-only">
            {summary.minutes ? `${formatMinutes(summary.minutes)} of study logged or planned across ${summary.studyDays} day${summary.studyDays === 1 ? "" : "s"}` : `No study in this ${period}`}
            {summary.assessments ? ` · ${summary.assessments} assessment${summary.assessments === 1 ? "" : "s"}` : ""}
          </p>
        </div>
        <div data-tour="page-actions" className="flex flex-wrap gap-2 [&>button]:max-sm:h-11 [&>button:not([aria-label])]:max-sm:flex-1">
          {arranging ? <Button onClick={() => setTool(null)}><Check />Done arranging</Button> :
            <Button variant="outline" aria-label="Arrange calendar layout" title="Arrange calendar layout" className="max-sm:size-11 max-sm:px-0" onClick={() => setTool("calendarLayout")}><LayoutGrid /><span className="max-sm:sr-only">Arrange</span></Button>}
          <Button onClick={onAutoPlan} title="Schedule prep before upcoming assessments and revision for red, amber and re-check items across your study days and free periods" variant="outline" aria-label="Auto-plan"><CalendarPlus />Auto-plan</Button>
          <Button data-tour="event" onClick={() => setEventDialog({ event: null, key: Date.now() })}><Plus />Add event</Button>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button aria-label="More calendar actions" title="More calendar actions" size="icon" variant="outline" className="max-sm:w-11" />}><MoreHorizontal /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onClick={() => editHoliday(null)}><Sun />Add holiday</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setTool("importEvents")} title="Import from a calendar (.ics) file or chatbot reply"><ClipboardPaste />Import events</DropdownMenuItem>
              <DropdownMenuItem onClick={onExport} title="Download upcoming tasks, study, SACs, events, tracked exams and school holidays as an .ics file for your phone or school calendar"><Download />Export as .ics</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <CalendarChatbotImportDialog open={tool === "importEvents"} subjects={subjects} onOpenChange={(open) => setTool(open ? "importEvents" : null)} onImport={importDrafts} />
      </header>

      {eventDialog ? (
        <EventDialog
          key={eventDialog.key}
          open
          event={eventDialog.event}
          holiday={eventDialog.holiday}
          onHolidayChange={saveHoliday}
          defaultDate={selected}
          subjects={subjects}
          classTimetable={data.classTimetable}
          onOpenChange={(open) => { if (!open) closeEventDialog() }}
          onSave={saveEvents}
          onDelete={deleteEvent}
        />
      ) : null}

      {editingSession ? <StudySessionDialog
        key={editingSession.id}
        session={sessions.find((item) => item.id === editingSession.id) ?? editingSession}
        subjects={subjects}
        onClose={() => setEditingSession(null)}
        onContinue={(session) => { setEditingSession(null); onStartFocus(session.subject_id ?? undefined, session.title, session.id) }}
        onEdit={async (session, patch) => {
          await onEditSession(session, patch)
          if (patch.blocks?.length) selectDay(localDate(new Date(patch.blocks[0].start)))
        }}
        onRemove={onRemoveSession}
        onConvert={async (session, events) => {
          await onConvertSession(session, events)
          selectDay(localDate(new Date(events[0].startTime)))
        }}
        onDuplicate={async (patch) => {
          const nested = patch.metadata?.legacy_metadata
          const metadata = nested && typeof nested === "object" ? nested as Record<string, unknown> : patch.metadata
          await onPlanSessions([{ title: patch.title!, subjectId: patch.subject_id ?? undefined,
            subjectSwitches: Array.isArray(patch.metadata?.subjectSwitches) ? patch.metadata.subjectSwitches as SubjectSwitch[] : undefined,
            start: patch.blocks![0].start, end: patch.blocks!.at(-1)!.end, blocks: patch.blocks,
            description: typeof metadata?.description === "string" ? metadata.description : undefined,
            topics: Array.isArray(metadata?.topics) ? metadata.topics.filter((topic): topic is string => typeof topic === "string") : undefined }])
          selectDay(localDate(new Date(patch.blocks![0].start)))
        }}
      /> : null}

      <CalendarModules arranging={arranging} weekView={weekView} modules={{ month: (
        <section aria-label={periodLabel} className="@container min-w-0 overflow-hidden rounded-lg border border-border bg-card">
          {holidays.length ? (
            <div className="flex flex-wrap gap-x-3 border-b bg-chart-4/10 px-1 py-0.5">
              {holidays.map((holiday, index) => (
                <Button key={index} variant="ghost" size="sm" className="h-auto min-h-8 max-w-full flex-wrap justify-start gap-x-2 gap-y-0 px-2 py-1 text-xs"
                  title={`Edit ${holiday.name}`} onClick={() => editHoliday(holiday)}>
                  <Sun aria-hidden className="text-chart-4" />
                  <span className="min-w-0 truncate">{holiday.name}</span>
                  <span className="font-normal text-muted-foreground tabular-nums">{holidayDates(holiday)}</span>
                </Button>
              ))}
            </div>
          ) : null}
          <div className={cn(grid, "border-b border-border bg-muted/40 text-[0.6875rem] font-medium text-muted-foreground ")}>
            {weekdayLabels().map((label) => <div className="py-2 text-center @xl:px-2 @xl:text-left" key={label}>{label}</div>)}
            {grid === WEEK_GRID_TOTALS ? <div className="hidden px-2 py-2 text-right @xl:block">Week</div> : null}
          </div>
          <div key={periodLabel}>
          {visibleWeeks.map((week) => (
            <div className={cn(grid, "relative border-b border-border [--lane:0.375rem] last:border-b-0 @xl:[--lane:1.25rem]")} key={week.days[0].date}>
              {week.days.map((day, index) => (
                <DayCell
                  active={day.date === selected}
                  barred={week.barred}
                  day={day}
                  holiday={holidaysOn(day.date, holidays).map((holiday) => holiday.name).join(", ")}
                  key={day.date}
                  lanes={week.lanes}
                  onSelect={selectDay}
                  weekend={index >= 5}
                  inPeriod={weekView || day.inMonth}
                />
              ))}
              {/* Drawn over the cells, which each leave the lanes clear; the cell's own label still counts these items. */}
              {week.bars.length ? (
                <div aria-hidden className={cn(grid, "pointer-events-none absolute inset-x-0 top-8 z-20 auto-rows-(--lane)")}>
                  {week.bars.map((bar) => (
                    <span
                      className={cn(
                        "mb-0.5 flex min-w-0 items-center gap-1.5 px-1.5 text-[0.6875rem] leading-none",
                        bar.item.kind === "exam" ? "bg-destructive/60 font-medium @xl:bg-destructive/10" : "bg-chart-5/60 @xl:bg-chart-5/12",
                        !bar.fromBefore && "ml-1 rounded-l-xs",
                        !bar.toAfter && "mr-1 rounded-r-xs",
                      )}
                      key={itemKey(bar.item) + bar.start}
                      style={{ gridColumn: `${bar.start + 1} / span ${bar.span}`, gridRow: bar.lane + 1 }}
                    >
                      <span className={cn("hidden size-1.5 shrink-0 rounded-full @xl:block", KIND_MARK[bar.item.kind])} />
                      <span className="hidden min-w-0 truncate @xl:block">{bar.item.title}</span>
                    </span>
                  ))}
                </div>
              ) : null}
              {/* The week's total sits where the eye lands at the end of the row, which is what
                  the separate six-bar chart under the grid used to make you scroll for. */}
              {!weekView ? <div className={cn("hidden flex-col items-end gap-1.5 border-l border-border px-2 py-2.5", grid === WEEK_GRID_TOTALS && "@xl:flex")}>
                <span className={cn("text-xs tabular-nums", week.minutes ? "font-medium" : "text-muted-foreground")}>{week.minutes ? formatMinutes(week.minutes) : "–"}</span>
                {week.minutes ? (
                  <span aria-hidden className="h-1 w-full overflow-hidden rounded-full bg-muted">
                    <span className="block h-full origin-left rounded-full bg-primary/60 transition-transform duration-300 ease-[var(--ease-spring)]" style={{ transform: `scaleX(${week.minutes / weekPeak})` }} />
                  </span>
                ) : null}
              </div> : null}
            </div>
          ))}
          </div>
          <KindLegend />
        </section>
      ), day: (
        <aside className="calendar-day-pane min-w-0" {...swipe(() => selectDay(shiftDay(selected, -1)), () => selectDay(shiftDay(selected, 1)))}>
          <Card size="sm" className="calendar-day-card data-[size=sm]:[--card-spacing:--spacing(4)]">
            <CardHeader className="shrink-0 gap-2 pb-1">
              <div className="flex items-center justify-between gap-2">
                <CardTitle>{formatDayTitle(selected)}</CardTitle>
                <div className="flex shrink-0 items-center gap-0.5">
                  <Button aria-label="Previous day" title="Previous day" onClick={() => selectDay(shiftDay(selected, -1))} size="icon-sm" variant="ghost"><ChevronLeft /></Button>
                  <Button aria-label="Next day" title="Next day" onClick={() => selectDay(shiftDay(selected, 1))} size="icon-sm" variant="ghost"><ChevronRight /></Button>
                </div>
              </div>
              {selectedHolidays.map((holiday, index) => (
                <Button key={index} variant="ghost" className="h-auto min-w-0 justify-start bg-chart-4/10 px-2 py-2 text-left whitespace-normal"
                  aria-label={`Edit holiday ${holiday.name}, ${holidayDates(holiday)}`} onClick={() => editHoliday(holiday)}>
                  <Sun aria-hidden className="text-chart-4" />
                  <span className="min-w-0 flex-1 wrap-anywhere">
                    {holiday.name}
                    <span className="block text-xs font-normal text-muted-foreground tabular-nums">{holidayDates(holiday)}</span>
                  </span>
                  <Pencil aria-hidden className="size-3.5 text-muted-foreground" />
                </Button>
              ))}
              {plan.totalCount ? <CardDescription className="tabular-nums">
                {`${plan.completedCount} of ${plan.totalCount} done`}
                {plan.plannedMinutes ? ` · ${formatMinutes(plan.plannedMinutes)} to go` : ""}
                {plan.completedMinutes ? ` · ${formatMinutes(plan.completedMinutes)} studied` : ""}
              </CardDescription> : null}
              {plan.totalCount ? <Progress aria-label="Day completed" className="h-1" value={completion} /> : null}
            </CardHeader>
            <CardContent className="grid shrink-0 gap-3" key={selected}>
              {classes.length ? (
                <DaySection title="Classes" count={classes.length}>
                  <ul className="min-w-0 divide-y">
                    {classes.map((period, index) => {
                      const live = nowTime >= period.startTime && nowTime < period.endTime
                      return (
                        <li aria-current={live ? "time" : undefined} className={cn("flex items-baseline gap-2.5 px-2 py-1.5 text-sm", live && "bg-primary/[0.06]", nowTime >= period.endTime && "text-muted-foreground")} key={`${period.period}-${index}`} title={period.period}>
                          <span className={cn("shrink-0 text-xs tabular-nums", live ? "font-medium text-primary" : "text-muted-foreground")}>{period.startTime}–{period.endTime}</span>
                          <span className="min-w-0 flex-1 truncate font-medium">{period.subject ? periodSubjectName(period) : period.period}</span>
                          {live ? <Badge className="shrink-0 self-center" variant="outline">Now</Badge> : null}
                          {period.location ? <span className="max-w-[40%] truncate text-xs text-muted-foreground tabular-nums" title={period.location}>{period.location}</span> : null}
                        </li>
                      )
                    })}
                  </ul>
                </DaySection>
              ) : classTimetable?.entries.length || selectedHolidays.length ? null : (
                <p className="text-xs text-muted-foreground">
                  <Button variant="link" className="h-auto p-0 text-inherit underline" onClick={onOpenTimetable}>Set up your class timetable</Button>
                </p>
              )}
              {open.length ? (
                <DaySection title="To do" count={open.length}>
                  <ul className="min-w-0 divide-y">
                    {open.map((item) => <DayItemRow item={item} key={`${item.kind}-${item.id}`} {...rowActions} />)}
                  </ul>
                </DaySection>
              ) : !selectedHolidays.length && !classes.length && !overdue.length ? (
                <Empty className="min-h-28 border">
                  <EmptyHeader>
                    <EmptyMedia variant="icon"><CalendarDays /></EmptyMedia>
                    <EmptyTitle>{banked.length ? "All done" : "Nothing planned"}</EmptyTitle>
                    <EmptyDescription>{banked.length ? "Everything for this day is wrapped up." : "Add an event above, or block out some study on the timeline below."}</EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : null}
              {overdue.length ? (
                <DaySection title="Carried over" count={overdue.length}>
                  <ul className="min-w-0 divide-y">
                    {overdue.map((task) => (
                      <li className="flex items-center gap-2 px-2 py-1.5" key={task.id}>
                        <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", KIND_MARK.task)} />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium">{task.title}</p>
                          <p className="text-xs text-muted-foreground tabular-nums">{formatDayTitle(task.plannedFor)} · {task.durationMinutes} min</p>
                        </div>
                        <Button onClick={() => move(task.id, selected)} size="sm" variant="outline">Move here</Button>
                      </li>
                    ))}
                  </ul>
                </DaySection>
              ) : null}
              {banked.length ? (
                <DaySection muted title="Done" count={banked.length}>
                  <ul className="min-w-0 divide-y">
                    {banked.map((item) => <DayItemRow item={item} key={`${item.kind}-${item.id}`} {...rowActions} />)}
                  </ul>
                </DaySection>
              ) : null}
            </CardContent>
          </Card>
        </aside>
      ), timeline: (
      <StudyTimeline
        key={selected}
        classes={classes}
        date={selected}
        nowMs={now.getTime()}
        events={data.events ?? []}
        onDateChange={selectDay}
        onLog={onLogStudy}
        onPlan={(entry) => onPlanSessions([entry]).then(() => undefined)}
        onRemove={onRemoveSession}
        onEdit={onEditSession}
        onEditEvent={(event, patch) => onEventsChange((current) => current.map((item) => item.id === event.id ? { ...item, ...patch, updated_at: new Date().toISOString() } : item))}
        onEditClass={editClass}
        onOpenEvent={(event) => setEventDialog({ event, key: Date.now() })}
        onOpenClass={onOpenTimetable}
        onMerge={onMergeSessions}
        onOpenSession={(session) => editSession(session.id)}
        onStartFocus={onStartFocus}
        sessions={sessions}
        subjects={subjects}
      />
      ) }} />
    </WorkspacePage>
  )
}

/** Assessments lead a cell: they are the fixed points the rest of the week is planned around. */
const CELL_ORDER: Record<DayItem["kind"], number> = { exam: 0, sac: 0, event: 1, session: 2, task: 2, mistakes: 3, "logged-exam": 4 }

/**
 * A cell lists what is still open and folds what is finished into one count. A past week
 * used to be a column of struck-through titles: every line spent saying "this is over".
 */
const DayCell = memo(function DayCell({ day, holiday, active, weekend, inPeriod, lanes, barred, onSelect }: {
  day: CalendarDay
  holiday: string
  /** Bar lanes this week reserves under the date, and the items drawn in them. */
  lanes: number
  barred: Set<string>
  active: boolean
  weekend: boolean
  inPeriod: boolean
  onSelect: (date: string) => void
}) {
  const open = day.items.filter((item) => !isDayItemDone(item)).sort((a, b) => CELL_ORDER[a.kind] - CELL_ORDER[b.kind])
  const done = day.items.length - open.length
  const lines = open.filter((item) => !barred.has(itemKey(item)))
  const visible = lines.slice(0, Math.max(1, CELL_LINES - lanes))
  const overflow = lines.length - visible.length
  const assessments = day.items.filter((item) => item.kind === "exam" || item.kind === "sac").map((item) => `${KIND_LABEL[item.kind]}: ${item.title}`)
  // Crossing into another month or week remounts the grid and drops focus, so a focused cell hands it on.
  const choose = (date: string, focused: boolean) => {
    onSelect(date)
    if (focused) requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(`[data-calendar-date="${date}"]`)?.focus())
  }
  return (
    <Button
      variant="ghost"
      aria-current={day.isToday ? "date" : undefined}
      title={holiday || undefined}
      aria-label={[formatDayTitle(day.date), holiday && `Holiday: ${holiday}`, ...assessments, `${open.length} open`, done ? `${done} done` : "", day.minutes ? `${formatMinutes(day.minutes)} of study` : ""].filter(Boolean).join(", ")}
      aria-pressed={active}
      data-calendar-date={day.date}
      onKeyDown={(event) => {
        const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key]
        if (!offset) return
        event.preventDefault()
        choose(shiftDay(day.date, offset), true)
      }}
      className={cn(
        "relative h-auto min-h-18 min-w-0 flex-col items-stretch justify-start gap-1 rounded-none border-0 border-l border-border p-1 text-left font-normal whitespace-normal transition-[background-color,box-shadow] duration-300 ease-[var(--ease-spring)] first:border-l-0 hover:bg-accent/50 focus-visible:z-10 focus-visible:ring-inset @xl:min-h-24",
        weekend && "bg-muted/25",
        !inPeriod && "bg-muted/50 text-muted-foreground",
        holiday && "bg-chart-4/10 hover:bg-chart-4/15 dark:hover:bg-chart-4/15",
        active && "z-10 bg-accent ring-1 ring-primary ring-inset",
      )}
      onClick={(event) => choose(day.date, document.activeElement === event.currentTarget)}
    >
      <span className="flex shrink-0 items-center justify-between gap-1 pl-0.5">
        <span className={cn(
          "grid size-6 shrink-0 place-items-center rounded-full text-xs font-medium tabular-nums",
          holiday && "bg-chart-4/20",
          day.isToday && "bg-primary text-primary-foreground",
        )}>{day.day}</span>
        {day.minutes > 0 ? <span className="hidden truncate pr-0.5 text-[0.6875rem] text-muted-foreground tabular-nums @xl:inline">{formatMinutes(day.minutes)}</span> : null}
      </span>

      {/* Narrow cells show markers and the day panel carries the words. */}
      {lanes ? <span aria-hidden className="h-[calc(var(--lane)*var(--lanes))] shrink-0" style={{ "--lanes": lanes } as CSSProperties} /> : null}
      {lines.length ? (
        <span aria-hidden className="flex flex-wrap items-center gap-0.5 px-1 @xl:hidden">
          {visible.map((item) => <span className={cn("size-1.5 rounded-full", KIND_MARK[item.kind])} key={`${item.kind}-${item.id}`} />)}
          {overflow > 0 ? <span className="text-[0.625rem] leading-none text-muted-foreground tabular-nums">+{overflow}</span> : null}
        </span>
      ) : null}

      <span className="hidden min-w-0 flex-col gap-0.5 @xl:flex">
        {visible.map((item) => {
          const fixed = item.kind === "exam" || item.kind === "sac"
          return (
            <span
              className={cn(
                "flex min-w-0 items-center gap-1.5 rounded-xs px-1 py-0.5 text-[0.6875rem] leading-tight",
                fixed ? "bg-destructive/10 font-medium" : item.kind === "event" ? "bg-chart-5/10" : "",
                !inPeriod && "opacity-70",
              )}
              key={`${item.kind}-${item.id}`}
            >
              <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", KIND_MARK[item.kind])} />
              <span className="min-w-0 truncate">{item.title}</span>
            </span>
          )
        })}
        {overflow > 0 || done > 0 ? (
          <span className="flex flex-wrap items-center gap-x-2 px-1 pt-0.5 text-[0.6875rem] leading-tight whitespace-nowrap text-muted-foreground tabular-nums">
            {overflow > 0 ? <span>+{overflow} more</span> : null}
            {done > 0 ? <span className="flex items-center gap-0.5"><Check aria-hidden className="size-3" />{done} done</span> : null}
          </span>
        ) : null}
      </span>
    </Button>
  )
})

/** The grid's marks are its only colour, so they are named once, in the grid's own footer. */
const MODULE_LABEL: Record<CalendarModule, string> = { month: "Month", day: "Day plan", timeline: "Timeline" }

// Modules render in the saved order; an adjacent month and day plan share the resizable split.
function CalendarModules({ modules, arranging, weekView }: { modules: Record<CalendarModule, ReactNode>; arranging: boolean; weekView: boolean }) {
  const { calendarOrder: order, reduceMotion } = useAppearance()
  const systemReduced = useReducedMotion()
  const transition = reduceMotion || systemReduced ? { duration: 0 } : { duration: MOTION_DURATION.medium, ease: MOTION_EASE }
  const move = (id: CalendarModule, by: number) => {
    const next = [...order]
    const from = next.indexOf(id)
    ;[next[from], next[from + by]] = [next[from + by], next[from]]
    updateAppearance({ calendarOrder: next })
  }
  const block = (id: CalendarModule, lead = false) => {
    const index = order.indexOf(id)
    const label = weekView && id === "month" ? "Week" : MODULE_LABEL[id]
    // layoutId lets a module glide between the split panes and the full-width rows; off outside arranging so pane resizes don't animate.
    return (
      <motion.div
        key={id}
        data-module={id}
        data-lead={lead || undefined}
        initial={weekView ? "animate" : undefined}
        layout={arranging ? "position" : false}
        layoutId={arranging ? `calendar-${id}` : undefined}
        transition={transition}
        className={cn("relative min-w-0 rounded-lg", arranging && "outline-2 outline-offset-4 outline-dashed outline-primary/40")}
      >
        {arranging ? (
          <div className="absolute -top-3.5 left-1/2 z-20 flex -translate-x-1/2 items-center gap-0.5 rounded-md border bg-popover py-0.5 pr-0.5 pl-2 text-xs font-medium whitespace-nowrap shadow-sm">
            {label}
            <Button aria-label={`Move ${label} earlier`} disabled={index === 0} onClick={() => move(id, -1)} size="icon-xs" variant="ghost"><ArrowUp /></Button>
            <Button aria-label={`Move ${label} later`} disabled={index === order.length - 1} onClick={() => move(id, 1)} size="icon-xs" variant="ghost"><ArrowDown /></Button>
          </div>
        ) : null}
        {modules[id]}
      </motion.div>
    )
  }
  if (weekView) return order.map((id) => block(id))
  const groups: CalendarModule[][] = []
  for (const id of order) {
    const last = groups.at(-1)
    if (last?.length === 1 && last[0] !== "timeline" && id !== "timeline") last.push(id)
    else groups.push([id])
  }
  return groups.map((group) => group.length === 2
    ? <WorkspaceSplit key="split" id="calendar" primary={block(group[0], true)} secondary={block(group[1])} />
    : block(group[0]))
}

function KindLegend() {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border bg-muted/30 px-2 py-1.5 text-xs text-muted-foreground" role="list">
      {(Object.keys(KIND_MARK) as DayItem["kind"][]).map((kind) => (
        <li className="flex items-center gap-1.5" key={kind}>
          <span aria-hidden className={cn("size-1.5 rounded-full", KIND_MARK[kind])} />
          {KIND_LABEL[kind]}
        </li>
      ))}
    </ul>
  )
}

function DaySection({ title, count, muted, children }: { title: string; count: number; muted?: boolean; children: ReactNode }) {
  if (count === 0) return null
  return (
    <section aria-label={title} className={cn("grid min-w-0 gap-1.5", muted && "opacity-85")}>
      <p className="flex items-baseline gap-2 text-xs font-semibold">
        {title}
        <span className="font-normal text-muted-foreground tabular-nums">{count} {count === 1 ? "item" : "items"}</span>
      </p>
      {children}
    </section>
  )
}

/**
 * One list row, not one card per item. A day with six pieces of work used to spend six
 * borders and six padding boxes saying "these are separate", which is what `divide-y` and a
 * kind mark say in the space of one hairline.
 *
 * Keep start and finish visible; reschedule, archive and skip stay behind "more".
 */
function DayItemRow({
  item,
  onArchive,
  onEditEvent,
  onEventDone,
  isWorkEvent,
  onEditSession,
  onMove,
  onNavigate,
  onOpenSac,
  onSessionDone,
  onStartFocus,
  onStatus,
}: {
  item: DayItem
  onArchive: (id: string) => void
  onEditSession: (id: string) => void
  onEditEvent: (id: string) => void
  onEventDone: (id: string, done: boolean) => void
  isWorkEvent: (id: string) => boolean
  onMove: (id: string, date: string) => void
  onNavigate: (view: "mistakes") => void
  onOpenSac: (id: string) => void
  onSessionDone: (id: string, completed: boolean) => void
  onStartFocus: (subject: string | undefined, intent: string, sessionId?: string) => void
  onStatus: (id: string, status: "completed" | "skipped" | "planned") => void
}) {
  const [more, setMore] = useState(false)
  const [moveTo, setMoveTo] = useState("")
  const done = isDayItemDone(item)
  const isTask = item.kind === "task"
  const isPlannedTask = isTask && item.status === "planned"
  const meta = [
    ...(item.kind === "task" ? [item.subject, item.detail === "Personal study task" ? undefined : item.detail] : [item.detail]),
    item.minutes ? `${Math.round(item.minutes)} min` : undefined,
    "startTime" in item ? item.startTime : undefined,
  ].filter(Boolean).join(" · ")

  return (
    <li className="@container py-2">
      <div className={cn("flex items-center gap-2", isTask && "@max-xs:grid @max-xs:grid-cols-[auto_minmax(0,1fr)] @max-xs:gap-y-1")}>
        <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", KIND_MARK[item.kind])} />
        <div className="min-w-0 flex-1">
          <p className={cn("text-sm font-semibold wrap-anywhere", done && "text-muted-foreground")}>{item.title}</p>
          {meta ? <p className="text-xs text-muted-foreground">{meta}</p> : null}
        </div>
          {item.kind === "session" ? (
            item.live ? <Badge className="shrink-0" variant="outline">{item.paused ? "Paused" : "Studying"}</Badge>
              : done ? <Badge className="shrink-0" variant="secondary">Done</Badge> : null
          ) : item.kind === "task" || item.kind === "mistakes" || item.kind === "event" ? null : (
            <Badge className="shrink-0" variant="outline">{KIND_LABEL[item.kind]}</Badge>
          )}
        <span className={cn("flex shrink-0 items-center gap-0.5", isTask && "@max-xs:col-start-2")}>
          {isTask && (done ? <Badge className="mr-1.5 shrink-0" variant="secondary">Done</Badge>
            : item.status === "skipped" ? <Badge className="mr-1.5 shrink-0" variant="outline">Skipped</Badge> : null)}
          {item.kind === "session" && (!done || item.live) ? <Button onClick={() => onStartFocus(undefined, item.title, item.id)} size="sm" variant="outline"><Timer />{item.live ? "Open timer" : "Start"}</Button> : null}
          {item.kind === "session" && done && !item.live && item.continuable ? <Button onClick={() => onStartFocus(undefined, item.title, item.id)} size="sm" title="Keep going in this session; its time so far is kept" variant="outline"><Play />Continue</Button> : null}
          {item.kind === "session" && !item.live ? <Button onClick={() => onEditSession(item.id)} size="sm" variant="ghost">Edit</Button> : null}
          {isTask ? (
            isPlannedTask ? (
              <>
                <Button onClick={() => onStartFocus(item.subject, item.title)} size="sm" variant="outline"><Timer />Focus</Button>
                <Button aria-label={`Mark ${item.title} done`} onClick={() => onStatus(item.id, "completed")} size="icon-sm" variant="ghost"><Check /></Button>
              </>
            ) : (
              <Button aria-label={`Reopen ${item.title}`} onClick={() => onStatus(item.id, "planned")} size="icon-sm" variant="ghost"><RotateCcw /></Button>
            )
          ) : item.kind === "session" ? (
            item.live ? null : done
              ? <Button aria-label={`Mark ${item.title} not done`} onClick={() => onSessionDone(item.id, false)} size="icon-sm" variant="ghost"><RotateCcw /></Button>
              : <Button aria-label={`Mark ${item.title} done`} onClick={() => onSessionDone(item.id, true)} size="icon-sm" variant="ghost"><Check /></Button>
          ) : item.kind === "mistakes" ? (
            <Button onClick={() => onNavigate("mistakes")} size="sm" variant="ghost">Review</Button>
          ) : item.kind === "sac" ? (
            <Button aria-label={`Open ${item.title}`} onClick={() => onOpenSac(item.id)} size="sm" variant="ghost">Open</Button>
          ) : item.kind === "event" ? (
            <>
              {isWorkEvent(item.id) ? <Button aria-label={`Mark ${item.title} ${done ? "not done" : "done"}`} onClick={() => onEventDone(item.id, !done)} size="icon-sm" variant="ghost">{done ? <RotateCcw /> : <Check />}</Button> : null}
              <Button onClick={() => onEditEvent(item.id)} size="sm" variant="ghost">Edit</Button>
            </>
          ) : null}
          {isTask ? (
            <Button
              aria-expanded={more}
              aria-label={`More actions for ${item.title}`}
              onClick={() => setMore((open) => !open)}
              size="icon-sm"
              variant="ghost"
            >
              <MoreHorizontal />
            </Button>
          ) : null}
        </span>
      </div>
      {more ? (
        <div className="mt-1 flex animate-in flex-wrap items-center gap-1.5 pl-3.5 duration-400 ease-[var(--ease-spring)] fade-in-0 slide-in-from-top-2">
          {isPlannedTask ? (
            <Button aria-label={`Skip ${item.title}`} onClick={() => onStatus(item.id, "skipped")} size="sm" variant="outline"><SkipForward />Skip</Button>
          ) : null}
          <Input
            aria-label={`Move ${item.title} to another day`}
            className="h-7 w-32 px-1.5 text-xs"
            onChange={(event) => setMoveTo(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") onMove(item.id, moveTo) }}
            type="date"
            value={moveTo}
          />
          <Button disabled={moveTo < "2000"} onClick={() => onMove(item.id, moveTo)} size="sm" variant="outline">Move</Button>
          <Button onClick={() => onArchive(item.id)} size="sm" variant="outline"><Archive />Archive</Button>
        </div>
      ) : null}
    </li>
  )
}
