import { TodayPage } from "./components/today-page"
import { setSubjects, saveSubjectResults, setSubjectStudyScore, type SubjectResult, currentSubjectWork, isCurrentSubject } from "./lib/subject-completion"
import { isDeleted, isPaused, isRunning, studySessionSubjects } from "./lib/sync/sessionContract"
import { buildPlanCalendar, buildTaskBoard, continuableToday } from "./lib/day-plan"
import { PlanPreview } from "./components/plan-preview"
import { proposeRevision, type PlanEntry, type PlanProposal } from "./lib/adaptive-plan"
import { MotionConfig, motion } from "framer-motion"
import { pageVariants } from "./lib/progress-motion"
import { lazy, startTransition, Suspense, useCallback, useEffect, useMemo, useReducer, useRef, useState, type SetStateAction } from "react"
import { AlertCircle, ChevronDown, Search, UsersRound } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription, AlertTitle } from "./components/ui/alert"
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "./components/ui/alert-dialog"
import { Button } from "./components/ui/button"
import { CircleAccretionDiskLoader } from "./components/ui/circle-accretion-disk-loader"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./components/ui/dialog"
import { DiscardChangesDialog } from "./components/discard-changes-dialog"
import type { CalendarEvent, SchoolHoliday, TimetableConfig } from "./lib/types"
import { defaultClassTimetable } from "./lib/class-timetable"
import { sameValue } from "./lib/app-rows"
import { sameStudySubject, studySubjectId, studySubjectOptions, subjectColor } from "./lib/studySubjects"
import { isPreferredSubject } from "./lib/subjects"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "./components/ui/dropdown-menu"
import {
  SidebarInset,
  SidebarProvider,
} from "./components/ui/sidebar"
import { Toaster } from "./components/ui/sonner"
import {
  EMPTY_APP_DATA,
  countDueMistakes,
  mistakeReviewDayStart,
  normalizeMistakeReviewPreferences,
  type MistakeReviewPreferences,
  type ReviewRating,
  type PracticeContext,
  removeAttempt,
  type AppData,
  type ExamAttempt,
  type Mistake,
  type SavedAtarEstimate,
} from "./lib/exam-data"
import { downloadAppData, loadAppData, parseAppDataFile, saveAppData } from "./lib/storage"
import { loadAISettings } from "./lib/ai-settings"
import { workspaceKey } from "./lib/workspace"
import { useSupabaseSync } from "./lib/sync"
import { canonicalNow, saveTimerSessionChange, useStudySessionSync } from "./lib/study-session-sync"
import { loadFocusSession } from "./lib/study-timer"
import { getExamClock } from "./lib/exam-timer"
import { suggestTimetableForAttempt, formatExamLabel } from "./lib/timetable"
import type { ExamTimerPreset } from "./components/exam-timer-mode"
import type { StudyTimerMode } from "./components/study-timer-page"
import type { ExamDifficultySettings } from "./lib/exam-difficulty"
import type { SacRecord } from "./lib/sac"
import type { FocusTimerSession } from "./lib/ongoing-timers"
import * as ops from "./lib/app-operations"
import { routePath } from "./lib/routes"
import { useAppRoute, useRouteUrl } from "./app/use-app-route"
import { Nudges, OfflineChip } from "./components/shell-notices"
import { AIOverviewContext, type OverviewAction } from "./lib/ai-overview-state"
import { loadSidebarOpen, type AppView } from "./lib/app-view"
import { subjectWorkspace, updateSubjectLearning } from "./lib/subject-workspace"
import { FocalMark } from "./components/focal-mark"
import { AppSidebar, MobileTabBar } from "./components/app-navigation"
import { loadRoutines, RoutineContext, routineRoute, saveRoutines, type Routine } from "./lib/routines"
import type { CommandId, QuickDialog } from "./lib/settings-sections"
import { ALL_NAVIGATION } from "./lib/navigation"
import { clearDeliveredNotifications, clearPushForOtherAccount, notifyTimer, resyncPush, scheduleTimerAlerts, watchDesktopNotifications, type TimerAlert } from "./lib/pwa"
import { setAppBadge, useWakeLock } from "./lib/mobile"
import { loadNotificationPreferences } from "./lib/notification-preferences"
import { useReferenceData } from "./hooks/use-reference-data"
import { useTickingNow } from "./hooks/use-ticking-now"
import { count } from "./lib/utils"
import { materialiseTask, type CurriculumArea, type LearningWorkspaceUpdate, type StudyGoal } from "./lib/learning-workspace"
import { localDate } from "./lib/local-date"
import { capture } from "./lib/posthog"
import { PageHeaderControl } from "./lib/page-header-control"
import { AI_ENABLED, downloadExamFile, IS_PREVIEW } from "./lib/host"
import { macDesktop, useDesktopWidgets } from "./lib/widgets"
import { applyItemLinks, collectLinkRecords, demoteGreens, restoreItems, withStoplightProgress, type ItemLink } from "./lib/stoplight"
import { applyMistakeAutofills, applyMistakeEdits, applyMistakeFieldMergePlan, type MistakeAutofill, type MistakeEdit, type MistakeFieldMergePlan } from "./lib/mistake-autofill"
import type { VcaaExplorerPreset } from "./components/vcaa-explorer"
import type { OnboardingFinish } from "./components/onboarding-dialog"
import type { ExamPaperDraft } from "./components/exam-sheet"
import { useRecovery } from "./hooks/use-recovery"
import { deletedIds, deletedSince, recoverySessionCandidates, replacementData, restoreMissing, saveRecovery, validateRecovery, type RecoveryEntry } from "./lib/recovery"
import { unloggedMistakes } from "./lib/marking"
import type { TaskDraft } from "./lib/learning-workspace"

const RecoveryPanel = lazy(() => import("./components/recovery-panel").then((module) => ({ default: module.RecoveryPanel })))
const MarkingMistakesDialog = lazy(() => import("./components/marking-mistakes-dialog").then((module) => ({ default: module.MarkingMistakesDialog })))

const PastStudyForm = lazy(() => import("./components/planning/PastStudyForm").then((module) => ({ default: module.PastStudyForm })))
const ProgressPage = lazy(() => import("./components/progress-page").then((module) => ({ default: module.ProgressPage })))
const PAGE_LOADING = <div role="status" aria-label="Loading" className="page-loading grid min-h-[50dvh] place-items-center text-muted-foreground"><CircleAccretionDiskLoader dotSize={6} gap={5} /></div>

const ExamPicker = lazy(() => import("./components/exam-picker").then((module) => ({ default: module.ExamPicker })))

const ExamSheet = lazy(() =>
  import("./components/exam-sheet").then((module) => ({ default: module.ExamSheet })),
)
const MistakeSheet = lazy(() =>
  import("./components/mistake-sheet").then((module) => ({ default: module.MistakeSheet })),
)
const ExamsPage = lazy(() =>
  import("./components/exams-page").then((module) => ({ default: module.ExamsPage })),
)
const VcaaExplorer = lazy(() =>
  import("./components/vcaa-explorer").then((module) => ({ default: module.VcaaExplorer })),
)
const SettingsPage = lazy(() =>
  import("./components/settings-page").then((module) => ({ default: module.SettingsPage })),
)
const AtarEstimator = lazy(() =>
  import("./components/atar-estimator").then((module) => ({ default: module.AtarEstimator })),
)
const StudyScorePredictor = lazy(() =>
  import("./components/study-score-predictor").then((module) => ({ default: module.StudyScorePredictor })),
)
const ExamLibrary = lazy(() =>
  import("./components/exam-library").then((module) => ({ default: module.ExamLibrary })),
)
const MistakesPage = lazy(() =>
  import("./components/mistakes-page").then((module) => ({ default: module.MistakesPage })),
)
const SacPage = lazy(() =>
  import("./components/sac-page").then((module) => ({ default: module.SacPage })),
)
const SacSheet = lazy(() => import("./components/sac-sheet").then((module) => ({ default: module.SacSheet })))
const StudyTimerPage = lazy(() =>
  import("./components/study-timer-page").then((module) => ({ default: module.StudyTimerPage })),
)
const StoplightPage = lazy(() =>
  import("./components/stoplight-page").then((module) => ({ default: module.StoplightPage })),
)
const FriendStudySessions = lazy(() =>
  import("./components/friend-study-sessions").then((module) => ({ default: module.FriendStudySessions })),
)
const FriendsPage = lazy(() =>
  import("./components/friends-page").then((module) => ({ default: module.FriendsPage })),
)
const GoalsPage = lazy(() =>
  import("./components/goals-page").then((module) => ({ default: module.GoalsPage })),
)
const ClassTimetablePage = lazy(() =>
  import("./components/class-timetable-page").then((module) => ({ default: module.ClassTimetablePage })),
)
const OnboardingDialog = lazy(() =>
  import("./components/onboarding-dialog").then((module) => ({ default: module.OnboardingDialog })),
)
const AppTour = lazy(() =>
  import("./components/app-tour").then((module) => ({ default: module.AppTour })),
)
const ONBOARDED_KEY = "examtrack:onboarded:v1"
type Sheet = { kind: "exam"; paper?: ExamPaperDraft } | { kind: "mistake"; attemptId: string | null } | { kind: "marking"; attemptId: string } | { kind: "sac"; record: SacRecord } | null
const skillFilterSearch = (filter = "all") => filter === "all" ? "" : `?${new URLSearchParams({ filter })}`
const SubjectOverview = lazy(() => import("./components/subject-overview").then((module) => ({ default: module.SubjectOverview })))
const CalendarPage = lazy(() =>
  import("./components/calendar-page").then((module) => ({ default: module.CalendarPage })),
)

export default function App({ embedded = false }: { embedded?: boolean } = {}) {
  const [routines, setRoutines] = useState(loadRoutines)
  const [pageVersion, setPageVersion] = useState(0)
  const [launch] = useState(() => {
    if (embedded || IS_PREVIEW || !["/", "/app", "/app/"].includes(location.pathname) || location.search || location.hash) return
    const startup = routines.find((item) => item.launch)
    return startup && routineRoute(startup)
  })
  function findRoutine(search: string, page?: AppView) {
    const id = new URLSearchParams(search).get("routine")
    return routines.find((item) => item.id === id && routineRoute(item).view === page)
  }
  const { view, navView, recordId, routeSearch, setRouteSearch, setView, closeRecord, consumeBack, initialRoute } = useAppRoute(embedded, (route, search) => {
    const params = new URLSearchParams(search)
    const saved = findRoutine(search, route?.view)?.options
    if (saved && saved.kind !== "mistakes" && saved.kind !== "timer" && saved.kind !== "paper") setChosenSubject(saved.subject)
    else if (route?.subject) setChosenSubject(route.subject)
    if (saved?.kind === "exams") setComparisonYear(saved.comparisonYear)
    setTimerMode(params.get("timer") === "exam" ? "exam" : "focus")
    setMistakesSubject(saved?.kind === "mistakes" ? saved.subject : params.get("subject") ?? "all")
    setSheet(null)
    setQuickDialog(null)
  }, launch)
  const routine = findRoutine(routeSearch, view)
  const savedView = routine?.options
  // Every app-data change, local or synced, picks up stoplight evidence before it renders or syncs.
  const [data, setData] = useReducer((current: AppData, update: SetStateAction<AppData>) => {
    const next = typeof update === "function" ? update(current) : update
    return next.mistakes === current.mistakes && next.learning === current.learning ? next : withStoplightProgress(next)
  }, undefined, () => withStoplightProgress(typeof localStorage === "undefined" ? EMPTY_APP_DATA : loadAppData()))
  const [chosenSubject, setChosenSubject] = useState<string | null>(() => {
    if (savedView && savedView.kind !== "mistakes" && savedView.kind !== "timer" && savedView.kind !== "paper") return savedView.subject
    if (initialRoute?.subject) return initialRoute.subject
    try { return localStorage.getItem(workspaceKey("examtrack:subject:v1")) } catch { return null }
  })
  const [timerPreset, setTimerPreset] = useState<ExamTimerPreset | null>(null)
  // A timed paper is a mode of the study timer, so the mode is app state: the
  // library, the VCAA explorer, and ?timer=exam all land in the same place.
  const [timerMode, setTimerMode] = useState<StudyTimerMode>(() =>
    new URLSearchParams(routeSearch).get("timer") === "exam"
      ? "exam"
      : "focus")
  const [comparisonYear, setComparisonYear] = useState(savedView?.kind === "exams" ? savedView.comparisonYear : 2025)
  // A SAC alert opens the running timer, whether it launches Focal or lands in an open app.
  const [sacTimerRequest, setSacTimerRequest] = useState(() => typeof location !== "undefined" && new URLSearchParams(location.search).get("timer") === "sac" ? 1 : 0)
  // At most one sheet is open. Editing an existing record is routed (recordId), so only new records live here.
  const [sheet, setSheet] = useState<Sheet>(null)
  const closeSheet = (kind: NonNullable<Sheet>["kind"]) => setSheet((current) => current?.kind === kind ? null : current)
  const editingAttempt = view === "exams" && recordId ? data.attempts.find((attempt) => attempt.id === recordId) ?? null : null
  const editingMistake = view === "mistakes" && recordId ? data.mistakes.find((mistake) => mistake.id === recordId) ?? null : null
  const markingAttempt = view === "exams" && recordId && new URLSearchParams(routeSearch).has("marking")
    ? editingAttempt
    : sheet?.kind === "marking" ? data.attempts.find((attempt) => attempt.id === sheet.attemptId) ?? null : null
  function openRecord(next: AppView, id: string, search = "") {
    setSheet(null)
    setView(next, id, search)
  }
  function openMistakeQueue(subject = "all", skill?: string) {
    if (view === "mistakes") setPageVersion((value) => value + 1)
    setView("mistakes", undefined, `?${new URLSearchParams({ subject, ...(skill ? { skill } : { status: "due" }) })}`)
    setMistakesSubject(subject)
  }
  const [trackerOpen, setTrackerOpen] = useState(false)
  const [commandOpen, setCommandOpen] = useState(false)
  const [quickDialog, setQuickDialog] = useState<QuickDialog>(null)
  const [controlRequest, setControlRequest] = useState(0)
  function saveViews(next: Routine[]) {
    try {
      saveRoutines(next)
      setRoutines(next)
      return true
    } catch (error) {
      toast.error(error instanceof Error && !(error instanceof DOMException) ? error.message : "Couldn’t save these settings on this device.")
      return false
    }
  }
  function openRoutine(item: Routine) {
    const { options } = item
    const route = routineRoute(item)
    if (route.view === "focus" && (loadFocusSession() || data.activeExamTimer || currentSessions.some((row) => isRunning(row) || isPaused(row)))) {
      toast("Finish the current timer before opening a preset.")
      return
    }
    startTransition(() => {
      setQuickDialog(null)
      if (options.kind === "mistakes") setMistakesSubject(options.subject)
      else if (options.kind === "paper" || options.kind === "timer") {
        setTimerMode(options.kind === "paper" ? "exam" : "focus")
        setFocusPreset(undefined)
        setTimerPreset(null)
      } else setChosenSubject(options.subject)
      if (options.kind === "exams") setComparisonYear(options.comparisonYear)
      setPageVersion((value) => value + 1)
      setView(route.view, undefined, route.search)
    })
  }
  function exportCalendar() {
    const { calendar, count } = buildPlanCalendar({ ...currentWork, sessions: currentSessions }, currentTimetable)
    if (!count) {
      toast("Nothing upcoming to export")
      return
    }
    void downloadExamFile(new Blob([calendar], { type: "text/calendar;charset=utf-8" }), "focal-calendar.ics")
      .then((saved) => { if (saved) toast.success(`Exported ${count} upcoming item${count === 1 ? "" : "s"}`) })
      .catch(() => toast.error("The calendar could not be exported."))
  }

  function runCommand(id: CommandId) {
    switch (id) {
      case "result": return openNewExam()
      case "past": return setPastStudyId(crypto.randomUUID())
      case "mistake": return openNewMistake()
      case "exam": setTimerMode("exam"); return setView("focus", undefined, "?timer=exam")
      case "review": return openMistakeQueue()
      case "task": setQuickDialog(id); return setView("today")
      case "exportCalendar": return exportCalendar()
      case "holiday":
      case "calendarLayout":
      case "importEvents":
      case "event": setQuickDialog(id); return setView("calendar")
      case "exportMistakes":
      case "reimport":
      case "bulkEdit":
      case "merge":
      case "autofill":
      case "bulk":
        setQuickDialog(id)
        if (view !== "mistakes") setView("mistakes")
        return
      case "presets": setQuickDialog(id); setTimerMode("focus"); return setView("focus")
      default:
        setControlRequest((n) => n + 1)
        setView("settings", "appearance", `?control=${id}`)
    }
  }
  // A calendar task hands the study timer its subject and intent when focused.
  const [focusPreset, setFocusPreset] = useState<{ subject?: string; intent: string; startNow?: boolean } | undefined>()
  const [vcaaSelection, setVcaaSelection] = useState<(VcaaExplorerPreset & { key: string }) | null>(null)
  const sync = useSupabaseSync(data, setData)
  useEffect(() => {
    if (!sync.passwordRecovery) return
    // Recovery links must reach Account regardless of the last saved view.
    // oxlint-disable-next-line react/set-state-in-effect
    setView("settings", "account")
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- setView only touches stable state setters
  }, [sync.passwordRecovery])
  useEffect(() => {
    if (sync.user) {
      const key = `focal:signup:${sync.user.id}`
      try {
        const choice = sessionStorage.getItem(key)
        if (choice) {
          sessionStorage.removeItem(key)
          toast.success(choice === "copied" ? "Guest work copied into this account" : "Your account starts separately", {
            description: choice === "copied" ? "Your study sessions came too. The original stays in the guest workspace on this device." : "Sign out to return to the guest workspace. Guest study sessions and timers stay there.",
            duration: 9000, id: "guest-copy",
          })
        }
      } catch { /* The workspace itself does not depend on this message. */ }
    }
    if (new URLSearchParams(location.search).get("guestCopy") === "failed") toast.error("Guest work could not be copied", { description: "Your original is safe on this device. Sign out to export it from Settings.", duration: Infinity, id: "guest-copy" })
  }, [sync.user])
  const notificationUserId = ["sign-in-required", "restoring"].includes(sync.status) ? undefined : sync.user?.id
  const studySessionSync = useStudySessionSync(sync.user?.id, data, setData)
  const recoveryOwner = (() => {
    if (sync.status === "restoring" || sync.status === "reconnecting") return null
    if (sync.user) return sync.user.id
    return "local"
  })()
  const recovery = useRecovery(data, studySessionSync.sessions, recoveryOwner)
  const recoveryOwnerRef = useRef(recoveryOwner)
  useEffect(() => { recoveryOwnerRef.current = recoveryOwner }, [recoveryOwner])
  const [importing, setImporting] = useState(false)
  const [pastStudyId, setPastStudyId] = useState<string | null>(null)
  const pastStudyStatus = useRef({ busy: false, dirty: false })
  const [confirmingPastStudyClose, setConfirmingPastStudyClose] = useState(false)
  const closePastStudy = () => { pastStudyStatus.current = { busy: false, dirty: false }; setConfirmingPastStudyClose(false); setPastStudyId(null) }
  // A pending save keeps the dialog open so its failure and retry stay visible; edits ask before discarding.
  const requestClosePastStudy = () => { if (pastStudyStatus.current.busy) return; if (pastStudyStatus.current.dirty) setConfirmingPastStudyClose(true); else closePastStudy() }
  const reportPastStudyStatus = useCallback((status: { busy: boolean; dirty: boolean }) => { pastStudyStatus.current = status }, [])
  const [pendingPlan, setPendingPlan] = useState<PlanProposal | null>(null)
  const [pendingImport, setPendingImport] = useState<AppData | null>(null)
  const pendingImportOwner = useRef<string | null>(null)
  // Timer moves queue durably and reach the server a moment later: "saved" means both outboxes are empty.
  const examSaveStatus = sync.status === "synced" && studySessionSync.queued === 0
    ? "Saved to your account. Open Focal on another device and sign in to the same account to continue."
    : sync.status === "syncing" || sync.status === "synced" ? "Saving to your account. Wait for confirmation before switching devices."
    : sync.status === "sign-in-required" ? "Saved on this device. Sign back in to sync this account’s timer."
    : sync.status === "error" ? "Saved on this device. Cloud sync failed. Reconnect before switching devices."
    : sync.status === "unconfigured" ? "Saved on this device. Cloud sync is not configured."
    : sync.status === "restoring" || sync.status === "reconnecting" ? "Saved on this device. Reconnecting to your account."
    : sync.status === "pending" ? "Saved on this device. Changes are waiting to sync."
    : "Guest timer saved on this device. Sign in before starting a new timer to use it across devices."
  const examSyncAction = sync.status === "error" ? { label: "Retry sync", onClick: sync.retry }
    : sync.status === "signed-out" || sync.status === "sign-in-required" ? { label: "Sign in", onClick: () => setView("settings", "account", "?returnTo=focus") } : undefined
  const widgetNeedsAtar = macDesktop() && (data.atarEstimates.length > 0 || data.subjects.length > 0)
  const {
    references,
    referencesGeneratedAt,
    resourcesGeneratedAt,
    resourceStudies,
    scalingReferences,
    timetable,
    timetableStatus,
    referencesStatus,
    studiesStatus,
    scalingStatus,
    reload: reloadReferences,
  } = useReferenceData(
    // The macOS ATAR widget needs scaling data to recompute its saved scenario or live estimate.
    view === "predictor" || view === "atar" || view === "goals" ||
      (view === "subjects" && !isCurrentSubject(data, chosenSubject)) ||
      widgetNeedsAtar,
    !["today", "calendar", "focus", "mistakes", "friends", "settings", "timetable"].includes(view),
    view === "exams" || view === "library" || view === "vcaa" || view === "focus" && timerMode === "exam" || sheet?.kind === "mistake" || Boolean(view === "mistakes" && recordId),
  )
  useDesktopWidgets(data, studySessionSync.sessions, timetable, references, scalingReferences, sync.user?.id, sync.status, setView,
    widgetNeedsAtar && (referencesStatus === "loading" || scalingStatus === "loading"))

  // Latch on a genuinely empty account, once sync has settled, so adding subjects mid-flow doesn't close it.
  const [guide, setGuide] = useState<"onboarding" | "tour" | null>(null)
  const accountEmpty = !data.subjects.length && !data.attempts.length && !data.mistakes.length && !data.sacRecords.length && !data.learning.tasks.length && !data.events.length && !studySessionSync.sessions.length
  const [generalEntry] = useState(() => !initialRoute && !IS_PREVIEW && !["view", "timer", "action", "reset-password"].some((key) => new URLSearchParams(location.search).has(key)))
  if (guide === null && generalEntry && !embedded && accountEmpty && ["unconfigured", "signed-out", "synced"].includes(sync.status) && !(() => { try { return localStorage.getItem(ONBOARDED_KEY) } catch { return "1" } })()) setGuide("onboarding")

  const lastPage = useRef<AppView | null>(null)
  useEffect(() => {
    if (embedded || guide || lastPage.current === view) return
    lastPage.current = view
    capture("$pageview", view)
  }, [embedded, guide, view])

  function startTour() {
    setView("today")
    setGuide("tour")
  }

  function finishOnboarding(next: OnboardingFinish) {
    capture("onboarding_finished")
    try { localStorage.setItem(ONBOARDED_KEY, "1") } catch { /* Shows again next visit without storage. */ }
    setGuide(null)
    if (next === "sign-in") setView("settings", "account")
    else if (next === "task") runCommand("task")
    else if (next === "focus") startFocus(undefined, "", undefined, true)
    else if (next === "library" || next === "atar") setView(next)
    else if (next === "tour") startTour()
  }

  const referenceLoadFailed = [referencesStatus, studiesStatus, scalingStatus, timetableStatus].includes("error")
  const referencesLoading = referencesStatus === "loading" || studiesStatus === "loading"

  // Mistakes picks its own subject on the page, so it runs through the same scoping without touching the global choice.
  const [mistakesSubject, setMistakesSubject] = useState(() => savedView?.kind === "mistakes" ? savedView.subject : new URLSearchParams(routeSearch).get("subject") ?? "all")
  const { completedSubjects } = data
  const activeSubject = useCallback((subject?: string | null) => isCurrentSubject({ completedSubjects }, subject), [completedSubjects])
  const currentWork = useMemo(() => ({
    ...currentSubjectWork(data),
    attempts: completedSubjects.length ? data.attempts.filter((attempt) => activeSubject(attempt.subject)) : data.attempts,
    mistakeInsights: data.mistakeInsights?.subject ? undefined : data.mistakeInsights,
  }), [data, activeSubject, completedSubjects.length])
  const currentSessions = useMemo(() => !completedSubjects.length ? studySessionSync.sessions : studySessionSync.sessions.filter((session) =>
    isRunning(session) || isPaused(session) || activeSubject(session.subject_id) || studySessionSubjects(session).some(activeSubject)
  ), [studySessionSync.sessions, activeSubject, completedSubjects.length])
  const currentTimetable = useMemo(() => timetable && { ...timetable, exams: timetable.exams.filter((exam) => activeSubject(exam.subject)) }, [timetable, activeSubject])
  const globalView = ["today", "calendar", "timetable", "predictor", "atar", "settings", "focus", "friends"].includes(view)
  const preferred = chosenSubject ?? (view !== "library" && data.subjects.length === 1 && currentWork.subjects.length ? currentWork.subjects[0] : "all")
  const selectedSubject = view === "mistakes" ? mistakesSubject : globalView && !activeSubject(preferred) ? "all" : preferred
  const subjectScoped = !globalView && selectedSubject !== "all"
  const showSubjectMenu = !globalView && view !== "mistakes" && view !== "vcaa"
  const mistakeSubjects = useMemo(() => {
    if (view !== "mistakes") return []
    const attemptSubjects = new Map(data.attempts.map((attempt) => [attempt.id, attempt.subject]))
    return studySubjectOptions(data.mistakes.flatMap((mistake) => attemptSubjects.get(mistake.attemptId) ?? mistake.subject ?? [])).map((subject) => subject.name)
      .toSorted((a, b) => Number(activeSubject(b)) - Number(activeSubject(a)) || a.localeCompare(b))
  }, [view, data.attempts, data.mistakes, activeSubject])
  // An explicit subject selection opens its history, including completed work.
  const workspace = useMemo(() => selectedSubject === "all" ? currentWork : subjectWorkspace(data, selectedSubject), [currentWork, data, selectedSubject])
  const pageData = subjectScoped ? workspace : currentWork
  const currentReferences = useMemo(() => references.filter((reference) => activeSubject(reference.studyName)), [references, activeSubject])
  const currentStudies = useMemo(() => resourceStudies.filter((study) => activeSubject(study.studyName)), [resourceStudies, activeSubject])
  const pageReferences = useMemo(() => subjectScoped ? references.filter((reference) => sameStudySubject(reference.studyName, selectedSubject)) : currentReferences, [subjectScoped, references, selectedSubject, currentReferences])
  const pageStudies = useMemo(() => subjectScoped ? resourceStudies.filter((study) => sameStudySubject(study.studyName, selectedSubject)) : currentStudies, [subjectScoped, resourceStudies, selectedSubject, currentStudies])
  const allSubjects = useMemo(() => [...new Set(references.map((reference) => reference.studyName))], [references])
  const pageSubjects = useMemo(() => subjectScoped ? [selectedSubject] : allSubjects.filter(activeSubject), [subjectScoped, selectedSubject, allSubjects, activeSubject])
  const pageTimetable = useMemo(() => subjectScoped && timetable ? { ...timetable, exams: timetable.exams.filter((exam) => sameStudySubject(exam.subject, selectedSubject)) } : currentTimetable, [subjectScoped, timetable, selectedSubject, currentTimetable])
  const subjectOptions = useMemo(() => !showSubjectMenu ? [] : studySubjectOptions([
    ...data.subjects, ...data.attempts.map((attempt) => attempt.subject),
    ...data.sacRecords.map((record) => record.subject), ...data.mistakes.flatMap((mistake) => mistake.subject ? [mistake.subject] : []), ...data.learning.curriculumAreas.map((item) => item.subject),
    ...data.learning.goals.flatMap((goal) => goal.subject ? [goal.subject] : []),
    ...studySessionSync.sessions.flatMap(studySessionSubjects),
    ...references.map((reference) => reference.studyName), ...(selectedSubject === "all" ? [] : [selectedSubject]),
  ]).map((subject) => subject.name), [showSubjectMenu, data.subjects, data.attempts, data.sacRecords, data.mistakes, data.learning.curriculumAreas, data.learning.goals, studySessionSync.sessions, references, selectedSubject])
  const subjectValue = subjectOptions.find((subject) => sameStudySubject(subject, selectedSubject)) ?? selectedSubject
  const mySubjects = useMemo(() => subjectOptions.filter((subject) => activeSubject(subject) &&
    (isPreferredSubject(subject, data.subjects) || (subjectScoped && subject === subjectValue))),
  [subjectOptions, data.subjects, subjectScoped, subjectValue, activeSubject])
  const otherSubjects = useMemo(() => subjectOptions.filter((subject) => activeSubject(subject) && !mySubjects.includes(subject)).toSorted((first, second) => first.localeCompare(second)), [subjectOptions, mySubjects, activeSubject])
  // Cards fall due and days roll over while the app sits open, so the badges follow the clock as well as the data.
  const now = useTickingNow(view === "mistakes" ? 30_000 : 60_000, data.mistakes)
  const allDueMistakeCount = useMemo(() => countDueMistakes(currentWork.mistakes, now), [currentWork.mistakes, now])
  const dueMistakeCount = useMemo(() => {
    if (!subjectScoped) return allDueMistakeCount
    return activeSubject(selectedSubject) ? countDueMistakes(workspace.mistakes, now) : 0
  }, [subjectScoped, activeSubject, selectedSubject, workspace.mistakes, allDueMistakeCount, now])
  const today = localDate(now)
  const dueStudyTaskCount = useMemo(() => {
    const { todo, doing } = buildTaskBoard({ learning: currentWork.learning, events: currentWork.events }, today)
    return [...todo, ...doing].filter((card) => card.date <= today).length
  }, [currentWork.learning, currentWork.events, today])
  const [calendarEventId, setCalendarEventId] = useState<string>()

  function chooseSubject(subject: string) {
    if (!subject) return
    setChosenSubject(subject)
    if (view === "subjects") setRouteSearch("")
    try { localStorage.setItem(workspaceKey("examtrack:subject:v1"), activeSubject(subject) ? subject : "all") } catch { /* Selection still works without storage. */ }
  }

  function openSkills(subject: string, filter?: string) {
    startTransition(() => {
      chooseSubject(subject)
      setView("stoplight", undefined, skillFilterSearch(filter))
    })
  }

  function saveSubjectLearning(update: LearningWorkspaceUpdate) {
    if (!subjectScoped) return saveCurrentLearning(update)
    void commitRecoverable((current) => ({ ...current, learning: updateSubjectLearning(current.learning, selectedSubject, update) }))
  }

  const subjectExamIds = useMemo(() => {
    if (!trackerOpen || !timetable) return []
    const ids = new Set<string>()
    for (const subject of new Set(workspace.attempts.map((attempt) => attempt.subject))) {
      for (const entry of suggestTimetableForAttempt({ subject }, timetable, data.trackedExamIds)) {
        ids.add(entry.id)
      }
    }
    return [...ids]
  }, [trackerOpen, workspace.attempts, data.trackedExamIds, timetable])

  useEffect(() => {
    // Serialize the full store off the critical path: a keystroke currently
    // triggers a multi-hundred-KB JSON.stringify on every render commit.
    const id = window.setTimeout(() => saveAppData(data), 400)
    return () => window.clearTimeout(id)
  }, [data])
  const latestData = useRef(data)
  useEffect(() => { latestData.current = data }, [data])
  useEffect(() => () => { saveAppData(latestData.current) }, [])
  useEffect(() => {
    const save = () => saveAppData(latestData.current)
    // iOS can kill a backgrounded app without pagehide; going hidden is the last dependable moment to save.
    const saveWhenHidden = () => { if (document.visibilityState === "hidden") save() }
    window.addEventListener("pagehide", save)
    document.addEventListener("visibilitychange", saveWhenHidden)
    return () => {
      window.removeEventListener("pagehide", save)
      document.removeEventListener("visibilitychange", saveWhenHidden)
    }
  }, [])
  // Reading hands over to writing on its own, whichever page is open. One phase_change
  // per revision: the session prop stays stale while the save is in flight.
  const publishedPhase = useRef<string | null>(null)
  useEffect(() => {
    const exam = data.activeExamTimer
    if (!exam || exam.pausedAt !== undefined || exam.phase === "writing") return
    const publish = () => {
      const key = `${exam.id}:${exam.revision ?? 0}`
      if (publishedPhase.current === key) return
      publishedPhase.current = key
      void saveActiveExamTimer({ ...exam, phase: "writing" })
    }
    const now = canonicalNow().getTime()
    const clock = getExamClock(exam, now)
    if (clock.phase !== "reading") return publish()
    const id = window.setTimeout(publish, clock.endsAt.reading - now)
    return () => window.clearTimeout(id)
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- re-arms whenever the session changes, which refreshes the closure
  }, [data.activeExamTimer])
  const timerRunning = Boolean(data.activeExamTimer && data.activeExamTimer.pausedAt === undefined || data.activeSacTimer && data.activeSacTimer.pausedAt === undefined)
  useWakeLock(timerRunning)
  useEffect(() => {
    const now = canonicalNow().getTime()
    const exam = data.activeExamTimer
    const sac = data.activeSacTimer
    const alerts: (TimerAlert & { scope: "exam" | "sac" })[] = []
    if (exam && exam.pausedAt === undefined) {
      const clock = getExamClock(exam, now)
      if (clock.phase === "reading") alerts.push({ scope: "exam", at: clock.endsAt.reading, title: "Reading time over", body: "You can start writing now.", type: "reading", path: "/?timer=exam" })
      if (clock.phase !== "overtime") alerts.push({ scope: "exam", at: clock.endsAt.writing, title: "Writing time over", body: "Your timed paper has reached the end of writing time.", type: "writing", path: "/?timer=exam" })
    }
    if (sac && sac.pausedAt === undefined) alerts.push({ scope: "sac", at: sac.startedAt + sac.durationMinutes * 60_000, title: "SAC time over", body: "Your SAC has reached the end of its allotted time.", type: "sac", path: "/?timer=sac" })
    const upcoming = alerts.filter((alert) => alert.at > now)
    const timers = upcoming.map((alert) => window.setTimeout(() => void notifyTimer(alert.scope, alert), alert.at - now))
    for (const scope of ["exam", "sac"] as const) void scheduleTimerAlerts(scope, upcoming.filter((alert) => alert.scope === scope))
    return () => timers.forEach(window.clearTimeout)
  }, [data.activeExamTimer, data.activeSacTimer])
  useRouteUrl(embedded || IS_PREVIEW || guide === "tour", view, sheet?.kind === "marking"
    ? routePath({ view: "exams", id: sheet.attemptId }) + "?marking=1"
    : routePath({ view, subject: chosenSubject ?? selectedSubject, id: recordId }) + routeSearch + (typeof location === "undefined" ? "" : location.hash), consumeBack)
  // Consume one-shot launch links, so a reload lands on the saved page rather than replaying the link.
  const launchAction = useRef(typeof location === "undefined" ? null : new URLSearchParams(location.search).get("action"))
  useEffect(() => {
    const url = new URL(location.href)
    for (const name of ["view", "action"]) url.searchParams.delete(name)
    if (url.href !== location.href) history.replaceState(history.state, "", url)
  }, [])
  // The tab badges follow the chosen subject; the Home Screen icon counts everything waiting.
  const appBadge = allDueMistakeCount + dueStudyTaskCount
  useEffect(() => {
    if (import.meta.env.VITE_DESKTOP) return
    const update = () => setAppBadge(loadNotificationPreferences().badge ? appBadge : 0)
    update()
    window.addEventListener("focal:notification-preferences-changed", update)
    return () => window.removeEventListener("focal:notification-preferences-changed", update)
  }, [appBadge])
  useEffect(() => {
    if (import.meta.env.VITE_DESKTOP) return
    const clear = () => { if (document.visibilityState === "visible") void clearDeliveredNotifications() }
    clear()
    document.addEventListener("visibilitychange", clear)
    return () => document.removeEventListener("visibilitychange", clear)
  }, [])
  useEffect(() => {
    if (sync.status === "restoring" || sync.status === "reconnecting") return
    const refresh = () => void clearPushForOtherAccount(sync.status === "sign-in-required" ? undefined : sync.user?.id)
    refresh()
    window.addEventListener("focus", refresh)
    window.addEventListener("online", refresh)
    return () => { window.removeEventListener("focus", refresh); window.removeEventListener("online", refresh) }
  }, [sync.status, sync.user?.id])
  useEffect(() => {
    if (!import.meta.env.VITE_DESKTOP || !notificationUserId) return
    return watchDesktopNotifications(notificationUserId)
  }, [notificationUserId])
  useEffect(() => {
    if (import.meta.env.VITE_DESKTOP || IS_PREVIEW || !("serviceWorker" in navigator)) return
    const openNotification = (event: MessageEvent) => {
      if (event.data?.type === "focal:push-changed") void resyncPush(true).catch(() => undefined)
      if (event.data?.type !== "focal:notification-click" || event.data.path === "/") return
      if (event.data.path === "/?view=friends") setView("friends")
      else if (event.data.path === "/?timer=calendar") setView("calendar")
      else if (event.data.path === "/?timer=sac") { setSacTimerRequest((request) => request + 1); setView("sacs") }
      else if (event.data.path === "/?timer=exam") { setTimerMode("exam"); setView("focus") }
      else { setTimerMode("focus"); setView("focus") }
    }
    navigator.serviceWorker.addEventListener("message", openNotification)
    return () => navigator.serviceWorker.removeEventListener("message", openNotification)
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- setView only touches stable state setters
  }, [])
  useEffect(() => {
    if (embedded || guide) return
    const openCommandMenu = (event: KeyboardEvent) => {
      if (!event.repeat && !event.isComposing && event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) {
        if (document.querySelector('[role="alertdialog"],[role="dialog"]:not(:has([cmdk-root]))')) return
        event.preventDefault()
        setCommandOpen((current) => !current)
      }
    }
    document.addEventListener("keydown", openCommandMenu)
    return () => document.removeEventListener("keydown", openCommandMenu)
  }, [embedded, guide])
  function offerSubjectSetup(message: string) {
    if (data.subjects.length || data.attempts.length || IS_PREVIEW) return false
    toast.success(message, {
      description: "Choose subjects to see your papers and results together.",
      action: { label: "Set up my subjects", onClick: () => setView("settings", "subjects") },
      closeButton: true, duration: 10000,
    })
    return true
  }

  function saveAttempt(attempt: ExamAttempt, logMistake = false) {
    const isNew = !editingAttempt
    if (logMistake) setView("mistakes")
    else if (view !== "library") setView("exams")
    linkInBackground({ ...data, attempts: [...data.attempts.filter((item) => item.id !== attempt.id), attempt] }, (attempt.questionResults ?? []).map((result) => result.id))
    setData((current) => ops.recordAttemptResult(current, attempt))
    if (logMistake) setSheet({ kind: "mistake", attemptId: attempt.id })
    else if (unloggedMistakes(attempt, data.mistakes).length) setSheet({ kind: "marking", attemptId: attempt.id })

    if (!isNew) {
      toast.success("Exam updated")
      return
    }

    if (!embedded) capture("exam_logged")
    if (!logMistake && !unloggedMistakes(attempt, data.mistakes).length && offerSubjectSetup("Exam saved")) return

    // After saving a practice attempt, surface official exams for that subject.
    const suggested = timetable
      ? suggestTimetableForAttempt(attempt, timetable, data.trackedExamIds)
      : []
    if (suggested.length === 0) {
      toast.success("Exam saved")
      return
    }

    const description =
      suggested.length === 1
        ? `Also track the official ${formatExamLabel(suggested[0])}?`
        : `Also track ${suggested.length} ${attempt.subject} official exams?`
    toast.success("Exam saved", {
      description,
      action: {
        label: suggested.length === 1 ? "Track" : `Track ${suggested.length}`,
        onClick: () => {
          for (const entry of suggested) toggleTrackedExam(entry.id)
        },
      },
    })
  }

  function saveSubjects(subjects: string[]) {
    // A completed study can also come from a sync client without a matching preference.
    setData((current) => setSubjects(current, [...subjects, ...current.completedSubjects.filter((name) => !isPreferredSubject(name, subjects))]))
  }

  function saveCompletion(year: number | null, results: SubjectResult[]) {
    const subject = results[0].subject
    const finishing = year !== null && activeSubject(subject)
    setData((current) => saveSubjectResults(current, year, results))
    if (finishing && (view === "subjects" || results.some((result) => sameStudySubject(chosenSubject, result.subject)))) {
      chooseSubject("all")
      if (view === "subjects") setRouteSearch("?status=completed")
    }
    if (view === "subjects" && year === null) setRouteSearch("")
    const label = results.length === 1 ? subject : `${results.length} subjects`
    toast.success(year === null ? `${subject} resumed` : finishing ? `${label} completed in ${year}` : `${subject} updated`)
  }

  const availableSubjects = useMemo(() => allSubjects.filter((name) => activeSubject(name) && !isPreferredSubject(name, data.subjects)), [allSubjects, data.subjects, activeSubject])
  function saveReviewPreferences(preferences: MistakeReviewPreferences) {
    setData((current) => ({ ...current, mistakeReviewPreferences: { ...preferences, updatedAt: new Date().toISOString() } }))
  }
  const subjectManager = { data, current: currentWork.subjects, available: availableSubjects, onSave: saveCompletion }

  function saveAtarEstimate(estimate: SavedAtarEstimate) {
    const updatedAt = new Date().toISOString()
    const isUpdate = data.atarEstimates.some((item) => item.id === estimate.id)
    setData((current) => ({
      ...current,
      atarEstimates: current.atarEstimates.some((item) => item.id === estimate.id)
        ? current.atarEstimates.map((item) => item.id === estimate.id ? estimate : item)
        : [estimate, ...current.atarEstimates],
      atarEstimatesUpdatedAt: updatedAt,
    }))
    toast.success(isUpdate ? "Scenario updated" : "ATAR scenario saved")
  }

  // The ATAR page target is the account's ATAR goal, so Goals, widgets and MCP share it.
  function setAtarTarget(target: number, deadline: string) {
    saveLearning((current) => {
      const stamp = new Date().toISOString()
      const goal = current.goals.find((item) => item.kind === "atar" && !item.archivedAt)
      const goals = goal ? current.goals.map((item) => item === goal ? { ...item, target, deadline, updatedAt: stamp } : item)
        : [...current.goals, { id: crypto.randomUUID(), kind: "atar" as const, target, deadline, createdAt: stamp, updatedAt: stamp }]
      return { ...current, goals }
    })
    toast.success("ATAR goal saved", { action: { label: "View goals", onClick: () => setView("goals") } })
  }

  function deleteAtarEstimate(id: string) {
    void commitRecoverable((current) => ({
      ...current,
      atarEstimates: current.atarEstimates.filter((estimate) => estimate.id !== id),
      atarEstimatesUpdatedAt: new Date().toISOString(),
    }))
  }

  function saveExamDifficulty(examDifficulty: ExamDifficultySettings) {
    setData((current) => ({ ...current, examDifficulty }))
  }

  function planPapers(planned: CalendarEvent[]) {
    saveEvents((events) => [...events, ...planned])
    const added = new Map(planned.map((event) => [event.id, event.updated_at]))
    toast.success(`Added ${count(planned.length, "paper")} to your calendar`, {
      duration: 15000,
      action: { label: "Undo", onClick: () => {
        const keep = (event: CalendarEvent) => !added.has(event.id) || event.isFinished || event.updated_at !== added.get(event.id)
        if (latestData.current.events.some((event) => added.has(event.id) && keep(event))) toast.info("Edited or completed sittings were kept.")
        saveEvents((events) => events.filter(keep))
      } },
    })
  }

  function saveEvents(update: (events: CalendarEvent[]) => CalendarEvent[]) {
    void commitRecoverable((current) => ({ ...current, events: update(current.events) }))
  }

  function startFocus(subject: string | undefined, intent: string, sessionId?: string, startNow = false) {
    if (!activeSubject(subject)) { toast.error("Go to Subjects → Completed and resume study before starting a session."); return }
    if (!sessionId) {
      const active = loadFocusSession() || studySessionSync.sessions.some((row) => isRunning(row) || isPaused(row))
      setFocusPreset(active ? undefined : { subject, intent, startNow: startNow || Boolean(intent) })
      setTimerMode("focus")
      setView("focus")
      if (active && intent) toast("Your current timer is still open. Finish it before starting another task.")
      return
    }
    const session = studySessionSync.sessions.find((row) => row.id === sessionId)
    if (!session || session.kind !== "focus") { toast.error("That study session isn’t available anymore."); return }
    const open = () => { setFocusPreset(undefined); setTimerMode("focus"); setView("focus") }
    if (isRunning(session)) open()
    else void studySessionSync.control(session, isPaused(session) || continuableToday(session) ? "resume" : "start").then(open)
      .catch((error: unknown) => toast.error(error instanceof Error ? error.message : "Couldn’t start this session."))
  }

  function openFriendsTimer(subject?: string, intent = "", sessionId?: string) {
    if (loadFocusSession() || studySessionSync.sessions.some((session) => isRunning(session) || isPaused(session))) {
      setFocusPreset(undefined)
      setTimerMode("focus")
      setView("focus")
      toast("Your current timer is unchanged.")
      return
    }
    startFocus(subject, intent, sessionId)
  }

  function saveClassTimetable(classTimetable: TimetableConfig) {
    setData((current) => ({ ...current, classTimetable }))
  }

  async function saveHoliday(holiday: SchoolHoliday | null, previous?: SchoolHoliday | null, event?: CalendarEvent | null) {
    const current = latestData.current
    if (previous && !current.classTimetable?.holidays.some((item) => sameValue(item, previous))) {
      toast.error("This holiday has changed. Reopen it to edit the latest dates.")
      return false
    }
    if (event && !current.events.some((item) => sameValue(item, event))) {
      toast.error("This event has changed. Reopen it to convert the latest version.")
      return false
    }
    // Keep the event in recovery and commit both changes together, even during a sync.
    return commitRecoverable((data) => {
      const config = data.classTimetable ?? defaultClassTimetable()
      const holidays = [...config.holidays]
      if (previous) {
        const index = holidays.findIndex((item) => sameValue(item, previous))
        if (index === -1) return data
        holidays.splice(index, 1)
      }
      if (holiday && !holidays.some((item) => sameValue(item, holiday))) holidays.push(holiday)
      holidays.sort((a, b) => a.startDate.localeCompare(b.startDate))
      return {
        ...data,
        classTimetable: { ...config, holidays },
        events: event ? data.events.filter((item) => !sameValue(item, event)) : data.events,
      }
    })
  }

  function notifyDemoted(previous: CurriculumArea[]) {
    if (!previous.length) return
    toast(`${previous.length} green item${previous.length === 1 ? "" : "s"} moved to amber after a new mistake`, { duration: 8000, action: { label: "Undo", onClick: () => saveLearning((current) => restoreItems(current, previous)) } })
  }

  function applyLinks(links: ItemLink[]) {
    const result = applyItemLinks(data, links)
    setData((current) => applyItemLinks(current, links).data)
    toast.success(`Linked ${result.linked} record${result.linked === 1 ? "" : "s"} to stoplight items`)
    notifyDemoted(result.demoted)
  }

  // ponytail: fire-and-forget; failures (not connected, offline) stay silent because "Link mistakes" on the Stoplight page retries.
  function linkInBackground(next: Pick<AppData, "attempts" | "mistakes" | "learning">, ids: string[]) {
    if (!AI_ENABLED || !loadAISettings().autoLink) return
    const records = collectLinkRecords(next, new Set(ids))
    if (!records.length) return
    void import("./lib/mistake-ai")
      .then(({ classifyToStoplight }) => classifyToStoplight(records, next.learning.curriculumAreas.filter((item) => !item.archivedAt)))
      .then((links) => { if (links.length) applyLinks(links) })
      .catch(() => {})
  }

  function saveCurrentLearning(update: LearningWorkspaceUpdate) {
    void commitRecoverable((current) => {
      const next = typeof update === "function" ? update(currentSubjectWork(current).learning) : update
      const hidden = (item: { subject?: string }) => !isCurrentSubject(current, item.subject)
      const learning = {
        ...next,
        tasks: [...current.learning.tasks.filter(hidden), ...next.tasks],
        goals: [...current.learning.goals.filter(hidden), ...next.goals],
        curriculumAreas: [...current.learning.curriculumAreas.filter(hidden), ...next.curriculumAreas],
      }
      return { ...current, learning }
    })
  }

  const planSource = { ...currentWork, sessions: currentSessions, classTimetable: data.classTimetable }
  function planAdaptively(subject?: string) {
    const proposal = proposeRevision(planSource, currentTimetable, subject)
    if (proposal.entries.length) setPendingPlan(proposal)
    else toast("Your plan is already up to date.")
  }

  async function applyPlan(entries: PlanEntry[], undo = false) {
    const stamp = new Date().toISOString()
    const changed = entries.map(({ task, previous }) => ({ previous, task: { ...task, updatedAt: stamp } }))
    const pending = new Map(changed.map((item) => [item.task.id, item]))
    const additions = changed.filter(({ previous }) => !previous).map(({ task }) => task)
    const sources = new Set(additions.map((task) => task.sourceId).filter(Boolean))
    function unchanged(current: AppData) {
      const tasks = current.learning.tasks
      const live = new Map(tasks.map((task) => [task.id, task]))
      return !tasks.some((task) => !task.archivedAt && task.status === "planned" && task.sourceId && sources.has(task.sourceId))
        && changed.every(({ task, previous }) => live.get(task.id)?.updatedAt === previous?.updatedAt && (undo || isCurrentSubject(current, task.subject)))
    }
    if (!unchanged(latestData.current)) {
      toast.error(undo ? "The plan has changed. Later edits were kept." : "Tasks changed while you were planning. Cancel and preview again.")
      return false
    }
    const saved = await commitRecoverable((current) => {
      if (!unchanged(current)) return current
      const tasks = current.learning.tasks.map((task) => pending.get(task.id)?.task ?? task)
      return { ...current, learning: { ...current.learning, tasks: [...tasks, ...additions], updatedAt: stamp } }
    })
    if (!saved) return false
    if (undo) toast.success("Plan undone")
    else toast.success("Calendar updated", {
      duration: 15000,
      action: { label: "Undo", onClick: () => {
        const live = new Map(latestData.current.learning.tasks.map((task) => [task.id, task]))
        const revert = changed.filter(({ task }) => live.get(task.id)?.updatedAt === stamp)
          .map(({ task, previous }) => ({ previous: task, task: previous ?? { ...task, archivedAt: new Date().toISOString() } }))
        if (revert.length < changed.length) toast.info("Tasks edited since applying the plan were kept.")
        if (revert.length) void applyPlan(revert, true)
      } },
    })
    return true
  }

  function saveLearning(update: LearningWorkspaceUpdate) {
    void commitRecoverable((current) => ({ ...current, learning: typeof update === "function" ? update(current.learning) : update }))
  }

  async function commitRecoverable(update: (current: AppData) => AppData) {
    const before = latestData.current
    const next = update(before)
    const deleted = deletedSince(before, next, [], [])
    if (!deleted) { setData(update); return true }
    try {
      await recovery.preserve(deleted.data, deleted.sessions, deleted.count)
      // Other edits (a second quick delete, a sync) may land meanwhile: reapply to the latest data, and only refuse if it now deletes something the copy lacks.
      const now = latestData.current
      const again = now === before ? null : deletedSince(now, update(now), [], [])
      const saved = new Set(deletedIds(deleted.data))
      if (again && deletedIds(again.data).some((id) => !saved.has(id))) throw new Error("Your data changed while the recovery copy was being saved. Try deleting again.")
      setData(update)
      return true
    } catch (error) { toast.error(error instanceof Error ? error.message : "Couldn’t save a recovery copy, so nothing was deleted."); return false }
  }

  async function removeStudySession(session: Parameters<typeof studySessionSync.remove>[0]) {
    const deleted = deletedSince(data, data, [session], [])
    if (!deleted) throw new Error("This session is already deleted.")
    await recovery.preserve(deleted.data, deleted.sessions, deleted.count)
    await studySessionSync.remove(session)
  }

  function planGoal(goal: StudyGoal) {
    if (!activeSubject(goal.subject)) { toast.error("Go to Subjects → Completed and resume study before making a plan."); return }
    const sourceId = `goal:${goal.id}`
    if (data.learning.tasks.some((task) => !task.archivedAt && task.status === "planned" && task.sourceId === sourceId)) {
      setView("calendar")
      toast.info("This goal is already planned")
      return
    }
    const label = goal.kind === "study-score" ? `raw ${goal.target}` : goal.kind === "atar" ? `ATAR ${goal.target}` : `${goal.target}% exam average`
    const task = materialiseTask({
      kind: goal.kind === "exam-percentage" ? "practice-exam" : "topic-practice",
      title: `Work toward ${goal.subject ? `${goal.subject} ` : ""}${label}`,
      subject: goal.subject,
      detail: `Study towards your ${goal.deadline} target.`,
      durationMinutes: Math.min(60, data.learning.preferences.dailyMinutes), plannedFor: today, sourceId,
    })
    setPendingPlan({ title: "Plan work for this goal", entries: [{ task, before: goal.deadline }], showCalendar: true })
  }

  function saveExamProgression(examProgression: NonNullable<AppData["examProgression"]>) {
    setData((current) => ({ ...current, examProgression }))
  }

  // A timer action is one call to the server state machine. A failed one is said plainly:
  // the focus timer keeps its boundary queued and retries it, so the message must not
  // repeat with every retry through an outage.
  const lastSessionFailure = useRef<{ key: string; at: number } | null>(null)
  function reportSessionFailure(action: string, error: unknown) {
    const message = error instanceof Error && error.message ? error.message : "Check your connection and try again."
    console.error(`Could not ${action} the study session:`, error)
    const key = `${action}:${message}`
    const now = Date.now()
    const repeat = lastSessionFailure.current?.key === key && now - lastSessionFailure.current.at < 60_000
    lastSessionFailure.current = { key, at: now }
    if (repeat) return
    toast.error(`Couldn't ${action}`, { description: message })
  }

  async function saveActiveExamTimer(activeExamTimer: AppData["activeExamTimer"], action?: "cancel" | "complete") {
    try {
      const saved = await saveTimerSessionChange(data.activeExamTimer, activeExamTimer, "exam", action)
      saveAppData({ ...latestData.current, activeExamTimer: saved })
      setData((current) => ({ ...current, activeExamTimer: saved }))
    } catch (error) {
      reportSessionFailure(action ?? "save", error)
    }
  }

  async function saveActiveSacTimer(activeSacTimer: AppData["activeSacTimer"], action?: "cancel" | "complete") {
    try {
      const saved = await saveTimerSessionChange(data.activeSacTimer, activeSacTimer, "sac", action)
      saveAppData({ ...latestData.current, activeSacTimer: saved })
      setData((current) => ({ ...current, activeSacTimer: saved }))
    } catch (error) {
      reportSessionFailure(action ?? "save", error)
    }
  }

  // A focus block is the timer's own record, so the canonical session is the
  // only place it is written: it reaches Focal analytics through the server. The
  // failure is re-thrown so the timer knows the boundary did not land: swallowing
  // it would read as "the session is closed", which strands a running timer on
  // the server with nothing left to close it.
  async function queueFocusSession(
    previous: FocusTimerSession | undefined,
    next: FocusTimerSession | undefined,
    action?: "cancel" | "complete",
  ): Promise<FocusTimerSession | undefined> {
    try {
      if (!previous && next && !activeSubject(next.subject)) throw new Error("Go to Subjects → Completed and resume study before starting a session.")
      if (!sync.user) {
        studySessionSync.saveGuestFocus(previous, next, action)
        return next
      }
      return await saveTimerSessionChange(previous, next, "focus", action)
    } catch (error) {
      reportSessionFailure(action ?? "save", error)
      throw error
    }
  }

  function toggleCompletedExam(id: string) {
    setData((current) => ops.setExamFlag(current, "completed", id, !current.completedExamIds.includes(id), new Date().toISOString()))
  }
  function saveMistake(mistakeOrMistakes: Mistake | Mistake[]) {
    const mistakes = Array.isArray(mistakeOrMistakes) ? mistakeOrMistakes : [mistakeOrMistakes]
    setData((current) => ops.saveMistakes(current, editingMistake ? mistakes.slice(0, 1) : mistakes))
    toast.success(editingMistake ? "Mistake updated" : `${mistakes.length} mistake${mistakes.length === 1 ? "" : "s"} saved`)
    const relinked = mistakes.filter((mistake) => !editingMistake || mistake.itemIds?.join() !== editingMistake.itemIds?.join())
    const { previous } = demoteGreens(data.learning, relinked)
    if (previous.length) {
      saveLearning((current) => demoteGreens(current, relinked).learning)
      notifyDemoted(previous)
    }
    linkInBackground({ ...data, mistakes: [...data.mistakes, ...mistakes] }, mistakes.filter((mistake) => !mistake.itemIds?.length).map((mistake) => mistake.id))
  }

  function saveTimedAttempt(attempt: ExamAttempt) {
    if (!embedded) capture("exam_logged")
    setData((current) => ops.recordAttemptResult(current, attempt))
    if (selectedSubject !== "all" && !sameStudySubject(selectedSubject, attempt.subject)) setChosenSubject("all")
    if (unloggedMistakes(attempt, data.mistakes).length) {
      openRecord("exams", attempt.id, "?marking=1")
      return
    }
    setView("exams")
    if (offerSubjectSetup("Timed exam logged")) return
    if (attempt.provider.trim().toLowerCase() === "vcaa") {
      toast.success("Timed VCAA exam logged", {
        description: "Your mark is ready to compare with official grade distributions.",
        action: { label: "Compare", onClick: () => openVcaaComparison(attempt) },
      })
    } else {
      toast.success("Timed exam logged")
    }
  }

  function openVcaaComparison(attempt: ExamAttempt) {
    setVcaaSelection({
      key: attempt.id,
      subject: attempt.subject,
      paper: attempt.paper,
      score: attempt.rawMax > 0 ? attempt.rawScore / attempt.rawMax * 100 : 0,
    })
    setView("vcaa")
  }

  function openSac(id: string) {
    const record = data.sacRecords.find((item) => item.id === id)
    if (record) setSheet({ kind: "sac", record })
  }

  function saveSac(record: SacRecord) {
    const exists = data.sacRecords.some((item) => item.id === record.id)
    setData((current) => ops.saveSacRecord(current, record, new Date().toISOString()))
    toast.success(exists ? "SAC updated" : "SAC saved")
  }

  async function deleteSac(record: SacRecord) {
    if (!await commitRecoverable((current) => ops.deleteSacRecord(current, record.id, new Date().toISOString()))) return
    toast("SAC deleted", {
      duration: 8000,
      action: {
        label: "Undo",
        onClick: () => setData((current) => restoreMissing(current, { ...EMPTY_APP_DATA, sacRecords: [record] })),
      },
    })
  }

  function logMistakeForLatest() {
    const latest = [...workspace.attempts].toSorted((first, second) =>
      second.completedAt.localeCompare(first.completedAt),
    )[0]
    if (latest) setSheet({ kind: "mistake", attemptId: latest.id })
  }

  function openNewExam() {
    setSheet({ kind: "exam" })
  }

  function openNewMistake(attemptId: string | null = null) {
    setSheet({ kind: "mistake", attemptId })
  }

  useEffect(() => {
    if (launchAction.current !== "log-mistake") return
    launchAction.current = null
    // oxlint-disable-next-line react/set-state-in-effect -- a Home Screen shortcut asked for this sheet
    setSheet({ kind: "mistake", attemptId: null })
  }, [])

  async function deleteAttempt(attempt: ExamAttempt) {
    const related = data.mistakes.filter((mistake) => mistake.attemptId === attempt.id)
    // Save the recovery copy before letting the normal outbox deliver the deletion.
    if (!await commitRecoverable((current) => removeAttempt(current, attempt.id))) return
    toast("Exam deleted", {
      duration: 8000,
      action: {
        label: "Undo",
        onClick: () => {
          setData((current) => restoreMissing(current, { ...EMPTY_APP_DATA, attempts: [attempt], mistakes: related }))
        },
      },
    })
  }

  const reviewStoplight = useRef<{ mistakeId: string; reviewedAt: string; items: CurriculumArea[] } | null>(null)

  function reviewMistake(mistake: Mistake, rating: ReviewRating, context: PracticeContext = {}) {
    const completedAt = canonicalNow().toISOString()
    const itemIds = data.mistakes.find((item) => item.id === mistake.id)?.itemIds ?? []
    if (!embedded) capture("mistake_reviewed")
    reviewStoplight.current = { mistakeId: mistake.id, reviewedAt: completedAt, items: data.learning.curriculumAreas.filter((item) => itemIds.includes(item.id)) }
    setData((current) => ops.reviewMistake(current, mistake.id, rating, completedAt, context))
  }

  function undoMistakeReview(mistake: Mistake) {
    // ponytail: concurrent sync rebases union review history; removing a rating across conflicts needs review tombstones.
    const stoplight = reviewStoplight.current?.mistakeId === mistake.id ? reviewStoplight.current : undefined
    reviewStoplight.current = null
    setData((current) => ops.undoMistakeReview(current, mistake, new Date().toISOString(), stoplight))
  }

  function toggleMistakeSuspension(mistake: Mistake) {
    setData((current) => ops.setMistakesSuspended(current, [mistake.id], !mistake.suspended, new Date().toISOString()))
    toast.success(mistake.suspended ? "Card returned to the review queue" : "Reviews paused for this card", { duration: 8000, action: { label: "Undo", onClick: () => toggleMistakeSuspension({ ...mistake, suspended: !mistake.suspended }) } })
  }

  function setMistakesSuspended(ids: string[], suspended: boolean) {
    setData((current) => ops.setMistakesSuspended(current, ids, suspended, new Date().toISOString()))
    toast.success(suspended ? `Reviews paused for ${ids.length} ${ids.length === 1 ? "card" : "cards"}` : `${ids.length} ${ids.length === 1 ? "card" : "cards"} back in the review queue`)
  }

  function importMistakes(incoming: Mistake[], attempt?: ExamAttempt) {
    const imported = incoming.map((mistake) => !mistake.attemptId && !mistake.subject && selectedSubject !== "all" ? { ...mistake, subject: selectedSubject } : mistake)
    const attempts = attempt ? [attempt] : []
    setData((current) => ({ ...current, attempts: [...current.attempts, ...attempts], mistakes: [...current.mistakes, ...imported] }))
    toast.success(`${attempt ? `${attempt.title} and ` : ""}${imported.length} mistake${imported.length === 1 ? "" : "s"} imported`)
    linkInBackground({ ...data, attempts: [...data.attempts, ...attempts], mistakes: [...data.mistakes, ...imported] }, imported.map((mistake) => mistake.id))
  }

  function applyAutofills(autofills: MistakeAutofill[]) {
    const updatedAt = new Date().toISOString()
    setData((current) => ({
      ...current,
      mistakes: applyMistakeAutofills(current.mistakes, autofills, updatedAt),
    }))
  }

  function applyBulkEdits(edits: MistakeEdit[]) {
    const updatedAt = new Date().toISOString()
    setData((current) => ({ ...current, mistakes: applyMistakeEdits(current.mistakes, edits, updatedAt) }))
  }

  function applyMistakeMergePlan(plan: MistakeFieldMergePlan) {
    const updatedAt = new Date().toISOString()
    setData((current) => ({
      ...current,
      mistakes: applyMistakeFieldMergePlan(current.mistakes, plan, updatedAt),
    }))
  }

  async function deleteMistake(mistake: Mistake) {
    if (!await commitRecoverable((current) => ({ ...current, mistakes: current.mistakes.filter((item) => item.id !== mistake.id) }))) return
    toast("Mistake deleted", { duration: 8000, action: { label: "Undo", onClick: () => setData((current) => restoreMissing(current, { ...EMPTY_APP_DATA, attempts: data.attempts.filter((attempt) => attempt.id === mistake.attemptId), mistakes: [mistake] })) } })
  }

  function toggleTrackedExam(id: string) {
    setData((current) => ops.setExamFlag(current, "tracked", id, !current.trackedExamIds.includes(id), new Date().toISOString()))
  }

  function clearTrackedExams() {
    const previous = data.trackedExamIds
    setData((current) => ({ ...current, trackedExamIds: current.trackedExamIds.filter((id) => !pageTimetable?.exams.some((exam) => exam.id === id)), trackedExamIdsUpdatedAt: new Date().toISOString() }))
    toast("Tracked exams cleared", { duration: 8000, action: { label: "Undo", onClick: () => setData((current) => ({ ...current, trackedExamIds: previous, trackedExamIdsUpdatedAt: new Date().toISOString() })) } })
  }

  function trackExamSubjects() {
    setData((current) => ({
      ...current,
      trackedExamIds: [...new Set([...current.trackedExamIds, ...subjectExamIds])],
      trackedExamIdsUpdatedAt: new Date().toISOString(),
    }))
    toast.success(`${subjectExamIds.length} exam${subjectExamIds.length === 1 ? "" : "s"} added`)
  }

  async function importData(file: File) {
    const owner = recoveryOwner
    try {
      if (file.size > 50 * 1024 * 1024) throw new Error("Choose a backup smaller than 50 MB.")
      const text = await file.text()
      if (recoveryOwnerRef.current !== owner) throw new Error("The account changed. Choose the file again.")
      const parsed: unknown = JSON.parse(text)
      if (parsed && typeof parsed === "object" && "format" in parsed && parsed.format === "focal-recovery") {
        if (!recoveryOwner || recoveryOwnerRef.current !== recoveryOwner) throw new Error("Sign in before importing an account recovery backup.")
        const entry = validateRecovery(parsed)
        await saveRecovery(recoveryOwner, "backup", "Imported backup", entry.data, entry.sessions)
        window.dispatchEvent(new Event("focal:recovery-changed"))
        toast.success("Backup imported", { description: "Use Preview restore under Dated backups to choose what to recover." })
      } else { pendingImportOwner.current = owner; setPendingImport(parseAppDataFile(text)) }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not import this file.")
    }
  }

  async function restoreRecovery(entry: RecoveryEntry, replace: boolean) {
    const owner = recoveryOwner
    if (!owner || entry.owner !== owner) throw new Error("This recovery copy belongs to a different account.")
    const saved = validateRecovery(entry)
    await recovery.backup("Before recovery restore")
    if (recoveryOwnerRef.current !== owner) throw new Error("The account changed. Reopen recovery before restoring.")
    for (const session of recoverySessionCandidates(saved, studySessionSync.sessions)) {
      if (recoveryOwnerRef.current !== owner) throw new Error("The account changed. Recovery stopped; reopen it to continue.")
      await studySessionSync.restore(session, saved.sessionIds[session.id], saved.createdAt)
    }
    if (recoveryOwnerRef.current !== owner) throw new Error("The account changed. Reopen recovery before restoring.")
    setData((current) => replace ? replacementData(saved.data, current, canonicalNow().toISOString()) : restoreMissing(current, saved.data, canonicalNow().toISOString()))
  }

  function planWeeklyTasks(drafts: TaskDraft[]) {
    const next = ops.addPlannedTasks(data, drafts.filter((draft) => activeSubject(draft.subject)))
    const entries = next.learning.tasks.slice(data.learning.tasks.length).map((task) => ({ task }))
    if (entries.length) setPendingPlan({ title: "Preview review tasks", entries })
    else toast("Those tasks are already on your calendar.")
  }

  // One subject picker: the mobile top bar and, on desktop, a quiet control above the page heading.
  const allSubjectsLabel = completedSubjects.length && view !== "subjects" ? "All current subjects" : "All subjects"
  const subjectMenu = showSubjectMenu && (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="sm" aria-label={`Subject: ${subjectScoped ? subjectValue : allSubjectsLabel}`} className="min-w-0 shrink text-muted-foreground" />}>
        {subjectScoped && activeSubject(subjectValue) && <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: subjectColor(studySubjectId(subjectValue)) }} />}
        <span className="truncate" title={subjectScoped ? subjectValue : undefined}>{subjectScoped ? subjectValue : allSubjectsLabel}</span>
        {subjectScoped && !activeSubject(subjectValue) && <span className="text-xs">Completed</span>}
        <ChevronDown aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-[60dvh] w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Subject</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={subjectScoped ? subjectValue : "all"} onValueChange={(value) => chooseSubject(value as string)}>
            <DropdownMenuRadioItem value="all" className="max-lg:min-h-10">{allSubjectsLabel}</DropdownMenuRadioItem>
            {mySubjects.map((subject) => <DropdownMenuRadioItem key={subject} value={subject} className="max-lg:min-h-10">{subject}</DropdownMenuRadioItem>)}
            {completedSubjects.length > 0 && <><DropdownMenuSeparator /><DropdownMenuLabel>Completed</DropdownMenuLabel></>}
            {completedSubjects.map((subject) => (
              <DropdownMenuRadioItem key={subject} value={subjectOptions.find((name) => sameStudySubject(name, subject)) ?? subject} className="text-muted-foreground max-lg:min-h-10">
                {subject} · {data.subjectCompletionYears[subject]}
              </DropdownMenuRadioItem>
            ))}
            {otherSubjects.length > 0 && <><DropdownMenuSeparator /><DropdownMenuLabel>Other subjects</DropdownMenuLabel></>}
            {otherSubjects.map((subject) => <DropdownMenuRadioItem key={subject} value={subject} className="max-lg:min-h-10">{subject}</DropdownMenuRadioItem>)}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  function runOverviewAction(action: OverviewAction) {
    const subject = action.subject && pageSubjects.includes(action.subject) ? action.subject : undefined
    if (action.kind === "review") return openMistakeQueue(subject ?? (subjectScoped ? selectedSubject : "all"))
    if (action.kind === "focus") return startFocus(subject, action.intent ?? "")
    if (subject) chooseSubject(subject)
    if (action.view) setView(action.view)
  }

  return (
    <MotionConfig reducedMotion="user">
    <RoutineContext.Provider value={{ rows: routines, current: routine, open: openRoutine, save: saveViews }}>
    <AIOverviewContext.Provider value={{ userId: sync.status === "sign-in-required" ? undefined : sync.user?.id, onAction: runOverviewAction }}>
    <SidebarProvider keyboardShortcut={!embedded} className={embedded ? "min-h-0" : undefined} defaultOpen={loadSidebarOpen(typeof document === "undefined" ? null : document.cookie)}>
      <a href="#main-content" className="fixed left-2 top-2 z-50 -translate-y-20 rounded-md bg-background px-3 py-2 text-sm shadow focus:translate-y-0">Skip to content</a>
      {!embedded && <AppSidebar
        view={navView}
        dueMistakes={allDueMistakeCount}
        plannedTasks={dueStudyTaskCount}
        user={sync.user}
        syncStatus={sync.status}
        sessions={view === "focus" && timerMode === "focus" ? studySessionSync.sessions.filter((session) => session.kind !== "focus") : studySessionSync.sessions}
        onViewChange={setView}
        onSignOut={() => { void sync.signOut().catch((error: unknown) => { toast.error(error instanceof Error ? error.message : "Could not sign out.") }) }}
        onRetrySync={sync.retry}
        onControlSession={studySessionSync.control}
        onCommand={runCommand}
        commandOpen={commandOpen}
        onCommandOpenChange={setCommandOpen}
      />}
      <SidebarInset className="min-w-0">
        {/* Mobile: one compact row that scrolls away; the negative sticky top keeps only its safe-area padding pinned,
            and being sticky at the top edge makes iOS Safari tint the status bar from it instead of blurring it. */}
        {!embedded && !import.meta.env.VITE_DESKTOP && <header className="mobile-app-header sticky -top-11 z-20 flex h-11 shrink-0 items-center gap-1 bg-background pr-2 pl-4 lg:hidden">
          <span className="flex min-w-0 items-center gap-2 truncate font-heading text-lg tracking-tight">{navView === "today" ? <><FocalMark className="size-7 text-primary" />Focal</> : ALL_NAVIGATION.find((item) => item.id === navView)?.label}</span>
          {showSubjectMenu && subjectMenu}
          <OfflineChip status={sync.status} />
          <Button variant="ghost" size="icon" aria-label="Friends" aria-current={navView === "friends" ? "page" : undefined} className={`ml-auto ${navView === "friends" ? "text-foreground" : "text-muted-foreground"}`} onClick={() => setView("friends")}><UsersRound aria-hidden /></Button>
          <Button variant="ghost" size="icon" aria-label="Search or add" aria-haspopup="dialog" aria-expanded={commandOpen} className="text-muted-foreground" onClick={() => setCommandOpen(true)}><Search aria-hidden /></Button>
        </header>}
        {embedded && <nav aria-label="Exam tools" className="flex flex-wrap gap-1 border-b px-4 py-2">
          {ALL_NAVIGATION.toSorted((a, b) => Number(b.id === "exams") - Number(a.id === "exams")).map((item) => <Button key={item.id} size="sm" variant={view === item.id ? "secondary" : "ghost"} aria-current={view === item.id ? "page" : undefined} onClick={() => setView(item.id)}>{item.id === "exams" ? "Overview" : item.id === "settings" ? "Exam settings" : item.id === "focus" ? "Timed paper" : item.label}</Button>)}
          <span role="status" className="ml-auto self-center text-xs text-muted-foreground">{sync.status === "synced" ? "Synced" : sync.status === "syncing" ? "Syncing…" : sync.status === "error" ? "Sync failed" : "Saved locally"}</span>
        </nav>}
        <main id="main-content" data-view={view} aria-busy={navView !== view} tabIndex={-1} className="w-full min-w-0 outline-none px-4 pt-4 pb-[max(calc(1.5rem+var(--mobile-tabbar)),env(safe-area-inset-bottom))] sm:px-6 sm:pt-6 lg:px-8 lg:py-8">
          {sync.status === "sign-in-required" && view !== "settings" ? <div role="status" className="mb-6 flex flex-wrap items-center gap-3 rounded-md border border-destructive/30 bg-destructive/5 p-4 text-sm">
            <p className="min-w-0 flex-1">Your Focal session expired. Don’t worry, your work stays safe on this device until you sign back in.</p>
            <Button size="sm" onClick={() => setView("settings", "account")}>Sign in again</Button>
          </div> : null}
          {pendingPlan && <PlanPreview plan={pendingPlan} source={planSource} onCancel={() => setPendingPlan(null)} onApply={async (entries) => {
            if (await applyPlan(entries)) {
              setPendingPlan(null)
              if (pendingPlan.showCalendar) setView("calendar")
            }
          }} />}
          <AlertDialog open={pendingImport !== null} onOpenChange={(open) => { if (!open && !importing) setPendingImport(null) }}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Replace your current data?</AlertDialogTitle>
                <AlertDialogDescription>{pendingImport && `This will replace your app data with ${count(pendingImport.attempts.length, "exam")}, ${count(pendingImport.sacRecords.length, "SAC")}, and ${count(pendingImport.mistakes.length, "mistake")}. We’ll save a dated safety backup first. Study sessions stay separate, and live timers won’t be restarted.`}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={importing}>Cancel</AlertDialogCancel>
                <Button disabled={importing} onClick={async () => {
                  if (!pendingImport) return
                  setImporting(true)
                  try {
                    if (pendingImportOwner.current !== recoveryOwnerRef.current) throw new Error("The account changed. Choose the file again.")
                    await recovery.backup("Before importing replacement data")
                    const previous = data
                    setData((current) => replacementData(pendingImport, current))
                    setPendingImport(null)
                    toast.success("Focal data imported", { duration: 8000, action: { label: "Undo", onClick: () => { if (pendingImportOwner.current === recoveryOwnerRef.current) setData((current) => replacementData(previous, current)) } } })
                  } catch (error) { toast.error(error instanceof Error ? error.message : "Couldn’t save a safety backup, so your data hasn’t been replaced.") }
                  finally { setImporting(false) }
                }}>{importing ? "Saving backup…" : "Back up and replace"}</Button>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <Dialog open={pastStudyId !== null} onOpenChange={(open) => { if (!open) requestClosePastStudy() }}>
            <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
              <DialogHeader><DialogTitle>Log past study</DialogTitle><DialogDescription>{sync.user ? "Add study you’ve already done so it counts toward your shared study history." : "Saved in this browser only. Sign in first if you want this synced across your devices."}</DialogDescription></DialogHeader>
              {pastStudyId && <Suspense fallback={PAGE_LOADING}><PastStudyForm key={pastStudyId} subjects={studySubjectOptions(selectedSubject === "all" ? [...currentWork.subjects, ...currentReferences.map((reference) => reference.studyName)] : [selectedSubject])} onCancel={requestClosePastStudy} onStatusChange={reportPastStudyStatus} onSave={async (entry) => {
                await studySessionSync.log(entry, pastStudyId)
                closePastStudy()
                toast.success("Study logged")
              }} /></Suspense>}
            </DialogContent>
          </Dialog>
          <DiscardChangesDialog open={confirmingPastStudyClose} onKeep={() => setConfirmingPastStudyClose(false)} onDiscard={() => { if (!pastStudyStatus.current.busy) closePastStudy() }} />
          
          <p role="status" className="sr-only">{ALL_NAVIGATION.find((item) => item.id === view)?.label}</p>
          {!embedded && !IS_PREVIEW && <Nudges sessions={studySessionSync.sessions} active={guide === null && (view === "today" || view === "focus" && timerMode === "focus")}
            account={notificationUserId ? "signed-in" : sync.status === "signed-out" ? "guest" : null}
            onSetUp={() => notificationUserId ? setView("settings", "notifications") : setView("settings", "account", "?returnTo=notifications")} />}
          {data.activeExamTimer && view !== "focus" ? (
            <Alert className="mb-6">
              <AlertTitle>{data.activeExamTimer.pausedAt !== undefined ? "Saved exam" : "Exam in progress"} · {data.activeExamTimer.title}</AlertTitle>
              <AlertDescription><span>{data.activeExamTimer.paper || data.activeExamTimer.subject} · {count(data.activeExamTimer.workspaceItems?.filter((item) => item.status === "done").length ?? 0, "question")} done · {count(data.activeExamTimer.marks, "mark")}</span><span role="status">{examSaveStatus}</span></AlertDescription>
              <div className="mt-2 flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => { setTimerMode("exam"); setView("focus") }}>{data.activeExamTimer.pausedAt !== undefined ? "Open saved exam" : "Return to exam"}</Button>{examSyncAction ? <Button size="sm" variant="outline" onClick={examSyncAction.onClick}>{examSyncAction.label}</Button> : null}</div>
            </Alert>
          ) : null}
          {referenceLoadFailed ? (
            <Alert className="mb-6" variant="destructive">
              <AlertCircle />
              <AlertTitle>Some reference data failed to load</AlertTitle>
              <AlertDescription>
                Official VCAA comparisons, exam resources, or scaling data may be unavailable. Your own records are unaffected.
              </AlertDescription>
              <Button size="sm" variant="outline" onClick={reloadReferences}>Retry</Button>
            </Alert>
          ) : null}
          {recordId && (view === "exams" && !editingAttempt || view === "mistakes" && !editingMistake) ? <Alert><AlertTitle>Record unavailable</AlertTitle><AlertDescription>This record is not on this device. Check your account and sync status.</AlertDescription><Button variant="outline" onClick={closeRecord}>Back to {view === "exams" ? "practice" : "mistakes"}</Button></Alert> : null}
          {/* Outside the keyed page, so a transition holds the current page until the next chunk is ready instead of flashing the loader. */}
          <Suspense fallback={PAGE_LOADING}>
          <PageHeaderControl.Provider value={subjectMenu}>
          {/* Cards and the page header inherit these labels, so every page staggers in without per-page code. */}
          <motion.div key={`${view}:${new URLSearchParams(routeSearch).get("routine") ?? ""}:${pageVersion}:${subjectScoped && view !== "mistakes" && view !== "library" ? selectedSubject : "all"}`} variants={pageVariants} initial="initial" animate="animate">
          {view === "exams" ? (
            <ExamsPage
              studies={pageStudies}
              onImportMistakes={importMistakes}
              scopedSubject={subjectScoped ? selectedSubject : undefined}
                data={pageData}
                references={pageReferences}
                comparisonYear={comparisonYear}
                onComparisonYearChange={setComparisonYear}
                timetable={pageTimetable}
                storageUserId={sync.user?.id}
                onLogExam={openNewExam}
                onLogMistakeForLatest={logMistakeForLatest}
                onOpenMistakes={() => openMistakeQueue(selectedSubject)}
                onOpenLibrary={() => setView("library")}
                onOpenDifficulty={() => setView("settings", "difficulty")}
                onOpenCalendar={() => setView("calendar")}
                onOpenTracker={() => setTrackerOpen(true)}
                onEditExam={(attempt) => openRecord("exams", attempt.id)}
                onAddMistake={openNewMistake}
                onReviewMissedQuestions={(attempt) => setSheet({ kind: "marking", attemptId: attempt.id })}
                onDeleteExam={deleteAttempt}
              />
          ) : null}
          {view === "today" ? <TodayPage adding={quickDialog === "task"} setAdding={(open) => setQuickDialog(open ? "task" : null)} now={now.getTime()} data={currentWork} sessions={currentSessions} timetable={currentTimetable} dueMistakes={allDueMistakeCount} onNavigate={(next) => { startTransition(() => { if (next === "exams") chooseSubject("all"); setView(next) }) }} onStartFocus={(subject, intent, id) => startFocus(subject, intent, id, true)} onOpenAttempt={(id) => openRecord("exams", id)} onOpenSac={openSac} onChange={saveCurrentLearning} subjects={currentWork.subjects} onReview={() => openMistakeQueue()} onEventsChange={saveEvents} onOpenEvent={(id) => { setCalendarEventId(id); setView("calendar") }} /> : null}
          {view === "subjects" ? <SubjectOverview scalingReferences={scalingReferences} scalingStatus={scalingStatus} onLogExam={openNewExam} subjects={mySubjects} manager={subjectManager} showCompleted={new URLSearchParams(routeSearch).get("status") === "completed"} onShowCompleted={(show) => setRouteSearch(show ? "?status=completed" : "")} onManage={() => setView("settings", "subjects")} onChoose={chooseSubject} subject={selectedSubject} data={pageData} now={now} dueMistakes={dueMistakeCount} onNavigate={setView} onOpenSkills={openSkills} onReview={() => openMistakeQueue(selectedSubject)} onOpenSac={openSac} onOpenAttempt={(id) => openRecord("exams", id)} /> : null}
          {view === "timetable" ? <ClassTimetablePage config={data.classTimetable} subjects={currentWork.subjects} activeSubject={activeSubject} onChange={saveClassTimetable} /> : null}
          {view === "calendar" ? <CalendarPage initialEventId={calendarEventId} onInitialEventOpened={() => setCalendarEventId(undefined)} tool={quickDialog} setTool={setQuickDialog} onExport={exportCalendar} onAutoPlan={() => planAdaptively()} data={currentWork} subjects={currentWork.subjects} onPlanSessions={studySessionSync.plan} onLogStudy={(entry) => studySessionSync.log(entry, crypto.randomUUID())} onEditSession={studySessionSync.edit} onMergeSessions={studySessionSync.merge} onRemoveSession={removeStudySession} onConvertSession={async (session, events) => {
            // Persist the replacement before queuing deletion, so a failed conversion retains the study.
            const current = latestData.current
            const next = { ...current, events: [...current.events.filter((item) => !events.some((event) => event.id === item.id)), ...events] }
            if (!saveAppData(next)) throw new Error("The events could not be saved on this device. Your study session has been kept. Free some storage and retry conversion.")
            latestData.current = next
            setData(next)
            try { await removeStudySession(session) }
            catch (error) { throw new Error(`Events saved, but the study session could not be removed. Retry conversion to finish. ${error instanceof Error ? error.message : ""}`) }
          }} classTimetable={data.classTimetable} onClassTimetableChange={saveClassTimetable} onHolidayChange={saveHoliday} onEventsChange={saveEvents} onOpenTimetable={() => setView("timetable")} sessions={currentSessions} timetable={currentTimetable} onChange={saveCurrentLearning} onNavigate={setView} onOpenSac={openSac} onStartFocus={startFocus} /> : null}
          {view === "progress" ? <ProgressPage subject={subjectScoped ? selectedSubject : undefined} sessions={studySessionSync.sessions} data={pageData} activeSubjects={currentWork.subjects} onPlan={planWeeklyTasks} onLogExam={openNewExam} onNewSession={() => setView("focus")} /> : null}
          {view === "focus" ? <StudyTimerPage settingsOpen={quickDialog === "presets"} setSettingsOpen={(open) => setQuickDialog(open ? "presets" : null)} embedded={embedded} subjects={pageSubjects} preferredSubjects={currentWork.subjects} mode={timerMode} onModeChange={(mode) => { setTimerMode(mode); setRouteSearch(mode === "exam" ? "?timer=exam" : "") }} focusPreset={focusPreset} onPresetUsed={() => setFocusPreset(undefined)} company={notificationUserId ? <FriendStudySessions key={notificationUserId} compact userId={notificationUserId} onOpenTimer={openFriendsTimer} onOpenFriends={() => setView("friends")} /> : undefined} sessions={currentSessions} onFocusSessionChange={queueFocusSession} onControlSession={studySessionSync.control} plannedActions={{ ...studySessionSync, remove: removeStudySession }} events={currentWork.events} classTimetable={currentWork.classTimetable} onStartFocus={startFocus} exam={{ onOpenLibrary: () => setView("library"), activeSubject, progression: data.examProgression, onProgressionChange: saveExamProgression, attempts: currentWork.attempts, references: currentReferences, studies: currentStudies, preferredSubjects: currentWork.subjects, initialExam: savedView?.kind === "paper" ? savedView : timerPreset, activeSession: data.activeExamTimer, saveStatus: examSaveStatus, syncAction: examSyncAction, onLeave: () => { setTimerMode("focus"); setRouteSearch("") }, onSessionChange: saveActiveExamTimer, onSave: (attempt) => { setTimerPreset(null); saveTimedAttempt(attempt) } }} /> : null}
          {view === "stoplight" ? <StoplightPage onPlan={planAdaptively} onRelatedMistakes={openMistakeQueue} data={pageData} subjects={pageSubjects} scopedSubject={subjectScoped ? selectedSubject : undefined} now={now} filterQuery={new URLSearchParams(routeSearch).get("filter")} onFilterChange={(filter) => setRouteSearch(skillFilterSearch(filter))} onChange={saveSubjectLearning} onApplyLinks={applyLinks} /> : null}
          {view === "goals" ? <GoalsPage data={pageData} atarData={data} references={references} subjects={pageSubjects} onChange={saveSubjectLearning} scopedSubject={subjectScoped ? selectedSubject : undefined} onPlanGoal={planGoal} scalingReferences={scalingStatus === "ready" ? scalingReferences : undefined} /> : null}
          {view === "mistakes" ? <MistakesPage now={now} tool={quickDialog} setTool={setQuickDialog} onSaveLearning={saveSubjectLearning} key={routeSearch} initialStatus={new URLSearchParams(routeSearch).get("status")} skillId={new URLSearchParams(routeSearch).get("skill")} workspaceSubject={subjectScoped ? selectedSubject : undefined} subjects={mistakeSubjects} onSubjectChange={(subject, tab) => { setMistakesSubject(subject); setRouteSearch(`?${new URLSearchParams({ subject, ...(tab && tab !== "browse" ? { status: tab } : {}) })}`) }} onSaveReviewPreferences={saveReviewPreferences} onReduceReviews={(days, target) => {
            setData((current) => {
              const now = Date.now()
              const next = ops.postponeReviews(current, days, target, now, subjectScoped ? subjectWorkspace(current, selectedSubject).mistakes : currentSubjectWork(current).mistakes)
              return { ...next, mistakeReviewPreferences: { ...normalizeMistakeReviewPreferences(current.mistakeReviewPreferences), lighterUntil: new Date(mistakeReviewDayStart(now, days)).toISOString(), lighterDailyTarget: target, updatedAt: new Date(now).toISOString() } }
            })
            toast.success("Lighter review period started")
          }} data={pageData} studies={pageStudies} onLog={() => openNewMistake()} onEdit={(mistake) => openRecord("mistakes", mistake.id)} onReview={reviewMistake} onUndoReview={undoMistakeReview} onToggleSuspend={toggleMistakeSuspension} onSetSuspended={setMistakesSuspended} onDelete={deleteMistake} onImportMistakes={importMistakes} onApplyAutofills={applyAutofills} onApplyMergePlan={applyMistakeMergePlan} onApplyEdits={applyBulkEdits} onSaveInsights={(mistakeInsights) => setData((current) => ({ ...current, mistakeInsights: { ...mistakeInsights, subject: subjectScoped ? selectedSubject : undefined } }))} onSaveAlternativeDeck={(deck) => setData((current) => {
            const scopedIds = new Set(pageData.mistakes.map((mistake) => mistake.id))
            return { ...current, alternativeMistakeDeck: { ...deck, cards: [...(current.alternativeMistakeDeck?.cards ?? []).filter((card) => !scopedIds.has(card.sourceMistakeId)), ...deck.cards] } }
          })} /> : null}
          {view === "sacs" ? <SacPage openTimerRequest={sacTimerRequest} scopedSubject={subjectScoped ? selectedSubject : undefined} records={pageData.sacRecords} subjects={pageSubjects} preferredSubjects={pageData.subjects} activeTimer={data.activeSacTimer} onTimerChange={saveActiveSacTimer} onSave={saveSac} onDelete={deleteSac} /> : null}
          {view === "library" ? <>{referencesLoading ? PAGE_LOADING : <ExamLibrary selectedSubject={selectedSubject} onSubjectChange={chooseSubject} key={sync.user?.id ?? "guest"} storageUserId={sync.user?.id} selectedPaperId={recordId} onSelectPaper={(id) => openRecord("library", id)} onClosePaper={closeRecord} references={references} studies={recordId || !activeSubject(selectedSubject) ? resourceStudies : currentStudies} attempts={data.attempts} completedExamIds={data.completedExamIds} generatedAt={resourcesGeneratedAt ?? referencesGeneratedAt} preferredSubjects={pageData.subjects} onToggleCompleted={toggleCompletedExam} onStart={(preset) => { setTimerPreset(preset); setTimerMode("exam"); setView("focus", undefined, "?timer=exam") }} onLogMark={(paper) => setSheet({ kind: "exam", paper })} onCompare={openVcaaComparison} events={data.events} examTimetable={timetable} onPlanPapers={planPapers} askSubjects={!data.subjects.length && !data.completedSubjects.length && ["unconfigured", "signed-out", "synced"].includes(sync.status)} availableSubjects={availableSubjects} onSubjectsChange={saveSubjects} />}</> : null}
          {view === "predictor" ? <>{referencesStatus === "loading" || scalingStatus === "loading" ? PAGE_LOADING : <StudyScorePredictor data={pageData} references={pageReferences} scalingReferences={scalingReferences} onLogExam={openNewExam} onOpenAtar={() => setView("atar")} />}</> : null}
          {view === "atar" ? <>{referencesStatus === "loading" || scalingStatus === "loading" ? PAGE_LOADING : <AtarEstimator onLogPractice={openNewExam} data={data} references={references} scalingReferences={scalingReferences} savedEstimates={data.atarEstimates} onSaveEstimate={saveAtarEstimate} onDeleteEstimate={deleteAtarEstimate} onTargetChange={setAtarTarget} onLockScore={(subject, score) => setData((current) => setSubjectStudyScore(current, subject, score))} />}</> : null}
          {view === "vcaa" ? <>{referencesLoading ? PAGE_LOADING : <VcaaExplorer key={vcaaSelection?.key ?? "vcaa-default"} references={currentReferences} attempts={currentWork.attempts} preferredSubjects={subjectScoped ? [selectedSubject, ...currentWork.subjects] : currentWork.subjects} studies={currentStudies} initialSelection={vcaaSelection} onOpenLibrary={(subject) => { chooseSubject(subject); setView("library") }} onStart={(preset) => { setTimerPreset(preset); setTimerMode("exam"); setView("focus", undefined, "?timer=exam") }} />}</> : null}
          {view === "friends" ? <FriendsPage key={`${sync.user?.id}:${sync.status === "sign-in-required"}`} signedIn={Boolean(sync.user) && sync.status !== "sign-in-required"} userId={sync.user?.id} sessions={studySessionSync.sessions} onSignIn={() => setView("settings", "account", "?returnTo=friends")} onJoin={openFriendsTimer} /> : null}
          {view === "settings" ? <SettingsPage onSaveReviewPreferences={saveReviewPreferences} onTryTool={(tool) => { if (tool === "focus") setTimerMode("focus"); setView(tool) }} controlRequest={controlRequest} search={routeSearch} onCommand={runCommand} section={recordId ?? null} onSection={(id, returnTo) => setView("settings", id ?? undefined, returnTo ? `?returnTo=${returnTo}` : "")} sync={sync} manager={subjectManager} onOpenSubject={(name) => startTransition(() => { chooseSubject(name); setView("subjects") })} providers={[...new Set(data.attempts.map((attempt) => attempt.provider))]} examDifficulty={data.examDifficulty} onSubjectsChange={saveSubjects} onExamDifficultyChange={saveExamDifficulty} onExport={() => { void Promise.resolve(downloadAppData(data)).then((saved) => { if (saved) toast.success("Backup exported") }, (error: unknown) => toast.error(error instanceof Error ? error.message : "Could not export your data.")) }} onImport={importData} onReplayOnboarding={() => setGuide("onboarding")} studySessions={studySessionSync.sessions.filter((session) => !isDeleted(session)).length} onStartTour={startTour} recovery={<RecoveryPanel key={recoveryOwner ?? "unavailable"} owner={recoveryOwner} data={data} sessions={studySessionSync.sessions} error={recovery.error} onBackup={() => recovery.backup()} onRestore={restoreRecovery} />} /> : null}
          </motion.div>
          </PageHeaderControl.Provider>
          </Suspense>
        </main>
        {!embedded && !import.meta.env.VITE_DESKTOP && <MobileTabBar onReview={() => openMistakeQueue()} view={navView} dueMistakes={allDueMistakeCount} plannedTasks={dueStudyTaskCount} onViewChange={setView} />}
      </SidebarInset>
      {(sheet?.kind === "exam" || view === "exams" && recordId && editingAttempt) && !markingAttempt ? (
        <Suspense fallback={null}>
          <ExamSheet key={editingAttempt?.id ?? (sheet?.kind === "exam" && sheet.paper ? `${sheet.paper.subject}:${sheet.paper.provider}:${sheet.paper.examYear}:${sheet.paper.paper}` : "new")} attempts={data.attempts} references={editingAttempt || !activeSubject(selectedSubject) ? references : currentReferences} preferredSubjects={workspace.subjects} comparisonYear={comparisonYear} initialAttempt={editingAttempt} initialPaper={sheet?.kind === "exam" ? sheet.paper : undefined} onOpenChange={(open) => { if (!open) { closeSheet("exam"); closeRecord() } }} onSave={saveAttempt} />
        </Suspense>
      ) : null}
      {sheet?.kind === "mistake" || view === "mistakes" && recordId && editingMistake ? (
        <Suspense fallback={null}>
          <MistakeSheet key={editingMistake?.id ?? "new"} open initialSubject={selectedSubject === "all" ? undefined : selectedSubject} attempts={editingMistake ? data.attempts : workspace.attempts} studies={editingMistake ? resourceStudies : pageStudies} initialAttemptId={sheet?.kind === "mistake" ? sheet.attemptId : null} initialMistake={editingMistake} storageUserId={sync.user?.id} items={(editingMistake ? data : pageData).learning.curriculumAreas.filter((item) => !item.archivedAt)} onOpenChange={(open) => { if (!open) { closeSheet("mistake"); closeRecord() } }} onSave={saveMistake} />
        </Suspense>
      ) : null}
      {markingAttempt ? <Suspense fallback={null}><MarkingMistakesDialog key={markingAttempt.id} attempt={markingAttempt} results={unloggedMistakes(markingAttempt, data.mistakes)} onClose={() => { closeRecord(); closeSheet("marking") }} onSave={(mistakes) => {
        const { attempts, mistakes: loggedMistakes } = latestData.current
        const attempt = attempts.find((item) => item.id === markingAttempt.id)
        if (!attempt) throw new Error("This exam is no longer available. Your notes have not been saved.")
        const allowed = new Map(unloggedMistakes(attempt, loggedMistakes).map((result) => [result.label, result]))
        const changed = mistakes.find((mistake) => {
          const result = allowed.get(mistake.question)
          return !result || result.maxMarks !== mistake.totalMarks || result.maxMarks - result.marksAwarded !== mistake.marksLost
        })
        if (changed) throw new Error(`${changed.question} was updated or already logged. Deselect it to save the other questions, or reopen this review with the latest marks.`)
        if (mistakes.length) {
          importMistakes(mistakes)
          const demoted = demoteGreens(data.learning, mistakes)
          if (demoted.previous.length) { saveLearning((current) => demoteGreens(current, mistakes).learning); notifyDemoted(demoted.previous) }
        }
        closeRecord()
        closeSheet("marking")
        if (mistakes.length) toast.success("Mistakes ready to review", { action: { label: "Review now", onClick: () => openMistakeQueue(markingAttempt.subject) } })
      }} /></Suspense> : null}
      {sheet?.kind === "sac" ? <Suspense fallback={null}><SacSheet open subjects={pageSubjects} preferredSubjects={pageData.subjects} initialRecord={sheet.record} onOpenChange={(open) => { if (!open) closeSheet("sac") }} onSave={saveSac} /></Suspense> : null}
      {trackerOpen && timetable ? (
        <Suspense fallback={null}>
        <ExamPicker
          open={trackerOpen}
          onOpenChange={setTrackerOpen}
          entries={pageTimetable?.exams ?? []}
          trackedIds={data.trackedExamIds}
          onToggle={toggleTrackedExam}
          onClearAll={clearTrackedExams}
          onTrackSubjects={trackExamSubjects}
          subjectMatchCount={subjectExamIds.length}
          trackedCount={data.trackedExamIds.filter((id) => pageTimetable?.exams.some((exam) => exam.id === id)).length}
        />
        </Suspense>
      ) : null}
      {guide === "tour" ? <Suspense fallback={null}><AppTour view={view} onNavigate={setView} onClose={() => setGuide(null)} /></Suspense> : null}
      {guide === "onboarding" && !sync.passwordRecovery ? <Suspense fallback={null}><OnboardingDialog canSignIn={sync.configured} manager={subjectManager} signedIn={Boolean(sync.user)} onSubjectsChange={saveSubjects} onFinish={finishOnboarding} /></Suspense> : null}
      {!embedded && <Toaster position="bottom-right" offset={{ bottom: "calc(var(--mobile-tabbar) + var(--keyboard-inset) + 1.5rem)" }} mobileOffset={{ bottom: "calc(var(--mobile-tabbar) + var(--keyboard-inset) + 0.75rem)" }} />}
    </SidebarProvider>
    </AIOverviewContext.Provider>
    </RoutineContext.Provider>
    </MotionConfig>
  )
}
