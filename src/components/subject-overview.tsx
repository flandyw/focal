import { useState } from "react"
import { computeSacStats, getUpcomingSacs } from "../lib/sac"
import { localDate } from "../lib/local-date"
import { interpolateScaledScore, normaliseScalingStudyName, type ScalingReference } from "../lib/scaling"
import type { ResourceStatus } from "../hooks/use-reference-data"
import { subjectCompletionYear, subjectStudyScore } from "../lib/subject-completion"
import { CompletedSubjects, CompletionDialog, type CompletionAction, type SubjectManager } from "./subject-completion"
import { SacResultsChart, ScalingChart } from "./completed-subject-charts"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs"
import { differenceInCalendarDays, parseISO } from "date-fns"
import { ArrowRight, ChartLine, CircleCheck, FileText, GraduationCap, ListChecks, Target, Pencil, Plus, RotateCcw, Settings2 } from "lucide-react"
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts"
import { Button } from "./ui/button"
import { ChartContainer, ChartTooltip } from "./ui/chart"
import { count } from "../lib/utils"
import { PageHeader } from "./page-header"
import { AIOverview } from "./ai-overview"
import { Delta, EmptyState, Meter, Panel, Ring, StatGrid, StatTile, WorkspacePage } from "./workspace-layout"
import type { AppView } from "../lib/app-view"
import type { AppData, ExamAttempt } from "../lib/exam-data"
import { activeItems, groupBy, isRecheckDue } from "../lib/stoplight"
import { studySubjectOptions, subjectKey, subjectColor } from "../lib/studySubjects"

const percent = (attempt: ExamAttempt) => Math.round((attempt.rawScore / attempt.rawMax) * 100)
const shortDate = (date: string) => parseISO(date).toLocaleDateString("en-AU", { day: "numeric", month: "short" })
const mean = (values: number[]) => values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null

function completionReport(subject: string, year: number, references: ScalingReference[]) {
  const name = normaliseScalingStudyName(studySubjectOptions([subject])[0]?.name ?? subject)
  return references.find((report) => report.year === year && normaliseScalingStudyName(report.studyName) === name &&
    Array.isArray(report.points) && report.points.length >= 2 &&
    report.points.every((point) => Number.isFinite(point?.rawScore) && Number.isFinite(point?.scaledScore)))
}

export function SubjectOverview({ subjects, manager, showCompleted, onShowCompleted, onManage, onChoose, subject, data, scalingReferences, scalingStatus, now, dueMistakes, onNavigate, onOpenSkills, onReview, onOpenAttempt, onOpenSac, onLogExam }: {
  subjects: string[]
  scalingReferences: ScalingReference[]
  scalingStatus: ResourceStatus
  manager: SubjectManager
  showCompleted: boolean
  onShowCompleted: (show: boolean) => void
  onManage: () => void
  onChoose: (name: string) => void
  subject: string
  data: AppData
  now: Date
  dueMistakes: number
  onNavigate: (view: AppView) => void
  onOpenSkills: (subject: string, filter?: "red" | "recheck" | "unrated") => void
  onReview: () => void
  onOpenAttempt: (id: string) => void
  onOpenSac: (id: string) => void
  onLogExam: () => void
}) {
  const [action, setAction] = useState<CompletionAction | null>(null)
  const { attempts, learning, completedSubjects } = data
  const year = subjectCompletionYear(data, subject)
  const completed = year !== undefined
  const score = subjectStudyScore(data, subject)
  const report = completed && scalingStatus === "ready" ? completionReport(subject, year, scalingReferences) : undefined
  const scaled = report && score != null ? interpolateScaledScore(score, report.points) : null
  const sacs = completed ? computeSacStats(data.sacRecords) : null
  const items = activeItems(learning)
  const checklists = [...groupBy(items, (item) => subjectKey(item.subject)).values()]
    .map((items) => ({
      name: subject === "all" ? studySubjectOptions([items[0].subject])[0]?.name ?? items[0].subject : subject,
      total: items.length,
      green: items.filter((item) => item.rating === "green").length,
      amber: items.filter((item) => item.rating === "amber").length,
      red: items.filter((item) => item.rating === "red").length,
      recheck: items.filter((item) => isRecheckDue(item, now)).length,
      unrated: items.filter((item) => !item.rating).length,
    }))
    .toSorted((a, b) => a.name.localeCompare(b.name))
  const green = checklists.reduce((sum, list) => sum + list.green, 0)

  const marked = attempts.filter((attempt) => attempt.rawMax > 0).toSorted((a, b) => a.completedAt.localeCompare(b.completedAt))
  const scores = marked.map(percent)
  const average = mean(scores)
  // Last three papers against the three before them.
  const recent = mean(scores.slice(-3)), earlier = mean(scores.slice(-6, -3))
  const points = marked.map((attempt, index) => ({ index, score: scores[index], date: shortDate(attempt.completedAt), title: attempt.title || `${attempt.provider} ${attempt.examYear} ${attempt.paper}` }))
  const summary = scores.length > 1 ? `${count(scores.length, "marked paper")}, from ${scores[0]}% to ${scores.at(-1)}%.` : undefined

  const dialog = action && <CompletionDialog manager={manager} action={action} onClose={() => setAction(null)} />
  const overview = subject === "all"
  const upcomingSacs = completed || (overview && showCompleted) ? [] : getUpcomingSacs(data.sacRecords, localDate(now))
  const blank = !subjects.length && !attempts.length && !items.length && !data.sacRecords.length
  const studyLinks = <>
    <Button variant="outline" onClick={() => onNavigate("sacs")}><GraduationCap />Assessments</Button>
    <Button variant="outline" onClick={() => onNavigate("goals")}><Target />Goals</Button>
    <Button onClick={() => onNavigate("exams")}><FileText />Practice</Button>
  </>
  const results = (
    <div className="grid min-w-0 grid-cols-1 gap-5 lg:gap-6">
      {overview && subjects.length > 0 ? (
        <nav aria-label="My subjects" className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3 lg:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))]">
          {subjects.map((name) => {
            const papers = marked.filter((attempt) => subjectKey(attempt.subject) === subjectKey(name))
            const mark = mean(papers.map(percent))
            const indicator = <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: subjectColor(name) }} />
            return <button key={name} className="group grid min-w-0 content-between gap-4 rounded-lg border bg-card p-4 text-left transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:items-center max-sm:gap-1 max-sm:py-3" onClick={() => onChoose(name)}>
              <span className="flex items-center justify-between max-sm:col-start-2 max-sm:row-span-2 max-sm:row-start-1">
                <span className="flex max-sm:hidden">{indicator}</span>
                <ArrowRight className="size-4 text-muted-foreground group-hover:text-primary" />
              </span>
              <span className="flex items-center gap-2 font-heading text-base leading-tight wrap-anywhere max-sm:col-start-1"><span className="flex shrink-0 sm:hidden">{indicator}</span>{name}</span>
              <span className="text-xs text-muted-foreground">{mark == null ? "No marked papers" : mark + "% avg · " + count(papers.length,"paper")}</span>
            </button>
          })}
        </nav>
      ) : null}
      {upcomingSacs.length > 0 && <Panel flush id="subjects-upcoming-sacs" title="Upcoming SACs" action={<Button variant="ghost" size="sm" onClick={() => onNavigate("sacs")}>View assessments<ArrowRight data-icon="inline-end" /></Button>}>
        <ul>{upcomingSacs.slice(0, 3).map((sac) => {
          const days = differenceInCalendarDays(parseISO(sac.scheduledAt), now)
          return <li key={sac.id} className="border-b border-border last:border-b-0">
            <button type="button" className="focal-row-action flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:px-5" onClick={() => onOpenSac(sac.id)}>
              <span className="min-w-0 flex-1">
                <span className="block font-medium wrap-anywhere">{sac.title}</span>
                <span className="block text-xs text-muted-foreground">{overview ? `${sac.subject} · ` : ""}Unit {sac.unit}</span>
              </span>
              <span className="shrink-0 text-right tabular-nums">
                <span className="block font-medium">{days === 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`}</span>
                <span className="block text-xs text-muted-foreground">{shortDate(sac.scheduledAt)}</span>
              </span>
              <ArrowRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            </button>
          </li>
        })}</ul>
      </Panel>}
      {sacs ? <StatGrid className="md:grid-cols-5">
        <StatTile label="Final study score" value={score ?? "—"} hint={score == null ? "Add score" : "Out of 50"} onClick={() => setAction({ kind: "edit", subject })} />
        <StatTile label="Est. scaled score" value={scaled?.toFixed(1) ?? "—"} hint={
          score == null ? "Add a final score" :
          scalingStatus === "loading" ? "Loading VTAC report…" :
          scalingStatus === "error" ? "Couldn’t load VTAC report" :
          scaled == null ? `No ${year} scaling data` :
          <a className="underline underline-offset-4 hover:text-foreground" href={report?.sourceUrl} target="_blank" rel="noreferrer">VTAC {year} report</a>
        } />
        <StatTile label="SAC average" value={sacs.average == null ? "—" : `${sacs.average.toFixed(1)}%`} hint={count(sacs.completed, "result")} onClick={() => onNavigate("sacs")} />
        <StatTile label="Paper average" value={average == null ? "—" : `${average}%`} hint={count(scores.length, "marked paper")} onClick={() => onNavigate("exams")} />
        <StatTile className="max-md:col-span-2" label="Skills green" value={items.length ? `${Math.round(green / items.length * 100)}%` : "—"} hint={items.length ? `${green} of ${count(items.length, "item")}` : "No checklist"} onClick={() => onOpenSkills(subject)} />
      </StatGrid> : <StatGrid>
        <StatTile label="Average mark" value={average == null ? "—" : `${average}%`} delta={recent != null && earlier != null ? <Delta value={recent - earlier} suffix=" pp" /> : null} hint={earlier != null ? "Last 3 papers vs the 3 before" : "Across marked papers"} />
        <StatTile label="Papers marked" value={scores.length} hint={scores.length ? `Best ${Math.max(...scores)}% · latest ${scores.at(-1)}%` : "Log a paper to start"} onClick={() => onNavigate("exams")} />
        <StatTile tone="success" label="Skills green" value={items.length ? `${Math.round((green / items.length) * 100)}%` : "—"} hint={items.length ? `${green} of ${count(items.length, "item")}` : "No checklist yet"} onClick={() => onOpenSkills(subject)} />
        <StatTile tone={dueMistakes ? "warning" : "default"} label="Mistakes due" value={dueMistakes} hint={dueMistakes ? "Ready to review now" : "Nothing due"} onClick={dueMistakes ? onReview : undefined} />
      </StatGrid>}

      {overview || completed ? null : <AIOverview area="subject" subject={subject} fingerprint={`${dueMistakes}:${attempts.length}`} />}

      {(!completed || marked.length > 0) && <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel title={subject === "all" ? "All paper marks" : "Marks over time"} description={summary}>
          {points.length > 1 ? (
            <ChartContainer config={{ score: { label: "Mark", color: "var(--primary)" } }} className="aspect-auto h-56 w-full" role="img" aria-label={summary}>
              <AreaChart data={points} margin={{ left: 0, right: 8, top: 8, bottom: 0 }} accessibilityLayer>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="index" tick={{ fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} tickMargin={8} minTickGap={32} tickFormatter={(index: number) => points[index]?.date ?? ""} />
                <YAxis domain={[(min: number) => Math.max(0, Math.floor(min / 10) * 10 - 10), 100]} tick={{ fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} width={40} tickFormatter={(value) => `${value}%`} />
                <ChartTooltip content={({ active, payload }) => {
                  if (!active || !payload?.length) return null
                  const point = payload[0].payload as (typeof points)[number]
                  return <div className="rounded-lg border bg-popover p-3 text-xs text-popover-foreground shadow-md"><p className="font-medium">{point.title}</p><p className="text-muted-foreground">{point.date} · {point.score}%</p></div>
                }} />
                <Area type="monotone" dataKey="score" stroke="var(--color-score)" strokeWidth={2} fill="var(--color-score)" fillOpacity={0.08} dot={{ r: 3, fill: "var(--color-score)" }} activeDot={{ r: 5 }} animationDuration={500} />
              </AreaChart>
            </ChartContainer>
          ) : <EmptyState icon={ChartLine} title={points.length ? "One marked paper so far" : "No marked papers yet"} description={completed ? undefined : points.length ? "Log one more marked paper to see how your marks change over time." : "Log two marked papers to see how your marks change over time."} action={!completed && <Button size="sm" onClick={onLogExam}>Log a paper<ArrowRight data-icon="inline-end" /></Button>} />}
        </Panel>

        <Panel flush title="Recent attempts" action={marked.length ? <Button variant="ghost" size="sm" onClick={() => onNavigate("exams")}>View all attempts<ArrowRight data-icon="inline-end" /></Button> : undefined}>
          {marked.length ? <ul>{marked.toReversed().slice(0, 5).map((attempt) => (
            <li key={attempt.id} className="border-b border-border last:border-b-0">
              <button type="button" className="focal-row-action flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:px-5" onClick={() => onOpenAttempt(attempt.id)}>
                <span className="min-w-0 flex-1">
                  <span className="block break-words font-medium sm:truncate">{attempt.title || `${attempt.provider} ${attempt.examYear} ${attempt.paper}`}</span>
                  <span className="block truncate text-xs text-muted-foreground">{shortDate(attempt.completedAt)} · {attempt.rawScore}/{attempt.rawMax}</span>
                </span>
                <Meter value={percent(attempt)} className="hidden w-16 sm:block" />
                <span className="w-10 shrink-0 text-right font-semibold tabular-nums">{percent(attempt)}%</span>
              </button>
            </li>
          ))}</ul> : <EmptyState icon={FileText} title="No attempts yet" description="Your recent papers and marks will show up here." />}
        </Panel>
      </div>}

      {sacs && (report || sacs.completed > 0) && (
        <div className={report && sacs.completed > 0 ? "grid min-w-0 gap-5 lg:grid-cols-2" : "min-w-0"}>
          {report && <ScalingChart report={report} score={score} scaled={scaled} />}
          {sacs.completed > 0 && <SacResultsChart records={data.sacRecords} />}
        </div>
      )}

      {!completed && <Panel flush id="subjects-skills" title="Skills" description="Jump straight to the items that need practice" action={checklists.length ? <Button variant="ghost" size="sm" onClick={() => onOpenSkills(subject)}>Open checklist<ArrowRight data-icon="inline-end" /></Button> : undefined}>
        {checklists.length ? (
          <ul>
            {checklists.map(({ name, total, green, amber, red, recheck, unrated }) => (
              <li key={name} className="flex flex-wrap items-center gap-x-5 gap-y-3 border-b border-border px-4 py-3 last:border-b-0 sm:px-5">
                <Ring value={green / total} size={52} tone="var(--success)"><span className="text-xs font-semibold tabular-nums">{Math.round((green / total) * 100)}%</span></Ring>
                <div className="min-w-48 flex-1">
                  <h3 className="truncate text-sm font-medium">{name}</h3>
                  <p className="text-xs text-muted-foreground tabular-nums">{green} of {count(total, "item")} rated green</p>
                  <span aria-hidden className="mt-2 flex h-1.5 gap-0.5 overflow-hidden rounded-full">
                    {([[green, "bg-success"], [amber, "bg-warning"], [red, "bg-destructive"], [unrated, "bg-muted"]] as const).map(([amount, tone]) => amount ? <span key={tone} className={`focal-grow ${tone}`} style={{ flexGrow: amount }} /> : null)}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {([["red", red, "red"], ["recheck", recheck, "to re-check"], ["unrated", unrated, "unrated"]] as const).map(([filter, matching, label]) => matching > 0 ? (
                    <Button key={filter} variant="secondary" size="sm" aria-label={`${matching} ${label} for ${name}`} onClick={() => onOpenSkills(name, filter)}>{matching} {label}</Button>
                  ) : null)}
                  {red + amber + recheck + unrated === 0 ? <span className="inline-flex items-center gap-1 text-xs text-success"><CircleCheck aria-hidden className="size-4" />All green</span> : null}
                  {subject === "all" ? <Button variant="outline" size="sm" aria-label={`Open checklist for ${name}`} onClick={() => onOpenSkills(name)}>Open<ArrowRight data-icon="inline-end" /></Button> : null}
                </div>
              </li>
            ))}
          </ul>
        ) : <EmptyState icon={ListChecks} title="No skill checklist yet" description="Add a skill or import a checklist, then rate each one red, amber, or green." action={<Button size="sm" onClick={() => onOpenSkills(subject)}>Open Skills<ArrowRight data-icon="inline-end" /></Button>} />}
      </Panel>}
    </div>
  )

  if (overview) return (
    <WorkspacePage>
      <PageHeader title="Subjects">
        {(!blank || showCompleted) && <Button variant="outline" aria-label="Manage subjects" onClick={onManage}><Settings2 />Manage<span className="max-sm:sr-only"> subjects</span></Button>}
        {showCompleted ? <Button onClick={() => setAction({ kind: "add" })}><Plus />Add completed</Button> : !blank && studyLinks}
      </PageHeader>
      <Tabs value={showCompleted ? "completed" : "current"} onValueChange={(value) => onShowCompleted(value === "completed")}>
        <TabsList variant="line" className="w-full" aria-label="Subject status">
          <TabsTrigger value="current">Current <span className="tabular-nums">{subjects.length}</span></TabsTrigger>
          <TabsTrigger value="completed">Completed <span className="tabular-nums">{completedSubjects.length}</span></TabsTrigger>
        </TabsList>
        <TabsContent value="current">
          {subjects.length > 0 && <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="focal-section-title">My subjects</h2>
            <Button size="sm" variant="outline" onClick={() => setAction({ kind: "batch" })}><GraduationCap />Finish a year</Button>
          </div>}
          {blank
            ? <EmptyState icon={GraduationCap} title="No current subjects" description={completedSubjects.length ? "Add a subject or resume one from Completed." : "Add your first subject to keep papers, assessments and skills together."} action={<Button onClick={onManage}><Plus />Add subject</Button>} />
            : results}
        </TabsContent>
        <TabsContent value="completed">
          {completedSubjects.length
            ? <CompletedSubjects data={manager.data} onAction={setAction} onOpen={onChoose} showResults />
            : <EmptyState icon={GraduationCap} title="No completed subjects" description="Finish a current subject or add a previous result to see it here." />}
        </TabsContent>
      </Tabs>
      {dialog}
    </WorkspacePage>
  )

  return (
    <WorkspacePage>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={() => { onChoose("all"); onShowCompleted(completed) }}>
          <ArrowRight className="rotate-180" />{completed ? "Completed subjects" : "All subjects"}
        </Button>
        {completed ? <span className="flex items-center gap-2 text-sm font-medium"><GraduationCap className="size-4" />Completed in {year}</span>
          : <Button variant="outline" size="sm" onClick={() => setAction({ kind: "finish", subject })}><CircleCheck />Mark completed</Button>}
      </div>
      <PageHeader title={subject} description={completed ? undefined : summary}>
        {completed ? <>
          <Button variant="outline" onClick={() => onNavigate("progress")}><ChartLine />Study history</Button>
          <Button variant="outline" onClick={() => setAction({ kind: "resume", subject })}><RotateCcw />Resume</Button>
          <Button onClick={() => setAction({ kind: "edit", subject })}><Pencil />Edit result</Button>
        </> : studyLinks}
      </PageHeader>
      {results}
      {dialog}
    </WorkspacePage>
  )
}
