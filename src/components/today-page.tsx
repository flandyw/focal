import { Fragment, useMemo, useState } from "react"
import { ArrangePanels } from "./layout-controls"
import { useMinWidth } from "../hooks/use-mobile"
import { panelKeys, useAppearance } from "../lib/appearance"
import { toast } from "sonner"
import { formatTimer, loadFocusSession } from "../lib/study-timer"
import { useTickingNow } from "../hooks/use-ticking-now"
import { parseISO } from "date-fns"
import { ArrowRight, CalendarDays, Check, ChevronRight, FileText, Flame, Layers, ListChecks, Pencil, Play, Plus, Sun, Target } from "lucide-react"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog"
import { StudyLandscape } from "./study-landscape"
import { subjectColor } from "../lib/studySubjects"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import { NativeSelect } from "./ui/native-select"
import { Label } from "./ui/label"
import { Popover, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from "./ui/popover"
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group"
import { AIOverview } from "./ai-overview"
import { TaskBoard } from "./task-board"
import { Delta, EmptyState, Meter } from "./workspace-layout"
import { addTask, buildDayPlan, buildDayPlans, buildTaskBoard, continuableToday, isDayItemDone, sessionsOnDay, type DayPlanSource } from "../lib/day-plan"
import { isCompletedSac, sacDay } from "../lib/sac"
import { isPaused, isRunning, studySessionActiveMilliseconds, type CanonicalStudySession } from "../lib/sync/sessionContract"
import type { LearningWorkspace, LearningWorkspaceUpdate } from "../lib/learning-workspace"
import { localDate } from "../lib/local-date"
import { holidaysOn } from "../lib/class-timetable"
import type { CalendarEvent, TimetableConfig } from "../lib/types"
import { formatExamLabel, isUpcoming, type Timetable } from "../lib/timetable"
import type { AppView } from "../lib/app-view"
import { cn, count, formatStudyMinutes as hours } from "../lib/utils"

const DAY = 86_400_000
const daysUntil = (date: string, today: string) => Math.round((Date.parse(date) - Date.parse(today)) / DAY)
type StudyPreferences = LearningWorkspace["preferences"]
// Monday first; values are Date#getDay() so they match the planner's studyDays.
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0].map((day) => ({ day, date: new Date(2024, 0, day || 7) }))
/** Edits the daily study target the adaptive planner already schedules to. */
function StudyTargetPopover({ preferences, onChange }: { preferences: StudyPreferences; onChange: (preferences: StudyPreferences) => void }) {
  const [open, setOpen] = useState(false)
  const [minutes, setMinutes] = useState(preferences.dailyMinutes)
  const [days, setDays] = useState(preferences.studyDays)
  const valid = Number.isInteger(minutes) && minutes >= 5 && minutes <= 1440
  return (
    <Popover open={open} onOpenChange={(next) => { if (next) { setMinutes(preferences.dailyMinutes); setDays(preferences.studyDays) } setOpen(next) }}>
      <PopoverTrigger render={<Button variant="ghost" size="sm" className="-ml-2.5 text-primary hover:bg-primary/10 max-sm:-my-1.5 max-sm:h-11" />} data-tour="goal" aria-label="Set daily study target" title="Set daily study target"><Target data-icon="inline-start" />Daily goal<Pencil className="size-3!" /></PopoverTrigger>
      <PopoverContent align="end" className="w-80 max-w-[calc(100vw-1rem)]">
        <PopoverTitle>Daily study target</PopoverTitle>
        <PopoverDescription className="text-xs">Auto-plan uses this target. Today counts study sessions, finished tasks and assessments. Timed assessments use the time you actually spent.</PopoverDescription>
        <form className="flex flex-col gap-3" onSubmit={(event) => {
          event.preventDefault()
          if (!valid) return
          onChange({ dailyMinutes: minutes, studyDays: WEEKDAYS.map(({ day }) => day).filter((day) => days.includes(day)) })
          setOpen(false)
        }}>
          <div className="grid gap-1.5">
            <Label htmlFor="today-target-minutes">Minutes a day</Label>
            <Input id="today-target-minutes" type="number" inputMode="numeric" min={5} max={1440} required value={Number.isFinite(minutes) ? minutes : ""} aria-invalid={!valid || undefined} aria-describedby={valid ? undefined : "today-target-minutes-error"} onChange={(event) => setMinutes(event.target.valueAsNumber)} />
            {!valid ? <p id="today-target-minutes-error" className="text-xs text-destructive">Pick a whole number of minutes between 5 and 1440.</p> : null}
          </div>
          <div className="grid gap-1.5">
            <span id="today-target-days" className="text-sm font-medium">Study days</span>
            <ToggleGroup multiple size="sm" variant="outline" spacing={0} className="w-full" aria-labelledby="today-target-days" value={days.map(String)} onValueChange={(value) => setDays(value.map(Number))}>
              {WEEKDAYS.map(({ day, date }) => <ToggleGroupItem key={day} value={String(day)} aria-label={date.toLocaleDateString(undefined, { weekday: "long" })} className="min-w-0 flex-1 aria-pressed:bg-primary aria-pressed:text-primary-foreground hover:aria-pressed:bg-primary/90">{date.toLocaleDateString(undefined, { weekday: "narrow" })}</ToggleGroupItem>)}
            </ToggleGroup>
          </div>
          <Button type="submit" size="sm" className="self-end" disabled={!valid}>Save target</Button>
        </form>
      </PopoverContent>
    </Popover>
  )
}

function OpenClock({ session }: { session?: CanonicalStudySession }) {
  const now = useTickingNow(1000).getTime()
  const local = loadFocusSession()
  const ms = session ? studySessionActiveMilliseconds(session, now) : local ? (local.pausedAt ?? now) - local.startedAt - local.pausedSeconds * 1000 : 0
  return <span className="tabular-nums">Open timer · {formatTimer(Math.max(0, Math.floor(ms / 1000)))}</span>
}

export function TodayPage({ now, data, sessions, timetable, dueMistakes, onNavigate, onStartFocus, onOpenAttempt, onOpenSac, onChange, subjects, onReview, onEventsChange, onOpenEvent, adding, setAdding }: {
  now: number
  data: DayPlanSource & { classTimetable?: TimetableConfig }
  sessions: CanonicalStudySession[]
  timetable: Timetable | null
  dueMistakes: number
  onNavigate: (view: AppView) => void
  adding: boolean
  setAdding: (open: boolean) => void
  onStartFocus: (subject: string | undefined, intent: string, sessionId?: string) => void
  onOpenAttempt: (id: string) => void
  onOpenSac: (id: string) => void
  onChange: (update: LearningWorkspaceUpdate) => void
  subjects: string[]
  onReview: () => void
  onEventsChange: (update: (events: CalendarEvent[]) => CalendarEvent[]) => void
  onOpenEvent: (id: string) => void
}) {
  const localTimer = loadFocusSession()
  const today = localDate(new Date(now))
  const holiday = holidaysOn(today, data.classTimetable?.holidays).map((item) => item.name).join(", ")
  // Exam and SAC time already has its own rows; include focus sessions without counting assessments twice.
  const focus = useMemo(() => sessions.filter((session) => session.kind === "focus"), [sessions])
  const { learning, attempts, sacRecords, events, trackedExamIds } = data
  // Reviews have their own count on Today. Neither plan needs the full deck.
  const work = useMemo(() => ({ learning, attempts, sacRecords, sessions: focus, mistakes: [], trackedExamIds: [] }),
    [learning, attempts, sacRecords, focus])
  const daySessions = useMemo(() => sessionsOnDay(focus, today), [focus, today])
  const plan = useMemo(() => buildDayPlan(today, { ...work, sessions: daySessions, events, trackedExamIds }, timetable, now),
    [today, work, daySessions, events, trackedExamIds, timetable, now])
  const focusSession = useMemo(() => focus.filter((session) => isRunning(session) || isPaused(session) || continuableToday(session, now))
    .sort((a, b) => Number(isRunning(b)) - Number(isRunning(a)) || Number(isPaused(b)) - Number(isPaused(a)) || b.updated_at.localeCompare(a.updated_at))[0], [focus, now])
  const board = useMemo(() => buildTaskBoard({ learning, events }, today), [learning, events, today])
  // Later work is on the board too, but only what is due counts towards today.
  const dueCount = board.done.length + [...board.todo, ...board.doing].filter((card) => card.date <= today).length
  const boardIds = new Set(Object.values(board).flat().map((card) => card.id))
  const taskCount = board.todo.length + board.doing.length + board.done.length
  const items = plan.items.filter((item) => item.kind !== "mistakes" && item.kind !== "task" && !boardIds.has(item.id))
  const finished = (item: typeof items[number]) => isDayItemDone(item) && !(item.kind === "session" && item.live)
  items.sort((a, b) => Number(finished(a)) - Number(finished(b)))

  const { preferences } = data.learning
  const { studyDays } = preferences
  // Past days only change when the data does, so they skip the per-tick `now`.
  const { week, streak, firstActive } = useMemo(() => {
    // Only work contributes minutes. Skip review schedules and calendar markers.
    const dates = Array.from({ length: 60 }, (_, index) => {
      const date = new Date(`${today}T12:00:00`)
      date.setDate(date.getDate() - index - 1)
      return date
    })
    const history = buildDayPlans(dates.map(localDate), work, null)
    const week = dates.slice(0, 6).map((date, index) => ({ date, minutes: history[index].completedMinutes })).reverse()
    let streak = 0
    for (const [index, day] of history.entries()) {
      if (day.completedMinutes > 0) streak++
      // A planned rest day neither adds to the streak nor ends it.
      else if (!studyDays.length || studyDays.includes(dates[index].getDay())) break
    }
    return { week, streak, firstActive: history.findLastIndex((day) => day.completedMinutes > 0) }
  }, [today, work, studyDays])
  const todayMinutes = plan.completedMinutes
  const days = [...week, { date: new Date(now), minutes: todayMinutes }]
  const weekMinutes = days.reduce((sum, day) => sum + day.minutes, 0)
  const targetFor = (date: Date) => preferences.studyDays.includes(date.getDay()) ? preferences.dailyMinutes : 0
  const todayTarget = targetFor(new Date(now))
  // Days before someone's first study were never theirs to miss.
  const targetDays = firstActive < 0 ? [] : days.filter((day, index) => index >= 5 - firstActive && targetFor(day.date))
  const onTarget = targetDays.filter((day) => day.minutes >= targetFor(day.date)).length
  const peak = Math.max(30, ...days.map((day) => Math.max(day.minutes, targetFor(day.date))))
  const totalStreak = streak + (todayMinutes > 0 ? 1 : 0)

  const tracked = new Set(data.trackedExamIds)
  const currentTime = new Date(now)
  const upcoming = [
    ...data.sacRecords.filter((sac) => !isCompletedSac(sac)).map((sac) => ({ id: sac.id, date: sacDay(sac.scheduledAt), label: sac.title, subject: sac.subject, kind: "SAC" })),
    ...(timetable?.exams ?? []).filter((exam) => tracked.has(exam.id) && isUpcoming(exam, currentTime)).map((exam) => ({ id: exam.id, date: exam.date < today ? today : exam.date, label: formatExamLabel(exam), subject: exam.subject, kind: "Exam" })),
  ].filter((item) => item.date >= today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5)
  const next = upcoming[0]

  // Latest papers with the change from the previous paper in the same subject.
  const papers = useMemo(() => {
    const sorted = data.attempts.filter((attempt) => attempt.rawMax > 0).sort((a, b) => b.completedAt.localeCompare(a.completedAt))
    const percent = (attempt: (typeof sorted)[number]) => Math.round((attempt.rawScore / attempt.rawMax) * 100)
    return sorted.slice(0, 4).map((attempt, index) => {
      const previous = sorted.find((other, position) => position > index && other.subject === attempt.subject)
      return { attempt, score: percent(attempt), delta: previous ? percent(attempt) - percent(previous) : null }
    })
  }, [data.attempts])

  const remaining = todayTarget - todayMinutes
  const section = "min-w-0 rounded-xl border bg-card"
  const heading = "flex min-h-14 flex-wrap items-center justify-between gap-2 px-4 pt-2 sm:px-6 sm:pt-3"
  const link = "-mr-2 text-primary hover:bg-accent"
  const appearance = useAppearance()
  const order = panelKeys("today", appearance)
  const split = useMinWidth(1120) && order.length > 1 && appearance.contentWidth !== "reading"
  // Three columns need the full page width, unless the board has been arranged below another panel.
  const wideBoard = order[0] === "plan"
  const rest = wideBoard ? order.slice(1) : order
  const panels = {
    plan: (
      <section className={section} aria-labelledby="today-plan">
        <header className={heading}>
          <h2 id="today-plan" className="focal-section-title">To do {dueCount > 0 && <span className="ml-1 text-xs font-medium tracking-normal text-muted-foreground">{board.done.length} of {dueCount} done today</span>}</h2>
          {taskCount > 0 && <Button data-tour="task" className={link} size="sm" variant="ghost" onClick={() => setAdding(true)}><Plus />Add task</Button>}
        </header>
        {taskCount ? <TaskBoard board={board} today={today} onChange={onChange} onEventsChange={onEventsChange} onOpenEvent={onOpenEvent} onStart={(task) => onStartFocus(task.subject, task.title)} />
          : <EmptyState icon={ListChecks} title="What will you work on?" description="Add a task, then press play on it to start studying." action={<Button data-tour="task" size="sm" onClick={() => setAdding(true)}><Plus />Add task</Button>} />}
        {items.length > 0 && <div className="border-t px-4 pt-3 sm:px-6">
          <h3 className="text-xs font-medium text-muted-foreground">Also today</h3>
          <ul className="divide-y divide-border/75">{items.map((item) => {
            const complete = finished(item)
            const start = item.kind === "session" && (!complete || item.continuable) ? () => onStartFocus(undefined, item.title, item.id) : null
            const action = item.kind === "session" && (item.live || item.continuable) ? item.paused ? "Resume" : item.live ? "Open" : "Continue" : "Start"
            return (
              <li key={`${item.kind}:${item.id}`} className="flex min-h-14 items-center gap-2.5 py-2 sm:gap-4">
                {complete ? <Check aria-label="Completed" className="size-5 shrink-0 text-success" /> : <CalendarDays aria-hidden className="size-5 shrink-0 text-muted-foreground" />}
                <div className="min-w-0 flex-1">
                  <p className={cn("text-sm font-medium wrap-anywhere", complete && "text-muted-foreground line-through")}>{item.title}</p>
                  <p className="mt-0.5 text-xs wrap-anywhere text-muted-foreground">{"startTime" in item ? [item.startTime, item.detail].filter(Boolean).join(" · ") : item.detail}</p>
                </div>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums sm:text-sm">{item.minutes ? hours(item.minutes) : ""}</span>
                {start ? <Button variant="secondary" size="icon-sm" className="size-9 rounded-md bg-transparent text-muted-foreground hover:bg-accent hover:text-primary" title={action} aria-label={`${action} ${item.title}`} onClick={start}><Play className="size-3.5 fill-current" /></Button>
                  : <Button variant="ghost" size="icon-sm" className="size-8" aria-label={`Open ${item.title}`} onClick={() => item.kind === "sac" ? onOpenSac(item.id) : item.kind === "logged-exam" ? onOpenAttempt(item.id) : item.kind === "event" ? onOpenEvent(item.id) : onNavigate("calendar")}><ChevronRight /></Button>}
              </li>
            )
          })}</ul>
        </div>}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2 sm:px-6">
          <span className="text-xs text-muted-foreground">{plan.plannedMinutes ? `${hours(plan.plannedMinutes)} planned for today` : ""}</span>
          <Button className={link} size="sm" variant="ghost" onClick={() => onNavigate("calendar")}>Calendar<ArrowRight /></Button>
        </div>
      </section>
    ),
    papers: (
      <section className={section} aria-labelledby="today-papers">
        <header className={heading}>
          <h2 id="today-papers" className="focal-section-title">Recent papers</h2>
          <Button className={link} size="sm" variant="ghost" onClick={() => onNavigate("exams")}>All papers<ArrowRight /></Button>
        </header>
        {papers.length ? <ul className="divide-y px-4 pb-2 sm:px-6">{papers.map(({ attempt, score, delta }) => (
          <li key={attempt.id}>
            <button className="focal-row-action flex w-full items-center gap-3 rounded-md py-3 text-left text-sm" onClick={() => onOpenAttempt(attempt.id)}>
              <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: subjectColor(attempt.subject) }} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{attempt.title || `${attempt.provider} ${attempt.examYear} ${attempt.paper}`}</span>
                <span className="block truncate text-xs text-muted-foreground">{attempt.subject} · {parseISO(attempt.completedAt).toLocaleDateString("en-AU", { day: "numeric", month: "short" })}</span>
              </span>
              <span className="font-semibold tabular-nums">{score}%</span>
              <span title="Percentage points since your previous paper in this subject" className="flex w-16 justify-end text-xs text-muted-foreground">{delta == null ? "New" : <Delta value={delta} suffix=" pp" />}</span>
            </button>
          </li>
        ))}</ul> : <EmptyState icon={FileText} title="No marked papers yet" action={<Button size="sm" variant="outline" onClick={() => onNavigate("exams")}>Open Practice</Button>} />}
      </section>
    ),
    review: (
      <button className={cn(section, "focal-row-action flex items-center gap-3 p-4 text-left sm:p-5")} onClick={onReview}>
        <span className="grid size-5 shrink-0 place-items-center text-muted-foreground"><Layers aria-hidden className="size-5" /></span>
        <span className="flex-1 text-sm font-medium">{dueMistakes ? `${count(dueMistakes, "mistake")} to review` : data.mistakes.length ? "Reviews complete" : "Save a missed question to review later"}</span>
        <ArrowRight className="size-4 text-primary" />
      </button>
    ),
    week: (
      <section className={section} aria-labelledby="today-week">
        <header className={heading}>
          <h2 id="today-week" className="focal-section-title">Last 7 days</h2>
          <Button className={link} variant="ghost" size="icon-sm" aria-label="View progress" onClick={() => onNavigate("progress")}><ArrowRight /></Button>
        </header>
        <div className="px-4 pb-5 sm:px-6">
          <strong className="text-2xl font-semibold tracking-tight">{hours(weekMinutes)}</strong>
          <ol className="mt-4 flex h-28 items-end gap-1 sm:gap-2">
            {days.map((day, index) => {
              const target = targetFor(day.date)
              const label = `${day.date.toLocaleDateString(undefined, { weekday: "long" })}: ${hours(day.minutes)}${target ? ` of ${hours(target)} target` : ""}`
              return <li key={index} className="flex h-full flex-1 flex-col items-center justify-end gap-2" title={label}>
                <span className="sr-only">{label}</span>
                <div className="relative flex w-full flex-1 items-end justify-center">
                  <div className={cn("focal-bar w-2/3 max-w-8 rounded-t-sm", index === 6 ? "bg-primary" : day.minutes ? "bg-foreground/20" : "bg-muted")} style={{ height: `${Math.max(3, (day.minutes / peak) * 95)}%` }} />
                  {!!target && <span aria-hidden className="absolute -inset-x-1 border-t border-dashed border-muted-foreground/50" style={{ bottom: `${(target / peak) * 95}%` }} />}
                </div>
                <span aria-hidden className={cn("text-xs text-muted-foreground", index === 6 && "font-semibold text-primary")}>{day.date.toLocaleDateString(undefined, { weekday: "short" })}</span>
              </li>
            })}
          </ol>
          <p className="mt-4 text-xs text-muted-foreground">{targetDays.length ? `${onTarget} of ${targetDays.length} study days on target. ` : ""}Includes completed tasks and assessments. Progress tracks study sessions.</p>
        </div>
      </section>
    ),
    upcoming: (
      <section className={section} aria-labelledby="today-upcoming">
        <header className={heading}>
          <h2 id="today-upcoming" className="focal-section-title">Coming up</h2>
          <Button className={link} variant="ghost" size="icon-sm" aria-label="Open assessments" onClick={() => onNavigate("sacs")}><ArrowRight /></Button>
        </header>
        {upcoming.length ? <ul className="divide-y px-4 pb-2 sm:px-6">{upcoming.map((item) => {
          const away = daysUntil(item.date, today)
          const date = parseISO(item.date)
          return <li key={`${item.kind}:${item.id}`}>
            <button className="focal-row-action flex w-full items-center gap-3 rounded-md py-3 text-left text-sm" onClick={() => item.kind === "SAC" ? onOpenSac(item.id) : onNavigate("exams")}>
              <time dateTime={item.date} className="flex size-11 shrink-0 flex-col items-center justify-center rounded-md bg-muted text-base leading-5 font-semibold"><span className="text-[0.625rem] leading-4 text-muted-foreground ">{date.toLocaleDateString("en-AU", { month: "short" })}</span>{date.getDate()}</time>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold wrap-anywhere">{item.label}</span>
                <span className="text-xs text-muted-foreground">{item.subject} · {item.kind}</span>
              </span>
              <span className={cn("shrink-0 text-xs text-muted-foreground", away <= 3 && "font-semibold text-warning")}>{away === 0 ? "Today" : away === 1 ? "Tomorrow" : `${away} days`}</span>
            </button>
          </li>
        })}</ul> : <EmptyState icon={CalendarDays} title="No upcoming assessments" action={<Button variant="outline" size="sm" onClick={() => onNavigate("sacs")}>Plan a SAC</Button>} />}
      </section>
    ),
  }
  const renderPanel = (id: keyof typeof panels) => <Fragment key={id}>{panels[id]}</Fragment>
  return (
    <div className="@container flex flex-col gap-5 sm:gap-6">
      <header className="flex flex-wrap items-center justify-between gap-3 max-sm:grid max-sm:grid-cols-[1fr_auto] max-sm:gap-y-1.5">
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-4 gap-y-0.5 max-sm:contents">
          <h1 className="focal-page-title">Today</h1>
          <div className="flex min-w-0 items-center gap-2 max-sm:order-last max-sm:col-span-2 sm:contents">
          <time dateTime={today} className="shrink-0 text-sm text-muted-foreground sm:text-base">
            <span className="hidden @sm:inline">{currentTime.toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long" })}</span>
            <span className="@sm:hidden">{currentTime.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" })}</span>
          </time>
          {holiday ? (
            <Button variant="ghost" size="sm" className="max-w-full min-w-0 bg-chart-4/10 max-sm:-my-2.5 max-sm:bg-transparent max-sm:px-1 sm:self-center" onClick={() => onNavigate("calendar")} title={holiday}>
              <Sun aria-hidden className="text-chart-4" />
              <span className="truncate">{holiday}</span>
            </Button>
          ) : null}
          </div>
        </div>
        <div className="flex items-center gap-2">
        <ArrangePanels group="today" />
        <Button onClick={() => localTimer ? onNavigate("focus") : focusSession ? onStartFocus(undefined, focusSession.title, focusSession.id) : onStartFocus(undefined, "")} title={focusSession?.title} className="gap-2 max-sm:px-3">
          <Play aria-hidden className="size-3.5 fill-current" />{localTimer ? <OpenClock /> : focusSession ? isRunning(focusSession) ? <OpenClock session={focusSession} /> : "Resume study" : "Start studying"}
        </Button>
        </div>
      </header>

      <section aria-label="Study time today" className="relative isolate overflow-hidden rounded-xl bg-primary/[0.075] px-5 py-4 sm:px-6 sm:py-5">
        <StudyLandscape />
        <div className="relative flex w-fit flex-col items-start">
          <StudyTargetPopover preferences={preferences} onChange={(value) => onChange((current) => {
            const stamp = new Date().toISOString()
            return { ...current, preferences: value, preferencesUpdatedAt: stamp, updatedAt: stamp }
          })} />
          <div className="flex flex-wrap items-baseline gap-2 font-heading max-sm:max-w-[46cqw]">
            <strong className="text-3xl font-semibold tracking-tight sm:text-[2.5rem]">{hours(todayMinutes)}</strong>
            <span className="text-sm text-muted-foreground sm:text-lg">{todayTarget ? `/ ${hours(todayTarget)}` : "studied"}</span>
          </div>
          {todayTarget ? <Meter value={todayMinutes} max={todayTarget} className="mt-3 h-2 w-[40cqw] max-w-96 bg-primary/15 sm:w-[34cqw]" /> : null}
          <p className="mt-2 flex flex-wrap items-center gap-x-3 text-xs font-medium text-muted-foreground sm:text-sm">
            {todayTarget ? remaining > 0 ? `${hours(remaining)} to go` : "Goal reached" : "Rest day"}
            {!!totalStreak && <span title={studyDays.length ? "Study days in a row. Rest days don’t break it." : undefined} className="flex items-center gap-1 text-foreground"><Flame aria-hidden className="size-4 fill-orange-200 text-orange-700 dark:fill-orange-900 dark:text-orange-300" />{totalStreak}-day streak</span>}
          </p>
        </div>
      </section>
      {(items.length > 0 || taskCount > 0 || dueMistakes > 0 || todayMinutes > 0 || next) && <AIOverview area="today" fingerprint={`${dueMistakes}:${taskCount}:${board.done.length}:${items.length}:${next?.id ?? ""}`} />}

      {split && wideBoard ? renderPanel("plan") : null}
      {split ? <div className={cn("grid items-start gap-6", wideBoard ? "grid-cols-2" : "grid-cols-[minmax(0,1.6fr)_minmax(18rem,1fr)]")}>
        {[true, false].map((left) => <div key={String(left)} className="grid min-w-0 gap-6">{rest.filter((_, index) => (wideBoard ? index % 2 === 0 : index === 0 || index === 3) === left).map(renderPanel)}</div>)}
      </div> : order.map(renderPanel)}
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>Add a task for today</DialogTitle></DialogHeader>
          <form className="grid gap-4" onSubmit={(event) => {
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            const title = form.get("title")
            const subject = form.get("subject")
            if (typeof title !== "string" || !title.trim()) return
            const task = { title, subject: typeof subject === "string" ? subject : undefined, minutes: Number(form.get("minutes")), date: today }
            onChange((current) => addTask(current, task))
            setAdding(false)
            toast.success("Added to Today", { action: { label: "Start", onClick: () => onStartFocus(task.subject, task.title.trim()) } })
          }}>
            <Label className="grid gap-2">Task<Input autoFocus name="title" required pattern=".*\S.*" maxLength={200} placeholder="e.g. Review 5 chemistry questions" /></Label>
            {subjects.length > 0 && <Label className="grid gap-2">Subject
              <NativeSelect name="subject" defaultValue={subjects.length === 1 ? subjects[0] : ""} className="w-full"><option value="">No subject</option>{subjects.map((subject) => <option key={subject}>{subject}</option>)}</NativeSelect>
            </Label>}
            <Label className="grid gap-2">Minutes<Input name="minutes" type="number" inputMode="numeric" required min={5} max={360} defaultValue={30} /></Label>
            <Button type="submit">Add task</Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
