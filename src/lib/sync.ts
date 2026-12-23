import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react"
import type { User } from "@supabase/supabase-js"
import { copyGuestData, saveAppData } from "./storage"
import { ERASE_ACCOUNT_KEY, workspaceUser } from "./workspace"
import { isAppView } from "./app-view"
import { routePath } from "./routes"
import type { AppData } from "./exam-data"
import { passwordRecoveryRequested, requiresSignIn, supabase } from "./supabase"
import { onAnnounce } from "./outbox"
import { copyGuestSessions } from "./study-session-sync"
import { MISTAKE_ATTACHMENTS_BUCKET } from "./mistake-attachment-validation"
import { appSyncHealth, diffAppData, pushAppChanges, syncAppData } from "./app-sync"

// Remount the whole document when the identity changes, including portals, form
// drafts and timer mirrors. A departing tab's pagehide saves to its own keys.
function changeWorkspace(next: User | null) {
  document.body.hidden = true
  const destination = new URLSearchParams(location.search).get("returnTo")
  if (!next) location.replace(location.pathname === "/settings/account" ? "/settings/account" : "/today")
  else if (destination === "ai" || destination === "notifications") location.replace(routePath({ view: "settings", id: destination }))
  else if (isAppView(destination)) location.replace(routePath({ view: destination }) + (destination === "focus" ? "?timer=exam" : ""))
  else location.reload()
}

export type SyncStatus = "unconfigured" | "restoring" | "reconnecting" | "sign-in-required" | "signed-out" | "syncing" | "synced" | "pending" | "error"

export function useSupabaseSync(data: AppData, setData: Dispatch<SetStateAction<AppData>>) {
  const [user, setUser] = useState<User | null>(workspaceUser ?? null)
  const [status, setStatus] = useState<SyncStatus>(supabase ? "syncing" : "unconfigured")
  const [accountStatus, setAccountStatus] = useState<"restoring" | "connected" | "reconnecting" | "sign-in-required" | "signed-out">(
    workspaceUser === undefined ? "reconnecting" : workspaceUser ? "connected" : "signed-out",
  )
  const [pendingCount, setPendingCount] = useState(0)
  const [passwordRecovery, setPasswordRecovery] = useState<"checking" | "ready" | "invalid" | null>(passwordRecoveryRequested ? "checking" : null)
  const previous = useRef(data)
  const activeAccount = workspaceUser?.id ?? null
  const registering = useRef(false)
  const queueTask = useRef<Promise<void>>(Promise.resolve())
  const queueFailed = useRef(false)
  const syncTask = useRef<Promise<unknown>>(Promise.resolve())
  const [refresh, setRefresh] = useState(0)
  const syncedRefresh = useRef<number | null>(null)
  const recoverAuth = useRef<() => Promise<void>>(async () => {})
  const signingOut = useRef(false)

  useEffect(() => {
    if (!supabase) return
    const refreshSync = () => {
      if (document.visibilityState !== "hidden") {
        void recoverAuth.current()
        setRefresh((value) => value + 1)
      }
    }
    window.addEventListener("online", refreshSync)
    window.addEventListener("focus", refreshSync)
    window.addEventListener("examtrack:sync-wakeup", refreshSync)
    document.addEventListener("visibilitychange", refreshSync)
    const interval = window.setInterval(refreshSync, 30_000)
    const stopAnnounce = onAnnounce("app", refreshSync)
    return () => {
      stopAnnounce()
      window.removeEventListener("online", refreshSync)
      window.removeEventListener("focus", refreshSync)
      window.removeEventListener("examtrack:sync-wakeup", refreshSync)
      document.removeEventListener("visibilitychange", refreshSync)
      window.clearInterval(interval)
    }
  }, [])

  useEffect(() => {
    queueTask.current = queueTask.current.catch(() => {}).then(async () => {
      const old = previous.current
      if (old === data) return
      const accountId = user?.id ?? null
      if (!accountId || activeAccount !== accountId) return
      const changes = diffAppData(old, data)
      if (changes.length) {
        syncedRefresh.current = null
        setStatus("syncing")
        await pushAppChanges(accountId, changes)
        if (activeAccount !== accountId) return
      }
      previous.current = data
      queueFailed.current = false
    }).catch((error: unknown) => {
      queueFailed.current = true
      setStatus("error")
      console.error("Could not persist Focal sync changes:", error)
    })
  }, [activeAccount, data, refresh, user])

  useEffect(() => {
    if (!supabase || !user || accountStatus !== "connected") return
    let cancelled = false
    const task = syncTask.current.catch(() => {}).then(async () => {
      await queueTask.current
      if (queueFailed.current) throw new Error("Local sync changes could not be saved")
      if (cancelled || activeAccount !== user.id) return null
      // Applying the last projection and timer-only edits need no extra round trip.
      if (syncedRefresh.current === refresh) return null
      const merged = await syncAppData(data, user.id)
      const health = await appSyncHealth(user.id)
      if (cancelled || activeAccount !== user.id) return null
      syncedRefresh.current = refresh
      setPendingCount(health.pending)
      setStatus(health.pending || health.cursor < health.head ? "pending" : "synced")
      if (merged === data) return data
      // Decide against React's real current state: a ref updated after render misses an edit still waiting to render.
      setData((current) => {
        if (current !== data) return current // Edited while this sync ran; the next sync merges it.
        previous.current = merged
        return merged
      })
      return merged
    })
    syncTask.current = task
    task.catch((error: unknown) => {
      if (cancelled) return
      console.error("Focal sync failed:", error)
      setStatus(typeof navigator !== "undefined" && !navigator.onLine ? "pending" : "error")
      void appSyncHealth(user.id).then((health) => setPendingCount(health.pending)).catch(() => {})
    })
    return () => { cancelled = true }
  }, [accountStatus, activeAccount, data, refresh, setData, user])

  useEffect(() => {
    if (!supabase) return
    const client = supabase
    let accountEpoch = 0
    let connected = Boolean(activeAccount)
    let restoring = false
    let disposed = false
    if (passwordRecoveryRequested) {
      void (async () => {
        const initialized = await client.auth.initialize()
        const { data, error } = await client.auth.getSession()
        if (!disposed) setPasswordRecovery(!initialized.error && !error && data.session ? "ready" : "invalid")
      })().catch(() => { if (!disposed) setPasswordRecovery("invalid") })
    }
    const acceptUser = (current: User | null) => {
      ++accountEpoch
      if (current?.id !== workspaceUser?.id) {
        if (!registering.current) changeWorkspace(current)
        return
      }
      setUser(current)
      connected = Boolean(current)
      if (!current) { setPendingCount(0); setAccountStatus("signed-out"); return }
      void appSyncHealth(current.id).then((health) => { if (!disposed) setPendingCount(health.pending) }).catch(() => {})
      setAccountStatus("connected")
      setStatus("syncing")
      setRefresh((value) => value + 1)
    }
    const restore = async () => {
      if (restoring || connected || signingOut.current || registering.current || disposed) return
      restoring = true
      const epoch = accountEpoch
      try {
        const { data: { session }, error } = await client.auth.getSession()
        if (disposed || epoch !== accountEpoch) return
        if (error) { setAccountStatus(requiresSignIn(error) ? "sign-in-required" : "reconnecting"); return }
        acceptUser(session?.user ?? null)
      } catch {
        if (!disposed && epoch === accountEpoch) setAccountStatus("reconnecting")
      } finally {
        restoring = false
      }
    }
    recoverAuth.current = restore
    const reconnecting = () => { ++accountEpoch; connected = false; setAccountStatus("reconnecting") }
    const required = () => { ++accountEpoch; connected = false; setAccountStatus("sign-in-required") }
    window.addEventListener("focal:auth-reconnecting", reconnecting)
    window.addEventListener("focal:auth-required", required)
    const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
      // Keep callbacks synchronous. The workspace already has the startup session.
      if (disposed) return
      if (event === "PASSWORD_RECOVERY") setPasswordRecovery("ready")
      // Refocus already wakes sync. A token rotation can be part of a running
      // RPC retry, so starting another pass here can loop on repeated 401s.
      if (connected && session?.user.id === activeAccount &&
          (event === "SIGNED_IN" || event === "TOKEN_REFRESHED" || event === "INITIAL_SESSION")) return
      if (session) { acceptUser(session.user); return }
      if (event === "INITIAL_SESSION") {
        // The SDK also emits null on error. Only a confirmed guest can skip rechecking.
        if (workspaceUser !== null) {
          connected = false
          if (workspaceUser) setAccountStatus("restoring")
          void Promise.resolve().then(restore)
        }
        return
      }
      if (event === "SIGNED_OUT") {
        setPasswordRecovery((current) => current ? "invalid" : null)
        connected = false
        acceptUser(null)
      }
    })
    return () => {
      disposed = true
      ++accountEpoch
      recoverAuth.current = async () => {}
      subscription.unsubscribe()
      window.removeEventListener("focal:auth-reconnecting", reconnecting)
      window.removeEventListener("focal:auth-required", required)
    }
  }, [activeAccount])

  function finishPasswordRecovery() {
    const url = new URL(window.location.href)
    url.searchParams.delete("reset-password")
    url.hash = ""
    window.history.replaceState(window.history.state, "", url)
    setPasswordRecovery(null)
  }

  return {
    configured: Boolean(supabase),
    guestData: user ? null : data,
    user,
    status: supabase && accountStatus !== "connected" ? accountStatus : status,
    pendingCount,
    passwordRecovery,
    finishPasswordRecovery,
    retry: () => {
      void recoverAuth.current()
      if (!user) return
      setStatus("syncing")
      setRefresh((value) => value + 1)
    },
    signIn: async (email: string, password: string) => {
      if (!supabase) throw new Error("Supabase is not configured.")
      if (!user && !saveAppData(data)) throw new Error("Export your guest work or free storage before signing in.")
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) throw error
    },
    signUp: async (email: string, password: string, bringGuest: boolean) => {
      if (!supabase || user) throw new Error("Create an account from a guest workspace.")
      if (!saveAppData(data)) throw new Error("Export your guest work or free storage before creating an account.")
      registering.current = true
      try {
        const { data: created, error } = await supabase.auth.signUp({ email, password })
        if (error) throw error
        // Use the new account id, never an email address or a previous owner's backup.
        if (bringGuest && created.user && (created.session || created.user.identities?.length)) {
          try {
            await copyGuestSessions(created.user.id)
            copyGuestData(data, created.user.id)
          }
          catch {
            if (!created.session) throw new Error("Account created. Your guest work could not be copied. Export it here before signing in.")
            // Never strand a signed-in account on the guest document if storage is full.
            location.replace("/settings/account?guestCopy=failed")
            return true
          }
        }
        if (created.session) {
          try {
            sessionStorage.setItem(`focal:signup:${created.session.user.id}`, bringGuest ? "copied" : "separate")
          } catch { /* A private browser may skip the one-time confirmation. */ }
          changeWorkspace(created.session.user)
        }
        return Boolean(created.session)
      } finally { registering.current = false }
    },
    resetPassword: async (email: string) => {
      if (!supabase) throw new Error("Supabase is not configured.")
      // Desktop email links finish on the hosted Site URL in the user's browser.
      const { error } = await supabase.auth.resetPasswordForEmail(email, import.meta.env.VITE_DESKTOP
        ? undefined : { redirectTo: new URL("?reset-password=1", window.location.href).href })
      if (error) throw error
    },
    updatePassword: async (password: string) => {
      if (!supabase || passwordRecovery !== "ready") throw new Error("Open a valid password reset link from your email first.")
      const { error } = await supabase.auth.updateUser({ password })
      if (error) throw error
      finishPasswordRecovery()
    },
    deleteAccount: async (password: string) => {
      if (!supabase || !user?.email) throw new Error("Sign in again to delete your account.")
      // The server only accepts a session whose password was just entered.
      const { data: signedIn, error: authError } = await supabase.auth.signInWithPassword({ email: user.email, password })
      if (authError) throw authError.code === "invalid_credentials" ? new Error("That password is incorrect.") : authError
      if (signedIn.user.id !== user.id) throw new Error("Account changed. Sign in again.")
      for (;;) {
        const { data: files, error } = await supabase.rpc("delete_account", { p_expected_user_id: user.id })
        if (error) throw error
        if (!files.length) break
        const { data: removed, error: storageError } = await supabase.storage.from(MISTAKE_ATTACHMENTS_BUCKET).remove(files)
        if (storageError) throw storageError
        if (!removed.length) throw new Error("Could not remove your saved images, so your account was not deleted. Try again.")
      }
      signingOut.current = true
      try {
        localStorage.setItem(ERASE_ACCOUNT_KEY, user.id)
        sessionStorage.setItem("focal:account-deleted", "1")
        const { error } = await supabase.auth.signOut({ scope: "local" })
        if (error) throw error
      } catch {
        throw new Error("Your account was deleted, but this device is still signed in. Sign out to finish.")
      } finally { signingOut.current = false }
    },
    signOut: async () => {
      if (!supabase) return
      await queueTask.current
      saveAppData(data)
      if (queueFailed.current && activeAccount) {
        // A bootstrapped account will project the durable queue over its snapshot on return.
        try { await pushAppChanges(activeAccount, diffAppData(previous.current, data)) }
        catch { throw new Error("Couldn’t store your pending changes. Free space or export a backup before signing out.") }
      }
      signingOut.current = true
      try {
        // Supabase defaults to global sign-out, which also revokes Folio and other devices.
        const { error } = await supabase.auth.signOut({ scope: "local" })
        if (error) throw error
      } finally { signingOut.current = false }
    },
  }
}
