import { useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from "react"
import { count } from "../lib/utils"
import { ArrowUp, BarChart3, Bookmark, CalendarPlus, Check, CircleCheck, ExternalLink, FileCheck2, Library, NotebookPen, Play, Plus, Search, X } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "./ui/empty"
import { Input } from "./ui/input"
import { useRoutine } from "../lib/routines"
import { SavedView } from "./saved-view"
import { Progress } from "./ui/progress"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select"
import { SubjectCombobox } from "./subject-combobox"
import { PageHeader } from "./page-header"
import { ArchivedItems } from "./workspace-layout"
import { analyseAttempt, formatOrdinal, normaliseComparisonName, type AssessmentReference, type ExamAttempt } from "../lib/exam-data"
import type { ExamTimerPreset } from "./exam-timer-mode"
import type { ExamPaperDraft } from "./exam-sheet"
import { isPreferredSubject, prioritiseSubjects } from "../lib/subjects"
import { getKnownExamConditions } from "../lib/exam-conditions"
import { getExamStart, isUpcoming, type Timetable } from "../lib/timetable"
import { localDate } from "../lib/local-date"
import { sameStudySubject } from "../lib/studySubjects"
import type { CalendarEvent } from "../lib/types"
import { PaperPlanDialog } from "./paper-plan-dialog"
import { CommandTermsDialog } from "./command-terms-dialog"
import {
  findVcaaExamAttempt,
  findVcaaExamReference,
  formatReferenceFreshness,
  getCachedVcaaExams,
  getVcaaExamCompanions,
  getVcaaExamPaper,
  getVcaaExamProvider,
  getVcaaExamResourcesUrl,
  isExamDone,
  type VcaaExamResource,
  type VcaaResource,
  type VcaaStudyResources,
} from "../lib/vcaa-resources"

type CompletionFilter = "all" | "todo" | "completed"

function paperOrder(exam: VcaaExamResource) {
  return Number(getVcaaExamPaper(exam).match(/\d+/)?.[0] ?? Number.MAX_SAFE_INTEGER)
}

/** Papers most students sit come first, newest first; Northern Hemisphere papers follow. */
const recommendedOrder = (first: VcaaExamResource, second: VcaaExamResource) =>
  Number(getVcaaExamProvider(first) === "VCAA NHT") - Number(getVcaaExamProvider(second) === "VCAA NHT") ||
  (second.year ?? 0) - (first.year ?? 0) || paperOrder(first) - paperOrder(second)

/** Whether the library lists only my subjects: "1" yes, "0" no, absent until the student is asked. */
const MINE_KEY = "focal:library-mine:v1"
function readMine() { try { return localStorage.getItem(MINE_KEY) } catch { return "0" } }

function resourceLabel(resource: VcaaResource) {
  if (/assessment guide/i.test(resource.label)) return "Assessment guide"
  if (resource.kind === "report") return "Examiner report"
  if (resource.kind === "specification") return "Specifications"
  return resource.label
}

function timerPreset(exam: VcaaExamResource, reference?: AssessmentReference): ExamTimerPreset | null {
  if (exam.year === null) return null
  const paper = getVcaaExamPaper(exam)
  const conditions = getKnownExamConditions(exam.studyName, paper)
  return {
    subject: exam.studyName,
    provider: getVcaaExamProvider(exam),
    examYear: exam.year,
    paper,
    marks: conditions?.marks ?? reference?.maxScore ?? 100,
    readingMinutes: conditions?.readingMinutes,
    writingMinutes: conditions?.writingMinutes,
  }
}

function paperDraft(exam: VcaaExamResource): ExamPaperDraft | null {
  if (exam.year === null) return null
  const paper = getVcaaExamPaper(exam)
  return {
    subject: exam.studyName,
    provider: getVcaaExamProvider(exam),
    examYear: exam.year,
    paper,
    rawMax: getKnownExamConditions(exam.studyName, paper)?.marks,
  }
}

function formatPlannedDate(startTime: string) {
  const date = new Date(startTime)
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString("en-AU", { day: "numeric", month: "short" })
}

export function ExamLibrary({
  references,
  studies,
  attempts,
  completedExamIds,
  generatedAt,
  preferredSubjects,
  onToggleCompleted,
  onStart,
  onLogMark,
  onCompare,
  storageUserId,
  selectedPaperId,
  selectedSubject,
  onSubjectChange,
  onSelectPaper,
  onClosePaper,
  events,
  examTimetable,
  onPlanPapers,
  askSubjects,
  availableSubjects,
  onSubjectsChange,
}: {
  /** This student has never set subjects, so the library asks once. */
  askSubjects: boolean
  availableSubjects: string[]
  onSubjectsChange: (subjects: string[]) => void
  events: CalendarEvent[]
  examTimetable: Timetable | null
  onPlanPapers: (events: CalendarEvent[]) => void
  selectedSubject: string
  onSubjectChange: (subject: string) => void
  selectedPaperId?: string
  onSelectPaper: (id: string) => void
  onClosePaper: () => void
  references: AssessmentReference[]
  studies: VcaaStudyResources[]
  attempts: ExamAttempt[]
  completedExamIds: string[]
  generatedAt: string | null
  preferredSubjects: string[]
  onToggleCompleted: (id: string) => void
  onStart: (preset: ExamTimerPreset) => void
  onLogMark: (paper: ExamPaperDraft) => void
  onCompare: (attempt: ExamAttempt) => void
  storageUserId?: string
}) {
  const saved = useRoutine("library")
  const savedPapersKey = `examtrack:saved-papers:${storageUserId ?? "guest"}`
  // ponytail: this shortlist stays on this device; use app sync if it needs to follow the account.
  const [savedPapers, setSavedPapers] = useState(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(savedPapersKey) ?? "[]")
      if (Array.isArray(stored)) return new Set(stored.filter((id): id is string => typeof id === "string"))
    } catch {
      return new Set<string>()
    }
    return new Set<string>()
  })
  const [savedOnly, setSavedOnly] = useState(saved?.savedOnly ?? false)
  const savedFilterRef = useRef<HTMLButtonElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const libraryRef = useRef<HTMLDivElement>(null)
  const emptyActionRef = useRef<HTMLButtonElement>(null)
  const removedBookmarkIndex = useRef<number | null>(null)
  useLayoutEffect(() => {
    const index = removedBookmarkIndex.current
    if (index === null) return
    removedBookmarkIndex.current = null
    const buttons = libraryRef.current?.querySelectorAll<HTMLButtonElement>("[data-paper-bookmark]")
    const next = buttons?.[Math.min(index, buttons.length - 1)] ?? emptyActionRef.current
    next?.focus({ preventScroll: true })
  }, [savedPapers])
  const exams = useMemo(() => getCachedVcaaExams(studies), [studies])
  const subjects = useMemo(() => prioritiseSubjects(exams.map((exam) => exam.studyName), preferredSubjects), [exams, preferredSubjects])
  const subject = subjects.find((name) => sameStudySubject(name, selectedSubject)) ?? selectedSubject
  const [mineChoice, setMineChoice] = useState(() => saved ? saved.mine ? "1" : "0" : readMine())
  const [picking, setPicking] = useState(false)
  const mine = mineChoice === "1" && subject === "all" && !savedOnly && preferredSubjects.length > 0
  const asking = !selectedPaperId && !savedOnly && subject === "all" && (picking || (askSubjects && mineChoice === null))
  function showMine(next: boolean) {
    setMineChoice(next ? "1" : "0")
    try { localStorage.setItem(MINE_KEY, next ? "1" : "0") } catch { /* Lasts until the page closes. */ }
    resetPaging()
  }
  function setSubject(name: string) {
    onSubjectChange(name)
    resetPaging()
  }
  const showAllSubjects = () => { showMine(false); setSubject("all") }
  const [query, setQuery] = useState(saved?.query ?? "")
  const deferredQuery = useDeferredValue(query)
  const [completion, setCompletion] = useState<CompletionFilter>(saved?.completion ?? "all")
  const [session, setSession] = useState<"all" | "VCAA" | "VCAA NHT">(saved?.session ?? "all")
  const [sort, setSort] = useState<"newest" | "oldest">(saved?.sort ?? "newest")
  const [visibleCount, setVisibleCount] = useState(40)
  const [completedCount, setCompletedCount] = useState(40)
  const resetPaging = () => { setVisibleCount(40); setCompletedCount(40) }
  const focusAfterMore = useRef<[string, number] | null>(null)
  useLayoutEffect(() => {
    const target = focusAfterMore.current
    if (!target) return
    focusAfterMore.current = null
    libraryRef.current?.querySelectorAll<HTMLElement>(`[data-paper-link="${target[0]}"]`)[target[1]]?.focus()
  }, [visibleCount, completedCount])
  const [planning, setPlanning] = useState(false)
  const resourcesByStudy = useMemo(() => new Map(studies.map((study) => [normaliseComparisonName(study.studyName), study])), [studies])
  const completedUrls = useMemo(() => new Set(exams.filter((exam) => isExamDone(exam.url, { completedExamIds, attempts, exam })).map((exam) => exam.url)), [completedExamIds, exams, attempts])
  const isCompleted = (exam: VcaaExamResource) => completedUrls.has(exam.url)
  const filtered = useMemo(() => {
    const priorities = new Map(preferredSubjects.map((item, index) => [normaliseComparisonName(item), index]))
    const terms = deferredQuery.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return exams.filter((exam) => {
      if (selectedPaperId) return exam.url === selectedPaperId
      const done = completedUrls.has(exam.url)
      return (!savedOnly || savedPapers.has(exam.url)) &&
        (mine ? isPreferredSubject(exam.studyName, preferredSubjects) : subject === "all" || exam.studyName === subject) &&
        (session === "all" || getVcaaExamProvider(exam) === session) &&
        (completion === "all" || (completion === "completed" ? done : !done)) &&
        terms.every((term) => `${exam.studyName} ${exam.year ?? ""} ${exam.label} ${getVcaaExamPaper(exam)} ${getVcaaExamProvider(exam)}${getVcaaExamProvider(exam) === "VCAA NHT" ? " Northern Hemisphere" : ""}`.toLowerCase().includes(term))
    }).toSorted((first, second) =>
      Number(first.year === null) - Number(second.year === null) ||
      Number(getVcaaExamProvider(first) === "VCAA NHT") - Number(getVcaaExamProvider(second) === "VCAA NHT") ||
      (sort === "oldest" ? (first.year ?? 0) - (second.year ?? 0) : (second.year ?? 0) - (first.year ?? 0)) ||
      (priorities.get(normaliseComparisonName(first.studyName)) ?? Infinity) - (priorities.get(normaliseComparisonName(second.studyName)) ?? Infinity) ||
      paperOrder(first) - paperOrder(second) || first.label.localeCompare(second.label))
  }, [selectedPaperId, completedUrls, completion, exams, preferredSubjects, deferredQuery, subject, mine, sort, session, savedOnly, savedPapers])

  function addSubject(name: string) {
    if (!availableSubjects.includes(name)) return
    setPicking(true)
    showMine(true)
    onSubjectsChange([...preferredSubjects, name])
  }
  const clearFilters = () => { setQuery(""); setSubject("all"); setCompletion("all"); setSession("all"); setSort("newest"); resetPaging() }
  const narrowed = query || completion !== "all" || session !== "all"
  const backLabel = savedOnly ? "Back to saved papers" : narrowed ? "Back to filtered papers" : mine ? "Back to my papers" : subject === "all" ? "Back to all papers" : `Back to ${subject} papers`
  const showMore = (kind: "pending" | "completed", shown: number, total: number, setShown: (next: number) => void) => total > shown ? <div className="flex flex-wrap items-center justify-center gap-3 px-4 py-3">
    <p role="status" className="text-xs tabular-nums text-muted-foreground">Showing {shown} of {count(total, kind === "completed" ? "completed paper" : "exam")}</p>
    <Button variant="outline" onClick={() => {
      // The final expansion removes this button, so move focus to the first newly shown paper.
      if (shown + 40 >= total) focusAfterMore.current = [kind, shown]
      setShown(shown + 40)
    }}>{kind === "completed" ? "Show more completed papers" : "Show more papers"}</Button>
  </div> : null
  const hasSavedPapers = exams.some((exam) => savedPapers.has(exam.url))
  const bookmarkButton = (exam: VcaaExamResource) => {
    const saved = savedPapers.has(exam.url)
    return <Button size="icon" variant={saved ? "secondary" : "ghost"} aria-pressed={saved} data-paper-bookmark
      aria-label={`Save paper: ${exam.studyName} ${exam.year ?? ""} ${getVcaaExamPaper(exam)} (${getVcaaExamProvider(exam)})`}
      title={saved ? "Remove from saved papers" : "Save paper"}
      onClick={(event) => {
        const next = new Set(savedPapers)
        if (saved) next.delete(exam.url)
        else next.add(exam.url)
        try {
          localStorage.setItem(savedPapersKey, JSON.stringify([...next]))
        } catch {
          toast.error("Could not update saved papers on this device.")
          return
        }
        if (saved && savedOnly && !selectedPaperId && libraryRef.current) {
          const buttons = libraryRef.current.querySelectorAll("[data-paper-bookmark]")
          removedBookmarkIndex.current = Array.from(buttons).indexOf(event.currentTarget)
        }
        setSavedPapers(next)
      }}><Bookmark className={saved ? "fill-current" : undefined} /></Button>
  }
  const pending = filtered.filter((exam) => !isCompleted(exam))
  const completed = filtered.filter(isCompleted)
  const completedRows = <>{completed.slice(0, completedCount).map((exam) => {
    const study = studies.find((item) => item.pageUrl === exam.pageUrl) ?? resourcesByStudy.get(normaliseComparisonName(exam.studyName))
    const companion = getVcaaExamCompanions(exam, study)
    const reference = findVcaaExamReference(exam, references)
    const attempt = findVcaaExamAttempt(exam, attempts)
    const analysis = attempt ? analyseAttempt(attempt, reference) : null
    const preset = timerPreset(exam, reference)
    const draft = paperDraft(exam)
    return <div key={exam.url} className={`flex min-w-0 flex-wrap items-center gap-2 px-4 py-2 ${selectedPaperId === exam.url ? "bg-primary/5 ring-2 ring-inset ring-primary" : ""}`}>
      <Button data-paper-link="completed" variant="link" className="h-auto min-w-0 flex-1 basis-full justify-start p-0 text-sm text-inherit sm:basis-auto" onClick={() => onSelectPaper(exam.url)}><span className="truncate">{exam.year ?? "Unknown year"} · {getVcaaExamPaper(exam)} · {exam.studyName}{getVcaaExamProvider(exam) === "VCAA NHT" ? " · NHT" : ""}</span></Button>
      <Badge variant={attempt ? "success" : "secondary"}>{analysis ? `Logged ${analysis.percentage.toFixed(1)}%` : "Done"}</Badge>
      <div className="flex flex-wrap items-center gap-1">
        {bookmarkButton(exam)}
        {preset ? <Button size="sm" variant="ghost" onClick={() => onStart(preset)}>{attempt ? "Sit again" : "Start timed"}</Button> : null}
        {draft ? <Button size="sm" variant="ghost" onClick={() => onLogMark(draft)}>{attempt ? "Log retake" : "Log mark"}</Button> : null}
        <Button size="sm" nativeButton={false} variant="ghost" render={<a href={exam.url} target="_blank" rel="noreferrer" />}>Open paper</Button>
        {attempt && reference ? <Button size="sm" variant="ghost" onClick={() => onCompare(attempt)}>Compare</Button> : null}
        {!attempt && completedExamIds.includes(exam.url) ? <Button size="sm" variant="ghost" aria-label={`Mark not done: ${exam.studyName} ${exam.year ?? ""} ${getVcaaExamPaper(exam)}`} onClick={() => onToggleCompleted(exam.url)}>Mark not done</Button> : null}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        {companion.reports.map((report) => <a key={report.url} className="font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" href={report.url} target="_blank" rel="noreferrer">{resourceLabel(report)}</a>)}
        {companion.specification ? <a className="font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" href={companion.specification.url} target="_blank" rel="noreferrer">Specifications</a> : null}
        {reference ? <a className="font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" href={reference.sourceUrl} target="_blank" rel="noreferrer">Grade distribution</a> : <span className="text-muted-foreground max-sm:sr-only">No official distribution</span>}
        {selectedPaperId === exam.url && analysis ? <span className="text-muted-foreground">{analysis.grade ? `Est. ${analysis.grade}${analysis.percentile !== null ? ` · ${formatOrdinal(analysis.percentile)} percentile` : ""}` : "No grade-band comparison"}</span> : null}
      </div>
    </div>
  })}{showMore("completed", completedCount, completed.length, setCompletedCount)}</>
  const focusSubject = filtered.length && filtered.every((exam) => exam.studyName === filtered[0].studyName) ? filtered[0].studyName : ""
  const focusStudy = resourcesByStudy.get(normaliseComparisonName(focusSubject))
  const focusExams = filtered.filter((exam) => exam.studyName === focusSubject && exam.year !== null)
  const latestYear = Math.max(...focusExams.map((exam) => exam.year ?? 0), 0)
  const recentExams = focusExams.filter((exam) => (exam.year ?? 0) >= latestYear - 4)
  const recentCompleted = recentExams.filter(isCompleted).length
  const nextExam = recentExams.filter((exam) => !isCompleted(exam))
    .toSorted(recommendedOrder)[0]
  const nextReference = nextExam ? findVcaaExamReference(nextExam, references) : undefined
  const nextPreset = nextExam ? timerPreset(nextExam, nextReference) : null
  const nextDraft = nextExam ? paperDraft(nextExam) : null
  const [today] = useState(() => localDate(new Date()))
  const plannedUrls = new Set(events.flatMap((event) => event.source?.type === "vcaa" && !event.isFinished && !event.deleted_at ? [event.source.url] : []))
  const upcomingPlannedByUrl = useMemo(() => {
    const map = new Map<string, { startTime: string; timestamp: number }>()
    for (const event of events) {
      if (event.source?.type !== "vcaa" || event.isFinished || event.deleted_at) continue
      const date = new Date(event.startTime)
      const timestamp = date.getTime()
      if (Number.isNaN(timestamp) || localDate(date) < today) continue
      const existing = map.get(event.source.url)
      if (!existing || timestamp < existing.timestamp) map.set(event.source.url, { startTime: event.startTime, timestamp })
    }
    return map
  }, [events, today])
  const unfinishedFocus = focusExams.filter((exam) => !isCompleted(exam))
    .toSorted(recommendedOrder)
  const plannablePapers = unfinishedFocus.filter((exam) => !plannedUrls.has(exam.url)).map((exam) => {
    const paper = getVcaaExamPaper(exam)
    const conditions = getKnownExamConditions(exam.studyName, paper)
    // ponytail: papers without known conditions assume 15 minutes' reading and 2 hours' writing, the common VCE format.
    return { url: exam.url, year: exam.year ?? 0, label: `${paper}${getVcaaExamProvider(exam) === "VCAA NHT" ? " (NHT)" : ""}`, minutes: conditions ? conditions.readingMinutes + conditions.writingMinutes : 135 }
  })
  // Timetable rows split some library studies across subject and paper (History · Ancient History, Algorithmics · HESS, Music · … written examination).
  const comparable = (name: string) => normaliseComparisonName(name).replace(/ exam$/, "")
  const focusExamDate = examTimetable?.exams.filter((entry) => entry.component === "written" && isUpcoming(entry) && (sameStudySubject(entry.subject, focusSubject)
    || (!!entry.paper && [entry.paper, `${entry.subject} ${entry.paper}`].some((name) => comparable(name) === comparable(focusSubject)))))
    .toSorted((first, second) => getExamStart(first).getTime() - getExamStart(second).getTime())[0]?.date
  const latestSpecification = focusStudy?.resources.filter((resource) => resource.kind === "specification")
    .toSorted((first, second) => (second.year ?? 0) - (first.year ?? 0))[0]
  const samples = focusStudy?.resources.filter((resource) => resource.kind === "sample")
    .toSorted((first, second) => (second.year ?? 0) - (first.year ?? 0)).slice(0, 2) ?? []

  return (
    <div ref={libraryRef} className="grid gap-5 lg:gap-6">
      <PageHeader title="Paper library" description="Official VCAA exams and reports">
        {!selectedPaperId ? <CommandTermsDialog /> : null}
        {!selectedPaperId ? <Button ref={savedFilterRef} variant={savedOnly ? "secondary" : "outline"} aria-pressed={savedOnly} onClick={() => {
          if (!savedOnly) clearFilters()
          setSavedOnly(!savedOnly)
          resetPaging()
        }}><span className="inline-flex items-center gap-2"><Bookmark />Saved papers</span></Button> : null}
        {nextExam && nextPreset && !selectedPaperId && !savedOnly ? <Button onClick={() => onStart(nextPreset)}><Play />Start next paper</Button> : null}
      </PageHeader>
      {selectedPaperId ? <Button variant="outline" className="justify-self-start" onClick={onClosePaper}>{backLabel}</Button> : null}
      {savedOnly && !selectedPaperId ? <p className="text-sm text-muted-foreground">Saved on this device</p> : null}
      {asking ? <section aria-labelledby="library-subjects" className="grid gap-3 rounded-xl border bg-card p-4">
        <div>
          <h2 id="library-subjects" className="font-semibold">What are you studying?</h2>
          <p className="mt-1 text-sm text-muted-foreground">Add your subjects to see only their papers. You can change them later in Settings.</p>
        </div>
        {preferredSubjects.length ? <div className="flex flex-wrap gap-2">
          {preferredSubjects.map((name) => <Button key={name} size="sm" variant="secondary" aria-label={`Remove ${name}`} onClick={() => onSubjectsChange(preferredSubjects.filter((item) => item !== name))}>{name}<X /></Button>)}
        </div> : null}
        <SubjectCombobox key={preferredSubjects.length} subjects={availableSubjects} preferredSubjects={[]} value="" onValueChange={addSubject} className="w-full sm:w-72" placeholder="Search for a subject to add" />
        <div className="flex flex-wrap gap-2">
          {preferredSubjects.length ? null : ["English", "Mathematical Methods", "Chemistry"].filter((name) => availableSubjects.includes(name)).map((name) => <Button key={name} size="sm" variant="outline" onClick={() => addSubject(name)}><Plus />{name}</Button>)}
          {preferredSubjects.length ? <Button size="sm" onClick={() => setPicking(false)}>Done</Button> : <Button size="sm" variant="ghost" onClick={() => { setPicking(false); showMine(false) }}>Browse all papers</Button>}
        </div>
      </section> : null}
      {!selectedPaperId ? <div className="flex min-w-0 flex-wrap gap-3 rounded-xl border bg-card p-4 [&>*]:max-w-full">
        <SubjectCombobox subjects={subjects} preferredSubjects={preferredSubjects} value={mine ? "mine" : subject} onValueChange={(value) => { if (value === "mine") { showMine(true); setSubject("all") } else if (!value || value === "all") showAllSubjects(); else setSubject(value) }} includeAll includeMine={!savedOnly && preferredSubjects.length > 0} className="w-full sm:w-72" placeholder="Search subjects" />
        <Input ref={searchRef} type="search" className="order-first min-w-0 w-full sm:flex-1 sm:basis-64" value={query} onChange={(event) => { setQuery(event.target.value); resetPaging() }} placeholder="Search by subject, year or paper" aria-label="Search exam library" />
        <Select value={completion} onValueChange={(value) => { setCompletion((value ?? "all") as CompletionFilter); resetPaging() }}>
          <SelectTrigger className="min-w-0 flex-1 basis-36" aria-label="Filter by completion"><SelectValue>{completion === "todo" ? "Not completed" : completion === "completed" ? "Completed" : "All papers"}</SelectValue></SelectTrigger>
          <SelectContent><SelectItem value="all">All papers</SelectItem><SelectItem value="todo">Not completed</SelectItem><SelectItem value="completed">Completed</SelectItem></SelectContent>
        </Select>
        <Select value={session} onValueChange={(value) => { setSession(value ?? "all"); resetPaging() }}>
          <SelectTrigger className="min-w-0 flex-1 basis-36" aria-label="Filter by exam session"><SelectValue>{session === "VCAA" ? "Standard VCAA" : session === "VCAA NHT" ? "NHT" : "All sessions"}</SelectValue></SelectTrigger>
          <SelectContent><SelectItem value="all">All sessions</SelectItem><SelectItem value="VCAA">Standard VCAA</SelectItem><SelectItem value="VCAA NHT">NHT</SelectItem></SelectContent>
        </Select>
        <Select value={sort} onValueChange={(value) => { setSort(value ?? "newest"); resetPaging() }}>
          <SelectTrigger className="min-w-0 flex-1 basis-36" aria-label="Sort papers by year"><SelectValue>{sort === "oldest" ? "Oldest first" : "Newest first"}</SelectValue></SelectTrigger>
          <SelectContent><SelectItem value="newest">Newest first</SelectItem><SelectItem value="oldest">Oldest first</SelectItem></SelectContent>
        </Select>
        <SavedView options={{ kind: "library", subject, mine, query, completion, session, sort, savedOnly }}
          summary={[query.trim() && `“${query.trim()}”`, savedOnly && "Saved papers only", completion === "todo" ? "Not completed" : completion === "completed" ? "Completed" : "All papers", session === "all" ? "All sessions" : session, sort + " first"].filter(Boolean).join(" · ")} />
        {narrowed || subject !== "all" || sort !== "newest" ? <Button variant="ghost" onClick={clearFilters}>Clear filters</Button> : null}
        <span role="status" className="w-full self-center text-xs tabular-nums text-muted-foreground">{count(filtered.length, "exam")} · {formatReferenceFreshness(generatedAt)}</span>
      </div> : null}
      {!selectedPaperId && !savedOnly && <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted-foreground">
        {mine && <Button size="sm" variant="secondary" onClick={showAllSubjects} aria-label="Remove My subjects filter">My subjects<X /></Button>}
        {subject !== "all" && <Button size="sm" variant="secondary" className="max-w-full" onClick={() => setSubject("all")} aria-label={`Remove subject filter · ${subject}`}><span className="truncate">{subject}</span><X /></Button>}
        <span className="flex items-center gap-2"><CircleCheck className="size-4 text-success"/>{completed.length} of {filtered.length} completed</span>
        {focusSubject && recentExams.length>0 && <span>{focusSubject} · {recentCompleted}/{recentExams.length} in the last five years</span>}
        {plannablePapers.length > 0 && <Button size="sm" variant="outline" onClick={() => setPlanning(true)}><CalendarPlus />Plan papers</Button>}
        <span className="sm:ml-auto">Check older papers against the <a className="text-primary underline underline-offset-4" href={getVcaaExamResourcesUrl()} target="_blank" rel="noreferrer">study design</a>.</span>
      </div>}
      {!selectedPaperId && !savedOnly && focusStudy && recentExams.length ? (
        <details className="rounded-xl border"><summary className="cursor-pointer p-4 text-sm font-semibold">{focusSubject} · Suggested paper and resources</summary><Card className="border-none bg-muted/20">
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0"><CardTitle className="text-pretty">{focusSubject} official pathway</CardTitle><CardDescription>{recentCompleted} of {count(recentExams.length, "paper")} completed across the latest five available years.</CardDescription></div>
              <Badge variant="outline">VCAA source pack</Badge>
            </div>
          </CardHeader>
          <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(18rem,1fr)]">
            <div className="grid gap-3">
              <Progress value={recentExams.length ? recentCompleted / recentExams.length * 100 : 0} aria-label={`${recentCompleted} of ${recentExams.length} recent official papers completed`} />
              {nextExam && nextPreset ? (
                <div className="rounded-lg border bg-card p-4">
                  <p className="text-xs font-medium text-muted-foreground">Recommended next paper</p>
                  <p className="mt-1 font-medium">{nextExam.year} · {getVcaaExamPaper(nextExam)}{getVcaaExamProvider(nextExam) === "VCAA NHT" ? " · NHT" : ""}</p>
                  <p className="mt-1 text-sm text-muted-foreground">Uses the official paper title, VCAA-aligned marks, and known reading and writing times.</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => onStart(nextPreset)}><Play />Start timed</Button>
                    {nextDraft ? <Button size="sm" variant="outline" onClick={() => onLogMark(nextDraft)}><NotebookPen />Log mark</Button> : null}
                    <Button nativeButton={false} size="sm" variant="outline" render={<a href={nextExam.url} target="_blank" rel="noreferrer" />}><ExternalLink />Open paper</Button>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border bg-card p-4"><p className="font-medium">Recent official set complete</p><p className="mt-1 text-sm text-muted-foreground">Use the archive below for more papers, or revisit examiner reports and logged comparisons.</p></div>
              )}
            </div>
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-2 [&_a]:h-auto [&_a]:min-h-8 [&_a]:py-1.5 [&_a]:text-left [&_a]:whitespace-normal">
              <p className="text-sm font-medium">Prepare with official materials</p>
              {latestSpecification ? <Button nativeButton={false} className="justify-start" variant="outline" render={<a href={latestSpecification.url} target="_blank" rel="noreferrer" />}><ExternalLink />Current specifications</Button> : null}
              {samples.map((sample) => <Button nativeButton={false} key={sample.url} className="justify-start" variant="outline" render={<a href={sample.url} target="_blank" rel="noreferrer" />}><ExternalLink /><span className="truncate">{sample.label}</span></Button>)}
              <Button nativeButton={false} className="h-auto min-h-9 justify-start whitespace-normal text-left" variant="ghost" render={<a href={focusStudy.pageUrl} target="_blank" rel="noreferrer" />}><ExternalLink />Open {focusSubject} on VCAA</Button>
            </div>
          </CardContent>
        </Card></details>
      ) : null}

      {planning && focusSubject ? <PaperPlanDialog subject={focusSubject} events={events} papers={plannablePapers} plannedCount={unfinishedFocus.length - plannablePapers.length} examDate={focusExamDate} onOpenChange={setPlanning} onPlan={onPlanPapers} /> : null}
      {!selectedPaperId && filtered.length > 3 && (
        <div className="sticky top-[env(safe-area-inset-top)] z-10 flex min-w-0 items-center justify-between gap-2 border-b bg-background py-1 text-xs text-muted-foreground sm:hidden">
          <span className="truncate">{count(filtered.length, "paper")}{mine ? " · My subjects" : subject !== "all" ? ` · ${subject}` : ""}</span>
          <Button size="sm" variant="ghost" className="text-foreground" onClick={() => { searchRef.current?.scrollIntoView({ block: "start" }); searchRef.current?.focus({ preventScroll: true }) }}><ArrowUp />Filters</Button>
        </div>
      )}
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-2">
        {pending.slice(0, visibleCount).map((exam) => {
          const study = studies.find((item) => item.pageUrl === exam.pageUrl) ?? resourcesByStudy.get(normaliseComparisonName(exam.studyName))
          const reference = findVcaaExamReference(exam, references)
          const companion = getVcaaExamCompanions(exam, study)
          const preset = timerPreset(exam, reference)
          const draft = paperDraft(exam)
          const provider = getVcaaExamProvider(exam)
          const plannedStart = upcomingPlannedByUrl.get(exam.url)?.startTime
          const plannedDate = plannedStart ? formatPlannedDate(plannedStart) : null
          return (
          <Card key={exam.url} className={`${selectedPaperId === exam.url ? "ring-2 ring-primary" : ""} focal-tile min-w-0 gap-2 hover:border-primary/40 max-sm:[--card-spacing:--spacing(3)] sm:gap-4 [contain-intrinsic-size:auto_14rem] [content-visibility:auto]`}>
            <CardHeader>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <p className="text-xs font-medium text-muted-foreground tabular-nums">{exam.year ?? "Unknown year"}{provider === "VCAA NHT" ? " · Northern Hemisphere" : ""}</p>
                    {plannedDate ? <Badge variant="secondary" className="text-[0.6875rem] font-normal tabular-nums">Planned {plannedDate}</Badge> : null}
                  </div>
                  <CardTitle className="mt-0.5 text-pretty"><Button data-paper-link="pending" variant="link" className="h-auto p-0 text-base text-inherit" onClick={() => onSelectPaper(exam.url)}>{getVcaaExamPaper(exam)}</Button></CardTitle>
                  <CardDescription className="wrap-anywhere">{exam.studyName}</CardDescription>
                </div>
                {bookmarkButton(exam)}
              </div>
            </CardHeader>
            <CardContent className="grid gap-2 sm:gap-4">
              <div className="flex flex-wrap items-center gap-2 max-sm:*:flex-auto max-sm:*:gap-1 max-sm:*:px-2 max-sm:*:text-xs">
                {preset ? <Button onClick={() => onStart(preset)}><Play />Start timed</Button> : null}
                {draft ? <Button variant="outline" onClick={() => onLogMark(draft)}><NotebookPen />Log mark</Button> : null}
                <Button nativeButton={false} variant="outline" render={<a href={exam.url} target="_blank" rel="noreferrer" />}><ExternalLink />Open paper</Button>
              </div>
              {/* Supporting documents are secondary: quiet links, so the paper and the timer stay the obvious next step. */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-1 text-xs">
                <Button variant="ghost" size="sm" className="-ml-1.5" aria-label={`Mark done: ${exam.studyName} ${exam.year ?? ""} ${getVcaaExamPaper(exam)}`} onClick={() => onToggleCompleted(exam.url)}><Check />Mark done</Button>
                {companion.reports.map((report) => <a key={report.url} className="inline-flex items-center gap-1 font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" href={report.url} target="_blank" rel="noreferrer"><FileCheck2 aria-hidden className="size-3.5" />{resourceLabel(report)}</a>)}
                {companion.specification ? <a className="inline-flex items-center gap-1 font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" href={companion.specification.url} target="_blank" rel="noreferrer"><ExternalLink aria-hidden className="size-3.5" />Specifications</a> : null}
                {reference ? <a className="inline-flex items-center gap-1 font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" href={reference.sourceUrl} target="_blank" rel="noreferrer"><BarChart3 aria-hidden className="size-3.5" />Grade distribution</a> : <span className="text-muted-foreground max-sm:sr-only">No official distribution</span>}
              </div>
            </CardContent>
          </Card>
        )})}
      </div>
      {showMore("pending", visibleCount, pending.length, setVisibleCount)}
      {completed.length ? completion === "completed" || (savedOnly && !selectedPaperId) ? <div className="divide-y rounded-lg border bg-card">{completedRows}</div> : <ArchivedItems label="Completed papers" count={completed.length} open={selectedPaperId && completed.some((exam) => exam.url === selectedPaperId) ? true : undefined}>{completedRows}</ArchivedItems> : null}
      {!filtered.length ? selectedPaperId
        ? <Empty role="status" className="min-h-48 border"><EmptyHeader><EmptyMedia variant="icon"><Library /></EmptyMedia><EmptyTitle>Paper unavailable</EmptyTitle><EmptyDescription>This paper isn’t in the current library. Use the back button above to return to the list.</EmptyDescription></EmptyHeader></Empty>
        : savedOnly && !hasSavedPapers
        ? <Empty className="min-h-48 border"><EmptyHeader><EmptyMedia variant="icon"><Bookmark /></EmptyMedia><EmptyTitle>No saved papers yet</EmptyTitle><EmptyDescription>Use the bookmark on any paper to keep it here for later.</EmptyDescription></EmptyHeader><Button ref={emptyActionRef} variant="outline" onClick={() => { setSavedOnly(false); savedFilterRef.current?.focus() }}>Browse all papers</Button></Empty>
        : <Empty className="min-h-48 border"><EmptyHeader><EmptyMedia variant="icon"><Search /></EmptyMedia><EmptyTitle>No matching VCAA exams</EmptyTitle><EmptyDescription>{deferredQuery.trim() ? `Nothing matched “${deferredQuery.trim()}”${mine ? " in your subjects" : subject === "all" ? "" : ` in ${subject}`}.` : "Try a different subject or completion filter."}</EmptyDescription></EmptyHeader>{(mine || subject !== "all") && <Button onClick={showAllSubjects}>Search all subjects</Button>}<Button ref={emptyActionRef} variant="outline" onClick={clearFilters}>Clear filters</Button></Empty> : null}
    </div>
  )
}
