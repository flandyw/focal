import type { SupabaseClient } from "@supabase/supabase-js"

import { parseNotificationPreferences } from "../../src/lib/notification-preferences.js"
import { readJson, json } from "../request.js"
import { validEndpoint, type Send } from "./delivery.js"

export async function manageSubscription(request: Request, db: SupabaseClient, send: Send, userId: string) {
  const body = await readJson(request, 8192)
  if (body.status === 413) return json({ error: "Request too large" }, 413)
  if (body.status === 400) return json({ error: "Invalid JSON" }, 400)
  const input = body.value as Record<string, unknown>
  if (!input || typeof input !== "object" || !validEndpoint(input.endpoint))
    return json({ error: "Invalid push subscription" }, 400)
  if (request.method === "POST" && new URL(request.url).searchParams.get("test") === "1") {
    const { data, error } = await db
      .from("push_subscriptions")
      .select("endpoint,p256dh,auth")
      .eq("user_id", userId)
      .eq("endpoint", input.endpoint)
      .maybeSingle()
    if (error) throw error
    if (!data) return json({ error: "This device isn’t registered. Disable and re-enable reminders." }, 404)
    try {
      await send(data, "Test notification. Reminders are working on this device.", "focal-test", "/")
    } catch (error) {
      // Surface the push service's reason (e.g. 403 BadJwtToken) so misconfiguration is diagnosable from the app.
      const { statusCode, body } = error as { statusCode?: number; body?: string }
      return json(
        {
          error:
            `Push service rejected the test${statusCode ? ` (${statusCode})` : ""}: ${body || String(error)}`.slice(
              0,
              300,
            ),
        },
        502,
      )
    }
    return json({ ok: true })
  }
  if (request.method === "POST") {
    const { data, error } = await db
      .from("push_subscriptions")
      .select("planned,friends,preferences")
      .eq("user_id", userId)
      .eq("endpoint", input.endpoint)
      .maybeSingle()
    if (error) throw error
    return json(data ? { ...data.preferences, planned: data.planned, friends: data.friends } : null)
  }
  if (request.method === "DELETE") {
    await db.from("push_subscriptions").delete().eq("user_id", userId).eq("endpoint", input.endpoint).throwOnError()
    return json({ ok: true })
  }

  return saveSubscription(db, userId, input.endpoint, input)
}

async function saveSubscription(db: SupabaseClient, userId: string, endpoint: string, input: Record<string, unknown>) {
  const keys = input.keys as Record<string, unknown> | undefined
  if (
    !keys ||
    typeof keys.p256dh !== "string" ||
    typeof keys.auth !== "string" ||
    !/^[A-Za-z0-9_-]{87}$/.test(keys.p256dh) ||
    !/^[A-Za-z0-9_-]{22}$/.test(keys.auth) ||
    typeof input.planned !== "boolean" ||
    typeof input.friends !== "boolean"
  )
    return json({ error: "Invalid push subscription" }, 400)
  const { data: existing, error: existingError } = await db
    .from("push_subscriptions")
    .select("user_id,p256dh,auth,preferences,enabled_at")
    .eq("endpoint", endpoint)
    .maybeSingle()
  if (existingError) throw existingError
  if (existing && existing.user_id !== userId && (keys.p256dh !== existing.p256dh || keys.auth !== existing.auth)) {
    return json({ error: "This device is registered to another account. Disable reminders there first." }, 409)
  }
  const own = existing?.user_id === userId ? existing : null
  const preferences = parseNotificationPreferences({ cheers: input.friends, ...own?.preferences, ...input })
  if (!preferences) return json({ error: "Invalid notification preferences. Check the times and timezone." }, 400)
  const { count, error: countError } = await db
    .from("push_subscriptions")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
  if (countError) throw countError
  if ((count ?? 0) >= 20) {
    const { data } = await db
      .from("push_subscriptions")
      .select("id")
      .eq("user_id", userId)
      .eq("endpoint", endpoint)
      .maybeSingle()
    if (!data) return json({ error: "Too many devices. Disable reminders on an old device first." }, 409)
  }
  await db
    .from("push_subscriptions")
    .upsert(
      {
        user_id: userId,
        endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        planned: input.planned,
        friends: input.friends,
        preferences,
        enabled_at: own?.enabled_at ?? new Date().toISOString(),
      },
      { onConflict: "endpoint" },
    )
    .throwOnError()
  return json({ ok: true })
}
