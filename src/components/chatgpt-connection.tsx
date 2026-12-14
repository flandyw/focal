import { ExternalLink } from "lucide-react"
import { ChatGPTConnectionCard } from "../../vendor/siwc/react/src/index"
import { ChatGPTMark } from "../../vendor/siwc/react/src/shared"
import "../../vendor/siwc/react/src/styles.css"
import { useChatGPT } from "../lib/chatgpt-client"
import { Button } from "./ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog"

// A real link click, so the desktop shell's external-link handler opens it in the system browser.
function openUsage() {
  const link = Object.assign(document.createElement("a"), { href: "https://chatgpt.com/settings/usage", target: "_blank", rel: "noopener noreferrer" })
  document.body.append(link)
  link.click()
  link.remove()
}

export function ChatGPTRequestDialog({ action, description, onClose, onConfirm }: {
  action: string
  description: string
  onClose: () => void
  onConfirm: () => void
}) {
  const { isAuthenticated } = useChatGPT()
  return <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{action} with ChatGPT</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      {!isAuthenticated && <ChatGPTConnection />}
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button disabled={!isAuthenticated} onClick={() => { onClose(); onConfirm() }}>{action}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

/** Official Sign in with ChatGPT connection UI, wired to the local service. */
export function ChatGPTConnection() {
  const chatgpt = useChatGPT()
  if (chatgpt.status === "loading") return <p role="status" className="text-sm text-muted-foreground">Checking ChatGPT connection…</p>
  if (chatgpt.status === "unavailable") {
    return <div className="grid justify-items-start gap-2 text-sm">
      <p>The local ChatGPT service is unavailable. You can keep working by hand or retry without closing this page.</p>
      <Button type="button" size="sm" variant="outline" onClick={() => void chatgpt.refresh()}>Retry connection</Button>
    </div>
  }
  if (chatgpt.status === "connected") {
    const { identity, sharing } = chatgpt
    return (
      <div className="grid gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md border bg-background dark:[&_img]:invert"><ChatGPTMark kind="usage" /></span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{identity?.name || "Connected with ChatGPT"}</p>
            <p className="truncate text-sm text-muted-foreground">{[identity?.email, sharing ? "Usage sharing on" : "Usage sharing off"].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="flex max-w-full flex-wrap items-center gap-2">
            {sharing
              ? <Button size="sm" variant="outline" aria-label="Manage ChatGPT usage (opens in browser)" onClick={openUsage}>Manage usage<ExternalLink /></Button>
              : <Button size="sm" variant="outline" onClick={() => void chatgpt.connect(true)}>Enable usage sharing</Button>}
            <Button size="sm" variant="ghost" onClick={() => void chatgpt.disconnect()}>Disconnect</Button>
          </div>
        </div>
        {chatgpt.error ? <p role="alert" className="text-sm text-destructive">{chatgpt.error}</p> : null}
      </div>
    )
  }
  return (
    <div className="grid gap-2">
      <ChatGPTConnectionCard
        appName="Focal"
        status={chatgpt.status}
        sharing={chatgpt.sharing}
        identity={chatgpt.identity}
        onConnect={() => void chatgpt.connect(false)}
      />
      {chatgpt.status === "connecting" ? <div><Button size="sm" variant="outline" onClick={() => void chatgpt.cancel()}>Cancel</Button></div> : null}
      {chatgpt.error ? <p role="alert" className="text-sm text-destructive">{chatgpt.error}</p> : null}
    </div>
  )
}
