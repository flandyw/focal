import { toast } from "sonner"
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react"
import { buzz, useWakeLock } from "../lib/mobile"
import {
  Bell,
  CalendarPlus,
  Pencil,
  BellOff,
  Check,
  Coffee,
  Smartphone,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Settings2,
  SkipForward,
  Square,
  Timer as TimerIcon,
  Volume2,
  VolumeX, ChevronDown } from "lucide-react"

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "./ui/alert-dialog"
import { Button } from "./ui/button"
import { Card, CardContent } from "./ui/card"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "./ui/sheet"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "./ui/empty"
import { Field, FieldLabel } from "./ui/field"
import { Input } from "./ui/input"
import { Skeleton } from "./ui/skeleton"
import { Switch } from "./ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs"
import { SectionHeading, WorkspacePage } from "./workspace-layout"
import { SubjectCombobox } from "./subject-combobox"
import { PageHeader } from "./page-header"
import { TimerReadout } from "./timer-readout"
import { playChime, useStudyTimer } from "../hooks/use-study-timer"
import { notificationPermission, notifyTimer, requestTimerNotifications, timerNotificationHelp } from "../lib/pwa"
import { canonicalNow, continuedBlocks, type useStudySessionSync } from "../lib/study-session-sync"
import { Badge } from "./ui/badge"
import { StudySessionDialog } from "./study-session-dialog"
import type { StudySessionEdit, SubjectSwitch } from "../lib/sync/sessionContract"
import type { FocusSessionSink } from "../lib/focus-session"
import { continuableToday, sessionItem } from "../lib/day-plan"
import { localDate } from "../lib/local-date"
import { isPaused, isRunning, isPlanned, studySessionPlan, studySessionSubjects, studySessionSwitches, studySessionActiveMilliseconds, withSubjectSwitch, type StudySessionAction, type CanonicalStudySession } from "../lib/sync/sessionContract"
import { useTickingNow } from "../hooks/use-ticking-now"
import type { CalendarEvent, TimetableConfig } from "../lib/types"
import { classPeriodsOn, subjectNameFor } from "../lib/class-timetable"
import { StudyTimeline } from "./study-timeline"
import { StudyPlanCard } from "./study-plan-card"
import { AI_ENABLED } from "../lib/host"
import type { StudyPlan } from "../lib/study-plan"
import {
  canFinishWork,
  DEFAULT_SETTINGS,
  studyTimerTitle,
  loadFocusSession,
  loadOpenBlock,
  MAX_DAILY_GOAL,
  MAX_DURATION_MINUTES,
  MAX_LONG_BREAK_INTERVAL,
  MIN_LONG_BREAK_INTERVAL,
  MODE_LABEL,
  TIMER_PRESETS,
  formatFocusTime,
  formatTimer,
  type FocusBlock,
  type PomodoroDurations,
} from "../lib/study-timer"
import type { ExamTimerModeProps } from "./exam-timer-mode"
import { EclairHome } from "./eclair-home"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible"

export type StudyTimerMode = "focus" | "exam"

const ECLAIR_KEY = "focal:eclair-launcher:v1"

const ExamTimerMode = lazy(() =>
  import("./exam-timer-mode").then((module) => ({ default: module.ExamTimerMode })),
)

function ToggleRow({ label, description, pressed, onToggle, icon }: {
  label: string
  description: string
  pressed: boolean
  onToggle: () => void
  icon?: React.ReactNode
}) {
  return (
    <div className="flex items-start justify-between gap-3 py-2.5">
      <div className="min-w-0 space-y-0.5">
        <p className="flex items-center gap-2 text-sm font-medium [&_svg]:size-4">{icon}{label}</p>
        <p className="max-w-[68ch] text-xs text-pretty text-muted-foreground">{description}</p>
      </div>
      <Switch aria-label={label} checked={pressed} onCheckedChange={onToggle} className="mt-0.5" />
    </div>
  )
}

function NumberField({ id, label, value, min, max, onChange }: {
  id: string
  label: string
  value: number
  min: number
  max: number
  onChange: (value: number) => void
}) {
  // Held as text while typing: clearing the box to enter a new number must not snap it back.
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        max={max}
        min={min}
        onBlur={() => setDraft(null)}
        onChange={(event) => {
          setDraft(event.target.value)
          const next = event.target.valueAsNumber
          if (Number.isInteger(next) && next >= min && next <= max) onChange(next)
        }}
        step={1}
        type="number"
        inputMode="numeric"
        aria-invalid={draft !== null && !(Number.isInteger(Number(draft)) && draft !== "" && Number(draft) >= min && Number(draft) <= max) ? true : undefined}
        value={draft ?? (Number.isFinite(value) ? value : min)}
      />
      {draft !== null && !(Number.isInteger(Number(draft)) && draft !== "" && Number(draft) >= min && Number(draft) <= max) ? <p className="text-xs text-destructive">Enter a whole number from {min} to {max}.</p> : null}
    </Field>
  )
}

const blockRange = new Intl.DateTimeFormat("en-AU", { dateStyle: "medium", timeStyle: "short" })

function formatClock(timestamp: number) {
  return new Date(timestamp).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" })
}

/** Real wall-clock endpoints, with the time actually worked called out separately: a block
 *  that was paused spans a gap, and reading its length as its duration would bill the pause. */
function blockSummary(block: FocusBlock) {
  const duration = block.activeSeconds < 60 ? `${block.activeSeconds} sec` : `${Math.round(block.activeSeconds / 60)} min`
  return `${formatClock(block.startedAt)} – ${formatClock(block.endedAt)} · ${duration}`
}

function FocusBlocks({ subjects, preferredSubjects, onSessionChange, preset, sessions, onControlSession, plannedActions, onTimedPaper, eclair, setEclair, examActive = false }: {
  subjects: string[]
  preferredSubjects: string[]
  plannedActions?: Pick<ReturnType<typeof useStudySessionSync>, "plan" | "edit" | "remove" | "log" | "merge" | "undoContinue">
  examActive?: boolean
  onTimedPaper: () => void
  eclair: boolean
  setEclair: (on: boolean) => void
  onSessionChange?: FocusSessionSink
  /** Subject and intent handed over from a day plan, if any. */
  preset?: { subject?: string; intent: string }
  /** The shared sittings, so Focal's own study shows here as well as the calendar's. */
  sessions?: CanonicalStudySession[]
  onControlSession?: (session: CanonicalStudySession, action: Extract<StudySessionAction, "start" | "pause" | "resume" | "complete" | "cancel">) => Promise<void>
}) {
  const [planFilter, setPlanFilter] = useState("all")
  const [planSearch, setPlanSearch] = useState("")
  const [planLimit, setPlanLimit] = useState(10)
  const [planBusy, setPlanBusy] = useState<string | null>(null)
  const planBusyRef = useRef(false)
  const [planError, setPlanError] = useState("")
  const [continueError, setContinueError] = useState("")
  const [editingPlan, setEditingPlan] = useState<CanonicalStudySession | null>(null)
  const [creatingPlan, setCreatingPlan] = useState(false)
  const [subject, setSubject] = useState(() => loadFocusSession()?.subject ?? preset?.subject ?? loadOpenBlock()?.subject ?? "")
  const [intent, setIntent] = useState(() => loadFocusSession()?.title ?? preset?.intent ?? loadOpenBlock()?.intent ?? "")

  const localSessionId = loadFocusSession()?.id
  const activeSession = (sessions ?? [])
    .filter((session) => session.kind === "focus" && (isRunning(session) || isPaused(session)))
    .toSorted((left, right) => Number(isRunning(right)) - Number(isRunning(left)) || right.updated_at.localeCompare(left.updated_at))[0]
  const sharedSession = activeSession?.id === localSessionId ? undefined : activeSession
  const local = useStudyTimer({ subject, intent, onSessionChange, enabled: !sharedSession })
  const { settings, blocks, blocksToday, focusSecondsToday, updateSettings } = local
  const [sharedBusy, setSharedBusy] = useState(false)
  const [confirmingDiscard, setConfirmingDiscard] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const savePresetButton = useRef<HTMLButtonElement>(null)
  const sharedBusyRef = useRef(false)
  const [sharedFailure, setSharedFailure] = useState<{ key: string; message: string } | null>(null)
  const now = useTickingNow(sharedSession && isRunning(sharedSession) ? 1000 : 60_000)
  const planned = useMemo(() => (sessions ?? []).filter((session) => session.kind === "focus" && isPlanned(session))
    .toSorted((a, b) => Date.parse(studySessionPlan(a).blocks[0]?.start ?? "9999-01-01") - Date.parse(studySessionPlan(b).blocks[0]?.start ?? "9999-01-01")), [sessions])
  const todayEnd = new Date(now); todayEnd.setHours(24, 0, 0, 0)
  const todayStart = new Date(now); todayStart.setHours(0, 0, 0, 0)
  const visiblePlans = planned.filter((session) => {
    const plan = studySessionPlan(session)
    const text = [session.title, ...studySessionSubjects(session).flatMap((id) => [id, subjectNameFor(id)]), plan.description, ...plan.topics].join(" ").toLowerCase()
    if (!text.includes(planSearch.trim().toLowerCase())) return false
    if (planFilter === "overdue") return !!plan.blocks.length && Date.parse(plan.blocks.at(-1)!.end) < now.getTime()
    if (planFilter === "today") return plan.blocks.some((block) => Date.parse(block.start) < todayEnd.getTime() && Date.parse(block.end) > todayStart.getTime())
    if (planFilter === "upcoming") return plan.blocks.some((block) => Date.parse(block.end) >= now.getTime())
    return true
  })
  const blockedPlan = examActive ? "Stop the exam timer before starting a plan."
    // A break is not a session, so a plan or Continue can take over from one.
    : localSessionId || activeSession || (local.state.running && (local.state.studyOvertime || local.state.mode === "work" || local.state.mode === "free")) ? "Finish your current session before starting a plan." : ""
  async function startPlan(session: CanonicalStudySession, action: "start" | "resume" = "start") {
    if (!onControlSession || planBusyRef.current || blockedPlan) return
    planBusyRef.current = true; setPlanBusy(session.id); setPlanError(""); setContinueError("")
    try { await onControlSession(session, action) }
    catch (error) {
      const message = error instanceof Error ? error.message : "Could not start the session."
      if (action === "resume") setContinueError(message)
      else setPlanError(message)
    }
    finally { planBusyRef.current = false; setPlanBusy(null) }
  }
  async function copyPlan(patch: StudySessionEdit) {
    if (!plannedActions || !patch.blocks?.length) throw new Error("Enter at least one time block.")
    const metadata = patch.metadata ?? {}
    const legacy = metadata.legacy_metadata
    const details = legacy && typeof legacy === "object" && !Array.isArray(legacy) ? { ...legacy, ...metadata } : metadata
    await plannedActions.plan([{ title: patch.title ?? "Study", subjectId: patch.subject_id ?? undefined,
      subjectSwitches: Array.isArray(details.subjectSwitches) ? details.subjectSwitches as SubjectSwitch[] : undefined,
      start: patch.blocks[0].start, end: patch.blocks.at(-1)!.end, blocks: patch.blocks,
      description: typeof details.description === "string" ? details.description : undefined,
      topics: Array.isArray(details.topics) ? details.topics.filter((topic): topic is string => typeof topic === "string") : undefined }])
  }
  function newPlan() {
    const start = new Date(now); start.setSeconds(0, 0)
    const end = new Date(start.getTime() + 30 * 60_000)
    const id = crypto.randomUUID(), stamp = start.toISOString()
    setCreatingPlan(true)
    setEditingPlan({ id, kind: "focus", completed: false, phase: "focus", revision: 0,
      title: "", subject_id: subject || null, originating_app: "examtrack", created_at: stamp, updated_at: stamp,
      started_at: null, paused_at: null, completed_at: null, cancelled_at: null, accumulated_active_ms: 0,
      segment_started_at: null, metadata: {}, segments: [{ id: crypto.randomUUID(), session_id: id,
        started_at: stamp, ended_at: end.toISOString(), phase: "focus", source_device_id: null }] })
  }
  const sharedSessionKey = sharedSession ? `${sharedSession.id}:${sharedSession.revision}:${isRunning(sharedSession)}` : ""
  const sharedError = sharedFailure?.key === sharedSessionKey ? sharedFailure.message : ""

  async function runShared(task: (session: CanonicalStudySession) => Promise<void>) {
    if (!sharedSession || sharedBusyRef.current) return
    sharedBusyRef.current = true
    setSharedBusy(true)
    setSharedFailure(null)
    try {
      await task(sharedSession)
    } catch (error) {
      setSharedFailure({ key: sharedSessionKey, message: error instanceof Error ? error.message : "Could not update the study session." })
    } finally {
      sharedBusyRef.current = false
      setSharedBusy(false)
    }
  }
  const controlShared = (action: Extract<StudySessionAction, "start" | "pause" | "resume" | "complete" | "cancel">) =>
    onControlSession ? runShared((session) => onControlSession(session, action)) : Promise.resolve()
  const editShared = (patch: (session: CanonicalStudySession) => StudySessionEdit) =>
    plannedActions ? runShared((session) => plannedActions.edit(session, patch(session))) : Promise.resolve()
  // Continued here: Discard gives back the session as it was finished, rather than deleting it.
  const undoBlocks = sharedSession && plannedActions ? continuedBlocks(sharedSession.id) : undefined

  // The canonical intervals own shared time; viewing a session never creates a second local log.
  const state = sharedSession ? {
    ...local.state, mode: "free" as const, studyOvertime: false,
    running: isRunning(sharedSession), secondsLeft: 0, totalSeconds: 0, cycles: 0,
    overtimeSeconds: Math.floor(studySessionActiveMilliseconds(sharedSession, now.getTime()) / 1000),
  } : local.state
  // A planned session counts down its planned time. Pauses don't use it up, and it keeps
  // recording past zero (as overtime) until you finish, the way Folio does.
  const planSeconds = sharedSession ? Math.round(studySessionPlan(sharedSession).milliseconds / 1000) : 0
  const countdown = planSeconds > 0 && sharedSession?.metadata.continued !== true && !undoBlocks
  const remainingSeconds = planSeconds - state.overtimeSeconds
  const pastPlan = countdown && remainingSeconds < 0
  const progress = countdown ? Math.min(100, state.overtimeSeconds / planSeconds * 100) : sharedSession ? 0 : local.progress
  const isFreeStudy = state.mode === "free"
  const freeStudyHasTime = isFreeStudy && state.overtimeSeconds > 0
  const finishEarly = canFinishWork(state)
  // Blocks only reach the record when they finish, so a reset throws this time away.
  const unsavedTime = !sharedSession && (isFreeStudy ? freeStudyHasTime : state.studyOvertime ? state.overtimeSeconds >= 60 : finishEarly)
  const sessionBusy = sharedBusy || local.sessionBusy || (!!sharedSession && !onControlSession)
  const actions = sharedSession ? {
    ...local,
    toggle: () => void controlShared(isRunning(sharedSession) ? "pause" : "resume"),
    reset: () => void (undoBlocks ? runShared((session) => plannedActions!.undoContinue(session, undoBlocks)) : controlShared("cancel")),
    finishStudy: () => void controlShared("complete"),
    selectMode: () => {},
  } : local

  const planAlertRef = useRef("")
  useEffect(() => {
    if (!sharedSession || !countdown || !state.running || remainingSeconds > 0) return
    const key = `${sharedSession.id}:${planSeconds}`
    if (planAlertRef.current === key) return
    planAlertRef.current = key
    // Opening an already-overrun session shouldn't chime; only the moment it crosses zero does.
    if (remainingSeconds < -5) return
    if (settings.soundEnabled) playChime()
    if (settings.notificationsEnabled) void notifyTimer("focus", { at: Date.now(), title: "Planned time reached", body: `${sharedSession.title || "Your study session"} has reached its planned ${Math.round(planSeconds / 60)} minutes.`, type: "focus", path: "/?timer=focus" })
    buzz([200, 100, 200])
  }, [sharedSession, countdown, state.running, remainingSeconds, planSeconds, settings.soundEnabled, settings.notificationsEnabled])

  const requestReset = () => { if (sharedSession || unsavedTime) setConfirmingDiscard(true); else actions.reset() }
  const finishLabel = isFreeStudy ? "Finish" : finishEarly ? "Finish early" : undefined
  const canFinish = !sessionBusy && (finishEarly || (isFreeStudy && (!!sharedSession || freeStudyHasTime)))
  const displayMode = countdown ? (pastPlan ? "Overtime" : "Planned session") : isFreeStudy ? "Free study" : state.studyOvertime ? "Overtime" : MODE_LABEL[state.mode]
  const [notificationBlockedMode, setNotificationBlockedMode] = useState<string | null>(null)
  const [permission, setNotificationPermission] = useState<string>("default")
  useEffect(() => {
    let cancelled = false
    const refresh = () => void notificationPermission().then((value) => { if (!cancelled) setNotificationPermission(value) })
    refresh()
    window.addEventListener("focus", refresh)
    document.addEventListener("visibilitychange", refresh)
    return () => {
      cancelled = true
      window.removeEventListener("focus", refresh)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [])
  const notificationsEnabled = settings.notificationsEnabled && permission === "granted"
  // The moment a timer starts is the one time an alert prompt makes sense; browsers ignore repeats of an answered prompt.
  const askForAlerts = () => {
    if (permission === "default" && settings.notificationsEnabled) void requestTimerNotifications().then(() => notificationPermission()).then(setNotificationPermission)
  }
  function toggleTimer() {
    if (!state.running && !subjectChosen) {
      toast("Choose a subject first, so this time lands in your record.")
      document.getElementById("timer-subject")?.focus()
      return
    }
    askForAlerts()
    actions.toggle()
  }
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== " " || event.repeat || eclair || sessionBusy || !(event.target instanceof HTMLElement) || event.target.closest("input, textarea, select, button, a, [role='combobox'], [role='slider'], [contenteditable='true']") || document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')) return
      event.preventDefault()
      toggleTimer()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  })
  useWakeLock(state.running && settings.keepScreenOn)
  if (notificationBlockedMode && notificationBlockedMode !== displayMode) setNotificationBlockedMode(null)
  const announcement = notificationBlockedMode === displayMode ? `Could not enable notifications. ${timerNotificationHelp()}` : `${displayMode} ${state.running ? "started" : "paused"}.`
  // The browser tab is where you glance from another window, and a running countdown belongs there.
  const tabTitle = state.running ? displayMode : ""
  const readout = countdown ? (pastPlan ? `+${formatTimer(-remainingSeconds)}` : formatTimer(remainingSeconds)) : isFreeStudy ? formatTimer(state.overtimeSeconds) : state.studyOvertime ? `+${formatTimer(state.overtimeSeconds)}` : formatTimer(state.secondsLeft)
  const onBreak = !isFreeStudy && !state.studyOvertime && state.mode !== "work"
  // Every block lands in the study record under a subject, so there is nothing
  // to start until one is chosen.
  const subjectChosen = !!sharedSession || subject.trim() !== ""
  const statusLabel = countdown ? (state.running ? (pastPlan ? "Past planned time" : "Running") : "Paused") : isFreeStudy || state.studyOvertime ? (state.running ? "Counting up" : state.overtimeSeconds > 0 ? "Paused" : "Ready") : state.running ? "Running" : state.secondsLeft === state.totalSeconds ? "Ready" : "Paused"
  const inSet = state.cycles === 0 ? 0 : state.cycles % settings.longBreakEvery || settings.longBreakEvery

  const todaysBlocks = useMemo(() => {
    const dayStart = new Date(now.getTime())
    dayStart.setHours(0, 0, 0, 0)
    return blocks.filter((block) => block.endedAt >= dayStart.getTime()).reverse()
  }, [blocks, now])

  // The timer mirrors each of its own work blocks into a shared sitting, so the sittings are
  // a superset of these blocks and the local list would double every minute. Signed in, the
  // shared record is the truth -- it also holds the study done in Focal or Folio. Signed out
  // there is no shared record at all, so the local blocks are the only one that exists.
  //
  // ponytail: a block logged while signed out and never replayed is not in the shared record,
  // so it drops off this list once the account signs in. Upgrade path: replay local blocks to
  // the server on sign-in rather than letting the two records overlap.
  const todaysSittings = useMemo(() => {
    const today = localDate(now)
    return (sessions ?? []).flatMap((session) => {
      const projected = sessionItem(session, today, now.getTime())
      if (!projected || projected.item.kind !== "session" || !(projected.item.done || projected.item.live)) return []
      return [projected.item]
    })
  }, [now, sessions])
  const todaysRecord = todaysSittings.length > 0 ? todaysSittings : null
  // Finished study from today can be picked up again: the same session, its time kept.
  const continuable = useMemo(() => {
    return new Map((sessions ?? []).filter((session) => continuableToday(session, now.getTime())).map((session) => [session.id, session]))
  }, [now, sessions])
  const lastFinished = [...continuable.values()].toSorted((a, b) => b.completed_at!.localeCompare(a.completed_at!))[0]
  const timerIdle = !sharedSession && (onBreak || (!state.running && !state.studyOvertime && state.overtimeSeconds === 0 && (isFreeStudy || state.secondsLeft === state.totalSeconds)))
  const offerContinue = timerIdle && !blockedPlan && onControlSession && lastFinished ? lastFinished : undefined
  const continueLabel = offerContinue
    ? `Continue ${studySessionSubjects(offerContinue).map(subjectNameFor).join(" · ") || offerContinue.title} · ${Math.round(offerContinue.accumulated_active_ms / 60_000)} min`
    : ""
  const recordCount = todaysRecord?.length ?? blocksToday
  const recordSeconds = todaysRecord
    ? Math.round(todaysRecord.reduce((total, item) => total + item.minutes, 0)) * 60
    : focusSecondsToday

  // One authored moment: the readout re-enters when the phase changes, and a
  // single status line carries it for anyone not watching the animation.
  /** Apply the plan's rhythm without changing a countdown already in progress. */
  function applyPlan(plan: StudyPlan) {
    setSubject(plan.subject)
    setIntent(plan.intent)
    updateSettings({
      workMinutes: plan.workMinutes,
      breakMinutes: plan.breakMinutes,
      longBreakMinutes: plan.longBreakMinutes,
      longBreakEvery: plan.longBreakEvery,
    })
    actions.selectMode("work")
    if (plan.startNow && !state.running) actions.toggle()
  }
  function applyPreset(preset: PomodoroDurations) {
    updateSettings({
      workMinutes: preset.workMinutes,
      breakMinutes: preset.breakMinutes,
      longBreakMinutes: preset.longBreakMinutes,
    })
  }

  async function toggleNotifications() {
    if (notificationsEnabled) return updateSettings({ notificationsEnabled: false })
    const granted = await requestTimerNotifications()
    setNotificationPermission(await notificationPermission())
    updateSettings({ notificationsEnabled: granted })
    setNotificationBlockedMode(granted ? null : displayMode)
  }

  useEffect(() => {
    if (!tabTitle) return
    const previous = document.title
    document.title = `${readout} · ${tabTitle}`
    return () => { document.title = previous }
  }, [readout, tabTitle])
  const caption = countdown ? (pastPlan ? "Planned time is up. Keep going if you're on a roll, or finish to save this session." : "Counting down your planned time. Pause when you need to; paused time doesn't count.") : isFreeStudy ? "Study at your own pace. Pause when you need to; finish to save your time." : state.studyOvertime
    ? "Break time is being logged as study time."
    : onBreak
      ? "Rest properly. The next focus block starts itself if you left auto-start on."
      : "Stay with one task until the block ends."

  return (
    <>
    <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <Card className="min-w-0 gap-0 py-0">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-6 sm:pt-6">
          <div className="grid flex-1 grid-cols-2 gap-1 rounded-lg bg-muted p-1 sm:flex sm:flex-none" aria-label="Study mode" role="group">
            <Button aria-pressed={!isFreeStudy} disabled={!!sharedSession || sessionBusy || state.running || state.overtimeSeconds > 0 || state.secondsLeft < state.totalSeconds} onClick={() => actions.selectMode("work")} size="sm" variant={!isFreeStudy ? "default" : "ghost"}>Pomodoro</Button>
            <Button aria-pressed={isFreeStudy} disabled={!!sharedSession || sessionBusy || state.running || state.overtimeSeconds > 0 || state.secondsLeft < state.totalSeconds} onClick={() => actions.selectMode("free")} size="sm" variant={isFreeStudy ? "default" : "ghost"}>Free study</Button>
          </div>
          <Button aria-label="Timer settings" className="px-2 text-muted-foreground hover:text-foreground" onClick={() => setSettingsOpen(true)} variant="ghost"><Settings2 /><span className="hidden sm:inline">Settings</span></Button>
          {sharedSession && plannedActions ? (
            <div className="grid w-full min-w-0 gap-2 sm:grid-cols-2">
              <FieldLabel htmlFor="timer-subject" className="sr-only">Subject</FieldLabel><SubjectCombobox allowCustom id="timer-subject" placeholder="Subject" preferredSubjects={preferredSubjects} required subjects={subjects} value={sharedSession.subject_id ?? ""}
                onValueChange={(value) => { if (value.trim() && value !== sharedSession.subject_id) void editShared((session) => ({ subject_id: value, metadata: { ...session.metadata, subjectSwitches: withSubjectSwitch(
                  studySessionSwitches(session).length || !session.subject_id || !session.started_at ? studySessionSwitches(session) : [{ at: session.started_at, subjectId: session.subject_id }],
                  canonicalNow().toISOString(), value) } })) }} />
              <Input aria-label="Title" defaultValue={sharedSession.title} key={`${sharedSession.id}:${sharedSession.title}`} maxLength={120} placeholder="Title"
                onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur() }}
                onBlur={(event) => { const title = event.target.value.trim(); if (title && title !== sharedSession.title) void editShared(() => ({ title })) }} />
              <p className="text-xs text-muted-foreground sm:col-span-2">Change the subject to switch; this session keeps going and records each subject's time.</p>
            </div>
          ) : sharedSession ? (
            <p className="w-full text-sm text-muted-foreground">
              <span className="font-medium text-foreground">{studySessionSubjects(sharedSession).map(subjectNameFor).join(" · ") || "Study"}</span>
              {sharedSession.title ? ` · ${sharedSession.title}` : ""}
            </p>
          ) : (
            <div className="grid w-full min-w-0 gap-2 sm:grid-cols-2">
              <FieldLabel htmlFor="timer-subject" className="sr-only">Subject</FieldLabel><SubjectCombobox allowCustom id="timer-subject" onValueChange={setSubject} placeholder={subjectChosen ? "Subject" : "Pick a subject to start"} preferredSubjects={preferredSubjects} required subjects={subjects} value={subject} />
              <Input aria-label="Intent" id="timer-intent" maxLength={120} onChange={(event) => setIntent(event.target.value)} placeholder="What are you working on?" value={intent} />
              {state.running ? <p className="text-xs text-muted-foreground sm:col-span-2">Change the subject to switch; this session keeps going and records each subject's time.</p> : null}
            </div>
          )}
        </div>
        <CardContent className="px-4 py-4 sm:px-6 sm:py-6">
          <TimerReadout
            animationKey={`${displayMode}:${state.cycles}`}
            caption={caption}
            countUp={isFreeStudy && !countdown}
            display={readout}
            marks={isFreeStudy ? undefined : { total: settings.longBreakEvery, filled: inSet, label: `Set ${Math.min(inSet + 1, settings.longBreakEvery)} of ${settings.longBreakEvery}` }}
            mode={displayMode}
            onCaption={announcement}
            overtime={countdown ? pastPlan : state.studyOvertime && state.mode !== "free"}
            progress={progress}
            status={statusLabel}
          >
            <div className="flex w-full flex-wrap items-center gap-2 max-sm:[&>button]:basis-auto max-sm:[&>button]:gap-1.5 max-sm:[&>button]:px-2 sm:w-auto">
              {/* A lifecycle command is one transaction with the server: its button
                  stays down until the server has answered for the boundary. */}
              <Button className="flex-1 sm:flex-none sm:min-w-40" disabled={sessionBusy} aria-keyshortcuts="Space" onClick={toggleTimer} size="lg">
                {state.running ? <><Pause />Pause</> : <><Play />{sharedSession ? "Resume" : "Start"}</>}
              </Button>
              {finishLabel ? (
                <Button className="flex-1 sm:flex-none" disabled={!canFinish} onClick={actions.finishStudy} size="lg" variant="outline"><Square />{finishLabel}</Button>
              ) : null}
              <Button className="flex-1 sm:flex-none" disabled={sessionBusy} onClick={requestReset} size="lg" variant="outline"><RotateCcw />{sharedSession ? "Discard" : "Reset"}</Button>
              {onBreak ? <Button className="flex-1 sm:flex-none" onClick={actions.skipBreak} size="lg" variant="outline"><SkipForward />Skip break</Button> : null}
            </div>
            {offerContinue ? (
              <Button disabled={!!planBusy} onClick={() => void startPlan(offerContinue, "resume")} variant="ghost">
                <Play />{planBusy === offerContinue.id ? "Continuing…" : continueLabel}
              </Button>
            ) : null}
            {continueError ? <p className="text-sm text-destructive" role="alert">{continueError}</p> : null}
            {!state.studyOvertime && !isFreeStudy ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button disabled={state.totalSeconds >= MAX_DURATION_MINUTES * 60} onClick={() => actions.addTime(5)} variant="ghost"><Plus />5 min</Button>
                <Button disabled={state.totalSeconds >= MAX_DURATION_MINUTES * 60} onClick={() => actions.addTime(10)} variant="ghost"><Plus />10 min</Button>
                {onBreak ? <Button disabled={!subjectChosen} onClick={actions.startOvertime} variant="ghost"><Coffee />Keep studying</Button> : null}
              </div>
            ) : state.studyOvertime ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={actions.returnToBreak} variant="ghost"><Coffee />Back to break</Button>
              </div>
            ) : null}
          </TimerReadout>
          {sharedSession && countdown ? <p className="mt-4 text-center text-sm text-muted-foreground">
            {Math.round(studySessionActiveMilliseconds(sharedSession, now.getTime()) / 60_000)} of {Math.round(studySessionPlan(sharedSession).milliseconds / 60_000)} planned minutes worked
          </p> : null}
          {sharedError && <p role="alert" className="mt-4 text-center text-sm text-destructive">{sharedError}</p>}
        </CardContent>
        <div className="grid grid-cols-3 divide-x border-t bg-muted/40 text-center">
          <div className="px-2 py-3 sm:py-4"><p className="text-xs text-muted-foreground">Focus today</p><p className="mt-1 focal-stat-value">{formatFocusTime(recordSeconds)}</p></div>
          <div className="px-2 py-3 sm:py-4"><p className="text-xs text-muted-foreground">{isFreeStudy ? "Sessions" : "Blocks"}</p><p className="mt-1 focal-stat-value">{settings.dailyGoal && !isFreeStudy ? `${recordCount} / ${settings.dailyGoal}` : recordCount}</p></div>
          <div className="px-2 py-3 sm:py-4"><p className="text-xs text-muted-foreground">Rhythm</p><p className="mt-1 focal-stat-value">{settings.workMinutes}/{settings.breakMinutes}m</p></div>
        </div>
      </Card>

      <aside className="grid min-w-0 gap-5">
      <section className="grid gap-3 rounded-lg border bg-card p-4" aria-labelledby="planned-study-title">
        <SectionHeading className="flex-row items-end justify-between" id="planned-study-title" title={planned.length ? `Planned study · ${planned.length}` : "Planned study"} description=""
          action={plannedActions ? <Button onClick={newPlan} size="sm" variant="outline"><CalendarPlus />Plan study</Button> : undefined} />
        {/* Search and filters are noise until there are enough plans to lose one in. */}
        {planned.length > 3 && <div className="flex flex-wrap gap-2">
          <Input type="search" aria-label="Search planned study" className="sm:max-w-xs" placeholder="Search title, subject or topics" value={planSearch} onChange={(event) => { setPlanSearch(event.target.value); setPlanLimit(10) }} />
          {[["all", "All"], ["today", "Today"], ["overdue", "Overdue"], ["upcoming", "Upcoming"]].map(([value, label]) =>
            <Button key={value} aria-pressed={planFilter === value} size="sm" variant={planFilter === value ? "secondary" : "outline"} onClick={() => { setPlanFilter(value); setPlanLimit(10) }}>{label}</Button>)}
        </div>}
        {blockedPlan && planned.length ? <p className="text-sm text-muted-foreground">{blockedPlan}</p> : null}
        {planError ? <p role="alert" className="text-sm text-destructive">{planError}</p> : null}
        {visiblePlans.slice(0, planLimit).map((session) => {
          const plan = studySessionPlan(session)
          return <Card key={session.id} size="sm"><CardContent className="grid gap-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0"><h3 className="break-words font-medium">{session.title || "Study"}</h3><p className="text-sm text-muted-foreground">{studySessionSubjects(session).map(subjectNameFor).join(" · ") || "No subject"} · {Math.round(plan.milliseconds / 60_000)} min planned</p></div>
              <div className="flex gap-2"><Button disabled={!!blockedPlan || !!planBusy || !onControlSession} onClick={() => void startPlan(session)} size="sm"><Play />{planBusy === session.id ? "Starting…" : "Start session"}</Button>
                {plannedActions ? <Button aria-label={`Edit ${session.title || "this plan"}`} onClick={() => { setCreatingPlan(false); setEditingPlan(session) }} size="icon-sm" variant="outline"><Pencil /></Button> : null}</div>
            </div>
            <div className="text-xs text-muted-foreground">{plan.blocks.slice(0, 3).map((block) => <p key={block.start}>{blockRange.formatRange(new Date(block.start), new Date(block.end))}</p>)}{plan.blocks.length > 3 ? <p>{plan.blocks.length} scheduled blocks</p> : null}</div>
            {plan.description ? <p className="line-clamp-3 whitespace-pre-wrap text-sm">{plan.description}</p> : null}
            {plan.topics.length ? <p className="text-sm text-muted-foreground">Topics: {plan.topics.join(" · ")}</p> : null}
          </CardContent></Card>
        })}
        {!visiblePlans.length ? <p className="text-sm text-pretty text-muted-foreground">{planned.length ? "No plans match these filters." : "Schedule a session here or in Calendar."}</p> : null}
        {visiblePlans.length > planLimit ? <Button onClick={() => setPlanLimit((limit) => limit + 10)} variant="outline">Show more plans</Button> : null}
      </section>
        <section className="grid min-w-0 gap-3 rounded-lg border bg-card p-4" aria-labelledby="today-title">
          <SectionHeading
            id="today-title"
            title="Today's log"
            description="Focus sessions since midnight"
          />
          {todaysRecord ? (
            <div className="grid gap-2">
              {todaysRecord.map((item) => (
                <div className="flex flex-col gap-2 border-b py-3 sm:flex-row sm:items-center sm:justify-between" key={item.id}>
                  <div className="min-w-0">
                    <p className="font-medium">{item.title || "Focus block"}</p>
                    <p className="text-sm text-muted-foreground">
                      {[item.detail, `${Math.round(item.minutes)} min`].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  {item.live ? <Badge variant="secondary">{item.paused ? "Paused" : "Running"}</Badge> : continuable.has(item.id) && onControlSession ? (
                    <Button aria-label={`Continue ${item.title || "focus block"}`} className="shrink-0 self-start sm:self-auto" disabled={!!blockedPlan || !!planBusy} onClick={() => void startPlan(continuable.get(item.id)!, "resume")} size="sm" variant="outline">
                      <Play />Continue
                    </Button>
                  ) : <Check aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
                </div>
              ))}
            </div>
          ) : todaysBlocks.length ? (
            <div className="grid gap-2">
              {todaysBlocks.map((block) => (
                <div className="flex flex-col gap-2 border-b py-3 sm:flex-row sm:items-center sm:justify-between" key={block.id}>
                  <div className="min-w-0">
                    <p className="font-medium">{studyTimerTitle(block.subject, block.intent, block.source === "free-study" ? "free" : "work")}</p>
                    <p className="text-sm text-muted-foreground">
                      {[block.subject, block.source === "free-study" ? "Free study" : `Block ${block.cycleNumber}`, blockSummary(block)]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <Check aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                </div>
              ))}
            </div>
          ) : (
            <Empty className="items-start px-0 py-2 text-left">
              <EmptyHeader className="max-w-none flex-row items-start gap-3">
                <EmptyMedia className="mb-0" variant="icon"><TimerIcon /></EmptyMedia>
                <div className="grid gap-1">
                  <EmptyTitle>No focus sessions yet</EmptyTitle>
                  <EmptyDescription>Finished sessions will appear here.</EmptyDescription>
                </div>
              </EmptyHeader>
            </Empty>
          )}
        </section>
        {AI_ENABLED && !isFreeStudy && <Collapsible className="rounded-xl border bg-card"><CollapsibleTrigger className="group/trigger flex w-full items-center justify-between gap-2 text-left px-4 py-3 text-sm font-semibold"><span className="min-w-0">Plan a session</span><ChevronDown className="size-4 shrink-0 transition-transform group-data-[panel-open]/trigger:rotate-180" /></CollapsibleTrigger><CollapsibleContent keepMounted>
          <StudyPlanCard
            className="rounded-none border-0 shadow-none"
            blocksToday={blocksToday}
            canStartNow={!state.running && !state.studyOvertime && state.mode === "work"}
            minutesLeft={Math.max(0, Math.round(state.secondsLeft / 60))}
            onApply={applyPlan}
            running={state.running}
            settings={settings}
            subjects={subjects}
            timerMode={displayMode}
          />
        </CollapsibleContent></Collapsible>}
      </aside>
    </div>
      <AlertDialog open={confirmingDiscard} onOpenChange={setConfirmingDiscard}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{undoBlocks ? "Discard the continued time?" : sharedSession ? "Discard this session?" : "Reset the timer?"}</AlertDialogTitle>
            <AlertDialogDescription>{undoBlocks ? `Only the time since you hit Continue will be removed. The ${Math.round(undoBlocks.reduce((total, block) => total + Date.parse(block.end) - Date.parse(block.start), 0) / 60_000)} min you logged earlier stays safe.` : sharedSession ? "This removes the session’s recorded time across all your devices. Pick Finish instead if you want to keep it." : finishLabel ? `This study hasn’t been logged yet and will be lost. Pick ${finishLabel} instead to keep it.` : "The time on this block hasn’t been logged yet and will be lost."}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{sharedSession ? "Keep session" : "Keep going"}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => { setConfirmingDiscard(false); actions.reset() }}>{undoBlocks ? "Discard continued time" : sharedSession ? "Discard session" : "Reset timer"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {eclair ? <EclairHome
        display={readout} mode={displayMode} status={statusLabel} running={state.running}
        seconds={countdown ? Math.abs(remainingSeconds) : isFreeStudy || state.studyOvertime ? state.overtimeSeconds : state.secondsLeft}
        totalSeconds={countdown ? (pastPlan ? null : planSeconds) : isFreeStudy || state.studyOvertime ? null : state.totalSeconds}
        onBreak={onBreak} free={isFreeStudy} busy={sessionBusy} shared={!!sharedSession}
        finishLabel={finishLabel} canFinish={canFinish}
        locked={state.running || state.overtimeSeconds > 0 || state.secondsLeft < state.totalSeconds}
        subject={subject} intent={intent} subjects={[...new Set([...preferredSubjects, ...subjects])]}
        settings={{ ...settings, notificationsEnabled }} focusSeconds={recordSeconds} blocks={recordCount} planBlocked={blockedPlan}
        continueLabel={offerContinue ? continueLabel : undefined}
        onContinue={offerContinue ? () => void startPlan(offerContinue, "resume") : undefined}
        plans={planned.map((session) => ({ id: session.id, title: session.title || "Study",
          detail: new Date(studySessionPlan(session).blocks[0]?.start ?? now).toLocaleString("en-AU", { weekday: "short", hour: "numeric", minute: "2-digit" }),
          start: () => void startPlan(session) }))}
        actions={{
          toggle: actions.toggle, reset: requestReset, finish: actions.finishStudy, skipBreak: actions.skipBreak,
          addTime: actions.addTime, selectMode: actions.selectMode, preset: applyPreset, setting: updateSettings,
          notifications: () => void toggleNotifications(), subject: setSubject, intent: setIntent,
          paper: () => { setEclair(false); onTimedPaper() }, exit: () => setEclair(false),
        }}
      /> : null}
      {editingPlan && plannedActions ? <StudySessionDialog key={editingPlan.id}
        session={(sessions ?? []).find((session) => session.id === editingPlan.id) ?? editingPlan}
        subjects={preferredSubjects} allowConvert={false} creating={creatingPlan} onCreate={copyPlan}
        onClose={() => setEditingPlan(null)} onEdit={plannedActions.edit} onRemove={plannedActions.remove}
        onDuplicate={copyPlan} onConvert={async () => { throw new Error("Convert study to events from the calendar.") }} /> : null}

      <Sheet open={settingsOpen} onOpenChange={setSettingsOpen}>
        <SheetContent className="gap-0">
          <SheetHeader>
            <SheetTitle>Timer settings</SheetTitle>
            <SheetDescription>Pick a preset or dial in your own focus and break lengths.</SheetDescription>
          </SheetHeader>
          {renderSettings()}
        </SheetContent>
      </Sheet>
    </>
  )

  function renderSettings() {
    const { customPreset, workMinutes, breakMinutes, longBreakMinutes } = settings
    const presets = customPreset ? [...TIMER_PRESETS, {
      ...customPreset,
      id: "custom",
      label: "My preset",
      description: `${customPreset.workMinutes} / ${customPreset.breakMinutes} / ${customPreset.longBreakMinutes}`,
    }] : TIMER_PRESETS
    return (
        <div className="grid gap-4 p-6 max-sm:p-4">
          <div className="grid gap-2">
          <h3 className="text-sm font-medium">Presets</h3>
          <div className="grid grid-cols-2 gap-2">
            {presets.map((preset) => {
              const active = preset.workMinutes === workMinutes &&
                preset.breakMinutes === breakMinutes &&
                preset.longBreakMinutes === longBreakMinutes
              return (
                <Button
                  aria-pressed={active}
                  className="h-auto flex-col items-start gap-0.5"
                  key={preset.id}
                  onClick={() => applyPreset(preset)}
                  size="sm"
                  variant={active ? "secondary" : "outline"}
                >
                  <span className="font-medium">{preset.label}</span>
                  <span className="text-xs font-normal text-muted-foreground tabular-nums">{preset.description}</span>
                </Button>
              )
            })}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button ref={savePresetButton} size="sm" variant="ghost" onClick={() => updateSettings({ customPreset: { workMinutes, breakMinutes, longBreakMinutes } })}>
              {customPreset ? "Update My preset" : "Save as My preset"}
            </Button>
            {customPreset ? <Button size="sm" variant="ghost" aria-label="Remove My preset" onClick={() => {
              savePresetButton.current?.focus()
              updateSettings({ customPreset: undefined })
            }}>Remove</Button> : null}
          </div>
          </div>
          <div className="grid gap-3 border-t pt-4">
            <h3 className="text-sm font-medium">Durations</h3>
          <div className="grid grid-cols-2 gap-3">
            <NumberField
              id="timer-work"
              label="Focus (min)"
              max={MAX_DURATION_MINUTES}
              min={1}
              onChange={(value) => updateSettings({ workMinutes: value })}
              value={settings.workMinutes}
            />
            <NumberField
              id="timer-break"
              label="Break (min)"
              max={MAX_DURATION_MINUTES}
              min={1}
              onChange={(value) => updateSettings({ breakMinutes: value })}
              value={settings.breakMinutes}
            />
            <NumberField
              id="timer-long-break"
              label="Long break (min)"
              max={MAX_DURATION_MINUTES}
              min={1}
              onChange={(value) => updateSettings({ longBreakMinutes: value })}
              value={settings.longBreakMinutes}
            />
            <NumberField
              id="timer-every"
              label="Long break every"
              max={MAX_LONG_BREAK_INTERVAL}
              min={MIN_LONG_BREAK_INTERVAL}
              onChange={(value) => updateSettings({ longBreakEvery: value })}
              value={settings.longBreakEvery}
            />
            <NumberField
              id="timer-goal"
              label="Daily goal (0 = off)"
              max={MAX_DAILY_GOAL}
              min={0}
              onChange={(value) => updateSettings({ dailyGoal: value })}
              value={settings.dailyGoal}
            />
          </div>
          <p className="text-xs text-muted-foreground">New durations don’t change a block or break you’ve already started.</p>
            <Button
              className="w-full"
              onClick={() => updateSettings({
                workMinutes: DEFAULT_SETTINGS.workMinutes,
                breakMinutes: DEFAULT_SETTINGS.breakMinutes,
                longBreakMinutes: DEFAULT_SETTINGS.longBreakMinutes,
                longBreakEvery: DEFAULT_SETTINGS.longBreakEvery,
                dailyGoal: DEFAULT_SETTINGS.dailyGoal,
              })}
              size="sm"
              variant="outline"
            >
              <RotateCcw />Restore defaults
            </Button>
          </div>
          <Collapsible className="border-t pt-3"><CollapsibleTrigger className="group/trigger flex w-full items-center justify-between gap-2 text-left text-sm font-medium"><span className="min-w-0">Alerts and flow</span><ChevronDown className="size-4 shrink-0 transition-transform group-data-[panel-open]/trigger:rotate-180" /></CollapsibleTrigger><CollapsibleContent keepMounted>
            <div className="mt-2 divide-y">
            <ToggleRow
              description="A short tone when a block or break ends."
              icon={settings.soundEnabled ? <Volume2 /> : <VolumeX />}
              label="Sound"
              onToggle={() => updateSettings({ soundEnabled: !settings.soundEnabled })}
              pressed={settings.soundEnabled}
            />
            <ToggleRow
              description={timerNotificationHelp()}
              icon={notificationsEnabled ? <Bell /> : <BellOff />}
              label="Notifications"
              onToggle={() => void toggleNotifications()}
              pressed={notificationsEnabled}
            />
            {"wakeLock" in navigator ? <ToggleRow
              description="Keep the screen awake while the timer runs."
              label="Keep screen on"
              onToggle={() => updateSettings({ keepScreenOn: !settings.keepScreenOn })}
              pressed={settings.keepScreenOn}
            /> : null}
            <ToggleRow
              description="Roll straight into the break when a focus block ends."
              label="Auto-start breaks"
              onToggle={() => updateSettings({ autoStartBreak: !settings.autoStartBreak })}
              pressed={settings.autoStartBreak}
            />
            <ToggleRow
              description="Roll straight back into focus when a break ends."
              label="Auto-start focus"
              onToggle={() => updateSettings({ autoStartFocus: !settings.autoStartFocus })}
              pressed={settings.autoStartFocus}
            />
            </div>
          </CollapsibleContent></Collapsible>
        </div>
    )
  }
}

/** Today's (or any day's) blocks, on the page where they are made; events and classes are shown, not edited. */
function DayTimeline({ sessions, subjects, events, classTimetable, actions, onStartFocus }: {
  sessions: CanonicalStudySession[]
  subjects: string[]
  events?: CalendarEvent[]
  classTimetable?: TimetableConfig
  actions: NonNullable<Parameters<typeof FocusBlocks>[0]["plannedActions"]>
  onStartFocus: (subject: string | undefined, intent: string, sessionId?: string) => void
}) {
  const now = useTickingNow(30_000)
  const [date, setDate] = useState(() => localDate(now))
  const classes = useMemo(() => classPeriodsOn(date, classTimetable), [date, classTimetable])
  return (
    <StudyTimeline
      key={date}
      classes={classes}
      date={date}
      events={events ?? []}
      nowMs={now.getTime()}
      onDateChange={setDate}
      onEdit={actions.edit}
      onLog={(entry) => actions.log(entry, crypto.randomUUID())}
      onMerge={actions.merge}
      onPlan={(entry) => actions.plan([entry]).then(() => undefined)}
      onRemove={actions.remove}
      onStartFocus={onStartFocus}
      sessions={sessions}
      subjects={subjects}
    />
  )
}

export function StudyTimerPage({
  subjects,
  preferredSubjects,
  mode,
  focusPreset,
  company,
  sessions,
  onModeChange,
  onFocusSessionChange,
  onControlSession,
  plannedActions,
  events,
  classTimetable,
  onStartFocus,
  exam,
  embedded = false,
}: {
  subjects: string[]
  /** The student's own subjects, floated to the top of the picker. */
  preferredSubjects: string[]
  mode: StudyTimerMode
  plannedActions?: Pick<ReturnType<typeof useStudySessionSync>, "plan" | "edit" | "remove" | "log" | "merge" | "undoContinue">
  focusPreset?: { subject?: string; intent: string }
  company?: React.ReactNode
  events?: CalendarEvent[]
  classTimetable?: TimetableConfig
  /** Opens the timer on a block picked in the timeline. */
  onStartFocus: (subject: string | undefined, intent: string, sessionId?: string) => void
  /** The shared sittings, so today's focus time includes study done in Focal or Folio. */
  sessions?: CanonicalStudySession[]
  onModeChange: (mode: StudyTimerMode) => void
  /** Focus blocks mirror as `kind: "focus"`; a paper mirrors as `kind: "exam"`. */
  onFocusSessionChange: FocusSessionSink
  onControlSession?: (session: CanonicalStudySession, action: Extract<StudySessionAction, "start" | "pause" | "resume" | "complete" | "cancel">) => Promise<void>
  exam: ExamTimerModeProps
  /** The desktop app owns the study timer, so only timed papers are offered. */
  embedded?: boolean
}) {
  const [eclair, setEclairState] = useState(() => {
    try { return localStorage.getItem(ECLAIR_KEY) === "1" } catch { return false }
  })
  function setEclair(on: boolean) {
    setEclairState(on)
    try { localStorage.setItem(ECLAIR_KEY, on ? "1" : "0") } catch { /* the launcher still works without storage */ }
  }
  return (
    <WorkspacePage>
      <Tabs className="gap-4 sm:gap-5" onValueChange={(value) => onModeChange(value as StudyTimerMode)} value={embedded ? "exam" : mode}>
        <PageHeader title={embedded ? "Timed paper" : "Study timer"}>
          {!embedded && <div className="flex w-full shrink-0 flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-start sm:gap-3">
            <TabsList className="h-auto! w-fit shrink-0">
              <TabsTrigger value="focus">Study</TabsTrigger>
              <TabsTrigger value="exam">Timed paper</TabsTrigger>
            </TabsList>
            <span aria-hidden className="hidden h-5 w-px bg-border sm:block" />
            <Button aria-label="Launcher" className="ml-auto text-muted-foreground hover:text-foreground max-sm:px-2 sm:ml-0" onClick={() => { onModeChange("focus"); setEclair(true) }} title="Open the full-screen study launcher" variant="ghost"><Smartphone /><span className="max-[360px]:sr-only">Launcher</span></Button>
          </div>}
        </PageHeader>

        {!embedded && <TabsContent className="mt-0" value="focus">
          {company}
          <FocusBlocks preferredSubjects={preferredSubjects} subjects={subjects} onSessionChange={onFocusSessionChange} preset={focusPreset} sessions={sessions} onControlSession={onControlSession} plannedActions={plannedActions} examActive={!!exam.activeSession} onTimedPaper={() => onModeChange("exam")} eclair={eclair} setEclair={setEclair} />
          {plannedActions && sessions ? <div className="mt-6 lg:mt-8"><DayTimeline actions={plannedActions} classTimetable={classTimetable} events={events} onStartFocus={onStartFocus} sessions={sessions} subjects={preferredSubjects} /></div> : null}
        </TabsContent>}
        <TabsContent className="mt-0" value="exam">
          <Suspense fallback={<Skeleton className="h-96 w-full" />}>
            <ExamTimerMode {...exam} />
          </Suspense>
        </TabsContent>
      </Tabs>
    </WorkspacePage>
  )
}
