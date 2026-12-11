import { minuteQuota, readJson } from "./request.js"

const allowExport = minuteQuota(10)
const COMPILER_URL = "https://texlive.net/cgi-bin/latexcgi"

export async function handleMistakesPdf(request: Request) {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 })

  const caller = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local"
  if (!allowExport(caller))
    return new Response("Too many worksheet exports. Try again in a minute.", {
      status: 429,
      headers: { "retry-after": "60" },
    })

  const body = await readJson(request, 1024 * 1024)
  if (body.status === 413) return new Response("Worksheet request too large", { status: 413 })
  if (body.status === 400) return new Response("Invalid JSON", { status: 400 })
  const tex = (body.value as { tex?: unknown } | null)?.tex
  if (typeof tex !== "string" || !tex.startsWith("% Focal mistake worksheet\n") || tex.length > 100_000) {
    return new Response("Invalid worksheet", { status: 400 })
  }
  return compileWorksheet(tex, request.signal)
}

async function compileWorksheet(tex: string, signal: AbortSignal) {
  const form = new FormData()
  form.append("engine", "pdflatex")
  form.append("return", "pdf")
  form.append("filename[]", "document.tex")
  form.append("filecontents[]", tex)

  try {
    const compiled = await fetch(COMPILER_URL, {
      method: "POST",
      body: form,
      signal: AbortSignal.any([signal, AbortSignal.timeout(55_000)]),
    })
    if (!compiled.ok || !compiled.headers.get("content-type")?.includes("application/pdf")) {
      const log = await compiled.text()
      // Start with the compiler error so the export toast doesn't truncate it behind font messages.
      const error = log.match(/^! [\s\S]*/m)?.[0] ?? log.slice(-4_000)
      return new Response(error.slice(0, 500), { status: 422 })
    }
    return new Response(compiled.body, {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": 'attachment; filename="mistakes-worksheet.pdf"',
        "cache-control": "no-store",
      },
    })
  } catch {
    return new Response("TeX compiler unavailable", { status: 502 })
  }
}
