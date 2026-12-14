# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Focal is a VCE study app: practice exams, mistakes, calendar, study timer, progress. It ships as a browser app and a Tauri desktop app. `AGENTS.md` sets the working style (minimal code) and **forbids writing new tests**; it also records the web/desktop architecture rules, so read it too.

## Commands

Single root package and `bun.lock`; run `bun install` at the root.

```sh
bun run dev                  # browser frontend, port 5173
bun run dev:desktop          # desktop-mode frontend, port 1420
bun run tauri dev            # desktop shell + local ChatGPT sidecar + frontend
bun run check                # typecheck + lint (CI gate); `make check` is the same
bun run typecheck            # Vite+ type checks for both TypeScript projects
bun run lint[:fix]           # Vite+ lint (same source scope)
bun run test                 # the seven existing test files; do not add more
bun run build                # typecheck + browser build
bun run build:desktop        # typecheck + `vp build --mode desktop` into dist/
bun run start                # production server.ts (serves build + /api/mistakes-pdf + /api/mcp)
bun run mcp[:http]           # MCP server over stdio / HTTP (docs/mcp.md)
```

The small existing `bun run test` suite (seven files) must keep passing; do not add new tests. Verify with `check`, `bun run test`, both builds, or running the app. `make build` bumps the version, commits, and installs a macOS `.app`; don't run it casually.

## Architecture

**One frontend, two hosts.** `src/` is the only UI (and the only Vite root). The browser and desktop builds differ only by Vite mode: `--mode desktop` defines `import.meta.env.VITE_DESKTOP=true`, which sets `AI_ENABLED` in `src/lib/host.ts` and makes `src/main.tsx` dynamically import `src/lib/desktop.ts`. That module fills the mutable `examHost` object (save dialogs, local SQLite study history, external links) and attaches secure Supabase session storage, only when `isTauri()`. Keep Tauri imports out of the browser path. Don't recreate a `web/` package or a separate desktop UI.

**Layout of `src/`.** `App.tsx` owns app state and lazy-loads the page components in `components/`; domain logic lives in `lib/`. Shared contracts that desktop, web, and Folio must agree on are `lib/types.ts` and `lib/sync/sessionContract.ts` (study-session DTO/validator). `lib/storage/*` is SQLite via `@tauri-apps/plugin-sql` (desktop only). `lib/class-timetable-core.ts` (school timetable cycles) and `lib/timetable.ts` (exam scheduling) are unrelated.

**Local AI sidecar.** Desktop AI uses Sign in with ChatGPT: `vendor/siwc` (vendored upstream, don't edit casually) + `server/` (`local.ts` is a Bun HTTP server on `127.0.0.1:41731`, plus `chatgpt.ts`, `keystore.ts`). `scripts/build-chatgpt-sidecar.ts` compiles it with `bun build --compile` into `src-tauri/binaries/focal-chatgpt-<triple>`, and Tauri launches it as an `externalBin` (`src-tauri/src/commands/chatgpt.rs`). The `tauri dev/build` hooks run that build automatically. `/api/mistakes-pdf` is implemented once in `server/mistakes-pdf.ts` and exposed by the sidecar, a Vite dev plugin, `server.ts`, and `api/` (Vercel). The browser build has no AI.

**MCP server.** `server/mcp/` exposes the whole account to MCP clients. It signs in as one user from env, reuses `src/lib` logic, and writes through the same sync RPCs, validating with the app's own `migrateAppData`. The synced row layout (`rowsFromAppData`/`diffAppData`) lives in `src/lib/app-rows.ts` so the web client and MCP write identical rows. It must run under Bun on a VPS, not as a Vercel function; see `docs/mcp.md`.

**Sync.** Desktop, web, and the sibling app Folio share one Supabase project (`supabase/migrations`, apply from the repo root with `supabase db push`). Two protocols:
- Generic cursor change feed (`sync_read_changes`) for ordinary records (attempts, mistakes, user_state, events…); realtime is only a wakeup.
- Study sessions are a separate transactional protocol: one kind of `study_sessions` row (time blocks in a `segments` JSON array plus a `completed` flag; running/paused/scheduled are derived, `cancelled_at` marks deletion), mutated only via `study_session_mutate` with a `mutation_id`, `device_id`, and `expected_revision`. Never write sessions through `sync_apply_changes`.

Read `docs/sync-protocol.md` before touching either. Historical `examtrack` storage keys and protocol identifiers are intentionally unchanged for saved-data and Folio compatibility; don't rename them.

**Desktop local DB.** SQLite migrations in `src-tauri/migrations/` are immutable once released. Add a new numbered file and register it in `database_migrations()` in `src-tauri/src/lib.rs` (migration 1 has a Windows checksum quirk; see the comment there). Old desktop assessment/project data and coursework files are retained but no longer surfaced; don't delete them as cleanup. Desktop Progress reads local-only history without rewriting it.

**Data assets.** Reference datasets live in `public/*.json` and are regenerated by the import scripts in `vcaa/` and `vtac/` (`bun run vcaa:import`, `vcaa:resources`, `vcaa:schools`, `vtac:import`; the latter also runs in the release workflow).

## Conventions and gotchas

- Env: `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` in root `.env.local` (either build). Never a service-role key in the frontend.
- Design direction (`PRODUCT.md`, `docs/web-DESIGN.md`, `docs/TYPOGRAPHY.md`): precise, minimal, utilitarian; single blue accent; light and dark equally polished; no gradient text, side-stripes, or glassmorphism. `.impeccable.md` is an older, partly stale design brief (describes a file-management app).
- Stale docs: `docs/examtrack-merge.md` is background only. Trust the code over it.
