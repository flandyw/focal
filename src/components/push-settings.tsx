import { useEffect, useState } from "react"
import { Bell, BellOff, Send } from "lucide-react"
import { supabase } from "../lib/supabase"
import { clearPushForOtherAccount, notificationPermission, registerPwa, requestTimerNotifications, showNotification, timerNotificationHelp } from "../lib/pwa"
import { DESKTOP_NOTIFICATIONS_SINCE_KEY, PUSH_OWNER_KEY, loadNotificationPreferences, parseNotificationPreferences, saveNotificationPreferences, type NotificationPreferences } from "../lib/notification-preferences"
import { Button } from "./ui/button"
import { FieldError } from "./ui/field"
import { Input } from "./ui/input"
import { Label } from "./ui/label"
import { NativeSelect, NativeSelectOption } from "./ui/native-select"
import { Switch } from "./ui/switch"

const reminderTypes = [
  { key: "planned", label: "Planned study", description: "A heads-up before a scheduled study block starts." },
  { key: "deadlines", label: "Exams, SACs, and deadlines", description: "Upcoming calendar deadlines and SACs still waiting for a mark." },
  { key: "daily", label: "Daily study reminder", description: "A gentle daily nudge to fit in some study." },
  { key: "friends", label: "Friends studying", description: "When a friend starts a study session." },
  { key: "cheers", label: "Cheers", description: "When a friend sends you a cheer." },
] as const

export function PushSettings({ userId, onSignIn }: { userId?: string; onSignIn: () => void }) {
  const desktop = Boolean(import.meta.env.VITE_DESKTOP)
  const [config, setConfig] = useState<{ configured: boolean; publicKey: string | null } | null>(null)
  const [subscription, setSubscription] = useState<PushSubscription | null>(null)
  const [preferences, setPreferences] = useState(loadNotificationPreferences)
  const [saved, setSaved] = useState(() => JSON.stringify(loadNotificationPreferences()))
  const [enabled, setEnabled] = useState(false)
  const [permission, setPermission] = useState<string>("default")
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const supported = desktop || window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window && typeof Notification !== "undefined"
  const remindersUnconfigured = !desktop && config?.configured === false
  const blocked = permission === "denied" || permission === "unsupported"
  const remindersAvailable = supported && (desktop || config?.configured === true)
  const reminderStatus = !supported || remindersUnconfigured ? "Unavailable on this device"
    : !userId ? "Off · Sign in to enable reminders"
    : !remindersAvailable ? busy ? "Checking availability…" : "Couldn’t check availability"
    : blocked ? "Paused · Notifications blocked"
    : !enabled ? "Off" : permission !== "granted" ? "Paused · Permission needed" : "On"
  const dirty = JSON.stringify(preferences) !== saved
  const valid = parseNotificationPreferences(preferences) !== null
  // The parser checks every time, even with quiet hours off, so turning them off with invalid times keeps the times on screen to fix.
  const [keepQuietTimes, setKeepQuietTimes] = useState(false)
  const invalidTime = (key: "daily_time" | "quiet_start" | "quiet_end") => parseNotificationPreferences({ [key]: preferences[key] }) === null
  const timeProps = (key: "daily_time" | "quiet_start" | "quiet_end", id: string) => invalidTime(key) ? { "aria-invalid": true, "aria-describedby": `${id}-error` } : {}
  const timeError = (key: "daily_time" | "quiet_start" | "quiet_end", id: string) => invalidTime(key) ? <FieldError id={`${id}-error`}>Enter a complete time, like 18:00.</FieldError> : null

  async function api(method: string, input: unknown, query = "") {
    if (!supabase || !userId) throw new Error("Sign in again to manage reminders.")
    const { data, error } = await supabase.auth.getSession()
    if (error || !data.session || data.session.user.id !== userId) throw new Error("Sign in again to manage reminders.")
    const response = await fetch(`/api/push${query}`, { method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` },
      body: JSON.stringify(input),
    })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error ?? "Could not save reminders. Try again.")
    return result
  }

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        await clearPushForOtherAccount(userId)
        const currentPermission = await notificationPermission()
        if (cancelled) return
        setPermission(currentPermission)
        let next = loadNotificationPreferences()
        if (desktop) {
          setEnabled(!!userId && localStorage.getItem(PUSH_OWNER_KEY) === userId)
        } else if (supported) {
          const worker = await registerPwa()
          const current = await worker?.pushManager.getSubscription() ?? null
          const response = await fetch("/api/push")
          if (!response.ok) throw new Error("Could not load reminder settings. Try reopening this page.")
          const nextConfig = await response.json()
          const remote = nextConfig.configured && current && userId ? await api("POST", { endpoint: current.endpoint }) : null
          if (cancelled) return
          setSubscription(current)
          setConfig(nextConfig)
          setEnabled(!!remote)
          if (remote) {
            next = parseNotificationPreferences({ ...next, ...remote }) ?? next
            saveNotificationPreferences(next)
          }
        }
        if (cancelled) return
        setPreferences(next)
        setSaved(JSON.stringify(next))
      } catch (error) {
        if (!cancelled) setError(error instanceof Error ? error.message : "Could not load reminders.")
      } finally {
        if (!cancelled) setBusy(false)
      }
    }
    void load()
    const refresh = () => void notificationPermission().then((value) => { if (!cancelled) setPermission(value) })
    window.addEventListener("focus", refresh)
    return () => { cancelled = true; window.removeEventListener("focus", refresh) }
    // This component is keyed by account in Settings, so credentials never cross accounts.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function save() {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const next = parseNotificationPreferences(preferences)
      if (!next) throw new Error("Check the reminder times and try again.")
      if (enabled && !desktop && subscription) await api("PUT", { ...subscription.toJSON(), ...next })
      saveNotificationPreferences(next)
      setSaved(JSON.stringify(next))
      setNotice("Notification preferences saved on this device.")
    } catch (error) { setError(error instanceof Error ? error.message : "Could not save reminders.") }
    finally { setBusy(false) }
  }

  async function test() {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      if (desktop) await showNotification("Focal", "Test notification. Alerts are working on this device.", "focal-test")
      else if (subscription && enabled) await api("POST", { endpoint: subscription.endpoint }, "?test=1")
      else await showNotification("Focal", "Test notification. Timer alerts are working on this device.", "focal-test")
      setNotice("Test sent. Check your notifications. Tests ignore quiet hours.")
    } catch (error) { setError(error instanceof Error ? error.message : "Could not send a test notification.") }
    finally { setBusy(false) }
  }

  async function allowNotifications() {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const granted = await requestTimerNotifications()
      setPermission(await notificationPermission())
      if (!granted) throw new Error(timerNotificationHelp())
      setNotice("Notifications allowed. Send a test to check they’re working.")
    } catch (error) { setError(error instanceof Error ? error.message : "Could not allow notifications.") }
    finally { setBusy(false) }
  }

  async function toggle() {
    setBusy(true)
    setError(null)
    setNotice(null)
    let current = subscription
    try {
      if (enabled) {
        if (desktop) {
          localStorage.removeItem(PUSH_OWNER_KEY)
          localStorage.removeItem(DESKTOP_NOTIFICATIONS_SINCE_KEY)
        } else {
          if (current && !await current.unsubscribe()) throw new Error("Could not disable this device. Try again.")
          localStorage.removeItem(PUSH_OWNER_KEY)
          setSubscription(null)
        }
        setEnabled(false)
        if (!desktop && current) await api("DELETE", { endpoint: current.endpoint })
        setNotice("Study and friend reminders disabled on this device. Timer alerts keep their own controls.")
        return
      }
      const granted = await requestTimerNotifications()
      setPermission(await notificationPermission())
      if (!granted) throw new Error(timerNotificationHelp())
      const next = parseNotificationPreferences(preferences)
      if (!next) throw new Error("Check the reminder times and try again.")
      if (!desktop) {
        const worker = await registerPwa()
        if (!worker || !config?.publicKey) throw new Error("Could not start reminders. Reopen Focal and try again.")
        const key = Uint8Array.from(atob(config.publicKey.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))
        current = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
        await api("PUT", { ...current.toJSON(), ...next })
        setSubscription(current)
      } else {
        if (!supabase) throw new Error("Sign in to enable study and friend reminders.")
        const { error } = await supabase.rpc("desktop_notification_events", { p_preferences: next, p_since: new Date().toISOString() })
        if (error) throw new Error("Could not start reminders. Check your connection and try again.")
        localStorage.setItem(DESKTOP_NOTIFICATIONS_SINCE_KEY, new Date().toISOString())
      }
      localStorage.setItem(PUSH_OWNER_KEY, userId!)
      saveNotificationPreferences(next)
      setSaved(JSON.stringify(next))
      setEnabled(true)
    } catch (error) {
      if (!enabled && !desktop && current) await current.unsubscribe().catch(() => false)
      setError(error instanceof Error ? error.message : "Could not enable reminders.")
    } finally { setBusy(false) }
  }

  function update(patch: Partial<NotificationPreferences>) {
    setPreferences((value) => ({ ...value, ...patch }))
    setNotice(null)
  }

  return (
    <div className="space-y-8 py-5 text-sm" aria-busy={busy}>
      <div className="space-y-3">
        <p role="status" className="font-medium">{permission === "granted" ? "Notifications allowed on this device" : permission === "denied" ? "Notifications blocked" : permission === "unsupported" ? "Notifications unavailable" : "Allow notifications on this device"}</p>
        <p className="max-w-[65ch] text-muted-foreground">{permission !== "granted" ? timerNotificationHelp() : desktop ? "Focal can send alerts while it’s running or minimized." : "Focal can send timer alerts while it’s open. Enable reminders below to also receive them when your device is locked."}</p>
        <div className="flex flex-wrap gap-2">
          {permission === "default" ? <Button className="max-sm:grow" variant="outline" disabled={busy} onClick={() => void allowNotifications()}><Bell />Allow notifications</Button> : null}
          {permission === "granted" && <Button className="max-sm:grow" variant="outline" disabled={busy} onClick={() => void test()}><Send />Send a test</Button>}
        </div>
      </div>

      <form className="space-y-8" onSubmit={(event) => { event.preventDefault(); void save() }}>
        <fieldset disabled={busy} className="min-w-0 space-y-1">
          <legend className="mb-2 font-medium">Study and friend reminders</legend>
          <div className="mb-3 grid justify-items-start gap-2 rounded-md bg-muted/40 p-3">
            <p role="status" className="font-medium">Delivery · {reminderStatus}</p>
            <p className="text-muted-foreground">{remindersUnconfigured ? "This server isn’t set up for reminders. " : ""}Save your choices below even while delivery is off. Timer alerts work without an account.</p>
            {!userId && remindersAvailable && <Button variant="outline" type="button" onClick={onSignIn}>Sign in and return here</Button>}
            {(enabled || (userId && remindersAvailable && !blocked)) && <Button type="button" variant="outline" disabled={busy || (!enabled && !valid)} aria-describedby={!enabled && !valid ? "notification-times-invalid" : undefined} onClick={() => void toggle()}>
              {enabled ? <BellOff /> : <Bell />}{busy ? "Please wait…" : enabled ? "Disable reminders" : "Enable reminders"}
            </Button>}
          </div>
          <p className="text-muted-foreground">Reminder preferences · Alerts omit subjects, titles and names.</p>
          {reminderTypes.map(({ key, label, description }) => (
            <div key={key} className="flex min-h-16 items-center justify-between gap-6 border-b py-3">
              <div><Label className="leading-snug" htmlFor={`notify-${key}`}>{label}</Label><p id={`notify-${key}-description`} className="mt-1 text-muted-foreground">{description}</p></div>
              <Switch id={`notify-${key}`} aria-describedby={`notify-${key}-description`} checked={preferences[key]} onCheckedChange={(checked) => update({ [key]: checked })} />
            </div>
          ))}
        </fieldset>

        <fieldset disabled={busy} className="min-w-0 space-y-4">
          <legend className="mb-2 font-medium">Timing</legend>
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="space-y-2"><Label htmlFor="notification-lead">Before planned study</Label><NativeSelect id="notification-lead" value={preferences.lead_minutes} disabled={!preferences.planned} onChange={(event) => update({ lead_minutes: Number(event.target.value) as NotificationPreferences["lead_minutes"] })}>{[0, 5, 10, 15, 30, 60].map((minutes) => <NativeSelectOption key={minutes} value={minutes}>{minutes ? `${minutes} minutes before` : "At the start"}</NativeSelectOption>)}</NativeSelect></div>
            <div className="space-y-2"><Label htmlFor="notification-deadline">Before a deadline</Label><NativeSelect id="notification-deadline" value={preferences.deadline_days} disabled={!preferences.deadlines} onChange={(event) => update({ deadline_days: Number(event.target.value) as NotificationPreferences["deadline_days"] })}>{[0, 1, 3, 7].map((days) => <NativeSelectOption key={days} value={days}>{days ? `${days} ${days === 1 ? "day" : "days"} before` : "On the day"}</NativeSelectOption>)}</NativeSelect></div>
            <div className="space-y-2"><Label htmlFor="notification-daily-time">Daily and deadline reminder time</Label><Input id="notification-daily-time" type="time" required value={preferences.daily_time} {...timeProps("daily_time", "notification-daily-time")} onChange={(event) => update({ daily_time: event.target.value })} />{timeError("daily_time", "notification-daily-time")}</div>
          </div>
          <p className="text-muted-foreground">Times use {preferences.timezone}. Same-day deadlines arrive at their start if it’s earlier than this time. Delivery may vary with device settings.</p>
          {preferences.timezone !== Intl.DateTimeFormat().resolvedOptions().timeZone ? <Button type="button" variant="outline" onClick={() => update({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone })}>Use this device’s timezone</Button> : null}
          <div className="flex min-h-11 items-center justify-between gap-6"><Label htmlFor="notification-quiet">Quiet hours</Label><Switch id="notification-quiet" checked={preferences.quiet} onCheckedChange={(checked) => { setKeepQuietTimes(!checked && (invalidTime("quiet_start") || invalidTime("quiet_end"))); update({ quiet: checked }) }} /></div>
          {preferences.quiet || keepQuietTimes ? (
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2"><Label htmlFor="notification-quiet-start">From</Label><Input id="notification-quiet-start" type="time" required value={preferences.quiet_start} {...timeProps("quiet_start", "notification-quiet-start")} onChange={(event) => update({ quiet_start: event.target.value })} />{timeError("quiet_start", "notification-quiet-start")}</div>
              <div className="space-y-2"><Label htmlFor="notification-quiet-end">Until</Label><Input id="notification-quiet-end" type="time" required value={preferences.quiet_end} {...timeProps("quiet_end", "notification-quiet-end")} onChange={(event) => update({ quiet_end: event.target.value })} />{timeError("quiet_end", "notification-quiet-end")}</div>
            </div>
          ) : null}
          <p className="text-muted-foreground">Reminders and timer notifications during quiet hours are skipped. Matching start and end times mute all day. Timer sounds follow the Study timer’s Sound switch.</p>
        </fieldset>

        {!desktop && "setAppBadge" in navigator ? (
          <div className="flex min-h-14 items-center justify-between gap-6 border-b py-3">
            <div><Label htmlFor="notify-badge">App icon badge</Label><p id="notify-badge-description" className="mt-1 text-muted-foreground">Show mistakes and planned tasks due today on the Home Screen icon.</p></div>
            <Switch id="notify-badge" disabled={busy} aria-describedby="notify-badge-description" checked={preferences.badge} onCheckedChange={(checked) => update({ badge: checked })} />
          </div>
        ) : null}

        <fieldset disabled={busy} className="min-w-0">
          <legend className="mb-2 font-medium">Timer alerts</legend>
          <p role="status" className="mb-2 font-medium">Delivery · {permission !== "granted" ? "Off until notifications are allowed" : desktop ? "Available while Focal is running" : enabled ? "Available with reminders" : "Available while Focal is open"}</p>
          <p className="mb-2 text-muted-foreground">{desktop ? "Focus and break alerts also need Study timer open and Notifications enabled in Timer settings. Timed paper and SAC alerts work on any page." : "For locked-screen delivery, enable reminders above. For focus and break alerts, also enable Notifications in Timer settings."}</p>
          {([{ key: "focus", label: "Focus block complete" }, { key: "breaks", label: "Break over" }, { key: "reading", label: "Exam reading time over" }, { key: "writing", label: "Exam writing time over" }, { key: "sac", label: "SAC time over" }] as const).map(({ key, label }) => <div key={key} className="flex min-h-14 items-center justify-between gap-6 border-b py-3"><Label htmlFor={`notify-${key}`}>{label}</Label><Switch id={`notify-${key}`} checked={preferences[key]} onCheckedChange={(checked) => update({ [key]: checked })} /></div>)}
        </fieldset>
        <div className="flex flex-wrap items-center gap-3"><Button type="submit" disabled={busy || !dirty || !valid} aria-describedby={valid ? undefined : "notification-times-invalid"}>Save preferences</Button>{!valid ? <span id="notification-times-invalid" className="text-muted-foreground">Fix the reminder times above to save or enable reminders.</span> : dirty ? <span className="text-muted-foreground">Unsaved changes</span> : null}</div>
      </form>
      {notice ? <p role="status" className="text-muted-foreground">{notice}</p> : null}
      {error ? <p role="alert" className="text-destructive">{error}</p> : null}
    </div>
  )
}
