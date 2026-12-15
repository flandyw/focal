# App Audit (Historical, 22 October 2026)

This document records the findings and fixes from a point-in-time audit conducted on 22 October 2026. File paths and line numbers reflect that snapshot; check current source code before acting on them.

The audit covered Focal's shared web and Tauri desktop frontend, Supabase sync queues, local ChatGPT sidecar, and server/MCP handlers, assuming individual students using multiple tabs or devices alongside many accounts sharing a hosted backend. All 18 findings below were addressed in that pass.

## Critical Fixes

1. **Infinite conflict-retry loop** (`src/lib/app-sync.ts:318`, `433`): two queued edits to the same record could recursively delete and recreate each other, or resurrect a replaced entry. Fixed by sending one entry per record at a time, claiming entries inside the IndexedDB transaction, and folding later unsent edits into one retry in that transaction.
2. **Stale acknowledgements overwriting newer rows** (`src/lib/app-sync.ts:397`): a late write acknowledgement could overwrite a newer feed row already stored in IndexedDB. Fixed by comparing server sequence numbers before writing acknowledgement or conflict rows.
3. **Plaintext desktop auth tokens in SQLite** (`src/lib/supabase/sessionStorage.ts:12`, `server/chatgpt.ts:61`): desktop Supabase sessions were stored as plain JSON in SQLite. Fixed by encrypting saved sessions through the OS credential store and migrating old values only after encrypted persistence succeeds. Earlier database copies are not erased retroactively.
4. **Credential-store errors destroying encryption keys** (`server/keystore.ts:25`): lookup or decryption errors on Windows, macOS, and Linux could overwrite existing keys. Fixed by preserving existing files on read/decrypt failures, distinguishing missing entries from lookup errors (verified against [libsecret's `secret-tool`](https://gnome.pages.gitlab.gnome.org/libsecret/coverage/tool/secret-tool.c.gcov.html)), serialising key creation with file locks, and handling subprocess stdin failures.
5. **Loopback sidecar trusting hostile hostnames** (`server/chatgpt.ts:48`): matching hostile `Host` and `Origin` headers bypassed same-origin checks (DNS rebinding risk). Fixed by requiring a localhost or loopback hostname in addition to origin checks.
6. **Request body limits enforced after buffering** (`server/request.ts:2`, `server/mistakes-pdf.ts:10`, `vite.config.ts:20`): PDF and sidecar handlers buffered bodies before enforcing size caps, and dev `GET` requests failed before returning `405`. Fixed with shared byte-counted streaming reads, streaming Vite PDF input, POST-only body passing, and forwarding cancellations to the compiler.
7. **Hosted chat saving events in server time zone** (`server/mcp/util.ts:21`, `server/mcp/records.ts:394`, `server/chat.ts`): local clock times became UTC on UTC hosts, and moving an event's start skipped retained-end validation. Fixed by passing the user's validated time zone from chat, resolving with `Intl`, rejecting ambiguous/skipped local times without an explicit offset, and validating retained end times.
8. **React Strict Mode cleanup disabling focus sync** (`src/lib/focus-session.ts:242`, `267`): effect cleanup permanently disposed the focus-session helper. Fixed by reconnecting on effect setup, retaining local state without a sink, handling explicitly closed canonical states, and draining queued work.
9. **Partial exam deletion on conflict retry** (`server/mcp/records.ts:108`): if exam deletion succeeded while a linked mistake deletion conflicted, retrying failed because the exam was already gone. Fixed by checking existence upfront and making retried removal idempotent when the exam is already absent.
10. **Desktop auth storage conflating SDK keys** (`src/lib/supabase/sessionStorage.ts:24`): one cached value was returned for sessions, PKCE verifiers, and user keys. Fixed by keying cache and persistence per SDK key while keeping the historical primary-session row.
11. **Formula injection in CSV exports** (`src/lib/csv.ts:2`, `src/lib/mistake-export.ts:37`): user text starting with `=` could be interpreted as a spreadsheet formula, and empty mistake exports threw. Fixed with shared quoted CSV escaping, tab-prefixing formula-like cells (per [OWASP CSV Injection guidance](https://community.owasp.org/attacks/CSV_Injection)), and handling empty lists.

## High-Priority Fixes

12. **Progress period end not advancing while open** (`src/components/analytics/AnalyticsView.tsx:186`): live period bounds froze at page open, and desktop CSV export bypassed native save dialogs. Fixed by using the ticking-clock hook and routing CSV downloads through the host handler.
13. **Unbounded server account caches** (`server/mcp/store.ts:70`, `121`): expired snapshots and authenticated connections were never evicted. Fixed by evicting expired entries on access and guarding against stale promise rejections deleting newer connections.
14. **Subject-filtered mistake tools dropping standalone cards** (`server/mcp/records.ts:152`): filtering checked only linked exam subjects. Fixed by falling back to each card's own subject and pre-building attempt and schedule maps once.
15. **Study-plan finish previews overcounting breaks** (`src/lib/study-plan.ts:78`): preview counted a break after the final block. Fixed to count only breaks between blocks and replace a short break with a long break when due.
16. **Cached rejected SQLite open promise** (`src/lib/storage/database.ts:28`): a single open failure broke historical desktop reads for the rest of the run. Fixed by clearing the cached promise on rejection.
17. **`bun run check` missing backend entry points** (`package.json`, `tsconfig.node.json`): lint and typecheck omitted some server files. Fixed by expanding lint and Node tsconfig coverage and renaming a non-hook server auth helper whose `use*` prefix triggered React hook rules.

## Cleanup Fix

18. **Unnecessary key sorting in deep equality** (`src/lib/app-rows.ts:50`): deep equality sorted object keys on every comparison. Fixed by comparing key counts and own-property membership directly, and consolidating duplicate request parsing, CSV escaping, and download helpers.

## Audit Scope and Verification

Verified during the audit with `bun run check`, `bun run build`, `bun run build:desktop`, `bun run build:chatgpt-sidecar`, and local HTTP checks (`405` on PDF `GET`, `400` on invalid JSON, `413` on oversized PDF payload, `403` on hostile `Host`/`Origin` pair to the sidecar). Not exercised in that environment: live browser interaction, live Supabase RLS/multi-device sync, native OS keychains (macOS Keychain, Windows DPAPI, Linux `secret-tool`), native Tauri packaging, and production load.
