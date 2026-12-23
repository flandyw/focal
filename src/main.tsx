import { type ComponentType, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ThemeProvider } from 'next-themes'
import './index.css'

import { AppErrorBoundary } from './components/error-boundary.tsx'
import { applyAppearance } from './lib/appearance.ts'
import App from './App.tsx'
import { registerPwa, watchForUpdates } from './lib/pwa.ts'
import { isStandalone, trackKeyboard } from './lib/mobile.ts'
import { legacyAppOwner } from './lib/app-sync'
import { ERASE_ACCOUNT_KEY, openWorkspace } from './lib/workspace'
import { supabase } from './lib/supabase.ts'
import { capture } from './lib/posthog'
import { IS_PREVIEW } from './lib/host.ts'

if (import.meta.env.VITE_DESKTOP) document.documentElement.dataset.desktop = ''

function homepageRoute(): boolean | "check-session" {
  if (location.pathname !== '/' || location.search || !navigator.onLine) return false
  // Explicit site links are still shareable. Other hashes belong to the app or auth callbacks.
  if (location.hash) return ['#top', '#preview', '#features', '#results', '#faq', '#download'].includes(location.hash)
  if (isStandalone()) return false

  // Back from /app should restore the homepage even when the browser evicted it from memory.
  const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  if (navigation?.type === 'back_forward') return true

  // Focal's saved view, guest sessions, onboarding and study data share this prefix.
  // Check keys only, so returning users can boot without parsing data or waiting on auth.
  try {
    if (Object.keys(localStorage).some(key => key.startsWith('examtrack:'))) return false
  } catch { /* Browser storage may be disabled. */ }
  return supabase ? "check-session" : true
}

async function startupUser() {
  if (!supabase) return null
  const { data, error } = await supabase.auth.getSession()
  if (error) throw error
  return data.session?.user ?? null
}

async function start() {
  const homepage = !import.meta.env.VITE_DESKTOP && !IS_PREVIEW && homepageRoute()
  // Share the root route's lookup with workspace selection. A failed read still opens the app for recovery.
  const rootUser = homepage === "check-session" ? startupUser() : undefined
  let Website: ComponentType<{ entry: string }> | undefined
  try {
    if (homepage === true || (rootUser && !await rootUser)) {
      Website = (await import('./components/landing-page')).default
    }
  } catch {
    // The app can handle auth recovery and still launch from cache if the site is unreachable.
  }
  if (Website) {
    capture("$pageview", "home")
    document.documentElement.dataset.surface = 'paper'
    document.documentElement.dataset.accent = 'blue'
  } else {
    applyAppearance()
  }
  if (import.meta.env.VITE_DESKTOP) await import("./lib/desktop")
  else if (!Website && !IS_PREVIEW) {
    void registerPwa()
    watchForUpdates()
    trackKeyboard()
  }

  if (!Website && !IS_PREVIEW) {
    try {
      const deleted = localStorage.getItem(ERASE_ACCOUNT_KEY)
      if (deleted) await (await import('./lib/erase-account')).eraseDeletedAccount(deleted)
    } catch (error) { console.error("Could not erase the deleted account's local copy:", error) }
    // Resolve identity before any component can read a snapshot, restore a timer or autosave.
    const [user, owner] = await Promise.all([
      (rootUser ?? startupUser()).catch(() => undefined),
      legacyAppOwner().catch(() => "unknown"),
    ])
    openWorkspace(user, owner)
    // A page frozen in browser history may have missed an account change in another tab.
    if (supabase) {
      window.addEventListener("pagehide", (event) => { if (event.persisted) document.body.hidden = true })
      window.addEventListener("pageshow", (event) => { if (event.persisted) location.reload() })
    }
  }

  // Match the phone's status bar to the current surface and light/dark theme.
  const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  const syncThemeColor = () => {
    const background = getComputedStyle(document.documentElement).getPropertyValue('--background').trim()
    if (themeColor) themeColor.content = background
    document.documentElement.style.background = background
    if (Website) return
    try { localStorage.setItem('focal:boot-background', background) } catch { /* The next launch uses the default. */ }
  }
  syncThemeColor()
  new MutationObserver(syncThemeColor).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-surface'] })

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ThemeProvider attribute="class" defaultTheme="light">
        <AppErrorBoundary>
          {Website ? <Website entry={import.meta.url} /> : <App />}
        </AppErrorBoundary>
      </ThemeProvider>
    </StrictMode>,
  )

  // Give startup and sync time to settle, then warm two common next stops instead of every optional page.
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
  if (!Website && !IS_PREVIEW && !connection?.saveData && !/2g|3g/.test(connection?.effectiveType ?? '')) {
    const pages = Object.values(import.meta.glob(['./components/calendar-page.tsx', './components/study-timer-page.tsx']))
    const idle = (next: () => void) => 'requestIdleCallback' in window ? requestIdleCallback(next) : setTimeout(next, 500)
    const warm = () => {
      if (document.hidden) return
      const load = pages.shift()
      if (load) void load().catch(() => undefined).finally(() => idle(warm))
    }
    setTimeout(() => idle(warm), 8000)
  }
}

void start()
