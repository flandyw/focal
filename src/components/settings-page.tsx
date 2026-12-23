import "./settings-page.css"
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import { useTheme } from "next-themes"
import { toast } from "sonner"
import { ArrowDown, ArrowUp, Bell, ChevronLeft, ChevronRight, Cloud, Compass, Download, ExternalLink, Eye, EyeOff, GraduationCap, LogOut, Plus, RefreshCw, Trash2, Upload, X } from "lucide-react"
import { recoveryCounts } from "../lib/recovery"
import { sameStudySubject } from "../lib/studySubjects"
import { COMMANDS, commandScore, SETTINGS_SECTIONS, type CommandId, type SettingsSectionId } from "../lib/settings-sections"
import { CompletedSubjects, CompletionDialog, type CompletionAction, type SubjectManager } from "./subject-completion"
import { createChatGPTProvider, useChatGPT, type ChatGPTModel } from "../lib/chatgpt-client"
import { AI_ENABLED } from "../lib/host"
import { canPromptInstall, onInstallChange, promptInstall } from "../lib/pwa"
import { readOvernightInstall, saveOvernightInstall, updateActions, useUpdateState } from "../lib/update-store"
import { loadAISettings, saveAISettings, type AISettings, type ReasoningEffort } from "../lib/ai-settings"
import type { useSupabaseSync } from "../lib/sync"
import { ReviewEffects } from "./mistake-practice-hub"
import { validateAttempt, type ExamAttempt, type MistakeReviewPreferences } from "../lib/exam-data"
import { getAttemptPerformance, DEFAULT_PROVIDER_DIFFICULTY, MATHEMATICS_PROVIDER_DIFFICULTY, resolveDifficultySettings, type ExamDifficultySettings } from "../lib/exam-difficulty"
import { ChatGPTConnection } from "./chatgpt-connection"
import { McpTokens } from "./mcp-tokens"
import { GatewaySettings } from "./gateway-settings"
import { AIOverviewSettings } from "./ai-overview-settings"
import { AppearanceSettings } from "./appearance-settings"
import { PushSettings } from "./push-settings"
import { PageHeader } from "./page-header"
import { SubjectCombobox } from "./subject-combobox"
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "./ui/alert-dialog"
import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "./ui/field"
import { Input } from "./ui/input"
import { Label } from "./ui/label"
import { Progress } from "./ui/progress"
import { Switch } from "./ui/switch"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select"
import { VortexAngularSpinLoader } from "./ui/vortex-angular-spin-loader"

const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const satisfies readonly ReasoningEffort[]
const EFFORT_LABELS: Record<(typeof EFFORTS)[number], string> = { low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max" }
const STRENGTHS = { light: ["Light", 1], balanced: ["Balanced", 1.5], strong: ["Strong", 2] } as const

export function SettingsPage({ onSaveReviewPreferences, onTryTool, controlRequest, search, onCommand, sync, manager, onOpenSubject, providers, examDifficulty, onSubjectsChange, onExamDifficultyChange, onExport, onImport, onReplayOnboarding, onStartTour, section, onSection, recovery, studySessions }: {
  recovery: ReactNode
  studySessions: number
  onSaveReviewPreferences: (settings: MistakeReviewPreferences) => void
  onTryTool: (tool: "focus" | "library" | "atar") => void
  controlRequest: number
  search: string
  onCommand: (id: CommandId) => void
  section: string | null
  onSection: (id: SettingsSectionId | null, returnTo?: "ai" | "notifications") => void
  sync: ReturnType<typeof useSupabaseSync>
  manager: SubjectManager
  onOpenSubject: (name: string) => void
  providers: string[]
  examDifficulty?: ExamDifficultySettings
  onSubjectsChange: (subjects: string[]) => void
  onExamDifficultyChange: (settings: ExamDifficultySettings) => void
  onExport: () => void
  onImport: (file: File) => Promise<void>
  onReplayOnboarding: () => void
  onStartTour: () => void
}) {
  const params = new URLSearchParams(search)
  const control = params.get("control")
  const { theme } = useTheme()
  const chatgpt = useChatGPT()
  const update = useUpdateState()
  const signedIn = Boolean(sync.user) && sync.status !== "sign-in-required"
  // null shows the overview list on phones; wider screens always show a section beside it.
  const open = section
  const difficulty = resolveDifficultySettings(examDifficulty)
  const { completedSubjects } = manager.data
  const { current } = manager
  const syncLabel = sync.status === "synced" ? "Synced" : sync.status === "syncing" ? "Syncing"
    : sync.status === "sign-in-required" ? "Sign in again" : sync.status === "reconnecting" || sync.status === "restoring" ? "Reconnecting"
    : sync.status === "pending" ? sync.pendingCount ? `${sync.pendingCount} queued` : "Sync pending" : "Sync failed"

  const summaries: Record<SettingsSectionId, string> = {
    account: !sync.configured ? "Saved on this device" : signedIn ? syncLabel : "Not signed in",
    notifications: "Reminders and timer alerts",
    subjects: current.length || completedSubjects.length ? `${current.length} current · ${completedSubjects.length} completed` : "None added",
    difficulty: difficulty.enabled ? `${STRENGTHS[difficulty.strength][0]} · ${difficulty.providerOrder.length} providers` : "Off",
    appearance: theme === "dark" ? "Dark" : theme === "light" ? "Light" : "Follows system",
    ai: AI_ENABLED && chatgpt.isAuthenticated ? "ChatGPT connected" : "AI overviews",
    app: "Add Focal to your Home Screen",
    updates: update.status === "available" || update.status === "ready" ? `Version ${update.version} available` : `Version ${import.meta.env.VITE_APP_VERSION}`,
    help: "Guided tour and subject setup",
    data: "Export, import, restore",
  }
  const [query, setQuery] = useState("")
  const actions = query.trim() ? COMMANDS.filter((item) => commandScore(item.label, query, item.keywords))
    .sort((a, b) => commandScore(b.label, query, b.keywords) - commandScore(a.label, query, a.keywords)) : []
  const matches = SETTINGS_SECTIONS.filter((item) => commandScore(item.label, query, [item.group, ...item.keywords, summaries[item.id]]))
  const active: SettingsSectionId = sync.passwordRecovery ? "account" : SETTINGS_SECTIONS.find((item) => item.id === open)?.id ?? (sync.configured && !signedIn ? "account" : "subjects")
  const showDetail = Boolean(open || sync.passwordRecovery)
  const activeSection = SETTINGS_SECTIONS.find((item) => item.id === active)!

  // Wait for the new section to mount before focusing it, including after browser Back.
  const previous = useRef(open)
  useEffect(() => {
    const from = previous.current
    previous.current = open
    if (from === open || control || (open && !document.getElementById("settings-back")?.getClientRects().length)) return
    if (open) (import.meta.env.VITE_DESKTOP ? document.getElementById("main-content") : window)?.scrollTo({ top: 0 })
    document.getElementById(open ? "settings-section-title" : `settings-nav-${from}`)?.focus({ preventScroll: Boolean(open) })
  }, [open, control])

  return (
    <div className="@container/settings grid min-w-0 gap-5 lg:gap-6">
      <PageHeader title="Settings"  />
      <div className="grid gap-6 @min-[42rem]/settings:grid-cols-[14rem_minmax(0,1fr)] @min-[42rem]/settings:items-start @min-[60rem]/settings:gap-10">
        <nav aria-label="Settings sections" className={`grid min-w-0 gap-5 @min-[42rem]/settings:sticky @min-[42rem]/settings:top-4 ${showDetail ? "@max-[42rem]/settings:hidden" : ""}`}>
          <Input type="search" aria-label="Find a setting" placeholder="Find a setting" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => {
            if (event.key === "Escape") setQuery("")
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              if (actions[0]) onCommand(actions[0].id)
              else if (matches[0]) onSection(matches[0].id)
            }
          }} />
          {actions.length > 0 && <ul className="grid gap-1">{actions.map(({ id, label, icon: Icon }) => (
            <li key={id}><Button className="h-auto min-h-9 w-full justify-start whitespace-normal text-left" variant="ghost" onClick={() => onCommand(id)}><Icon />{label}</Button></li>
          ))}</ul>}
          {!actions.length && !matches.length ? <p role="status" className="text-sm text-muted-foreground">No matching settings.</p> : null}
          {[...new Set(matches.map((item) => item.group))].map((group) => (
            <div key={group} className="grid gap-1.5">
              <h2 className="px-1 text-xs font-medium text-muted-foreground">{group}</h2>
              <ul className="divide-y overflow-hidden rounded-lg border bg-card @min-[42rem]/settings:divide-none @min-[42rem]/settings:space-y-1 @min-[42rem]/settings:border-none @min-[42rem]/settings:bg-transparent">
                {matches.filter((item) => item.group === group).map(({ id, label, icon: Icon }) => (
                  <li key={id}>
                    <button type="button" aria-current={active === id && showDetail ? "page" : undefined} id={`settings-nav-${id}`} onClick={() => onSection(id)} className={`flex w-full items-center gap-3 px-3 py-2.5 text-left @min-[42rem]/settings:rounded-lg @min-[42rem]/settings:px-2 @min-[42rem]/settings:py-2 outline-none transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transition-none ${active === id ? "@min-[42rem]/settings:bg-accent" : ""}`}>
                      <span className={`grid size-5 shrink-0 place-items-center ${active === id ? "@min-[42rem]/settings:text-primary" : ""} text-muted-foreground`}><Icon className="size-4" aria-hidden /></span>
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate text-sm font-medium ${active === id ? "@min-[42rem]/settings:text-primary" : ""}`}>{label}</span>
                        <span className="block truncate text-xs text-muted-foreground @min-[42rem]/settings:hidden">{summaries[id]}</span>
                      </span>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground @min-[42rem]/settings:hidden" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <p className="px-1 text-xs text-muted-foreground">
            Focal v{import.meta.env.VITE_APP_VERSION} · <span className="font-mono">{import.meta.env.VITE_COMMIT_HASH}</span> · <a href="https://github.com/flandyw/focal" target="_blank" rel="noopener noreferrer" className="rounded-xs underline underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">GitHub</a>
          </p>
        </nav>

        <section className={`min-w-0 w-full max-w-4xl ${showDetail ? "" : "@max-[42rem]/settings:hidden"}`} aria-labelledby="settings-section-title">
          <Button id="settings-back" variant="ghost" size="sm" className="-ml-2 mb-3 text-muted-foreground @min-[42rem]/settings:hidden" onClick={() => onSection(null)}><ChevronLeft />Settings</Button>
          <header className="mb-6">
            <h2 id="settings-section-title" tabIndex={-1} className="font-heading text-2xl font-semibold tracking-tight outline-none">{activeSection.label}</h2>
          </header>
          {active === "account" ? <AccountSection destination={params.get("returnTo")} sync={sync} syncLabel={syncLabel} onExport={onExport} studySessions={studySessions} /> : null}
          {active === "notifications" ? <Panel description="Check what this device can deliver, then choose which alerts to save."><Group padded><PushSettings onSignIn={() => onSection("account", "notifications")} key={sync.status === "sign-in-required" ? "signed-out" : sync.user?.id ?? "signed-out"} userId={sync.status === "sign-in-required" ? undefined : sync.user?.id} /></Group></Panel> : null}
          {active === "subjects" ? <SubjectsSection {...{ manager, onOpenSubject, onSubjectsChange }} /> : null}
          {active === "difficulty" ? <DifficultySection attempts={manager.data.attempts} difficulty={difficulty} providers={providers} onChange={onExamDifficultyChange} /> : null}
          {active === "appearance" ? <AppearanceSettings key={`${control}:${controlRequest}`} control={control} reviewEffects={<ReviewEffects preferences={manager.data.mistakeReviewPreferences} onSave={onSaveReviewPreferences} />} /> : null}
          {active === "ai" ? <AISection sync={sync} signedIn={signedIn} onSignIn={() => onSection("account", "ai")} /> : null}
          {active === "app" ? <PhoneSection onNotifications={() => onSection("notifications")} /> : null}
          {active === "updates" ? <UpdatesSection /> : null}
          {active === "help" && <Group>
            <Row title="Try a tool" description="Go straight to a tool without going through setup.">
              <div className="flex flex-wrap gap-2 sm:flex-col sm:items-stretch">
              <Button variant="outline" onClick={() => onTryTool("focus")}>Open study timer</Button>
              <Button variant="outline" onClick={() => onTryTool("library")}>Find a paper</Button>
              <Button variant="outline" onClick={() => onTryTool("atar")}>Estimate ATAR</Button>
              </div>
            </Row>
            <Row title="Guided tour" description="Follow five steps or jump straight into a task."><Button onClick={onStartTour}><Compass />Start tour</Button></Row>
            <Row title="Welcome setup" description="Add current subjects and subjects you finished early."><Button variant="outline" onClick={onReplayOnboarding}>Open setup</Button></Row>
            <Row title="Privacy and terms" description="What Focal collects and the rules for using it.">
              {[["privacy", "Privacy policy"], ["terms", "Terms of use"]].map(([page, label]) => <Button key={page} nativeButton={false} variant="outline" render={<a href={`${LEGAL_BASE}/legal/${page}.html`} target="_blank" rel="noreferrer" />}>{label}<ExternalLink /></Button>)}
            </Row>
          </Group>}
          {active === "data" ? <DataSection {...{ onExport, onImport, recovery }} /> : null}
        </section>
      </div>
    </div>
  )
}

// Desktop opens these in the system browser, so it needs the hosted site.
const LEGAL_BASE = import.meta.env.VITE_DESKTOP ? "https://focalvce.vercel.app" : ""

function Panel({ description, children }: { description: string; children?: ReactNode }) {
  return <div className="grid min-w-0 grid-cols-1 gap-8"><p className="-mt-4 max-w-[62ch] text-sm text-muted-foreground text-pretty">{description}</p>{children}</div>
}

/** A titled block of settings; `padded` hosts self-contained components instead of rows. */
function Group({ title, description, action, padded, children }: { title?: string; description?: string; action?: ReactNode; padded?: boolean; children: ReactNode }) {
  return (
    <section className="grid min-w-0 grid-cols-1 gap-2">
      {title ? (
        <div className="flex flex-wrap items-end justify-between gap-3 px-1">
          <div><h3 className="text-sm font-medium">{title}</h3>{description ? <p className="mt-0.5 max-w-[62ch] text-sm text-muted-foreground text-pretty">{description}</p> : null}</div>
          {action}
        </div>
      ) : null}
      <div className={`rounded-lg border bg-card ${padded ? "px-4 [&>*]:border-t-0 [&>:last-child]:border-b-0" : "divide-y"}`}>{children}</div>
    </section>
  )
}

function Row({ title, description, children }: { title: ReactNode; description?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <div className="text-sm font-medium wrap-anywhere">{title}</div>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {children ? <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div> : null}
    </div>
  )
}

function Segmented<T extends string>({ label, value, options, onChange, disabled }: { label: string; value: T; options: [T, string][]; onChange: (value: T) => void; disabled?: boolean }) {
  return (
    <div role="group" aria-label={label} className="inline-flex flex-wrap rounded-md bg-muted p-0.5">
      {options.map(([option, text]) => <Button key={option} type="button" size="sm" variant="ghost" disabled={disabled} aria-pressed={value === option} onClick={() => onChange(option)} className="h-8 aria-pressed:bg-background aria-pressed:shadow-xs">{text}</Button>)}
    </div>
  )
}

function swap<T>(list: T[], a: number, b: number) {
  const next = [...list]
  ;[next[a], next[b]] = [next[b], next[a]]
  return next
}

function AccountSection({ sync, syncLabel, onExport, destination, studySessions }: { studySessions: number; destination: string | null; sync: ReturnType<typeof useSupabaseSync>; syncLabel: string; onExport: () => void }) {
  const [bringGuest, setBringGuest] = useState(true)
  const [agreed, setAgreed] = useState(false)
  const returnLabel = destination === "friends" ? "Friends" : destination === "focus" ? "Timed paper" : destination === "ai" ? "AI settings" : destination === "notifications" ? "Notifications" : null
  const guest = sync.guestData
  const summary = guest ? Object.entries({ "study sessions": studySessions, ...recoveryCounts(guest), subjects: guest.subjects.length, timetables: Number(Boolean(guest.classTimetable)), papers: new Set([...guest.trackedExamIds, ...guest.completedExamIds]).size })
    .filter(([, amount]) => amount).map(([label, amount]) => `${amount} ${amount === 1 ? label.slice(0, -1) : label}`).join(", ") : ""
  const [email, setEmail] = useState(sync.user?.email ?? "")
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [resetRequested, setResetRequested] = useState(false)
  const [loading, setLoading] = useState<"sign-in" | "create" | "reset" | "update" | "delete" | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [message, setMessage] = useState<string | null>(() => sessionStorage.getItem("focal:account-deleted") ? "Your account and its data on this device were deleted." : null)
  const [error, setError] = useState<string | null>(null)
  const [showPassword, setShowPassword] = useState(false)
  const recovering = sync.passwordRecovery === "ready"
  const resetting = !recovering && (resetRequested || sync.passwordRecovery === "invalid")

  function clear() { sessionStorage.removeItem("focal:account-deleted"); setMessage(null); setError(null) }

  function showDelete(open: boolean) {
    if (loading) return
    clear()
    setPassword("")
    setDeleting(open)
  }

  async function deleteAccount() {
    if (loading) return
    setLoading("delete")
    clear()
    try {
      // Success signs out, which reloads the page.
      await sync.deleteAccount(password)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not delete your account. Try again.")
      setLoading(null)
    }
  }

  async function submit() {
    if (loading) return
    setLoading(recovering ? "update" : resetting ? "reset" : "sign-in")
    clear()
    try {
      if (recovering) {
        if (password !== confirmPassword) throw new Error("Passwords do not match.")
        await sync.updatePassword(password)
        setResetRequested(false)
        setConfirmPassword("")
        setMessage("Password updated. You can use it to sign in on your other devices.")
      } else if (resetting) {
        await sync.resetPassword(email.trim())
        setMessage("If an account exists for this email, you’ll receive a password reset link. Check your inbox and spam folder.")
      } else await sync.signIn(email.trim(), password)
      setPassword("")
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not complete the request. Try again.")
    } finally {
      setLoading(null)
    }
  }

  async function create(form: HTMLFormElement | null) {
    if (!form?.reportValidity() || loading) return
    clear()
    if (!agreed) return setError("Agree to the terms of use and privacy policy to create an account.")
    setLoading("create")
    try {
      const bring = bringGuest && Boolean(summary)
      if (!await sync.signUp(email.trim(), password, bring)) setMessage(bring ? "Check your email, then sign in on this device to finish bringing your copy." : "Check your email to confirm your account, then sign in. Guest work stays on this device.")
      else setPassword("")
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not create the account. Try again.")
    } finally {
      setLoading(null)
    }
  }

  const feedback = <>
    {message ? <p role="status" className="text-sm text-muted-foreground">{message}</p> : null}
    {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
  </>

  if (!sync.configured) return <Panel description="Account sync is not available in this build. Your data stays on this device." />
  if (sync.passwordRecovery === "checking") return <p role="status" className="text-sm text-muted-foreground">Checking your password reset link…</p>

  if (sync.user && sync.status !== "sign-in-required" && !recovering && !resetting) return (
    <Panel description="Exams, SACs and mistakes sync across your devices. Local changes keep saving if sync is briefly unavailable.">
      <Group>
        <div className="flex flex-wrap items-center gap-4 p-4">
          <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-primary text-base font-semibold text-primary-foreground ">{sync.user.email?.[0] ?? "?"}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{sync.user.email ?? "Signed in"}</p>
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><Cloud className="size-3.5" aria-hidden />{syncLabel}</p>
          </div>
          <Button variant="outline" onClick={() => { void sync.signOut().catch((error: unknown) => setError(error instanceof Error ? error.message : "Could not sign out. Try again.")) }}><LogOut />Sign out</Button>
        </div>
      </Group>
      {feedback}
      <details className="group">
        <summary className="cursor-pointer rounded-lg py-2 text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring">Advanced integrations · MCP access</summary>
        <Group padded>
          <p className="py-3 text-sm text-muted-foreground">A connected AI client can read and change your Focal data. Anyone with a token has full account access. Revoke unused tokens here.</p>
          <McpTokens />
        </Group>
      </details>
      <Group>
        <Row title="Delete account" description="Permanently delete your account and everything synced with it.">
          <Button variant="destructive" onClick={() => showDelete(true)}><Trash2 />Delete account</Button>
        </Row>
      </Group>
      <AlertDialog open={deleting} onOpenChange={showDelete}>
        <AlertDialogContent>
          <form className="grid gap-4" aria-busy={loading === "delete"} onSubmit={(event) => { event.preventDefault(); void deleteAccount() }}>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete your account?</AlertDialogTitle>
              <AlertDialogDescription>This deletes your exams, mistakes, images, study history and friends from Focal and Folio, and this device’s copy. It can’t be undone. Your other devices may keep an offline copy.</AlertDialogDescription>
            </AlertDialogHeader>
            <Button type="button" variant="outline" size="sm" className="w-fit" onClick={onExport}><Download />Export a backup first</Button>
            <Field>
              <FieldLabel htmlFor="delete-password">Password</FieldLabel>
              <Input id="delete-password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} disabled={loading === "delete"} required />
              <FieldError>{error}</FieldError>
            </Field>
            <AlertDialogFooter>
              <Button type="button" variant="outline" disabled={loading === "delete"} onClick={() => showDelete(false)}>Cancel</Button>
              <Button type="submit" variant="destructive" disabled={loading === "delete"}>{loading === "delete" ? "Deleting account…" : "Delete account"}</Button>
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>
    </Panel>
  )

  return (
    <Panel description={recovering ? "Choose a new password for your account." : resetting ? "Enter your account email to receive a password reset link." : "Sign in to sync exams, SACs and mistakes across devices."}>
      <Group padded>
        <form aria-busy={Boolean(loading)} className="grid max-w-md gap-4 py-5" onSubmit={(event) => { event.preventDefault(); void submit() }}>
          {!resetting && !recovering && returnLabel && <p className="rounded-md bg-muted p-3 text-sm">After signing in, you’ll return to {returnLabel}.</p>}
          {sync.passwordRecovery === "invalid" ? <p role="alert" className="text-sm text-destructive">This reset link is invalid or has expired. Request a new link below.</p> : null}
          {!recovering && !resetting && (sync.status === "sign-in-required" ? <p role="status" className="text-sm text-destructive">Your session ended. Sign in again to resume sync. Saved work and queued changes are kept on this device.</p>
            : sync.status === "restoring" || sync.status === "reconnecting" ? <p role="status" className="text-sm text-muted-foreground">Reconnecting to your saved account. Changes stay on this device.</p> : null)}
          {!recovering ? <Field><FieldLabel htmlFor="account-email">Email address</FieldLabel><Input id="account-email" name="email" type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" required /></Field> : null}
          {!resetting ? <Field>
            <FieldLabel htmlFor="account-password">{recovering ? "New password" : "Password"}</FieldLabel>
            <div className="relative">
              <Input id="account-password" name="password" type={showPassword ? "text" : "password"} autoComplete={recovering ? "new-password" : "current-password"} minLength={recovering ? 6 : undefined} className="pr-12" value={password} onChange={(event) => setPassword(event.target.value)} required />
              <Button type="button" variant="ghost" size="icon-sm" className="absolute right-0 top-1/2 -translate-y-1/2" aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff /> : <Eye />}</Button>
            </div>
            {recovering ? <FieldDescription>Use at least 6 characters.</FieldDescription> : null}
          </Field> : null}
          {recovering ? <Field><FieldLabel htmlFor="account-confirm-password">Confirm new password</FieldLabel><Input id="account-confirm-password" name="confirm-password" type={showPassword ? "text" : "password"} autoComplete="new-password" minLength={6} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required /></Field> : null}
          {summary && !resetting && !recovering && <fieldset className="grid gap-2 rounded-lg border p-3 text-sm" disabled={Boolean(loading)}>
            <legend className="px-1 font-medium">Guest work on this device</legend>
            <p>{summary}</p>
            <label className="flex items-center gap-2"><input type="radio" name="guest" checked={bringGuest} onChange={() => setBringGuest(true)} />Bring a copy when creating an account</label>
            <label className="flex items-center gap-2"><input type="radio" name="guest" checked={!bringGuest} onChange={() => setBringGuest(false)} />Leave on this device</label>
            <p className="text-xs text-muted-foreground">The original stays visible to guests here. Signing in to an existing account keeps work separate. An open study timer is copied as finished study; exam and SAC timers stay on this device.</p>
            <Button type="button" variant="outline" size="sm" className="w-fit" onClick={onExport}><Download />Export guest data</Button>
          </fieldset>}
          {!recovering && !resetting ? <label className="flex items-start gap-2 text-sm text-muted-foreground">
            <input type="checkbox" className="mt-1" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
            <span>New accounts: I agree to the <a className="text-foreground underline underline-offset-2" href={`${LEGAL_BASE}/legal/terms.html`} target="_blank" rel="noreferrer">terms of use</a> and <a className="text-foreground underline underline-offset-2" href={`${LEGAL_BASE}/legal/privacy.html`} target="_blank" rel="noreferrer">privacy policy</a>.</span>
          </label> : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={Boolean(loading)}>{loading && loading !== "create" ? <VortexAngularSpinLoader dotSize={2} gap={1} /> : <Cloud />}{recovering ? loading === "update" ? "Updating password…" : "Update password" : resetting ? loading === "reset" ? "Sending link…" : "Send reset link" : loading === "sign-in" ? "Signing in…" : "Sign in"}</Button>
            {!recovering && !resetting
              ? <Button type="button" variant="outline" disabled={Boolean(loading) || !!sync.user} onClick={(event) => void create(event.currentTarget.form)}>{loading === "create" ? <><VortexAngularSpinLoader dotSize={2} gap={1} />Creating account…</> : "Create account"}</Button>
              : <Button type="button" variant="outline" disabled={Boolean(loading)} onClick={() => { sync.finishPasswordRecovery(); setResetRequested(false); setPassword(""); setConfirmPassword(""); clear() }}>Cancel</Button>}
          </div>
          {!recovering && !resetting ? <Button type="button" variant="link" className="w-fit px-0" disabled={Boolean(loading)} onClick={() => { setResetRequested(true); setPassword(""); setShowPassword(false); clear() }}>Forgot password?</Button> : null}
        </form>
      </Group>
      {feedback}
    </Panel>
  )
}

function SubjectsSection({ manager, onOpenSubject, onSubjectsChange }: {
  manager: SubjectManager
  onOpenSubject: (name: string) => void
  onSubjectsChange: (subjects: string[]) => void
}) {
  const [custom, setCustom] = useState("")
  const [showDuplicate, setShowDuplicate] = useState(false)
  const { data, current, available: vceChoices } = manager
  const { subjects: selectedSubjects, completedSubjects } = data
  const [action, setAction] = useState<CompletionAction | null>(null)
  const next = custom.trim()
  const duplicate = next && [...selectedSubjects, ...completedSubjects].find((name) => sameStudySubject(name, next))
  const customError = showDuplicate && duplicate
    ? current.includes(duplicate) ? `${duplicate} is already in your subjects.` : `${duplicate} is completed. Resume it below.`
    : ""

  // Move within the visible list so resumed subjects retain their priority.
  function makeDefault(subject: string) {
    const next = selectedSubjects.filter((item) => item !== subject)
    next.splice(next.indexOf(current[0]), 0, subject)
    onSubjectsChange(next)
    toast.success(`${subject} is now the default`)
  }
  const move = (index: number, direction: number) => onSubjectsChange(swap(selectedSubjects, selectedSubjects.indexOf(current[index]), selectedSubjects.indexOf(current[index + direction])))

  return (
    <Panel description="Order current subjects by priority. Focal uses the first one as your default.">
      <Group title="Current subjects" action={current.length > 1 && <Button variant="outline" size="sm" onClick={() => setAction({ kind: "batch" })}><GraduationCap />Finish a year</Button>}>
        {current.length ? current.map((subject, index) => (
          <div key={subject} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1 py-1.5 pr-2 pl-4 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
            <span className="w-5 text-sm tabular-nums text-muted-foreground">{index + 1}</span>
            <span className="wrap-anywhere text-sm font-medium">{subject}{index === 0 ? <> <Badge variant="secondary">Default</Badge></> : null}</span>
            <div className="col-start-2 flex flex-wrap items-center gap-1 sm:col-start-3">
              {index > 0 && <Button variant="outline" size="sm" aria-label={`Set ${subject} as default`} onClick={() => makeDefault(subject)}>Set as default</Button>}
              <Button variant="ghost" size="icon-sm" aria-label={`Move ${subject} up`} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp /></Button>
              <Button variant="ghost" size="icon-sm" aria-label={`Move ${subject} down`} disabled={index === current.length - 1} onClick={() => move(index, 1)}><ArrowDown /></Button>
              <Button variant="ghost" size="sm" aria-label={`Complete ${subject}`} onClick={() => setAction({ kind: "finish", subject })}>Complete</Button>
              <Button variant="ghost" size="icon-sm" aria-label={`Remove ${subject}`} onClick={() => {
                const previous = selectedSubjects
                onSubjectsChange(previous.filter((item) => !sameStudySubject(item, subject)))
                toast(`${subject} removed`, { duration: 8000, action: { label: "Undo", onClick: () => onSubjectsChange(previous) } })
              }}><X /></Button>
            </div>
          </div>
        )) : <p className="px-4 py-3 text-sm text-muted-foreground">{completedSubjects.length ? "No current subjects. Add one below or resume a completed subject." : "No subjects yet. Add them below in priority order."}</p>}
        <div className="grid items-start gap-2 p-3 sm:grid-cols-2">
          <SubjectCombobox subjects={vceChoices} preferredSubjects={[]} value="" onValueChange={(subject) => { if (vceChoices.includes(subject)) onSubjectsChange([...selectedSubjects, subject]) }} className="w-full" placeholder="Search VCE subjects" />
          <form className="grid gap-2" onSubmit={(event) => {
            event.preventDefault()
            if (!next) return
            if (duplicate) {
              setShowDuplicate(true)
              return
            }
            onSubjectsChange([...selectedSubjects, next])
            setCustom("")
            setShowDuplicate(false)
          }}>
            <div className="flex gap-2">
              <Input autoComplete="off" value={custom} onChange={(event) => { setCustom(event.target.value); setShowDuplicate(false) }} placeholder="Custom subject" aria-label="Custom subject name" aria-invalid={Boolean(customError)} aria-describedby={customError ? "custom-subject-error" : undefined} />
              <Button type="submit" variant="outline" disabled={!next}><Plus />Add</Button>
            </div>
            {customError && <FieldError id="custom-subject-error">{customError}</FieldError>}
          </form>
        </div>
      </Group>

      <div className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-medium">Completed subjects · {completedSubjects.length}</h3>
          <Button variant="outline" size="sm" onClick={() => setAction({ kind: "add" })}><Plus />Add completed</Button>
        </div>
        <CompletedSubjects data={data} onAction={setAction} onOpen={onOpenSubject} />
      </div>
      {action && <CompletionDialog manager={manager} action={action} onClose={() => setAction(null)} />}
    </Panel>
  )
}

function DifficultySection({ attempts, difficulty, providers, onChange }: { attempts: ExamAttempt[]; difficulty: ExamDifficultySettings; providers: string[]; onChange: (settings: ExamDifficultySettings) => void }) {
  const [provider, setProvider] = useState("")
  const set = (changes: Partial<ExamDifficultySettings>) => onChange({ ...difficulty, ...changes, updatedAt: new Date().toISOString() })
  const order = difficulty.providerOrder
  const baseline = order.indexOf("VCAA")
  const off = !difficulty.enabled
  const recent = attempts.filter((attempt) => !validateAttempt(attempt)).sort((a, b) => b.completedAt.localeCompare(a.completedAt))
  const paper = recent.find((attempt) => {
    const { provider } = getAttemptPerformance(attempt, difficulty)
    return provider && provider !== "VCAA"
  }) ?? recent[0]
  const example = paper && getAttemptPerformance(paper, difficulty)

  return (
    <Panel description="Compare practice exam scores on a common scale. Rank providers from hardest to easiest; VCAA scores stay unchanged.">
      <Group>
        <Row title={<Label htmlFor="difficulty-enabled">Adjust scores for paper difficulty</Label>} description={off ? "Calibration is off. Focal is using raw scores." : "Focal adds points for harder papers and subtracts them for easier ones."}>
          <Switch id="difficulty-enabled" checked={difficulty.enabled} onCheckedChange={(enabled) => set({ enabled })} />
        </Row>
        <Row title="Adjustment strength" description="Percentage points per place above or below VCAA, up to 8 points.">
          <Segmented label="Adjustment strength" disabled={off} value={difficulty.strength} options={Object.entries(STRENGTHS).map(([id, [label, points]]) => [id as ExamDifficultySettings["strength"], `${label} · ${points}`])} onChange={(strength) => set({ strength })} />
        </Row>
      </Group>

      {example && <Group>
        <Row title={`Recent paper · ${paper.title || paper.subject}`} description={off ? "Adjustments are off." : !example.provider ? "This provider is unranked." : example.provider === "VCAA" ? "VCAA is the baseline." : `${example.provider} · ${example.adjustment > 0 ? "+" : ""}${example.adjustment.toFixed(1)} percentage points`}>
          <span role="status" className="text-sm font-medium tabular-nums">{example.rawPercentage.toFixed(1)}% raw → {example.alignedPercentage.toFixed(1)}% adjusted</span>
        </Row>
      </Group>}

      <Group title="Provider ranking" description="Hardest first." action={
        <div role="group" aria-label="Ranking presets" className="flex flex-wrap gap-1">
          <Button size="sm" variant="outline" disabled={off || order.join("|") === DEFAULT_PROVIDER_DIFFICULTY.join("|")} onClick={() => set({ providerOrder: [...DEFAULT_PROVIDER_DIFFICULTY] })}>General preset</Button>
          <Button size="sm" variant="outline" disabled={off || order.join("|") === MATHEMATICS_PROVIDER_DIFFICULTY.join("|")} onClick={() => set({ providerOrder: [...MATHEMATICS_PROVIDER_DIFFICULTY] })}>Maths preset</Button>
        </div>
      }>
        {order.map((name, index) => {
          const adjustment = Math.max(-8, Math.min(8, (baseline - index) * STRENGTHS[difficulty.strength][1]))
          return (
            <div key={name} className={`flex flex-wrap items-center gap-1.5 py-1.5 pr-2 pl-3 sm:gap-2 sm:pl-4 ${name === "VCAA" ? "bg-muted" : ""}`}>
              <span className="w-5 shrink-0 text-sm tabular-nums text-muted-foreground">{index + 1}</span>
              <span className="min-w-0 flex-1 basis-24 wrap-anywhere text-sm font-medium" title={name}>{name}</span>
              {name === "VCAA" ? <Badge variant="secondary" className="shrink-0">Baseline</Badge> : (
                <span className={`w-14 shrink-0 text-right text-xs tabular-nums ${!off && adjustment > 0 ? "text-primary" : "text-muted-foreground"}`}>{off ? "—" : `${adjustment > 0 ? "+" : ""}${adjustment} pts`}</span>
              )}
              <Button variant="ghost" size="icon-sm" aria-label={`Move ${name} up`} disabled={off || index === 0} onClick={() => set({ providerOrder: swap(order, index, index - 1) })}><ArrowUp /></Button>
              <Button variant="ghost" size="icon-sm" aria-label={`Move ${name} down`} disabled={off || index === order.length - 1} onClick={() => set({ providerOrder: swap(order, index, index + 1) })}><ArrowDown /></Button>
              <Button variant="ghost" size="icon-sm" aria-label={`Remove ${name}`} disabled={off || name === "VCAA"} onClick={() => { set({ providerOrder: order.filter((item) => item !== name) }); toast(`${name} removed`, { duration: 8000, action: { label: "Undo", onClick: () => set({ providerOrder: order }) } }) }}><Trash2 /></Button>
            </div>
          )
        })}
        <form className="flex gap-2 p-3" onSubmit={(event) => {
          event.preventDefault()
          const next = provider.trim()
          if (!next) return
          if (order.some((item) => item.toLowerCase() === next.toLowerCase())) { toast(`${next} is already in the list`); return }
          const providerOrder = [...order]
          providerOrder.splice(baseline < 0 ? providerOrder.length : baseline, 0, next)
          set({ providerOrder })
          setProvider("")
        }}>
          <Input className="min-w-0" autoComplete="off" list="known-exam-providers" value={provider} onChange={(event) => setProvider(event.target.value)} placeholder="School or exam provider" aria-label="Exam provider name" disabled={off} />
          <datalist id="known-exam-providers">{providers.filter((item) => !order.some((name) => name.toLowerCase() === item.toLowerCase())).map((item) => <option key={item} value={item} />)}</datalist>
          <Button type="submit" variant="outline" disabled={off || !provider.trim()}><Plus />Add</Button>
        </form>
      </Group>
      <p className="max-w-[68ch] px-1 text-xs leading-5 text-muted-foreground text-pretty">The starter order is only a broad guide. Paper difficulty varies by subject and year, so remove irrelevant providers and reorder the ones you use. Non-VCAA papers receive less influence the further they sit from the baseline. This is a planning estimate, not an official conversion.</p>
    </Panel>
  )
}

function AISection({ sync, signedIn, onSignIn }: { sync: ReturnType<typeof useSupabaseSync>; signedIn: boolean; onSignIn: () => void }) {
  const [revision, setRevision] = useState(0)
  const user = signedIn ? sync.user : null
  return (
    <Panel description="AI overviews use your Vercel AI Gateway key.">
      <Group title="Vercel AI Gateway" padded>
        {user ? <GatewaySettings key={user.id} userId={user.id} onKeyChange={() => setRevision((n) => n + 1)} /> : <div className="grid justify-items-start gap-2 py-4 text-sm"><p>Sign in to save a Gateway key and choose a model for overviews.</p><Button variant="outline" onClick={onSignIn}>Sign in and return here</Button></div>}
      </Group>
      {user ? <Group title="AI overviews" description="Optional summaries and next steps. Usage is billed through your Gateway account." padded><AIOverviewSettings key={`${user.id}-${revision}`} userId={user.id} /></Group> : null}
      {AI_ENABLED ? <ChatGPTGroup /> : null}
    </Panel>
  )
}

function ChatGPTGroup() {
  const auth = useChatGPT()
  const [settings, setSettings] = useState<AISettings>(() => loadAISettings())
  const [models, setModels] = useState<ChatGPTModel[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function refresh() {
    setLoading(true)
    setError(null)
    try { setModels(await createChatGPTProvider().listModelCatalog()) }
    catch { setModels([]); setError("Could not load models for this account.") }
    finally { setLoading(false) }
  }
  // Loading state accompanies an external model-catalog request.
  // oxlint-disable-next-line react/set-state-in-effect
  useEffect(() => { if (auth.isAuthenticated) void refresh() }, [auth.isAuthenticated])

  const available = auth.isAuthenticated ? models : []
  const model = available.some((item) => item.slug === settings.model) ? settings.model : available[0]?.slug
  const effort = settings.reasoningEffort === "none" ? "low" : settings.reasoningEffort
  const save = (next: AISettings) => { setSettings(next); saveAISettings(next) }

  return (
    <Group title="ChatGPT" description="Draft with ChatGPT uses your connected ChatGPT account. You can always enter work by hand." action={auth.isAuthenticated ? <Button size="sm" variant="ghost" disabled={loading} onClick={() => void refresh()}>{loading ? <VortexAngularSpinLoader dotSize={2} gap={1} /> : <RefreshCw />}Refresh models</Button> : null}>
      <div className="px-4 py-3"><ChatGPTConnection /></div>
      <Row title="Link skills automatically" description="Send new mistakes, question details and relevant skills to ChatGPT to suggest links when you save. You can also link by hand.">
        <Switch aria-label="Link skills automatically" disabled={!auth.isAuthenticated && !settings.autoLink} checked={settings.autoLink} onCheckedChange={(autoLink) => save({ ...settings, autoLink })} />
      </Row>
      {model ? <>
        <Row title="Model" description="Access depends on your plan. Saved on this device.">
          <Select items={Object.fromEntries(available.map((item) => [item.slug, item.displayName]))} value={model} onValueChange={(slug) => { if (slug) save({ ...settings, model: slug, reasoningEffort: effort }) }}>
            <SelectTrigger aria-label="Model" className="w-56"><SelectValue /></SelectTrigger>
            <SelectContent>{available.map((item) => <SelectItem key={item.slug} value={item.slug}>{item.displayName}</SelectItem>)}</SelectContent>
          </Select>
        </Row>
        <Row title="Reasoning" description="Higher levels take longer.">
          <Segmented label="Reasoning level" value={effort} options={EFFORTS.map((item) => [item, EFFORT_LABELS[item]])} onChange={(reasoningEffort) => save({ ...settings, model, reasoningEffort })} />
        </Row>
      </> : null}
      {error ? <p role="alert" className="px-4 py-3 text-sm text-destructive">{error}</p> : null}
    </Group>
  )
}

function PhoneSection({ onNotifications }: { onNotifications: () => void }) {
  const canInstall = useSyncExternalStore(onInstallChange, canPromptInstall)
  return (
    <Panel description="Add Focal to your Home Screen to use it offline. Sign in for sync across devices. Guest work stays in this browser.">
      <Group>
        <Row title="iPhone or iPad" description="Share menu → Add to Home Screen → Add. Keep Open as Web App on if offered." />
        <Row title="Android" description="Browser menu → Install app, or Add to Home screen." />
        {canInstall ? <Row title="This device" description="Your browser can install Focal directly."><Button onClick={() => void promptInstall()}><Download />Install Focal</Button></Row> : null}
      </Group>
      <Group>
        <Row title="Study reminders" description="Push reminders need the Home Screen app on iOS 16.4 or later."><Button variant="outline" onClick={onNotifications}><Bell />Notifications</Button></Row>
      </Group>
      <p className="max-w-[62ch] px-1 text-xs text-muted-foreground">Guest work stays in this browser. Only work saved to your account follows you to another device.</p>
    </Panel>
  )
}

const formatBytes = (bytes: number) => bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`

function UpdatesSection() {
  const update = useUpdateState()
  const [overnight, setOvernight] = useState(readOvernightInstall)
  const busy = update.status === "checking" || update.status === "downloading" || update.status === "installing"
  const percent = update.total ? Math.min(100, (update.downloaded / update.total) * 100) : null
  const status = {
    idle: "Check GitHub for a newer version.",
    checking: "Checking for updates…",
    uptodate: "Focal is up to date.",
    available: `Version ${update.version} is available.`,
    downloading: `Downloading version ${update.version}…`,
    ready: `Version ${update.version} is ready to install.`,
    installing: "Installing and restarting…",
    error: update.error ?? "Update failed.",
  }[update.status]
  return (
    <Panel description="Updates download in the background; you choose when to restart.">
      <Group>
        <Row title={`Focal ${import.meta.env.VITE_APP_VERSION}`} description={status}>
          {update.status === "available" ? <Button size="sm" onClick={() => void updateActions.download?.()}><Download />Download</Button> : null}
          {update.status === "ready" ? <Button size="sm" onClick={() => void updateActions.install?.()}>Install and restart</Button> : null}
          <Button size="sm" variant="outline" disabled={busy || update.status === "ready"} onClick={() => void updateActions.check?.()}>{update.status === "checking" ? <VortexAngularSpinLoader dotSize={2} gap={1} /> : <RefreshCw />}Check now</Button>
        </Row>
        {update.status === "downloading" ? (
          <div className="grid gap-2 px-4 py-3">
            <Progress aria-label="Update download" value={percent} />
            <p className="text-sm tabular-nums text-muted-foreground">{formatBytes(update.downloaded)}{update.total ? ` of ${formatBytes(update.total)}` : ""}{percent === null ? "" : ` · ${Math.round(percent)}%`}{update.speed ? ` · ${formatBytes(update.speed)}/s` : ""}</p>
          </div>
        ) : null}
        <Row title={<Label htmlFor="update-overnight">Install updates overnight</Label>} description="Restart into a downloaded update between 2 and 5 am, if Focal hasn’t been used for 30 minutes.">
          <Switch id="update-overnight" checked={overnight} onCheckedChange={(on) => { setOvernight(on); saveOvernightInstall(on) }} />
        </Row>
      </Group>
    </Panel>
  )
}

function DataSection({ onExport, onImport, recovery }: { onExport: () => void; onImport: (file: File) => Promise<void>; recovery: ReactNode }) {
  const importInput = useRef<HTMLInputElement>(null)
  return (
    <Panel description="Keep a backup file somewhere safe, or use this device’s recovery history to restore records.">
      <Group title="Backup file">
        <Row title="Export" description="Download your app data as a JSON file."><Button variant="outline" onClick={onExport}><Download />Export</Button></Row>
        <Row title="Import" description="Choose a Focal backup file to review before restoring.">
          <Button variant="outline" onClick={() => importInput.current?.click()}><Upload />Import</Button>
          <input ref={importInput} hidden type="file" accept="application/json,.json" onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void onImport(file)
            event.currentTarget.value = ""
          }} />
        </Row>
      </Group>
      <Group padded>{recovery}</Group>
    </Panel>
  )
}
