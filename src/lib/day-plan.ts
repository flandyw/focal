import { parseISO } from "date-fns"
import { getMistakeSchedule, type ExamAttempt, type Mistake } from "./exam-data.js"
import { sacDay, isCompletedSac, type SacRecord } from "./sac.js"
import { calendarDate, escapeCalendarText, examCalendarEvent, formatExamLabel, getExamEnd, getExamStart, nextCalendarDate, type Timetable, type TimetableEntry } from "./timetable.js"
import type { LearningWorkspace, StudyTask, StudyTaskStatus } from "./learning-workspace.js"
import { localDate } from "./local-date.js"
import { canContinue, isDeleted, isPaused, isPlanned, isRunning, studySessionSubjects, type CanonicalStudySession } from "./sync/sessionContract.js"
import { subjectNameFor } from "./class-timetable.js"
import { VCE_SUBJECTS, type CalendarEvent, type TimetableConfig } from "./types.js"
import { mergedStudyMilliseconds } from "./utils.js"

/** The day plan reads the records the app already keeps. It never stores a
 *  second copy, so a task edited anywhere is edited on the calendar too. */
export type DayPlanSource = {
  sacRecords: SacRecord[]
  attempts: ExamAttempt[]
  mistakes: Mistake[]
  learning: LearningWorkspace
  trackedExamIds: string[]
  /** Canonical study sessions: the same shared rows the desktop calendar reads. */
  sessions?: CanonicalStudySession[]
  /** Calendar events shared with the desktop app. */
  events?: CalendarEvent[]
}

/** Everything the web app already knows about a single day, in one list. No
 *  second calendar store: the day plan is a view over tasks, SACs, exams and
 *  the revision queue, so nothing can drift between two calendars. */
export type DayItem =
  | { kind: "task"; id: string; title: string; detail: string; subject?: string; minutes: number; status: StudyTaskStatus; covered?: boolean }
  | { kind: "sac"; id: string; title: string; detail: string; minutes: number; startTime: string; completed: boolean }
  | { kind: "exam"; id: string; title: string; detail: string; minutes: number; startTime: string; multiDay?: boolean }
  | { kind: "event"; id: string; title: string; detail: string; minutes: number; startTime: string; completed: boolean; multiDay: boolean }
  | { kind: "session"; id: string; title: string; detail: string; minutes: number; startTime: string; done: boolean; live: boolean; paused?: boolean; continuable?: boolean }
  | { kind: "logged-exam"; id: string; title: string; detail: string; minutes: number; completed: true }
  | { kind: "mistakes"; id: string; title: string; detail: string; minutes: number; count: number }

export type DayPlan = {
  date: string
  items: DayItem[]
  /** Study time still to do and study time banked, counted from every kind of work
   *  on the day -- tasks, shared study sittings, SACs and logged papers. */
  plannedMinutes: number
  completedMinutes: number
  plannedCount: number
  completedCount: number
  totalCount: number
  dueMistakes: number
}

export type CalendarDay = DayPlan & {
  day: number
  inMonth: boolean
  isToday: boolean
  load: number
  /** Total study load on the day: what is still to do plus what was banked. */
  minutes: number
  /** That load as a percentage of the heaviest day in the grid, so a quiet cell still
   *  says how quiet it is instead of reading as an absence. */
  loadBar: number
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const
const DAY_ITEM_ORDER: Record<DayItem["kind"], number> = { task: 0, sac: 1, event: 2, exam: 2, session: 3, "logged-exam": 4, mistakes: 5 }

export function weekdayLabels() {
  return WEEKDAYS
}

function shiftDays(date: Date, amount: number) {
  const next = new Date(date)
  next.setDate(next.getDate() + amount)
  return next
}

/** Monday-first, which is what a VCE week looks like. */
function startOfWeek(date: Date) {
  return shiftDays(date, -((date.getDay() + 6) % 7))
}

const timeOptions = { hour: "numeric", minute: "2-digit" } as const

function timeOf(iso: string | number) {
  const parsed = new Date(iso)
  if (!Number.isFinite(parsed.getTime())) return undefined
  return parsed.toLocaleTimeString("en-AU", timeOptions)
}

function taskItem(task: StudyTask): DayItem {
  return {
    kind: "task",
    id: task.id,
    title: task.title,
    detail: task.detail,
    subject: task.subject,
    minutes: task.durationMinutes,
    status: task.status,
  }
}

function sacItem(record: SacRecord): DayItem {
  return {
    kind: "sac",
    id: record.id,
    title: record.title,
    detail: [record.subject, record.unit, record.sacNumber].filter(Boolean).join(" · "),
    minutes: record.timing ? record.timing.actualSeconds / 60 : record.durationMinutes,
    startTime: record.scheduledAt.length > 10 ? timeOf(record.scheduledAt) ?? "" : "",
    completed: isCompletedSac(record),
  }
}

const EVENT_TYPE_LABEL: Record<string, string> = {
  sac: "SAC", "practice-sac": "Practice SAC", exam: "Exam", assignment: "Assignment", homework: "Homework", event: "Event", other: "Other",
}

function eventTypeLabel(type: string) {
  return EVENT_TYPE_LABEL[type] ?? "Event"
}

/** Local first and last day an event touches; an end at exactly midnight belongs to the day before. */
export function eventDays(event: CalendarEvent): { first: string; last: string } {
  const start = new Date(event.startTime)
  const end = event.endTime ? new Date(event.endTime) : start
  const last = end.getTime() > start.getTime() ? new Date(end.getTime() - 1) : start
  return { first: localDate(start), last: localDate(last) }
}

function eventItem(event: CalendarEvent, date: string, days: { first: string; last: string }): DayItem {
  const start = new Date(event.startTime)
  const end = event.endTime ? new Date(event.endTime) : null
  const minutes = end ? Math.max(0, Math.round((end.getTime() - start.getTime()) / 60_000)) : 0
  const multiDay = days.first !== days.last
  return {
    kind: "event",
    id: event.id,
    title: event.title,
    detail: [eventTypeLabel(event.eventType), subjectNameFor(event.subjectId), event.location].filter(Boolean).join(" · "),
    minutes: multiDay ? 0 : minutes,
    startTime: multiDay && date !== days.first ? "" : timeOf(event.startTime) ?? "",
    completed: Boolean(event.isFinished),
    multiDay,
  }
}

function examItem(entry: TimetableEntry): DayItem {
  const start = getExamStart(entry)
  const elapsed = getExamEnd(entry).getTime() - start.getTime()
  const multiDay = Math.round(elapsed / 86_400_000) > 0
  return {
    kind: "exam",
    id: entry.id,
    title: formatExamLabel(entry),
    detail: multiDay ? "Examination period" : entry.paper ? "Examination" : "Examination period",
    minutes: Math.max(0, Math.round(elapsed / 60_000)),
    startTime: entry.startTime ?? "",
    multiDay,
  }
}

// Mature cards still need spaced reviews. Carry overdue cards into today while
// keeping other calendar days on their scheduled dates.
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** Desktop rows file under VCE subject ids; show the same names the desktop does. */
function subjectLabel(id: string | undefined): string {
  if (!id) return ""
  return VCE_SUBJECTS.find((subject) => subject.id === id)?.name ?? id
}

function sessionSchedule(session: CanonicalStudySession) {
  const legacy = isRecord(session.metadata.legacy_metadata) ? session.metadata.legacy_metadata : session.metadata
  // Rows without segments fall back to their stored schedule, then to start plus an hour.
  const stored = isRecord(legacy.schedule) && Array.isArray(legacy.schedule.blocks)
    ? legacy.schedule.blocks.flatMap((block) => {
      if (!isRecord(block) || typeof block.start !== "string" || typeof block.end !== "string") return []
      return [{ start: block.start, end: block.end }]
    })
    : []
  const start = session.started_at ?? session.created_at
  return stored.length > 0 ? stored : [{ start, end: new Date(Date.parse(start) + 60 * 60 * 1000).toISOString() }]
}

/** Where a session sits on a day's timeline. An open interval runs to `now`. `done` is the
 *  session's completed flag; a block that has not been started or finished is just not done. */
export function sessionBlocks(session: CanonicalStudySession, now = Date.now()): { start: string; end: string; done: boolean; live: boolean }[] {
  if (isDeleted(session)) return []
  if (session.started_at !== null && !session.segments.length) {
    // An incomplete timer payload must never fall back to the original planned schedule.
    const start = session.segment_started_at
    return isRunning(session) && start ? [{ start, end: new Date(Math.max(now, Date.parse(start))).toISOString(), done: false, live: true }] : []
  }
  const blocks = session.segments.map((segment) => ({
    start: segment.started_at,
    end: segment.ended_at ?? new Date(Math.max(now, Date.parse(segment.started_at))).toISOString(),
    done: session.completed,
    live: segment.ended_at === null,
  }))
  return blocks.length > 0 ? blocks : sessionSchedule(session).map((block) => ({ ...block, done: session.completed, live: false }))
}

/** Count only the blocks touching this local day, including work in an unfinished timer.
 *  Keep fractional minutes until the day's total is rounded, so short blocks add up. */
export function sessionItem(session: CanonicalStudySession, date: string, now = Date.now()): { item: DayItem; date: string } | null {
  const item = projectSession(session, timedBlocks(session, now), dayBounds(date), now)
  return item ? { date, item } : null
}

function dayBounds(date: string) {
  const start = new Date(`${date}T00:00:00`)
  const first = start.getTime()
  return { first, last: start.setDate(start.getDate() + 1) }
}

function timedBlocks(session: CanonicalStudySession, now: number) {
  return sessionBlocks(session, now).map((block) => ({
    start: Date.parse(block.start), end: Date.parse(block.end), live: block.live,
  }))
}

/** Closed blocks never move between ticks. Keep open timers in the candidate list across midnight. */
export function sessionsOnDay(sessions: CanonicalStudySession[], date: string) {
  const { first, last } = dayBounds(date)
  return sessions.filter((session) => isRunning(session) ||
    timedBlocks(session, first).some((block) => block.live || block.start < last && block.end > first))
}

function projectSession(session: CanonicalStudySession, intervals: ReturnType<typeof timedBlocks>, { first, last }: ReturnType<typeof dayBounds>, now: number, clock?: Intl.DateTimeFormat): DayItem | null {
  let blocks: { start: number; end: number }[] | undefined
  for (const block of intervals) {
    const start = Math.max(first, block.start)
    const end = Math.min(last, block.end)
    if (end > start || block.live && end === start && start < last) {
      blocks ??= []
      blocks.push({ start, end })
    }
  }
  if (!blocks) return null
  const subjectIds = studySessionSubjects(session)
  return {
    kind: "session",
    id: session.id,
    title: session.title,
    detail: subjectIds.map(subjectLabel).filter(Boolean).join(" · ") || subjectLabel(session.subject_id ?? undefined),
    minutes: mergedStudyMilliseconds(blocks) / 60000,
    startTime: clock?.format(blocks[0].start) ?? timeOf(blocks[0].start) ?? "",
    done: session.completed || session.started_at !== null,
    live: !session.completed && (isRunning(session) || isPaused(session)),
    paused: isPaused(session),
    continuable: continuableToday(session, now),
  }
}

/** Study finished today can be continued: the same session picks up again, its time kept.
 *  Older study is left as it is, apart from two hours' grace so midnight doesn't cut off a late session. */
export function continuableToday(session: CanonicalStudySession, now = Date.now()) {
  if (!canContinue(session)) return false
  const finished = new Date(session.completed_at!)
  return localDate(finished) === localDate(new Date(now)) || now - finished.getTime() < 2 * 3_600_000
}

/** What a day owes and what it banked, in study minutes. Exam entries and the review
 *  aggregate are markers rather than study, so they never move the totals, and neither
 *  does a skipped task or one already counted through the sitting that covered it. */
function workOf(item: DayItem): { minutes: number; done: boolean } | null {
  if (item.kind === "task") {
    if (item.status === "skipped" || item.covered === true) return null
    return { minutes: item.minutes, done: item.status === "completed" }
  }
  if (item.kind === "sac") return { minutes: item.minutes, done: item.completed }
  if (item.kind === "session") return { minutes: item.minutes, done: item.done }
  if (item.kind === "logged-exam") return { minutes: item.minutes, done: true }
  return null
}

/** What the day has banked. A task covered by a sitting reads as done even though the
 *  minutes are carried by that sitting. */
export function isDayItemDone(item: DayItem) {
  if (item.kind === "task") return item.status === "completed" || item.covered === true
  if (item.kind === "event") return item.completed
  return workOf(item)?.done ?? false
}

export function buildDayPlan(date: string, data: DayPlanSource, timetable: Timetable | null, now = Date.now()): DayPlan {
  return buildDayPlans([date], data, timetable, now)[0]
}

/** Bucket records once for the requested local dates. A review can appear on both
 *  its original date and today, and a sitting can span several local days. */
export function buildDayPlans(dates: string[], data: DayPlanSource, timetable: Timetable | null, now = Date.now()): DayPlan[] {
  const days = dates.map((date) => ({ date, items: [] as DayItem[], dueMistakes: 0, ...dayBounds(date) }))
  const byDate = new Map(days.map((day) => [day.date, day]))
  for (const task of data.learning.tasks) {
    if (!task.archivedAt) byDate.get(task.plannedFor)?.items.push(taskItem(task))
  }
  for (const record of data.sacRecords) {
    byDate.get(sacDay(record.scheduledAt))?.items.push(sacItem(record))
  }
  for (const event of data.events ?? []) {
    if (event.deleted_at) continue
    const span = eventDays(event)
    for (const day of days) {
      if (day.date >= span.first && day.date <= span.last) day.items.push(eventItem(event, day.date, span))
    }
  }
  const first = days.reduce((min, day) => Math.min(min, day.first), Infinity)
  const last = days.reduce((max, day) => Math.max(max, day.last), -Infinity)
  const clock = data.sessions?.length ? new Intl.DateTimeFormat("en-AU", timeOptions) : undefined
  for (const session of data.sessions ?? []) {
    const intervals = timedBlocks(session, now)
    if (!intervals.some((block) => block.start < last && (block.end > first || block.live && block.end === first))) continue
    for (const day of days) {
      const item = projectSession(session, intervals, day, now, clock)
      if (item) day.items.push(item)
    }
  }
  for (const attempt of data.attempts) {
    const day = byDate.get(localDate(parseISO(attempt.completedAt)))
    if (!day) continue
    day.items.push({
      kind: "logged-exam",
      id: attempt.id,
      title: attempt.title,
      detail: [attempt.subject, attempt.paper, `${attempt.rawScore}/${attempt.rawMax}`].filter(Boolean).join(" · "),
      minutes: attempt.timing ? (attempt.timing.actualSeconds ?? attempt.timing.actualWritingSeconds + attempt.timing.overtimeSeconds) / 60 : 0,
      completed: true,
    })
  }
  const tracked = new Set(data.trackedExamIds)
  for (const entry of timetable?.exams ?? []) {
    if (!tracked.has(entry.id)) continue
    const start = localDate(getExamStart(entry))
    const end = localDate(getExamEnd(entry))
    for (const day of days) {
      if (day.date >= start && day.date <= end) day.items.push(examItem(entry))
    }
  }

  const today = localDate(new Date(now))
  const current = byDate.get(today)
  for (const mistake of data.mistakes) {
    if (mistake.suspended) continue
    const due = localDate(new Date(mistake.dueAt || getMistakeSchedule(mistake).dueAt))
    const day = byDate.get(due)
    if (day) day.dueMistakes++
    if (current && due < today) current.dueMistakes++
  }
  return days.map(({ date, items, dueMistakes }) => finishDay(date, items, dueMistakes))
}

function finishDay(date: string, items: DayItem[], dueMistakes: number): DayPlan {
  if (dueMistakes) {
    items.push({
      kind: "mistakes",
      id: `mistakes:${date}`,
      title: dueMistakes === 1 ? "1 mistake due for review" : `${dueMistakes} mistakes due for review`,
      detail: "From your spaced revision queue",
      minutes: 0,
      count: dueMistakes,
    })
  }

  // A sitting the timer ran from a day-plan task carries that task's title, so it is the
  // same work twice. The sitting wins: the task reads as covered and the minutes are
  // counted once, as the ones actually logged rather than the ones intended.
  const sittings = new Set(items.filter((item) => item.kind === "session" && item.done).map((item) => item.title))
  for (const item of items) {
    if (item.kind === "task" && sittings.has(item.title)) item.covered = true
  }
  const totals = { plannedMinutes: 0, completedMinutes: 0, plannedCount: 0, completedCount: 0 }
  for (const item of items) {
    const work = workOf(item)
    if (!work) continue
    if (work.done) {
      totals.completedMinutes += work.minutes
      totals.completedCount++
    } else {
      totals.plannedMinutes += work.minutes
      totals.plannedCount++
    }
  }

  // Work first, then anything fixed in time, then what is already on record, then the queue.
  items.sort((a, b) => DAY_ITEM_ORDER[a.kind] - DAY_ITEM_ORDER[b.kind] || b.minutes - a.minutes)
  return {
    date,
    items,
    ...totals,
    plannedMinutes: Math.round(totals.plannedMinutes),
    completedMinutes: totals.completedMinutes < 1 ? totals.completedMinutes : Math.round(totals.completedMinutes),
    totalCount: totals.plannedCount + totals.completedCount,
    dueMistakes,
  }
}

/** Six Monday-first weeks covering the month, so the grid never changes height. */
export function buildCalendarMonth(month: Date, data: DayPlanSource, timetable: Timetable | null, now = new Date()): CalendarDay[] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1)
  const cursor = startOfWeek(first)
  const today = localDate(now)
  const dates = Array.from({ length: 42 }, (_, index) => shiftDays(cursor, index))
  const plans = buildDayPlans(dates.map(localDate), data, timetable, now.getTime())
  const grid = dates.map((date, index) => {
    const plan = plans[index]
    const key = plan.date
    return {
      ...plan,
      day: date.getDate(),
      inMonth: date.getMonth() === month.getMonth(),
      load: plan.items.length,
      minutes: plan.plannedMinutes + plan.completedMinutes,
      isToday: key === today,
    }
  })
  const peak = Math.max(0, ...grid.map((day) => day.minutes))
  return grid.map((day) => ({ ...day, loadBar: peak > 0 ? day.minutes / peak * 100 : 0 }))
}

export function shiftMonth(month: Date, amount: number) {
  return new Date(month.getFullYear(), month.getMonth() + amount, 1)
}

/** Incomplete work left behind, offered to the day you are looking at. */
export function overdueTasks(tasks: StudyTask[], before: string): StudyTask[] {
  return tasks
    .filter((task) => !task.archivedAt && task.status === "planned" && task.plannedFor < before)
    .sort((a, b) => a.plannedFor.localeCompare(b.plannedFor) || a.createdAt.localeCompare(b.createdAt))
}

const icsTime = (time: number) => new Date(time).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")

/** Upcoming study plans, assessments, events and school holidays as one .ics file. */
export function buildPlanCalendar(
  data: DayPlanSource & { classTimetable?: Pick<TimetableConfig, "holidays"> | null },
  timetable: Timetable | null,
  now = new Date(),
): { calendar: string; count: number } {
  const today = localDate(now)
  const from = new Date(`${today}T00:00:00`).getTime()
  const stamp = icsTime(now.getTime())
  const events: string[][] = []
  const add = (uid: string, dates: string[], summary: string, description?: string, location?: string) => events.push([
    "BEGIN:VEVENT", `UID:${escapeCalendarText(uid)}@focal.local`, `DTSTAMP:${stamp}`, ...dates,
    `SUMMARY:${escapeCalendarText(summary)}`,
    ...(description ? [`DESCRIPTION:${escapeCalendarText(description)}`] : []),
    ...(location ? [`LOCATION:${escapeCalendarText(location)}`] : []),
    "END:VEVENT",
  ])
  // Past or unreadable dates are left out rather than written as broken entries.
  const allDay = (start: string, end = start) => start <= end && [start, end].every((date) => Number.isFinite(Date.parse(`${date}T00:00:00Z`)))
    ? [`DTSTART;VALUE=DATE:${calendarDate(start)}`, `DTEND;VALUE=DATE:${nextCalendarDate(end)}`] : null
  // An instant (no end) carries DTSTART alone; iCalendar requires DTEND to be after DTSTART.
  const timed = (start: number, end: number) => Number.isFinite(start) && Number.isFinite(end) && end >= from
    ? [`DTSTART:${icsTime(start)}`, ...(end > start ? [`DTEND:${icsTime(end)}`] : [])] : null

  for (const task of data.learning.tasks) {
    const dates = allDay(task.plannedFor)
    if (task.archivedAt || task.status !== "planned" || task.plannedFor < today || !dates) continue
    add(`task-${task.id}`, dates, task.title, [task.subject, `${task.durationMinutes} min`, task.detail].filter(Boolean).join(" · "))
  }
  for (const record of data.sacRecords) {
    if (isCompletedSac(record)) continue
    const start = Date.parse(record.scheduledAt)
    const dates = record.scheduledAt.length > 10 ? timed(start, start + record.durationMinutes * 60_000)
      : record.scheduledAt >= today ? allDay(record.scheduledAt) : null
    if (dates) add(`sac-${record.id}`, dates, `SAC: ${record.title}`, [sacItem(record).detail, `${record.durationMinutes} min`].join(" · "))
  }
  for (const event of data.events ?? []) {
    if (event.deleted_at || event.isFinished) continue
    const start = Date.parse(event.startTime)
    const dates = timed(start, event.endTime ? Date.parse(event.endTime) : start)
    if (dates) add(`event-${event.id}`, dates, event.title,
      [[eventTypeLabel(event.eventType), subjectNameFor(event.subjectId)].filter(Boolean).join(" · "), event.description].filter(Boolean).join("\n"), event.location)
  }
  for (const { name, startDate, endDate } of data.classTimetable?.holidays ?? []) {
    if (endDate < today) continue
    const dates = allDay(startDate, endDate)
    if (dates) add(`holiday-${startDate}-${endDate}-${name}`, dates, name)
  }
  for (const session of data.sessions ?? []) {
    if (!isPlanned(session)) continue
    const subjects = studySessionSubjects(session).map(subjectLabel).filter(Boolean).join(" · ") || subjectLabel(session.subject_id ?? undefined)
    sessionBlocks(session, now.getTime()).forEach((block, index) => {
      const dates = timed(Date.parse(block.start), Date.parse(block.end))
      if (dates) add(`session-${session.id}-${index}`, dates, session.title, subjects ? `Study · ${subjects}` : "Study")
    })
  }
  const tracked = new Set(data.trackedExamIds)
  for (const entry of timetable?.exams ?? []) {
    if (tracked.has(entry.id) && getExamEnd(entry).getTime() >= from) events.push(examCalendarEvent(entry, timetable?.sourceUrl ?? "", stamp))
  }
  return {
    calendar: ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Focal//Study Plan//EN", "CALSCALE:GREGORIAN", "X-WR-CALNAME:Focal", ...events.flat(), "END:VCALENDAR", ""].join("\r\n"),
    count: events.length,
  }
}

/* ------------------------------------------------------------------ */
/* task edits                                                          */
/* ------------------------------------------------------------------ */

function withTasks(workspace: LearningWorkspace, tasks: StudyTask[], now: Date): LearningWorkspace {
  return { ...workspace, tasks, updatedAt: now.toISOString() }
}

export function setTaskStatus(workspace: LearningWorkspace, id: string, status: StudyTaskStatus, now = new Date()): LearningWorkspace {
  const timestamp = now.toISOString()
  return withTasks(workspace, workspace.tasks.map((task) => task.id === id ? { ...task, status, previousDate: undefined, updatedAt: timestamp } : task), now)
}

export const TASK_COLUMNS = ["todo", "doing", "done"] as const
export type TaskColumn = (typeof TASK_COLUMNS)[number]

const taskColumn = (task: StudyTask): TaskColumn | null =>
  task.status === "planned" ? task.inProgress ? "doing" : "todo" : task.status === "completed" ? "done" : null

/** Homework and assignments are work to finish, so the calendar event itself is the card. */
export const isWorkEvent = (event: CalendarEvent) => event.eventType === "homework" || event.eventType === "assignment"
/** How long an unfinished one stays after its deadline, so old imports never flood the board. */
const EVENT_OVERDUE_DAYS = 7

export type BoardCard = { kind: "task" | "event"; id: string; title: string; subject?: string; detail: string; minutes: number; date: string }

/** The Today board: every unfinished task, homework and assignment, soonest first, and what was finished today. */
export function buildTaskBoard(data: Pick<DayPlanSource, "learning" | "events">, today: string): Record<TaskColumn, BoardCard[]> {
  const board: Record<TaskColumn, BoardCard[]> = { todo: [], doing: [], done: [] }
  for (const task of data.learning.tasks.toSorted((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const column = taskColumn(task)
    if (!column || task.archivedAt || column === "done" && task.plannedFor !== today) continue
    board[column].push({ kind: "task", id: task.id, title: task.title, subject: task.subject, detail: task.detail, minutes: task.durationMinutes, date: task.plannedFor })
  }
  const from = localDate(shiftDays(new Date(`${today}T12:00:00`), -EVENT_OVERDUE_DAYS))
  for (const event of data.events ?? []) {
    if (event.deleted_at || !isWorkEvent(event)) continue
    const date = eventDays(event).last
    const column = eventColumn(event)
    if (column === "done" ? !event.finishedAt || localDate(new Date(event.finishedAt)) !== today : column === "todo" && date < from) continue
    board[column].push({ kind: "event", id: event.id, title: event.title, subject: subjectNameFor(event.subjectId) || undefined, detail: eventTypeLabel(event.eventType), minutes: 0, date })
  }
  for (const column of TASK_COLUMNS) board[column].sort((a, b) => a.date.localeCompare(b.date))
  return board
}

const eventColumn = (event: CalendarEvent): TaskColumn => event.isFinished ? "done" : event.inProgress ? "doing" : "todo"

/** Moves a homework or assignment event. Its date is a deadline, so it never changes. */
export function setEventColumn(events: CalendarEvent[], id: string, column: TaskColumn, now = new Date()): CalendarEvent[] {
  const timestamp = now.toISOString()
  return events.map((event) => event.id === id && eventColumn(event) !== column ? {
    ...event,
    isFinished: column === "done",
    finishedAt: column === "done" ? timestamp : undefined,
    inProgress: column === "doing",
    updated_at: timestamp,
  } : event)
}

/** Finishing a task on another day brings it to today, so its minutes count for the day the work was done. */
export function setTaskColumn(workspace: LearningWorkspace, id: string, column: TaskColumn, now = new Date()): LearningWorkspace {
  const task = workspace.tasks.find((item) => item.id === id)
  if (!task || taskColumn(task) === column) return workspace
  const today = localDate(now)
  return withTasks(workspace, workspace.tasks.map((item) => item.id === id ? {
    ...item,
    status: column === "done" ? "completed" : "planned",
    inProgress: column === "doing",
    plannedFor: column === "done" ? today : item.previousDate ?? item.plannedFor,
    previousDate: column === "done" && item.plannedFor !== today ? item.plannedFor : undefined,
    updatedAt: now.toISOString(),
  } : item), now)
}

export function moveTask(workspace: LearningWorkspace, id: string, plannedFor: string, now = new Date()): LearningWorkspace {
  // A cleared date input must never blank a task's day.
  if (!plannedFor) return workspace
  const timestamp = now.toISOString()
  return withTasks(workspace, workspace.tasks.map((task) => task.id === id
    ? { ...task, plannedFor, previousDate: undefined, status: task.status === "completed" ? "planned" : task.status, updatedAt: timestamp }
    : task), now)
}

export function archiveTask(workspace: LearningWorkspace, id: string, now = new Date()): LearningWorkspace {
  const timestamp = now.toISOString()
  return withTasks(workspace, workspace.tasks.map((task) => task.id === id ? { ...task, archivedAt: timestamp, updatedAt: timestamp } : task), now)
}

export function addTask(workspace: LearningWorkspace, task: { title: string; date: string; minutes: number; subject?: string; detail?: string }, now = new Date()): LearningWorkspace {
  const title = task.title.trim().slice(0, 200)
  const minutes = Math.round(task.minutes)
  // A bad title or duration is ignored rather than stored as a broken task.
  if (!title || !task.date || !Number.isFinite(minutes) || minutes < 5 || minutes > 360) return workspace
  const timestamp = now.toISOString()
  return withTasks(workspace, [...workspace.tasks, {
    id: crypto.randomUUID(),
    kind: "custom",
    title,
    detail: task.detail?.trim().slice(0, 200) || "Personal study task",
    subject: task.subject?.trim() || undefined,
    durationMinutes: minutes,
    plannedFor: task.date,
    status: "planned",
    createdAt: timestamp,
    updatedAt: timestamp,
  }], now)
}
