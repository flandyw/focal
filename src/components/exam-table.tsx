import { Fragment, lazy, Suspense, useDeferredValue, useEffect, useMemo, useState } from "react"
import { ChevronDown, ChevronUp, ChevronsUpDown, CircleAlert, MoreHorizontal } from "lucide-react"
import { useRoutine } from "../lib/routines"
import { SavedView } from "./saved-view"
import { Checkbox } from "./ui/checkbox"
import { Label } from "./ui/label"
import { Alert, AlertDescription, AlertTitle } from "./ui/alert"
import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "./ui/dropdown-menu"
import { Input } from "./ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select"
import { Skeleton } from "./ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table"
import { analyseAttempt, findAttemptReferenceForYear, formatOrdinal, type AssessmentReference, type ExamAttempt, type Mistake } from "../lib/exam-data"
import { compareExamRows, type ExamSortKey, type SortDirection } from "../lib/exam-sort"
import { getExamIdFromHash, getExamTarget } from "../lib/exam-target"
import { formatTimer } from "../lib/exam-timer"
import { unloggedMistakes } from "../lib/marking"
import { count } from "../lib/utils"
import { useMinWidth } from "../hooks/use-mobile"
import { RetakeComparison } from "./retake-comparison"

const SORT_LABELS: Record<ExamSortKey, string> = { completedAt: "Date completed", examYear: "Exam year", mark: "Mark", result: "Result", comparison: "VCAA comparison" }

const AttemptDistributionChart = lazy(() =>
  import("./attempt-distribution-chart").then((module) => ({ default: module.AttemptDistributionChart })),
)

function SortableHead({ column, label, sortKey, direction, onSort }: {
  column: ExamSortKey
  label: string
  sortKey: ExamSortKey
  direction: SortDirection
  onSort: (column: ExamSortKey) => void
}) {
  const active = sortKey === column
  return (
    <TableHead aria-sort={active ? (direction === "asc" ? "ascending" : "descending") : "none"}>
      <Button variant="ghost" size="sm" className="-ml-2" onClick={() => onSort(column)}>
        {label}
        {active ? (direction === "asc" ? <ChevronUp /> : <ChevronDown />) : <ChevronsUpDown />}
      </Button>
    </TableHead>
  )
}

export function ExamTable({
  subject,
  attempts,
  mistakes,
  references,
  comparisonYear,
  onComparisonYearChange,
  onEdit,
  onAddMistake,
  onReviewMissedQuestions,
  onDelete,
}: {
  subject?: string
  attempts: ExamAttempt[]
  mistakes: Mistake[]
  references: AssessmentReference[]
  comparisonYear: number
  onComparisonYearChange: (year: number) => void
  onEdit: (attempt: ExamAttempt) => void
  onAddMistake: (attemptId: string) => void
  onReviewMissedQuestions: (attempt: ExamAttempt) => void
  onDelete: (attempt: ExamAttempt) => void
}) {
  const saved = useRoutine("exams")
  const [query, setQuery] = useState(saved?.query ?? "")
  const [hidden, setHidden] = useState(saved?.hidden ?? [])
  useEffect(() => {
    if (saved) document.getElementById("all-exams")?.scrollIntoView({ block: "start" })
  }, [saved])
  const deferredQuery = useDeferredValue(query)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [visibleCount, setVisibleCount] = useState(60)
  const [sort, setSort] = useState<{ key: ExamSortKey, direction: SortDirection }>(saved?.sort ?? { key: "completedAt", direction: "desc" })
  const comparisonYears = useMemo(
    () => [...new Set(references.map((reference) => reference.year))].toSorted((a, b) => b - a),
    [references],
  )
  const analysedRows = useMemo(() => attempts.map((attempt) => {
    const reference = findAttemptReferenceForYear(attempt, references, comparisonYear)
    return { attempt, reference, analysis: analyseAttempt(attempt, reference) }
  }), [attempts, references, comparisonYear])
  const rows = useMemo(() => {
    const terms = deferredQuery.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return analysedRows
      .filter(({ attempt }) => terms.every((term) => `${attempt.title} ${attempt.subject} ${attempt.provider} ${attempt.paper} ${attempt.examYear} ${attempt.completedAt}`.toLowerCase().includes(term)))
      .toSorted((left, right) => compareExamRows(left, right, sort.key, sort.direction))
  },
  [analysedRows, deferredQuery, sort])
  // ponytail: reveal more on demand; virtualise if continuous scrolling is needed.
  const shownRows = rows.slice(0, Math.max(visibleCount, rows.findIndex(({ attempt }) => attempt.id === expandedId) + 1))
  const handleSort = (key: ExamSortKey) => setSort((current) => ({
    key,
    direction: current.key === key && current.direction === "desc" ? "asc" : "desc",
  }))
  const wide = useMinWidth(768)
  const toggle = (id: string) => setExpandedId(expandedId === id ? null : id)
  const formatDate = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })
  const rowMenu = (attempt: ExamAttempt) => (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" />}><MoreHorizontal /><span className="sr-only">Actions for {attempt.title}</span></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {unloggedMistakes(attempt, mistakes).length > 0 && <DropdownMenuItem onClick={() => onReviewMissedQuestions(attempt)}>Review missed questions</DropdownMenuItem>}
        <DropdownMenuItem onClick={() => onEdit(attempt)}>Edit exam</DropdownMenuItem>
        <DropdownMenuItem onClick={() => onAddMistake(attempt.id)}>Log mistake</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={() => onDelete(attempt)}>Delete exam</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
  const details = (attempt: ExamAttempt) => {
    const missed = unloggedMistakes(attempt, mistakes).length
    return (
      <div className="grid gap-5">
        <RetakeComparison key={attempt.id} attempt={attempt} attempts={attempts} />
        {missed > 0 ? <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">{count(missed, "question")} with lost marks not yet in your mistake log.</p>
          <Button size="sm" variant="outline" onClick={() => onReviewMissedQuestions(attempt)}>Review missed questions</Button>
        </div> : null}
        {attempt.timing ? <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">{attempt.timing.actualSeconds !== undefined && <span className="tabular-nums"><span className="text-muted-foreground">Active time</span> {formatTimer(attempt.timing.actualSeconds)}</span>}<span className="tabular-nums"><span className="text-muted-foreground">Writing</span> {formatTimer(attempt.timing.actualWritingSeconds)}</span><span className={`tabular-nums ${attempt.timing.overtimeSeconds ? "text-destructive" : ""}`}><span className="text-muted-foreground">Overtime</span> {formatTimer(attempt.timing.overtimeSeconds)}</span><span className="tabular-nums"><span className="text-muted-foreground">Paused</span> {formatTimer(attempt.timing.pausedSeconds)}</span></div> : null}
        {attempt.questionResults?.length ? <div className="overflow-x-auto rounded-lg border bg-card"><Table><TableHeader><TableRow><TableHead>Item</TableHead><TableHead>Topic</TableHead><TableHead>Confidence</TableHead><TableHead className="text-right">Mark</TableHead></TableRow></TableHeader><TableBody>{attempt.questionResults.map((result) => <TableRow key={result.id}><TableCell className="font-medium">{result.label}</TableCell><TableCell><div>{result.areaOfStudy || "—"}</div>{result.examinerNote ? <div className="max-w-2xl text-xs text-muted-foreground">{result.examinerNote}</div> : null}</TableCell><TableCell className="capitalize">{result.confidence || "—"}</TableCell><TableCell className="text-right tabular-nums">{result.marksAwarded}/{result.maxMarks}</TableCell></TableRow>)}</TableBody></Table></div> : null}
        <Suspense fallback={<Skeleton className="h-64 w-full" />}><AttemptDistributionChart attempt={attempt} references={references} comparisonYear={comparisonYear} /></Suspense>
      </div>
    )
  }
  const yearSelect = (
    <Select value={String(comparisonYear)} onValueChange={(value) => onComparisonYearChange(Number(value))}>
      <SelectTrigger size="sm" className="w-auto border-0 bg-transparent px-1.5 py-0 text-xs font-medium shadow-none hover:bg-muted dark:bg-transparent dark:hover:bg-muted" aria-label="VCAA comparison year">
        <SelectValue>{comparisonYear}</SelectValue>
      </SelectTrigger>
      <SelectContent className="min-w-24">
        {comparisonYears.map((year) => <SelectItem key={year} value={String(year)}>{year}</SelectItem>)}
      </SelectContent>
    </Select>
  )

  useEffect(() => {
    const revealTarget = () => {
      const id = getExamIdFromHash(window.location.hash)
      if (id && attempts.some((attempt) => attempt.id === id)) {
        setQuery("")
        setExpandedId(id)
        // The row may only render once the search clears, after the browser's own anchor jump.
        requestAnimationFrame(() => document.getElementById(getExamTarget(id))?.scrollIntoView({ block: "start" }))
      }
    }
    revealTarget()
    window.addEventListener("hashchange", revealTarget)
    return () => window.removeEventListener("hashchange", revealTarget)
  }, [attempts])

  return (
    <>
      <section id="all-exams" aria-labelledby="all-exams-title" className="grid min-w-0 grid-cols-1 scroll-mt-20 gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="all-exams-title" className="focal-section-title">All exams</h2>
            <p className="max-w-[68ch] text-sm text-muted-foreground text-pretty">{wide ? "Click" : "Tap"} an exam to see its VCAA distribution. Use the menu at the end of a row to edit it or log a mistake.</p>
          </div>
          <SavedView options={{ kind: "exams", subject: subject ?? "all", query, comparisonYear, sort, hidden }}
            summary={[query.trim() && `“${query}”`, `${SORT_LABELS[sort.key]} · ${sort.direction === "asc" ? "ascending" : "descending"}`, `VCAA ${comparisonYear}`, hidden.length && `Hidden columns · ${hidden.map((id) => SORT_LABELS[id]).join(", ")}`].filter(Boolean).join(" · ")} />
          <Input type="search" className="w-full sm:w-80" aria-label="Search exams" placeholder="Search exams…" value={query} onChange={(event) => { setQuery(event.target.value); setVisibleCount(60) }} />
        </div>
        {wide && <details>
          <summary className="w-fit cursor-pointer text-sm font-medium">Columns{hidden.length > 0 ? ` · ${hidden.length} hidden` : ""}</summary>
          <div className="mt-3 flex flex-wrap gap-4">{(["completedAt", "mark", "comparison"] as const).map((key) =>
            <Label key={key} className="flex items-center gap-2">
              <Checkbox checked={!hidden.includes(key)} onCheckedChange={(show) => {
                setHidden(show ? hidden.filter((id) => id !== key) : [...hidden, key])
                if (!show && sort.key === key) setSort({ key: "examYear", direction: "desc" })
              }} />{SORT_LABELS[key]}
            </Label>
          )}</div>
        </details>}
        {rows.length && !wide ? (
          <div className="grid min-w-0 grid-cols-1 gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Select value={sort.key} onValueChange={(value) => setSort((current) => ({ ...current, key: (value ?? "completedAt") as ExamSortKey }))}>
                <SelectTrigger size="sm" className="min-w-0 flex-1 basis-32" aria-label="Sort exams"><SelectValue>{SORT_LABELS[sort.key]}</SelectValue></SelectTrigger>
                <SelectContent>{(Object.keys(SORT_LABELS) as ExamSortKey[]).map((key) => <SelectItem key={key} value={key}>{SORT_LABELS[key]}</SelectItem>)}</SelectContent>
              </Select>
              <Button size="icon-sm" variant="outline" aria-label={sort.direction === "asc" ? "Sorted ascending, switch to descending" : "Sorted descending, switch to ascending"} onClick={() => setSort((current) => ({ ...current, direction: current.direction === "asc" ? "desc" : "asc" }))}>{sort.direction === "asc" ? <ChevronUp /> : <ChevronDown />}</Button>
              <span className="flex shrink-0 items-center text-xs text-muted-foreground">VCAA {yearSelect}</span>
            </div>
            <ul className="divide-y overflow-hidden rounded-lg border bg-card">
              {shownRows.map(({ attempt, reference, analysis }) => {
                const expanded = expandedId === attempt.id
                return (
                  <li key={attempt.id} id={getExamTarget(attempt.id)} className={`scroll-mt-20 target:bg-accent/60 ${expanded ? "bg-muted/40" : ""}`}>
                    <div className="flex items-start gap-1 py-1 pr-1">
                      <button type="button" className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] gap-1 rounded-md px-3 py-2 text-left" aria-expanded={expanded} aria-controls={expanded ? `distribution-${attempt.id}` : undefined} onClick={() => toggle(attempt.id)}>
                        <span className="flex items-baseline justify-between gap-3">
                          <span className="min-w-0 font-medium wrap-anywhere text-pretty">{attempt.title}</span>
                          <span className="shrink-0 text-lg font-semibold tabular-nums">{analysis.percentage.toFixed(1)}%</span>
                        </span>
                        <span className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                          <span className="min-w-0 truncate tabular-nums">{attempt.provider} · {attempt.paper} · {formatDate(attempt.completedAt)}</span>
                          <span className="flex shrink-0 items-center gap-1.5 tabular-nums">{reference && analysis.grade ? <Badge variant="secondary">{analysis.grade}</Badge> : null}{attempt.rawScore}/{attempt.rawMax}</span>
                        </span>
                      </button>
                      {rowMenu(attempt)}
                    </div>
                    {expanded ? <div id={`distribution-${attempt.id}`} className="border-t p-3">{details(attempt)}</div> : null}
                  </li>
                )
              })}
            </ul>
          </div>
        ) : rows.length ? (
          <div className="w-full overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10"><span className="sr-only">Expand</span></TableHead>
                  <SortableHead column="examYear" label="Exam year" sortKey={sort.key} direction={sort.direction} onSort={handleSort} />
                  {!hidden.includes("completedAt") && <SortableHead column="completedAt" label="Date" sortKey={sort.key} direction={sort.direction} onSort={handleSort} />}
                  {!hidden.includes("mark") && <SortableHead column="mark" label="Mark" sortKey={sort.key} direction={sort.direction} onSort={handleSort} />}
                  <SortableHead column="result" label="Result" sortKey={sort.key} direction={sort.direction} onSort={handleSort} />
                  {!hidden.includes("comparison") && <TableHead aria-sort={sort.key === "comparison" ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}>
                    <div className="flex items-center whitespace-nowrap">
                      <Button variant="ghost" size="sm" className="-ml-2" onClick={() => handleSort("comparison")}>
                        VCAA comparison
                        {sort.key === "comparison" ? (sort.direction === "asc" ? <ChevronUp /> : <ChevronDown />) : <ChevronsUpDown />}
                      </Button>
                      {yearSelect}
                    </div>
                  </TableHead>}
                  <TableHead className="w-12"><span className="sr-only">Actions</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shownRows.map(({ attempt, reference, analysis }) => {
                  const expanded = expandedId === attempt.id
                  return (
                    <Fragment key={attempt.id}>
                      <TableRow id={getExamTarget(attempt.id)} data-state={expanded ? "selected" : undefined} className="scroll-mt-20 transition-colors target:bg-accent/60">
                        <TableCell className="py-2">
                          <Button variant="ghost" size="icon-sm" aria-expanded={expanded} aria-controls={expanded ? `distribution-${attempt.id}` : undefined} aria-label={`${expanded ? "Hide" : "Show"} distribution for ${attempt.title}`} onClick={() => toggle(attempt.id)}>
                            {expanded ? <ChevronUp /> : <ChevronDown />}
                          </Button>
                        </TableCell>
                        <TableCell className="cursor-pointer" onClick={() => toggle(attempt.id)}><div className="font-medium text-pretty">{attempt.title}</div><div className="text-xs text-muted-foreground">{attempt.provider} · {attempt.paper}</div></TableCell>
                        {!hidden.includes("completedAt") && <TableCell className="whitespace-nowrap tabular-nums">{formatDate(attempt.completedAt)}</TableCell>}
                        {!hidden.includes("mark") && <TableCell className="tabular-nums">{reference ? <><div>{analysis.scaledScore.toFixed(1)}/{reference.maxScore}</div><div className="text-xs text-muted-foreground">{attempt.rawScore}/{attempt.rawMax} raw</div></> : `${attempt.rawScore}/${attempt.rawMax}`}</TableCell>}
                        <TableCell className="tabular-nums">{analysis.percentage.toFixed(1)}%</TableCell>
                        {!hidden.includes("comparison") && <TableCell>{reference && analysis.grade ? <div className="flex items-center gap-2 whitespace-nowrap"><Badge variant="secondary">{analysis.grade}</Badge><span className="text-xs text-muted-foreground">{analysis.percentile === null ? "est." : `est. ${formatOrdinal(analysis.percentile)}`}</span></div> : <span className="text-xs text-muted-foreground">Unavailable in {comparisonYear}</span>}</TableCell>}
                        <TableCell>{rowMenu(attempt)}</TableCell>
                      </TableRow>
                      {expanded ? <TableRow id={`distribution-${attempt.id}`} className="bg-muted/30 hover:bg-muted/30"><TableCell colSpan={7 - hidden.length} className="p-4 whitespace-normal">{details(attempt)}</TableCell></TableRow> : null}
                    </Fragment>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        ) : (
          <Alert><CircleAlert /><AlertTitle>{deferredQuery.trim() ? <>No exams match “{deferredQuery.trim()}”</> : "No matching exams"}</AlertTitle><AlertDescription>Try a subject, provider, paper, exam year or completion date.</AlertDescription>{query ? <Button size="sm" variant="outline" className="mt-2 w-fit" onClick={() => { setQuery(""); setVisibleCount(60) }}>Clear search</Button> : null}</Alert>
        )}
        {rows.length > 0 ? <div className="flex flex-wrap items-center justify-between gap-3"><p role="status" className="text-xs tabular-nums text-muted-foreground">Showing {shownRows.length} of {count(rows.length, "exam")}</p>{shownRows.length < rows.length ? <Button size="sm" variant="outline" onClick={() => setVisibleCount(shownRows.length + 60)}>Show more exams</Button> : null}</div> : null}
      </section>
    </>
  )
}
