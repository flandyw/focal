/** Null means too large. Count bytes while streaming, before decoding or parsing JSON. */
export async function readRequestText(request: Request, maxBytes: number): Promise<string | null> {
  if (Number(request.headers.get("content-length")) > maxBytes) return null
  const reader = request.body?.getReader()
  if (!reader) return ""
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return Buffer.concat(chunks).toString("utf8")
      size += value.byteLength
      if (size > maxBytes) {
        await reader.cancel()
        return null
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
}

export async function readJson(request: Request, maxBytes: number) {
  const text = await readRequestText(request, maxBytes)
  if (text === null) return { status: 413 as const }
  try {
    return { status: 200 as const, value: JSON.parse(text) as unknown }
  } catch {
    return { status: 400 as const }
  }
}

// Per-process quotas. Separate instances isolate callers of different endpoints.
export function minuteQuota(limit: number) {
  const windows = new Map<string, { start: number; count: number }>()
  return (id: string) => {
    const now = Date.now()
    for (const [key, entry] of windows) if (now - entry.start >= 60_000) windows.delete(key)
    const entry = windows.get(id) ?? { start: now, count: 0 }
    if (entry.count >= limit) return false
    entry.count++
    windows.set(id, entry)
    return true
  }
}

export function withHeaders(response: Response, extra: Record<string, string>) {
  const headers = new Headers(response.headers)
  for (const [name, value] of Object.entries(extra)) headers.set(name, value)
  return new Response(response.body, { status: response.status, headers })
}

export const json = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store" } })
