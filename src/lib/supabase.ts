import { createClient, type AuthError, type Session, type SupabaseClient, type SupportedStorage } from "@supabase/supabase-js"
import { IS_PREVIEW } from "./host"

export function isSecureEndpoint(value: string | undefined): boolean {
  if (!value) return false
  try {
    const url = new URL(value)
    return url.protocol === "https:" || (
      url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    )
  } catch {
    return false
  }
}

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

// Capture recovery intent before the SDK consumes the callback URL.
const authHash = new URLSearchParams(typeof window === "undefined" ? "" : window.location.hash.slice(1))
export const passwordRecoveryRequested = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search).has("reset-password")
  || authHash.get("type") === "recovery" || authHash.has("error")

export let supabase: SupabaseClient | null = null

/** Desktop calls this once its encrypted storage adapter is available. */
export function configureSupabase(storage?: SupportedStorage) {
  if (IS_PREVIEW || !url || !key || !isSecureEndpoint(url)) return
  const authPrefix = new URL("auth/v1/", url.replace(/\/+$/, "") + "/").href
  if (typeof document !== "undefined") {
    document.head.append(Object.assign(document.createElement("link"), { rel: "preconnect", href: url, crossOrigin: "anonymous" }))
  }
  supabase = createClient(url, key, {
    auth: { storage },
    global: {
      fetch(input, init) {
        // Bound each auth attempt. The SDK owns refresh backoff and token rotation.
        if (typeof input !== "string" || !input.startsWith(authPrefix)) return fetch(input, init)
        const timeout = AbortSignal.timeout(12_000)
        const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout
        return fetch(input, { ...init, signal })
      },
    },
  })
}

if (!import.meta.env.VITE_DESKTOP) configureSupabase()

export function requiresSignIn(error: AuthError) {
  return [400, 401, 422].includes(error.status ?? 0)
}

async function accountSession(accountId: string, pending: Promise<{ data: { session: Session | null }; error: AuthError | null }>) {
  const { data: { session }, error } = await pending.catch((cause: unknown) => {
    // Desktop credential storage can reject before the SDK returns an auth result.
    window.dispatchEvent(new Event("focal:auth-reconnecting"))
    throw Object.assign(new Error("Focal login is reconnecting."), { code: "28000", cause })
  })
  if (error || !session) {
    window.dispatchEvent(new Event(!error || requiresSignIn(error) ? "focal:auth-required" : "focal:auth-reconnecting"))
    throw Object.assign(new Error("Focal login needs attention."), { code: "28000", cause: error })
  }
  if (session.user.id !== accountId) {
    throw Object.assign(new Error("Sign in to the account that owns these changes."), { code: "28000" })
  }
  return session
}

type SyncResult = { status: number; error: { code?: string } | null }

function unauthorized(result: SyncResult) {
  return result.status === 401 || ["PGRST301", "PGRST303"].includes(result.error?.code ?? "")
}

// Both queues can wake each other. A rejected RPC after a successful refresh
// warrants a pause, but only Auth can tell us the session has ended.
let refreshAfter = 0

/** Both outboxes retain their owner and their writes while Auth reconnects. */
export async function withSupabaseSession<T extends SyncResult>(
  accountId: string, request: () => PromiseLike<T>,
): Promise<T> {
  if (!supabase) throw new Error("Cloud sync is not configured.")
  const auth = supabase.auth
  const session = await accountSession(accountId, auth.getSession())
  const result = await request()
  if (!unauthorized(result)) return result
  // The SDK deduplicates exchanges. Reuse a token another lane has already refreshed.
  const current = await accountSession(accountId, auth.getSession())
  if (current.access_token === session.access_token) {
    if (Date.now() < refreshAfter) {
      window.dispatchEvent(new Event("focal:auth-reconnecting"))
      return result
    }
    await accountSession(accountId, auth.refreshSession())
  }
  // A 401 did not apply the request. Keep its original mutation ID for the retry.
  const retry = await request()
  if (unauthorized(retry)) {
    refreshAfter = Date.now() + 15_000
    window.dispatchEvent(new Event("focal:auth-reconnecting"))
  }
  return retry
}

// Both sync lanes tail the same feed. Share only a live request for the same
// owner and cursor. A later wakeup must be able to see a newer head.
export const FEED_PAGE_SIZE = 1000
const reads = new Map<string, Promise<unknown>>()

export function readSyncPage(accountId: string, cursor: number): Promise<unknown> {
  const key = `${accountId}:${cursor}`
  const pending = reads.get(key)
  if (pending) return pending
  const page = withSupabaseSession(accountId, () => supabase!.rpc("sync_read_changes", {
    p_after: cursor, p_limit: FEED_PAGE_SIZE, p_expected_user_id: accountId,
  })).then(({ data, error }) => {
    if (error) throw error
    return data
  }).finally(() => reads.delete(key))
  reads.set(key, page)
  return page
}
