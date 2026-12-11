import { handleChat } from "./server/chat"
import { handleMcp } from "./server/mcp"
import { handleMistakesPdf } from "./server/mistakes-pdf"
import { handlePush } from "./server/push"
import { serveApp } from "./server/static"

const server = Bun.serve({
  port: Number(process.env.PORT ?? 4173),
  routes: {
    "/api/chat": handleChat,
    "/api/mcp": handleMcp,
    "/api/mistakes-pdf": handleMistakesPdf,
    "/api/push": handlePush,
  },
  fetch: serveApp,
})

console.log(`Focal running at ${server.url}`)
