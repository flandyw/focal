import { workspaceKey } from "../lib/workspace"
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import { CalendarClock, CircleCheck, Clock3, MoreHorizontal, Pencil, Play, Plus, Trash2 } from "lucide-react"
import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts"
import { NativeSelect, NativeSelectOption } from "./ui/native-select"
import { SacSheet } from "./sac-sheet"
import { SacTimer } from "./sac-timer"
import { PageHeader } from "./page-header"
import { Delta, Meter, StatGrid, StatTile } from "./workspace-layout"
import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card"
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, type ChartConfig } from "./ui/chart"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "./ui/dropdown-menu"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "./ui/empty"
import { Input } from "./ui/input"
import { Label } from "./ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs"
import { sacDay, buildSacSubjectStats, computeSacStats, getUpcomingSacs, isCompletedSac, sacPercentage, validateSac, type SacRecord } from "../lib/sac"
import type { SacTimerSession } from "../lib/ongoing-timers"
import { useTickingNow } from "../hooks/use-ticking-now"
import { localDate } from "../lib/local-date"
import { getSubjectColor } from "../lib/progress-chart-theme"
import { sameStudySubject, studySubjectId, subjectKey } from "../lib/studySubjects.js"

type SacPageProps = {
  openTimerRequest?: number
  /** Set when the page is filtered to one subject, so its empty state doesn't claim there are no SACs at all. */
  scopedSubject?: string
  records: SacRecord[]
  subjects: string[]
  preferredSubjects: string[]
  activeTimer?: SacTimerSession
  onTimerChange: (session: SacTimerSession | undefined) => void
  onSave: (record: SacRecord) => void
  onDelete: (record: SacRecord) => void
}

const sacStatusLabels = { all: "All statuses", upcoming: "Upcoming", awaiting: "Awaiting result", completed: "Completed" }
const sacStatusOptions = Object.entries(sacStatusLabels).map(([value, label]) => ({ value, label }))

function sacStatus(record: SacRecord, today: string) {
  return isCompletedSac(record) ? "completed" : sacDay(record.scheduledAt) < today ? "awaiting" : "upcoming"
}

function formatDate(value: string) {
  const day = sacDay(value)
  if (!day) return "Date unavailable"
  return new Date(`${day}T00:00:00`).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })
}

function formatDuration(seconds: number) {
  if (seconds > 0 && seconds < 60) return `${Math.round(seconds)}s`
  const total = Math.round(seconds / 60)
  const hours = Math.floor(total / 60)
  return hours ? `${hours}h ${total % 60}m` : `${total}m`
}

function daysUntil(value: string) {
  const day = sacDay(value)
  return day ? Math.round((Date.parse(day) - Date.parse(localDate(new Date()))) / 86_400_000) : 0
}

function SacStatsRow({ records, today }: { records: SacRecord[]; today: string }) {
  const stats = useMemo(() => computeSacStats(records, today), [records, today])
  return (
    <StatGrid>
      <StatTile tone="success" label="Completed SACs" value={stats.completed} hint={`${stats.upcoming} upcoming · ${stats.total} tracked`} />
      <StatTile label="Weighted average" value={stats.average === null ? "—" : `${stats.average.toFixed(1)}%`} delta={stats.trend !== null && Math.abs(stats.trend) >= 0.5 ? <Delta value={Number(stats.trend.toFixed(1))} suffix=" pp" /> : null} hint={stats.trend === null ? "Weighted by SAC weighting" : "First result to latest"} />
      <StatTile label="Best result" value={stats.best === null ? "—" : `${stats.best.toFixed(1)}%`} hint="Strongest completed assessment" />
      <StatTile label="Timed work" value={stats.totalTimedSeconds ? formatDuration(stats.totalTimedSeconds) : "—"} hint="Recorded by the SAC timer" />
    </StatGrid>
  )
}

function SacTrend({ records }: { records: SacRecord[] }) {
  // One line per subject: a single line joining Methods to English results reads as a trend that isn't there.
  const { points, keys, config } = useMemo(() => {
    const completed = records.filter((record) => isCompletedSac(record) && sacDay(record.completedAt ?? record.scheduledAt)).toSorted((a, b) => (a.completedAt ?? a.scheduledAt).localeCompare(b.completedAt ?? b.scheduledAt))
    // Group as subject scoping does (`sameStudySubject`), so "chemistry" and "Chemistry" share one line.
    const labels = new Map<string, string>()
    for (const record of completed) if (!labels.has(subjectKey(record.subject))) labels.set(subjectKey(record.subject), record.subject)
    const keyFor = new Map([...labels.keys()].map((id, index) => [id, `subject${index}`]))
    const config: ChartConfig = Object.fromEntries([...labels.values()].map((subject, index) => [`subject${index}`, { label: subject, color: getSubjectColor(studySubjectId(subject)) }]))
    const points = completed.map((record) => ({
      id: record.id,
      timestamp: new Date(`${sacDay(record.completedAt ?? record.scheduledAt)}T00:00:00`).getTime(),
      date: formatDate(record.completedAt ?? record.scheduledAt),
      percentage: sacPercentage(record)!,
      [keyFor.get(subjectKey(record.subject))!]: sacPercentage(record)!,
      subject: record.subject,
      provider: record.provider,
      title: record.title,
      sacNumber: record.sacNumber,
      score: record.score,
      maxScore: record.maxScore,
    }))
    return { points, keys: [...keyFor.values()], config }
  }, [records])
  // Same weighting as the Weighted average tile, so the two numbers agree.
  const average = useMemo(() => computeSacStats(records).average ?? 0, [records])
  const summary = points.length < 2 ? `${points.length} completed SAC result.` : keys.length > 1 ? `${points.length} results across ${keys.length} subjects. Each line tracks one subject.` : `${points.length} results, from ${points[0].percentage.toFixed(0)}% to ${points.at(-1)!.percentage.toFixed(0)}%.`
  return (
    <Card className="min-w-0">
      <CardHeader><CardTitle>SAC performance</CardTitle><CardDescription>{points.length ? summary : "Complete a SAC to start charting results over time."}</CardDescription></CardHeader>
      <CardContent>
        {points.length ? <ChartContainer config={config} className="h-72 w-full aspect-auto" role="img" aria-label={summary}>
          <LineChart data={points} margin={{ left: 4, right: 8, top: 12, bottom: 4 }} accessibilityLayer>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="timestamp" type="number" domain={([min, max]: readonly [number, number]) => min === max ? [min - 43_200_000, max + 43_200_000] : [min, max]} ticks={points.length > 0 && points[0].timestamp === points.at(-1)?.timestamp ? [points[0].timestamp] : undefined} scale="time" tickLine={false} axisLine={false} minTickGap={32} tickFormatter={(value) => new Date(value).toLocaleDateString("en-AU", { day: "numeric", month: "short" })} />
            <YAxis domain={[0, 100]} tickLine={false} axisLine={false} width={42} tickFormatter={(value) => `${value}%`} />
            {points.length >= 2 && keys.length === 1 ? <ReferenceLine y={average} stroke="var(--color-subject0)" strokeDasharray="4 4" label={{ value: `Avg ${average.toFixed(1)}%`, position: "insideTopRight", fontSize: 10, fill: "var(--muted-foreground)" }} /> : null}
            <ChartTooltip content={({ active, payload }) => {
              if (!active || !payload?.length) return null
              const point = payload[0].payload as (typeof points)[number]
              return <div className="min-w-48 rounded-lg border bg-popover p-3 text-xs text-popover-foreground shadow-md"><p className="font-medium">{point.title}</p><p className="text-muted-foreground">{point.subject} · {point.provider}{point.sacNumber ? ` · SAC ${point.sacNumber}` : ""} · {point.date}</p><p className="mt-1.5 font-mono font-medium tabular-nums">{point.score}/{point.maxScore} · {point.percentage.toFixed(1)}%</p></div>
            }} />
            {keys.length > 1 ? <ChartLegend content={<ChartLegendContent />} /> : null}
            {keys.map((key) => <Line key={key} type="monotone" dataKey={key} stroke={`var(--color-${key})`} strokeWidth={2.5} connectNulls dot={{ r: 4, fill: `var(--color-${key})` }} activeDot={{ r: 6 }} isAnimationActive={false} />)}
          </LineChart>
        </ChartContainer> : <div className="rounded-md border bg-muted/30 px-4 py-10 text-center text-sm text-muted-foreground">No completed SAC results yet.</div>}
      </CardContent>
    </Card>
  )
}

function AwaitingSacRow({ record, onSave, onEdit }: { record: SacRecord; onSave: (record: SacRecord) => void; onEdit: () => void }) {
  const [score, setScore] = useState("")
  const [maxScore, setMaxScore] = useState("")
  const [error, setError] = useState<string | null>(null)
  const errorId = `sac-result-error-${record.id}`
  const invalid = error ? { "aria-invalid": true, "aria-describedby": errorId } : {}

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const result = { ...record, score: score.trim() === "" ? undefined : Number(score), maxScore: maxScore.trim() === "" ? undefined : Number(maxScore) }
    const validationError = result.score === undefined && result.maxScore === undefined ? "Enter your mark and the maximum." : validateSac(result)
    if (validationError) return setError(validationError)
    onSave({ ...result, completedAt: record.scheduledAt, updatedAt: new Date().toISOString() })
  }

  return (
    <li className="grid gap-2 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{record.title}</p>
          <p className="text-xs text-muted-foreground">{record.subject} · {record.provider}{record.sacNumber ? ` · SAC ${record.sacNumber}` : ""} · {formatDate(record.scheduledAt)}{sacDay(record.scheduledAt) && ` · ${-daysUntil(record.scheduledAt)}d ago`}</p>
        </div>
        <form className="flex flex-wrap items-center gap-2" onSubmit={submit} onChange={() => setError(null)} aria-label={`Result for ${record.title}`}>
          <Input className="w-20 tabular-nums" inputMode="decimal" type="number" min={0} step="any" value={score} onChange={(event) => setScore(event.target.value)} placeholder="Mark" aria-label={`Mark for ${record.title}`} {...invalid} />
          <span className="text-sm text-muted-foreground" aria-hidden="true">/</span>
          <Input className="w-20 tabular-nums" inputMode="decimal" type="number" min={0} step="any" value={maxScore} onChange={(event) => setMaxScore(event.target.value)} placeholder="Max" aria-label={`Maximum mark for ${record.title}`} {...invalid} />
          <Button size="sm" type="submit"><CircleCheck />Save</Button>
          <Button size="sm" variant="ghost" type="button" onClick={onEdit}><Pencil />Details</Button>
        </form>
      </div>
      {error ? <p id={errorId} role="alert" className="text-xs text-destructive sm:text-right">{error}</p> : null}
    </li>
  )
}

function SacMarkTarget({ records, pending }: { records: SacRecord[]; pending: SacRecord[] }) {
  const [id, setId] = useState<string | null>(null)
  const [target, setTarget] = useState("")
  const [maximum, setMaximum] = useState("")
  const options = pending.map((record) => ({ value: record.id, label: `${record.title} · ${record.subject} · ${formatDate(record.scheduledAt)}` }))
  const assessment = pending.find((record) => record.id === id)
  const year = assessment && sacDay(assessment.scheduledAt).slice(0, 4)
  const completed = assessment ? records.filter((record) => sameStudySubject(record.subject, assessment.subject) && sacDay(record.scheduledAt).startsWith(`${year}-`) && isCompletedSac(record)) : []
  const validTarget = target !== "" && Number(target) >= 0 && Number(target) <= 100
  const maxMark = Number(maximum)
  const validMax = Number.isSafeInteger(maxMark) && maxMark > 0
  let result = "Enter a target percentage and a whole maximum mark to see the result."
  if (assessment && validTarget && validMax) {
    const goal = Number(target)
    const weight = assessment.weighting ?? 1
    const gap = completed.reduce((sum, record) => sum + (goal - sacPercentage(record)!) * (record.weighting ?? 1), 0)
    const needed = Math.max(0, Math.ceil(Number(((goal + gap / weight) / 100 * maxMark).toFixed(9))))
    result = needed > maxMark ? `Even ${maxMark}/${maxMark} would not reach ${goal}%.` : `You need at least ${needed}/${maxMark} to reach ${goal}%.`
  }

  return (
    <Card className="w-full max-w-xl">
      <CardHeader>
        <CardTitle>SAC mark target</CardTitle>
        <CardDescription>Find the mark you need on one SAC to reach a target weighted average. This is based on your logged marks, not a VCAA moderation or study score estimate.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {options.length ? <>
          <div className="grid min-w-0 gap-1.5">
            <Label htmlFor="sac-target-record">SAC without a result</Label>
            <Select items={options} value={assessment?.id ?? null} onValueChange={(value) => { setId(value); setMaximum("") }}>
              <SelectTrigger id="sac-target-record" className="w-full min-w-0"><SelectValue placeholder="Choose a SAC" /></SelectTrigger>
              <SelectContent>{options.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {assessment ? <>
            <p className="text-sm text-muted-foreground">Using {completed.length} completed {assessment.subject} {completed.length === 1 ? "result" : "results"} from {year}. SACs without a saved weighting count as 1; this SAC counts as {assessment.weighting ?? 1}.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="sac-target-percent">Target average (%)</Label>
                <Input id="sac-target-percent" type="number" inputMode="decimal" min={0} max={100} step="any" value={target} aria-invalid={target !== "" && !validTarget || undefined} onChange={(event) => setTarget(event.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="sac-target-maximum">Maximum mark</Label>
                <Input id="sac-target-maximum" type="number" inputMode="numeric" min={1} step={1} value={maximum} aria-invalid={maximum !== "" && !validMax || undefined} onChange={(event) => setMaximum(event.target.value)} />
              </div>
            </div>
            <p role="status" className="rounded-md border bg-muted/30 px-3 py-2 text-sm tabular-nums">{result}</p>
          </> : null}
        </> : <p className="text-sm text-muted-foreground">Plan a SAC without entering a result to use the calculator.</p>}
      </CardContent>
    </Card>
  )
}

export function SacPage({ openTimerRequest = 0, scopedSubject, records, subjects, preferredSubjects, activeTimer, onTimerChange, onSave, onDelete }: SacPageProps) {
  const [tab, setTab] = useState<"overview" | "timer" | "mark-target">(() => {
    if (activeTimer || openTimerRequest) return "timer"
    try { return sessionStorage.getItem(workspaceKey("examtrack.sac-timer")) ? "timer" : "overview" } catch { return "overview" }
  })
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- an alert for the running timer was tapped while this page was open
    if (openTimerRequest) setTab("timer")
  }, [openTimerRequest])
  const [sheetOpen, setSheetOpen] = useState(false)
  const [editing, setEditing] = useState<SacRecord | null>(null)
  const [timerRecord, setTimerRecord] = useState<SacRecord | null>(null)
  const [statusFilter, setStatusFilter] = useState("all")
  const [search, setSearch] = useState("")
  const searchInput = useRef<HTMLInputElement>(null)
  const query = search.trim().toLowerCase()
  const today = localDate(useTickingNow())
  const visibleRecords = useMemo(() => {
    const terms = query ? query.split(/\s+/) : []
    return records.filter((record) => {
      if (statusFilter !== "all" && sacStatus(record, today) !== statusFilter) return false
      if (!terms.length) return true
      const fields = [record.title, record.subject, record.sacNumber && `SAC ${record.sacNumber}`, record.areaOfStudy].join(" ").toLowerCase()
      return terms.every((term) => fields.includes(term))
    }).toSorted((a, b) => sacDay(b.scheduledAt).localeCompare(sacDay(a.scheduledAt)))
  }, [records, statusFilter, query, today])
  const upcoming = useMemo(() => getUpcomingSacs(records, today), [records, today])
  const awaiting = useMemo(() => records.filter((record) => !isCompletedSac(record) && sacDay(record.scheduledAt) < today).toSorted((a, b) => sacDay(b.scheduledAt).localeCompare(sacDay(a.scheduledAt))), [records, today])
  const subjectStats = useMemo(() => buildSacSubjectStats(records, today), [records, today])
  const allSubjects = useMemo(() => [...new Set([...subjects, ...records.map((record) => record.subject)])], [records, subjects])

  function startTimer(record?: SacRecord) {
    setTimerRecord(record ?? null)
    setTab("timer")
  }

  function save(record: SacRecord) {
    onSave(record)
    setEditing(null)
  }

  return (
    <div className="grid min-w-0 grid-cols-1 gap-5 lg:gap-6">
      <PageHeader title="Assessments">
        {activeTimer && <Button variant="outline" onClick={() => setTab("timer")}><Clock3 />{activeTimer.pausedAt ? "Timer paused" : "Timer running"}</Button>}
        {!activeTimer && records.length > 0 && tab !== "timer" && <Button variant="outline" onClick={() => startTimer()}><Clock3 />Start timer</Button>}
        {(records.length > 0 || tab !== "overview") && <Button onClick={() => { setEditing(null); setSheetOpen(true) }}><Plus />Add SAC</Button>}
      </PageHeader>
      <Tabs value={tab} onValueChange={(value) => setTab(value as typeof tab)}>
        <TabsList className="max-sm:w-full max-sm:[&>button]:flex-1">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="timer" className="gap-1.5">Timer{activeTimer ? <span aria-hidden className={activeTimer.pausedAt ? "size-1.5 rounded-full bg-muted-foreground" : "size-1.5 rounded-full bg-primary"} /> : null}</TabsTrigger>
          <TabsTrigger value="mark-target">Mark target</TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="mt-4 grid gap-5">
          {records.length ? <>
            {upcoming.length > 0 && <section className="overflow-hidden rounded-xl border bg-card">
              <h2 className="focal-section-title px-5 pt-5 pb-3">Coming up</h2>
              <ol className="divide-y">{upcoming.slice(0,6).map((record,index) => {
                const remaining = daysUntil(record.scheduledAt)
                const date = new Date(sacDay(record.scheduledAt) + "T12:00:00")
                return <li key={record.id} className="flex flex-wrap items-center gap-3 px-4 py-4 first:bg-muted/50 sm:gap-5 sm:px-5">
                  <time dateTime={record.scheduledAt} title={formatDate(record.scheduledAt)} className="grid w-12 shrink-0 place-items-center rounded-lg border bg-card py-1 text-xs font-medium ">
                    {date.toLocaleDateString("en-AU",{month:"short"})}<strong className="text-xl leading-tight">{date.getDate()}</strong>
                  </time>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold wrap-anywhere">{record.title}</h3>
                    <p className="text-sm text-muted-foreground">{record.subject} · {record.durationMinutes} min · Unit {record.unit}</p>
                    <p className="text-xs text-muted-foreground">{[record.provider,record.sacNumber && "SAC "+record.sacNumber,record.areaOfStudy].filter(Boolean).join(" · ")}</p>
                    {record.notes && <p className="line-clamp-2 text-xs wrap-anywhere" title={record.notes}>{record.notes}</p>}
                  </div>
                  <Badge variant={remaining<=7?"secondary":"outline"}>{remaining===0?"Today":remaining===1?"Tomorrow":remaining+" days"}</Badge>
                  <div className="flex flex-wrap gap-2 max-sm:w-full">
                    {!activeTimer && <Button variant={index===0?"default":"outline"} size="sm" onClick={() => startTimer(record)}><Play />Start timer</Button>}
                    <Button variant="ghost" size="sm" onClick={() => {setEditing(record);setSheetOpen(true)}}><Pencil />Edit</Button>
                  </div>
                </li>
              })}</ol>
              {upcoming.length>6 && <a href="#all-sacs-title" className="block p-4 text-sm text-primary">See all assessments</a>}
            </section>}
            <SacStatsRow records={records} today={today} />
            {awaiting.length ? <Card><CardHeader><CardTitle>Awaiting results <span className="text-muted-foreground tabular-nums">{awaiting.length}</span></CardTitle><CardDescription>Enter a mark or open Details to add weighting and notes.</CardDescription></CardHeader><CardContent><ul className="divide-y rounded-lg border">{awaiting.map((record) => <AwaitingSacRow key={record.id} record={record} onSave={onSave} onEdit={() => { setEditing(record); setSheetOpen(true) }} />)}</ul></CardContent></Card> : null}
            {records.some(isCompletedSac) && (<div className="grid gap-5 lg:grid-cols-3"><div className="min-w-0 lg:col-span-2"><SacTrend records={records} /></div><Card><CardHeader><CardTitle>Subjects</CardTitle></CardHeader><CardContent><ul className="grid gap-4">{subjectStats.map((entry) => <li key={entry.subject} className="grid gap-1.5"><div className="flex items-baseline justify-between gap-3"><p className="truncate text-sm font-medium">{entry.subject}</p><span className="text-sm font-semibold tabular-nums">{entry.average === null ? "—" : `${entry.average.toFixed(1)}%`}</span></div><Meter value={entry.average ?? 0} /><p className="text-xs text-muted-foreground">{entry.completed} completed · {entry.upcoming} upcoming</p></li>)}</ul></CardContent></Card></div>)}
            <section aria-labelledby="all-sacs-title" className="grid min-w-0 grid-cols-1 gap-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 id="all-sacs-title" className="text-lg font-semibold">All SACs</h2>
                  <p className="text-sm text-muted-foreground" role="status">{statusFilter === "all" && !query ? "Upcoming plans and completed results in one place." : `Showing ${visibleRecords.length} of ${records.length} SACs.`}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Label htmlFor="sac-search">Search SACs</Label>
                  <Input id="sac-search" ref={searchInput} type="search" className="w-44" value={search} onChange={(event) => setSearch(event.target.value)} />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Label htmlFor="sac-status-filter">Filter by status</Label>
                  <Select items={sacStatusOptions} value={statusFilter} onValueChange={(value) => setStatusFilter(value ?? "all")}>
                    <SelectTrigger id="sac-status-filter" className="w-36"><SelectValue /></SelectTrigger>
                    <SelectContent>{sacStatusOptions.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </div>
              {visibleRecords.length ? <div className="overflow-hidden rounded-lg border bg-card">
                <Table>
                  <TableHeader><TableRow><TableHead>SAC</TableHead><TableHead>Date</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Result</TableHead><TableHead className="text-right">Timing</TableHead><TableHead className="w-12"><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
                  <TableBody>{visibleRecords.map((record) => {
                    const percentage = sacPercentage(record)
                    const status = sacStatus(record, today)
                    return <TableRow key={record.id}>
                      <TableCell>
                        <button type="button" className="rounded-xs text-left font-medium hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" onClick={() => { setEditing(record); setSheetOpen(true) }}>{record.title}</button>
                        <div className="text-xs text-muted-foreground">{record.subject} · {record.provider}{record.sacNumber ? ` · SAC ${record.sacNumber}` : ""} · Unit {record.unit}{record.areaOfStudy ? ` · ${record.areaOfStudy}` : ""}</div>
                        {record.notes ? <p className="max-w-80 truncate text-xs text-muted-foreground italic" title={record.notes}>{record.notes}</p> : null}
                      </TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums">{formatDate(record.scheduledAt)}</TableCell>
                      <TableCell><Badge variant={status === "completed" ? "success" : status === "awaiting" ? "secondary" : "outline"}>{sacStatusLabels[status]}</Badge></TableCell>
                      <TableCell className="text-right tabular-nums">{percentage === null ? "—" : <><div className="font-medium">{percentage.toFixed(1)}%</div><div className="text-xs text-muted-foreground">{record.score}/{record.maxScore}</div><Meter value={percentage} className="ml-auto mt-1 w-16" /></>}</TableCell>
                      <TableCell className="whitespace-nowrap text-right text-sm tabular-nums">{record.timing ? <><div>{formatDuration(record.timing.actualSeconds)}</div>{record.timing.overtimeSeconds ? <div className="text-xs text-destructive">+{formatDuration(record.timing.overtimeSeconds)} over</div> : null}</> : `${record.durationMinutes} min planned`}</TableCell>
                      <TableCell>
                        <DropdownMenu>
                          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" />}><MoreHorizontal /><span className="sr-only">Actions for {record.title}</span></DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {status === "upcoming" && !activeTimer ? <DropdownMenuItem onClick={() => startTimer(record)}><Play />Start timer</DropdownMenuItem> : null}
                            <DropdownMenuItem onClick={() => { setEditing(record); setSheetOpen(true) }}><Pencil />{status === "awaiting" ? "Enter result" : "Edit SAC"}</DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="destructive" onClick={() => onDelete(record)}><Trash2 />Delete SAC</DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  })}</TableBody>
                </Table>
              </div> : <div className="grid justify-items-center gap-3 rounded-lg border px-4 py-8">
                <p className="text-sm text-muted-foreground">{query ? "No SACs match your search." : "No SACs with this status."}</p>
                {query ? <Button variant="outline" size="sm" onClick={() => { setSearch(""); searchInput.current?.focus() }}>Clear search</Button>
                  : <Button variant="outline" size="sm" onClick={() => setStatusFilter("all")}>Show all SACs</Button>}
              </div>}
            </section>
          </> : <Empty className="min-h-[24rem] border"><EmptyHeader><EmptyMedia variant="icon"><CalendarClock /></EmptyMedia><EmptyTitle>{scopedSubject ? `No ${scopedSubject} SACs yet` : "Track your first SAC"}</EmptyTitle><EmptyDescription>Plan an assessment to see it on your calendar, or log a result to track your marks. Use the timer for a practice run.</EmptyDescription></EmptyHeader><EmptyContent><div className="flex flex-wrap justify-center gap-2">{!activeTimer && <Button variant="outline" onClick={() => startTimer()}><Clock3 />Start timer</Button>}<Button onClick={() => setSheetOpen(true)}><Plus />Add SAC</Button></div></EmptyContent></Empty>}
        </TabsContent>
        <TabsContent value="timer" className="mt-4 grid gap-4">
          {!activeTimer && (upcoming.length > 0 || awaiting.length > 0) && <Label className="grid min-w-0 gap-2">Use a planned SAC
            <NativeSelect value={timerRecord?.id ?? ""} onChange={(event) => startTimer(records.find((record) => record.id === event.target.value))}>
              <NativeSelectOption value="">Enter my own details</NativeSelectOption>
              {[...upcoming, ...awaiting].map((record) => <NativeSelectOption key={record.id} value={record.id}>{record.title} · {record.subject} · {formatDate(record.scheduledAt)}</NativeSelectOption>)}
            </NativeSelect>
          </Label>}
          <SacTimer key={timerRecord?.id ?? "manual"} records={records} subjects={allSubjects} preferredSubjects={preferredSubjects} scopedSubject={scopedSubject} initialRecord={timerRecord} activeSession={activeTimer} onSessionChange={onTimerChange} onSave={(record) => { save(record); setTimerRecord(null); setTab("overview") }} /></TabsContent>
        <TabsContent value="mark-target" className="mt-4"><SacMarkTarget records={records} pending={[...upcoming, ...awaiting]} /></TabsContent>
      </Tabs>
      {sheetOpen ? <SacSheet open subjects={allSubjects} preferredSubjects={preferredSubjects} scopedSubject={scopedSubject} initialRecord={editing} onOpenChange={(open) => { setSheetOpen(open); if (!open) setEditing(null) }} onSave={save} /> : null}
    </div>
  )
}
