import type { SupabaseClient } from "@supabase/supabase-js"
import webpush from "web-push"
type PushJob = {
  subscription_id: string
  endpoint: string
  p256dh: string
  auth: string
  event_key: string
  body: string
  path: string
}

export function validEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false
  try {
    const url = new URL(value)
    // Subscription endpoints are untrusted: never let the sender reach private hosts or arbitrary URLs.
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      ["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com", "notify.windows.com"].some(
        (host) => url.hostname === host || url.hostname.endsWith(`.${host}`),
      )
    )
  } catch {
    return false
  }
}

// Stored timer alerts carry their title in the key's `timer:<scope>:<title>:<at>` slot.
const titleFor = (tag: string) => (tag.startsWith("timer:") ? tag.split(":")[2] || "Focal" : "Focal")

export function createSender(vapidDetails: { subject: string; publicKey: string; privateKey: string }) {
  return (target: { endpoint: string; p256dh: string; auth: string }, body: string, tag: string, path: string) =>
    webpush.sendNotification(
      { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
      JSON.stringify({ title: titleFor(tag), body, tag, path }),
      {
        vapidDetails,
        TTL: tag.startsWith("timer:") ? 180 : 900,
        timeout: 8_000,
        // Every Focal push is user-visible and time-bound; without this, Android's Doze holds it until the next wake.
        urgency: "high",
      },
    )
}

export type Send = ReturnType<typeof createSender>

async function deliver(db: SupabaseClient, send: Send, job: PushJob) {
  const remove = async () => {
    await db.from("push_subscriptions").delete().eq("id", job.subscription_id).throwOnError()
    return "removed"
  }
  if (!validEndpoint(job.endpoint)) return remove()
  try {
    await send(job, job.body, job.event_key, job.path)
  } catch (error) {
    const status = error && typeof error === "object" && "statusCode" in error ? error.statusCode : undefined
    if (status === 404 || status === 410) return remove()
    console.error("push send failed", new URL(job.endpoint).hostname, status)
    return "failed"
  }
  await db
    .from("push_deliveries")
    .update({ delivered_at: new Date().toISOString() })
    .eq("subscription_id", job.subscription_id)
    .eq("event_key", job.event_key)
    .throwOnError()

  return "sent"
}

export async function dispatchJobs(db: SupabaseClient, send: Send) {
  const { data, error } = await db.rpc("push_claim")
  if (error) throw error
  const jobs = data as PushJob[]
  let sent = 0,
    failed = 0
  // Batches cap outbound work; leases let another run recover an interrupted invocation.
  for (let offset = 0; offset < jobs.length; offset += 10) {
    const results = await Promise.all(jobs.slice(offset, offset + 10).map((job) => deliver(db, send, job)))
    for (const result of results) {
      if (result === "sent") sent++
      if (result === "failed") failed++
    }
  }
  return { sent, failed }
}
