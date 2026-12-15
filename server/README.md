# Focal Backend

## Entry Points

| Runtime | Entry Point | Responsibilities |
| --- | --- | --- |
| Bun web server | `../server.ts` | Route `/api/chat`, `/api/mistakes-pdf`, `/api/push`, and `/api/mcp`, falling back to built assets via `static.ts`. |
| Vercel | `../api/` | Expose the chat, push, and worksheet PDF handlers as serverless functions. |
| Desktop sidecar | `local.ts` | Bind to loopback (`127.0.0.1:41731`), enforce desktop origins, and run the local ChatGPT service. |
| MCP server | `mcp/http.ts`, `mcp/stdio.ts` | Authenticate personal access tokens and serve the shared 107-tool registry. |

## Request Flow

- **Chat (`chat.ts`):** authenticates the caller; `GET` returns the filtered model catalog, and `POST` validates conversations or overviews against `ai/contracts.ts`. Conversation tools execute under the user's Supabase session; overviews register read-only tools.
- **Push notifications (`push.ts`):** dispatch requests verify `CRON_SECRET` before claiming jobs in `push/delivery.ts`. Subscription management authenticates the signed-in user before calling `push/subscriptions.ts`.
- **Worksheet PDFs (`mistakes-pdf.ts`):** validates request size and payload before relaying LaTeX to the compiler.
- **Desktop ChatGPT (`chatgpt.ts`):** handles OS credential-store encryption (`keystore.ts`) and loopback origin checks specific to desktop builds.

## Adding a Study Tool

Place new operations in the closest feature module under `mcp/` (`records.ts`, `study.ts`, `insights.ts`, `app.ts`, `attachments.ts`, `friends.ts`, and their domain helpers) with a Zod input schema and access hint (`read`, `write`, `delete`). `mcp/tools.ts` exposes the registry to MCP, chat, and `get_capabilities`. Reuse domain logic from `../src/lib/` so server tools and the UI stay consistent.

## Reading and Writing Account Data

Call the helpers exported by `mcp/store.ts` (implemented in `data/`):

1. `data/identity.ts`: binds the authenticated account to each request and creates a user-scoped Supabase client.
2. `data/snapshot.ts`: shares short-lived per-account read snapshots, invalidated on any mutation attempt.
3. `data/changes.ts`: validates edits and writes rows with the read-time `expected_seq`. Allocate new IDs before calling `updateApp` and keep its callback pure because conflict retries may invoke it again.
4. `data/session-commands.ts`: executes timer and merge operations via atomic session RPCs, reusing the `mutation_id` on auth retries. Preserve historical `examtrack` identifiers.

## Local Verification

Run `bun run check`, `bun run test`, `bun run build`, and `bun run build:desktop`. Both frontend builds output to `dist/`, so run `bun run build` immediately before `bun run start` when serving the web app locally. See [Deployment](../docs/deployment.md) for hosting configuration.
