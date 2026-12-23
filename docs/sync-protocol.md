# Shared Sync Protocol

Focal Desktop, Focal Web, and Folio share one Supabase Auth project and one user-scoped change feed. Realtime serves only as a wakeup signal; the feed cursor is the source of truth. Study-session lifecycles run on a separate transactional protocol over canonical session rows.

## Canonical Study Sessions

`study_sessions` is the single shared table for study sessions. Each row stores its time blocks in a `segments` JSON array along with a `completed` flag and `metadata`. All clients mutate sessions only through `study_session_mutate` and read them through `sync_read_changes`. Direct writes to `study_sessions` via `sync_apply_changes` or the `sync_changes` compatibility view are rejected.

Migration `0018_single_table_study_sessions.sql` folded the legacy `study_session_segments` table into `study_sessions.segments`, verified row counts, and removed the old mutation wrappers in one transaction while keeping the client DTO unchanged (`src/lib/sync/sessionContract.ts`).

Live elapsed time is computed as:

```text
accumulated_active_ms + max(0, estimated_server_now - segment_started_at)
```

### Command Envelope and Timing

Every `study_session_mutate` command includes a UUID `mutation_id`, UUID `device_id`, and `expected_revision`. Lifecycle commands may also include `occurred_at` (estimated from a server-clock anchor) and `elapsed_since_previous_ms` (from a monotonic clock). When wall-clock time is unanchored, the server reconstructs boundaries from elapsed deltas rather than trusting device wall clocks or reconnect times. Untimed legacy commands fall back to server receipt time; an explicit zero elapsed delta adds only the positive-interval floor. `timing_at` records the previous boundary durably.

The server resolves ownership from `auth.uid()`, serialises mutations per user, locks the session row, updates `segments` and `revision` atomically, appends a feed event, and stores the exact response in `study_session_mutation_receipts`. Clients also pass `expected_user_id` so the RPC rejects commands if the active account changed between queueing and sending. Replaying an identical command returns the saved receipt; reusing a `mutation_id` with a different payload is rejected.

### Derived Session States

There is only one session row shape (`segments` + `completed`). All states are derived:

- **Completed:** `completed` is true and blocks are in the past. `log` creates a completed session (1 to 100 positive, non-overlapping past blocks up to 24 hours each, exempt from the 7-day timer replay window); `save_progress` can toggle `completed`.
- **Running:** an open interval exists (`segment_started_at` is set). Driven by `start`, `pause`, `resume`, `phase_change`, and `complete`.
- **Paused:** `paused_at` is set on an unfinished session.
- **Continued:** `resume` also accepts a completed, timed focus session (migration `0027`), reopening it as paused at `completed_at` and resuming in one transaction so new intervals join earlier ones. Focal remembers prior blocks on the device that pressed Continue so discarding restores them (`complete` then `save_progress`) instead of deleting the session. Running and paused sessions still accept `save_progress` for title, subject, and metadata.
- **Scheduled:** unfinished and never timed. `create` builds one from `blocks`; `start` replaces the planned slot with measured intervals.
- **Deleted:** `cancelled_at` is set by `cancel` (works on any session). The row stays as a tombstone so other devices pick up the deletion; later commands receive `session_terminal`.

Any non-running, non-paused session accepts `save_progress` with replacement `blocks` (up to 100, max 24 hours each, non-overlapping) and `completed` (empty blocks cannot be marked completed). Expected concurrency races return structured outcomes: `stale_revision`, `session_terminal`, `invalid_transition`, and `already_running`.

### Mid-Session Subject Switches

Subject switching stays inside a single session row. `metadata.subjectSwitches` holds ordered `[{ at, subjectId }]` entries, with `subject_id` always reflecting the latest subject. Helpers `studySessionSwitches` / `studySessionSubjectSpans` (in Folio: `focalSubjectSwitches` / `focalSubjectSpans`) slice blocks at each switch so Progress attributes time to each subject. If the final switch does not match `subject_id`, a client that only edited `subject_id` overruled the list and it is ignored. A switch within one minute of the prior switch replaces it as a quick correction. Server-side merge, pruning, and friend-stats rules still key on `subject_id`.

## Durable Cursor Feed

`sync_log.seq` is the feed cursor (indexed by `(user_id, lamport)` in `0045_sync_log_lamport.sql`). `sync_read_changes(after, limit)` returns ordered rows after `after`, falling back to a full snapshot only when `after` is negative or older than the retained floor.

- Study-session feed rows carry the full canonical DTO including `segments`.
- Ordinary app rows (`attempts`, `mistakes`, `events`, `timetable_config`, `user_state`, custom subjects) use stable `row_id` keys and `expected_seq` compare-and-set via `sync_apply_changes`.
- On conflict, the server returns the canonical row for field-aware rebasing: SAC records and ATAR estimates rebase per record ID; mistake rebases preserve non-overlapping question edits and union review-history entries by ID.
- Realtime messages trigger a cursor pull rather than carrying trusted state. Clients also pull on reconnect, foreground return, and a low-frequency safety poll.

## Local Durability and IndexedDB Outbox

Auth restoration listens to Supabase Auth events; an offline network error never wipes a restored session. The UI separates `restoring`, `reconnecting`, and `sign-in-required` from sync delivery state. Normal sign-out signs out only the current device and never revokes Folio or other devices.

Before sending any RPC, clients verify the active session against the outbox owner. On a 401, the client performs one coordinated token refresh and retries once. Auth failures pause queued work without consuming retries; `expected_user_id` on the server remains the final guard.

Web and desktop share one IndexedDB outbox (`src/lib/outbox.ts`) coordinated across tabs with Web Locks and two write-ahead lanes:

1. **Session commands (`src/lib/study-session-sync.ts`, store `session-outbox`):** every timer action, plan, log, edit, and delete mints one `mutation_id` and records timing at the moment of user action. Once a command may have reached the server, it is frozen so retries are byte-identical. Commands for a given session run serially oldest-first; unsent `save_progress` commands fold together. On `stale_revision`, lifecycle commands retry against the server row with a fresh `mutation_id` and timing dropped (up to five times), while stale value edits (`blocks`, `completed`) are dropped and reported rather than overwriting another device. Commands rejected solely as `timing_invalid` (such as after laptop sleep) retry first without `occurred_at`, then without timing. Server updates for a session with pending local commands are held back from live timers until its queue drains, while Calendar reflects queued changes immediately.
2. **App rows (`src/lib/app-sync.ts`, stores `outbox` and `rows`):** uses `expected_seq` compare-and-set and field-aware rebasing, committing receipts and clearing outbox entries in one transaction. Refused batches split recursively in half to isolate bad rows; refused rows park for five minutes and retry rather than being dropped.

**Guest study at sign-up:** choosing to bring guest work queues one `create` per guest session (with `blocks` and `completed`, original IDs) in the session outbox under the new account's ID, so it is delivered when that account is first signed in on that device. An open study timer is copied as finished study. The guest originals stay in place, and signing in to an existing account copies nothing.

**Known ceiling:** React state writes to `localStorage` and diffs into the outbox inside an effect, so a crash in the few milliseconds between an edit and that effect can lose that edit.

The reference command sequence in `src/lib/sync/vectors/session-command-sequence.json` provides a portable start, pause, and resume test vector.

## Key Migrations and Security

Apply all migrations in `supabase/migrations/` in numeric order. RLS blocks direct table writes to `study_sessions`; all signed-in clients go through the RPCs.

- `0011_canonical_study_sessions.sql`: backfills canonical sessions, migrates legacy embedded web timers, and drops old LWW study-session rows.
- `0012_examtrack_cursor_sync.sql`: backfills attempts, mistakes, and settings into the cursor feed while keeping compatibility tables as projections.
- `0013_study_session_offline_timing.sql`: adds monotonic/server-anchored offline timing.
- `0017`: adds `log` for historical past study.
- `0018_single_table_study_sessions.sql`: consolidates intervals into `study_sessions.segments`.
- `0020`: replaces `state` with `completed` and moves scheduled blocks into `segments`.
- `0021`: enables `events` and `timetable_config` in versioned `sync_apply_changes`.
- `0027` / `0028`: enables continuing completed focus sessions via `resume`.
- `0045_sync_log_lamport.sql`: adds `sync_log_user_lamport_idx` on `(user_id, lamport)`.

## Short Study Fragments and Cleanup

- **Auto-merge (`0022`):** merges completed focus fragments under 2 minutes for the same subject separated by 5 minutes or less (capped at 100 blocks or the metadata size limit). Preserves exact active intervals and breaks; excludes overlaps, unknown subjects, exams, and intervening other-subject work. Absorbed rows become tombstones, original metadata is preserved in `metadata.auto_merge_sources`, and receipts/feed updates deliver the merged timeline to Focal and Folio.
- **Duplicate and sub-second pruning (`0023`):** removes closed intervals under 1 second and exact-timestamp duplicate intervals within or across completed same-subject focus sessions, tombstoning empty sessions.
- **Exam/SAC and burst cleanup (`0024`):** extends pruning to running/paused exam and SAC sessions (preserving open intervals and lifecycle timestamps) and trims bursts of three or more closed intervals under 30 seconds starting in the same minute, phase, and device. Unfinished focus sessions keep interval positions for Folio's positional replay until completion.

## Verification

Run `bun run check`, `bun run test`, `bun run typecheck`, `bun run build`, and `bun run build:desktop`. Keep the seven existing test files green and do not add new tests (see `AGENTS.md`).
