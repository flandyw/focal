import { workspaceKey } from "../lib/workspace"
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import { Check, Clock3, Pause, Play, RotateCcw } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "./ui/alert"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "./ui/alert-dialog"
import { Button } from "./ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog"
import { Field, FieldError, FieldGroup, FieldLabel } from "./ui/field"
import { Input } from "./ui/input"
import { Progress, ProgressLabel } from "./ui/progress"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select"
import { Textarea } from "./ui/textarea"
import { SubjectCombobox } from "./subject-combobox"
import { PerformanceContextFields } from "./performance-context-fields"
import { useTickingNow } from "../hooks/use-ticking-now"
import { canonicalNow } from "../lib/study-session-sync"
import { formatTimer } from "../lib/exam-timer"
import { getSacTimerState, SAC_UNITS, moveSacDate, sacDay, validateSac, type SacRecord, type SacUnit } from "../lib/sac"
import { prioritiseSubjects } from "../lib/subjects"
import { hasPerformanceContext, type PerformanceContext } from "../lib/performance-context"
import { isSacTimerSession, type SacTimerSession } from "../lib/ongoing-timers"
import { localDate } from "../lib/local-date"

type SacTimerProps = {
  records: SacRecord[]
  subjects: string[]
  preferredSubjects: string[]
  scopedSubject?: string
  initialRecord?: SacRecord | null
  activeSession?: SacTimerSession
  onSessionChange: (session: SacTimerSession | undefined, action?: "cancel" | "complete") => void
  onSave: (record: SacRecord) => void
}

const STORAGE_KEY = "examtrack.sac-timer"
const today = () => localDate(new Date())

function loadSession(): SacTimerSession | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(workspaceKey(STORAGE_KEY)) ?? "null") as Record<string, unknown> | null
    if (value && typeof value.provider !== "string") value.provider = "School"
    return isSacTimerSession(value) ? value : null
  } catch {
    return null
  }
}

// The historical sessionStorage mirror is best-effort; the session sink is the source of truth.
function mirrorSession(session: SacTimerSession | undefined) {
  try {
    if (session) sessionStorage.setItem(workspaceKey(STORAGE_KEY), JSON.stringify(session))
    else sessionStorage.removeItem(workspaceKey(STORAGE_KEY))
  } catch { /* storage unavailable */ }
}

export function SacTimer({ records, subjects, preferredSubjects, scopedSubject, initialRecord, activeSession, onSessionChange, onSave }: SacTimerProps) {
  const migratedLegacySession = useRef(false)
  const session = activeSession ?? null
  const availableSubjects = useMemo(() => prioritiseSubjects(subjects, preferredSubjects), [preferredSubjects, subjects])
  const [subject, setSubject] = useState(initialRecord?.subject ?? scopedSubject ?? preferredSubjects[0] ?? "")
  const [provider, setProvider] = useState(initialRecord?.provider ?? "")
  const [title, setTitle] = useState(initialRecord?.title ?? "")
  const [sacNumber, setSacNumber] = useState(initialRecord?.sacNumber ?? "")
  const [unit, setUnit] = useState<SacUnit | null>(initialRecord?.unit ?? null)
  const [areaOfStudy, setAreaOfStudy] = useState(initialRecord?.areaOfStudy ?? "")
  const [scheduledAt, setScheduledAt] = useState(initialRecord?.scheduledAt ?? today())
  const [durationMinutes, setDurationMinutes] = useState(initialRecord?.durationMinutes ?? 50)
  const [maxScore, setMaxScore] = useState(initialRecord?.maxScore ?? 50)
  const [markingOpen, setMarkingOpen] = useState(false)
  const pausedBeforeMarking = useRef(false)
  const [score, setScore] = useState(Number.NaN)
  const [notes, setNotes] = useState(activeSession?.notes ?? initialRecord?.notes ?? "")
  // Notes drafts belong to one session: keep them across Keep timing, refill when a different session arrives.
  const [notesSessionId, setNotesSessionId] = useState(activeSession?.id)
  if (session && session.id !== notesSessionId) {
    setNotesSessionId(session.id)
    setNotes(session.notes ?? "")
  }
  const [performanceContext, setPerformanceContext] = useState<PerformanceContext>(initialRecord?.performanceContext ?? {})
  const [error, setError] = useState<{ message: string; fields?: string[] } | null>(null)
  // Setup and marking never render together, so they share one error; "score" lives only in the marking dialog.
  const errorProps = (field: string) => error?.fields?.includes(field) ? { "aria-invalid": true, "aria-describedby": field === "score" ? "sac-timer-result-error" : "sac-timer-setup-error" } : {}
  const now = useTickingNow(session ? 1000 : 60_000)

  useEffect(() => {
    if (!migratedLegacySession.current) {
      migratedLegacySession.current = true
      const legacySession = loadSession()
      if (!activeSession && legacySession) onSessionChange(legacySession)
    }
    mirrorSession(activeSession)
  }, [activeSession, onSessionChange])

  function saveSession(next: SacTimerSession | undefined, action?: "cancel" | "complete") {
    mirrorSession(next)
    onSessionChange(next, action)
  }
  const timer = useMemo(() => session
    ? getSacTimerState(session.pausedAt ?? now.getTime(), session.startedAt, session.durationMinutes)
    : null, [now, session])

  const tabReadout = !timer ? "" : session?.pausedAt ? "Paused" : timer.phase === "overtime" ? `+${formatTimer(timer.overtimeSeconds)}` : formatTimer(timer.remainingSeconds)
  useEffect(() => {
    if (!tabReadout) return
    const previous = document.title
    document.title = `${tabReadout} · SAC`
    return () => { document.title = previous }
  }, [tabReadout])

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (unit === null) {
      setError({ message: "Choose the unit for this assessment.", fields: ["unit"] })
      document.getElementById("sac-timer-unit")?.focus()
      return
    }
    const validationError = validateSac({ subject, provider, title, unit, scheduledAt, durationMinutes, maxScore: undefined, score: undefined, weighting: initialRecord?.weighting }) ??
      (!Number.isFinite(maxScore) || maxScore <= 0 ? "Total marks must be greater than zero." : null)
    if (validationError) {
      const blank = (value: string, field: string) => value.trim() ? [] : [field]
      return setError({ message: validationError, fields: ({
        "Subject, school/provider, and SAC title are required.": [...blank(subject, "subject"), ...blank(provider, "provider"), ...blank(title, "title")],
        "SAC date is required.": ["date"],
        "Duration must be greater than zero.": ["duration"],
        "Total marks must be greater than zero.": ["marks"],
      } as Record<string, string[]>)[validationError] })
    }
    const next: SacTimerSession = {
      id: crypto.randomUUID(),
      recordId: initialRecord?.id,
      subject: subject.trim(),
      provider: provider.trim(),
      title: title.trim(),
      sacNumber: sacNumber.trim() || undefined,
      unit,
      areaOfStudy: areaOfStudy.trim() || undefined,
      scheduledAt,
      durationMinutes,
      maxScore,
      weighting: initialRecord?.weighting,
      notes: initialRecord?.notes,
      createdAt: initialRecord?.createdAt,
      startedAt: canonicalNow().getTime(),
      pausedSeconds: 0,
    }
    saveSession(next)
    setError(null)
  }

  function pause() {
    if (!session || session.pausedAt) return
    const next = { ...session, pausedAt: now.getTime() }
    saveSession(next)
  }

  function resume() {
    if (!session?.pausedAt) return
    const pauseDuration = now.getTime() - session.pausedAt
    const next = {
      ...session,
      startedAt: session.startedAt + pauseDuration,
      pausedAt: undefined,
      pausedSeconds: session.pausedSeconds + Math.round(pauseDuration / 1000),
    }
    saveSession(next)
  }

  function discard() {
    saveSession(undefined, "cancel")
    setMarkingOpen(false)
    setScore(Number.NaN)
    setNotes(initialRecord?.notes ?? "")
    setPerformanceContext(initialRecord?.performanceContext ?? {})
  }

  function openMarking() {
    pausedBeforeMarking.current = Boolean(session?.pausedAt)
    pause()
    setError(null)
    setMarkingOpen(true)
  }

  function closeMarking() {
    setMarkingOpen(false)
    if (!pausedBeforeMarking.current) resume()
  }

  function saveResult(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!session || !timer) return
    const validationError = validateSac({
      subject: session.subject,
      provider: session.provider,
      title: session.title,
      unit: session.unit,
      scheduledAt: session.scheduledAt,
      durationMinutes: session.durationMinutes,
      score,
      maxScore: session.maxScore,
      weighting: session.weighting,
    })
    if (validationError) return setError({ message: validationError, fields: validationError.startsWith("Mark ") ? ["score"] : undefined })
    const existing = session.recordId ? records.find((record) => record.id === session.recordId) : undefined
    const timestamp = new Date().toISOString()
    onSave({
      id: session.recordId ?? crypto.randomUUID(),
      subject: session.subject,
      provider: session.provider,
      title: session.title,
      sacNumber: session.sacNumber,
      unit: session.unit,
      areaOfStudy: session.areaOfStudy,
      scheduledAt: session.scheduledAt,
      durationMinutes: session.durationMinutes,
      score,
      maxScore: session.maxScore,
      weighting: session.weighting,
      completedAt: today(),
      notes: notes.trim() || undefined,
      performanceContext: hasPerformanceContext(performanceContext) ? performanceContext : undefined,
      timing: {
        plannedSeconds: session.durationMinutes * 60,
        actualSeconds: timer.elapsedSeconds,
        overtimeSeconds: timer.overtimeSeconds,
        pausedSeconds: session.pausedSeconds,
      },
      createdAt: existing?.createdAt ?? session.createdAt ?? timestamp,
      updatedAt: timestamp,
    })
    saveSession(undefined, "complete")
    setMarkingOpen(false)
    setScore(Number.NaN)
    setNotes("")
    setPerformanceContext({})
  }

  if (!session || !timer) {
    return (
      <Card>
        <CardHeader><CardTitle>Set up a timed SAC</CardTitle><CardDescription>Use a planned SAC or enter the conditions for a practice run.</CardDescription></CardHeader>
        <CardContent>
          <form onSubmit={start} onChange={() => setError(null)}>
            <FieldGroup>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="sac-timer-subject">Subject</FieldLabel>
                  {scopedSubject ? <Input id="sac-timer-subject" value={subject} readOnly {...errorProps("subject")} /> : <SubjectCombobox id="sac-timer-subject" subjects={availableSubjects} preferredSubjects={preferredSubjects} value={subject} onValueChange={(value) => { setSubject(value); setError(null) }} allowCustom required placeholder="Search or enter a subject" {...errorProps("subject")} />}
                </Field>
                <Field><FieldLabel htmlFor="sac-timer-provider">School / provider</FieldLabel><Input id="sac-timer-provider" value={provider} onChange={(event) => setProvider(event.target.value)} required placeholder="School or practice provider" {...errorProps("provider")} /></Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
                <Field><FieldLabel htmlFor="sac-timer-title">SAC title</FieldLabel><Input id="sac-timer-title" value={title} onChange={(event) => setTitle(event.target.value)} required placeholder="Assessment topic" {...errorProps("title")} /></Field>
                <Field><FieldLabel htmlFor="sac-timer-number">SAC number <span className="text-muted-foreground">(optional)</span></FieldLabel><Input id="sac-timer-number" value={sacNumber} onChange={(event) => setSacNumber(event.target.value)} placeholder="e.g. 2 or 3A" /></Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field><FieldLabel htmlFor="sac-timer-unit">Unit</FieldLabel><Select items={SAC_UNITS.map((option) => ({ value: String(option), label: `Unit ${option}` }))} value={unit === null ? null : String(unit)} onValueChange={(value) => { setUnit(value === null ? null : Number(value) as SacUnit); setError(null) }}><SelectTrigger id="sac-timer-unit" className="w-full" {...errorProps("unit")}><SelectValue placeholder="Select unit" /></SelectTrigger><SelectContent>{SAC_UNITS.map((option) => <SelectItem key={option} value={String(option)}>Unit {option}</SelectItem>)}</SelectContent></Select>{error?.fields?.includes("unit") && <FieldError id="sac-timer-setup-error">{error.message}</FieldError>}</Field>
                <Field><FieldLabel htmlFor="sac-timer-aos">Area of Study <span className="text-muted-foreground">(optional)</span></FieldLabel><Input id="sac-timer-aos" value={areaOfStudy} onChange={(event) => setAreaOfStudy(event.target.value)} placeholder="Area of Study 1" /></Field>
                <Field><FieldLabel htmlFor="sac-timer-date">Date</FieldLabel><Input id="sac-timer-date" type="date" value={sacDay(scheduledAt)} onChange={(event) => setScheduledAt(moveSacDate(event.target.value, initialRecord?.scheduledAt))} required {...errorProps("date")} /></Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field><FieldLabel htmlFor="sac-timer-duration">Time allowed (min)</FieldLabel><Input id="sac-timer-duration" type="number" inputMode="numeric" min="1" max="360" value={Number.isFinite(durationMinutes) ? durationMinutes : ""} onChange={(event) => setDurationMinutes(event.target.valueAsNumber)} required {...errorProps("duration")} /></Field>
                <Field><FieldLabel htmlFor="sac-timer-marks">Total marks</FieldLabel><Input id="sac-timer-marks" type="number" min="0.5" max="500" step="any" value={Number.isFinite(maxScore) ? maxScore : ""} onChange={(event) => setMaxScore(event.target.valueAsNumber)} required {...errorProps("marks")} /></Field>
              </div>
              <Alert><Clock3 /><AlertTitle>{durationMinutes > 0 && maxScore > 0 ? `${(durationMinutes / maxScore).toFixed(2)} minutes per mark` : "Enter the time and marks"}</AlertTitle><AlertDescription>The timer records pauses and overtime, then saves both with your result.</AlertDescription></Alert>
              {error && !error.fields?.includes("unit") && <FieldError id="sac-timer-setup-error">{error.message}</FieldError>}
              <Button type="submit" size="lg">Start SAC timer</Button>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    )
  }

  const overtime = timer.phase === "overtime"
  const paused = Boolean(session.pausedAt)
  const markingPercent = Number.isFinite(score) && session.maxScore > 0 && score >= 0 && score <= session.maxScore ? (score / session.maxScore) * 100 : null
  return (
    <div className="grid w-full min-w-0 gap-6 lg:gap-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div><h2 className="text-xl font-semibold">{session.title}</h2><p className="max-w-[68ch] text-sm text-muted-foreground text-pretty">{session.subject} · {session.provider}{session.sacNumber ? ` · SAC ${session.sacNumber}` : ""} · Unit {session.unit} · {session.durationMinutes} min · {session.maxScore} marks</p></div>
        <div className="flex flex-wrap gap-2"><AlertDialog>
          <AlertDialogTrigger render={<Button variant="ghost" />}><RotateCcw />Discard</AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader><AlertDialogTitle>Discard this timed SAC?</AlertDialogTitle><AlertDialogDescription>The timer is cleared and you return to setup.</AlertDialogDescription></AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel>Keep timing</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={discard}>Discard</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog><Button variant="outline" onClick={paused ? resume : pause}>{paused ? <Play /> : <Pause />}{paused ? "Resume" : "Pause"}</Button><Button onClick={openMarking}><Check />Finish & mark</Button></div>
      </div>
      <section className="grid gap-6 py-8 text-center">
        <div><p className={overtime ? "text-sm font-medium text-destructive" : "text-sm font-medium text-muted-foreground"}>{overtime ? "Overtime" : paused ? "Paused" : "Time remaining"}</p><p role="timer" aria-label={overtime ? `Overtime, ${formatTimer(timer.overtimeSeconds)} over` : paused ? `Paused, ${formatTimer(timer.remainingSeconds)} remaining` : `${formatTimer(timer.remainingSeconds)} remaining`} className={overtime ? "mt-2 text-[clamp(3.25rem,11vw,6rem)] leading-none font-semibold tracking-tight text-destructive tabular-nums" : paused ? "mt-2 text-[clamp(3.25rem,11vw,6rem)] leading-none font-semibold tracking-tight text-muted-foreground tabular-nums" : "mt-2 text-[clamp(3.25rem,11vw,6rem)] leading-none font-semibold tracking-tight tabular-nums"}>{overtime ? `+${formatTimer(timer.overtimeSeconds)}` : formatTimer(timer.remainingSeconds)}</p></div>
        <Progress value={timer.progress} className="mx-auto w-full max-w-2xl"><ProgressLabel>{overtime ? "Time elapsed" : "SAC progress"}</ProgressLabel><span className="ml-auto text-sm text-muted-foreground tabular-nums">{Math.round(timer.progress)}%</span></Progress>
      </section>
      <div className="grid gap-4 sm:grid-cols-2"><Card><CardHeader><CardDescription>Pace</CardDescription><CardTitle className="text-3xl tabular-nums">{(session.durationMinutes / session.maxScore).toFixed(2)} min / mark</CardTitle></CardHeader></Card><Card><CardHeader><CardDescription>Expected progress</CardDescription><CardTitle className="text-3xl tabular-nums">{Math.min(session.maxScore, (timer.elapsedSeconds / (session.durationMinutes * 60)) * session.maxScore).toFixed(1)} / {session.maxScore} marks</CardTitle></CardHeader></Card></div>
      {overtime ? <Alert variant="destructive"><Clock3 /><AlertTitle>Time has ended</AlertTitle><AlertDescription>The timer is recording overtime. Finish and mark when you put your pen down.</AlertDescription></Alert> : null}
      <Dialog open={markingOpen} onOpenChange={(open) => open ? setMarkingOpen(true) : closeMarking()}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl"><DialogHeader><DialogTitle>Mark and log SAC</DialogTitle><DialogDescription>Save the result, conditions, and timing evidence to your SAC statistics.</DialogDescription></DialogHeader><form id="sac-timer-result" onSubmit={saveResult}><FieldGroup><div className="grid grid-cols-2 gap-4"><Field data-invalid={error?.fields?.includes("score") ? true : undefined}><FieldLabel htmlFor="sac-timer-score" className="flex items-baseline justify-between gap-2"><span>Mark</span>{markingPercent !== null ? <span className="font-semibold tabular-nums">{markingPercent.toFixed(1)}%</span> : null}</FieldLabel><Input id="sac-timer-score" type="number" min="0" max={session.maxScore} step="any" value={Number.isFinite(score) ? score : ""} onChange={(event) => { setScore(event.target.valueAsNumber); setError(null) }} autoFocus required {...errorProps("score")} /></Field><Field><FieldLabel htmlFor="sac-timer-maximum">Out of</FieldLabel><Input id="sac-timer-maximum" value={session.maxScore} disabled /></Field></div><PerformanceContextFields value={performanceContext} onChange={setPerformanceContext} idPrefix="sac-timer-context" /><Field><FieldLabel htmlFor="sac-timer-notes">Notes <span className="text-muted-foreground">(optional)</span></FieldLabel><Textarea id="sac-timer-notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="What went well or what needs revision?" /></Field><FieldError id="sac-timer-result-error">{error?.message}</FieldError></FieldGroup></form><DialogFooter><Button variant="outline" onClick={closeMarking}>Keep timing</Button><Button type="submit" form="sac-timer-result">Log SAC result</Button></DialogFooter></DialogContent>
      </Dialog>
    </div>
  )
}
