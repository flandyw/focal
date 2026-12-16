import { isTwoPaperMathematics } from "../lib/study-score"
import { useBackClose } from "../lib/mobile"
import { useMemo, useRef, useState, type FormEvent } from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { Button } from "./ui/button"
import { SubjectCombobox } from "./subject-combobox"
import { DiscardChangesDialog } from "./discard-changes-dialog"
import { ArrowLeft, ChevronDown } from "lucide-react"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "./ui/field"
import { Input } from "./ui/input"
import { Textarea } from "./ui/textarea"
import { QuestionResultsEditor } from "./question-results-editor"
import { PerformanceContextFields } from "./performance-context-fields"
import { validateBreakdown } from "../lib/marking"
import { analyseAttempt, findAttemptReferenceForYear, formatExamTitle, formatReferenceName, validateAttempt, type AssessmentReference, type ExamAttempt, type QuestionResult } from "../lib/exam-data"
import { getKnownExamMarks } from "../lib/exam-conditions"
import { firstPreferredSubject, prioritiseSubjects } from "../lib/subjects"
import { hasPerformanceContext, type PerformanceContext } from "../lib/performance-context"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible"
import { localDate } from "../lib/local-date"
import { count } from "../lib/utils"

export type ExamPaperDraft = {
  subject: string
  provider: string
  examYear: number
  paper: string
  rawMax?: number
}

type ExamEntryProps = {
  attempts: ExamAttempt[]
  references: AssessmentReference[]
  preferredSubjects: string[]
  comparisonYear: number
  initialAttempt?: ExamAttempt | null
  initialPaper?: ExamPaperDraft | null
  onOpenChange: (open: boolean) => void
  onSave: (attempt: ExamAttempt, logMistake: boolean) => void
}

function ExamSheetBack() {
  const close = useRef<HTMLButtonElement>(null)
  useBackClose(close)
  return <DialogPrimitive.Close ref={close} hidden aria-hidden tabIndex={-1} />
}

function subjectPaperOptions(subjectName: string, references: AssessmentReference[]) {
  return [...new Set(references
    .filter((item) => item.studyName.toLowerCase() === subjectName.trim().toLowerCase())
    .map((item) => formatReferenceName(item.name)))].toSorted()
}

function shouldShowPaper(subjectName: string, options: string[]) {
  return isTwoPaperMathematics(subjectName) || options.length === 0 || options.some((option) => /\b(?:exam|paper)\s*[12]\b/i.test(option))
}

export function ExamSheet({ attempts, references, preferredSubjects, comparisonYear, initialAttempt, initialPaper, onOpenChange, onSave }: ExamEntryProps) {
  const subjects = useMemo(
    () => prioritiseSubjects([...preferredSubjects, ...references.map((item) => item.studyName)], preferredSubjects),
    [references, preferredSubjects],
  )
  const defaultSubject = firstPreferredSubject(subjects, preferredSubjects)
  const defaultRawMax = getKnownExamMarks(defaultSubject, "") ?? 100
  const [subject, setSubject] = useState(initialAttempt?.subject ?? initialPaper?.subject ?? defaultSubject)
  const [provider, setProvider] = useState(initialAttempt?.provider ?? initialPaper?.provider ?? "VCAA")
  const [examYear, setExamYear] = useState(() => initialAttempt?.examYear ?? initialPaper?.examYear ?? new Date().getFullYear())
  const [paper, setPaper] = useState(initialAttempt?.paper ?? initialPaper?.paper ?? "")
  const [today] = useState(() => localDate(new Date()))
  const [completedAt, setCompletedAt] = useState(initialAttempt?.completedAt ?? today)
  // Blank, not 0: a stray save must not log a real-looking 0%.
  const [rawScore, setRawScore] = useState(initialAttempt?.rawScore ?? Number.NaN)
  const [rawMax, setRawMax] = useState(initialAttempt?.rawMax ?? (initialPaper ? initialPaper.rawMax ?? Number.NaN : defaultRawMax))
  const autofilledMax = useRef<number | null>(initialAttempt || initialPaper ? null : getKnownExamMarks(defaultSubject, ""))
  const [comment, setComment] = useState(initialAttempt?.comment ?? "")
  const [performanceContext, setPerformanceContext] = useState<PerformanceContext>(initialAttempt?.performanceContext ?? {})
  const [questionResults, setQuestionResults] = useState<QuestionResult[]>(initialAttempt?.questionResults ?? [])
  const [error, setError] = useState<string | null>(null)
  const [initialSnapshot] = useState(() => JSON.stringify({
    subject, provider, examYear, paper, completedAt, rawScore, rawMax,
    comment, performanceContext, questionResults,
  }))
  const dirty = JSON.stringify({
    subject, provider, examYear, paper, completedAt, rawScore, rawMax,
    comment, performanceContext, questionResults,
  }) !== initialSnapshot
  const [confirmingClose, setConfirmingClose] = useState(false)

  function handleOpenChange(next: boolean) {
    if (!next && dirty) {
      setConfirmingClose(true)
      return
    }
    onOpenChange(next)
  }
  const paperOptions = useMemo(() => subjectPaperOptions(subject, references), [references, subject])
  const showPaper = shouldShowPaper(subject, paperOptions) || (initialPaper?.subject === subject && /\d/.test(initialPaper.paper))
  const effectivePaper = showPaper ? paper : (initialAttempt?.subject === subject ? initialAttempt.paper : "Exam")
  const reference = findAttemptReferenceForYear({ subject, paper: effectivePaper }, references, comparisonYear)
  const scaled = reference && rawMax > 0 && Number.isFinite(rawScore) ? analyseAttempt({ rawScore, rawMax }, reference) : null
  function changeSubject(next: string) {
    setSubject(next)
    setError(null)
    const nextShowPaper = shouldShowPaper(next, subjectPaperOptions(next, references))
    const marks = getKnownExamMarks(next, nextShowPaper ? paper : "")
    if (marks) {
      setRawMax(marks)
      autofilledMax.current = marks
    } else if (autofilledMax.current !== null && rawMax === autofilledMax.current) {
      setRawMax(100)
      autofilledMax.current = null
    }
  }
  function changePaper(next: string) {
    setPaper(next)
    const marks = getKnownExamMarks(subject, next)
    if (marks) {
      setRawMax(marks)
      autofilledMax.current = marks
    }
  }

  function reset() {
    setSubject(defaultSubject)
    setProvider("VCAA")
    setExamYear(new Date().getFullYear())
    setPaper("")
    setCompletedAt(localDate(new Date()))
    setRawScore(Number.NaN)
    setRawMax(defaultRawMax)
    autofilledMax.current = getKnownExamMarks(defaultSubject, "")
    setComment("")
    setPerformanceContext({})
    setQuestionResults([])
    setError(null)
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const logMistake = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "mistake"
    const scoreError = validateAttempt({ rawScore, rawMax })
    if (!subject.trim() || (showPaper && !paper.trim())) {
      setError("Subject and paper are required.")
      return
    }
    if (!Number.isInteger(examYear) || examYear < 1990 || examYear > 2100) return setError("Enter a year between 1990 and 2100.")
    if (!completedAt) return setError("Choose the date you completed the exam.")
    if (scoreError) {
      setError(scoreError)
      return
    }
    const questionError = validateBreakdown(questionResults, rawScore, rawMax)
    if (questionError) return setError(questionError)
    const timestamp = new Date().toISOString()
    const nextPaper = showPaper ? paper.trim() : (initialAttempt?.subject === subject ? initialAttempt.paper : "Exam")
    onSave({
      id: initialAttempt?.id ?? crypto.randomUUID(),
      subject: subject.trim(),
      provider: provider.trim() || "Other",
      title: formatExamTitle(provider.trim() || "Other", examYear, subject),
      examYear,
      paper: nextPaper,
      // An explicit type only stays valid for the same subject and paper; otherwise it is inferred from the paper text.
      paperType: initialAttempt?.subject.trim() === subject.trim() && initialAttempt.paper.trim() === nextPaper.trim() ? initialAttempt.paperType : undefined,
      completedAt,
      rawScore,
      rawMax,
      comment: comment.trim() || undefined,
      performanceContext: hasPerformanceContext(performanceContext) ? performanceContext : undefined,
      questionResults: questionResults.length ? questionResults : undefined,
      timing: initialAttempt?.timing,
      referenceId: null,
      createdAt: initialAttempt?.createdAt ?? timestamp,
      updatedAt: timestamp,
    }, logMistake)
    reset()
    onOpenChange(false)
  }

  const percent = rawMax > 0 && Number.isFinite(rawScore) ? Math.round((rawScore / rawMax) * 100) : null

  return (
    <DialogPrimitive.Root open onOpenChange={handleOpenChange}>
      <DialogPrimitive.Portal>
      <DialogPrimitive.Popup aria-labelledby="exam-editor-title" aria-describedby="exam-editor-description" className="fixed inset-x-0 top-0 bottom-(--keyboard-inset) z-50 overflow-y-auto overscroll-contain bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] outline-none">
      <ExamSheetBack />
      <form id="exam-form" className="mx-auto grid max-w-3xl gap-8 p-4 sm:p-6 lg:py-10" onChange={() => setError(null)} onSubmit={submit}>
        <header className="grid gap-3">
          <Button type="button" variant="ghost" size="sm" className="-ml-2 w-fit" onClick={() => handleOpenChange(false)}><ArrowLeft />Back</Button>
          <div>
            <h1 id="exam-editor-title" className="focal-page-title">{initialAttempt ? "Edit practice exam" : "Log practice exam"}</h1>
            <p id="exam-editor-description" className="mt-1 text-sm text-muted-foreground">Two steps: which paper, then your mark. Everything else is optional.</p>
          </div>
        </header>

        <FieldGroup>
          <section className="grid gap-5" aria-labelledby="exam-step-paper">
            <h2 id="exam-step-paper" className="focal-section-title">1. Paper</h2>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="subject">Subject</FieldLabel>
                <SubjectCombobox subjects={subjects} preferredSubjects={preferredSubjects} value={subject} onValueChange={changeSubject} id="subject" allowCustom required placeholder="Search or enter a subject" />
              </Field>
              {showPaper && <Field>
                <FieldLabel htmlFor="paper">Paper</FieldLabel>
                <Input id="paper" autoComplete="off" list="exam-paper-options" value={paper} onChange={(event) => changePaper(event.target.value)} placeholder="e.g. Exam 1" required />
                <datalist id="exam-paper-options">{paperOptions.map((item) => <option key={item} value={item} />)}</datalist>
              </Field>}
              <Field>
                <FieldLabel htmlFor="provider">Provider</FieldLabel>
                <Input id="provider" autoComplete="off" value={provider} onChange={(event) => setProvider(event.target.value)} />
              </Field>
              <div className="grid grid-cols-2 gap-5">
                <Field>
                  <FieldLabel htmlFor="exam-year">Year</FieldLabel>
                  <Input id="exam-year" type="number" inputMode="numeric" min="1990" max="2100" value={Number.isFinite(examYear) ? examYear : ""} onChange={(event) => setExamYear(event.target.valueAsNumber)} required />
                </Field>
                <Field>
                  <FieldLabel htmlFor="completed-at">Completed</FieldLabel>
                  <Input id="completed-at" type="date" max={today} value={completedAt} onChange={(event) => setCompletedAt(event.target.value)} required />
                </Field>
              </div>
            </div>
          </section>

          <section className="grid gap-5 border-t pt-8" aria-labelledby="exam-step-result">
            <h2 id="exam-step-result" className="focal-section-title">2. Result</h2>
            <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-3 sm:gap-5">
              <Field>
                <FieldLabel htmlFor="raw-score">Mark</FieldLabel>
                <Input id="raw-score" type="number" min="0" step="any" value={Number.isFinite(rawScore) ? rawScore : ""} onChange={(event) => setRawScore(event.target.valueAsNumber)} autoFocus={Boolean(initialPaper)} required />
              </Field>
              <Field>
                <FieldLabel htmlFor="raw-max">Out of</FieldLabel>
                <Input id="raw-max" type="number" min="0.5" step="any" value={Number.isFinite(rawMax) ? rawMax : ""} onChange={(event) => { autofilledMax.current = null; setRawMax(event.target.valueAsNumber) }} required />
              </Field>
              <p className={`min-w-[3.5ch] pb-1.5 text-right focal-stat-value tabular-nums ${percent !== null && percent > 100 ? "text-destructive" : ""}`} aria-live="polite">{percent === null ? "—" : `${percent}%`}</p>
            </div>
            {scaled && reference ? (
              <FieldDescription>
                VCAA {comparisonYear} scaled mark: {scaled.scaledScore.toFixed(1)}/{reference.maxScore} ({formatReferenceName(reference.name)}).
              </FieldDescription>
            ) : null}
          </section>

          <section className="grid gap-2 border-t pt-8" aria-label="Optional details">
            <h2 className="focal-section-title">Optional details</h2>
            <Collapsible className="rounded-lg border px-4 py-3"><CollapsibleTrigger className="group/trigger flex w-full items-center justify-between gap-2 text-left text-sm font-medium"><span className="min-w-0">Comment{comment ? " ·" : ""} <span className="font-normal text-muted-foreground">{comment ? "added" : "what went well or what to improve"}</span></span><ChevronDown className="size-4 shrink-0 transition-transform group-data-[panel-open]/trigger:rotate-180" /></CollapsibleTrigger><CollapsibleContent keepMounted>
              <Field className="mt-3">
                <FieldLabel htmlFor="exam-comment" className="sr-only">Overall comment</FieldLabel>
                <Textarea id="exam-comment" value={comment} onChange={(event) => setComment(event.target.value)} placeholder="What went well or what to improve next time?" />
              </Field>
            </CollapsibleContent></Collapsible>
            <Collapsible className="rounded-lg border px-4 py-3"><CollapsibleTrigger className="group/trigger flex w-full items-center justify-between gap-2 text-left text-sm font-medium"><span className="min-w-0">Conditions and headspace <span className="font-normal text-muted-foreground">{hasPerformanceContext(performanceContext) ? "· recorded" : "sleep, focus, stress"}</span></span><ChevronDown className="size-4 shrink-0 transition-transform group-data-[panel-open]/trigger:rotate-180" /></CollapsibleTrigger><CollapsibleContent keepMounted>
              <div className="mt-3"><PerformanceContextFields value={performanceContext} onChange={setPerformanceContext} idPrefix="exam-context" /></div>
            </CollapsibleContent></Collapsible>
            <Collapsible className="rounded-lg border px-4 py-3"><CollapsibleTrigger className="group/trigger flex w-full items-center justify-between gap-2 text-left text-sm font-medium"><span className="min-w-0">Question breakdown <span className="font-normal text-muted-foreground">{questionResults.length ? `· ${count(questionResults.length, "item")}` : "reveal coverage gaps"}</span></span><ChevronDown className="size-4 shrink-0 transition-transform group-data-[panel-open]/trigger:rotate-180" /></CollapsibleTrigger><CollapsibleContent keepMounted>
              <div className="mt-3"><QuestionResultsEditor value={questionResults} onChange={setQuestionResults} attempts={attempts} paper={{ subject, provider, examYear, paper: showPaper ? paper : "Exam" }} onUseTotal={(earned, maximum) => { autofilledMax.current = null; setRawScore(earned); setRawMax(maximum) }} /></div>
            </CollapsibleContent></Collapsible>
          </section>
        </FieldGroup>

        <footer className="sticky bottom-0 -mx-4 flex flex-wrap justify-end gap-2 border-t bg-background px-4 py-3 sm:-mx-6 sm:px-6">
          {error ? <FieldError className="w-full">{error}</FieldError> : null}
          <Button type="button" variant="ghost" onClick={() => handleOpenChange(false)}>Cancel</Button>
          {/* First in the DOM: Enter submits with the first submit button, and that must be the plain save. */}
          <Button type="submit" className="order-last">{initialAttempt ? "Save changes" : "Save exam"}</Button>
          <Button type="submit" name="next" value="mistake" variant="outline">Save & log mistake</Button>
        </footer>
      </form>
      </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
      <DiscardChangesDialog
        open={confirmingClose}
        onKeep={() => setConfirmingClose(false)}
        onDiscard={() => { setConfirmingClose(false); onOpenChange(false) }}
      />
    </DialogPrimitive.Root>
  )
}
