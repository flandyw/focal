import { Component, type ErrorInfo, type ReactNode } from "react"
import { Button } from "./ui/button"
import { downloadAppData } from "../lib/storage"
import { FocalMark } from "./focal-mark"
import { ArrowRight, RefreshCw, WifiOff } from "lucide-react"
import { prepareReload } from "../lib/pwa"
import { pendingPath } from "../app/use-app-route"
import { IS_PREVIEW } from "../lib/host"

const LOAD_ERROR = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|Loading chunk .+ failed/i
const RELOAD_KEY = "examtrack:deployment-reload:v1"

type ErrorBoundaryProps = { children: ReactNode }
type ErrorBoundaryState = { error: Error | null; updating: boolean; offline: boolean; backupError: string | null; exporting: boolean }

export class AppErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null, updating: false, offline: false, backupError: null, exporting: false }
  private destination?: string
  private reloading = false

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error, backupError: null, updating: LOAD_ERROR.test(error.message) }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack)
    if (!LOAD_ERROR.test(error.message)) return
    if (IS_PREVIEW) return this.setState({ updating: false })
    this.destination = pendingPath
    window.addEventListener("online", this.reconnect)
    window.addEventListener("offline", this.disconnect)
    void this.recover()
  }

  componentWillUnmount() {
    window.removeEventListener("online", this.reconnect)
    window.removeEventListener("offline", this.disconnect)
  }

  private disconnect = () => this.setState({ offline: true, updating: false })
  private reconnect = () => void this.recover(true)

  private recover = async (manual = false) => {
    if (this.reloading || this.exporting) return
    if (!navigator.onLine) return this.disconnect()
    this.reloading = true
    this.setState({ updating: true, offline: false })
    if (await prepareReload()) {
      // A transient outage must not disable recovery for every subsequent deployment in this tab.
      let allowed = manual
      try {
        const last = Number(sessionStorage.getItem(RELOAD_KEY))
        allowed ||= !last || Date.now() - last > 60_000
        if (allowed) sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
      } catch {
        allowed = manual
      }
      if (allowed) {
        if (this.destination) location.replace(this.destination)
        else location.reload()
        return
      }
    }
    this.reloading = false
    this.setState({ updating: false, offline: !navigator.onLine })
  }

  private exporting = false

  private exportBackup = async () => {
    // A second click would open another save dialog while the first is still open.
    if (this.exporting) return
    this.exporting = true
    this.setState({ exporting: true })
    try {
      await downloadAppData()
      this.setState({ backupError: null })
    } catch (exportError) {
      console.error(exportError)
      this.setState({ backupError: "Couldn’t export your backup. Try again before reloading." })
    } finally {
      this.exporting = false
      this.setState({ exporting: false })
    }
  }

  render() {
    const { error, updating, offline, exporting, backupError } = this.state
    if (!error) return this.props.children
    const loadError = LOAD_ERROR.test(error.message)
    return (
      <main className="grid min-h-dvh place-items-center px-6 py-12">
        <div className="grid w-full max-w-sm justify-items-center gap-5 text-center">
          {offline ? <WifiOff aria-hidden className="size-9 text-muted-foreground" /> : <FocalMark className="size-11 text-primary" />}
          {updating ? <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <RefreshCw aria-hidden className="size-4 motion-safe:animate-spin" />Checking for updates…
          </p> : <>
            <div role="alert" className="grid gap-2">
              <h1 className="text-xl font-semibold tracking-tight">{offline ? "You’re offline" : loadError ? "This page isn’t ready" : "Something went wrong"}</h1>
              <p className="text-sm leading-relaxed text-muted-foreground">{offline
                ? "This page needs a connection. Focal will try again when you’re back online."
                : loadError ? "Focal couldn’t get the latest version of this page. Try again in a moment."
                : "Reload Focal or export a copy of your study data before continuing."}</p>
            </div>
            {backupError && <p role="alert" className="text-sm text-destructive">{backupError}</p>}
            <div className="grid w-full gap-2">
              <Button size="lg" disabled={exporting} onClick={() => loadError ? void this.recover(true) : location.reload()}><RefreshCw />{loadError ? "Try again" : "Reload"}</Button>
              {loadError && !IS_PREVIEW && (this.destination ?? location.pathname) !== "/today" && <Button size="lg" variant="outline" disabled={exporting} onClick={() => location.replace("/today")}>Go to Today<ArrowRight /></Button>}
              {!loadError && <Button variant="outline" onClick={() => this.setState({ error: null })}>Try again</Button>}
              <Button variant="ghost" className="text-muted-foreground" disabled={exporting} onClick={this.exportBackup}>{exporting ? "Exporting…" : "Export backup"}</Button>
            </div>
            {!loadError && <details className="w-full text-sm text-muted-foreground"><summary>Technical details</summary><pre className="mt-2 overflow-auto text-left text-xs">{error.message}</pre></details>}
          </>}
        </div>
      </main>
    )
  }
}
