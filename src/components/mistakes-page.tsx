import { useRoutine } from "../lib/routines"
import { SavedView } from "./saved-view"
import { buzz } from "../lib/mobile"
import { count } from "../lib/utils"
import { sameStudySubject } from "../lib/studySubjects"
import { isCurrentSubject } from "../lib/subject-completion"
import { isTwoPaperMathematics } from "../lib/study-score"
import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { ArrowRight, BookOpenCheck, ChevronDown, FileDown, FileJson, FileUp, Merge, MoreHorizontal, NotebookPen, Pencil, Play, Plus, RotateCcw, Search, Shuffle, SkipForward, SlidersHorizontal, X } from "lucide-react"
import { toast } from "sonner"

import { useMinWidth } from "../hooks/use-mobile"
import { ChatGPTConnection, ChatGPTRequestDialog } from "./chatgpt-connection"
import { useChatGPT } from "../lib/chatgpt-client"
import type { QuickDialog } from "../lib/settings-sections"
import { AI_ENABLED } from "../lib/host"
import { filterMistakeLibrary, searchMistakeLibrary, type BrowserFilter, type LibrarySort } from "../lib/mistake-library"
import { MistakePractice } from "./mistake-practice"
import { MistakePracticeHub, PracticeCelebration, ReviewRoutine } from "./mistake-practice-hub"
import { getPracticeProgress, isRematch, playPracticeSound, practiceFeedback, recallStrength } from "../lib/mistake-practice"
import { MarkdownPreview } from "./markdown-preview"
import { MistakeAttachments } from "./mistake-attachments"
import { MistakeAlternativeDeck } from "./mistake-alternative-deck"
import { MistakeJsonImportDialog } from "./mistake-json-import"
import { MistakeInsights } from "./mistake-insights"
import { PageHeader } from "./page-header"
import { Meter, StatGrid, StatTile, WorkspaceSplit } from "./workspace-layout"
import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card"
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList, ComboboxTrigger, ComboboxValue } from "./ui/combobox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "./ui/empty"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "./ui/field"
import { Input } from "./ui/input"
import { Progress } from "./ui/progress"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs"
import {
  countDueMistakes,
  getDueMistakes,
  getMistakeSchedule,
  localDayDifference,
  previewMistakeReview,
  normalizeMistakeReviewPreferences,
  reduceMistakeReviews,
  type MistakeReviewPreferences,
  type AppData,
  type ExamAttempt,
  type Mistake,
  type MistakeReviewState,
  type ReviewRating,
  type PracticeContext,
  type QuestionConfidence,
} from "../lib/exam-data"
import { MistakeBulkEditDialog } from "./mistake-bulk-edit-dialog"
import { MistakeExportDialog } from "./mistake-export-dialog"
import { exportMistakes, type ExportFormat } from "../lib/mistake-export"
import { MistakeRoundTripDialog } from "./mistake-roundtrip-dialog"
import { matchesMathsExamFilter, type MathsExamFilter } from "../lib/mistake-filters"
import { buildMistakePatterns, buildRevisionPriorities, formatReviewInterval, getMistakeProgress } from "../lib/mistake-review"
import { planPatternRevision } from "../lib/stoplight"
import type { LearningWorkspaceUpdate } from "../lib/learning-workspace"
import {
  getMistakeFieldValues,
  hasEmptyMistakeFields,
  countMistakeFieldMergePlan,
  summarizeMistakeAutofills,
  type MistakeAutofill,
  type MistakeEdit,
  type MistakeFieldMergePlan,
  type MistakeMergeField,
} from "../lib/mistake-autofill"
import { formatChatGPTProgress, type ChatGPTProgress } from "../lib/mistake-ai-core"
import { findCachedVcaaExamForAttempt, type VcaaStudyResources } from "../lib/vcaa-resources"
import { useTickingNow } from "../hooks/use-ticking-now"
import { Checkbox } from "./ui/checkbox"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible"
import { Label } from "./ui/label"
import { Textarea } from "./ui/textarea"
import { Slider } from "./ui/slider"
import { AIOverview } from "./ai-overview"


type PageTab = "study" | "schedule" | "alternative" | "browse" | "insights"

type MistakesPageProps = {
  now: Date
  tool: QuickDialog
  setTool: (tool: QuickDialog) => void
  onSaveLearning: (learning: LearningWorkspaceUpdate) => void
  initialStatus?: string | null
  skillId?: string | null
  workspaceSubject?: string
  subjects: string[]
  onSubjectChange: (subject: string, tab?: PageTab) => void
  onSaveReviewPreferences: (preferences: MistakeReviewPreferences) => void
  onReduceReviews: (days: number, target: number) => void
  data: AppData
  studies: VcaaStudyResources[]
  onLog: () => void
  onEdit: (mistake: Mistake) => void
  onReview: (mistake: Mistake, rating: ReviewRating, context?: PracticeContext) => void
  onUndoReview: (mistake: Mistake) => void
  onToggleSuspend: (mistake: Mistake) => void
  onSetSuspended: (ids: string[], suspended: boolean) => void
  onDelete: (mistake: Mistake) => void
  onImportMistakes: (mistakes: Mistake[], attempt?: ExamAttempt) => void
  onApplyAutofills: (autofills: MistakeAutofill[]) => void
  onApplyMergePlan: (plan: MistakeFieldMergePlan) => void
  onApplyEdits: (edits: MistakeEdit[]) => void
  onSaveInsights: (insights: NonNullable<AppData["mistakeInsights"]>) => void
  onSaveAlternativeDeck: (deck: NonNullable<AppData["alternativeMistakeDeck"]>) => void
}

const RATING_OPTIONS: { rating: ReviewRating; label: string; description: string; shortcut: string; variant: "destructive" | "outline" | "secondary" | "default" }[] = [
  { rating: "again", label: "Again", description: "Could not recall", shortcut: "1", variant: "destructive" },
  { rating: "hard", label: "Hard", description: "Needed a hint", shortcut: "2", variant: "outline" },
  { rating: "good", label: "Good", description: "Recalled it", shortcut: "3", variant: "secondary" },
  { rating: "easy", label: "Easy", description: "Knew it straight away", shortcut: "4", variant: "default" },
]

// Two columns start at the same 1024px the workspace grid does, so the reading
// pane and the list never disagree about which layout is on screen.
const WORKSPACE_MIN_WIDTH = 1024
const REVIEW_FILTER_LABELS: Record<BrowserFilter, string> = { all: "All cards", due: "Due now", new: "New", learning: "Learning", review: "Review", mature: "Mature", suspended: "Reviews paused" }

type ReviewRecord = NonNullable<Mistake["reviewHistory"]>[number]

function SectionLabel({ children }: { children: ReactNode }) {
  return <p className="mb-2 text-xs font-medium text-muted-foreground ">{children}</p>
}

function ProseField({ label, value }: { label: string; value?: string }) {
  return (
    <section className="min-w-0">
      <SectionLabel>{label}</SectionLabel>
      {value?.trim() ? <MarkdownPreview unframed>{value}</MarkdownPreview> : <p className="text-sm text-muted-foreground">Not recorded yet.</p>}
    </section>
  )
}

function reviewLine(review: ReviewRecord) {
  return [
    new Date(review.completedAt).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" }),
    review.result,
    review.intervalDays === undefined ? null : `${review.intervalDays}d interval`,
  ].filter(Boolean).join(" · ")
}

function stateLabel(state: MistakeReviewState, mature: boolean) {
  if (mature) return "Mature"
  if (state === "new") return "New"
  if (state === "learning") return "Learning"
  if (state === "relearning") return "Relearning"
  return "Review"
}

function formatDueDate(dueAt: string) {
  return new Date(dueAt).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })
}

function canUseReviewShortcut(target: EventTarget | null) {
  return !(target instanceof HTMLElement) || !target.closest("input, textarea, select, a, [contenteditable]:not([contenteditable='false']), [role='textbox']")
}

function isReviewShortcut(event: KeyboardEvent) {
  return !(event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]') || !canUseReviewShortcut(event.target))
}

function ExamContext({ mistake, attempt, studies }: { preferences?: MistakeReviewPreferences; mistake: Mistake; attempt?: ExamAttempt; studies: VcaaStudyResources[] }) {
  const exam = attempt ? findCachedVcaaExamForAttempt(attempt, studies) : undefined
  return (
    <CardDescription>
      {attempt ? <>{attempt.title} · {attempt.paper}{exam ? <> · <a className="font-medium text-foreground underline underline-offset-4" href={exam.url} target="_blank" rel="noreferrer">Exam PDF</a></> : null}</> : mistake.attemptId ? "Deleted exam" : "No linked exam"}
      {mistake.totalMarks !== undefined && mistake.marksLost !== undefined ? <> · {mistake.marksLost}/{mistake.totalMarks} marks lost</> : null}
    </CardDescription>
  )
}

function AnswerPanel({ label, value }: { label: string; value?: string }) {
  return (
    <section className="min-w-0 rounded-lg border bg-muted/20 p-4">
      <SectionLabel>{label}</SectionLabel>
      {value?.trim() ? <MarkdownPreview unframed>{value}</MarkdownPreview> : <p className="text-sm text-muted-foreground">Not recorded yet.</p>}
    </section>
  )
}

function StudyQueue({ now, scope, setScope, initialCards, allMistakes, preferences, mistakes, conditions, attempts, studies, onReview, onUndoReview, onPractice, onBrowse, onEdit, onReimport, onToggleSuspend, onSavePreferences }: { now: Date; scope: "due" | "all"; setScope: (scope: "due" | "all") => void; initialCards?: Mistake[]; allMistakes: Mistake[]; conditions: ReactNode; preferences?: MistakeReviewPreferences; onSavePreferences: (preferences: MistakeReviewPreferences) => void; onEdit: (mistake: Mistake) => void; onReimport: (mistake: Mistake) => void; onToggleSuspend: (mistake: Mistake) => void; mistakes: Mistake[]; attempts: ExamAttempt[]; studies: VcaaStudyResources[]; onReview: (mistake: Mistake, rating: ReviewRating, context?: PracticeContext) => void; onUndoReview: (mistake: Mistake) => void; onPractice: (cards: Mistake[]) => void; onBrowse: () => void }) {
  const settings = normalizeMistakeReviewPreferences(preferences)
  const progress = useMemo(() => getPracticeProgress(allMistakes, now), [allMistakes, now])
  const [session, setSession] = useState<{ ids: string[]; ratings: { id: string; rating: ReviewRating }[]; weekly: boolean; week: string; size: number; initialXP: number } | null>(() => initialCards?.length ? { ids: initialCards.map((mistake) => mistake.id), ratings: [], weekly: false, week: progress.week, size: initialCards.length, initialXP: progress.xp } : null)
  const [lastRating, setLastRating] = useState<{ mistake: Mistake; feedback: string } | null>(null)
  const [celebration, setCelebration] = useState(0)
  const mistakeMap = useMemo(() => new Map(allMistakes.map((mistake) => [mistake.id, mistake])), [allMistakes])
  const remaining = session?.ids.filter((id) => mistakeMap.has(id) && !mistakeMap.get(id)!.suspended) ?? []
  const current = remaining.length ? mistakeMap.get(remaining[0]) : undefined
  const completed = session?.ratings.length ?? 0
  // The latest possible Date makes every active card due, keeping the earliest-due-first order.
  const reviewing = !!current
  const active = useMemo(() => reviewing ? [] : getDueMistakes(mistakes, new Date(8.64e15)), [reviewing, mistakes])
  const due = useMemo(() => active.filter((mistake) => Date.parse(mistake.dueAt || getMistakeSchedule(mistake).dueAt) <= now.getTime()), [active, now])
  const queue = scope === "all" ? active : due
  const nextDue = active[0] && getMistakeSchedule(active[0]).dueAt
  const followUp = session && !current ? session.ratings.flatMap(({ id, rating }) => {
    const mistake = mistakeMap.get(id)
    return mistake && !mistake.suspended && (rating === "again" || rating === "hard") ? [{ mistake, rating }] : []
  }) : []
  const missed = followUp.filter(({ rating }) => rating === "again").map(({ mistake }) => mistake)

  const finished = useRef<HTMLHeadingElement>(null)
  const lastCard = lastRating && !current ? mistakeMap.get(lastRating.mistake.id) : undefined
  useEffect(() => {
    if (!reviewing && completed) finished.current?.focus()
  }, [reviewing, completed])

  function undoRating() {
    if (!lastRating) return
    const { mistake } = lastRating
    onUndoReview(mistake)
    setLastRating(null)
    setSession((previous) => previous && ({ ...previous, ids: [mistake.id, ...previous.ids.filter((id) => id !== mistake.id)], ratings: previous.ratings.slice(0, -1) }))
    setCelebration(0)
  }
  useEffect(() => {
    if (!lastRating) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "z" || !isReviewShortcut(event)) return
      event.preventDefault()
      undoRating()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  })

  function start(cards = queue, weekly = false) {
    if (!cards.length) return
    setLastRating(null)
    setSession({ ids: cards.map((mistake) => mistake.id), ratings: [], weekly, week: progress.week, size: weekly ? progress.weeklyTarget : cards.length, initialXP: progress.xp })
  }
  function rate(rating: ReviewRating, context: PracticeContext = {}) {
    if (!current || !session) return
    const reviewContext = { ...context, ...(session.weekly ? { challengeWeek: session.week, challengeSize: session.size } : {}) }
    onReview(current, rating, reviewContext)
    setLastRating({ mistake: current, feedback: practiceFeedback(current, rating, context) })
    if (settings.practiceSound) playPracticeSound()
    if (remaining.length === 1 || isRematch(current) && ["good", "easy"].includes(rating)) setCelebration((value) => value + 1)
    setSession((previous) => previous && ({ ...previous, ids: previous.ids.filter((id) => id !== current.id), ratings: [...previous.ratings, { id: current.id, rating }] }))
  }
  function shuffle() {
    const ids = [...remaining]
    for (let index = ids.length - 1; index > 0; index--) {
      const swap = Math.floor(Math.random() * (index + 1))
      ;[ids[index], ids[swap]] = [ids[swap], ids[index]]
    }
    setSession((previous) => previous && ({ ...previous, ids }))
  }

  if (!session || !current) return <div className="relative mx-auto grid w-full max-w-3xl grid-cols-1 gap-5">
    <PracticeCelebration event={celebration} enabled={settings.practiceEffects!} finish={settings.practiceFinish} />
    <section className="grid grid-cols-1 gap-5 rounded-xl border bg-card p-4 sm:p-8">
      <div className="grid gap-2"><BookOpenCheck className="size-7 text-primary" /><h2 ref={finished} tabIndex={-1} className="scroll-mt-20 text-2xl font-semibold outline-none">{session ? "Session complete" : "Make the next attempt count"}</h2><p className="text-muted-foreground">{session ? `${completed} ${completed === 1 ? "mistake" : "mistakes"} reviewed · +${Math.max(0, progress.xp - session.initialXP)} XP` : "Recall your approach, compare it with the correction, then rate your recall."}</p></div>
      {lastRating && <p role="status" className="text-sm text-success">{lastRating.feedback}</p>}
      {lastCard && <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>Last card due {new Date(getMistakeSchedule(lastCard).dueAt).toLocaleString("en-AU", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span>
        <Button size="sm" variant="outline" aria-keyshortcuts="z" onClick={undoRating}>Undo last grade (Z)</Button>
      </div>}
      {session && <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-y py-4">{RATING_OPTIONS.map(({ rating, label }) => <div key={rating}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 text-xl font-semibold">{session.ratings.filter((value) => value.rating === rating).length}</dd></div>)}</dl>}
      {followUp.length > 0 && <section className="grid justify-items-start gap-2 rounded-lg border bg-muted/20 p-4">
        <h3 className="font-semibold">Needs another look</h3>
        <p className="text-sm text-muted-foreground">Revisit the {count(followUp.length, "card")} you rated Again or Hard without changing the next review dates.</p>
        <Button size="sm" variant="outline" onClick={() => onPractice(followUp.map(({ mistake }) => mistake))}><Play />Practise {count(followUp.length, "card")}</Button>
      </section>}
      <div className="flex flex-wrap items-end gap-3 border-y py-4" role="group" aria-label="Review conditions">
        <div className="grid min-w-0 gap-2"><span id="review-cards-label" className="text-sm font-medium">Cards</span><div role="group" aria-labelledby="review-cards-label" className="flex flex-wrap gap-1">{([["due", REVIEW_FILTER_LABELS.due, due.length], ["all", REVIEW_FILTER_LABELS.all, active.length]] as const).map(([value, label, count]) => <Button key={value} variant={scope === value ? "secondary" : "outline"} aria-pressed={scope === value} onClick={() => setScope(value)}>{label} <span className="tabular-nums opacity-70">{count}</span></Button>)}</div></div>
        {conditions}
      </div>
      <div className="flex flex-wrap gap-2">
        {missed.length > 0 && <Button onClick={() => start(missed)}><RotateCcw />Retry {count(missed.length, "missed card")}</Button>}
        <Button variant={missed.length ? "outline" : "default"} onClick={() => start()} disabled={!queue.length}><Play />{queue.length ? `Start ${count(queue.length, "card")}` : scope === "due" ? "Nothing due" : "No cards"}</Button>
        {settings.practiceTarget! > 1 && queue.length > settings.practiceTarget! && <Button variant="outline" onClick={() => start(queue.slice(0, settings.practiceTarget))}>Start {settings.practiceTarget} cards</Button>}
        {queue.length > 1 && <Button variant="outline" onClick={() => start(queue.slice(0, 1))}>Just one</Button>}
        <Button variant="ghost" onClick={onBrowse}>{session ? "Finish" : "Library"}</Button>
      </div>
      {!session && <p className="text-xs text-muted-foreground">{queue.length ? scope === "all" ? `${queue.length} active ${queue.length === 1 ? "card" : "cards"}, earliest due first. Reviewing early reschedules a card.` : `${queue.length} due. Grading sets the next review date.` : nextDue ? `Next card in ${formatReviewInterval(nextDue, now)}. Missions are available for early practice.` : mistakes.length ? "No cards match these conditions." : "Add a mistake to start practising."}</p>}
    </section>
    <MistakePracticeHub key={[settings.practiceTime, settings.practiceTarget, ...settings.practiceDays ?? []].join("-")} progress={progress} allMistakes={allMistakes} mistakes={mistakes} preferences={preferences} now={now} onSave={onSavePreferences} onStart={start} />
  </div>

  return <div id="review-round" className="relative mx-auto grid w-full max-w-4xl gap-5">
    <PracticeCelebration event={celebration} enabled={settings.practiceEffects!} finish={settings.practiceFinish} />
    <header className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm tabular-nums" role="status">{session.weekly ? "Weekly challenge · " : ""}{completed} reviewed · {remaining.length} remaining <span className="block text-xs text-muted-foreground">Grading sets the next review date.</span></p>
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="ghost" onClick={shuffle} disabled={remaining.length < 2}><Shuffle />Shuffle</Button>
          <Button size="sm" variant="ghost" disabled={remaining.length < 2} onClick={() => setSession({ ...session, ids: [...remaining.slice(1), remaining[0]] })}><SkipForward />Skip</Button>
          <Button size="sm" variant="outline" onClick={() => setSession(completed ? { ...session, ids: [] } : null)}>End session</Button>
        </div>
      </div>
      <Progress value={completed / (completed + remaining.length) * 100} aria-label="Session progress" />
      {lastRating && <div className="flex flex-wrap items-center justify-between gap-2">
        <p key={completed} role="status" className={settings.practiceEffects ? "practice-feedback text-sm text-success" : "text-sm text-success"}>{lastRating.feedback} <span className="text-muted-foreground">+{Math.max(0, progress.xp - session.initialXP)} XP this session</span></p>
        <Button size="sm" variant="outline" aria-keyshortcuts="z" onClick={undoRating}>Undo last grade (Z)</Button>
      </div>}
    </header>
    <ReviewCard mistakes={allMistakes} preferences={preferences} key={current.id + current.updatedAt} mistake={current} attempt={attempts.find((attempt) => attempt.id === current.attemptId)} studies={studies} onRate={rate} onEdit={onEdit} onReimport={onReimport} onToggleSuspend={onToggleSuspend} />
  </div>
}

function ReviewCard({ preferences, mistakes, mistake, attempt, studies, onRate, onEdit, onReimport, onToggleSuspend }: { preferences?: MistakeReviewPreferences; mistakes: Mistake[]; mistake: Mistake; attempt?: ExamAttempt; studies: VcaaStudyResources[]; onRate: (rating: ReviewRating, context?: PracticeContext) => void; onEdit: (mistake: Mistake) => void; onReimport: (mistake: Mistake) => void; onToggleSuspend: (mistake: Mistake) => void }) {
  const [revealed, setRevealed] = useState(false)
  const [confidence, setConfidence] = useState<QuestionConfidence>()
  const submitting = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const [reviewTime] = useState(() => new Date())
  // Keep deck-wide scheduling previews stable when confidence or reveal state changes.
  const previews = useMemo(() => RATING_OPTIONS.map((option) => ({ ...option, dueAt: previewMistakeReview(mistake, option.rating, reviewTime.toISOString(), preferences, mistakes).dueAt })), [mistake, reviewTime, preferences, mistakes])
  const strength = useMemo(() => recallStrength(mistake), [mistake])
  const rematch = useMemo(() => isRematch(mistake), [mistake])
  const answer = useRef<HTMLDivElement>(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    document.getElementById("review-round")?.scrollIntoView({ block: "start" })
  }, [])
  // The reveal button disappears, so focus would fall to the page and a phone would still be looking at the question.
  useEffect(() => {
    if (!revealed || !answer.current) return
    answer.current.focus({ preventScroll: true })
    answer.current.scrollIntoView({ block: "start" })
  }, [revealed])

  function rate(rating: ReviewRating) {
    if (!revealed || submitting.current) return
    submitting.current = true
    buzz()
    try { onRate(rating, { confidence }) } catch (error) {
      submitting.current = false
      toast.error(error instanceof Error ? error.message : "Could not save your review. Try again.")
    }
  }
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!isReviewShortcut(event)) return
      if (!revealed && event.key === " " && !(event.target instanceof HTMLElement && event.target.closest("button"))) { event.preventDefault(); setRevealed(true) }
      const option = RATING_OPTIONS.find((item) => item.shortcut === event.key)
      if (revealed && option) { event.preventDefault(); rate(option.rating) }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  })

  return (
    <article className="grid min-w-0 gap-5">
      <div className="overflow-hidden rounded-xl border bg-card">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
          <div className="flex flex-wrap gap-2"><Badge variant="secondary">{mistake.category}</Badge>{mistake.difficulty === undefined ? null : <Badge variant="outline">Difficulty {mistake.difficulty}/5</Badge>}{mistake.areaOfStudy ? <Badge variant="outline">{mistake.areaOfStudy}</Badge> : null}</div>
          <DropdownMenu><DropdownMenuTrigger render={<Button size="icon-sm" variant="ghost" aria-label="Review card actions" />}><MoreHorizontal /></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuItem onClick={() => onEdit(mistake)}><Pencil />Edit mistake</DropdownMenuItem><DropdownMenuItem onClick={() => onReimport(mistake)}><FileUp />Reimport with changes</DropdownMenuItem><DropdownMenuItem onClick={() => onToggleSuspend(mistake)}>Pause reviews</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
        </header>
        <div className="grid gap-5 p-5 sm:p-8">
          <div className="grid gap-2"><h2 ref={heading} tabIndex={-1} className="text-xl font-semibold outline-none"><MarkdownPreview inline>{mistake.question}</MarkdownPreview></h2><ExamContext mistake={mistake} attempt={attempt} studies={studies} /></div>
          {revealed && <Button variant="link" size="sm" className="justify-self-start px-0" onClick={() => { answer.current?.focus({ preventScroll: true }); answer.current?.scrollIntoView({ block: "start" }) }}>Jump to answer</Button>}
          {mistake.questionText?.trim() ? <MarkdownPreview unframed>{mistake.questionText}</MarkdownPreview> : null}
          <MistakeAttachments attachments={mistake.attachments} />
          <div className="grid gap-2"><p className="text-xs text-muted-foreground">Recall strength · {strength}/3 spaced recalls{rematch ? " · Rematch" : ""}</p><Progress value={strength / 3 * 100} aria-label="Recall strength across different days" /><fieldset disabled={revealed}><legend className="mb-2 text-sm font-medium">Before you reveal: how confident are you?</legend><div className="flex flex-wrap gap-2">{([['low', 'Guessing'], ['medium', 'Unsure'], ['high', 'Confident']] as const).map(([value, label]) => <Button key={value} size="sm" variant={confidence === value ? "secondary" : "outline"} aria-pressed={confidence === value} onClick={() => setConfidence(value)}>{label}</Button>)}</div></fieldset><p className="text-xs text-muted-foreground">Optional. Your prediction stays locked after revealing; every honest attempt earns the same XP.</p></div>
          <div className="grid gap-2"><Label htmlFor="review-recall">Your approach <span className="font-normal text-muted-foreground">(optional)</span></Label><Textarea id="review-recall" defaultValue="" readOnly={revealed} rows={3} placeholder="Try to recall the method before revealing the answer…" className="resize-y" /><p className="text-xs text-muted-foreground">Scratch notes are cleared when you move to another card.</p></div>
        </div>
      </div>
      {revealed ? <div ref={answer} tabIndex={-1} role="region" aria-label="Answer and correction" id="review-answer" className={preferences?.practiceEffects === false ? "grid gap-4 outline-none" : "practice-reveal grid gap-4 outline-none"}><AnswerPanel label="What went wrong" value={mistake.explanation} /><AnswerPanel label="Improved response or method" value={mistake.correction} /></div> : null}
      <footer className={`grid gap-2 rounded-xl border bg-card p-3 ${revealed ? "" : "sticky bottom-[calc(max(var(--mobile-tabbar),var(--keyboard-inset))+0.5rem)] z-10 shadow-lg"}`}>
        {revealed ? <><p className="text-center text-xs text-muted-foreground">How well did you recall the answer?</p><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{previews.map((option) => <Button key={option.rating} aria-keyshortcuts={option.shortcut} variant={option.variant} className="h-auto min-w-0 flex-col px-1.5 py-2 text-center whitespace-normal sm:py-3" onClick={() => rate(option.rating)}><span>{option.label} <kbd className="ml-1 text-xs opacity-60 pointer-coarse:hidden">{option.shortcut}</kbd></span><span className="text-xs font-normal">{option.description}</span><span className="text-xs font-normal opacity-75">Next: {formatReviewInterval(option.dueAt, reviewTime)}</span></Button>)}</div></> : <Button size="lg" aria-keyshortcuts="Space" aria-expanded={false} aria-controls="review-answer" onClick={() => setRevealed(true)}>Reveal answer <kbd className="ml-2 text-xs opacity-70 pointer-coarse:hidden">Space</kbd></Button>}
      </footer>
    </article>
  )
}

type MistakeActions = {
  mistake: Mistake
  attempt?: ExamAttempt
  studies: VcaaStudyResources[]
  onEdit: (mistake: Mistake) => void
  onToggleSuspend: (mistake: Mistake) => void
  onDelete: (mistake: Mistake) => void
  onPractice: (mistake: Mistake) => void
  onReimport: (mistake: Mistake) => void
}

function MistakeDetail({ mistake, attempt, studies, onEdit, onReimport, onToggleSuspend, onDelete, onPractice }: MistakeActions) {
  const schedule = getMistakeSchedule(mistake)
  return (
    <article className="grid min-w-0 shrink-0 grid-cols-1 content-start gap-6 rounded-xl border bg-card p-5 sm:p-6">
      <header className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge variant="secondary">{mistake.suspended ? "Reviews paused" : stateLabel(schedule.state, schedule.resolved)}</Badge>
          <div className="flex gap-1"><Button size="sm" variant="outline" onClick={() => onEdit(mistake)}><Pencil />Edit</Button><DropdownMenu><DropdownMenuTrigger render={<Button size="icon-sm" variant="ghost" aria-label={`More actions for ${mistake.question}`} />}><MoreHorizontal /></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuItem onClick={() => onReimport(mistake)}><FileUp />Reimport with changes</DropdownMenuItem><DropdownMenuItem onClick={() => onToggleSuspend(mistake)}>{mistake.suspended ? "Resume reviews" : "Pause reviews"}</DropdownMenuItem><DropdownMenuItem variant="destructive" onClick={() => onDelete(mistake)}>Delete mistake</DropdownMenuItem></DropdownMenuContent></DropdownMenu></div>
        </div>
        <h2 className="text-xl leading-snug font-semibold"><MarkdownPreview inline>{mistake.question}</MarkdownPreview></h2>
        <ExamContext mistake={mistake} attempt={attempt} studies={studies} />
        <div className="flex flex-wrap gap-2"><Badge variant="outline">{mistake.category}</Badge>{mistake.difficulty === undefined ? null : <Badge variant="outline">Difficulty {mistake.difficulty}/5</Badge>}{mistake.areaOfStudy ? <Badge variant="outline">{mistake.areaOfStudy}</Badge> : null}</div>
      </header>
      {mistake.questionText?.trim() ? <ProseField label="Question" value={mistake.questionText} /> : null}
      <MistakeAttachments attachments={mistake.attachments} />
      <div className="grid gap-4 border-t pt-5"><AnswerPanel label="What went wrong" value={mistake.explanation} /><AnswerPanel label="Improved response or method" value={mistake.correction} /></div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-5"><p className="text-xs text-muted-foreground">{mistake.suspended ? "Resume reviews to add this card to your queue." : `Next review · ${formatDueDate(schedule.dueAt)}`}</p><Button size="sm" onClick={() => onPractice(mistake)}><Play />Practise this mistake</Button></div>
      {mistake.reviewHistory?.length ? <Collapsible className="border-t pt-4"><CollapsibleTrigger className="group/trigger flex w-full items-center justify-between rounded text-sm font-medium">Review history ({mistake.reviewHistory.length})<ChevronDown className="size-4 transition-transform group-data-[panel-open]/trigger:rotate-180" /></CollapsibleTrigger><CollapsibleContent keepMounted><ul className="mt-3 grid max-h-60 gap-2 overflow-y-auto text-xs text-muted-foreground">{mistake.reviewHistory.toSorted((first, second) => Date.parse(second.completedAt) - Date.parse(first.completedAt)).map((review) => <li key={review.id}>{reviewLine(review)}</li>)}</ul></CollapsibleContent></Collapsible> : null}
    </article>
  )
}

function BrowseRow({ mistake, active, selected, now, onOpen, onSelect, onReimport }: {
  mistake: Mistake
  active: boolean
  selected: boolean
  now: Date
  onOpen: () => void
  onSelect: () => void
  onReimport: () => void
}) {
  const schedule = getMistakeSchedule(mistake)
  const isDue = !mistake.suspended && new Date(schedule.dueAt).getTime() <= now.getTime()
  return (
    <li className={"group grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 p-4 " + (active ? "bg-accent" : "hover:bg-muted/50")}>
      <Checkbox className="mt-1" checked={selected} onCheckedChange={() => onSelect()} aria-label={"Select " + mistake.question} />
      <Button variant="ghost" onClick={onOpen} aria-current={active ? "true" : undefined} className="grid h-auto min-w-0 grid-cols-1 justify-items-stretch gap-2 rounded p-0 text-left font-normal whitespace-normal hover:bg-transparent">
        <span className="line-clamp-2 break-words text-sm font-semibold"><MarkdownPreview inline>{mistake.question}</MarkdownPreview></span>
        <span className="text-xs text-muted-foreground">{[mistake.category, mistake.areaOfStudy, mistake.difficulty === undefined ? "" : `Difficulty ${mistake.difficulty}/5`].filter(Boolean).join(" · ")}</span>
        <span className={"text-xs tabular-nums " + (isDue ? "font-medium text-warning" : "text-muted-foreground")}>{mistake.suspended ? "Reviews paused" : isDue ? "Due now" : `Due ${formatDueDate(schedule.dueAt)}`}{mistake.marksLost !== undefined ? ` · ${count(mistake.marksLost, "mark")} lost` : ""}</span>
      </Button>
      <Button size="icon-sm" variant="ghost" onClick={onReimport} aria-label={`Reimport with changes for ${mistake.question}`} title="Reimport with changes"><FileUp /></Button>
    </li>
  )
}


const MERGE_FIELD_LABELS: Record<MistakeMergeField, string> = {
  areaOfStudy: "Topic / Area of Study",
}

function MistakeFieldMergeDialog({
  mistakes,
  onOpenChange,
  onApply,
}: {
  mistakes: Mistake[]
  onOpenChange: (open: boolean) => void
  onApply: (plan: MistakeFieldMergePlan) => void
}) {
  const { isAuthenticated } = useChatGPT()
  const [field, setField] = useState<MistakeMergeField>("areaOfStudy")
  const [analysing, setAnalysing] = useState(false)
  const [progress, setProgress] = useState<ChatGPTProgress | null>(null)
  const [plan, setPlan] = useState<MistakeFieldMergePlan | null>(null)
  const values = useMemo(() => getMistakeFieldValues(mistakes, field), [field, mistakes])
  const counts = useMemo(() => new Map(values.map(({ value, count }) => [value, count])), [values])
  const affectedCount = plan ? countMistakeFieldMergePlan(mistakes, plan) : 0

  function changeField(next: MistakeMergeField) {
    setField(next)
    setPlan(null)
    setProgress(null)
  }

  async function analyse() {
    setAnalysing(true)
    setPlan(null)
    setProgress(null)
    try {
      const { generateMistakeFieldMergePlan } = await import("../lib/mistake-ai")
      setPlan(await generateMistakeFieldMergePlan(field, values, setProgress))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not analyse these labels.")
    } finally {
      setAnalysing(false)
    }
  }

  function apply() {
    if (!plan?.merges.length || !affectedCount) return
    onApply(plan)
    toast.success(`Merged ${affectedCount} ${affectedCount === 1 ? "mistake" : "mistakes"} using the reviewed AI plan`)
    onOpenChange(false)
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Merge fields with ChatGPT</DialogTitle>
          <DialogDescription>
            Send {count(values.length, "distinct label")} and their counts to ChatGPT. Review suggested merges before applying them.
          </DialogDescription>
        </DialogHeader>
        {!isAuthenticated && <ChatGPTConnection />}
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="mistake-merge-field">Field to analyse</FieldLabel>
            <Select disabled={analysing} value={field} onValueChange={(value) => changeField((value ?? "areaOfStudy") as MistakeMergeField)}>
              <SelectTrigger id="mistake-merge-field" className="w-full">
                <SelectValue>{MERGE_FIELD_LABELS[field]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="areaOfStudy">Topic / Area of Study</SelectItem>
              </SelectContent>
            </Select>
            <FieldDescription>{values.length < 2 ? "Add two different topic labels to your mistakes to compare them." : `${values.length} distinct labels available for analysis.`}</FieldDescription>
          </Field>
          {analysing && progress ? <p role="status" aria-live="polite" className="text-sm text-muted-foreground tabular-nums">{formatChatGPTProgress(progress)}</p> : null}
          {plan ? (
            <div className="grid gap-2" aria-live="polite">
              <p className="text-sm font-medium">Suggested merge plan</p>
              {plan.merges.length ? (
                <div className="max-h-72 overflow-y-auto rounded-lg border">
                  {plan.merges.map(({ source, target }) => (
                    <div key={source} className="grid gap-1 border-b px-3 py-2 text-sm last:border-b-0 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-center sm:gap-3">
                      <span className="min-w-0 break-words">{source} <span className="text-muted-foreground">({counts.get(source) ?? 0})</span></span>
                      <span className="text-muted-foreground" aria-hidden="true">→</span>
                      <span className="min-w-0 break-words font-medium">{target}</span>
                    </div>
                  ))}
                </div>
              ) : <p className="rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">ChatGPT found no duplicate or overlapping labels that should be merged.</p>}
              {plan.merges.length ? <FieldDescription>{affectedCount} mistake{affectedCount === 1 ? "" : "s"} will change. All other fields remain unchanged.</FieldDescription> : null}
            </div>
          ) : null}
        </FieldGroup>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          {plan ? (
            <>
              <Button type="button" variant="outline" onClick={() => void analyse()} disabled={!isAuthenticated || analysing || values.length < 2}><NotebookPen />Analyse again</Button>
              {plan.merges.length ? <Button type="button" onClick={apply} disabled={!affectedCount}><Merge />Merge {affectedCount} mistake{affectedCount === 1 ? "" : "s"}</Button> : null}
            </>
          ) : <Button type="button" onClick={() => void analyse()} disabled={!isAuthenticated || analysing || values.length < 2}><NotebookPen />{analysing ? "Analysing…" : "Generate merge plan"}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function MistakesPage({ now, tool: requestedTool, setTool, onSaveLearning, initialStatus, skillId, workspaceSubject, subjects, onSubjectChange, onSaveReviewPreferences, onReduceReviews, data, studies, onLog, onEdit, onReview, onUndoReview, onToggleSuspend, onSetSuspended, onDelete, onImportMistakes, onApplyAutofills, onApplyMergePlan, onApplyEdits, onSaveInsights, onSaveAlternativeDeck }: MistakesPageProps) {
  const saved = useRoutine("mistakes")
  const [mathsExamFilter, setMathsExamFilter] = useState<MathsExamFilter>(saved?.mathsExamFilter ?? "all")
  const [tab, setTab] = useState<PageTab>(saved?.tab ?? (initialStatus === "due" || initialStatus === "study" ? "study"
    : initialStatus === "schedule" || initialStatus === "insights" ? initialStatus : "browse"))
  const [scope, setScope] = useState<"due" | "all">(saved?.scope ?? "due")
  const [search, setSearch] = useState(saved?.search ?? "")
  const deferredSearch = useDeferredValue(search)
  const [browserFilter, setBrowserFilter] = useState<BrowserFilter>(saved?.browserFilter ?? "all")
  const [category, setCategory] = useState(saved?.category ?? "all")
  const [topic, setTopic] = useState(saved?.topic ?? "all")
  const [sort, setSort] = useState<LibrarySort>(saved?.sort ?? "due")
  const [examId, setExamId] = useState(saved?.examId ?? "all")
  const [provider, setProvider] = useState(saved?.provider ?? "all")
  const [resolution, setResolution] = useState<"all" | "unresolved" | "resolved">(saved?.resolution ?? "all")
  const [showFilters, setShowFilters] = useState(false)
  const [studyOptions, setStudyOptions] = useState(false)
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [activeId, setActiveId] = useState<string | null>(null)
  const isWorkspace = useMinWidth(WORKSPACE_MIN_WIDTH)
  const [practice, setPractice] = useState<Mistake[] | null>(null)
  // Each entry point sets its own format, so a JSON round-trip export never leaks into a later PDF export.
  const [chosenFormat, setExportFormat] = useState<ExportFormat | null>(null)
  const [singleTarget, setRoundTripTarget] = useState<{ mistakeId?: string } | null>(null)
  const autofillCandidates = useMemo(() => AI_ENABLED ? data.mistakes.filter(hasEmptyMistakeFields) : [], [data.mistakes])
  const hasMergeableFields = useMemo(() => AI_ENABLED && getMistakeFieldValues(data.mistakes, "areaOfStudy").length >= 2, [data.mistakes])
  const reason = requestedTool === "merge" && !hasMergeableFields ? "Add two different topic labels to compare them."
    : !data.mistakes.length && ["exportMistakes", "reimport", "bulkEdit", "autofill"].includes(requestedTool ?? "") ? "Add a mistake or try a different subject."
    : requestedTool === "autofill" && !autofillCandidates.length ? "Your cards have no empty fields to fill." : null
  const tool = reason ? null : requestedTool
  const exportFormat = tool === "exportMistakes" ? "pdf" : chosenFormat
  const roundTripTarget: { mistakeId?: string } | null = tool === "reimport" ? {} : singleTarget
  const roundTripMistakes = roundTripTarget?.mistakeId === undefined ? data.mistakes : data.mistakes.filter((mistake) => mistake.id === roundTripTarget.mistakeId)
  const reimportMistake = (mistake: Mistake) => setRoundTripTarget({ mistakeId: mistake.id })
  const bulkEditOpen = tool === "bulkEdit"
  const [autofilling, setAutofilling] = useState(false)
  const [autofillProgress, setAutofillProgress] = useState<ChatGPTProgress | null>(null)
  const attemptMap = useMemo(() => new Map(data.attempts.map((attempt) => [attempt.id, attempt])), [data.attempts])
  // App scopes `data` to the subject picked here, so every tab, dialog and save follows it.
  const activeSubject = workspaceSubject ?? "all"
  const mathsSubject = activeSubject !== "all" ? activeSubject : subjects.length === 1 ? subjects[0] : null
  const showMathsExamFilter = mathsSubject !== null && isTwoPaperMathematics(mathsSubject)
  const activeMathsExamFilter = showMathsExamFilter ? mathsExamFilter : "all"
  const visibleMistakes = useMemo(() => data.mistakes.filter((mistake) => {
    const attempt = attemptMap.get(mistake.attemptId)
    const matchesSubject = activeSubject === "all" || sameStudySubject(attempt?.subject ?? mistake.subject, activeSubject)
    return matchesSubject && (!skillId || mistake.itemIds?.includes(skillId)) && matchesMathsExamFilter(attempt, activeMathsExamFilter)
  }), [data.mistakes, attemptMap, activeSubject, activeMathsExamFilter, skillId])
  const [reviewCards, setReviewCards] = useState<Mistake[] | null>(() =>
    initialStatus === "due" && !saved ? getDueMistakes(visibleMistakes, now) : null)
  const dueCount = useMemo(() => countDueMistakes(visibleMistakes, now), [visibleMistakes, now])
  function changeTab(next: PageTab) {
    const reviewDue = next === "study" && dueCount > 0
    setReviewCards(reviewDue ? getDueMistakes(visibleMistakes, now) : null)
    if (reviewDue) setScope("due")
    setTab(next)
  }
  const progress = useMemo(() => tab === "insights" ? getMistakeProgress(visibleMistakes, now) : null, [tab, visibleMistakes, now])
  const topPriority = useMemo(() => AI_ENABLED && tab === "insights" ? buildRevisionPriorities(visibleMistakes).find((item) => item.unresolved > 0) : undefined, [tab, visibleMistakes])
  const alternativeCount = useMemo(() => {
    if (!AI_ENABLED || !data.alternativeMistakeDeck?.cards.length) return 0
    const visibleIds = new Set(visibleMistakes.map((mistake) => mistake.id))
    return data.alternativeMistakeDeck.cards.filter((card) => visibleIds.has(card.sourceMistakeId)).length
  }, [data.alternativeMistakeDeck, visibleMistakes])
  const dueBefore = browserFilter === "due" ? now.getTime() : 0
  const browsing = tab === "browse"
  const needsLibrary = browsing || !!exportFormat || bulkEditOpen
  const filtered = useMemo(() => !needsLibrary ? [] : filterMistakeLibrary(visibleMistakes, attemptMap, dueBefore, {
    browserFilter, category, topic, sort, examId, provider, resolution,
  }), [needsLibrary, visibleMistakes, attemptMap, dueBefore, browserFilter, category, topic, sort, examId, provider, resolution])
  const browsedMistakes = useMemo(() => searchMistakeLibrary(filtered, attemptMap, deferredSearch), [filtered, attemptMap, deferredSearch])
  const selectedMistakes = useMemo(() => selected.size ? browsedMistakes.filter((mistake) => selected.has(mistake.id)) : [], [browsedMistakes, selected])
  const reviewableMistakes = useMemo(() => browsedMistakes.filter((mistake) => !mistake.suspended), [browsedMistakes])
  // ponytail: pagination bounds DOM work; use virtualisation if continuous scrolling is needed.
  const pageSize = 24
  const pageCount = Math.max(1, Math.ceil(browsedMistakes.length / pageSize))
  const currentPage = Math.min(page, pageCount - 1)
  const shownMistakes = browsedMistakes.slice(currentPage * pageSize, (currentPage + 1) * pageSize)
  const activeMistake = activeId === null ? null : browsedMistakes.find((mistake) => mistake.id === activeId) ?? null
  const dueMatches = useMemo(() => getDueMistakes(reviewableMistakes, now), [reviewableMistakes, now])
  const worksheetMistakes = selectedMistakes.length ? selectedMistakes : browsedMistakes
  const categories = useMemo(() => browsing ? [...new Set(visibleMistakes.map((mistake) => mistake.category))].sort() : [], [browsing, visibleMistakes])
  const topics = useMemo(() => browsing ? [...new Set(visibleMistakes.flatMap((mistake) => mistake.areaOfStudy ? [mistake.areaOfStudy] : []))].sort() : [], [browsing, visibleMistakes])
  const exams = useMemo(() => {
    if (!browsing) return []
    const visibleAttemptIds = new Set(visibleMistakes.map((mistake) => mistake.attemptId))
    return data.attempts.filter((attempt) => visibleAttemptIds.has(attempt.id))
  }, [browsing, data.attempts, visibleMistakes])
  const providers = useMemo(() => [...new Set(exams.map((attempt) => attempt.provider))].filter(Boolean).sort(), [exams])
  const examOptions = useMemo(() => [
    { value: "all", label: "All exams", detail: "Any linked exam or no linked exam" },
    ...(provider === "all" ? [{ value: "unlinked", label: "No linked exam", detail: "Mistakes saved without an exam" }] : []),
    ...exams.filter((exam) => provider === "all" || exam.provider === provider).map((exam) => ({ value: exam.id, label: `${exam.title} · ${exam.paper}`, detail: [exam.subject, exam.provider, exam.examYear, new Date(`${exam.completedAt}T00:00:00`).toLocaleDateString("en-AU")].filter(Boolean).join(" · ") })),
  ], [exams, provider])
  const topicOptions = useMemo(() => [{ value: "all", label: "All topics" }, ...topics.map((item) => ({ value: item, label: item }))], [topics])
  const activeFilters = [
    ...(activeSubject !== "all" ? [{ key: "subject", label: activeSubject, clear: () => onSubjectChange("all", tab) }] : []),
    ...(activeMathsExamFilter !== "all" ? [{ key: "paper", label: activeMathsExamFilter === "exam-1" ? "Exam 1" : "Exam 2", clear: () => setMathsExamFilter("all") }] : []),
    ...(search.trim() ? [{ key: "search", label: `Search: ${search.trim()}`, clear: () => setSearch("") }] : []),
    ...(examId !== "all" ? [{ key: "exam", label: `Exam: ${examOptions.find((item) => item.value === examId)?.label ?? "Deleted exam"}`, clear: () => setExamId("all") }] : []),
    ...(provider !== "all" ? [{ key: "provider", label: `Provider: ${provider}`, clear: () => setProvider("all") }] : []),
    ...(category !== "all" ? [{ key: "category", label: `Category: ${category}`, clear: () => setCategory("all") }] : []),
    ...(topic !== "all" ? [{ key: "topic", label: `Topic: ${topic}`, clear: () => setTopic("all") }] : []),
    ...(browserFilter !== "all" ? [{ key: "schedule", label: `Review: ${REVIEW_FILTER_LABELS[browserFilter]}`, clear: () => setBrowserFilter("all") }] : []),
    ...(resolution !== "all" ? [{ key: "resolution", label: `Progress: ${resolution === "resolved" ? "Resolved" : "Unresolved"}`, clear: () => setResolution("all") }] : []),
  ]
  // The Next button sits at the bottom of the list; the new page starts at the top of it.
  const results = useRef<HTMLElement>(null)
  function goToPage(next: number) { setPage(next); results.current?.scrollIntoView({ block: "start" }) }
  function clearSelection() { setSelected(new Set()); setActiveId(null); setPage(0) }
  function resetFilters() { setSearch(""); setCategory("all"); setTopic("all"); setBrowserFilter("all"); setExamId("all"); setProvider("all"); setResolution("all"); clearSelection() }
  function clearAllFilters() { onSubjectChange("all"); setMathsExamFilter("all"); resetFilters() }
  const conditions = <>
    <Field className="w-full sm:w-56">
      <FieldLabel htmlFor="mistakes-subject">Subject</FieldLabel>
      <Select value={activeSubject} onValueChange={(value) => { onSubjectChange(value ?? "all", tab); resetFilters() }}><SelectTrigger id="mistakes-subject" className="w-full min-w-0 [&>span]:truncate"><SelectValue>{activeSubject === "all" ? "All subjects" : activeSubject}</SelectValue></SelectTrigger><SelectContent><SelectItem value="all">All subjects</SelectItem>{subjects.map((subject) => <SelectItem key={subject} value={subject}>{isCurrentSubject(data, subject) ? subject : <span className="text-muted-foreground">{subject} · Completed</span>}</SelectItem>)}</SelectContent></Select>
    </Field>
    {showMathsExamFilter ? <Field className="w-full sm:w-40">
      <FieldLabel htmlFor="mistakes-paper">Paper</FieldLabel>
      <Select value={activeMathsExamFilter} onValueChange={(value) => { setMathsExamFilter((value ?? "all") as MathsExamFilter); resetFilters() }}><SelectTrigger id="mistakes-paper" className="w-full"><SelectValue>{activeMathsExamFilter === "all" ? "All papers" : activeMathsExamFilter === "exam-1" ? "Exam 1" : "Exam 2"}</SelectValue></SelectTrigger><SelectContent><SelectItem value="all">All papers</SelectItem><SelectItem value="exam-1">Exam 1</SelectItem><SelectItem value="exam-2">Exam 2</SelectItem></SelectContent></Select>
    </Field> : null}
  </>
  function toggleSelected(id: string) {
    if (!selected.has(id)) setStudyOptions(true)
    setSelected((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next })
  }
  const scheduleGroups = useMemo(() => {
    if (tab !== "schedule") return []
    const startOfToday = new Date(now)
    startOfToday.setHours(0, 0, 0, 0)
    const upcoming = visibleMistakes
      .filter((mistake) => !mistake.suspended)
      .map((mistake) => ({ mistake, schedule: getMistakeSchedule(mistake) }))
      .toSorted((first, second) => first.schedule.dueAt.localeCompare(second.schedule.dueAt))
    const groups = new Map<string, { key: string; label: string; overdue: boolean; items: typeof upcoming }>()
    for (const entry of upcoming) {
      const dueDate = new Date(entry.schedule.dueAt)
      // Calendar days, not 24-hour chunks, so daylight saving cannot mislabel a day.
      const dayIndex = localDayDifference(dueDate, startOfToday)
      const key = dayIndex <= -1 ? "overdue" : dayIndex === 0 ? "today" : dayIndex === 1 ? "tomorrow" : `day-${dayIndex}`
      let group = groups.get(key)
      if (!group) {
        const label = dayIndex <= -1
          ? "Overdue"
          : dayIndex === 0
            ? "Today"
            : dayIndex === 1
              ? "Tomorrow"
              : dueDate.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" })
        group = { key, label, overdue: dayIndex < 0, items: [] }
        groups.set(key, group)
      }
      group.items.push(entry)
    }
    return [...groups.values()]
  }, [tab, visibleMistakes, now])
  const dueThisWeekCount = useMemo(() => {
    if (tab !== "insights" && tab !== "schedule") return 0
    const horizon = now.getTime() + 7 * 24 * 60 * 60 * 1000
    return visibleMistakes.filter((mistake) => !mistake.suspended && Date.parse(mistake.dueAt || getMistakeSchedule(mistake).dueAt) <= horizon).length
  }, [tab, visibleMistakes, now])

  const topCategory = useMemo(() => {
    if (tab !== "insights") return
    const totals = new Map<string, number>()
    for (const mistake of visibleMistakes) if (mistake.category) totals.set(mistake.category, (totals.get(mistake.category) ?? 0) + 1)
    return [...totals].sort((a, b) => b[1] - a[1])[0]
  }, [tab, visibleMistakes])

  async function autofillEmptyFields() {
    setAutofilling(true)
    setAutofillProgress(null)
    try {
      const { autofillMistakeFields } = await import("../lib/mistake-ai")
      const autofills = await autofillMistakeFields(autofillCandidates, data.attempts, setAutofillProgress, onApplyAutofills)
      const summary = summarizeMistakeAutofills(data.mistakes, autofills)
      if (!summary.fieldCount) {
        toast("ChatGPT could not infer any of the empty fields from the available mistake and exam details.")
        return
      }
      toast.success(`Autofilled ${summary.fieldCount} field${summary.fieldCount === 1 ? "" : "s"} across ${summary.mistakeCount} mistake${summary.mistakeCount === 1 ? "" : "s"}`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not autofill mistake fields.")
    } finally {
      setAutofilling(false)
    }
  }

  return (
    <div className="grid min-w-0 gap-5 lg:gap-6">
      {skillId ? <div className="flex flex-wrap items-center gap-2 text-sm"><span>Related mistakes · {data.learning.curriculumAreas.find((item) => item.id === skillId)?.name ?? "Selected skill"}</span><Button variant="ghost" size="sm" onClick={() => onSubjectChange(activeSubject)}>Clear skill filter</Button></div> : null}
      <PageHeader title="Mistakes" description="Review due cards or find a question">
        <div className="flex min-w-0 flex-wrap items-center gap-1 sm:gap-2">
          {tab !== "alternative" && !skillId && <SavedView options={{ kind: "mistakes", subject: activeSubject, tab, scope, mathsExamFilter: activeMathsExamFilter, browserFilter, search, category, topic, examId, provider, resolution, sort }}
            summary={[tab === "study" ? scope === "due" ? "Review due cards" : "Review all cards" : tab === "browse" ? "Library" : tab === "schedule" ? "Schedule" : "Progress", ...activeFilters.map((filter) => filter.label), `Sort by ${sort}`].join(" · ")} />}
          <Button className="max-sm:flex-1 max-sm:px-2" onClick={onLog}><Plus className="max-[360px]:hidden" />Add mistake</Button>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="More mistake tools" />}><MoreHorizontal /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto max-w-[calc(100vw-2rem)]">
              <DropdownMenuGroup>
              <DropdownMenuLabel>Import and export</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => setTool("bulk")}><FileJson />Bulk import from chatbot or JSON</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setTool("exportMistakes")} disabled={!data.mistakes.length}><FileDown />Export mistakes…</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setTool("reimport")} disabled={!data.mistakes.length}><FileUp />Re-import edited JSON…</DropdownMenuItem>
              </DropdownMenuGroup>
              {AI_ENABLED ? <><DropdownMenuSeparator /><DropdownMenuGroup>
              <DropdownMenuLabel>ChatGPT</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => setTool("autofill")} disabled={!autofillCandidates.length || autofilling}><NotebookPen />Autofill empty fields{autofillCandidates.length ? ` (${autofillCandidates.length})` : ""}</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setTool("bulkEdit")} disabled={!data.mistakes.length}><NotebookPen />Bulk edit with ChatGPT…</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setTool("merge")} disabled={!hasMergeableFields}><Merge />Merge fields{!hasMergeableFields && " · Needs two topics"}</DropdownMenuItem>
              </DropdownMenuGroup></> : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </PageHeader>
      {visibleMistakes.length > 0 && <AIOverview area="mistakes" subject={activeSubject} fingerprint={String(visibleMistakes.length)} />}
      {reason && <Dialog open onOpenChange={() => setTool(null)}><DialogContent>
        <DialogHeader><DialogTitle>No matching cards</DialogTitle><DialogDescription>{reason}</DialogDescription></DialogHeader>
        <DialogFooter><Button onClick={() => setTool(null)}>Back to mistakes</Button></DialogFooter>
      </DialogContent></Dialog>}
      {tool === "autofill" && <ChatGPTRequestDialog action="Autofill empty fields"
        description={`Send ${count(autofillCandidates.length, "mistake")} with missing fields and related exam details to ChatGPT, including questions, corrections, marks and examiner notes. Suggestions fill blank fields as they arrive. You can also edit cards by hand.`}
        onClose={() => setTool(null)} onConfirm={() => void autofillEmptyFields()} />}
      {autofilling && autofillProgress ? <p role="status" aria-live="polite" className="text-sm text-muted-foreground tabular-nums">{formatChatGPTProgress(autofillProgress)}</p> : null}
      <Tabs value={tab} onValueChange={(value) => changeTab(value as PageTab)} className="min-w-0">
        <TabsList aria-label="Mistake sections" className="max-md:flex-wrap max-md:overflow-visible max-sm:w-full max-[360px]:grid max-[360px]:grid-cols-2 max-sm:[&>button]:flex-1 max-sm:[&>button]:px-1.5 max-sm:[&>button]:text-xs">
          <TabsTrigger value="browse" className="px-3">Library</TabsTrigger>
          <TabsTrigger value="study" className="px-3">Review{dueCount ? ` ${dueCount} due` : ""}</TabsTrigger>
          <TabsTrigger value="schedule">Schedule</TabsTrigger>
          {AI_ENABLED ? <TabsTrigger value="alternative">Alternatives{alternativeCount ? ` (${alternativeCount})` : ""}</TabsTrigger> : null}
          <TabsTrigger value="insights">Progress</TabsTrigger>
        </TabsList>
        {tab !== "study" && tab !== "browse" && (data.mistakes.length > 0 || activeSubject !== "all") ? <div className="flex flex-wrap items-end gap-3" role="group" aria-label="Mistake conditions">{conditions}</div> : null}
        <TabsContent value="insights" className="mt-4 grid gap-4">
          {progress?.activeCards ? <>
            <StatGrid>
              <StatTile tone={dueCount ? "warning" : "success"} label={dueCount ? "Ready to review" : "You’re caught up"} value={dueCount}
                hint={<span className="inline-flex items-center gap-1 font-medium text-primary">{dueCount ? "Review now" : "View schedule"}<ArrowRight aria-hidden className="size-3.5" /></span>}
                onClick={() => changeTab(dueCount ? "study" : "schedule")} className="max-md:col-span-2" />
              <StatTile label="Due within 7 days" value={dueThisWeekCount} hint={dueCount ? "Includes cards due now" : "View the week ahead"} onClick={() => changeTab("schedule")} />
              <StatTile tone="success" label="Well-spaced" value={progress.matureCards} hint={<span className="flex items-center gap-2"><Meter value={progress.matureCards} max={progress.activeCards} className="min-w-8 flex-1" barClassName="bg-success" /><span className="shrink-0 tabular-nums">of {progress.activeCards}</span></span>} />
              <StatTile label="Most common error" value={<span className="block truncate text-xl">{topCategory?.[0] ?? "—"}</span>} hint={topCategory ? `${count(topCategory[1], "mistake")} · ${Math.round(topCategory[1] / visibleMistakes.length * 100)}% of these cards` : "Tag mistakes with a category"} className="max-md:col-span-2" />
            </StatGrid>
            <Card>
              <CardHeader><CardTitle>Your progress</CardTitle><CardDescription>{progress.matureCards} of {progress.activeCards} active cards have reached a 21+ day interval.</CardDescription></CardHeader>
              <CardContent className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-8">
                <Progress value={progress.masteryPercent} aria-label="Mistake mastery" />
                <div className="grid grid-cols-3 gap-4 lg:gap-6">
                  <div><p className="text-2xl font-semibold tabular-nums">{Math.round(progress.masteryPercent)}%</p><p className="text-xs text-muted-foreground">Mastery</p></div>
                  <div><p className="text-2xl font-semibold tabular-nums">{progress.recallRate === null ? "—" : Math.round(progress.recallRate) + "%"}</p><p className="text-xs text-muted-foreground">Recall · last 30 days</p></div>
                  <div><p className="text-2xl font-semibold tabular-nums">{progress.reviewsCompleted}</p><p className="text-xs text-muted-foreground">Reviews · last 30 days</p></div>
                </div>
              </CardContent>
            </Card>
          </> : <Empty className="min-h-64 rounded-xl border border-dashed">
            <EmptyHeader>
              <EmptyMedia variant="icon"><BookOpenCheck /></EmptyMedia>
              <EmptyTitle>{visibleMistakes.length ? "Reviews are paused" : "No reviews yet"}</EmptyTitle>
              <EmptyDescription>{visibleMistakes.length ? "Resume a card in the library to track your progress." : data.mistakes.length ? "Choose a different subject or paper to see your reviews." : "Add a mistake and review it to see how often you recall the correction."}</EmptyDescription>
            </EmptyHeader>
            {visibleMistakes.length > 0 && <Button variant="outline" onClick={() => changeTab("browse")}>Open library</Button>}
          </Empty>}
          <RecurringPatterns data={{ ...data, mistakes: visibleMistakes }} onSave={onSaveLearning} />
          {AI_ENABLED && visibleMistakes.length > 0 ? <MistakeInsights data={data} priorityCategory={topPriority?.category} onSave={onSaveInsights} /> : null}
        </TabsContent>
        <TabsContent value="study">{tab === "study" && <StudyQueue now={now} scope={scope} setScope={setScope} initialCards={reviewCards ?? undefined} onSavePreferences={onSaveReviewPreferences} allMistakes={data.mistakes} preferences={data.mistakeReviewPreferences} mistakes={visibleMistakes} conditions={conditions} attempts={data.attempts} studies={studies} onReview={onReview} onUndoReview={onUndoReview} onEdit={onEdit} onReimport={reimportMistake} onToggleSuspend={onToggleSuspend} onPractice={setPractice} onBrowse={() => changeTab("browse")} />}</TabsContent>
        <TabsContent value="schedule" className="mt-4 min-w-0">
          <div className="mb-5 divide-y rounded-lg border bg-card px-4">
            <Collapsible>
              <CollapsibleTrigger className="group/trigger flex w-full items-center justify-between gap-2 py-3 text-sm font-medium">Edit weekly routine<ChevronDown className="size-4 shrink-0 transition-transform group-data-[panel-open]/trigger:rotate-180" /></CollapsibleTrigger>
              <CollapsibleContent className="pb-4"><ReviewRoutine preferences={data.mistakeReviewPreferences} onSave={onSaveReviewPreferences} /></CollapsibleContent>
            </Collapsible>
            <Collapsible>
              <CollapsibleTrigger className="group/trigger flex w-full items-center justify-between gap-2 py-3 text-sm font-medium">Review pacing<ChevronDown className="size-4 shrink-0 transition-transform group-data-[panel-open]/trigger:rotate-180" /></CollapsibleTrigger>
              <CollapsibleContent className="pb-4"><ReviewPacing key={data.mistakeReviewPreferences?.updatedAt ?? "default"} data={data} onSave={onSaveReviewPreferences} onReduce={onReduceReviews} /></CollapsibleContent>
            </Collapsible>
          </div>
          {scheduleGroups.length ? (
            <div className="grid min-w-0 gap-6">
              <div className="grid gap-1">
                <h2 className="text-lg font-semibold">Review schedule</h2>
                <p className="max-w-[68ch] text-sm text-muted-foreground">{dueThisWeekCount
                  ? `${dueThisWeekCount} card${dueThisWeekCount === 1 ? "" : "s"} to review in the next 7 days.`
                  : "Your next review is more than a week away."}</p>
              </div>
              <div className="grid min-w-0 gap-6 lg:gap-8">
                {scheduleGroups.map((group) => (
                  <section key={group.key} className="grid min-w-0 gap-3 border-t pt-4 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-6" aria-label={`Reviews due ${group.label.toLowerCase()}`}>
                    <div className="flex items-baseline justify-between gap-2 sm:flex-col sm:justify-start sm:gap-1">
                      <h3 className={group.overdue ? "font-semibold text-destructive" : "font-semibold"}>{group.label}</h3>
                      <p className="text-xs text-muted-foreground tabular-nums">{group.items.length} {group.items.length === 1 ? "card" : "cards"}</p>
                    </div>
                    <ul className="min-w-0 divide-y rounded-xl border bg-card">
                      {group.items.map(({ mistake, schedule }) => {
                        const attempt = attemptMap.get(mistake.attemptId)
                        return (
                          <li key={mistake.id} className="min-w-0 [contain-intrinsic-size:auto_4rem] [content-visibility:auto]">
                            <Button
                              variant="ghost"
                              onClick={() => onEdit(mistake)}
                              className="grid h-auto min-h-16 w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] justify-items-stretch gap-x-4 gap-y-2 rounded-none px-4 py-3 text-left font-normal whitespace-normal hover:bg-accent focus-visible:relative focus-visible:z-10 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] xl:items-center xl:gap-6"
                            >
                              <span className="grid min-w-0 gap-1">
                                <span className="break-words text-sm font-medium"><MarkdownPreview inline>{mistake.question}</MarkdownPreview></span>
                                {mistake.areaOfStudy ? <span className="break-words text-xs text-muted-foreground">{mistake.areaOfStudy}</span> : null}
                              </span>
                              <span className="grid min-w-0 gap-1">
                                {attempt?.subject || mistake.subject ? <span className="break-words text-sm">{attempt?.subject ?? mistake.subject}</span> : !mistake.attemptId ? <span className="break-words text-sm">Uncategorised</span> : null}
                                {attempt?.title ? <span className="break-words text-xs text-muted-foreground">{attempt.title}</span> : null}
                              </span>
                              <span className="col-start-2 row-span-2 row-start-1 flex flex-col items-end justify-between gap-3 xl:col-auto xl:row-auto xl:flex-row xl:items-center xl:justify-end">
                                {mistake.difficulty === undefined ? null : <Badge variant="outline">Difficulty {mistake.difficulty}/5</Badge>}
                                <Badge variant="secondary">{stateLabel(schedule.state, schedule.resolved)}</Badge>
                                <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                              </span>
                            </Button>
                          </li>
                        )
                      })}
                    </ul>
                  </section>
                ))}
              </div>
            </div>
          ) : (
            <Empty className="min-h-64 border"><EmptyHeader><EmptyMedia variant="icon"><NotebookPen /></EmptyMedia><EmptyTitle>No reviews scheduled</EmptyTitle><EmptyDescription>{visibleMistakes.length ? "Resume a card in the library to schedule it again." : data.mistakes.length ? "Try another subject or paper." : "Add a mistake to schedule your first review."}</EmptyDescription></EmptyHeader></Empty>
          )}
        </TabsContent>
        {AI_ENABLED ? <TabsContent value="alternative" className="mt-4"><MistakeAlternativeDeck key={`${activeSubject}:${activeMathsExamFilter}`} mistakes={visibleMistakes} allMistakes={data.mistakes} attempts={data.attempts} deck={data.alternativeMistakeDeck} onSave={onSaveAlternativeDeck} /></TabsContent> : null}
        <TabsContent value="browse">
          <div className="grid min-w-0 grid-cols-1 gap-3">
            {data.mistakes.length > 0 && <>
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <div className="relative min-w-0 flex-1"><Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" /><Input type="search" className="pl-8" value={search} onChange={(event) => { setSearch(event.target.value); clearSelection() }} placeholder="Search" aria-label="Search mistake cards" /></div>
              <div className={`min-w-0 max-sm:order-last max-sm:w-full ${showFilters ? "" : "max-sm:hidden"}`}>
                <Select items={{ due: "Due date", newest: "Newest first", oldest: "Oldest first", marks: "Most marks lost", question: "Question order" }} value={sort} onValueChange={(value) => { setSort((value ?? "due") as LibrarySort); setPage(0) }}>
                  <SelectTrigger className="min-w-0 max-sm:w-full" aria-label="Sort mistakes"><span className="text-muted-foreground">Sort:</span><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="due">Due date</SelectItem><SelectItem value="newest">Newest first</SelectItem><SelectItem value="oldest">Oldest first</SelectItem><SelectItem value="marks">Most marks lost</SelectItem><SelectItem value="question">Question order</SelectItem></SelectContent>
                </Select>
              </div>
              <Button className="max-sm:gap-1 max-sm:px-2" variant="outline" onClick={() => setShowFilters((open) => !open)} aria-expanded={showFilters} aria-controls="mistake-library-filters"><SlidersHorizontal />Filters{activeFilters.length ? <Badge variant="secondary" className="px-1.5 tabular-nums">{activeFilters.length}</Badge> : null}</Button>
            </div>
            <div className={`flex flex-wrap items-end gap-3 ${showFilters ? "" : "max-sm:hidden"}`} role="group" aria-label="Mistake conditions">{conditions}</div>
            {showFilters ? <section id="mistake-library-filters" aria-labelledby="mistake-filters-heading" className="grid min-w-0 gap-4 rounded-xl border bg-muted/20 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div><h2 id="mistake-filters-heading" className="text-sm font-medium">Filter mistakes</h2><p className="mt-1 text-xs text-muted-foreground">Combine filters to narrow your library. Results update as you choose.</p></div>
                <span className="text-xs text-muted-foreground tabular-nums" role="status">{browsedMistakes.length} matching {browsedMistakes.length === 1 ? "mistake" : "mistakes"}</span>
              </div>
              <div className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                <Field className="min-w-0">
                  <FieldLabel htmlFor="mistake-filter-provider">Exam provider</FieldLabel>
                  <Select value={provider} onValueChange={(value) => { const next = value ?? "all"; setProvider(next); if (next !== "all" && attemptMap.get(examId)?.provider !== next) setExamId("all"); clearSelection() }}>
                    <SelectTrigger id="mistake-filter-provider" className="w-full"><SelectValue>{provider === "all" ? "All providers" : provider}</SelectValue></SelectTrigger>
                    <SelectContent><SelectItem value="all">All providers</SelectItem>{providers.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent>
                  </Select>
                </Field>
                <Field className="min-w-0 xl:col-span-2">
                  <FieldLabel htmlFor="mistake-filter-exam">Linked exam</FieldLabel>
                  <Combobox items={examOptions} value={examOptions.find((item) => item.value === examId) ?? examOptions[0]} itemToStringLabel={(item) => item.label} filter={(item, query) => `${item.label} ${item.detail}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())} onValueChange={(value) => { setExamId(value?.value ?? "all"); clearSelection() }} autoHighlight>
                    <ComboboxTrigger id="mistake-filter-exam" render={<Button variant="outline" className="w-full min-w-0 justify-between bg-card font-normal" />}><span className="truncate text-left"><ComboboxValue /></span></ComboboxTrigger>
                    <ComboboxContent className="min-w-0">
                      <div className="border-b p-2"><ComboboxInput className="w-full" showTrigger={false} placeholder="Search exam name, paper or year…" aria-label="Search linked exams" /></div>
                      <ComboboxEmpty>No exams match your search.</ComboboxEmpty>
                      <ComboboxList>{(item) => <ComboboxItem key={item.value} value={item} className="items-start py-2"><span className="grid min-w-0 gap-0.5"><span className="text-wrap break-words">{item.label}</span><span className="text-xs text-wrap text-muted-foreground">{item.detail}</span></span></ComboboxItem>}</ComboboxList>
                    </ComboboxContent>
                  </Combobox>
                </Field>
                <Field className="min-w-0">
                  <FieldLabel htmlFor="mistake-filter-category">Mistake category</FieldLabel>
                  <Select value={category} onValueChange={(value) => { setCategory(value ?? "all"); clearSelection() }}>
                    <SelectTrigger id="mistake-filter-category" className="w-full min-w-0 [&>span]:truncate"><SelectValue>{category === "all" ? "All categories" : category}</SelectValue></SelectTrigger>
                    <SelectContent><SelectItem value="all">All categories</SelectItem>{categories.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent>
                  </Select>
                </Field>
                <Field className="min-w-0">
                  <FieldLabel htmlFor="mistake-filter-topic">Topic</FieldLabel>
                  <Combobox items={topicOptions} value={topicOptions.find((item) => item.value === topic) ?? topicOptions[0]} onValueChange={(value) => { setTopic(value?.value ?? "all"); clearSelection() }} autoHighlight>
                    <ComboboxTrigger id="mistake-filter-topic" render={<Button variant="outline" className="w-full min-w-0 justify-between bg-card font-normal" />}><span className="truncate text-left"><ComboboxValue /></span></ComboboxTrigger>
                    <ComboboxContent className="min-w-0"><div className="border-b p-2"><ComboboxInput className="w-full" showTrigger={false} placeholder="Search topics…" aria-label="Search topics" /></div><ComboboxEmpty>No topics match your search.</ComboboxEmpty><ComboboxList>{(item) => <ComboboxItem key={item.value} value={item}><span className="text-wrap break-words">{item.label}</span></ComboboxItem>}</ComboboxList></ComboboxContent>
                  </Combobox>
                </Field>
                <Field className="min-w-0">
                  <FieldLabel htmlFor="mistake-filter-review">Review status</FieldLabel>
                  <Select value={browserFilter} onValueChange={(value) => { setBrowserFilter((value ?? "all") as BrowserFilter); clearSelection() }}>
                    <SelectTrigger id="mistake-filter-review" className="w-full"><SelectValue>{REVIEW_FILTER_LABELS[browserFilter]}</SelectValue></SelectTrigger>
                    <SelectContent>{Object.entries(REVIEW_FILTER_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
                  </Select>
                </Field>
              </div>
              <fieldset className="grid gap-2 border-t pt-3">
                <legend className="sr-only">Progress</legend>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <span className="text-sm font-medium">Progress</span>
                  <div className="flex flex-wrap gap-1" role="group" aria-label="Filter by progress">
                    {([['all', 'Any progress'], ['unresolved', 'Unresolved'], ['resolved', 'Resolved']] as const).map(([value, label]) => <Button key={value} size="sm" variant={resolution === value ? "secondary" : "ghost"} aria-pressed={resolution === value} onClick={() => { setResolution(value); clearSelection() }}>{label}</Button>)}
                  </div>
                  <p className="text-xs text-muted-foreground">Focus on mistakes that still need practice, or revisit resolved ones.</p>
                </div>
              </fieldset>
            </section> : null}
            {activeFilters.length ? <div className="flex min-w-0 flex-wrap items-center gap-2" aria-label="Active filters">
              {activeFilters.map((filter) => <Button key={filter.key} size="sm" variant="secondary" className="h-auto min-h-7 max-w-full py-1" onClick={() => { filter.clear(); clearSelection() }} aria-label={`Remove filter: ${filter.label}`}><span className="truncate">{filter.label}</span><X className="size-3" /></Button>)}
              <Button size="sm" variant="ghost" onClick={clearAllFilters}>Clear all</Button>
            </div> : null}
            </>}
            {browsedMistakes.length ? <>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-muted-foreground tabular-nums" role="status">{browsedMistakes.length} {browsedMistakes.length === 1 ? "mistake" : "mistakes"}{browsedMistakes.length !== visibleMistakes.length ? ` of ${visibleMistakes.length}` : ""}{shownMistakes.length < browsedMistakes.length ? ` · ${currentPage * pageSize + 1}–${currentPage * pageSize + shownMistakes.length}` : ""}</span>
              <Button className="sm:hidden" variant="outline" size="sm" aria-expanded={studyOptions} aria-controls="library-study-options" onClick={() => setStudyOptions(!studyOptions)}>Study options<ChevronDown className={studyOptions ? "rotate-180" : ""} /></Button>
            </div>
            <div id="library-study-options" className={`flex-wrap items-center gap-2 ${studyOptions ? "flex" : "hidden sm:flex"}`}>
              {dueMatches.length > 0 && dueMatches.length !== dueCount && <Button size="sm" onClick={() => { setReviewCards(dueMatches); setTab("study") }}><BookOpenCheck />Review {dueMatches.length} due</Button>}
              {worksheetMistakes.length > 0 && <Button size="sm" variant="outline" className="h-auto min-h-9 max-w-full whitespace-normal" onClick={() => setPractice(worksheetMistakes)}><Play />Practise {worksheetMistakes.length}{selectedMistakes.length ? " selected" : ""} without rescheduling</Button>}
              {reviewableMistakes.length > dueMatches.length && <Button size="sm" variant="ghost" className="h-auto min-h-9 max-w-full whitespace-normal" onClick={() => { setReviewCards(reviewableMistakes); setTab("study") }}>Review all {reviewableMistakes.length} and update dates</Button>}
              {!reviewableMistakes.length && browsedMistakes.length > 0 && <p className="text-xs text-muted-foreground">Reviews are paused for these cards.</p>}
              <div className="flex flex-wrap items-center gap-3 sm:ml-auto"><Label className="flex items-center gap-2"><Checkbox disabled={!browsedMistakes.length} checked={browsedMistakes.length > 0 && selectedMistakes.length === browsedMistakes.length} indeterminate={selectedMistakes.length > 0 && selectedMistakes.length < browsedMistakes.length} onCheckedChange={(checked) => setSelected(checked ? new Set(browsedMistakes.map((mistake) => mistake.id)) : new Set())} />Select all {count(browsedMistakes.length, "result")}</Label></div>
            </div>
            {selectedMistakes.length ? <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-muted p-3" aria-label="Selected card actions"><span className="mr-auto text-sm font-medium tabular-nums">{selectedMistakes.length} selected</span><Button size="sm" variant="outline" disabled={selectedMistakes.every((mistake) => mistake.suspended)} onClick={() => { onSetSuspended(selectedMistakes.map((mistake) => mistake.id), true); setSelected(new Set()) }}>Pause reviews</Button><Button size="sm" variant="outline" disabled={selectedMistakes.every((mistake) => !mistake.suspended)} onClick={() => { onSetSuspended(selectedMistakes.map((mistake) => mistake.id), false); setSelected(new Set()) }}>Resume reviews</Button>{AI_ENABLED ? <Button size="sm" variant="outline" onClick={() => setTool("bulkEdit")}><NotebookPen />Edit with ChatGPT</Button> : null}<Button size="sm" variant="outline" onClick={() => setExportFormat("pdf")}><FileDown />Export selected</Button><Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}><X />Clear selection</Button></div> : null}
            <WorkspaceSplit id="mistakes" primary={
              <section ref={results} className="grid min-w-0 scroll-mt-16 gap-3" aria-label="Mistake results">
                <ol className="grid min-w-0 divide-y overflow-hidden rounded-xl border bg-card">
                  {shownMistakes.map((mistake) => <BrowseRow key={mistake.id} mistake={mistake} now={now} active={mistake.id === activeId} selected={selected.has(mistake.id)} onOpen={() => setActiveId(mistake.id)} onSelect={() => toggleSelected(mistake.id)} onReimport={() => reimportMistake(mistake)} />)}
                </ol>
                {pageCount > 1 ? <nav aria-label="Library pages" className="flex items-center justify-between gap-2">
                  <Button size="sm" variant="outline" disabled={currentPage === 0} onClick={() => goToPage(currentPage - 1)}>Previous</Button>
                  <span className="text-xs text-muted-foreground tabular-nums" role="status">Page {currentPage + 1} of {pageCount}</span>
                  <Button size="sm" variant="outline" disabled={currentPage + 1 >= pageCount} onClick={() => goToPage(currentPage + 1)}>Next</Button>
                </nav> : null}
              </section>
              } secondary={isWorkspace ? <div className="min-w-0 lg:sticky lg:top-4">{activeMistake
                ? <MistakeDetail mistake={activeMistake} attempt={attemptMap.get(activeMistake.attemptId)} studies={studies} onEdit={onEdit} onReimport={reimportMistake} onToggleSuspend={onToggleSuspend} onDelete={onDelete} onPractice={(target) => setPractice([target])} />
                : <div className="grid min-h-80 place-content-center gap-3 rounded-xl border border-dashed p-8 text-center"><NotebookPen className="mx-auto size-7 text-muted-foreground" /><h2 className="font-medium">Pick a mistake</h2><p className="max-w-xs text-sm text-muted-foreground">Read through the question, see what tripped you up, and practise the better approach.</p></div>}</div> : null}
            />
            {!isWorkspace && activeMistake ? <Dialog open onOpenChange={(open) => { if (!open) setActiveId(null) }}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl"><DialogHeader><DialogTitle>Mistake details</DialogTitle><DialogDescription>Look over the question and how you’ll tackle it next time.</DialogDescription></DialogHeader><MistakeDetail mistake={activeMistake} attempt={attemptMap.get(activeMistake.attemptId)} studies={studies} onEdit={onEdit} onReimport={reimportMistake} onToggleSuspend={onToggleSuspend} onDelete={onDelete} onPractice={(target) => setPractice([target])} /></DialogContent></Dialog> : null}

            </> : <Empty className="min-h-64 rounded-xl border border-dashed"><EmptyHeader><EmptyMedia variant="icon"><NotebookPen /></EmptyMedia><EmptyTitle>{data.mistakes.length ? "No matching mistakes" : "No mistakes yet"}</EmptyTitle><EmptyDescription>{data.mistakes.length ? "Try a different search or clear your filters." : "Save a missed question here so you can come back to it later, with or without an exam."}</EmptyDescription></EmptyHeader>{data.mistakes.length ? <Button variant="outline" onClick={clearAllFilters}>Clear filters</Button> : <Button onClick={onLog}><Plus />Add mistake</Button>}</Empty>}
          </div>
        </TabsContent>
      </Tabs>
      {practice ? <MistakePractice mistakes={practice} returnLabel={tab === "study" ? "Back to review summary" : undefined} onClose={() => setPractice(null)} /> : null}
      {tool === "bulk" ? (
        <MistakeJsonImportDialog
          open
          attempts={data.attempts}
          onOpenChange={() => setTool(null)}
          onSaveMistakes={onImportMistakes}
        />
      ) : null}
      {exportFormat ? <MistakeExportDialog initialFormat={exportFormat} mistakes={data.mistakes} current={browsedMistakes} selected={selectedMistakes} attempts={data.attempts} onOpenChange={(open) => { if (!open) { setTool(null); setExportFormat(null) } }} /> : null}
      {roundTripTarget ? <MistakeRoundTripDialog mistakes={roundTripMistakes} singleMistake={roundTripTarget.mistakeId !== undefined} onExport={() => {
        if (roundTripTarget.mistakeId !== undefined) {
          void exportMistakes("json", roundTripMistakes, data.attempts).then((downloaded) => { if (downloaded) toast.success("Export downloaded") }).catch((error) => toast.error(error instanceof Error ? error.message : "Could not export mistake."))
        } else {
          setTool(null); setRoundTripTarget(null); setExportFormat("json")
        }
      }} onOpenChange={(open) => { if (!open) { setTool(null); setRoundTripTarget(null) } }} onApply={(edits) => { onApplyEdits(edits); toast.success(`Updated ${edits.length} ${edits.length === 1 ? "mistake" : "mistakes"}`) }} /> : null}
      {bulkEditOpen ? <MistakeBulkEditDialog mistakes={data.mistakes} current={browsedMistakes} selected={selectedMistakes} attempts={data.attempts} onOpenChange={() => setTool(null)} onApply={onApplyEdits} /> : null}
      {tool === "merge" ? <MistakeFieldMergeDialog mistakes={data.mistakes} onOpenChange={() => setTool(null)} onApply={onApplyMergePlan} /> : null}
    </div>
  )
}

function RecurringPatterns({ data, onSave }: { data: AppData; onSave: (learning: LearningWorkspaceUpdate) => void }) {
  const patterns = buildMistakePatterns(data.mistakes, data.attempts).slice(0, 5)
  if (!patterns.length) return null
  return <Card><CardHeader><CardTitle>Recurring mistakes</CardTitle><CardDescription>Repeated errors to target in your next revision.</CardDescription></CardHeader><CardContent className="grid gap-4">
    <ul className="grid gap-3">{patterns.map((pattern) => <li key={pattern.key}><p className="text-sm font-medium">{pattern.topic ?? (pattern.subject || "Mistakes")} · {pattern.category}</p><p className="text-sm text-muted-foreground">{pattern.cards} cards across {pattern.papers} papers · {pattern.open} open</p></li>)}</ul>
    <Button className="justify-self-start" variant="outline" onClick={() => {
      const result = planPatternRevision(data.learning, data, undefined, 5)
      if (result.count) onSave((learning) => planPatternRevision(learning, data, undefined, 5).learning)
      toast.success(result.count ? `Planned ${count(result.count, "follow-up")}` : "No new follow-ups: already planned or no study days available")
    }}>Plan follow-up</Button>
  </CardContent></Card>
}

function ReviewPacing({ data, onSave, onReduce }: { data: AppData; onSave: (preferences: MistakeReviewPreferences) => void; onReduce: (days: number, target: number) => void }) {
  const preferences = normalizeMistakeReviewPreferences(data.mistakeReviewPreferences)
  const [spacing, setSpacing] = useState(preferences.spacingMultiplier)
  const [retry, setRetry] = useState(preferences.retryHours)
  const retryMinutes = Math.round(retry * 60)
  const retryLabel = [retryMinutes >= 60 && count(Math.floor(retryMinutes / 60), "hour"), retryMinutes % 60 && count(retryMinutes % 60, "minute")].filter(Boolean).join(" ")
  const [maximum, setMaximum] = useState(preferences.maximumIntervalDays)
  const [days, setDays] = useState(7)
  const [target, setTarget] = useState(5)
  const now = useTickingNow(30_000).getTime()
  // Memoised: dragging a slider fires this per step, and it reschedules the whole deck.
  const changes = useMemo(() => reduceMistakeReviews(data.mistakes, days, target, now), [data.mistakes, days, target, now])
  return <div className="grid min-w-0 gap-5">
    <p className="text-sm text-muted-foreground">These settings apply to all subjects and sync with Folio when signed in. You can practise any card early.</p>
    <div className="grid gap-4 sm:grid-cols-3">
      <Label className="grid gap-2 text-sm">Successful review spacing · {spacing.toFixed(1)}×<Slider min={0.5} max={3} step={0.1} aria-label="Successful review spacing" aria-valuetext={`${spacing.toFixed(1)} times`} value={spacing} onValueChange={(value) => setSpacing(Number(value))} /></Label>
      <Label className="grid gap-2 text-sm">Retry after a miss · {retryLabel}<Slider min={1 / 6} max={168} step={1 / 6} aria-label="Retry after a miss" aria-valuetext={retryLabel} value={retry} onValueChange={(value) => setRetry(Number(value))} /></Label>
      <Label className="grid gap-2 text-sm">Longest interval · {maximum} days<Slider min={7} max={365} step={1} aria-label="Longest interval" aria-valuetext={`${maximum} days`} value={maximum} onValueChange={(value) => setMaximum(Number(value))} /></Label>
    </div>
    <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => { setSpacing(1); setRetry(1 / 6); setMaximum(365) }}>Frequent reviews</Button><Button variant="outline" onClick={() => { setSpacing(1.5); setRetry(24); setMaximum(180) }}>Relaxed defaults</Button><Button disabled={spacing === preferences.spacingMultiplier && retry === preferences.retryHours && maximum === preferences.maximumIntervalDays} onClick={() => { onSave({ ...preferences, spacingMultiplier: spacing, retryHours: retry, maximumIntervalDays: maximum, updatedAt: new Date().toISOString() }); toast.success("Review pacing saved") }}>Save pacing</Button></div>
    <div className="grid gap-4 border-t pt-4">
      {preferences.lighterUntil && Date.parse(preferences.lighterUntil) > now ? <div className="flex flex-wrap items-center gap-2"><p className="text-sm">Lighter schedule until {new Date(preferences.lighterUntil).toLocaleDateString("en-AU", { day: "numeric", month: "short" })}</p><Button variant="outline" onClick={() => { onSave({ ...preferences, lighterUntil: undefined, updatedAt: new Date().toISOString() }); toast.success("Lighter period ended") }}>End lighter period</Button></div> : null}
      <h3 className="font-medium">Reduce upcoming reviews</h3>
      <div className="grid gap-4 sm:grid-cols-2"><Label className="grid gap-2 text-sm">Next {count(days, "day")}<Slider min={1} max={90} step={1} aria-label="Lighter schedule duration" aria-valuetext={`${days} days`} value={days} onValueChange={(value) => setDays(Number(value))} /></Label><Label className="grid gap-2 text-sm">{target === 0 ? "Take a break" : `Up to ${count(target, "scheduled question")} per day`}<Slider min={0} max={50} step={1} aria-label="Daily review limit" aria-valuetext={target === 0 ? "Take a break" : `${target} questions per day`} value={target} onValueChange={(value) => setTarget(Number(value))} /></Label></div>
      <p className="text-sm text-muted-foreground">{count(changes.size, "question")} will move to later dates. Overflow is spread beyond this period around existing reviews. A break resumes at up to 10 questions a day. You keep your review history and can practise early. New reviews also respect this target during the period.</p>
      <Button className="h-auto min-h-9 w-fit max-w-full whitespace-normal" variant="outline" disabled={!changes.size} onClick={() => onReduce(days, target)}>Start lighter period · move {count(changes.size, "date")}</Button>
    </div>
  </div>
}
