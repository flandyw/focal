import { formatStudyMinutes } from "../../lib/utils"
import { useRoutine } from "../../lib/routines"
import { SavedView } from "../saved-view"
import { panelKeys, useAppearance } from "../../lib/appearance"
import { ArrangePanels } from "../layout-controls"
import { Tabs, TabsList, TabsTrigger } from "../ui/tabs"
import { localDate } from "../../lib/local-date"
import { toast } from "sonner"
import { sameStudySubject, studySubjectId, studySubjectOptions } from "../../lib/studySubjects"
import { Fragment, useState, useMemo, useCallback, memo } from"react"
import type { ReactNode } from"react"
import { motion, AnimatePresence, useReducedMotion } from"framer-motion"
import { Button } from "../ui/button"
import { PageHeader } from "../page-header"
import { Panel, StatGrid, StatTile } from "../workspace-layout"
import { Input } from "../ui/input"
import { Label } from "../ui/label"
import {
 getAllTimeTrends,
 getAnalyticsData,
 getConsistencyForTimeTrends,
 getStudyPeriodComparison,
 type AnalyticsDays,
 type AnalyticsRange,
 type ConsistencyDay,
 type SubjectMinutes,
 type StudyTimePoint,
 type TimeOfDayBucket,
} from"../../lib/progress-analytics"
import type { Project, StudySession } from"../../lib/types"
import type { ExamAttempt } from "../../lib/exam-data"
import { cn, getSessionEffectiveMinutes, getSessionSubjectIds, getSubjectById } from"../../lib/progress-utils"
import { CalendarDays, ChevronLeft, ChevronRight, Download } from "lucide-react"
import { getSubjectColor } from"../../lib/progress-chart-theme"
import { useTickingNow } from "../../hooks/use-ticking-now"
import { downloadExamFile } from "../../lib/host"
import { csvCell } from "../../lib/csv"
import {
 MOTION_DURATION,
 MOTION_EASE,
 TRANSITION,
 REDUCED_TRANSITION,
 staggerContainer,
 staggerItem,
} from"../../lib/progress-motion"
import { StudyTimeTrendChart } from"./StudyTimeTrendChart"
import { SubjectBreakdownChart } from"./SubjectBreakdownChart"
import { SubjectCompletionChart } from"./SubjectCompletionChart"
import { EfficiencyChart } from"./EfficiencyChart"
import { ConsistencyHeatmap } from"./ConsistencyHeatmap"
import { TimeOfDayChart } from"./TimeOfDayChart"
import { EmptyAnalytics } from"./EmptyAnalytics"
import { ExamPerformanceChart } from "./ExamPerformanceChart"
import { WeekdayStudyChart } from "./WeekdayStudyChart"
import { MonthlyTrends } from "./MonthlyTrends"
import { isCurrentSubject } from "../../lib/subject-completion"

interface AnalyticsViewProps {
 weeklyReview?: ReactNode
 subject?: string
 sessions: StudySession[]
 attempts: ExamAttempt[]
 activeSubjects: string[]
 completedSubjects: string[]
 projects: Project[]
 onNewSession: () => void
 onLogExam: () => void
}

const RANGE_OPTIONS: { value: AnalyticsRange; label: string }[] = [
 { value: 7, label:"Week" },
 { value: 30, label:"Month" },
 { value: 90, label:"3 months" },
 { value: 365, label:"Year" },
 { value: 0, label:"All" },
]

function formatDay(date: string) {
 return new Date(`${date}T00:00:00`).toLocaleDateString("en-AU", {
 weekday:"short",
 month:"short",
 day:"numeric",
 })
}

function formatHour(hour: number) {
 return new Date(2000, 0, 1, hour).toLocaleTimeString("en-AU", {
 hour:"numeric",
 minute:"2-digit",
 })
}

const DAY_MS = 86_400_000

/** A picked day (YYYY-MM-DD). `calendar` snaps Week/Month to Mon–Sun or the calendar month; otherwise the period is the `range` days ending on the day. */
type PickedDay = { day: string; calendar: boolean }

/**
 * A picked calendar week or month that contains today runs to `now`, so it stays live. Anything else that would
 * reach today or later is the live rolling view (null).
 */
function getPickedPeriod(range: AnalyticsRange, { day, calendar }: PickedDay, now: number): { end: number; days: number; current: boolean } | null {
 const start = new Date(`${day}T00:00`)
 const isCalendar = calendar && (range === 7 || range === 30)
 if (!isCalendar) start.setDate(start.getDate() - (range - 1))
 else if (range === 7) start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
 else start.setDate(1)
 const end = new Date(start)
 if (isCalendar && range === 30) end.setMonth(end.getMonth() + 1, 0)
 else end.setDate(end.getDate() + range - 1)
 end.setHours(23, 59, 59, 999)
 if (end.getTime() < now) return { end: end.getTime(), days: Math.round((end.getTime() + 1 - start.getTime()) / DAY_MS), current: false }
 if (!isCalendar || start.getTime() > now) return null
 const today = new Date(now)
 today.setHours(0, 0, 0, 0)
 return { end: now, days: Math.round((today.getTime() - start.getTime()) / DAY_MS) + 1, current: true }
}

/**
 * The adjacent period keeps the current alignment: from the live view (or a rolling window) it is the whole
 * `range`-day window before or after, so Previous never overlaps the live window; from a calendar week or month
 * it is the adjacent calendar week or month.
 */
function stepPicked(range: AnalyticsRange, picked: PickedDay | null, today: string, direction: -1 | 1): PickedDay {
 const day = new Date(`${picked?.day ?? today}T00:00`)
 if (picked?.calendar && range === 30) day.setMonth(day.getMonth() + direction, 1)
 else day.setDate(day.getDate() + direction * range)
 return { day: localDate(day), calendar: picked?.calendar ?? false }
}

const PERIOD_UNIT: Partial<Record<AnalyticsRange, string>> = { 7: "week", 30: "month" }

function formatPeriod(range: AnalyticsDays, periodEnd: number) {
 if (range === 0) return "All time"
 const start = new Date(periodEnd)
 start.setDate(start.getDate() - (range - 1))
 const format = (date: Date) => date.toLocaleDateString("en-AU", { month:"short", day:"numeric", year:"numeric" })
 return `${format(start)} – ${format(new Date(periodEnd))}`
}

function formatComparison(
 comparison: ReturnType<typeof getStudyPeriodComparison>,
 range: AnalyticsDays,
 filterActive: boolean,
) {
 const filtered = filterActive ?" · filtered" :""
 if (comparison == null) return filterActive ?"filtered" : undefined
 if (comparison.previousMinutes === 0) {
 return comparison.currentMinutes > 0 ? `new vs previous ${range}d${filtered}` : `no change${filtered}`
 }
 const change = comparison.changePercent ?? 0
 return `${change > 0 ?"+" :""}${change}% vs previous ${range}d${filtered}`
}

function getHighlights(
 breakdown: SubjectMinutes[],
 days: ConsistencyDay[],
 timeOfDay: TimeOfDayBucket[],
) {
 const bestDay = days.reduce<ConsistencyDay | null>(
 (best, day) => day.minutes > (best?.minutes ?? 0) ? day : best,
 null,
 )
 const peakHour = timeOfDay.reduce<TimeOfDayBucket | null>(
 (best, bucket) => bucket.minutes > (best?.minutes ?? 0) ? bucket : best,
 null,
 )
 return {
 bestDay: bestDay && bestDay.minutes > 0 ? bestDay : null,
 peakHour: peakHour && peakHour.minutes > 0 ? peakHour : null,
 topSubjectId: breakdown[0]?.subjectId ?? null,
 }
}

function exportAnalyticsCsv(points: StudyTimePoint[], range: AnalyticsDays, periodEnd: number) {
 const rows = ["date,subject,minutes,hours"]
 for (const point of points) {
 const subject = getSubjectById(point.subjectId)?.name ??"Unassigned"
 rows.push([
 point.date,
 csvCell(subject),
 Number(point.minutes.toFixed(4)),
 Number((point.minutes / 60).toFixed(6)),
 ].join(","))
 }
 const blob = new Blob(["\uFEFF", rows.join("\n")], { type:"text/csv;charset=utf-8" })
 const start = new Date(periodEnd)
 start.setDate(start.getDate() - (range - 1))
 // Name the file after the period it covers, which may be a past week or month.
 return downloadExamFile(blob, range === 0 ? `focal-analytics-all-${localDate(new Date())}.csv` : `focal-analytics-${localDate(start)}-to-${localDate(new Date(periodEnd))}.csv`)
}

const AnalyticsViewInner = memo(function AnalyticsViewInner({
 subject,
 sessions,
 attempts,
 activeSubjects,
 completedSubjects,
 projects,
 onNewSession,
 onLogExam,
 weeklyReview,
}: AnalyticsViewProps) {
 const reduceMotion = useReducedMotion() === true
 const appearance = useAppearance()
 const saved = useRoutine("progress")
 const [section, setSection] = useState<string>(saved?.section ?? (attempts.length ? "results" : "habits"))
 const completedSubject = !isCurrentSubject({ completedSubjects }, subject)
 const [range, setRange] = useState<AnalyticsRange>(saved?.range ?? (completedSubject ? 0 : 30))
 // null is the live rolling view. The period is derived from the ticking clock, so a picked current
 // week/month keeps growing until it ends, then stays as that complete period.
 const [picked, setPicked] = useState<PickedDay | null>(saved?.picked ?? null)
 const tickingNow = useTickingNow()
 const now = tickingNow.getTime()
 const today = localDate(tickingNow)
 const period = picked ? getPickedPeriod(range, picked, now) : null
 // A pick that can't be shown yet (a future date, or a step that reaches today) is the live view.
 const pick = (next: PickedDay | null) => setPicked(next && getPickedPeriod(range, next, now) ? next : null)
 const periodEnd = period?.end ?? now
 const periodDays: AnalyticsDays = period?.days ?? range
 const isLive = localDate(new Date(periodEnd)) === today
 const unit = PERIOD_UNIT[range]
 const stepUnit = period && picked?.calendar && unit || `${range} days`
 const [selectedSubjects, setSelectedSubjects] = useState<Set<string> | null>(() => saved?.selected?.length ? new Set(saved.selected) : null)

 const data = useMemo(
 () => getAnalyticsData(sessions, projects, periodDays, periodEnd, today),
 [sessions, projects, periodDays, periodEnd, today],
 )

 const coverageSubjects = useMemo(() => studySubjectOptions(activeSubjects), [activeSubjects])
 const allSubjectIds = useMemo(() => {
 const ids = new Set([...coverageSubjects.map(({ id }) => id), ...attempts.map((attempt) => studySubjectId(attempt.subject))])
 const projectsById = new Map(projects.map((project) => [project.id, project]))
 for (const session of sessions) {
 const subjects = getSessionSubjectIds(session, session.projectId ? projectsById.get(session.projectId) : undefined)
 for (const id of subjects) ids.add(id)
 if (subjects.length === 0 && session.execution.state === "completed" && getSessionEffectiveMinutes(session) > 0) ids.add("_unassigned")
 }
 // Legacy sessions can cover multiple subjects. Filter after analytics splits their minutes.
 return [...ids].filter((id) => subject || isCurrentSubject({ completedSubjects }, id))
 .sort((a, b) => (getSubjectById(a)?.name ?? "Unassigned").localeCompare(getSubjectById(b)?.name ?? "Unassigned"))
 }, [attempts, coverageSubjects, projects, sessions, subject, completedSubjects])

 const isFilterActive = !!subject || completedSubjects.length > 0 || selectedSubjects !== null
 const activeSet = useMemo(
 () => subject
 ? new Set(allSubjectIds.filter((id) => sameStudySubject(id, subject)))
 : selectedSubjects == null
 ? new Set(allSubjectIds)
 : new Set(allSubjectIds.filter((subjectId) => selectedSubjects.has(subjectId))),
 [subject, selectedSubjects, allSubjectIds],
 )

 const selectionState = selectedSubjects === null ? "all" : "partial"

 const filteredBreakdown = useMemo(
 () =>
 isFilterActive
 ? data.subjectBreakdown.filter((d) => activeSet.has(d.subjectId))
 : data.subjectBreakdown,
 [data.subjectBreakdown, activeSet, isFilterActive],
 )
 const filteredCompletion = useMemo(
 () =>
 isFilterActive
 ? data.subjectCompletion.filter((d) => activeSet.has(d.subjectId))
 : data.subjectCompletion,
 [data.subjectCompletion, activeSet, isFilterActive],
 )
 const filteredEfficiency = useMemo(
 () =>
 isFilterActive
 ? data.efficiency.filter((d) => activeSet.has(d.subjectId))
 : data.efficiency,
 [data.efficiency, activeSet, isFilterActive],
 )
 const filteredTimeTrends = useMemo(
 () =>
 isFilterActive
 ? data.timeTrends.filter(
 (p) => activeSet.has(p.subjectId ??"_unassigned"),
 )
 : data.timeTrends,
 [data.timeTrends, activeSet, isFilterActive],
 )
 // Month-to-month trends always look back over full history, independent of the range toggle.
 const monthlyPoints = useMemo(() => {
 const points = getAllTimeTrends(sessions, projects, periodEnd)
 return isFilterActive ? points.filter((p) => activeSet.has(p.subjectId ??"_unassigned")) : points
 }, [sessions, projects, periodEnd, activeSet, isFilterActive])
 const filteredConsistency = useMemo(
 () => isFilterActive
 ? getConsistencyForTimeTrends(data.consistency.days, filteredTimeTrends, today)
 : data.consistency,
 [data.consistency, filteredTimeTrends, isFilterActive, today],
 )
 const filteredTimeOfDay = useMemo(() => {
 if (!isFilterActive) return data.timeOfDay
 const buckets = Array.from({ length: 24 }, (_, hour) => ({ hour, minutes: 0 }))
 for (const bucket of data.timeOfDayBySubject) {
 if (activeSet.has(bucket.subjectId)) buckets[bucket.hour].minutes += bucket.minutes
 }
 return buckets
 }, [activeSet, data.timeOfDay, data.timeOfDayBySubject, isFilterActive])
 const filteredAttempts = useMemo(
 () => isFilterActive ? attempts.filter((attempt) => activeSet.has(studySubjectId(attempt.subject))) : attempts,
 [attempts, activeSet, isFilterActive],
 )

 const filteredTotalMinutes = useMemo(
 () => filteredBreakdown.reduce((s, d) => s + d.minutes, 0),
 [filteredBreakdown],
 )
 const filteredDailyAverage = useMemo(
 () =>
 filteredConsistency.days.length > 0
 ? filteredTotalMinutes / filteredConsistency.days.length
 : 0,
 [filteredTotalMinutes, filteredConsistency.days.length],
 )
 const periodComparison = useMemo(
 () => getStudyPeriodComparison(sessions, projects, periodDays, isFilterActive ? activeSet : undefined, periodEnd),
 [activeSet, isFilterActive, periodEnd, projects, periodDays, sessions],
 )
 const highlights = useMemo(
 () => getHighlights(filteredBreakdown, filteredConsistency.days, filteredTimeOfDay),
 [filteredBreakdown, filteredConsistency.days, filteredTimeOfDay],
 )
 const coverage = useMemo(() => {
 const minutesBySubject = new Map(filteredBreakdown.map(({ subjectId, minutes }) => [subjectId, minutes]))
 return coverageSubjects.filter(({ id }) => activeSet.has(id))
 .map(({ id, name }) => ({ id, name, minutes: minutesBySubject.get(id) ?? 0 }))
 .sort((a, b) => a.minutes - b.minutes || a.name.localeCompare(b.name))
 }, [activeSet, coverageSubjects, filteredBreakdown])

 const handleExport = useCallback(() => {
 void exportAnalyticsCsv(filteredTimeTrends, periodDays, periodEnd).then((saved) => { if (saved) toast.success("Study CSV downloaded") })
 }, [filteredTimeTrends, periodDays, periodEnd])

 const handleToggleSubject = useCallback(
 (sid: string) => {
 setSelectedSubjects((prev) => {
 // From "All", a click means "just this one", not "everything but this".
 if (prev === null) return new Set([sid])
 const next = new Set(prev)
 if (next.has(sid)) next.delete(sid)
 else next.add(sid)
 return next.size === 0 || next.size === allSubjectIds.length ? null : next
 })
 },
 [allSubjectIds],
 )

 // First use: nothing has ever been studied or logged. An empty period or subject selection is different and
 // keeps its controls so the selection can be changed.
 const firstUse = !data.hasData && attempts.length === 0
 if (firstUse && completedSubject) return <div className="space-y-5"><PageHeader title="Progress" /><Panel title="Study history"><p className="text-sm text-muted-foreground">No sessions or practice papers recorded for {subject}.</p></Panel></div>
 if (firstUse && coverageSubjects.length === 0) {
 return (
 <div className="h-full">
 <div className="space-y-8">
 <PageHeader title="Progress" />
 <div className="h-72 rounded-lg border"><EmptyAnalytics onNewSession={onNewSession} onLogExam={onLogExam} /></div>
 </div>
 </div>
 )
 }

 const charts = {
   coverage: coverage.length > 0 && (
 <div className="min-[900px]:col-span-2"><Panel title="Study coverage" id="study-coverage" flush>
   <p className="px-4 py-3 text-sm text-muted-foreground sm:px-5">
     <span className="font-medium text-foreground">{coverage.filter(({ minutes }) => minutes > 0).length} of {coverage.length}</span> subjects studied in this period.
   </p>
   <ul className="divide-y border-t">
     {coverage.map(({ id, name, minutes }) => (
       <li key={id} className="flex items-baseline justify-between gap-3 px-4 py-2 text-sm sm:px-5">
         <span className="min-w-0 break-words">{name}</span>
         <span className="shrink-0 tabular-nums text-muted-foreground">{minutes > 0 ? formatStudyMinutes(minutes) : "No study logged"}</span>
       </li>
     ))}
   </ul>
 </Panel></div>
 ),
   exams: (
 <motion.div variants={staggerItem} className="min-[900px]:col-span-2">
 <ExamPerformanceChart attempts={filteredAttempts} range={periodDays} periodEnd={periodEnd} onLogExam={onLogExam} />
 </motion.div>
   ),
   monthly: (
 <motion.div variants={staggerItem} className="min-[900px]:col-span-2">
 <MonthlyTrends points={monthlyPoints} attempts={filteredAttempts} periodEnd={periodEnd} />
 </motion.div>
   ),
   trend: (
 <motion.div
 variants={staggerItem}
 className="relative min-[900px]:col-span-2"
 >
 <StudyTimeTrendChart data={filteredTimeTrends} days={filteredConsistency.days} />
 </motion.div>
   ),
   weekday: (
 <motion.div variants={staggerItem} className="relative">
 <WeekdayStudyChart days={filteredConsistency.days} />
 </motion.div>
   ),
   breakdown: (
 <motion.div variants={staggerItem} className="relative">
 <SubjectBreakdownChart data={filteredBreakdown} />
 </motion.div>
   ),
   completion: (
 <motion.div variants={staggerItem} className="relative">
 <SubjectCompletionChart data={filteredCompletion} />
 </motion.div>
   ),
   hours: (
 <motion.div
 variants={staggerItem}
 className="relative"
 >
 <TimeOfDayChart data={filteredTimeOfDay} />
 </motion.div>
   ),
   efficiency: (
 <motion.div variants={staggerItem} className="relative">
 <EfficiencyChart data={filteredEfficiency} />
 </motion.div>
   ),
   highlights: (
 <motion.div variants={staggerItem} className="relative">
 <AnalyticsHighlights {...highlights} />
 </motion.div>
   ),
   consistency: (
 <motion.div
 variants={staggerItem}
 className="relative min-[900px]:col-span-2"
 >
 <ConsistencyHeatmap
 days={filteredConsistency.days}
 stats={filteredConsistency.stats}
 streakLabel={isLive ? "Study session streak" : "Study session streak at period end"}
 />
 </motion.div>
   ),
 }
 const hasStudy = filteredTotalMinutes > 0
 const chartGroup = section === "results" ? "results" : "habits"
 const chartIds = chartGroup === "results" ? panelKeys("results", appearance) : panelKeys("habits", appearance).filter((id) => {
   if (id === "coverage") return coverage.length > 0
   if (id === "completion") return filteredCompletion.length > 0
   if (id === "efficiency") return filteredEfficiency.length > 0
   return hasStudy
 })
 return (
 <div className="h-full">
 <motion.div
 className="w-full min-w-0"
 initial={reduceMotion ? false : { opacity: 0, y: 6 }}
 animate={{ opacity: 1, y: 0 }}
 transition={reduceMotion ? REDUCED_TRANSITION : TRANSITION.view}
 >
 <motion.div
 className="space-y-5 lg:space-y-6"
 variants={staggerContainer(0.06, 0.05)}
 initial={reduceMotion ? false :"initial"}
 animate={reduceMotion ? undefined :"animate"}
 >
 {/* Header row */}
 <PageHeader title="Progress">
 {!firstUse && <><ArrangePanels group={chartGroup} />
 <SavedView options={{ kind: "progress", subject: subject ?? "all", section: chartGroup, range, picked, selected: selectedSubjects ? [...selectedSubjects] : null }}
   summary={[chartGroup === "results" ? "Exam results" : "Study habits", picked ? formatPeriod(periodDays, periodEnd) : range === 0 ? "All time" : `Rolling ${range} days`, selectedSubjects && [...selectedSubjects].map((id) => id === "_unassigned" ? "Unassigned" : getSubjectById(id)?.name ?? id).join(", ")].filter(Boolean).join(" · ")} />
 </>}
 <Button
 type="button"
 variant="outline"
 onClick={handleExport}
 disabled={filteredTimeTrends.length === 0}
 >
 <Download /><span className="max-sm:sr-only">Export study CSV</span>
 </Button>
 </PageHeader>
 <motion.div variants={staggerItem} className="flex flex-wrap items-center justify-between gap-2">
 {range !== 0 && (
<div className="flex min-w-0 max-w-full flex-wrap items-center justify-between gap-1 max-sm:w-full">
 <Button type="button" size="icon-sm" variant="outline" onClick={() => pick(stepPicked(range, period && picked, today, -1))} aria-label={`Previous ${stepUnit}`}><ChevronLeft /></Button>
<span className="min-w-0 px-1 text-center text-xs tabular-nums text-muted-foreground">{formatPeriod(periodDays, periodEnd)}</span>
 <Label className="relative size-9 shrink-0 cursor-pointer justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-within:bg-muted focus-within:text-foreground focus-within:ring-[3px] focus-within:ring-ring/50" title={`Pick a ${unit ?? "period end date"}`}>
 <CalendarDays className="size-4" />
 <Input
 type="date"
 aria-label={range === 7 ? "Show the week containing date" : range === 30 ? "Show the month containing date" : "Show the period ending on date"}
 className="absolute inset-0 size-full cursor-pointer border-0 p-0 opacity-0"
 max={today}
 value={(period && picked?.day) || today}
 onClick={(event) => event.currentTarget.showPicker?.()}
 onChange={(event) => pick(event.target.value ? { day: event.target.value, calendar: true } : null)}
 />
 </Label>
 {period && <Button type="button" size="sm" variant="ghost" onClick={() => setPicked(null)} title={`Back to the rolling ${range} days ending today`}>Today</Button>}
 <Button type="button" size="icon-sm" variant="outline" disabled={!period || period.current} onClick={() => pick(stepPicked(range, picked, today, 1))} aria-label={`Next ${stepUnit}`}><ChevronRight /></Button>
 </div>
 )}
 <RangeToggle value={range} onChange={(next) => { setRange(next); setPicked(null) }} reduceMotion={reduceMotion} />
 </motion.div>
 {/* Subject filter chips */}
 {!subject && allSubjectIds.length > 0 && (
 <motion.div variants={staggerItem}>
 <SubjectFilterChips
 subjectIds={allSubjectIds}
 activeIds={activeSet}
 selectionState={selectionState}
 onToggle={handleToggleSubject}
 onSelectAll={() => setSelectedSubjects(null)}
 reduceMotion={reduceMotion}
 />
 </motion.div>
 )}
 {hasStudy && <motion.div variants={staggerItem}>
 <KpiStrip
 totalMinutes={filteredTotalMinutes}
 dailyAverage={filteredDailyAverage}
 daysStudied={filteredConsistency.stats.totalStudyDays}
 totalDays={filteredConsistency.days.length}
 currentStreak={filteredConsistency.stats.currentStreak}
 streakLabel={isLive ? "Study session streak" : "Study session streak at period end"}
 longestStreak={filteredConsistency.stats.longestStreak}
 comparison={periodComparison}
 range={periodDays}
 filterActive={isFilterActive}
 />
 </motion.div>}

 <div className="grid min-w-0 gap-4">
 {!firstUse && !completedSubject && weeklyReview}
 {!firstUse && <Tabs value={section} onValueChange={setSection}>
   <TabsList aria-label="Progress charts" className="max-sm:w-full max-sm:[&>button]:flex-1">
     <TabsTrigger value="results">Exam results</TabsTrigger>
     <TabsTrigger value="habits">Study habits</TabsTrigger>
   </TabsList>
 </Tabs>}
 </div>
 {/* Chart grid: crossfade on range change, cards stagger on mount */}
 {firstUse && coverage.length > 0 && <Panel title="Study coverage" id="study-coverage"><p className="text-sm text-muted-foreground">{coverage.map(({name}) => name).join(" · ")}</p></Panel>}
 {firstUse ? (
 <div className="h-72 rounded-lg border"><EmptyAnalytics onNewSession={onNewSession} onLogExam={onLogExam} /></div>
 ) : (
 <motion.div variants={staggerItem} className="relative">
 <AnimatePresence mode="wait">
 <motion.div
 key={`${range}-${period && !period.current ? periodEnd : "live"}`}
 initial={reduceMotion ? false : { opacity: 0 }}
 animate={{ opacity: 1 }}
 exit={{ opacity: 0 }}
 transition={reduceMotion ? REDUCED_TRANSITION : { duration: MOTION_DURATION.fast, ease: MOTION_EASE }}
 >
 <motion.div
 variants={staggerContainer(0.05, 0)}
 initial={reduceMotion ? false :"initial"}
 animate={reduceMotion ? undefined :"animate"}
 className="grid min-w-0 grid-cols-1 gap-5 min-[900px]:grid-cols-2 [&>div]:min-w-0"
 >
 {chartIds.map((id) => <Fragment key={id}>{charts[id]}</Fragment>)}
 {chartGroup === "habits" && hasStudy && !chartIds.length && <p className="text-sm text-muted-foreground">The visible panels have no data for this period. Use Arrange to show other charts.</p>}
 {chartGroup === "habits" && !hasStudy && ( <motion.div variants={staggerItem} className="h-full rounded-lg border border-border bg-card p-4 sm:p-5 min-[900px]:col-span-2">
 <h2 className="focal-section-title">Study habits</h2>
 {completedSubject && !data.hasData ? <p className="mt-1 text-sm text-muted-foreground">No study sessions recorded for {subject}.</p> : data.hasData
 ? <p className="mt-1 text-sm text-muted-foreground">No study logged {isFilterActive ? "for these subjects " : ""}in this period. Choose another period{subject ? "" : " or subject"} to see time trends, consistency, and your weekly rhythm.</p>
 : <>
 <p className="mt-1 mb-4 text-sm text-muted-foreground">Complete your first study session to see time trends, consistency, and your weekly rhythm.</p>
 <Button size="sm" onClick={onNewSession}>Start study session</Button>
 </>}
 </motion.div>)}
 </motion.div>
 </motion.div>
 </AnimatePresence>
 </motion.div>
 )}
 </motion.div>
 </motion.div>
 </div>
 )
})

export const AnalyticsView = AnalyticsViewInner

/* ----------------------------- Sub-components ----------------------------- */

function RangeToggle({
 value,
 onChange,
 reduceMotion,
}: {
 value: AnalyticsRange
 onChange: (v: AnalyticsRange) => void
 reduceMotion: boolean
}) {
 return (
<div role="group" aria-label="Period length" className="flex max-w-full gap-3 overflow-x-auto border-b border-border max-sm:basis-full max-sm:justify-between max-sm:gap-1">
 {RANGE_OPTIONS.map((opt) => {
 const isActive = value === opt.value
 return (
 <motion.button
 key={opt.value}
 type="button"
 onClick={() => onChange(opt.value)}
 whileHover={reduceMotion ? undefined : { y: -1 }}
 whileTap={reduceMotion ? undefined : { scale: 0.96 }}
 transition={
 reduceMotion
 ? REDUCED_TRANSITION
 : { duration: MOTION_DURATION.fast, ease: MOTION_EASE }
 }
 className={cn(
"border-b-2 border-transparent min-h-9 px-1 text-xs font-medium whitespace-nowrap transition-colors",
 isActive
 ?"border-primary text-primary"
 :"text-muted-foreground hover:text-foreground",
 )}
 aria-pressed={isActive}
 >
 {opt.label}
 </motion.button>
 )
 })}
 </div>
 )
}

function KpiStrip({
 totalMinutes,
 dailyAverage,
 daysStudied,
 totalDays,
 currentStreak,
 streakLabel,
 longestStreak,
 comparison,
 range,
 filterActive,
}: {
 totalMinutes: number
 dailyAverage: number
 daysStudied: number
 totalDays: number
 currentStreak: number
 streakLabel: string
 longestStreak: number
 comparison: ReturnType<typeof getStudyPeriodComparison>
 range: AnalyticsDays
 filterActive: boolean
}) {
 return (
 <StatGrid>
 <StatTile label="Total time" value={formatStudyMinutes(totalMinutes)} hint={formatComparison(comparison, range, filterActive)} />
 <StatTile label="Daily average" value={formatStudyMinutes(dailyAverage)} hint={filterActive ? "Filtered subjects" : "Including days off"} />
 <StatTile tone="success" label="Days studied" value={`${daysStudied} / ${totalDays}`} hint="Timed and manually logged study" />
 <StatTile tone={currentStreak ? "warning" : "default"} label={streakLabel} value={`${currentStreak}d`} hint={`Best ${longestStreak}d`} />
 </StatGrid>
 )
}

function AnalyticsHighlights({
 bestDay,
 peakHour,
 topSubjectId,
}: {
 bestDay: { date: string; minutes: number } | null
 peakHour: { hour: number; minutes: number } | null
 topSubjectId: string | null
}) {
 const topSubject = topSubjectId ? getSubjectById(topSubjectId) : null
 return (
 <section className="h-full rounded-lg border border-border bg-card p-4 sm:p-5">
 <h3 className="focal-section-title">Highlights</h3>
 <div className="mt-3 grid divide-y divide-border/50 border-y border-border/60 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
 <Highlight label="Most productive day" value={bestDay ? formatDay(bestDay.date) : "No study yet"} detail={bestDay ? formatStudyMinutes(bestDay.minutes) : undefined} />
 <Highlight label="Peak study hour" value={peakHour ? formatHour(peakHour.hour) : "No pattern yet"} detail={peakHour ? formatStudyMinutes(peakHour.minutes) : undefined} />
 <Highlight label="Most studied subject" value={topSubject?.name ?? (topSubjectId ? "Unassigned" : "No subject yet")} />
 </div>
 </section>
 )
}

function Highlight({ label, value, detail }: { label: string; value: string; detail?: string }) {
 return (
 <div className="px-3 py-2.5">
 <p className="text-caption text-muted-foreground">{label}</p>
 <p className="mt-1 text-sm font-medium wrap-anywhere" title={value}>{value}</p>
 {detail ? <p className="text-caption tabular-nums text-muted-foreground">{detail}</p> : null}
 </div>
 )
}

function SubjectFilterChips({
 subjectIds,
 activeIds,
 selectionState,
 onToggle,
 onSelectAll,
 reduceMotion,
}: {
 subjectIds: string[]
 activeIds: Set<string>
 selectionState:"all" |"partial"
 onToggle: (sid: string) => void
 onSelectAll: () => void
 reduceMotion: boolean
}) {
 return (
 <div role="group" aria-label="Filter by subject" className="flex flex-wrap items-center gap-1.5">
 <span aria-hidden className="w-full text-xs font-medium text-muted-foreground sm:mr-1 sm:w-auto">Filter by subject</span>
 <FilterChip
 onClick={onSelectAll}
 active={selectionState ==="all"}
 reduceMotion={reduceMotion}
 >
 All subjects
 </FilterChip>
 {subjectIds.map((sid) => {
 const subject = getSubjectById(sid)
 const color = getSubjectColor(sid)
 const isActive = activeIds.has(sid)
 return (
 <FilterChip
 key={sid}
 onClick={() => onToggle(sid)}
 active={isActive}
 reduceMotion={reduceMotion}
 color={color}
 >
 {subject?.name ??"Unassigned"}
 </FilterChip>
 )
 })}
 </div>
 )
}

function FilterChip({
 onClick,
 active,
 reduceMotion,
 color,
 children,
}: {
 onClick: () => void
 active: boolean
 reduceMotion: boolean
 color?: string
 children: ReactNode
}) {
 return (
 <motion.button
 type="button"
 onClick={onClick}
 aria-pressed={active}
 whileHover={reduceMotion ? undefined : { y: -1 }}
 whileTap={reduceMotion ? undefined : { scale: 0.96 }}
 transition={
 reduceMotion
 ? REDUCED_TRANSITION
 : { duration: MOTION_DURATION.fast, ease: MOTION_EASE }
 }
 className={cn(
"inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-xs border px-2.5 py-1 text-left text-xs font-medium wrap-anywhere transition-colors",
 active
 ?"border-primary/45 bg-primary/10 text-primary"
 :"border-border bg-background text-muted-foreground hover:text-foreground",
 )}
 >
 {color ? (
 <span
 aria-hidden
 className="size-2 shrink-0 rounded-full"
 style={{ backgroundColor: color, opacity: active ? 1 : 0.35 }}
 />
 ) : null}
 {children}
 </motion.button>
 )
}
