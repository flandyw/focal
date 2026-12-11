import { createClient } from "@supabase/supabase-js"

import { catalogResponse } from "./ai/catalog.js"
import { inputSchema, overviewInputSchema, type ChatContext } from "./ai/contracts.js"
import { streamConversation } from "./ai/conversation.js"
import { generateOverview } from "./ai/overview.js"
import { readJson, minuteQuota } from "./request.js"

const allowChat = minuteQuota(10)
const MAX_BYTES = 256 * 1024

async function authenticate(request: Request, fail: ChatContext["fail"]) {
  const token = /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1]
  if (!token) return fail("Sign in to Focal to chat.", 401)
  const url = process.env.VITE_SUPABASE_URL
  const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!url || !key) return fail("Chat account access is not configured on the server.", 503)
  const sb = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  })
  let userId: string
  try {
    const { data, error } = await sb.auth.getUser(token)
    if (error || !data.user) return fail("Your session expired. Sign in again to chat.", 401)
    userId = data.user.id
  } catch {
    return fail("Could not verify your account. Try again.", 503)
  }

  return { sb, userId }
}

export async function handleChat(request: Request): Promise<Response> {
  const origin = request.headers.get("origin")
  const allowed = [
    new URL(request.url).origin,
    "http://localhost:1420",
    "http://tauri.localhost",
    "https://tauri.localhost",
    "tauri://localhost",
  ]
  if (origin && !allowed.includes(origin)) return new Response("Forbidden", { status: 403 })
  const headers = new Headers({ "cache-control": "no-store" })
  if (origin) {
    headers.set("access-control-allow-origin", origin)
    headers.set("access-control-allow-headers", "authorization, content-type")
    headers.set("access-control-allow-methods", "GET, POST, OPTIONS")
    headers.set("vary", "Origin")
  }
  const fail = (message: string, status: number) => new Response(message, { status, headers })
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers })
  if (!["GET", "POST"].includes(request.method)) {
    headers.set("allow", "GET, POST, OPTIONS")
    return fail("Method not allowed", 405)
  }

  const account = await authenticate(request, fail)
  if (account instanceof Response) return account
  const context = { ...account, headers, fail, signal: request.signal }
  if (request.method === "GET") return catalogResponse(context)
  if (!allowChat(account.userId)) {
    headers.set("retry-after", "60")
    return fail("Too many chat requests. Try again in a minute.", 429)
  }

  const body = await readJson(request, MAX_BYTES)
  if (body.status === 413) return fail("This conversation is too long. Start a new chat.", 413)
  const invalid = () => fail("Invalid chat request. Start a new chat and try again.", 400)
  if (body.status === 400) return invalid()
  const input = body.value
  if (input && typeof input === "object" && "area" in input) {
    const result = overviewInputSchema.safeParse(input)
    return result.success ? generateOverview(context, result.data) : invalid()
  }
  const result = inputSchema.safeParse(input)
  return result.success ? streamConversation(context, result.data) : invalid()
}
