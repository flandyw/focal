import { timingSafeEqual } from "node:crypto"

import { createClient } from "@supabase/supabase-js"

import { createSender, dispatchJobs } from "./push/delivery.js"
import { manageSubscription } from "./push/subscriptions.js"
import { json } from "./request.js"

function configuration() {
  const url = process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  const publicKey = process.env.WEB_PUSH_PUBLIC_KEY
  const privateKey = process.env.WEB_PUSH_PRIVATE_KEY
  const subject = process.env.WEB_PUSH_SUBJECT

  const secret = process.env.CRON_SECRET
  if (!url || !key || !publicKey || !privateKey || !subject || !secret) return null
  return { url, key, secret, vapid: { subject, publicKey, privateKey } }
}

export async function handlePush(request: Request): Promise<Response> {
  const config = configuration()
  const dispatch = new URL(request.url).searchParams.get("dispatch") === "1"

  if (request.method === "GET" && !dispatch)
    return json({ configured: !!config, publicKey: config?.vapid.publicKey ?? null })
  if (!config) return json({ error: "Push reminders aren’t available on this server yet." }, 503)
  const send = createSender(config.vapid)
  const db = createClient(config.url, config.key, { auth: { persistSession: false, autoRefreshToken: false } })
  try {
    if (dispatch) {
      if (request.method !== "GET" && request.method !== "POST") return json({ error: "Method not allowed" }, 405)
      const supplied = Buffer.from(request.headers.get("authorization") ?? "")
      const expected = Buffer.from(`Bearer ${config.secret}`)
      if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected))
        return json({ error: "Unauthorized" }, 401)

      const { sent, failed } = await dispatchJobs(db, send)
      return json({ sent, failed }, failed ? 503 : 200)
    }

    if (!["POST", "PUT", "DELETE"].includes(request.method)) return json({ error: "Method not allowed" }, 405)
    const token = request.headers.get("authorization")?.replace(/^Bearer /, "")
    if (!token) return json({ error: "Sign in to enable push reminders." }, 401)
    const {
      data: { user },
      error: authError,
    } = await db.auth.getUser(token)
    if (authError || !user) return json({ error: "Sign in again to manage push reminders." }, 401)

    return await manageSubscription(request, db, send, user.id)
  } catch {
    return json({ error: "Push reminders are temporarily unavailable. Try again later." }, 503)
  }
}
