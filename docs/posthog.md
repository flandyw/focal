# PostHog Analytics Setup

Focal supports optional product analytics through the [PostHog Capture v1 API](https://posthog.com/docs/api/capture-v1) from the shared web and desktop frontend (`src/lib/posthog.ts`). Analytics stays completely disabled when `VITE_POSTHOG_TOKEN` is empty.

## Project Configuration

1. In your PostHog project settings, copy the public **project token** (starting with `phc_`). Because all `VITE_` variables are bundled into the client, never put personal or secret API keys here.
2. Add the variables to `.env.local` at the repository root (preserving existing entries). US Cloud is the default host; for EU Cloud, set `https://eu.i.posthog.com`.

   ```dotenv
   VITE_POSTHOG_TOKEN=phc_replace_me
   VITE_POSTHOG_HOST=https://us.i.posthog.com
   ```

3. Restart `bun run dev`. Use a separate development project if you want to keep local traffic out of production.

## Verifying Delivery

Open `http://localhost:5173/app?view=calendar`, then switch to **Progress**. In browser DevTools, filter Network requests by `/i/v1/analytics/events` and confirm the `POST` requests succeed with `$pathname` values `/calendar` and `/progress`. In PostHog, check the activity feed filtered by `$pageview`.

If no requests appear, check that `VITE_POSTHOG_TOKEN` is set, and check browser content blockers, Do Not Track, and Global Privacy Control. If requests fail, confirm the token matches the configured [ingestion region](https://posthog.com/docs/api/capture). Offline or blocked events are dropped silently.

## Measured Events

| Event | Trigger |
| --- | --- |
| `$pageview` | Public homepage (`/home`) or app screen changes, excluding embedded views and guided tour steps |
| `onboarding_finished` | Onboarding dialog closes, including exiting to sign in |
| `exam_logged` | A new exam attempt is logged manually or from the study timer |
| `mistake_reviewed` | A mistake review rating is submitted (even if later undone) |

Every event includes `platform` and `version`; break down `$pageview` by `$pathname` to compare screens.

## Privacy Defaults

- The random visitor ID is stored in `sessionStorage`, so unique counts approximate tab sessions and do not track returning students across sessions.
- Focal disables person profiles and GeoIP enrichment, and never sends account identifiers, scores, study content, raw URLs, or referrers. PostHog still receives standard HTTP network metadata such as IP address and browser headers.
- Automatic click tracking and session replay are not used.
- Focal honours Do Not Track and Global Privacy Control. It does not display an in-app consent banner, so review your privacy notice and consent obligations before enabling analytics.

## Deployment and Disabling

- **Web:** set `VITE_POSTHOG_TOKEN` and `VITE_POSTHOG_HOST` in the target Vercel environment and redeploy. Leave `VITE_POSTHOG_TOKEN` unset in preview environments to exclude them.
- **Desktop:** provide both variables when running `bun run build:desktop` or `bun run tauri build`, and verify `platform = desktop` in PostHog.
- **Disable:** clear `VITE_POSTHOG_TOKEN`, rebuild, and redeploy or redistribute. Existing installed desktop binaries retain the values compiled into them.
