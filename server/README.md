# Focal backend

## Entry points

| Runtime | Start here | Responsibilities |
| --- | --- | --- |
| Bun web server | `../server.ts` | Route API requests and fall back to the built app via `static.ts` |
| Vercel | `../api/` | Expose the same chat, push and worksheet handlers |
| Desktop sidecar | `local.ts` | Bind to loopback, enforce desktop origins and manage the ChatGPT service lifetime |
| MCP | `mcp/http.ts` or `mcp/stdio.ts` | Authenticate a personal access token and expose the shared tool registry |

## Following a request

- **Chat** starts in `chat.ts`. After authentication, GET loads the model catalog. POST validates a conversation or an overview against `ai/contracts.ts`. Conversation tools run in the caller's Supabase session. Overviews only register read tools.
- **Reminders** start in `push.ts`. Scheduled delivery verifies the cron secret before claiming jobs in `push/delivery.ts`. Device operations verify the signed-in user before calling `push/subscriptions.ts`.
- **Worksheets** start in `mistakes-pdf.ts`. The handler checks the request size and worksheet format before contacting the compiler.
- **Desktop ChatGPT** runs in `chatgpt.ts`. Its OS credential storage and origin checks are specific to the desktop app.

## Adding a study tool

Find the closest feature in `mcp/records.ts`, `mcp/study.ts` or `mcp/insights.ts`. Register the operation there or in the corresponding feature module with its Zod input shape and access level. The registry in `mcp/tools.ts` supplies MCP, chat and capability discovery. Reuse the calculations in `../src/lib/` so the tools and app agree.

## Writing account data

Use the functions exported by `mcp/store.ts`. The implementations live in `data/`.

1. `identity.ts` binds the authenticated account to the request. Account RPCs run with a user-scoped client.
2. `snapshot.ts` shares short-lived reads per account. A mutation invalidates the snapshot even when the reply is lost.
3. `changes.ts` validates edits and writes rows with the sequence number observed at read time. Allocate new IDs before calling `updateApp` and keep its callback pure because a conflict can cause it to run again.
4. `session-commands.ts` sends timer and merge operations through their own atomic RPCs. Authentication retries reuse the mutation ID. Preserve the historical `examtrack` identifier.

## Local checks

Run `bun run check`, `bun run test`, `bun run build` and `bun run build:desktop`. To serve the web app locally, run `bun run build` immediately before `bun server.ts` because both builds write to `dist/`. See [deployment](../docs/deployment.md) for service configuration.
