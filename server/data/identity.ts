import { AsyncLocalStorage } from "node:async_hooks"
import { createHash } from "node:crypto"

import { createClient, type SupabaseClient } from "@supabase/supabase-js"

const CONNECTION_TTL_MS = 5 * 60_000
type Connection = { sb: SupabaseClient; userId: string }
type Identity = { userId: string; session?: Connection }
const identity = new AsyncLocalStorage<Identity>()
const connections = new Map<string, { at: number; connection: Promise<Connection> }>()

/** stdio has one user for the whole process: the owner of FOCAL_MCP_TOKEN. */
let stdioUser: string | undefined
export async function authenticateStdioToken(token: string | undefined) {
  stdioUser = (token && (await resolveToken(token))) || undefined
  if (!stdioUser) throw new Error("Set FOCAL_MCP_TOKEN to a valid access token (Settings > MCP access).")
}

export function currentUserId() {
  const userId = identity.getStore()?.userId ?? stdioUser
  if (!userId) throw new Error("No authenticated user for this request.")
  return userId
}

export const asUser = <T>(userId: string, work: () => Promise<T>) => identity.run({ userId }, work)
export const asSession = <T>(sb: SupabaseClient, userId: string, work: () => Promise<T>) =>
  identity.run({ userId, session: { sb, userId } }, work)

const adminClient = () => {
  const url = process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error("Set VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.")
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
}

/** The owner of an access token, or null. Needs the service role: tokens are not readable by clients. */
export async function resolveToken(token: string): Promise<string | null> {
  const hash = createHash("sha256").update(token).digest("hex")
  const admin = adminClient()
  const { data, error } = await admin
    .from("mcp_tokens")
    .select("id, user_id")
    .eq("token_hash", hash)
    .is("revoked_at", null)
    .maybeSingle()
  if (error) throw new Error(`Token lookup failed: ${error.message}`)
  if (!data) return null
  void admin
    .from("mcp_tokens")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", data.id)
    .then(() => {})
  return data.user_id
}

/**
 * A user-scoped session without the user's password: the service role mints a magic-link token (no email
 * is sent) and the client redeems it, so every RPC runs with that user's own JWT.
 */
async function signIn(userId: string): Promise<Connection> {
  const admin = adminClient()
  const { data: found, error: lookup } = await admin.auth.admin.getUserById(userId)
  if (lookup || !found.user.email) throw new Error("Focal account not found.")
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: found.user.email,
  })
  if (linkError) throw new Error(`Focal sign-in failed: ${linkError.message}`)
  const sb = createClient(process.env.VITE_SUPABASE_URL!, process.env.VITE_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { error } = await sb.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: "magiclink" })
  if (error) throw new Error(`Focal sign-in failed: ${error.message}`)
  return { sb, userId }
}

export function connect(): Promise<Connection> {
  const session = identity.getStore()?.session
  if (session) return Promise.resolve(session)
  const userId = currentUserId()
  const now = Date.now()
  for (const [id, cached] of connections) if (now - cached.at >= CONNECTION_TTL_MS) connections.delete(id)
  if (!connections.has(userId)) {
    const connection = signIn(userId).catch((error) => {
      if (connections.get(userId)?.connection === connection) connections.delete(userId)
      throw error
    })
    connections.set(userId, { at: now, connection })
  }
  return connections.get(userId)!.connection
}

/** One RPC as the signed-in user. An expired login is re-established once. */
export async function rpc(fn: string, args: (userId: string) => object): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    const { sb, userId } = await connect()
    const { data, error, status } = await sb.rpc(fn, args(userId))
    if (!error) return data
    const expired = status === 401 || ["PGRST301", "PGRST303"].includes(error.code)
    if (!expired || attempt > 0 || identity.getStore()?.session) throw new Error(`${fn}: ${error.message}`)
    connections.delete(userId)
  }
}
