const CACHE = "focal-v3"

self.addEventListener("install", (event) => event.waitUntil((async () => {
  await (await caches.open(CACHE)).addAll(["/icon-192.png", "/badge-96.png"]).catch(() => undefined)
  await self.skipWaiting()
})()))
self.addEventListener("activate", (event) => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (/^focal-v\d+$/.test(key) && key !== CACHE) await caches.delete(key)
  await self.clients.claim()
})()))

async function put(request, response) {
  if (!response.ok || response.type !== "basic") return
  const cache = await caches.open(CACHE)
  await cache.put(request, response)
  const keys = await cache.keys()
  if (keys.length <= 300) return
  // Shared entry chunks can be older than the routes that depend on them.
  const shell = await cache.match("/")
  const keep = new Set(["/", ...entryAssets(shell ? await shell.text() : "")])
  let excess = keys.length - 300
  for (const key of keys) {
    if (keep.has(new URL(key.url).pathname)) continue
    if (await cache.delete(key) && --excess === 0) break
  }
}

// Clones before the page reads the body; waitUntil is registered synchronously so the write isn't cut off.
function fetchAndCache(event, key) {
  const network = fetch(event.request)
  event.waitUntil(network.then((response) => put(key, response.clone())).catch(() => undefined))
  return network
}

// Only reachable before the shell's first successful download.
const OFFLINE_PAGE = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>Focal</title><body style="display:grid;place-content:center;min-height:90dvh;margin:0;padding:1.5rem;font:1rem system-ui;text-align:center"><p>Focal needs a connection the first time it opens.</p><button onclick="location.reload()" style="font:inherit;padding:.75rem 1.25rem">Try again</button>`

// A shell that can't boot the app must never open: its page can't run the update check that would replace it.
const bootable = (html) => html.includes('id="root"') && /<script[^>]+src="\/assets\/[^"]+\.js"/.test(html)

const entryAssets = (html) => [...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((match) => match[1]))]

async function downloadShell() {
  const response = await fetch("/", { cache: "no-store", signal: AbortSignal.timeout(10000) })
  if (!response.ok) throw new Error("Shell unavailable")
  const html = await response.clone().text()
  // Vite serves live source modules in development. Never cache that shell.
  if (html.includes('src="/@vite/client"')) return response
  if (!bootable(html)) throw new Error("Invalid shell")
  // A browser that denies Cache Storage can still use the live site.
  const cache = await caches.open(CACHE).catch(() => null)
  if (!cache) return response
  const existing = new Set((await cache.keys()).map((key) => new URL(key.url).pathname))
  const missing = entryAssets(html).filter((path) => !existing.has(path))
  if (missing.length) {
    try {
      await cache.addAll(missing)
    } catch (error) {
      if (error.name === "QuotaExceededError") return response
      throw error
    }
  }
  await put("/", response.clone()).catch(() => undefined)
  return response
}

// A launch and a resume check can overlap. Share the download so an older response can't win a race.
let refreshing
function refreshShell() {
  refreshing ??= downloadShell().finally(() => { refreshing = undefined })
  return refreshing.then((response) => response.clone())
}

// Prefer the current release, but don't block offline launches on a slow connection.
async function openShell(event) {
  const fresh = refreshShell().catch(() => null)
  event.waitUntil(fresh)
  const cached = await caches.match("/").catch(() => null)
  if (cached && bootable(await cached.clone().text())) {
    return await Promise.race([fresh, new Promise((resolve) => setTimeout(resolve, 1500))]) || cached
  }
  const response = await fresh
  if (!response) throw new Error("No shell available")
  return response
}

self.addEventListener("fetch", (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== "GET" || url.origin !== self.location.origin) return
  // API calls stay live; Vite dev modules must never be served stale.
  if (["/api/", "/legal/", "/src/", "/node_modules/", "/@"].some((prefix) => url.pathname.startsWith(prefix))) return
  if (request.mode === "navigate") {
    event.respondWith(openShell(event).catch(() => new Response(OFFLINE_PAGE, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } })))
    return
  }
  if (url.pathname === "/") {
    event.respondWith(refreshShell())
    return
  }
  const immutable = url.pathname.startsWith("/assets/")
  if (!immutable && !/\.(json|woff2|png|svg|webmanifest)$/.test(url.pathname)) return
  event.respondWith(caches.match(request).then((cached) => {
    // Hashed chunks never change; datasets, fonts and icons render from cache and refresh in the background.
    if (cached && immutable) return cached
    const network = fetchAndCache(event, request)
    return cached ?? network
  }))
})

const PATHS = ["/", "/?timer=calendar", "/?view=friends", "/?timer=sac", "/?timer=focus", "/?timer=exam"]

self.addEventListener("push", (event) => {
  let message
  try { message = event.data?.json() } catch { /* Show a fallback notification for malformed push data. */ }
  event.waitUntil(self.registration.showNotification(typeof message?.title === "string" ? message.title.slice(0, 80) : "Focal", {
    body: typeof message?.body === "string" ? message.body.slice(0, 200) : "You have a study update.",
    tag: typeof message?.tag === "string" ? message.tag : "focal-update",
    icon: "/icon-192.png", badge: "/badge-96.png", vibrate: [200, 100, 200], timestamp: Date.now(),
    data: { path: PATHS.includes(message?.path) ? message.path : "/" },
  }))
})

// The browser rotated this device's subscription; an open app re-registers it, a closed one does on its next launch.
self.addEventListener("pushsubscriptionchange", (event) => event.waitUntil((async () => {
  for (const client of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) client.postMessage({ type: "focal:push-changed" })
})()))

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  const requested = event.notification.data?.path
  const path = PATHS.includes(requested) ? requested : "/"
  const url = new URL(path === "/" ? "/app" : path, self.location.origin).href
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true })
    // The public homepage doesn't have the app's notification handler.
    const ours = windows.filter((client) => {
      const page = new URL(client.url)
      return page.origin === self.location.origin && (page.pathname !== "/" || page.search)
    })
    const existing = ours.find((client) => client.focused) ?? ours[0]
    try {
      if (!existing) throw new Error("No open window")
      existing.postMessage({ type: "focal:notification-click", path })
      await existing.focus()
    } catch {
      // No window, or iOS refused to focus a suspended one: a fresh launch still lands on the right page.
      await self.clients.openWindow(url)
    }
  })())
})
