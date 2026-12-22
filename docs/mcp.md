# Focal MCP Server

Connect an MCP client (such as Claude Code or Claude Desktop) to read and update a synced Focal account: exams, mistakes and reviews, SACs, calendar, study timer and sessions, skills, goals, tasks, timetable, settings, analytics, predictions, friends, and VCAA/VTAC reference data.

The tool registry (`server/mcp/tools.ts`) currently exposes **109 tools** shared across HTTP MCP, stdio MCP, and the AI chat backend, organised into `records.ts`, `study.ts`, `insights.ts`, `app.ts`, `attachments.ts`, and `friends.ts` (backed by domain modules such as `exams.ts`, `mistakes.ts`, `sessions.ts`, `calendar.ts`, `planning.ts`, `skills.ts`, `predictions.ts`, `analytics.ts`, `reviews.ts`, and `settings.ts`). Start any new conversation with `get_overview`.

The server reuses `src/lib` domain logic and writes through the same sync RPCs (`sync_apply_changes`, `study_session_mutate`), passing the same validators as the app. Reads and writes carry `expected_seq` and `expected_revision` so concurrent edits in an open app trigger a re-read and reapply instead of silent overwrites.

## Configuration

The server supports multiple users. Students generate personal access tokens in **Settings -> Account** (`mcp_tokens`, migration `0026_mcp_access_tokens.sql`; only SHA-256 hashes are stored). Each bearer token resolves to its owner, and the server uses the service role to mint and redeem a magic-link session (no email is sent) so every RPC executes with the student's own JWT under row-level security (`server/mcp/store.ts`). Revoking a token blocks subsequent requests immediately.

| Variable | Notes |
| --- | --- |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | Same Supabase project values used by the frontend. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only: token lookup and user-session minting. Never expose to the frontend. |
| `FOCAL_MCP_TOKEN` | Stdio transport only: personal access token identifying the account. |
| `TZ` | Set to `Australia/Melbourne` so day plans, timetable cycles, and "today" match Melbourne time. |

## Running the Server

```sh
bun run mcp        # stdio transport (requires FOCAL_MCP_TOKEN)
bun run mcp:http   # HTTP on 127.0.0.1:4174/mcp (override with HOST and PORT)
bun run start      # built web app + /api/mcp
```

Host the MCP server on a Bun VPS rather than Vercel. Vercel's Node runtime transpiles files individually, and `src/lib` uses extensionless imports that native Node ESM does not resolve, whereas Bun executes them directly.

Example systemd unit:

```ini
# /etc/systemd/system/focal-mcp.service
[Service]
WorkingDirectory=/opt/focal
EnvironmentFile=/opt/focal/.env.local
Environment=TZ=Australia/Melbourne
ExecStart=/root/.bun/bin/bun server/mcp/http.ts
Restart=always
```

Terminate TLS in front of the service (for example Caddy: `mcp.example.com { reverse_proxy 127.0.0.1:4174 }`). Anyone holding a token has full access to that account.

## Connecting Clients

```sh
claude mcp add --transport http focal https://mcp.example.com/mcp --header "Authorization: Bearer <token>"
```

- **Stdio (`bun run mcp`):** only for the server operator's own machine, since it requires `SUPABASE_SERVICE_ROLE_KEY`. End users should connect over HTTPS with their personal bearer token.
- **URL token fallback:** for clients that cannot send custom headers, `/mcp/<token>` is supported. Prefer the `Authorization` header (or disable access logging on `/mcp/` paths) because URL paths can appear in proxy logs.
- **claude.ai web connector:** requires OAuth, which this server does not implement.

## Mistake Patterns and Revision Prompts

- `get_mistake_patterns`: returns ranked recurring mistake patterns and source card IDs (accepts optional `subject` and `limit`).
- `schedule_pattern_revision`: previews follow-up tasks by default; pass `dryRun: false` to save them (accepts optional `subject` and `maxPatterns`, default 3; skips already-planned follow-ups).
- `mistake_followup` prompt: walks through evidence-based insights, alternative practice cards, and a follow-up preview, asking for confirmation before scheduling.

## Topics and the Exam 1 vs. Exam 2 Matrix

Because `areaOfStudy` is free text, `get_exam_analytics` (with `subject`) groups by canonical `topic` from `src/lib/topics.ts` (`TOPIC_CONFIGS`). Mathematical Methods is built in (Functions/domains/transformations; Inverse functions & intersections; Differentiation & applications; Integration & area; Probability; Continuous distributions, normal, sampling & CIs; Circular functions; Other), and additional subjects can define topic lists and keyword rules. Cards without a saved topic are classified on the fly.

- `get_exam_analytics { subject, groupBy?, paper? }`: `paperWeakness` rows expose Exam 1 and Exam 2 cells with `mistakeCount`, `repeatMistakes`, `marksLost`, `cardsWithoutMarks`, `dominantCategory`, and `lostByCategory`. Rows with marked questions (`basis: "results"`) add mastery and trend; otherwise `basis: "mistakes"`. `weakPrerequisites` lists nearest-first transitive prerequisite topics whose diagnosis is not `secure`, `stable`, `no evidence`, or `mistake-only evidence`. Thresholds live in `WEAKNESS_THRESHOLDS` (`performance-insights.ts`). Check `dataQuality.warnings` first. Pass `groupBy: "areaOfStudy"` for one-row-per-label grouping or `paper` to filter to Exam 1 or Exam 2.
- `save_exam`: checks `rawMax` against paper type (`src/lib/paper-types.ts`: Methods and Specialist Exam 1 = 40, Exam 2 = 80, combined = 120 or 160), saving mismatches with `warnings`. Optional `paperType` (`exam1`, `exam2`, `combined`) is stored; combined papers are excluded from individual matrix columns. Passing `id` leaves omitted fields unchanged.
- `list_mistakes`: compact by default (omits `questionText`, `correction`, and SVG); supports `fields`, `topic` (`"none"` for untagged cards), `cursor` (`nextCursor`), and `compact: false`.
- `update_mistakes { updates: [{ id, topic?, areaOfStudy?, category? }], dryRun?, revert? }`: bulk updates cards. Preview with `dryRun: true`; applied edits store prior values in `Mistake.previous`, and `revert: true` rolls back one level.
- `backfill_topics { subject?, dryRun? }`: **dry run by default**. Classifies untagged cards by keyword (`areaOfStudy` first, then start of question text), puts unmatched cards in `Other`, flags ties as `ambiguous`, never overwrites existing topics, never mutates `areaOfStudy`, and safely retries `Other` cards after rule updates. Writes and reverts emit one JSON line each to stderr.

## Tool Coverage

Call `get_capabilities` to inspect all 109 registered tools and their access hints (`read`, `write`, `delete`).

| Area | Coverage |
| --- | --- |
| Today, subjects, progress | Overview, subject workspace, day plan, weekly review, analytics |
| Practice papers and mistakes | Logging, marking, reviews, insights, alternative cards, bulk topic updates |
| Assessments and calendar | SAC and event CRUD, school timetable import/read/clear |
| Subject lifecycle | Completion years in settings; finish, resume, and lock final study score (`set_subject_completion`) |
| Skills, tasks, and goals | Creating, rating, planning, archiving; `update_stoplight_item`, `edit_task` (including restore); the Today to-do board (`get_task_board`, `move_task_card`), including homework and assignment events |
| Exam progression | Read plan, import additions, replace, reorder, remove papers |
| Predictions and ATAR | Predictions, VTAC scaling, saved ATAR scenarios |
| Study sessions and timers | Canonical reads, planning, logging, editing, deletion, focus/assessment timers, revision-checked edits, atomic merges |
| Mistake images | 1-hour private signed download URLs, base64 uploads within app limits, unlinking attachments |
| Worksheets | LaTeX source or base64 PDF compiled via `texlive.net` |
| Friends | Profile/privacy, requests, blocks, nicknames, shared activity/countdowns, cheers, groups, shared study sessions |
| Review settings | Spacing, practice days/time/target, snooze, effects, sound, finish |
| Raw synced rows | `export_app_data`, `list_app_records`, and `edit_app_record` (including archived/historical rows) |

### Advanced Record Access

Prefer dedicated tools for normal edits. For fields without a named tool, inspect rows with `list_app_records` and call `edit_app_record` with `entity`, `rowId`, `expectedSeq`, and JSON payload (`expectedSeq: 0` for a new row). It previews by default; pass `dryRun: false` to commit. Every write must pass the app's canonical row validators, and concurrent edits are rejected. Collection-valued settings (`learning`, `sacRecords`, `atarEstimates`) replace the whole collection, and `edit_app_record` writes one row at a time (use named tools for cascading exam deletes and atomic session merges).

### Attachments and External Effects

- Attachment URLs are private bearer links valid for one hour. Unlinking an attachment leaves stored bytes in place so concurrent readers do not break; orphaned uploads after a failed sync write are also left in place intentionally.
- `export_mistake_worksheet` returns LaTeX by default; requesting PDF sends question text to `texlive.net` and returns base64 PDF bytes.
- Only send friend requests, cheers, or shared-session invites when explicitly asked. All Friends tools call the same user-scoped RPCs as the UI.

### Device-Local Boundaries

MCP operates solely on synced account data. It cannot read device-local IndexedDB chat history, appearance/layout/AI preferences, unsynced guest data, or historical desktop-only SQLite sessions, nor can it open native dialogs, grant notification permissions, navigate an open app, install updates, or manage logins and MCP tokens.

## Verification

Run `bun run check`, `bun run test`, `bun run build`, and `bun run build:desktop`. Live Supabase, Storage, Friends, and third-party PDF paths require an authenticated deployment to verify end to end.
