# PostHog setup

Focal uses the [PostHog Capture v1 API](https://posthog.com/docs/api/capture-v1) from the shared web and desktop frontend. Analytics is off when the token is blank.

## Configure a project

1. Open your PostHog project settings and copy the public **project token** beginning with `phc_`. All `VITE_` values ship in the client. Keep personal and secret API keys out of these variables.
2. Add these lines to the root `.env.local`, preserving any existing settings. Replace the example token. For EU Cloud, use `https://eu.i.posthog.com` as the host. US Cloud is the default.

   ```dotenv
   VITE_POSTHOG_TOKEN=phc_replace_me
   VITE_POSTHOG_HOST=https://us.i.posthog.com
   ```

3. Restart `bun run dev`. Use a separate development project if you want local events kept out of production.

## Verify delivery

Open `http://localhost:5173/app?view=calendar`, then navigate to Progress. In browser developer tools, filter Network by `/i/v1/analytics/events`. Inspect the POST response for an accepted event and check the payload for `$pathname` values of `/calendar` and `/progress`. In PostHog, open the activity feed and filter by `$pageview`.

If no request appears, check the build variables, browser content blockers, Do Not Track and Global Privacy Control. If requests fail, confirm the token and [ingestion region](https://posthog.com/docs/api/capture) match. Offline or blocked events are dropped.

## What gets measured

| Event | When it fires |
| --- | --- |
| `$pageview` | Homepage (`/home`) or a change of app screen, excluding embedded views and guided steps |
| `onboarding_finished` | The onboarding dialog finishes, including exits to sign-in |
| `exam_logged` | A new exam attempt is logged manually or from the timer |
| `mistake_reviewed` | A review rating is submitted, even if later undone |

Break down pageviews by `$pathname` to compare screens. All events include `platform` and `version`. The random visitor ID lives in session storage, so unique counts approximate tab sessions and cannot measure returning students across sessions. Focal requests no person profiles or GeoIP enrichment. It sends no account details, scores, study content, raw URLs or referrers. PostHog still receives normal network metadata such as IP address and browser headers. There is no automatic click tracking or session replay.

## Release or disable

Review your privacy notice and consent requirements before enabling collection. Focal respects Do Not Track and Global Privacy Control. It has no in-app consent prompt.

- **Web** — Set the two variables in the intended Vercel environment and redeploy. Leave the token unset in preview environments if you want to exclude them.
- **Desktop** — Supply the variables when building the desktop frontend with `bun run build:desktop` or packaging with `bun run tauri build`. Check for `platform = desktop` in PostHog.
- **Disable** — Clear the token, rebuild and redistribute. Previously installed desktop builds retain their compiled settings.
