# Legacy ExamTrack Data Merge

This is historical background on how the former ExamTrack web frontend merged into Focal's unified root frontend (`src/`). It is not a runbook for resetting or rebuilding production data.

## Migration History

Focal Web, Focal Desktop, and Folio now share a single Supabase project and account model:

- `0010_examtrack_data.sql`: imported ExamTrack's `attempts`, `mistakes`, and `user_state` tables plus the `mistake-attachments` storage bucket into Focal's Supabase project.
- `0011_canonical_study_sessions.sql`: introduced canonical `study_sessions` with lifecycle mutations through `study_session_mutate`.
- `0012_examtrack_cursor_sync.sql`: added cursor reads and versioned generic writes (`sync_apply_changes`) for ExamTrack rows, keeping compatibility tables as projections rather than a second sync protocol.
- `0013_study_session_offline_timing.sql`: added server-clock anchors, monotonic elapsed deltas, durable `timing_at`, and offline boundary reconstruction.
- `0018_single_table_study_sessions.sql`: folded `study_session_segments` into `study_sessions.segments` without changing the client DTO.

`scripts/examtrack-merge.mjs` remains only for intentionally migrating data from a legacy ExamTrack Supabase project into an existing Focal account, signing in as the student and preserving timestamps and attachment ownership paths.

See [Sync protocol](sync-protocol.md) for the current sync contract.

## Current Client Architecture

- **Focal Web and Focal Desktop:** share the same Supabase client, account, IndexedDB outbox, and cursor/session RPCs. Historical `examtrack` storage keys and protocol identifiers remain unchanged for backwards compatibility.
- **Folio:** shares Focal Auth, calls `study_session_mutate` for study-session lifecycles, and syncs mistakes and attempts through cursor reads and versioned `sync_apply_changes`.
- `VITE_FOCAL_WEB_URL` only specifies the link to open the hosted web app; it does not select a database.

## Protecting Student Data

Always apply forward migrations in numeric order and investigate any assertion failure before proceeding. Never delete rows, drop tables, or reset a production database to force a migration through. If a legacy import encounters existing rows, stop and reconcile them with a reviewed, user-scoped plan.
