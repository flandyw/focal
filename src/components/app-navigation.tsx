import { Fragment, lazy, Suspense, useEffect, useState } from "react"
import { Sun, ArrowUpRight, Calculator, LayoutGrid, MoreHorizontal, FileText, BookOpen, CalendarDays, CalendarRange, ChartColumn, ChartNoAxesCombined, ChevronDown, CircleUserRound, GraduationCap, Layers, Library, ListChecks, MessageSquare, Plus, Search, Settings2, Target, Timer, TrendingUp, Users, UsersRound } from "lucide-react"
import { toast } from "sonner"
import { motion } from "framer-motion"
import { Button } from "./ui/button"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarTrigger,
} from "./ui/sidebar"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "./ui/alert-dialog"
import { useSidebar } from "../hooks/use-sidebar"
import type { AppView } from "../lib/app-view"
import { NAVIGATION_GROUPS, SETTINGS_ITEM } from "../lib/navigation"
import type { useStudySessionSync } from "../lib/study-session-sync"
import { isPaused, isRunning } from "../lib/sync/sessionContract"
import type { SyncStatus } from "../lib/sync"
import { buzz } from "../lib/mobile"
import { cn, count } from "../lib/utils"
import { FocalMark } from "./focal-mark"
import { useAppearance } from "../lib/appearance"
import { indicatorSpring } from "../lib/progress-motion"

/** One highlight shared by every nav item, so switching pages glides it to the new row. */
const navHighlight = (active: boolean) => active ? <motion.span aria-hidden layoutId="nav-active" transition={indicatorSpring} className="absolute inset-0 -z-10 rounded-md bg-sidebar-accent" /> : null

type SessionSync = ReturnType<typeof useStudySessionSync>
const AppCommandMenu = lazy(() => import("./app-command-menu").then((module) => ({ default: module.AppCommandMenu })))
const MobileSearch = lazy(() => import("./app-command-menu").then((module) => ({ default: module.MobileSearch })))

const NAVIGATION_ICONS = {
  today: Sun, subjects: BookOpen, chat: MessageSquare,
  calendar: CalendarDays, exams: FileText, focus: Timer, mistakes: Layers,
  timetable: CalendarRange, sacs: GraduationCap, library: Library,
  progress: ChartNoAxesCombined, stoplight: ListChecks, goals: Target,
  predictor: TrendingUp, atar: Calculator, vcaa: ChartColumn, friends: UsersRound,
}

const MOBILE_TABS = [
  { id: "today", label: "Today" }, { id: "calendar", label: "Calendar" },
  { id: "exams", label: "Practice" }, { id: "focus", label: "Timer" },
] as const

/** Phone-style tab bar for the four daily destinations; everything else stays in the "More" sheet. */
export function MobileTabBar({ view, dueMistakes, plannedTasks, onViewChange }: { view: AppView; dueMistakes: number; plannedTasks: number; onViewChange: (view: AppView) => void }) {
  const { openMobile, setOpenMobile } = useSidebar()
  const inTabs = MOBILE_TABS.some((tab) => tab.id === view)
  const tab = (key: string, label: string, Icon: typeof MoreHorizontal, active: boolean, onClick: () => void, badge = 0, badgeLabel = "due") => (
    <button key={key} type="button" aria-current={active ? "page" : undefined} onClick={onClick}
      className={cn("relative flex min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[0.6875rem] font-medium", active ? "font-semibold text-primary" : "text-muted-foreground")}>
      <Icon aria-hidden className="size-5 shrink-0" strokeWidth={active ? 2.3 : 1.75} />
      <span>{label}</span>
      {badge > 0 ? <span className="absolute top-1 left-1/2 ml-1.5 min-w-4 rounded-full bg-primary px-1 text-center text-[0.625rem] leading-4 font-semibold text-primary-foreground ring-2 ring-card"><span aria-hidden>{badge > 99 ? "99+" : badge}</span><span className="sr-only">{badge} {badgeLabel}</span></span> : null}
    </button>
  )
  return (
    <nav aria-label="Main" className="mobile-tabbar fixed inset-x-0 bottom-0 z-30 border-t bg-card px-[max(0.25rem,env(safe-area-inset-left))] lg:hidden">
      <div className="mx-auto flex h-[4rem] max-w-lg">
      {MOBILE_TABS.map((item) => tab(item.id, item.label, NAVIGATION_ICONS[item.id], !openMobile && view === item.id, () => {
        setOpenMobile(false)
        // Tapping the current tab goes back to its top, as every phone app does.
        if (view === item.id) (import.meta.env.VITE_DESKTOP ? document.getElementById("main-content") : window)?.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })
        else { buzz(); onViewChange(item.id) }
      },
        item.id === "exams" ? dueMistakes : item.id === "today" ? plannedTasks : 0, item.id === "today" ? "planned" : "due"))}
      {tab("more", "More", MoreHorizontal, openMobile || !inTabs, () => { buzz(); setOpenMobile(!openMobile) })}
      </div>
    </nav>
  )
}

/** Minutes actually spent in a sitting: finished segments plus the one in progress. */
function workedLabel(session: SessionSync["sessions"][number]) {
  const minutes = session.segments.reduce((total, segment) => total + (new Date(segment.ended_at ?? Date.now()).getTime() - new Date(segment.started_at).getTime()) / 60_000, 0)
  const rounded = Math.max(0, Math.round(minutes))
  return rounded < 60 ? `${rounded}m` : `${Math.floor(rounded / 60)}h ${rounded % 60}m`
}

function SharedSessions({ sessions, onControl }: { sessions: SessionSync["sessions"]; onControl: SessionSync["control"] }) {
  const [discarding, setDiscarding] = useState<SessionSync["sessions"][number] | null>(null)
  const active = sessions.filter((session) => session.originating_app !== "examtrack" && (isRunning(session) || isPaused(session)))
  if (active.length === 0) return null

  // ponytail: no per-row pending state; the menu closes on click and sync polls the
  // canonical session list. Upgrade path if that latency ever matters: track busy ids.
  // Worked minutes are read at render, so they tick as often as the sync poll does.
  function control(session: SessionSync["sessions"][number], action: "pause" | "resume" | "complete" | "cancel") {
    void onControl(session, action).catch((error: unknown) => {
      toast.error(error instanceof Error ? error.message : "Could not save the session action.")
    })
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger render={<SidebarMenuButton tooltip="Shared study sessions" />}>
            <Users aria-hidden className="opacity-70" strokeWidth={1.5} />
            <span className="group-data-[collapsible=icon]:hidden">Shared sessions</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            {active.map((session, index) => (
              <Fragment key={session.id}>
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="truncate">
                    {session.title || "Study"}
                    <span className="ml-1 text-muted-foreground tabular-nums">{workedLabel(session)}</span>
                  </DropdownMenuLabel>
                  {isPaused(session)
                    ? <DropdownMenuItem onClick={() => control(session, "resume")}>Resume</DropdownMenuItem>
                    : <DropdownMenuItem onClick={() => control(session, "pause")}>Pause</DropdownMenuItem>}
                  <DropdownMenuItem onClick={() => control(session, "complete")}>Finish</DropdownMenuItem>
                  <DropdownMenuItem variant="destructive" onClick={() => setDiscarding(session)}>Discard session</DropdownMenuItem>
                </DropdownMenuGroup>
                {index < active.length - 1 ? <DropdownMenuSeparator /> : null}
              </Fragment>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <AlertDialog open={discarding !== null} onOpenChange={(open) => { if (!open) setDiscarding(null) }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Discard this session?</AlertDialogTitle>
              <AlertDialogDescription>This removes the session’s recorded time across all your devices. Pick Finish instead if you want to keep it.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep session</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={() => { if (discarding) control(discarding, "cancel"); setDiscarding(null) }}>Discard session</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

const SYNC_LABELS: Record<SyncStatus, string> = {
  synced: "Synced with your account",
  syncing: "Syncing…",
  pending: "Waiting to sync",
  error: "Sync ran into a problem. Retry from the account menu",
  restoring: "Restoring your account…",
  reconnecting: "Reconnecting. Your changes are safe on this device",
  "sign-in-required": "Your session expired. Sign in again to keep syncing",
  "signed-out": "Not signed in (saved on this device)",
  unconfigured: "Cloud sync isn’t set up (saved on this device)",
}

function SyncIndicator({ status }: { status: SyncStatus }) {
  return (
    <span
      role="status"
      title={SYNC_LABELS[status]}
      aria-label={SYNC_LABELS[status]}
      className={cn(
        "size-2 shrink-0 rounded-full bg-muted-foreground/40",
        status === "synced" && "bg-success",
        (status === "error" || status === "sign-in-required") && "bg-destructive",
        (status === "syncing" || status === "pending" || status === "restoring" || status === "reconnecting") && "animate-pulse bg-primary",
      )}
    />
  )
}

export function AppSidebar({
  view,
  dueMistakes,
  plannedTasks,
  syncStatus,
  user,
  sessions,
  onViewChange,
  onSignOut,
  onRetrySync,
  onControlSession,
  onLogExam,
  onLogPastStudy,
  onStartExam,
  onLogMistake,
  onSearch,
  commandOpen,
  onCommandOpenChange,
}: {
  view: AppView
  dueMistakes: number
  plannedTasks: number
  syncStatus: SyncStatus
  user: { email?: string } | null
  sessions: SessionSync["sessions"]
  onViewChange: (view: AppView, id?: string) => void
  onSignOut: () => void
  onRetrySync: () => void
  onControlSession: SessionSync["control"]
  onLogExam: () => void
  onLogPastStudy: () => void
  onStartExam: () => void
  onLogMistake: () => void
  onSearch: () => void
  commandOpen: boolean
  onCommandOpenChange: (open: boolean) => void
}) {
  const { isMobile, setOpen, setOpenMobile } = useSidebar()
  const appearance = useAppearance()
  useEffect(() => {
    if (commandOpen && !isMobile) setOpen(true)
  }, [commandOpen, isMobile, setOpen])
  const [commandLoaded, setCommandLoaded] = useState(false)
  if (commandOpen && !commandLoaded) setCommandLoaded(true)
  const accountLabel = user?.email || "Account"
  const accountStatus = syncStatus === "sign-in-required" ? "Sign in again" : syncStatus === "restoring" ? "Restoring account…"
    : syncStatus === "reconnecting" ? "Reconnecting…" : syncStatus === "error" ? "Sync failed" : syncStatus === "syncing" ? "Syncing…"
    : syncStatus === "pending" ? "Changes queued" : user ? "Signed in" : "Not signed in"
  const accountTooltip = `${accountLabel} · ${accountStatus}. Open account menu`

  function navigate(nextView: AppView, id?: string) {
    onViewChange(nextView, id)
    setOpenMobile(false)
  }

  function run(action: () => void) {
    setOpenMobile(false)
    action()
  }

  const searchButton = <Button variant="ghost" aria-label="Search anything" onClick={() => run(onSearch)} className="h-9 justify-start gap-2.5 rounded-md border-sidebar-border bg-card px-3 font-normal text-sidebar-foreground/90 hover:bg-sidebar-accent hover:text-sidebar-foreground/90 group-data-[collapsible=icon]:hidden">
    <Search className="size-4 shrink-0 opacity-70" strokeWidth={1.5} aria-hidden />
    <span className="flex-1 text-left text-[0.8125rem]">Search</span>
    <kbd className="rounded-xs border border-sidebar-border px-1.5 font-sans text-[0.625rem] text-sidebar-foreground/80" aria-hidden>{/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K"}</kbd>
  </Button>

  return (
    <>
    {isMobile && commandLoaded && <Suspense fallback={null}><MobileSearch open={commandOpen} onOpenChange={onCommandOpenChange} icons={NAVIGATION_ICONS} onViewChange={navigate} onLogExam={() => run(onLogExam)} onLogPastStudy={() => run(onLogPastStudy)} onLogMistake={() => run(onLogMistake)} onStartExam={() => run(onStartExam)} /></Suspense>}
    <Sidebar side={appearance.sidebarSide} collapsible="icon" className="focal-navigation">
      <SidebarHeader className="gap-5 px-4 pt-5 pb-1 group-data-[collapsible=icon]:px-2">
        <div className="flex items-center group-data-[collapsible=icon]:justify-center">
          <Button
            variant="ghost"
            className="h-9 min-w-0 flex-1 justify-start gap-2.5 rounded-md px-1 text-left text-sidebar-primary hover:bg-transparent hover:text-sidebar-primary group-data-[collapsible=icon]:hidden"
            aria-label="Focal home"
            onClick={() => navigate("today")}
          >
            <FocalMark className="size-8! shrink-0" />
            <span className="font-heading text-[1.375rem] font-bold tracking-tight text-foreground">Focal</span>
          </Button>
          <SidebarTrigger className="shrink-0 text-sidebar-foreground/80" />
        </div>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger render={<SidebarMenuButton tooltip="Quick add" data-tour="add" className="h-10 gap-2.5 rounded-md border border-sidebar-border bg-card px-3 font-semibold text-foreground shadow-xs" />}>
                <Plus aria-hidden />
                <span className="min-w-0 flex-1 truncate text-left group-data-[collapsible=icon]:hidden">Quick add</span>
                <ChevronDown aria-hidden className="size-3! opacity-60 group-data-[collapsible=icon]:hidden" />
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-52">
                <DropdownMenuItem onClick={() => run(onLogExam)}>Log exam</DropdownMenuItem>
                <DropdownMenuItem onClick={() => run(onLogPastStudy)}>Log past study</DropdownMenuItem>
                <DropdownMenuItem onClick={() => run(onLogMistake)}>Log mistake</DropdownMenuItem>
                <DropdownMenuItem onClick={() => run(onStartExam)}>Start timed paper</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => run(onSearch)}>Search actions</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent className="gap-4 px-4 pt-1.5 pb-3 group-data-[collapsible=icon]:gap-2 group-data-[collapsible=icon]:overflow-y-auto group-data-[collapsible=icon]:px-2">
        {!isMobile && (commandOpen || commandLoaded) ? <Suspense fallback={searchButton}><AppCommandMenu open={commandOpen} onOpenChange={onCommandOpenChange} onViewChange={navigate} onLogExam={() => run(onLogExam)} onLogPastStudy={() => run(onLogPastStudy)} onLogMistake={() => run(onLogMistake)} onStartExam={() => run(onStartExam)} /></Suspense> : searchButton}
        <Button variant="ghost" aria-label="Search anything" onClick={() => { setOpen(true); onSearch() }} className="hidden h-8 rounded-xs text-sidebar-foreground/90 hover:bg-sidebar-accent group-data-[collapsible=icon]:flex"><Search className="size-4 opacity-70" strokeWidth={1.5} aria-hidden /></Button>
        {NAVIGATION_GROUPS.map((group) => {
          const items = [...group.items].filter((item) => !appearance.hiddenLinks.includes(item.id)).sort((a, b) => (appearance.linkOrder.indexOf(a.id) + 1 || 100) - (appearance.linkOrder.indexOf(b.id) + 1 || 100))
          if (!items.length) return null
          if (group.label === "Tools") {
            const active = items.find((item) => item.id === view)
            return <SidebarMenu key={group.label}><SidebarMenuItem>
              <DropdownMenu>
                <DropdownMenuTrigger render={<SidebarMenuButton className="h-9 gap-3 px-3" tooltip="More tools" isActive={!!active} aria-label={active ? `More tools, current page: ${active.label}` : "More tools"} />}>
                  <LayoutGrid aria-hidden /><span className="flex-1 truncate">{active?.label ?? "More tools"}</span><ChevronDown className="size-3.5! group-data-[collapsible=icon]:hidden" aria-hidden />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-52">
                  {items.map((item) => {
                    const Icon = NAVIGATION_ICONS[item.id as keyof typeof NAVIGATION_ICONS]
                    return <DropdownMenuItem key={item.id} data-tour={`nav-${item.id}`} aria-current={view === item.id ? "page" : undefined} onClick={() => navigate(item.id)}><Icon aria-hidden />{item.label}</DropdownMenuItem>
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            </SidebarMenuItem></SidebarMenu>
          }
          return <SidebarGroup className="p-0" key={group.label}>
          {appearance.sidebarLabels && group.label !== "Workspace" ? <SidebarGroupLabel className="mb-1 h-6 px-3 text-[0.6875rem] font-semibold tracking-[0.08em] text-muted-foreground uppercase group-data-[collapsible=icon]:hidden">{group.label}</SidebarGroupLabel> : null}
          <SidebarGroupContent>
            <SidebarMenu>
              {items.map((item) => {
                const Icon = NAVIGATION_ICONS[item.id as keyof typeof NAVIGATION_ICONS]
                return (
                <SidebarMenuItem key={item.id}>
                  <SidebarMenuButton
                    isActive={view === item.id}
                    aria-current={view === item.id ? "page" : undefined}
                    tooltip={item.label}
                    data-tour={`nav-${item.id}`}
                    className="relative isolate h-9 gap-3 rounded-md px-3 font-medium data-active:bg-transparent data-active:font-semibold"
                    onClick={() => navigate(item.id)}
                  >
                    {navHighlight(view === item.id)}
                    <Icon aria-hidden className="size-[1.125rem]! opacity-90" strokeWidth={1.75} />
                    <span>{item.label}</span>
                  </SidebarMenuButton>
                  {item.id === "mistakes" && dueMistakes > 0 ? (
                    <SidebarMenuBadge aria-label={`${count(dueMistakes, "mistake")} due`}>{dueMistakes > 99 ? "99+" : dueMistakes}</SidebarMenuBadge>
                  ) : null}
                  {item.id === "today" && plannedTasks > 0 ? (
                    <SidebarMenuBadge aria-label={`${count(plannedTasks, "study task")} due`}>{plannedTasks > 99 ? "99+" : plannedTasks}</SidebarMenuBadge>
                  ) : null}
                </SidebarMenuItem>
              )})}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>})}
      </SidebarContent>
      <SidebarFooter className="gap-1 border-t border-sidebar-border p-3 group-data-[collapsible=icon]:p-2">
        <SharedSessions sessions={sessions} onControl={onControlSession} />
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton tooltip="Settings" data-tour="settings" className="relative isolate h-9 gap-3 rounded-md px-3 data-active:bg-transparent" isActive={view === "settings"} aria-current={view === "settings" ? "page" : undefined} onClick={() => navigate("settings")}>
              {navHighlight(view === "settings")}
              <Settings2 aria-hidden className="size-[1.125rem]! opacity-90" strokeWidth={1.75} /><span>Settings</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger render={<SidebarMenuButton size="lg" data-tour="account" tooltip={accountTooltip} aria-label={accountTooltip} />}>
                <CircleUserRound aria-hidden className="size-5! text-sidebar-foreground/80" strokeWidth={1.5} />
                <span className="flex min-w-0 flex-col gap-0.5 group-data-[collapsible=icon]:hidden">
                  <span className="truncate">{accountLabel}</span>
                  <span className="flex items-center gap-1.5 text-[0.6875rem] text-muted-foreground"><SyncIndicator status={syncStatus} />{accountStatus}</span>
                </span>
                <ArrowUpRight aria-hidden className="ml-auto size-3.5! opacity-50 group-data-[collapsible=icon]:hidden" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="truncate">{accountLabel}</DropdownMenuLabel>
                  <DropdownMenuItem onClick={() => navigate(SETTINGS_ITEM.id)}>
                    Settings
                  </DropdownMenuItem>
                  {syncStatus === "error" ? <DropdownMenuItem onClick={onRetrySync}>Retry sync</DropdownMenuItem> : null}
                  {user && syncStatus === "sign-in-required" ? <DropdownMenuItem onClick={() => navigate(SETTINGS_ITEM.id, "account")}>Sign in again</DropdownMenuItem> : null}
                  {user
                    ? <DropdownMenuItem variant="destructive" onClick={() => onSignOut()}>Sign out</DropdownMenuItem>
                    : <DropdownMenuItem onClick={() => navigate(SETTINGS_ITEM.id, "account")}>Sign in</DropdownMenuItem>}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
    </>
  )
}
