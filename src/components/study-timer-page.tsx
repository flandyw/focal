import { toast } from "sonner"
import { changeLayout, useAppearance } from "../lib/appearance"
import { RoutineContext, useRoutine, type ViewOptions } from "../lib/routines"
import { sameStudySubject } from "../lib/studySubjects"
import { SavedView } from "./saved-view"
import { Suspense, lazy, useContext, useEffect, useMemo, useRef, useState } from "react"
import { buzz, useWakeLock } from "../lib/mobile"
import {
  Bell,
  CalendarPlus,
  Pencil,
  BellOff,
  Check,
  Coffee,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Settings2,
  SkipForward,
  Square,
  Clock3,
  History,
  FileText,
  Timer,
  TimerReset,
  ListChecks,
  Volume2,
  VolumeX,
  ChevronDown,
} from "lucide-react"

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "./ui/alert-dialog"
import { Button } from "./ui/button"
import { Card } from "./ui/card"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "./ui/sheet"
import { Field, FieldLabel } from "./ui/field"
import { Input } from "./ui/input"
import { NativeSelect } from "./ui/native-select"
import { Skeleton } from "./ui/skeleton"
import { Switch } from "./ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs"
import { WorkspacePage } from "./workspace-layout"
import { SubjectCombobox } from "./subject-combobox"
import { PageHeader } from "./page-header"
import { TimerReadout } from "./timer-readout"
import { playChime, useStudyTimer } from "../hooks/use-study-timer"
import { notificationPermission, notifyTimer, requestTimerNotifications, timerNotificationHelp } from "../lib/pwa"
import { canonicalNow, continuedBlocks, type useStudySessionSync } from "../lib/study-session-sync"
import { cn } from "../lib/utils"
import { StudySessionDialog } from "./study-session-dialog"
import type { StudySessionEdit, SubjectSwitch } from "../lib/sync/sessionContract"
import type { FocusSessionSink } from "../lib/focus-session"
import { continuableToday, sessionItem, sessionsOnDay } from "../lib/day-plan"
import { localDate } from "../lib/local-date"
import { isDeleted, isPaused, isRunning, isPlanned, studySessionPlan, studySessionSubjects, studySessionSwitches, studySessionActiveMilliseconds, withSubjectSwitch, type StudySessionAction, type CanonicalStudySession } from "../lib/sync/sessionContract"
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
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible"

export type StudyTimerMode = "focus" | "exam"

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
  const invalid = draft !== null && (!draft || !Number.isInteger(Number(draft)) || Number(draft) < min || Number(draft) > max)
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
        aria-invalid={invalid || undefined}
        value={draft ?? (Number.isFinite(value) ? value : min)}
      />
      {invalid ? <p className="text-xs text-destructive">Enter a whole number from {min} to {max}.</p> : null}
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

function FocusBlocks({ settingsOpen, setSettingsOpen, subjects, preferredSubjects, onSessionChange, preset, onPresetUsed, sessions, onControlSession, plannedActions, examActive = false }: {
  settingsOpen: boolean
  setSettingsOpen: (open: boolean) => void
  subjects: string[]
  preferredSubjects: string[]
  plannedActions?: Pick<ReturnType<typeof useStudySessionSync>, "plan" | "edit" | "remove" | "log" | "merge" | "undoContinue">
  examActive?: boolean
  onSessionChange?: FocusSessionSink
  /** Subject and intent handed over from a day plan, if any. */
  preset?: { subject?: string; intent: string; startNow?: boolean }
  onPresetUsed: () => void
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
  const saved = useRoutine("timer")
  const { rows } = useContext(RoutineContext)
  function subjectPreset(subject?: string) {
    if (!subject) return
    const item = rows.find((row) => row.bySubject && row.options.kind === "timer" && sameStudySubject(row.options.subject, subject))
    return item?.options.kind === "timer" ? item.options : undefined
  }
  const [subject, setSubject] = useState(() => loadFocusSession()?.subject ?? preset?.subject ?? loadOpenBlock()?.subject ?? saved?.subject ?? "")
  const [intent, setIntent] = useState(() => loadFocusSession()?.title ?? preset?.intent ?? loadOpenBlock()?.intent ?? "")

  const localSessionId = loadFocusSession()?.id
  const activeSession = useMemo(() => (sessions ?? [])
    .filter((session) => session.kind === "focus" && (isRunning(session) || isPaused(session)))
    .toSorted((left, right) => Number(isRunning(right)) - Number(isRunning(left)) || right.updated_at.localeCompare(left.updated_at))[0], [sessions])
  const sharedSession = activeSession?.id === localSessionId ? undefined : activeSession
  const local = useStudyTimer({ subject, intent, onSessionChange, enabled: !sharedSession })
  const { settings, blocks, blocksToday, focusSecondsToday, updateSettings } = local
  const [sharedBusy, setSharedBusy] = useState(false)
  const [confirmingDiscard, setConfirmingDiscard] = useState(false)
  const savePresetButton = useRef<HTMLButtonElement>(null)
  const sharedBusyRef = useRef(false)
  const [sharedFailure, setSharedFailure] = useState<{ key: string; message: string } | null>(null)
  const now = useTickingNow(activeSession && isRunning(activeSession) ? 1000 : 60_000)
  const planned = useMemo(() => (sessions ?? []).filter((session) => session.kind === "focus" && isPlanned(session))
    .map((session) => {
      const plan = studySessionPlan(session)
      const start = Date.parse(plan.blocks[0]?.start ?? "9999-01-01")
      const text = [session.title, ...studySessionSubjects(session).flatMap((id) => [id, subjectNameFor(id)]), plan.description, ...plan.topics].join(" ").toLowerCase()
      return { session, plan, start, text }
    }).sort((a, b) => a.start - b.start), [sessions])
  const today = localDate(now)
  const todayStart = new Date(now).setHours(0, 0, 0, 0)
  const todayEnd = new Date(now).setHours(24, 0, 0, 0)
  const query = planSearch.trim().toLowerCase()
  const cutoff = planFilter === "upcoming" || planFilter === "overdue" ? now.getTime() : 0
  const visiblePlans = useMemo(() => planned.filter(({ plan, text }) => {
    if (!text.includes(query)) return false
    if (planFilter === "overdue") return !!plan.blocks.length && Date.parse(plan.blocks.at(-1)!.end) < cutoff
    if (planFilter === "today") return plan.blocks.some((block) => Date.parse(block.start) < todayEnd && Date.parse(block.end) > todayStart)
    if (planFilter === "upcoming") return plan.blocks.some((block) => Date.parse(block.end) >= cutoff)
    return true
  }), [planned, query, planFilter, cutoff, todayEnd, todayStart])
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
    if (!state.running && state.mode === "work" && !subjectChosen) {
      toast("Choose a subject first, so this time lands in your record.")
      document.getElementById("timer-subject")?.focus()
      return
    }
    askForAlerts()
    actions.toggle()
  }
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== " " || event.repeat || sessionBusy || !(event.target instanceof HTMLElement)) return
      if (event.target.closest("input, textarea, select, button, a, [role='combobox'], [role='slider'], [contenteditable='true'], aside [role='tabpanel']")) return
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')) return
      event.preventDefault()
      toggleTimer()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  })
  useWakeLock(state.running && settings.keepScreenOn)
  if (notificationBlockedMode && notificationBlockedMode !== displayMode) setNotificationBlockedMode(null)
  // The browser tab is where you glance from another window, and a running countdown belongs there.
  const tabTitle = state.running ? displayMode : ""
  const readout = countdown ? (pastPlan ? `+${formatTimer(-remainingSeconds)}` : formatTimer(remainingSeconds)) : isFreeStudy ? formatTimer(state.overtimeSeconds) : state.studyOvertime ? `+${formatTimer(state.overtimeSeconds)}` : formatTimer(state.secondsLeft)
  const onBreak = !isFreeStudy && !state.studyOvertime && state.mode !== "work"
  const subjectChosen = !!sharedSession || subject.trim() !== ""
  const started = !!sharedSession || state.overtimeSeconds > 0 || state.secondsLeft < state.totalSeconds
  const statusLabel = state.running ? "Running" : started ? "Paused" : "Ready"
  const announcement = notificationBlockedMode === displayMode
    ? `Could not enable notifications. ${timerNotificationHelp()}`
    : `${displayMode}. ${statusLabel}.`
  const blockNumber = state.cycles % settings.longBreakEvery + 1

  const todaysBlocks = useMemo(() => blocks.filter((block) => block.endedAt >= todayStart).reverse(), [blocks, todayStart])

  // The timer mirrors each of its own work blocks into a shared sitting, so the sittings are
  // a superset of these blocks and the local list would double every minute. Signed in, the
  // shared record is the truth -- it also holds the study done in Focal or Folio. Signed out
  // there is no shared record at all, so the local blocks are the only one that exists.
  //
  // ponytail: a block logged while signed out and never replayed is not in the shared record,
  // so it drops off this list once the account signs in. Upgrade path: replay local blocks to
  // the server on sign-in rather than letting the two records overlap.
  const daySessions = useMemo(() => sessionsOnDay(sessions ?? [], today), [sessions, today])
  const todaysSittings = useMemo(() => {
    return daySessions.flatMap((session) => {
      const projected = sessionItem(session, today, now.getTime())
      if (!projected || projected.item.kind !== "session" || !(projected.item.done || projected.item.live)) return []
      return [projected.item]
    })
  }, [now, daySessions, today])
  const todaysRecord = todaysSittings.length > 0 ? todaysSittings : null
  // Finished study from today can be picked up again: the same session, its time kept.
  const recent = useMemo(() => (sessions ?? []).filter((session) =>
    session.completed_at && Date.parse(session.completed_at) >= todayStart - 2 * 3_600_000), [sessions, todayStart])
  const continuable = useMemo(() => {
    return new Map(recent.filter((session) => continuableToday(session, now.getTime())).map((session) => [session.id, session]))
  }, [now, recent])
  const lastFinished = [...continuable.values()].toSorted((a, b) => b.completed_at!.localeCompare(a.completed_at!))[0]
  const timerIdle = !sharedSession && (onBreak || (!state.running && !state.studyOvertime && state.overtimeSeconds === 0 && (isFreeStudy || state.secondsLeft === state.totalSeconds)))
  function applyTimer({ mode, workMinutes, breakMinutes, longBreakMinutes, longBreakEvery }: Extract<ViewOptions, { kind: "timer" }>) {
    updateSettings({ workMinutes, breakMinutes, longBreakMinutes, longBreakEvery })
    local.selectMode(mode)
  }
  const consumed = useRef<typeof preset | typeof saved>(undefined)
  useEffect(() => {
    const request = preset ?? saved
    if (!request || consumed.current === request) return
    consumed.current = request
    if (preset) onPresetUsed()
    const routine = preset ? subjectPreset(preset.subject) : saved
    if (!preset?.startNow && !routine) return
    if (blockedPlan || !timerIdle || state.running || onBreak) {
      toast(blockedPlan || "Finish the current timer before starting another.")
      return
    }
    if (routine) applyTimer(routine)
    else local.selectMode("free")
    if (preset?.startNow) local.toggle()
  })
  const offerContinue = timerIdle && !blockedPlan && onControlSession && lastFinished ? lastFinished : undefined
  const continueLabel = offerContinue
    ? `Continue ${offerContinue.title || studySessionSubjects(offerContinue).map(subjectNameFor).join(" · ") || "focus block"} · ${formatFocusTime(offerContinue.accumulated_active_ms / 1000)}`
    : ""
  const completedCount = todaysRecord?.filter((item) => !item.live).length ?? blocksToday
  const recordSeconds = todaysRecord
    ? todaysRecord.reduce((total, item) => total + item.minutes, 0) * 60
    : focusSecondsToday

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
    if (timerIdle && !onBreak) local.selectMode("work")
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
  const countingUp = isFreeStudy && !countdown
  const overtime = pastPlan || state.studyOvertime
  const activeMode = isFreeStudy ? "free" : "work"
  const blockLabel = state.mode === "work" ? `Focus · ${blockNumber} of ${settings.longBreakEvery}` : displayMode
  const nextBreak = blockNumber === settings.longBreakEvery ? settings.longBreakMinutes : settings.breakMinutes

  function changeSubject(value: string) {
    if (!sharedSession) {
      setSubject(value)
      const routine = subjectPreset(value)
      if (routine && timerIdle && !onBreak && !localSessionId) applyTimer(routine)
      return
    }
    if (!value.trim() || sameStudySubject(value, sharedSession.subject_id ?? "")) return
    void editShared((session) => {
      const switches = studySessionSwitches(session)
      if (!switches.length && session.subject_id && session.started_at) {
        switches.push({ at: session.started_at, subjectId: session.subject_id })
      }
      return {
        subject_id: value,
        metadata: { ...session.metadata, subjectSwitches: withSubjectSwitch(switches, canonicalNow().toISOString(), value) },
      }
    })
  }

  return (
    <>
      <div className="@container/study">
        <div className="grid min-w-0 grid-cols-1 items-start gap-5 @min-[60rem]/study:grid-cols-[minmax(0,1fr)_clamp(19rem,28cqw,24rem)]">
          <Card className="@container/timer min-w-0 gap-0 overflow-clip py-0">
            <div className="grid grid-cols-1 items-center gap-3 p-4 @min-[38rem]/timer:gap-y-5 @min-[38rem]/timer:grid-cols-[1fr_minmax(17rem,1.05fr)] @min-[38rem]/timer:gap-x-7 @min-[38rem]/timer:p-6 @min-[48rem]/timer:gap-x-10 @min-[48rem]/timer:p-8">
              <div className="flex min-w-0 items-center justify-between gap-2 self-end @min-[38rem]/timer:col-start-2">
                {sharedSession ? (
                  <h2 className="focal-section-title">{countdown ? "Planned study" : "Study session"}</h2>
                ) : (
                  <div className="inline-flex min-w-0 gap-1 rounded-lg bg-muted p-1" role="group" aria-label="Study mode">
                    {(["work", "free"] as const).map((mode) => (
                      <Button
                        key={mode}
                        variant="ghost"
                        size="sm"
                        className="px-2 @max-[18rem]/timer:px-1 @max-[18rem]/timer:text-xs text-muted-foreground aria-pressed:bg-card aria-pressed:text-primary aria-pressed:shadow-xs aria-pressed:ring-1 aria-pressed:ring-border disabled:aria-pressed:opacity-100 @min-[20rem]/timer:px-3"
                        aria-pressed={activeMode === mode}
                        disabled={sessionBusy || state.running || started}
                        onClick={() => actions.selectMode(mode)}
                      >
                        {mode === "work" ? <Timer className="hidden @min-[22rem]/timer:block" /> : <TimerReset className="hidden @min-[22rem]/timer:block" />}
                        {MODE_LABEL[mode]}
                      </Button>
                    ))}
                  </div>
                )}
                <Button aria-label="Timer settings" title="Timer settings" size="icon" variant="outline" onClick={() => setSettingsOpen(true)}>
                  <Settings2 />
                </Button>
              </div>

              {!started && !state.running && <div className="flex flex-wrap items-baseline justify-center gap-x-2 @min-[38rem]/timer:hidden">
                <span role="timer" className="text-2xl font-semibold tabular-nums">{readout}</span>
                <span className="text-xs text-muted-foreground">{blockLabel}</span>
              </div>}
              <div className={`min-w-0 ${!started && !state.running ? "@max-[38rem]/timer:hidden" : ""} @min-[38rem]/timer:col-start-1 @min-[38rem]/timer:row-span-2 @min-[38rem]/timer:row-start-1`}>
                <TimerReadout
                  label={blockLabel}
                  display={readout}
                  status={statusLabel}
                  elapsed={pastPlan ? -remainingSeconds : countingUp || state.studyOvertime ? state.overtimeSeconds : undefined}
                  progress={progress}
                  overtime={overtime}
                  announcement={announcement}
                />
              </div>

              <div className="grid min-w-0 grid-cols-1 gap-3 self-start @min-[38rem]/timer:gap-4">
                {sharedSession && !plannedActions ? (
                  <p>{studySessionSubjects(sharedSession).map(subjectNameFor).join(" · ") || "Study"} {sharedSession.title}</p>
                ) : (
                  <>
                    <Field>
                      <FieldLabel htmlFor="timer-subject">Subject{!sharedSession && <span className="font-normal text-muted-foreground">{isFreeStudy ? "(optional)" : "(required)"}</span>}</FieldLabel>
                      <SubjectCombobox
                        id="timer-subject"
                        allowCustom
                        required={!isFreeStudy}
                        subjects={subjects}
                        preferredSubjects={preferredSubjects}
                        placeholder={isFreeStudy ? "Unassigned" : "Choose or type"}
                        value={sharedSession ? subjectNameFor(sharedSession.subject_id ?? undefined) : subject}
                        onValueChange={changeSubject}
                      />
                    </Field>
                    <Field className="@max-[38rem]/timer:order-last">
                      <FieldLabel htmlFor="timer-intent">
                        {sharedSession ? "Title" : <>Task <span className="font-normal text-muted-foreground">(optional)</span></>}
                      </FieldLabel>
                      {sharedSession ? (
                        <Input
                          id="timer-intent"
                          key={`${sharedSession.id}:${sharedSession.title}`}
                          defaultValue={sharedSession.title}
                          maxLength={120}
                          onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur() }}
                          onBlur={(event) => {
                            const title = event.target.value.trim()
                            if (title && title !== sharedSession.title) void editShared(() => ({ title }))
                          }}
                        />
                      ) : (
                        <Input id="timer-intent" maxLength={120} onChange={(event) => setIntent(event.target.value)}
                          placeholder="What are you working on?" value={intent} />
                      )}
                    </Field>
                  </>
                )}

                {!isFreeStudy && !state.studyOvertime && (
                  <div className="order-last flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground @min-[38rem]/timer:order-none">
                    <span className="flex items-center gap-1.5">
                      {onBreak ? <Timer className="size-4" /> : <Coffee className="size-4" />}
                      {onBreak ? `${settings.workMinutes} min focus next` : `${nextBreak} min break next`}
                    </span>
                    <div className="flex gap-1">
                      {[5, 10].map((minutes) => (
                        <Button key={minutes} aria-label={`Add ${minutes} minutes`} size="sm" variant="outline" className="gap-1 px-2 text-foreground"
                          disabled={state.totalSeconds >= MAX_DURATION_MINUTES * 60} onClick={() => actions.addTime(minutes)}>
                          <Plus />{minutes} min
                        </Button>
                      ))}
                    </div>
                  </div>
                )}

                {countdown && <p className="text-sm text-muted-foreground">
                  {Math.round(state.overtimeSeconds / 60)} of {Math.round(planSeconds / 60)} planned minutes worked
                </p>}
                {isFreeStudy && started && !sharedSession && !subject && <p className="text-sm text-muted-foreground">Unassigned · Choose a subject above before finishing to tag this session.</p>}
                {state.studyOvertime && <p className="text-sm text-muted-foreground">This break counts as study time.</p>}
                <div className="flex flex-wrap items-center gap-2 @max-[38rem]/timer:sticky @max-[38rem]/timer:bottom-[calc(max(var(--mobile-tabbar),var(--keyboard-inset))+0.5rem)] @max-[38rem]/timer:z-10 @max-[38rem]/timer:rounded-lg @max-[38rem]/timer:bg-card @max-[38rem]/timer:py-1">
                  <Button className="min-w-0 flex-1 px-2" disabled={sessionBusy} aria-keyshortcuts="Space" onClick={toggleTimer} size="lg">
                    {state.running ? <><Pause />Pause</> : <><Play />{started ? "Resume" : "Start"}</>}
                    {!started && !state.running && <kbd aria-hidden className="ml-1 hidden rounded-[4px] border border-current/30 px-1.5 text-[0.6875rem] font-medium md:pointer-fine:inline">Space</kbd>}
                  </Button>
                  {finishLabel && started && (
                    <Button disabled={!canFinish} onClick={actions.finishStudy} size="lg" variant="outline" className="px-2">
                      <Square className="hidden @min-[20rem]/timer:block" />{finishLabel}
                    </Button>
                  )}
                  {onBreak && <Button onClick={actions.skipBreak} size="lg" className="px-2" variant="outline"><SkipForward className="hidden @min-[20rem]/timer:block" />Skip break</Button>}
                  <Button disabled={sessionBusy} onClick={requestReset} size="icon" variant="outline"
                    aria-label={sharedSession ? "Discard session" : "Reset timer"} title={sharedSession ? "Discard session" : "Reset timer"}>
                    <RotateCcw />
                  </Button>
                </div>
                {onBreak && <Button disabled={!subjectChosen} onClick={actions.startOvertime} variant="secondary"><Coffee />Keep studying</Button>}
                {state.studyOvertime && <Button onClick={actions.returnToBreak} variant="secondary"><Coffee />Back to break</Button>}
                {offerContinue && (
                  <Button className="min-w-0" disabled={!!planBusy} onClick={() => void startPlan(offerContinue, "resume")} variant="ghost">
                    <Play /><span className="truncate">{planBusy === offerContinue.id ? "Continuing…" : continueLabel}</span>
                  </Button>
                )}
                {(sharedSession && plannedActions || state.running) && !onBreak && (
                  <p className="text-xs text-muted-foreground">Switch subjects here to track time for each one.</p>
                )}
                {sharedError && <p role="alert" className="text-destructive">{sharedError}</p>}
                {continueError && <p role="alert" className="text-destructive">{continueError}</p>}
              </div>
            </div>
          </Card>

          <aside className="grid min-w-0 grid-cols-1 gap-4 rounded-lg border bg-card p-4 sm:p-5 @min-[38rem]/study:@max-[60rem]/study:grid-cols-[2fr_3fr] @min-[60rem]/study:min-h-80 @min-[60rem]/study:grid-rows-[auto_1fr] @min-[60rem]/study:self-stretch @min-[60rem]/study:[contain:size]">
            <section aria-labelledby="today-title">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 id="today-title" className="focal-section-title">Today</h2>
                {plannedActions && <Button onClick={newPlan} size="sm" variant="outline"><CalendarPlus />Plan study</Button>}
              </div>
              <dl className="grid grid-cols-2 gap-4">
                <div>
                  <dt className="flex items-center gap-1.5 text-xs text-muted-foreground"><Clock3 className="size-4" />Focus time</dt>
                  <dd className="focal-stat-value mt-1.5">{formatFocusTime(recordSeconds)}</dd>
                </div>
                <div>
                  <dt className="flex items-center gap-1.5 text-xs text-muted-foreground"><ListChecks className="size-4 shrink-0" />{isFreeStudy ? "Completed sessions" : "Completed blocks"}</dt>
                  <dd className="focal-stat-value mt-1.5">{completedCount}
                    {!isFreeStudy && settings.dailyGoal > 0 && <span className="text-base font-normal text-muted-foreground"> / {settings.dailyGoal}</span>}
                  </dd>
                </div>
              </dl>
              {!isFreeStudy && settings.dailyGoal > 0 && (
                <div className="mt-4 flex gap-1" role="progressbar" aria-label="Daily goal" aria-valuemax={settings.dailyGoal} aria-valuenow={Math.min(settings.dailyGoal, completedCount)}>
                  {Array.from({ length: settings.dailyGoal }, (_, i) => (
                    <span key={i} className={cn("h-1.5 flex-1 rounded-full", i < completedCount ? "bg-primary" : "bg-primary/15")} />
                  ))}
                </div>
              )}
            </section>
            <Tabs defaultValue="log" className="min-h-0 min-w-0 gap-0">
              <TabsList aria-label="Study sessions" variant="line" className="w-full shrink-0 gap-1">
                <TabsTrigger className="flex-1 px-2" value="log">Session log</TabsTrigger>
                <TabsTrigger className="flex-1 px-2" value="plans">Planned{planned.length > 0 && ` · ${planned.length}`}</TabsTrigger>
              </TabsList>
              <TabsContent value="log" className="min-h-0 max-h-64 divide-y overflow-y-auto [overflow-wrap:anywhere] @min-[60rem]/study:max-h-none">
                {todaysRecord ? todaysRecord.map((item) => {
                  const session = continuable.get(item.id)
                  return (
                    <div key={item.id} className="flex items-center gap-2 py-3 last:pb-1">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">{item.title || "Focus block"}</p>
                        <p className="text-xs text-muted-foreground">{[item.detail, formatFocusTime(item.minutes * 60)].filter(Boolean).join(" · ")}</p>
                      </div>
                      {item.live ? (
                        <span className="text-xs font-medium text-primary">{item.paused ? "Paused" : "Running"}</span>
                      ) : session && onControlSession ? (
                        <Button aria-label={`Continue ${item.title || "focus block"}`} disabled={!!blockedPlan || !!planBusy}
                          onClick={() => void startPlan(session, "resume")} size="sm" variant="outline">
                          <Play />Continue
                        </Button>
                      ) : <Check aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
                    </div>
                  )
                }) : todaysBlocks.length ? todaysBlocks.map((block) => (
                  <div className="py-3 last:pb-0" key={block.id}>
                    <p className="font-medium">{studyTimerTitle(block.subject, block.intent, block.source === "free-study" ? "free" : "work")}</p>
                    <p className="text-xs text-muted-foreground">
                      {[block.subject, block.source === "free-study" ? "Free study" : `Block ${block.cycleNumber}`, blockSummary(block)].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                )) : (
                  <div className="flex h-full min-h-24 flex-col items-center justify-center gap-2 pt-3 text-center text-muted-foreground">
                    <History aria-hidden className="size-6 stroke-[1.5]" />
                    <p>No sessions logged today.</p>
                  </div>
                )}
              </TabsContent>
              <TabsContent value="plans" className="min-h-0 max-h-72 space-y-3 overflow-y-auto px-1 pt-3 pb-1 @min-[60rem]/study:max-h-none">
                {(planned.length > 3 || planFilter !== "all" || planSearch !== "") && (
                  <div className="flex items-center gap-2">
                    <Input type="search" data-size="sm" aria-label="Search planned study" placeholder="Search plans"
                      value={planSearch} onChange={(event) => { setPlanSearch(event.target.value); setPlanLimit(10) }} />
                    <NativeSelect className="shrink-0" size="sm" aria-label="Filter plans" value={planFilter}
                      onChange={(event) => { setPlanFilter(event.target.value); setPlanLimit(10) }}>
                      <option value="all">All</option>
                      <option value="today">Today</option>
                      <option value="overdue">Overdue</option>
                      <option value="upcoming">Upcoming</option>
                    </NativeSelect>
                  </div>
                )}
                {blockedPlan && planned.length > 0 && <p className="text-muted-foreground">{blockedPlan}</p>}
                {planError && <p role="alert" className="text-destructive">{planError}</p>}
                {visiblePlans.length ? (
                  <div className="divide-y [overflow-wrap:anywhere]">
                    {visiblePlans.slice(0, planLimit).map(({ session, plan }) => {
                      return (
                        <article key={session.id} className="grid gap-2 py-3 first:pt-0 last:pb-1">
                          <div>
                            <h3 className="font-medium">{session.title || "Study"}</h3>
                            <p className="text-xs text-muted-foreground">
                              {studySessionSubjects(session).map(subjectNameFor).join(" · ") || "No subject"} · {Math.round(plan.milliseconds / 60_000)} min
                            </p>
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {plan.blocks.slice(0, 3).map((block) => <p key={block.start}>{blockRange.formatRange(new Date(block.start), new Date(block.end))}</p>)}
                            {plan.blocks.length > 3 && <p>{plan.blocks.length} scheduled blocks</p>}
                          </div>
                          {plan.description && <p className="line-clamp-3 whitespace-pre-wrap">{plan.description}</p>}
                          {plan.topics.length > 0 && <p className="text-xs text-muted-foreground">Topics: {plan.topics.join(" · ")}</p>}
                          <div className="flex gap-2">
                            <Button disabled={!!blockedPlan || !!planBusy || !onControlSession} onClick={() => void startPlan(session)} size="sm" variant="secondary">
                              <Play />{planBusy === session.id ? "Starting…" : "Start session"}
                            </Button>
                            {plannedActions && (
                              <Button aria-label={`Edit ${session.title || "this plan"}`} onClick={() => { setCreatingPlan(false); setEditingPlan(session) }}
                                size="icon-sm" variant="outline"><Pencil /></Button>
                            )}
                          </div>
                        </article>
                      )
                    })}
                    {visiblePlans.length > planLimit && <Button onClick={() => setPlanLimit((limit) => limit + 10)} variant="outline">Show more plans</Button>}
                  </div>
                ) : <p className="text-muted-foreground">{planned.length ? "No plans match these filters." : "No upcoming study sessions."}</p>}
              </TabsContent>
            </Tabs>
          </aside>
          {AI_ENABLED && !isFreeStudy && (
            <Collapsible className="col-span-full rounded-lg border bg-card"><CollapsibleTrigger className="group/trigger flex w-full items-center justify-between gap-2 text-left px-4 py-3 text-sm font-semibold"><span className="min-w-0">Draft with ChatGPT</span><ChevronDown className="size-4 shrink-0 transition-transform group-data-[panel-open]/trigger:rotate-180" /></CollapsibleTrigger><CollapsibleContent keepMounted>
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
            </CollapsibleContent></Collapsible>
          )}
        </div>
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

      {editingPlan && plannedActions ? <StudySessionDialog key={editingPlan.id}
        session={(sessions ?? []).find((session) => session.id === editingPlan.id) ?? editingPlan}
        subjects={preferredSubjects} allowConvert={false} creating={creatingPlan} onCreate={copyPlan}
        onClose={() => setEditingPlan(null)} onEdit={plannedActions.edit} onRemove={plannedActions.remove}
        onDuplicate={copyPlan} onConvert={async () => { throw new Error("Convert study to events from the calendar.") }} /> : null}

      <Sheet open={settingsOpen} onOpenChange={setSettingsOpen}>
        <SheetContent className="gap-0">
          <SheetHeader>
            <SheetTitle>Timer settings</SheetTitle>
            <SheetDescription>Choose a preset or set your own focus and break lengths.</SheetDescription>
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
      <div className="grid gap-5 p-6 max-sm:p-4">
        <div className="grid gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-medium">Presets</h3>
            <SavedView options={{ kind: "timer", subject, mode: activeMode, workMinutes, breakMinutes, longBreakMinutes, longBreakEvery: settings.longBreakEvery }}
              summary={`${MODE_LABEL[activeMode]} · ${workMinutes} min focus · ${breakMinutes} min break · ${longBreakMinutes} min long break every ${settings.longBreakEvery} blocks. Alerts, automatic starts and your daily goal stay as set on this device.`} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            {presets.map((preset) => {
              const active = preset.workMinutes === workMinutes &&
                preset.breakMinutes === breakMinutes &&
                preset.longBreakMinutes === longBreakMinutes
              return (
                <Button
                  aria-pressed={active}
                  className="h-auto flex-col items-start gap-1 px-3 py-2 aria-pressed:border-primary"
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
          {customPreset && <div className="flex flex-wrap gap-2">
            <Button ref={savePresetButton} size="sm" variant="ghost" onClick={() => updateSettings({ customPreset: { workMinutes, breakMinutes, longBreakMinutes } })}>
              Update My preset
            </Button>
            {customPreset ? <Button size="sm" variant="ghost" aria-label="Remove My preset" onClick={() => {
              savePresetButton.current?.focus()
              updateSettings({ customPreset: undefined })
            }}>Remove</Button> : null}
          </div>}
        </div>
        <div className="grid gap-3 border-t pt-4">
          <h3 className="text-sm font-medium">Durations</h3>
          <div className="grid grid-cols-2 items-end gap-3">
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
              label="Blocks per set"
              max={MAX_LONG_BREAK_INTERVAL}
              min={MIN_LONG_BREAK_INTERVAL}
              onChange={(value) => updateSettings({ longBreakEvery: value })}
              value={settings.longBreakEvery}
            />
            <NumberField
              id="timer-goal"
              label="Daily goal (blocks)"
              max={MAX_DAILY_GOAL}
              min={0}
              onChange={(value) => updateSettings({ dailyGoal: value })}
              value={settings.dailyGoal}
            />
          </div>
          <p className="text-xs text-muted-foreground">Set the goal to 0 to turn it off. Duration changes apply to your next block or break.</p>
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
      timerVisible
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
  settingsOpen, setSettingsOpen,
  subjects,
  preferredSubjects,
  mode,
  focusPreset,
  onPresetUsed,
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
  settingsOpen: boolean
  setSettingsOpen: (open: boolean) => void
  subjects: string[]
  /** The student's own subjects, floated to the top of the picker. */
  preferredSubjects: string[]
  mode: StudyTimerMode
  plannedActions?: Pick<ReturnType<typeof useStudySessionSync>, "plan" | "edit" | "remove" | "log" | "merge" | "undoContinue">
  focusPreset?: { subject?: string; intent: string; startNow?: boolean }
  onPresetUsed: () => void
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
  const { showTimeline } = useAppearance()
  const [timelineOpened, setTimelineOpened] = useState(false)
  // An empty timeline is only tools with nothing to use them on, so it waits for a session or class unless opened.
  const timelineOpen = showTimeline && (timelineOpened || !!classTimetable || !!sessions?.some((session) => !isDeleted(session)))
  return (
    <WorkspacePage>
      <Tabs className="gap-5 lg:gap-6" onValueChange={(value) => onModeChange(value as StudyTimerMode)} value={embedded ? "exam" : mode}>
        <PageHeader title={embedded ? "Timed paper" : "Study timer"}>
          {!embedded && <TabsList data-tour="timer" className="max-sm:grid max-sm:grid-cols-2">
            <TabsTrigger value="focus"><Timer />Study</TabsTrigger>
            <TabsTrigger value="exam"><FileText />Timed paper</TabsTrigger>
          </TabsList>}
        </PageHeader>

        {!embedded && <TabsContent className="mt-0" value="focus">
          {company}
          <FocusBlocks settingsOpen={settingsOpen} setSettingsOpen={setSettingsOpen} preferredSubjects={preferredSubjects} subjects={subjects} onSessionChange={onFocusSessionChange} preset={focusPreset} onPresetUsed={onPresetUsed} sessions={sessions} onControlSession={onControlSession} plannedActions={plannedActions} examActive={!!exam.activeSession} />
          {plannedActions && sessions && <Collapsible className="mt-5" open={timelineOpen} onOpenChange={(open) => { setTimelineOpened(open); if (open !== showTimeline) changeLayout({ showTimeline: open }, open ? "Timeline shown" : "Timeline collapsed") }}>
            <CollapsibleTrigger render={<Button variant="ghost" size="sm" />}><ChevronDown className={timelineOpen ? "" : "-rotate-90"} />Study timeline</CollapsibleTrigger>
            <CollapsibleContent><DayTimeline actions={plannedActions} classTimetable={classTimetable} events={events} onStartFocus={onStartFocus} sessions={sessions} subjects={preferredSubjects} /></CollapsibleContent>
          </Collapsible>}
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
