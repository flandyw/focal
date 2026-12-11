import { normaliseScalingStudyName, type ScalingReference } from "../lib/scaling"
import { useMemo, useState, type FormEvent } from "react"
import { Archive, CalendarClock, CalendarPlus, CircleCheck, Flag, Gauge, Pencil, Plus, Target } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card"
import { Field, FieldError, FieldLabel } from "./ui/field"
import { Input } from "./ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "./ui/sheet"
import { DiscardChangesDialog } from "./discard-changes-dialog"
import { PageHeader } from "./page-header"
import { SubjectCombobox } from "./subject-combobox"
import { ArchivedItems, Panel, Ring, StatGrid, StatTile, WorkspacePage } from "./workspace-layout"
import { useTickingNow } from "../hooks/use-ticking-now"
import { canonicalNow } from "../lib/study-session-sync"
import type { AppData, AssessmentReference } from "../lib/exam-data"
import { getGoalProgress, type LearningWorkspace, type LearningWorkspaceUpdate, type StudyGoal, type StudyGoalKind } from "../lib/learning-workspace"
import { localDate } from "../lib/local-date"
import { sameStudySubject } from "../lib/studySubjects"

function defaultDeadline() {
  const date = new Date()
  const target = new Date(date.getFullYear(), date.getMonth() + 3, 1)
  return localDate(new Date(target.getFullYear(), target.getMonth(), Math.min(date.getDate(), new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate())))
}

function kindLabel(kind: StudyGoalKind) {
  return kind === "study-score" ? "Raw study score" : kind === "exam-percentage" ? "Exam average" : "ATAR"
}

function targetLabel(kind: StudyGoalKind) {
  return kind === "study-score" ? "Target (out of 50)" : kind === "exam-percentage" ? "Target (%)" : "Target ATAR"
}

function baselineHint(kind: StudyGoalKind) {
  return kind === "study-score" ? "Progress uses your estimated raw study score, which can change as you log more papers."
    : kind === "exam-percentage" ? "Progress uses the average of your recorded exam results for this subject."
    : "Save an ATAR estimate to start tracking progress towards this target."
}

type GoalError = { field: "subject" | "target" | "deadline"; message: string }

/** `savedDeadline` lets an edit keep its existing (possibly past) deadline unchanged. */
function validateGoal(kind: StudyGoalKind, subject: string, target: number, deadline: string, savedDeadline?: string): GoalError | null {
  const maximum = kind === "study-score" ? 50 : kind === "atar" ? 99.95 : 100
  if (kind !== "atar" && !subject.trim()) return { field: "subject", message: "Choose a subject." }
  if (!Number.isFinite(target) || target <= 0 || target > maximum) return { field: "target", message: `Target must be between 1 and ${maximum}.` }
  if (!deadline || (deadline < localDate(new Date()) && deadline !== savedDeadline)) return { field: "deadline", message: "Choose today or a future deadline." }
  return null
}

const errorProps = (error: GoalError | null, field: GoalError["field"], id: string) => error?.field === field ? { "aria-invalid": true, "aria-describedby": id } : {}
const formatDeadline = (deadline: string) => new Date(`${deadline}T00:00:00`).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })
const goalName = (goal: StudyGoal) => `${goal.subject ? `${goal.subject} ${kindLabel(goal.kind).toLowerCase()}` : "Overall ATAR"} goal of ${goal.target} by ${formatDeadline(goal.deadline)}`

function GoalEditSheet({ goal, data, subjects, scopedSubject, onClose, onSave }: {
  goal: StudyGoal
  data: AppData
  subjects: string[]
  scopedSubject?: string
  onClose: () => void
  onSave: (goal: StudyGoal) => void
}) {
  const [kind, setKind] = useState(goal.kind)
  const initialSubject = goal.subject ?? scopedSubject ?? data.subjects[0] ?? ""
  const [subject, setSubject] = useState(initialSubject)
  const [target, setTarget] = useState(goal.target)
  const [deadline, setDeadline] = useState(goal.deadline)
  const [error, setError] = useState<GoalError | null>(null)
  // Remounting the alert re-announces an error repeated on a later submit.
  const [attempt, setAttempt] = useState(0)
  const [confirmingClose, setConfirmingClose] = useState(false)
  const dirty = kind !== goal.kind || target !== goal.target || deadline !== goal.deadline || (kind !== "atar" && subject !== initialSubject)
  const now = useTickingNow()

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const validationError = validateGoal(kind, subject, target, deadline, goal.deadline)
    setAttempt((count) => count + 1)
    if (validationError) return setError(validationError)
    onSave({
      ...goal,
      kind,
      subject: kind === "atar" ? undefined : subject.trim(),
      target,
      deadline,
      updatedAt: new Date().toISOString(),
    })
  }

  return (
    <Sheet open onOpenChange={(open) => { if (!open) { if (dirty) setConfirmingClose(true); else onClose() } }}>
      <SheetContent resizable className="w-full">
        <SheetHeader>
          <SheetTitle>Edit goal</SheetTitle>
          <SheetDescription>Adjust your target or deadline while keeping your progress history intact.</SheetDescription>
        </SheetHeader>
        <form id="edit-goal-form" className="grid gap-5 px-4 pb-4" onSubmit={submit}>
          <Field>
            <FieldLabel htmlFor="edit-goal-kind">Measure</FieldLabel>
            <Select value={kind} onValueChange={(value) => { const next = (value ?? "exam-percentage") as StudyGoalKind; setKind(next); setTarget(next === "study-score" ? 40 : next === "atar" ? 90 : 80); setError(null) }}>
              <SelectTrigger id="edit-goal-kind" className="w-full"><SelectValue>{kindLabel(kind)}</SelectValue></SelectTrigger>
              <SelectContent><SelectItem value="exam-percentage">Exam average</SelectItem><SelectItem value="study-score">Raw study score</SelectItem>{!scopedSubject ? <SelectItem value="atar">ATAR</SelectItem> : null}</SelectContent>
            </Select>
          </Field>
          {kind !== "atar" ? <Field data-invalid={error?.field === "subject" || undefined}>
            <FieldLabel htmlFor="edit-goal-subject">Subject</FieldLabel>
            {scopedSubject ? <Input id="edit-goal-subject" value={subject} readOnly {...errorProps(error, "subject", "edit-goal-error")} /> : <SubjectCombobox id="edit-goal-subject" subjects={subjects} preferredSubjects={data.subjects} value={subject} onValueChange={(value) => { setSubject(value); setError(null) }} allowCustom required {...errorProps(error, "subject", "edit-goal-error")} />}
          </Field> : null}
          <Field data-invalid={error?.field === "target" || undefined}><FieldLabel htmlFor="edit-goal-target">{targetLabel(kind)}</FieldLabel><Input id="edit-goal-target" type="number" min="1" max={kind === "study-score" ? 50 : kind === "atar" ? 99.95 : 100} step={kind === "atar" ? 0.05 : 1} value={Number.isFinite(target) ? target : ""} onChange={(event) => { setTarget(event.target.valueAsNumber); setError(null) }} required {...errorProps(error, "target", "edit-goal-error")} /></Field>
          <Field data-invalid={error?.field === "deadline" || undefined}><FieldLabel htmlFor="edit-goal-deadline">Deadline</FieldLabel><Input id="edit-goal-deadline" type="date" min={deadline === goal.deadline && goal.deadline < localDate(now) ? goal.deadline : localDate(now)} value={deadline} onChange={(event) => { setDeadline(event.target.value); setError(null) }} required {...errorProps(error, "deadline", "edit-goal-error")} /></Field>
          <FieldError key={attempt} id="edit-goal-error">{error?.message}</FieldError>
        </form>
        <SheetFooter><Button type="submit" form="edit-goal-form" disabled={!dirty}>Save changes</Button></SheetFooter>
      </SheetContent>
      <DiscardChangesDialog open={confirmingClose} onKeep={() => setConfirmingClose(false)} onDiscard={onClose} />
    </Sheet>
  )
}

export function GoalsPage({ data, references, subjects, scopedSubject, onChange, onPlanGoal, scalingReferences }: {
  data: AppData
  references: AssessmentReference[]
  subjects: string[]
  scopedSubject?: string
  onChange: (learning: LearningWorkspaceUpdate) => void
  onPlanGoal: (goal: StudyGoal) => void
  scalingReferences?: ScalingReference[]
}) {
  const [kind, setKind] = useState<StudyGoalKind>("exam-percentage")
  const [subject, setSubject] = useState(scopedSubject ?? data.subjects[0] ?? "")
  const [target, setTarget] = useState(80)
  const [deadline, setDeadline] = useState(defaultDeadline)
  const [editingGoal, setEditingGoal] = useState<StudyGoal | null>(null)
  const [error, setError] = useState<GoalError | null>(null)
  const [attempt, setAttempt] = useState(0)
  const now = useTickingNow()
  const year = now.getFullYear()
  const progress = useMemo(() => data.learning.goals.filter((goal) => !goal.archivedAt).map((goal) => {
    const progress = getGoalProgress(goal, data, references, scalingReferences)
    if (goal.kind === "atar" || progress.current === null) return { goal, progress, movement: "" }
    const createdAt = new Date(goal.createdAt)
    const baselineAttempts = data.attempts.filter((attempt) => new Date(attempt.createdAt || attempt.completedAt).getTime() <= createdAt.getTime())
    const baseline = getGoalProgress(goal, { ...data, attempts: baselineAttempts }, references, scalingReferences).current
    const newPapers = data.attempts.filter((attempt) => (!goal.subject || (goal.kind === "study-score" ? normaliseScalingStudyName(attempt.subject) === normaliseScalingStudyName(goal.subject) : sameStudySubject(attempt.subject, goal.subject))) && new Date(attempt.createdAt || attempt.completedAt).getTime() > createdAt.getTime()).length
    const setOn = createdAt.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: createdAt.getFullYear() === year ? undefined : "numeric" })
    const change = baseline === null ? 0 : Number((progress.current - baseline).toFixed(1))
    const movement = !newPapers ? `No new papers since you set this on ${setOn}.`
      : baseline === null ? `No baseline when you set this on ${setOn}; now ${progress.current.toFixed(1)}.`
      : `${change === 0 ? "No change" : `${change > 0 ? "Up" : "Down"} ${Math.abs(change).toFixed(1)}`} since you set this on ${setOn}, from ${baseline.toFixed(1)} across ${newPapers} new paper${newPapers === 1 ? "" : "s"}.`
    return { goal, progress, movement }
  }), [data, references, scalingReferences, year])
  const archivedGoals = data.learning.goals.filter((goal) => goal.archivedAt)
  const daysTo = (deadline: string) => Math.round((new Date(`${deadline}T00:00:00`).getTime() - new Date(`${localDate(now)}T00:00:00`).getTime()) / 86_400_000)
  const isReached = ({ goal, progress: item }: (typeof progress)[number]) => item.current !== null && item.current >= goal.target
  const reached = progress.filter(isReached).length
  const measuredGoals = progress.filter(({ progress: item }) => item.current !== null)
  const averageRounded = measuredGoals.length ? Math.round(measuredGoals.reduce((sum, { progress: item }) => sum + item.progress, 0) / measuredGoals.length) : null
  // Same rule as each card: never show 100% while a measured goal is short.
  const averageProgress = averageRounded !== null && measuredGoals.some((entry) => !isReached(entry)) ? Math.min(99, averageRounded) : averageRounded
  const nextDeadline = progress.filter((entry) => !isReached(entry) && daysTo(entry.goal.deadline) >= 0).map((entry) => daysTo(entry.goal.deadline)).sort((a, b) => a - b)[0]

  function commit(update: (current: LearningWorkspace) => LearningWorkspace) {
    onChange((current) => ({ ...update(current), updatedAt: new Date().toISOString() }))
  }

  const [adding,setAdding] = useState(false)
  function addGoal() {
    const validationError = validateGoal(kind, subject, target, deadline)
    setAttempt((count) => count + 1)
    if (validationError) return setError(validationError)
    const timestamp = new Date().toISOString()
    commit((current) => ({
      ...current,
      goals: [...current.goals, { id: crypto.randomUUID(), kind, subject: kind === "atar" ? undefined : subject.trim(), target, deadline, createdAt: timestamp, updatedAt: timestamp }],
    }))
    setError(null)
    setAdding(false)
    toast.success(`${kind === "atar" ? "" : `${subject.trim()} `}${kindLabel(kind).toLowerCase()} goal added`)
  }

  function removeGoal(id: string) {
    const updatedAt = canonicalNow().toISOString()
    commit((current) => ({ ...current, goals: current.goals.map((goal) => goal.id === id ? { ...goal, archivedAt: updatedAt, updatedAt } : goal) }))
    toast.success("Goal archived", { duration: 8000, action: { label: "Undo", onClick: () => restoreGoal(id) } })
  }

  function saveEditedGoal(updated: StudyGoal) {
    commit((current) => ({ ...current, goals: current.goals.map((goal) => goal.id === updated.id ? updated : goal) }))
    setEditingGoal(null)
  }

  function restoreGoal(id: string) {
    const updatedAt = canonicalNow().toISOString()
    commit((current) => ({ ...current, goals: current.goals.map((goal) => goal.id === id ? { ...goal, archivedAt: undefined, updatedAt } : goal) }))
  }

  return (
    <WorkspacePage>
      <PageHeader icon={Target} title="Goals" description="Track your scores against a deadline.">
        {progress.length > 0 && <Button aria-expanded={adding} onClick={() => setAdding(!adding)}>{adding ? "Cancel" : <><Plus />New goal</>}</Button>}
      </PageHeader>
      {progress.length ? <StatGrid>
        <StatTile icon={Flag} label="Active goals" value={progress.length} hint={archivedGoals.length ? `${archivedGoals.length} archived` : undefined} />
        <StatTile icon={CircleCheck} tone="success" label="Reached" value={`${reached} / ${progress.length}`} hint={reached === progress.length ? "All targets met" : `${progress.length - reached} still open`} />
        <StatTile icon={Gauge} label="Avg. progress" value={averageProgress === null ? "—" : `${averageProgress}%`} hint={averageProgress === null ? "No baselines yet" : "With baselines"} />
        <StatTile icon={CalendarClock} tone={nextDeadline != null && nextDeadline <= 14 ? "warning" : "default"} label="Next deadline" value={nextDeadline == null ? "—" : nextDeadline === 0 ? "Today" : `${nextDeadline}d`} hint={nextDeadline == null ? "No open deadlines" : undefined} />
      </StatGrid> : null}
      {(!progress.length || adding) && (
      <Panel icon={Plus} title={progress.length || archivedGoals.length ? "Set a goal" : "Set your first goal"} id="set-goal-heading">
        <form className="grid gap-4 sm:grid-cols-2 xl:grid-cols-12 xl:items-end" onSubmit={(event) => { event.preventDefault(); addGoal() }}>
          <p id="goal-evidence" className="col-span-full text-sm text-muted-foreground">{baselineHint(kind)}</p>
          <Field className={kind === "atar" ? "xl:col-span-3" : "xl:col-span-2"}><FieldLabel htmlFor="goal-kind">Measure</FieldLabel><Select value={kind} onValueChange={(value) => { const next = (value ?? "exam-percentage") as StudyGoalKind; setKind(next); setTarget(next === "study-score" ? 40 : next === "atar" ? 90 : 80); setError(null) }}><SelectTrigger id="goal-kind" className="w-full" aria-describedby="goal-evidence"><SelectValue>{kindLabel(kind)}</SelectValue></SelectTrigger><SelectContent><SelectItem value="exam-percentage">Exam average</SelectItem><SelectItem value="study-score">Raw study score</SelectItem>{!scopedSubject ? <SelectItem value="atar">ATAR</SelectItem> : null}</SelectContent></Select></Field>
          {kind !== "atar" ? <Field className="xl:col-span-3" data-invalid={error?.field === "subject" || undefined}>
            <FieldLabel htmlFor="goal-subject">Subject</FieldLabel>
            {scopedSubject ? <Input id="goal-subject" value={subject} readOnly {...errorProps(error, "subject", "goal-error")} /> : <SubjectCombobox id="goal-subject" subjects={subjects} preferredSubjects={data.subjects} value={subject} onValueChange={(value) => { setSubject(value); setError(null) }} allowCustom required {...errorProps(error, "subject", "goal-error")} />}
          </Field> : null}
          <Field className={kind === "atar" ? "xl:col-span-3" : "xl:col-span-2"} data-invalid={error?.field === "target" || undefined}><FieldLabel htmlFor="goal-target">{targetLabel(kind)}</FieldLabel><Input id="goal-target" type="number" min="1" max={kind === "study-score" ? 50 : kind === "atar" ? 99.95 : 100} step={kind === "atar" ? 0.05 : 1} value={Number.isFinite(target) ? target : ""} required onChange={(event) => { setTarget(event.target.valueAsNumber); setError(null) }} {...errorProps(error, "target", "goal-error")} /></Field>
          <Field className="xl:col-span-3" data-invalid={error?.field === "deadline" || undefined}><FieldLabel htmlFor="goal-deadline">Deadline</FieldLabel><Input id="goal-deadline" type="date" min={localDate(now)} value={deadline} required onChange={(event) => { setDeadline(event.target.value); setError(null) }} {...errorProps(error, "deadline", "goal-error")} /></Field>
          <Button type="submit" className="w-full xl:col-span-2"><Plus />Add goal</Button>
          <FieldError key={attempt} id="goal-error" className="col-span-full">{error?.message}</FieldError>
        </form>
      </Panel>
      )}
      {progress.length ? <div className="grid gap-4 xl:grid-cols-2">{progress.map(({ goal, progress: item, movement }) => {
        const achieved = item.current !== null && item.current >= goal.target
        const expired = !achieved && goal.deadline < localDate(now)
        const digits = goal.kind === "atar" ? 2 : 1
        const daysLeft = daysTo(goal.deadline)
        // Never round an unreached goal up to 100%; reached goals keep their true 100%.
        const percent = achieved ? Math.round(item.progress) : Math.min(99, Math.round(item.progress))
        // A real gap below display precision reads "<0.1", never "0.0".
        const gap = item.gap === null ? "" : Number(item.gap.toFixed(digits)) === 0 ? `<${(10 ** -digits).toFixed(digits)}` : item.gap.toFixed(digits)
        const status = expired ? "Expired" : achieved ? "Reached" : item.gap === null ? "Needs baseline" : `${gap} to go`
        return <Card key={goal.id} className="focal-tile gap-4 border-t-4 border-t-primary/60">
          <CardHeader>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium text-muted-foreground">{kindLabel(goal.kind)}</p>
                <CardTitle className="mt-0.5 text-pretty wrap-anywhere">{goal.subject ?? "Overall ATAR"}</CardTitle>
              </div>
              <Badge className="shrink-0" variant={expired ? "destructive" : achieved ? "success" : "outline"}>{status}</Badge>
            </div>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="flex min-w-0 items-center gap-3">
              {item.current !== null ? <Ring value={item.progress / 100} size={64} tone={expired ? "var(--destructive)" : achieved ? "var(--success)" : "var(--primary)"}><span role="progressbar" aria-label={`${goal.subject ? `${goal.subject} ` : ""}${kindLabel(goal.kind)} progress to ${goal.target}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="text-sm font-semibold tabular-nums">{percent}%</span></Ring> : null}
              <div className="min-w-0">
                <p className="flex flex-wrap items-baseline gap-x-1.5 tabular-nums">
                  {item.current !== null ? <span className="focal-stat-value"><span className="sr-only">Current: </span>{item.current.toFixed(digits)}</span> : null}
                  <span className={item.current === null ? "focal-stat-value" : "text-sm text-muted-foreground"}>{item.current !== null ? <><span aria-hidden>/ </span><span className="sr-only">Target: </span></> : <span className="sr-only">Target: </span>}{goal.target}{goal.kind === "exam-percentage" ? "%" : ""}</span>
                </p>
                <p className="mt-1 text-xs text-muted-foreground">{item.current === null ? targetLabel(goal.kind) : `${item.label} · ${item.evidence}`}</p>
              </div>
            </div>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <CalendarClock aria-hidden className="size-4" />
              <span className={expired ? "text-destructive" : undefined}>{daysLeft < 0 ? `Ended ${-daysLeft}d ago` : daysLeft === 0 ? "Due today" : `${daysLeft} day${daysLeft === 1 ? "" : "s"} left`}</span>
              <time dateTime={goal.deadline}>{formatDeadline(goal.deadline)}</time>
            </p>
            <p className="text-sm text-pretty">{expired ? "The deadline has passed. Edit it to keep going, or archive this goal." : item.gap === null ? goal.kind === "atar" ? item.evidence : `Log ${goal.kind === "exam-percentage" ? "an exam result" : "practice papers"} for this subject to establish a baseline.` : achieved ? "Maintain this result with spaced review and full-paper practice." : `${movement ? `${movement} ` : ""}${daysLeft < 7 ? `Close the remaining ${gap} ${daysLeft === 0 ? "today" : "by the deadline"}.` : `About ${(item.gap / (daysLeft / 7)).toFixed(digits)} a week closes the gap by the deadline.`}`}</p>
            <div className="flex flex-wrap items-center gap-2 border-t pt-3">
              <Button size="sm" variant={achieved ? "outline" : "default"} aria-label={`Plan work for ${goalName(goal)}`} onClick={() => onPlanGoal(goal)}><CalendarPlus />Plan work</Button>
              <Button size="sm" variant="ghost" className="ml-auto" aria-label={`Edit ${goalName(goal)}`} onClick={() => setEditingGoal(goal)}><Pencil />Edit</Button>
              <Button size="sm" variant="ghost" aria-label={`Archive ${goalName(goal)}`} onClick={() => removeGoal(goal.id)}><Archive />Archive</Button>
            </div>
          </CardContent>
        </Card>
      })}</div> : null}
      {archivedGoals.length ? <ArchivedItems label="Archived goals" count={archivedGoals.length}>{archivedGoals.map((goal) => <div key={goal.id} className="flex items-center justify-between gap-3 px-4 py-2"><p className="min-w-0 text-sm wrap-anywhere">{goal.subject ? `${goal.subject} · ` : ""}{kindLabel(goal.kind)} · Target {goal.target}{goal.kind === "exam-percentage" ? "%" : ""} by {formatDeadline(goal.deadline)}</p><Button size="sm" variant="ghost" aria-label={`Restore ${goalName(goal)}`} onClick={() => restoreGoal(goal.id)}>Restore</Button></div>)}</ArchivedItems> : null}
      {editingGoal ? <GoalEditSheet key={editingGoal.id} goal={editingGoal} data={data} subjects={subjects} scopedSubject={scopedSubject} onClose={() => setEditingGoal(null)} onSave={saveEditedGoal} /> : null}
    </WorkspacePage>
  )
}
