import { useEffect, useState } from "react"
import { CloudOff, X } from "lucide-react"
import { Button } from "./ui/button"
import { canPromptInstall, onInstallChange, promptInstall } from "../lib/pwa"
import { isStandalone } from "../lib/mobile"
import { localDate } from "../lib/local-date"
import { PUSH_OWNER_KEY, loadNotificationPreferences, saveNotificationPreferences } from "../lib/notification-preferences"
import { isPaused, isRunning, type CanonicalStudySession } from "../lib/sync/sessionContract"

/** Phones hide the sidebar's sync status, so going offline would otherwise be invisible until something fails. */
export function OfflineChip({ status }: { status: string }) {
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener("online", update)
    window.addEventListener("offline", update)
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update) }
  }, [])
  if (online && status !== "reconnecting" && status !== "error") return null
  return <span role="status" title="Your changes stay saved here and will sync as soon as you’re back online" className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground"><CloudOff aria-hidden className="size-3.5" />{online && status === "error" ? "Not synced" : "Offline"}</span>
}

const INSTALL_NUDGE_KEY = "focal:install-nudge:v1"

/** Reminders and a full-screen window both need the Home Screen app, and iOS never suggests it. Asks once, from the second launch. */
function InstallNudge({ waiting }: { waiting: boolean }) {
  const [, refresh] = useState(0)
  const [hidden, setHidden] = useState(() => {
    if (import.meta.env.VITE_DESKTOP || typeof localStorage === "undefined" || !matchMedia("(pointer: coarse) and (max-width: 1023px)").matches || isStandalone()) return true
    try {
      const seen = Number(localStorage.getItem(INSTALL_NUDGE_KEY) ?? 0)
      if (seen >= 0) localStorage.setItem(INSTALL_NUDGE_KEY, String(seen + 1))
      return seen < 1
    } catch { return true }
  })
  useEffect(() => onInstallChange(() => refresh((value) => value + 1)), [])
  if (hidden || waiting) return null
  const dismiss = () => { setHidden(true); try { localStorage.setItem(INSTALL_NUDGE_KEY, "-1") } catch { /* Shows again next launch. */ } }
  return (
    <div className="mb-3 flex items-center gap-3 rounded-md border bg-card p-3 text-sm">
      <p className="min-w-0 flex-1 text-muted-foreground">{canPromptInstall() ? "Install Focal on your Home Screen for reminders and a full-screen view." : "Add Focal to your Home Screen from the Share menu for reminders and a full-screen view."}</p>
      {canPromptInstall() ? <Button size="sm" onClick={() => void promptInstall().then(dismiss)}>Install</Button> : null}
      <Button size="icon-sm" variant="ghost" aria-label="Dismiss install suggestion" onClick={dismiss}><X aria-hidden /></Button>
    </div>
  )
}


const HABIT_NUDGE_KEY = "focal:habit-nudge:v1"

/** One suggestion at a time. A new student's first study days are when a reminder helps, so established accounts never see that one. */
export function Nudges({ sessions, account, active, onSetUp }: {
  sessions: CanonicalStudySession[]
  account: "guest" | "signed-in" | null
  /** Only pages about studying offer the reminder. */
  active: boolean
  onSetUp: () => void
}) {
  const [dismissed, setDismissed] = useState(() => { try { return localStorage.getItem(HABIT_NUDGE_KEY) !== null } catch { return true } })
  const eligible = active && account !== null && !dismissed && !localStorage.getItem(PUSH_OWNER_KEY) && !sessions.some((session) => isRunning(session) || isPaused(session))
  const days = eligible ? new Set(sessions.flatMap((session) => session.completed_at && session.accumulated_active_ms >= 60_000 ? localDate(new Date(session.completed_at)) : [])).size : 0
  // iPhones only deliver reminders to the Home Screen app, which the install suggestion covers.
  const remindable = Boolean(import.meta.env.VITE_DESKTOP) || "PushManager" in window && typeof Notification !== "undefined" && Notification.permission !== "denied"
  const show = days > 0 && days <= 7 && (remindable || account === "guest")
  return <>
    {show ? (
      <div role="status" className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border bg-card p-3 text-sm">
        <p className="min-w-0 flex-1 text-muted-foreground"><strong className="font-medium text-foreground">{days === 1 ? "Your first study day is logged." : `${days} study days logged.`}</strong> {account === "signed-in" ? "A daily reminder makes the next one easier." : remindable ? "Create an account for a daily reminder and to keep your study on every device." : "Create an account to keep your study on every device."}</p>
        <Button size="icon-sm" variant="ghost" className="sm:order-last" aria-label="Dismiss suggestion" onClick={() => { setDismissed(true); try { localStorage.setItem(HABIT_NUDGE_KEY, "1") } catch { /* Shows again next launch. */ } }}><X aria-hidden /></Button>
        <Button size="sm" variant="outline" className="max-sm:h-11 max-sm:w-full" onClick={() => { if (remindable) saveNotificationPreferences({ ...loadNotificationPreferences(), daily: true }); onSetUp() }}>{account === "signed-in" ? "Remind me daily" : "Sign in or sign up"}</Button>
      </div>
    ) : null}
    <InstallNudge waiting={show} />
  </>
}
