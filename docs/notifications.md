# Mobile Installation and Notifications

## Installing Focal on Phones

Open **Settings -> Phone app** for platform install instructions and **Settings -> Notifications** to configure alerts on the current device.

- **iPhone and iPad (iOS/iPadOS 16.4+):** open Focal in Safari, choose **Share -> Add to Home Screen**, launch from the Home Screen icon, and enable reminders.
- **Android:** choose **Install app** or **Add to Home screen** in the browser menu. Android and desktop Chrome also show an **Install** button in Settings and a one-time prompt on the second visit.

Installation requires HTTPS (localhost is exempt during development). Once opened, the service worker caches the app shell and handles push notifications so Focal can launch offline.

## Reminder Types and Privacy

Signed-in users can toggle each alert type independently:

- **Planned study:** 0 to 60 minutes of notice before a planned block. Already-started, finished, or cancelled sessions are skipped. Plans created in Folio are included once synced.
- **Calendar deadlines and SACs:** same-day, 1-day, 3-day, or 7-day notice at your chosen time (or at the event's start time if earlier). Starts disabled by default.
- **Daily study nudge:** starts disabled by default and skips itself automatically once you start a study session that day. During your first seven study days, Today and Study timer suggest it until you dismiss the suggestion or turn on reminders.
- **Friends:** alerts when friends start studying, send cheers, or invite you to shared study sessions (requires `0043_friend_study_sessions.sql`). Accepted scheduled group sessions use your normal planned-study reminders.
- **Timer endings:** separate toggles for focus, break, exam reading, exam writing, and SAC time-up alerts. Focus and break alerts also respect **Study timer -> Pomodoro settings -> Alerts and flow -> Notifications**.

Notification bodies stay generic so subject names, study titles, and friend names do not appear on your lock screen. Subscriptions are scoped to each browser installation; signing out or switching accounts revokes the previous account's subscription.

Quiet hours use your device's saved time zone and drop alerts rather than queueing them (setting equal start and end times mutes all day). The Home Screen icon can display a badge count for due mistakes and planned tasks (**App icon badge**), and opening the app clears delivered notifications.

## Closed-App Timer Alerts

When reminders are enabled, the timer's next finish time is written to `push_timer_alerts` and delivered as a standard push notification within the one-minute dispatch tick, even when the phone is locked. Pausing or stopping clears the queued row. If the app is open, it displays the alert directly and removes the queued row. Local and push alerts share the `timer:<key>` tag to prevent duplicates. Without push reminders enabled, timer alerts only fire while Focal is open and may be delayed by browser throttling.

## Desktop Notifications

The Tauri desktop app uses `@tauri-apps/plugin-notification`. Synced study and friend reminders are polled every 30 seconds while Focal is open or minimised (requires sign-in, network access, and `0036_notification_preferences.sql`). Timer alerts work without an account, and closing the desktop app stops notifications. The test notification button bypasses quiet hours. Verify native delivery on packaged macOS, Windows, and Linux builds before releasing.

## Configuring Web Push

To enable closed-app Web Push notifications on your deployment:

1. Apply Supabase migrations in order, including `0033_web_push.sql`, `0034_web_push_wakeup.sql`, `0036_notification_preferences.sql`, and `0042_timer_push_alerts.sql`, before deploying the push handler. Existing subscription preferences are preserved.
2. Generate a persistent VAPID key pair:

   ```sh
   bunx web-push generate-vapid-keys --json
   ```

   Set `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY`, and `WEB_PUSH_SUBJECT` (a real `mailto:` address or public HTTPS contact URL) on the server along with `VITE_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Keep the private key server-only and stable; rotating it requires devices to toggle reminders off and on again.
3. Generate a random `CRON_SECRET` on the server and schedule an every-minute HTTPS `GET` or `POST` request to `/api/push?dispatch=1` with header `Authorization: Bearer <CRON_SECRET>` (never pass the secret in the query string). On Vercel Pro, a `* * * * *` cron job for `/api/push?dispatch=1` sends `CRON_SECRET` automatically. On Vercel Hobby (which only allows daily cron), use Supabase Cron or an external scheduler.
4. Deploy and enable reminders from an installed app. Alerts apply to events scheduled after opt-in.

### Supabase Cron Setup

Enable `pg_cron` and `pg_net` in the Supabase dashboard, store your cron secret in Vault as `focal_push_cron_secret`, and schedule the job (replace the origin with your deployed URL):

```sql
select cron.schedule('focal-web-push', '* * * * *', $$
  select net.http_post(
    url := 'https://your-focal.example/api/push?dispatch=1',
    headers := jsonb_build_object('Authorization', 'Bearer ' || (
      select decrypted_secret from vault.decrypted_secrets
      where name = 'focal_push_cron_secret'
    )),
    body := '{}'::jsonb
  );
$$);
```

### Instant Friend Wakeup

Migration `0034_web_push_wakeup.sql` triggers the dispatcher directly from Postgres when a friend starts a session or sends a cheer so those notifications arrive within seconds. Store the full dispatch URL in Vault to activate it (without this secret, the triggers are no-ops and the minute cron handles delivery):

```sql
select vault.create_secret('https://your-focal.example/api/push?dispatch=1', 'focal_push_dispatch_url');
```

Keep the minute cron active even with instant wakeup enabled, since planned-study, deadline, daily, timer, and retry deliveries depend on it.

### Dispatch Behaviour

Each tick claims up to 50 pending deliveries, retries transient errors after five minutes, and removes expired browser endpoints. Events older than 15 minutes are skipped to avoid flooding users after a scheduler outage. Subscriptions and delivery receipts are stored server-side only, outside the sync feed and exported app backups. Monitor scheduler responses for non-200 status codes and raise the batch size if 50 deliveries per tick saturates.
