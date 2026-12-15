# AI Chat and Gateway Configuration

The in-app **Chat** screen has been retired. The `/api/chat` server endpoint remains available, and AI overviews still use the Vercel AI Gateway configuration documented below.

## Key Storage and Security

Apply `supabase/migrations/0032_ai_gateway_vault.sql` before saving keys.

- Keys are encrypted in [Supabase Vault](https://supabase.com/docs/guides/database/vault), outside the sync feed and exported app backups.
- Signed-in users can check whether a key exists, replace it, or delete it, but cannot read the plaintext back.
- Only the chat backend's service role can retrieve a key, and only after validating the caller's Supabase JWT.
- Deleting an account removes its Vault secret as well.
- The settings input clears immediately on save, keys are never stored in browser storage or logged, and request-header keys are no longer accepted. Use HTTPS in production (localhost HTTP is allowed in development).

## Models and Environment

The model selector loads Vercel's public catalog filtered to tool-capable language models, and the server validates every requested model against that catalog. Optional `ARTIFICIAL_ANALYSIS_API_KEY` (server-side only) enables Artificial Analysis intelligence and speed sorting.

| Variable | Scope | Purpose |
| --- | --- | --- |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | Frontend + server | Supabase project connection |
| `SUPABASE_SERVICE_ROLE_KEY` | Server only | Reading encrypted keys from Vault (study tools still execute under the user's session and RLS) |
| `AI_GATEWAY_MODEL` | Server | Default model (defaults to `openai/gpt-6-luna`) |
| `ARTIFICIAL_ANALYSIS_API_KEY` | Server only (optional) | Model catalog intelligence and speed sorting |
| `VITE_CHAT_API_URL` | Desktop build only | Hosted `/api/chat` URL for packaged desktop builds |

Never place `SUPABASE_SERVICE_ROLE_KEY` or any Gateway API key in a `VITE_` variable. Focal does not use a shared host Gateway key or OIDC fallback.

## Hosting and Limits

- `bun run dev` and `bun run dev:desktop` serve `/api/chat` locally.
- Production web deploys `api/chat.ts` on Vercel (configured from the repository root so `public/**/*.json` reference datasets are bundled) or serves the same handler via `bun run start`.
- Packaged desktop builds call `VITE_CHAT_API_URL`; the hosted handler allows Tauri origins and authenticates every request.
- Requests are capped at 60 messages (256 KiB), at most six model/tool steps, and a 55-second timeout.
- Per-instance rate limiting allows 10 requests per user per minute (add a shared store if a strict cluster-wide cap is required).
- Billing and model access follow each user's own Gateway key and Vercel team configuration.

## Desktop Sidecar

Desktop-only ChatGPT analysis features run through the local sidecar (`server/local.ts` on `127.0.0.1:41731`). See [Vercel AI Gateway](https://vercel.com/docs/ai-gateway/getting-started) for Gateway setup.
