import type { AppView } from "./app-view"
import { IS_PREVIEW } from "./host"

const token = import.meta.env.VITE_POSTHOG_TOKEN?.trim()
const host = import.meta.env.VITE_POSTHOG_HOST?.trim().replace(/\/+$/, "") || "https://us.i.posthog.com"
let visitor: string | undefined

export function capture(event: "$pageview" | "onboarding_finished" | "exam_logged" | "mistake_reviewed", view?: AppView | "home") {
  if (!token?.startsWith("phc_") || IS_PREVIEW || !crypto.randomUUID || navigator.doNotTrack === "1" || ("globalPrivacyControl" in navigator && navigator.globalPrivacyControl)) return

  if (!visitor) {
    visitor = crypto.randomUUID()
    try {
      visitor = sessionStorage.getItem("focal:posthog") || visitor
      sessionStorage.setItem("focal:posthog", visitor)
    } catch { /* With storage blocked, the ID lasts only until reload. */ }
  }

  const now = new Date().toISOString()
  const version = import.meta.env.VITE_APP_VERSION
  // ponytail: best effort only. Use the SDK's batch queue if offline delivery becomes necessary.
  void fetch(`${host}/i/v1/analytics/events`, {
    method: "POST",
    keepalive: true,
    credentials: "omit",
    referrerPolicy: "no-referrer",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "PostHog-Sdk-Info": `focal/${version}`,
      "PostHog-Request-Id": crypto.randomUUID(),
      "PostHog-Attempt": "1",
      "PostHog-Request-Timestamp": now,
    },
    body: JSON.stringify({
      created_at: now,
      batch: [{
        event, uuid: crypto.randomUUID(), distinct_id: visitor, timestamp: now,
        options: { process_person_profile: false },
        properties: {
          $geoip_disable: true,
          $pathname: view && `/${view}`,
          platform: import.meta.env.VITE_DESKTOP ? "desktop" : "web",
          version,
        },
      }],
    }),
  }).catch(() => {})
}
