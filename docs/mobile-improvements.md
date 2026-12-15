# Mobile Improvements (Historical)

Focal's phone app is its installable PWA. This document summarises a 153-item pass covering startup speed, push notifications, navigation, software keyboards, touch targets, responsive layout, reliability, and copy clarity, shipped with zero new dependencies.

First-load JavaScript dropped from 316 KB to 297 KB gzipped (entry chunk 863 KB to 772 KB raw), and a 558 KB grade dataset was moved off the initial critical path.

## Startup Speed and Caching

- Stopped preloading the 558 KB grade distribution dataset at launch; non-reference pages now load it in idle time while pages that need it fetch immediately.
- Removed `zod` from the initial entry chunk using a small validator with matching rules.
- Restricted idle route warming to daily pages and form sheets, warming chunks sequentially and skipping 2G/3G and Data Saver connections.
- Added database preconnect, painted saved dark/light background and status bar colour before JS executes, and showed a static Focal wordmark during cold load.
- Highlighted tapped tabs immediately, kept the current view visible while the next route loads, and delayed page spinners so fast transitions never flash them.
- Deferred update checks past first paint (throttled to every 5 minutes on resume) and throttled push-subscription verification to every 6 hours.
- Cached fonts at the CDN for 30 days and reference datasets with `stale-while-revalidate`.
- Downsized mistake and AI-import camera photos before upload to stay under the 5 MB limit, and decoded saved images lazily off the main thread.

## Notifications

- Delivered focus, break, exam reading/writing, and SAC endings to locked phones via server Web Push (`push_timer_alerts`), retracting alerts on pause/stop/replace, deduplicating with open-page alerts, dropping alerts waking more than 2 minutes late, and never cancelling another device's timer alert.
- Sent timer pushes with high urgency, 3-minute TTL, meaningful titles, monochrome Android badges, vibration, and accurate timestamps.
- Automatically re-registered rotated push subscriptions and synced quiet hours / daily reminders to time-zone changes.
- Added Home Screen app icon badge counts for due mistakes and planned tasks (with a Settings toggle), cleared delivered notifications on app open, and skipped daily nudges once a session has started.
- Requested notification permission when starting a first timer, routed SAC alerts to the Timer tab, stopped test alerts jumping to the timer, fell back to a fresh window on iOS if focus fails, and updated settings/timer help text.

## Navigation and App Shell

- Added history entries for pages, dialogs, side sheets, confirmation prompts, full-screen search, and the exam editor so Android's Back button closes overlays first, respects unsaved-changes guards, and skips dead entries.
- Opened new pages at the top, restored scroll positions on return, scrolled to top on active-tab re-tap, cleared launch query params after reading, and enabled `?view=` deep links to any view.
- Added **Review mistakes** and **Log a mistake** Home Screen shortcuts with icons, maskable Android icons, manifest language/categories/orientation, `mobile-web-app-capable`, native-themed date/time pickers, disabled auto-linked dates/numbers, and locked iOS rotation text scale.
- Added an **Install** button in Settings, a one-time second-visit install prompt, a phone-header Offline chip, a custom offline first-launch page, and precached notification icons.

## Software Keyboard and Forms

- Tracked software keyboard insets on iOS and Android to hide the tab bar while typing and lift bottom sheets, side sheets, search results, exam editor, chat composer, and toasts above the keyboard.
- Centred focused fields when the keyboard opens, kept Tab/Next targets clear of fixed bars, and stopped mobile text inputs and textareas from auto-focusing on open.
- Switched numeric inputs to decimal pads (`inputMode="decimal"`), selected pre-filled numeric values on focus, disabled auto-capitalisation on email/URL fields, set `Search` / `Send` action keys, fixed iOS date/time overflow and alignment, hid touch resize handles, and normalised iOS search input styling.

## Touch Targets and Gestures

- Enforced 44 px minimum touch targets across buttons, duration chips, disclosure rows, standalone links, checkboxes, switches, and radios.
- Disabled long-press label selection on buttons, hid keyboard shortcut hints on touch devices, and surfaced chat row menus and chart/heatmap details on tap while letting horizontal chart swipes scroll the page without focus outlines.
- Routed phone exports and friend invites through the Web Share API (`<a download>` fails in iOS standalone PWAs).
- Added swipe left/right day switching in Calendar, drag-to-dismiss bottom sheets with handles, tab-bar press animation, subtle Android haptics (tab switch, review rating, timer end), readable tab badge placement, and timetable today-column opening with scroll snapping.

## Responsive Layout

- Lifted the mistake-review rating bar above the tab bar and tightened rating buttons for card visibility.
- Consolidated form-sheet actions into one row, compacted phone sheet headers, kept long descriptions screen-reader-only on phones, and kept headers, close buttons, tall dialogs, and the exam editor clear of status bars and safe areas.
- Adopted dynamic viewport units (`dvh`/`dvw`) in SAC marking, paper performance, and the More sheet; fixed landscape notch clearance, moved/shrunk the tab bar in landscape, prevented sideways scroll from triggering browser back, and hid horizontal tab-row scrollbars.

## Reliability and Copy Clarity

- Kept timers accurate across phone sleep, persisted state on `visibilitychange` (before iOS kills background tabs), and added optional screen wake lock during timed papers, SACs, and focus timers.
- Fixed singular/plural phrasing across mistake rows, review results, Stoplight revise, bulk edits, VCAA counts, timeline merges, and review-reduction previews; removed "Difficulty unrated" badges; and added a Friends overview for signed-out visitors.

## Verification

Validated with `bun run check`, `bun run build`, `bun run build:desktop`, existing Vitest tests, headless Chromium mobile viewport audits (320, 390, and 768 px) with service worker active, Postgres validation of `0042_timer_push_alerts.sql`, and equivalence checks for the new preference validator. Physical iPhone/Android hardware, real push delivery, real software keyboards, haptics, share sheets, wake lock, and live Supabase sync were not exercised in that pass.
