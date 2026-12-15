# Development

Focal uses a single React frontend (`src/`) for both the browser app and the Tauri desktop app. Run all commands from the repository root; there is no separate `web/` package.

## Prerequisites

- **Node.js:** match the version in `.node-version` (`22.23.3`, compatible with Vite+).
- **Bun:** `bun@1.4.2` (see `packageManager` in `package.json`) for package management, scripts, the web server, and the desktop sidecar.
- **Git**
- **Desktop builds (optional):** Rust and the platform toolchains listed in the [Tauri prerequisites guide](https://v2.tauri.app/start/prerequisites/). On Linux, restoring a saved desktop Supabase login also requires a running Secret Service and `secret-tool`.

## Local Setup

```sh
git clone https://github.com/flandyw/focal.git
cd focal
bun install
cp .env.example .env.local
bun run dev
```

Open `http://localhost:5173`. Focal runs locally without an account. To test account sync, friends, or reminders, fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local` and apply the migrations in `supabase/migrations/` (see [Deployment](deployment.md)).

## Toolchain

Frontend tooling runs through [Vite+](https://viteplus.dev/), uniting Vite, Vitest, Oxlint, Oxfmt, and TypeScript checks under `vite.config.ts`. Bun manages dependencies and runs the production server, MCP server, and local desktop sidecar.

If you have the global `vp` CLI installed, you can run `vp dev`, `vp check`, and `vp test` directly; otherwise use the `bun run` scripts below. Note that `bun run build` runs the full typecheck gate before bundling, whereas raw `vp build` only bundles. Formatting is available via `bun run fmt` and `bun run fmt:check`, though formatting is not currently enforced as a CI gate.

## Commands

| Command | Purpose |
| --- | --- |
| `bun run dev` | Start the web dev server on port 5173. |
| `bun run dev:desktop` | Start the desktop-mode frontend on port 1420 without the native shell. |
| `bun run tauri dev` | Build the ChatGPT sidecar and launch the Tauri desktop app with the frontend. |
| `bun run check` | Typecheck both TypeScript projects and lint frontend, server, API, and scripts (CI gate). |
| `bun run typecheck` | Run Vite+ typechecks for both `tsconfig.json` and `tsconfig.node.json`. |
| `bun run lint` / `bun run lint:fix` | Run Oxlint across `src`, `scripts`, `server`, `api`, `server.ts`, and `vite.config.ts`. |
| `bun run test` | Run the seven existing Vitest files. |
| `bun run build` | Typecheck and build the web frontend into `dist/`. |
| `bun run build:desktop` | Typecheck and build the desktop-mode frontend into `dist/`. |
| `bun run tauri build` | Build a native desktop bundle (requires the Tauri toolchain). |
| `bun run build:chatgpt-sidecar` | Compile the local desktop ChatGPT sidecar binary. |
| `bun run start` | Serve the built app and API endpoints with Bun (`server.ts`). |
| `bun run mcp` / `bun run mcp:http` | Run the MCP server over stdio or HTTP (see [MCP server](mcp.md)). |
| `bun run vcaa:import`, `vcaa:resources`, `vcaa:schools`, `vtac:import` | Regenerate VCAA and VTAC reference JSON datasets in `public/`. |

## Verification Rules

Before finishing a change, run:

```sh
bun run check
bun run test
bun run build
bun run build:desktop
```

Keep the seven existing test files green and do not add new test files (per `AGENTS.md`). Note that `bun run build` and `bun run build:desktop` both write to `dist/`; run `bun run build` right before `bun run start` if serving the web app locally.

## Repository Layout

| Path | Contents |
| --- | --- |
| `src/` | Shared React UI, domain logic (`src/lib/`), local storage, and sync. |
| `src-tauri/` | Tauri v2 Rust shell, native commands, SQLite migrations, macOS widgets, and sidecar lifecycle. |
| `server/`, `vendor/siwc/` | API handlers, MCP server, shared account store, and local ChatGPT sidecar. |
| `api/` | Vercel serverless entry points (`chat.ts`, `mistakes-pdf.ts`, `push.ts`). |
| `supabase/migrations/` | Numbered PostgreSQL schema, RLS, sync, friends, and push migrations. |
| `public/` | Static assets, PWA manifest/service worker, legal pages (`public/legal/`), and VCAA/VTAC JSON datasets. |
| `vcaa/`, `vtac/` | Reference-dataset import scripts. |
| `scripts/` | Build scripts for the desktop sidecar and macOS widgets. |
| `docs/` | Guides and technical documentation. |

## Important Invariants

- **One frontend, two modes:** Vite `--mode desktop` sets `VITE_DESKTOP=true`. Keep `@tauri-apps/*` imports behind desktop-only dynamic loading (`src/lib/desktop.ts`) so the browser bundle stays free of native imports.
- **Distinct timetable modules:** `src/lib/class-timetable-core.ts` handles school timetable cycles; `src/lib/timetable.ts` handles exam scheduling.
- **Legacy identifiers:** Preserve historical `examtrack` storage keys and sync identifiers so existing student data and Folio keep working.
- **SQLite migrations:** Desktop SQLite migrations in `src-tauri/migrations/` are immutable once released. Always add a new numbered file and register it in `src-tauri/src/lib.rs`. Do not delete old desktop assessment/project data or coursework files as cleanup.
