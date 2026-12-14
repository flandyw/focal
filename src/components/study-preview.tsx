import { useEffect, useRef } from "react"
import { useTheme } from "next-themes"
import { previewData } from "../lib/preview-data"

function temporaryStorage(): Storage {
  const values = new Map<string, string>()
  return {
    get length() { return values.size },
    key: index => [...values.keys()][index] ?? null,
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, String(value)) },
    removeItem: key => { values.delete(key) },
    clear: () => values.clear(),
  }
}

// A separate document gives the app its own viewport, portals, keyboard shortcuts and CSS.
// Install temporary storage before loading any modules, including those that read settings on import.
function startPreview(frame: HTMLIFrameElement, entry: string, theme: string) {
  const win = frame.contentWindow
  const doc = frame.contentDocument
  if (!win || !doc?.documentElement.hasAttribute("data-focal-preview")) return
  const storage = temporaryStorage()
  Object.defineProperties(win, {
    localStorage: { value: storage },
    sessionStorage: { value: temporaryStorage() },
    indexedDB: { value: undefined },
    BroadcastChannel: { value: undefined },
    Notification: { value: undefined },
  })
  Object.defineProperty(doc, "cookie", { value: "", writable: true })
  win.addEventListener("storage", event => {
    if (event.isTrusted) event.stopImmediatePropagation()
  })
  // Fragment links in srcdoc otherwise resolve against the website's URL.
  doc.addEventListener("click", event => {
    const target = (event.target as Element).closest('a[href^="#"]')?.getAttribute("href")
    if (!target) return
    event.preventDefault()
    win.location.replace("about:srcdoc" + target)
  })
  storage.setItem("theme", theme)
  const { data, sessions } = previewData()
  storage.setItem("examtrack:data:v1", JSON.stringify(data))
  storage.setItem("examtrack:past-study:guest", JSON.stringify(sessions))

  // Vite extracts the app CSS in production and injects a React Refresh preamble in development.
  for (const sheet of document.querySelectorAll('link[rel="stylesheet"]')) doc.head.append(sheet.cloneNode())
  if (import.meta.env.DEV) {
    const preamble = document.head.querySelector('script[type="module"]:not([src])')
    if (preamble) doc.head.append(Object.assign(doc.createElement("script"), { type: "module", async: false, text: preamble.textContent }))
  }
  doc.head.append(Object.assign(doc.createElement("script"), { type: "module", async: false, src: entry }))
  return (nextTheme: string) => {
    storage.setItem("theme", nextTheme)
    win.dispatchEvent(new StorageEvent("storage", { key: "theme", newValue: nextTheme }))
  }
}

export function StudyPreview({ entry }: { entry: string }) {
  const syncTheme = useRef<ReturnType<typeof startPreview>>(undefined)
  const { resolvedTheme = "light" } = useTheme()
  useEffect(() => {
    syncTheme.current?.(resolvedTheme)
  }, [resolvedTheme])

  return <section id="preview" aria-label="Interactive Focal preview" className="mx-auto">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg bg-background px-3 py-2 text-sm">
      <span><strong>Interactive sample</strong> · Resets on reload</span>
      <a href="/app" className="site-link font-medium">Use my own data</a>
    </div>
    <iframe className="demo-window" title="Focal with sample study data"
      srcDoc='<!doctype html><html lang="en-AU" data-focal-preview><body><div id="root"></div></body></html>'
      onLoad={event => { syncTheme.current = startPreview(event.currentTarget, entry, resolvedTheme) }} />
  </section>
}
