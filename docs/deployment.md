# Deployment

## Supabase

1. Configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` for the frontend.
2. Apply all SQL files in `supabase/migrations/` in numeric order (for example with `supabase db push` from the repository root).
3. Keep `SUPABASE_SERVICE_ROLE_KEY` strictly on the server (used by AI chat, Web Push, and MCP). Never place it in a `VITE_` variable or commit credentials.

### Authentication Redirects

For password resets, set Supabase Authentication's **Site URL** to your hosted frontend origin and add `/?reset-password=1` for each deployment to the allowed redirect URLs (including `http://localhost:5173/?reset-password=1` for local development). Keep Supabase's confirmation link in the password-reset email template.

### Feature Migrations

- **Friends:** requires `0029_friends.sql` through `0044_friend_blocks.sql`, including `0031_friends_competition.sql`, `0037_friend_usernames.sql`, `0043_friend_study_sessions.sql` (open desks, focus rounds, scheduled sessions), and `0044_friend_blocks.sql` (blocking and default friend-request opt-in for new profiles without changing existing accounts).
- **Sync performance:** `0045_sync_log_lamport.sql` indexes `(user_id, lamport)` on `sync_log`.
- **Account deletion:** `0046_delete_account.sql` adds the `delete_account` RPC behind **Settings -> Account -> Delete account**, and lets users with exams or mistakes be deleted from the Supabase dashboard. Apply it before deploying the frontend. Dashboard deletions do not remove files in the `mistake-attachments` bucket.
- Read [Sync protocol](sync-protocol.md) before modifying shared tables or session lifecycles.

## Web Hosting

### Vercel

Configure the hosting project to build from the repository root. `vercel.json` sets:

- Build command: `bun run build`
- Output directory: `dist`
- Security headers (`Content-Security-Policy: frame-ancestors 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`)
- Cache headers for hashed assets, fonts, VCAA/VTAC JSON datasets, and uncached `index.html` / `sw.js`
- Serverless functions for `api/chat.ts`, `api/mistakes-pdf.ts`, and `api/push.ts`

Static legal pages live in `public/legal/privacy.html` and `public/legal/terms.html` and are excluded from the service-worker app shell. Optional integrations ([Notifications](notifications.md), [AI chat](ai-chat.md), and [PostHog](posthog.md)) have their own environment variables; the core app runs without them.

### Self-Hosted Bun Server

Build the web frontend first (`bun run build`), then run `bun run start` (`NODE_ENV=production bun server.ts`). `server.ts` serves `dist/` along with `/api/chat`, `/api/mistakes-pdf`, `/api/push`, and `/api/mcp`. Place public deployments behind HTTPS and verify all environment secrets before exposing the port.

### Worksheet PDF Relay

`/api/mistakes-pdf` compiles mistake worksheets by sending the generated LaTeX (including question text) to the public compiler at `texlive.net`, rate-limited per IP. If worksheet content must stay on your own infrastructure, point `COMPILER_URL` in `server/mistakes-pdf.ts` at a private LaTeX compiler.

## Desktop Releases

`bun run tauri build` packages the shared desktop-mode frontend (`dist/`), the Rust shell, the compiled ChatGPT sidecar, and (on macOS) the WidgetKit extension. Supply the frontend `VITE_` variables at build time. Packaged desktop builds that call hosted Gateway chat also need `VITE_CHAT_API_URL` pointing to your hosted `/api/chat` endpoint.

`.github/workflows/release.yml` builds platform installers and publishes them to GitHub Releases.

Desktop Supabase sessions are encrypted in SQLite using a key stored in the OS credential store, so both the local sidecar and an accessible credential store are required to save or restore a login. Older database copies or backups created before encryption migration may still contain plaintext tokens and should be handled accordingly.
