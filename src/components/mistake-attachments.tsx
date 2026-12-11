import { useEffect, useRef, useState } from "react"
import { ImageIcon } from "lucide-react"
import type { MistakeAttachment } from "../lib/exam-data"
import { createMistakeAttachmentUrls } from "../lib/mistake-attachments"
import { count } from "../lib/utils"
import { Button } from "./ui/button"

function Unavailable({ name, onRetry }: { name: string; onRetry: () => void }) {
  return (
    <div role="status" className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground">
      <span className="min-w-0 truncate">{name || "Question image"} could not be loaded.</span>
      <Button onClick={onRetry} size="sm" type="button" variant="outline">Retry</Button>
    </div>
  )
}

function MistakeImage({ attachment, url, onRetry }: { attachment: MistakeAttachment; url: string; onRetry: () => void }) {
  const storageKey = `focal:mistake-image-width:v1:${attachment.id}`
  const [width, setWidth] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(storageKey))
      if (Number.isFinite(saved) && saved >= 20 && saved <= 100) return saved
    } catch { /* Use full width when storage is unavailable. */ }
    return 100
  })
  const image = useRef<HTMLImageElement>(null)
  const drag = useRef<{ y: number; width: number; height: number; last?: number } | null>(null)
  // A retry remounts this image with fresh signed URLs, so the failure clears only when they arrive.
  const [failedUrl, setFailedUrl] = useState<string | null>(null)

  function resize(value: number) {
    const next = Math.max(20, Math.min(100, value))
    setWidth(next)
    return next
  }
  function persist(value: number) {
    try { localStorage.setItem(storageKey, String(value)) } catch { /* Resizing still works for this session. */ }
  }

  if (failedUrl === url) return <Unavailable name={attachment.name} onRetry={onRetry} />

  return (
    <div className="min-w-0 overflow-hidden rounded-lg border bg-muted/30" style={{ width: `${width}%` }}>
      <a href={url} target="_blank" rel="noopener noreferrer" className="block" title={attachment.name}>
        <img ref={image} src={url} loading="lazy" decoding="async" alt={attachment.name || "Question image"} draggable={false} onError={() => setFailedUrl(url)} className="block h-auto w-full" />
      </a>
      <button
        type="button"
        role="separator"
        aria-orientation="horizontal"
        aria-label={`Resize ${attachment.name || "question image"}`}
        aria-valuemin={20}
        aria-valuemax={100}
        aria-valuenow={Math.round(width)}
        aria-valuetext={`${Math.round(width)}% width`}
        title="Drag up or down to resize. Use the up and down arrow keys when focused."
        className="flex h-6 w-full touch-none cursor-row-resize items-center justify-center border-t select-none hover:bg-muted focus-visible:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        onPointerDown={(event) => {
          if (event.button !== 0 || !image.current?.complete || !image.current.naturalHeight) return
          event.preventDefault()
          drag.current = { y: event.clientY, width, height: image.current.getBoundingClientRect().height }
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={(event) => {
          if (drag.current) drag.current.last = resize(drag.current.width * (1 + (event.clientY - drag.current.y) / drag.current.height))
        }}
        onLostPointerCapture={() => { if (drag.current?.last !== undefined) persist(drag.current.last); drag.current = null }}
        onKeyDown={(event) => {
          if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return
          event.preventDefault()
          persist(resize(event.key === "Home" ? 20 : event.key === "End" ? 100 : width + (event.key === "ArrowDown" ? 5 : -5)))
        }}
      ><span aria-hidden="true" className="h-1 w-8 rounded-full bg-muted-foreground/50" /></button>
    </div>
  )
}

export function MistakeAttachments({ attachments }: { attachments?: MistakeAttachment[] }) {
  const pathKey = attachments?.map(({ storagePath }) => storagePath).join("\u0000") ?? ""
  const [attempt, setAttempt] = useState(0)
  // Results belong to one request (paths + retry count), so a retry shows loading instead of stale URLs or errors.
  const requestKey = `${pathKey}\u0001${attempt}`
  const [result, setResult] = useState<{ requestKey: string; urls?: Record<string, string>; failed?: boolean }>({ requestKey: "" })
  const currentResult = result.requestKey === requestKey ? result : undefined
  const [loadingStatus, setLoadingStatus] = useState("")
  const retry = () => setAttempt((value) => value + 1)

  useEffect(() => {
    let cancelled = false
    const key = `${pathKey}\u0001${attempt}`
    const paths = pathKey ? pathKey.split("\u0000") : []
    // Populate the empty live region in a later task so its first message can be announced.
    const timer = window.setTimeout(() => setLoadingStatus(paths.length ? `Loading ${count(paths.length, "saved image")}…` : ""), 0)
    if (!paths.length) return () => window.clearTimeout(timer)
    createMistakeAttachmentUrls(paths)
      .then((items) => {
        if (!cancelled) { window.clearTimeout(timer); setLoadingStatus(""); setResult({ requestKey: key, urls: Object.fromEntries(items.map((item) => [item.path, item.signedUrl])) }) }
      })
      .catch(() => {
        if (!cancelled) { window.clearTimeout(timer); setLoadingStatus(""); setResult({ requestKey: key, failed: true }) }
      })
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [pathKey, attempt])

  if (!attachments?.length) return null
  if (currentResult?.failed) return (
    <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
      Saved images could not be loaded.<Button onClick={retry} size="xs" type="button" variant="outline">Retry</Button>
    </p>
  )

  return (
    <div aria-label="Question images" className="my-3 grid min-w-0 grid-cols-1 justify-items-start gap-3">
      <span role="status" className="sr-only">{currentResult ? "" : loadingStatus}</span>
      {attachments.map((attachment) => currentResult?.urls?.[attachment.storagePath] ? (
        <MistakeImage key={attachment.id} attachment={attachment} url={currentResult.urls[attachment.storagePath]} onRetry={retry} />
      ) : currentResult?.urls ? (
        <Unavailable key={attachment.id} name={attachment.name} onRetry={retry} />
      ) : (
        <div key={attachment.id} className="flex h-32 w-full items-center justify-center rounded-lg border bg-muted/30 text-muted-foreground"><ImageIcon aria-hidden="true" className="size-5" /></div>
      ))}
    </div>
  )
}
